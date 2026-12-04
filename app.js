/* 出行小助手 · 刘恒瑞：DeepSeek Function Calling × 高德开放平台 */
(function () {
  'use strict';

  var LS_KEY = 'liuhengrui.trip-agent.v1';
  var DEFAULTS = {
    deepseekKey: '',
    deepseekBase: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    amapWebKey: '',
    amapJsKey: '',
    securityCode: '',
    theme: 'light',
    viewMode: '2D'
  };

  var cfg = loadConfig();
  var history = [];
  var busy = false;
  var welcomeHTML = '';
  var traceItems = [];
  var map = null;
  var loadedKey = '';
  var markers = [];
  var route = null;
  var mapHint = null;
  var lastCenter = [116.397428, 39.90923];

  function loadConfig() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      return Object.assign({}, DEFAULTS, raw ? JSON.parse(raw) : {});
    } catch (e) {
      return Object.assign({}, DEFAULTS);
    }
  }

  function saveConfig(patch) {
    cfg = Object.assign({}, cfg, patch || {});
    try { localStorage.setItem(LS_KEY, JSON.stringify(cfg)); } catch (e) {}
  }

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function md(src) {
    return esc(src).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>');
  }
  function toast(text, ms) {
    var el = $('toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.hidden = true; }, ms || 2600);
  }
  function setStatus(text, state) {
    var el = $('status');
    if (!el) return;
    $('status-text').textContent = text;
    el.className = 'status-pill' + (state ? ' ' + state : '');
  }

  /* ---------------- 右侧面板 ---------------- */
  function switchTab(name) {
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.tab === name); });
    document.querySelectorAll('.pane').forEach(function (p) {
      var on = p.dataset.pane === name;
      p.hidden = !on;
      p.classList.toggle('active', on);
    });
    if (name === 'interactive') mountMap().then(function (ok) {
      if (ok) { hideMapHint(); resizeMap(); }
    });
  }

  function syncModeBtn() {
    var btn = $('btn-mode');
    if (!btn) return;
    btn.hidden = !map;
    btn.textContent = cfg.viewMode === '3D' ? '切到 2D' : '切到 3D';
  }

  function showMapHint(text) {
    if (!mapHint) return;
    if (text) {
      var p = mapHint.querySelector('p');
      if (p) p.textContent = text;
    }
    mapHint.hidden = false;
  }
  function hideMapHint() { if (mapHint) mapHint.hidden = true; }

  function showStatic(url, caption) {
    $('static-empty').hidden = true;
    $('static-figure').hidden = false;
    $('static-img').src = url;
    $('static-caption').textContent = caption || '';
    $('static-open').href = url;
    switchTab('static');
  }

  function showMetro(adcode, city) {
    var url = 'https://map.amap.com/subway/index.html?city=' + encodeURIComponent(adcode || '110000');
    $('metro-frame').src = url;
    $('metro-frame').hidden = false;
    $('metro-empty').hidden = true;
    $('metro-city').textContent = (city || '城市') + ' · 地铁线网';
    $('metro-open').href = url;
    switchTab('metro');
  }

  function addTrace(item) {
    traceItems.unshift({ time: new Date(), tool: item.tool, ok: item.ok, ms: item.ms || 0, summary: item.summary || '', args: item.args, raw: item.raw });
    if (traceItems.length > 50) traceItems.length = 50;
    renderTrace();
  }

  function renderTrace() {
    $('trace-badge').textContent = String(traceItems.length);
    if (!traceItems.length) {
      $('trace-list').innerHTML = '<div class="empty-state"><h3>暂无调用</h3><p>发起提问后会按时间记录工具参数与结果。</p></div>';
      return;
    }
    $('trace-list').innerHTML = traceItems.map(function (it) {
      var raw = JSON.stringify(it.raw);
      var args = JSON.stringify(it.args);
      return '<article class="trace-item' + (it.ok ? '' : ' err') + '">' +
        '<div class="trace-top"><span>' + esc(it.time.toLocaleTimeString('zh-CN', { hour12: false })) + '</span><b>' + esc(it.tool) + '</b><span>' + (it.ok ? '成功' : '失败') + '</span><span>' + it.ms + ' ms</span></div>' +
        '<p class="trace-sum">' + esc(it.summary) + '</p>' +
        '<details><summary>参数</summary><pre>' + esc(args) + '</pre></details>' +
        '<details><summary>返回</summary><pre>' + esc(raw.length > 1200 ? raw.slice(0, 1200) + '…' : raw) + '</pre></details></article>';
    }).join('');
  }

  /* ---------------- 高德 Web 服务 ---------------- */
  function jsonp(url) {
    return new Promise(function (resolve, reject) {
      var cb = '__lh_cb_' + Math.random().toString(36).slice(2);
      var s = document.createElement('script');
      var done = false;
      var timer = setTimeout(function () { finish(new Error('高德接口超时')); }, 15000);
      function finish(err, data) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { delete window[cb]; } catch (e) { window[cb] = undefined; }
        if (s.parentNode) s.parentNode.removeChild(s);
        err ? reject(err) : resolve(data);
      }
      window[cb] = function (data) { finish(null, data); };
      s.onerror = function () { finish(new Error('高德接口加载失败')); };
      s.src = url + '&callback=' + cb;
      document.head.appendChild(s);
    });
  }

  function amap(path, params) {
    if (!cfg.amapWebKey) throw new Error('请在设置中填写高德 Web 服务 Key');
    var sp = new URLSearchParams();
    Object.keys(params || {}).forEach(function (k) {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') sp.append(k, params[k]);
    });
    sp.append('key', cfg.amapWebKey);
    sp.append('output', 'JSON');
    var url = 'https://restapi.amap.com' + path + '?' + sp.toString();
    return fetch(url).then(function (r) { return r.json(); })
      .catch(function () { return jsonp(url); })
      .then(function (data) {
        if (String(data.status) !== '1') throw new Error('高德接口错误：' + (data.info || data.infocode || '未知原因'));
        return data;
      });
  }

  function isCoord(v) { return /^\d{1,3}(\.\d+)?,\d{1,3}(\.\d+)?$/.test(String(v || '').trim()); }
  function point(v, city) {
    var s = String(v || '').trim();
    if (!s) throw new Error('缺少地点');
    if (isCoord(s)) return s.split(',').map(Number);
    return amap('/v3/geocode/geo', { address: s, city: city }).then(function (data) {
      var g = (data.geocodes || [])[0];
      if (!g || !g.location) throw new Error('无法解析地点：' + s);
      return g.location.split(',').map(Number);
    });
  }
  function fmt(v) { return String((Array.isArray(v) ? v.join('') : v) || ''); }
  function toPath(s) {
    return String(s || '').split(';').filter(Boolean).map(function (seg) {
      var p = seg.split(',').map(Number);
      return p.length === 2 && !isNaN(p[0]) && !isNaN(p[1]) ? p : null;
    }).filter(Boolean);
  }

  function parseRoute(mode, data) {
    var r = data.route || {};
    if (mode === 'transit') {
      var t = (r.transits || [])[0];
      if (!t) throw new Error('未找到公交方案');
      var pts = [];
      (t.segments || []).forEach(function (seg) {
        if (seg.walking) (seg.walking.steps || []).forEach(function (w) { pts = pts.concat(toPath(w.polyline)); });
        if (seg.bus && seg.bus.buslines && seg.bus.buslines[0]) pts = pts.concat(toPath(seg.bus.buslines[0].polyline));
        if (seg.railway) pts = pts.concat(toPath(seg.railway.polyline));
      });
      return { distance: Number(t.distance) || 0, duration: Number(t.duration) || 0, points: pts };
    }
    var p = (r.paths || [])[0];
    if (!p) throw new Error('未找到可用路线');
    var path = [];
    (p.steps || []).forEach(function (s) { path = path.concat(toPath(s.polyline)); });
    return { distance: Number(p.distance) || 0, duration: Number(p.duration) || 0, points: path };
  }

  function sample(points, max) {
    if (!points || points.length <= max) return points || [];
    var step = Math.ceil(points.length / max);
    var out = [];
    for (var i = 0; i < points.length; i += step) out.push(points[i]);
    if (out[out.length - 1] !== points[points.length - 1]) out.push(points[points.length - 1]);
    return out;
  }

  /* ---------------- 高德 JS API 2.0 ---------------- */
  function loadAMap() {
    if (window.AMap && loadedKey === cfg.amapJsKey) return Promise.resolve(true);
    if (!cfg.amapJsKey || !cfg.securityCode) return Promise.resolve(false);
    window._AMapSecurityConfig = { securityJsCode: cfg.securityCode };
    return new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = 'https://webapi.amap.com/maps?v=2.0&key=' + encodeURIComponent(cfg.amapJsKey);
      s.onload = function () {
        if (!window.AMap || !window.AMap.Map) return resolve(false);
        loadedKey = cfg.amapJsKey;
        window.AMap.plugin(['AMap.ToolBar', 'AMap.Scale', 'AMap.Geolocation'], function () { resolve(true); });
      };
      s.onerror = function () { resolve(false); };
      document.head.appendChild(s);
    });
  }

  function mountMap() {
    if (map) { resizeMap(); return Promise.resolve(true); }
    var el = $('map');
    if (!el || !el.offsetParent || !cfg.amapJsKey || !cfg.securityCode) return Promise.resolve(false);
    return loadAMap().then(function (ok) {
      if (!ok) { showMapHint('交互地图加载失败，请检查 JS API Key 与安全密钥'); return false; }
      map = new window.AMap.Map(el, {
        viewMode: cfg.viewMode === '3D' ? '3D' : '2D',
        zoom: 12,
        center: lastCenter,
        pitch: cfg.viewMode === '3D' ? 50 : 0,
        resizeEnable: true,
        mapStyle: cfg.theme === 'dark' ? 'amap://styles/dark' : 'amap://styles/light'
      });
      map.addControl(new window.AMap.ToolBar({ position: { right: '14px', bottom: '60px' } }));
      map.addControl(new window.AMap.Scale());
      renderMap();
      syncModeBtn();
      return true;
    });
  }

  function resizeMap() { if (map) requestAnimationFrame(function () { map.resize(); }); }
  function renderMap() {
    if (!map) return;
    map.clearMap();
    var overlays = [];
    if (route && route.points.length) {
      var line = new window.AMap.Polyline({
        path: route.points, strokeColor: '#2563eb', strokeWeight: 6, strokeOpacity: .9, showDir: true
      });
      map.add(line);
      overlays.push(line);
    }
    markers.forEach(function (m, i) {
      var marker = new window.AMap.Marker({
        position: m.location,
        title: m.name || '地点',
        content: '<div class="amap-pin"><span>' + (m.label || (i + 1)) + '</span></div>'
      });
      marker.on('click', function () {
        var info = new window.AMap.InfoWindow({ content: '<div class="info-window"><b>' + esc(m.name || '地点') + '</b><br>' + esc(m.address || '') + '</div>' });
        info.open(map, m.location);
      });
      map.add(marker);
      overlays.push(marker);
    });
    if (overlays.length) map.setFitView(overlays, false, [60, 60, 60, 60]);
  }

  function setTheme(theme) {
    cfg.theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = cfg.theme;
    saveConfig({ theme: cfg.theme });
    if (map) map.setMapStyle(cfg.theme === 'dark' ? 'amap://styles/dark' : 'amap://styles/light');
  }

  function setMapMode(mode) {
    cfg.viewMode = mode === '3D' ? '3D' : '2D';
    saveConfig({ viewMode: cfg.viewMode });
    if (map) {
      map.setViewMode(cfg.viewMode);
      if (cfg.viewMode === '3D') map.setPitch(50); else map.setPitch(0);
    }
    syncModeBtn();
  }

  /* ---------------- 工具 ---------------- */
  var TOOL_LABEL = {
    ip_locate: 'IP 定位', geocode: '地址解析', regeo: '位置反查', search_poi: '地点搜索',
    route_plan: '路径规划', weather: '天气查询', static_map: '静态地图', show_metro: '地铁图', map_control: '地图操作'
  };

  var TOOLS = [
    { type: 'function', function: { name: 'ip_locate', description: '用 IP 定位到城市。', parameters: { type: 'object', properties: { ip: { type: 'string' } }, required: [] } } },
    { type: 'function', function: { name: 'geocode', description: '地址转坐标并在地图标注。', parameters: { type: 'object', properties: { address: { type: 'string' }, city: { type: 'string' } }, required: ['address'] } } },
    { type: 'function', function: { name: 'regeo', description: '坐标转地址与周边 POI。', parameters: { type: 'object', properties: { location: { type: 'string' }, radius: { type: 'number' } }, required: ['location'] } } },
    { type: 'function', function: { name: 'search_poi', description: '关键字或周边搜索地点。', parameters: { type: 'object', properties: { keywords: { type: 'string' }, city: { type: 'string' }, location: { type: 'string' }, radius: { type: 'number' }, limit: { type: 'number' } }, required: ['keywords'] } } },
    { type: 'function', function: { name: 'route_plan', description: '驾车、步行、骑行或公交路径规划。', parameters: { type: 'object', properties: { mode: { type: 'string', enum: ['driving', 'walking', 'riding', 'transit'] }, origin: { type: 'string' }, destination: { type: 'string' }, city: { type: 'string' } }, required: ['mode', 'origin', 'destination'] } } },
    { type: 'function', function: { name: 'weather', description: '查询实时天气或未来预报。', parameters: { type: 'object', properties: { city: { type: 'string' }, type: { type: 'string', enum: ['now', 'forecast'] } }, required: ['city'] } } },
    { type: 'function', function: { name: 'static_map', description: '生成高德静态地图图片。', parameters: { type: 'object', properties: { location: { type: 'string' }, zoom: { type: 'number' }, with_route: { type: 'boolean' } }, required: [] } } },
    { type: 'function', function: { name: 'show_metro', description: '打开城市地铁图。', parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } } },
    { type: 'function', function: { name: 'map_control', description: '切换面板、2D/3D、主题、居中或清除标注。', parameters: { type: 'object', properties: { action: { type: 'string', enum: ['switch_tab', 'set_mode', 'theme', 'center', 'clear'] }, tab: { type: 'string' }, mode: { type: 'string' }, theme: { type: 'string' }, location: { type: 'string' } }, required: ['action'] } } }
  ];

  async function executeTool(name, args) {
    var started = performance.now();
    try {
      var result = await runTool(name, args || {});
      addTrace({ tool: name, ok: true, ms: Math.round(performance.now() - started), summary: result.label, args: args, raw: result.data });
      if (result.data && result.data.url && name === 'static_map') showStatic(result.data.url, result.label);
      return { ok: true, label: result.label, content: JSON.stringify(result.data) };
    } catch (e) {
      var msg = e && e.message ? e.message : '工具调用失败';
      addTrace({ tool: name, ok: false, ms: Math.round(performance.now() - started), summary: msg, args: args, raw: { error: msg } });
      return { ok: false, label: msg, content: JSON.stringify({ error: msg }) };
    }
  }

  async function runTool(name, args) {
    if (name === 'ip_locate') {
      var d = await amap('/v3/ip', { ip: args.ip });
      var region = [fmt(d.province), fmt(d.city)].filter(Boolean).join(' ');
      if (!region) throw new Error('该 IP 无法定位');
      var rect = String(d.rectangle || '').split(';');
      var center = null;
      if (rect.length >= 2) {
        var a = rect[0].split(',').map(Number);
        var b = rect[1].split(',').map(Number);
        if (a.length === 2 && b.length === 2) center = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      }
      if (center) { lastCenter = center; markers = [{ name: region, location: center, address: 'IP 定位城市中心' }]; route = null; renderMap(); }
      return { label: 'IP 定位：' + region, data: { province: fmt(d.province), city: fmt(d.city), adcode: fmt(d.adcode), center: center } };
    }

    if (name === 'geocode') {
      var p = await point(args.address, args.city);
      lastCenter = p;
      markers = [{ name: args.address, location: p }];
      route = null;
      renderMap();
      return { label: '已定位：' + args.address, data: { address: args.address, location: p.join(',') } };
    }

    if (name === 'regeo') {
      var loc = await point(args.location);
      var rd = await amap('/v3/geocode/regeo', { location: loc.join(','), radius: args.radius || 1000, extensions: 'all' });
      var rc = rd.regeocode || {};
      markers = [{ name: fmt(rc.formattedAddress) || '当前位置', location: loc }];
      route = null;
      renderMap();
      return { label: '位置解析：' + (fmt(rc.formattedAddress) || loc.join(',')), data: rc.addressComponent || {} };
    }

    if (name === 'search_poi') {
      var data;
      if (args.location) {
        var c = await point(args.location, args.city);
        data = await amap('/v3/place/around', { location: c.join(','), keywords: args.keywords, radius: args.radius || 3000, offset: args.limit || 10 });
      } else {
        data = await amap('/v3/place/text', { keywords: args.keywords, city: args.city, offset: args.limit || 10 });
      }
      var pois = (data.pois || []).slice(0, 25).map(function (p) {
        return { name: fmt(p.name), address: fmt(p.address), location: fmt(p.location) };
      }).filter(function (p) { return p.location; });
      markers = pois.map(function (p) { return { name: p.name, address: p.address, location: p.location.split(',').map(Number) }; });
      route = null;
      renderMap();
      if (markers.length) lastCenter = markers[0].location;
      return { label: '搜索到 ' + pois.length + ' 个地点', data: { count: pois.length, pois: pois } };
    }

    if (name === 'route_plan') {
      var mode = ({ 驾车: 'driving', 步行: 'walking', 骑行: 'riding', 公交: 'transit', 地铁: 'transit' })[args.mode] || args.mode || 'driving';
      var origin = await point(args.origin, args.city);
      var dest = await point(args.destination, args.city);
      var paths = { driving: '/v3/direction/driving', walking: '/v3/direction/walking', riding: '/v3/direction/bicycling', transit: '/v3/direction/transit/integrated' };
      if (!paths[mode]) throw new Error('不支持的出行方式');
      var params = { origin: origin.join(','), destination: dest.join(','), extensions: 'all' };
      if (mode === 'transit') {
        if (!args.city) throw new Error('公交规划需要提供城市');
        params.city = args.city;
        params.cityd = args.city;
      }
      var parsed = parseRoute(mode, await amap(paths[mode], params));
      route = { points: parsed.points, mode: mode };
      markers = [{ name: '起点', location: origin, label: '起' }, { name: '终点', location: dest, label: '终' }];
      renderMap();
      return {
        label: '路线 ' + Math.round(parsed.distance / 1000) + ' 公里 / 约 ' + Math.round(parsed.duration / 60) + ' 分钟',
        data: { mode: mode, distance: parsed.distance, duration: parsed.duration }
      };
    }

    if (name === 'weather') {
      var adcode = /^\d{6}$/.test(args.city) ? args.city : null;
      if (!adcode) {
        var gd = await amap('/v3/geocode/geo', { address: args.city });
        var g0 = (gd.geocodes || [])[0];
        if (!g0) throw new Error('未找到城市：' + args.city);
        adcode = g0.adcode;
      }
      var wd = await amap('/v3/weather/weatherInfo', { city: adcode, extensions: args.type === 'forecast' ? 'all' : 'base' });
      var item = (args.type === 'forecast' ? wd.forecasts : wd.lives)[0];
      if (!item) throw new Error('未获取到天气');
      return { label: item.city + ' 天气已查询', data: item };
    }

    if (name === 'static_map') {
      var center;
      if (args.location) center = await point(args.location);
      else if (args.with_route && route && route.points.length) center = route.points[Math.floor(route.points.length / 2)];
      else center = lastCenter;
      var sp = new URLSearchParams({
        location: center.join(','), zoom: String(args.zoom || 12), size: '750*500', scale: '2',
        markers: 'mid,0x2563eb,A:' + center.join(','), key: cfg.amapWebKey
      });
      if (args.with_route && route && route.points.length) {
        sp.append('paths', '6,0x2563eb,1,,:' + sample(route.points, 80).map(function (p) { return p.join(','); }).join(';'));
      }
      var url = 'https://restapi.amap.com/v3/staticmap?' + sp.toString();
      return { label: '已生成静态地图', data: { center: center.join(','), zoom: args.zoom || 12, url: url } };
    }

    if (name === 'show_metro') {
      var md = await amap('/v3/geocode/geo', { address: args.city });
      var mg = (md.geocodes || [])[0];
      if (!mg || !mg.adcode) throw new Error('未找到城市：' + args.city);
      showMetro(mg.adcode, args.city);
      return { label: '已打开 ' + args.city + ' 地铁图', data: { city: args.city, adcode: mg.adcode } };
    }

    if (name === 'map_control') {
      if (args.action === 'switch_tab') { switchTab(args.tab || 'interactive'); return { label: '已切换面板', data: { tab: args.tab } }; }
      if (args.action === 'set_mode') { switchTab('interactive'); await mountMap(); setMapMode(args.mode || '2D'); return { label: '已切换为 ' + cfg.viewMode, data: { mode: cfg.viewMode } }; }
      if (args.action === 'theme') { setTheme(args.theme || 'light'); return { label: '主题已切换', data: { theme: cfg.theme } }; }
      if (args.action === 'center') {
        var cp = await point(args.location);
        lastCenter = cp;
        if (map) map.setZoomAndCenter(args.zoom || 14, cp);
        return { label: '地图已居中', data: { location: cp.join(',') } };
      }
      if (args.action === 'clear') {
        markers = []; route = null; renderMap();
        return { label: '已清除标注', data: { cleared: true } };
      }
      throw new Error('未知操作：' + args.action);
    }

    throw new Error('未知工具：' + name);
  }

  /* ---------------- 对话 ---------------- */
  function addMessage(role, text, html) {
    var el = document.createElement('div');
    el.className = 'msg ' + role;
    el.innerHTML = '<div class="avatar">' + (role === 'user' ? '我' : 'AI') + '</div><div class="bubble"></div>';
    var bubble = el.querySelector('.bubble');
    if (html) bubble.innerHTML = text;
    else bubble.innerHTML = md(text);
    $('chat').appendChild(el);
    $('chat').scrollTop = $('chat').scrollHeight;
  }

  function addToolChip(label, ok) {
    var el = document.createElement('div');
    el.className = 'tool-chip' + (ok ? '' : ' err');
    el.textContent = label;
    $('chat').appendChild(el);
    $('chat').scrollTop = $('chat').scrollHeight;
  }

  function systemPrompt() {
    return [
      '你是「出行小助手」，基于 DeepSeek 与高德地图，用简体中文回答。',
      '所有地点、坐标、距离、时长、天气、POI、路线等实时信息必须通过工具获取，禁止编造。',
      '用户未说明城市时可先 ip_locate；涉及地点/路线/天气时必须先调用相应工具。',
      '用户给地点名称时，工具参数可直接传地名，执行器会先解析坐标。',
      '公交规划必须提供 city。结果已上图时用一句话说明右侧已展示。',
      '回答控制在 200 字内，不要输出 JSON 或工具字段名。'
    ].join('\n');
  }

  function endpoint() {
    var base = String(cfg.deepseekBase || 'https://api.deepseek.com').replace(/\/+$/, '');
    return /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';
  }

  async function callModel(messages, tools) {
    if (!cfg.deepseekKey) throw new Error('请在设置中填写 DeepSeek API Key');
    var body = { model: cfg.model || 'deepseek-chat', messages: messages, stream: false, temperature: .5, max_tokens: 1800 };
    if (tools && tools.length) { body.tools = tools; body.tool_choice = 'auto'; }
    var res = await fetch(endpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.deepseekKey },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      var t = await res.text();
      throw new Error('DeepSeek 接口错误（' + res.status + '）：' + t.slice(0, 180));
    }
    var data = await res.json();
    var msg = ((data.choices || [])[0] || {}).message || {};
    return { content: msg.content || '', toolCalls: msg.tool_calls || [] };
  }

  async function runAgent(text) {
    addMessage('user', text);
    history.push({ role: 'user', content: text });
    var messages = [{ role: 'system', content: systemPrompt() }].concat(history);

    for (var round = 0; round < 4; round++) {
      try {
        var result = await callModel(messages, round < 3 ? TOOLS : []);
        if (result.content) addMessage('ai', result.content);
        if (!result.toolCalls.length) { history.push({ role: 'assistant', content: result.content }); break; }
        messages.push({ role: 'assistant', content: result.content || '', tool_calls: result.toolCalls });
        for (var i = 0; i < result.toolCalls.length; i++) {
          var tc = result.toolCalls[i];
          var args = {};
          try { args = JSON.parse(tc.function.arguments || '{}'); } catch (e) { args = {}; }
          var out = await executeTool(tc.function.name, args);
          addToolChip((TOOL_LABEL[tc.function.name] || tc.function.name) + '：' + out.label, out.ok);
          messages.push({ role: 'tool', tool_call_id: tc.id, content: out.content.slice(0, 2600) });
        }
      } catch (e) {
        addMessage('ai', '⚠️ ' + (e && e.message ? e.message : '请求失败'));
        setStatus('请求失败', 'err');
        break;
      }
    }
  }

  function setBusy(v) {
    busy = v;
    $('btn-send').disabled = v;
    $('input').disabled = v;
    if (!v) $('input').focus();
  }

  async function send(text) {
    var value = String(text != null ? text : $('input').value).trim();
    if (!value || busy) return;
    if (!cfg.deepseekKey) { openSettings(); toast('请先填写 DeepSeek API Key'); return; }
    var welcome = $('welcome');
    if (welcome) welcome.remove();
    $('input').value = '';
    autoResize();
    setBusy(true);
    try { await runAgent(value); } finally { setBusy(false); }
  }

  function autoResize() {
    var el = $('input');
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 110) + 'px';
  }

  /* ---------------- 设置与事件 ---------------- */
  function openSettings() {
    $('cfg-deepseek').value = cfg.deepseekKey || '';
    $('cfg-base').value = cfg.deepseekBase || '';
    $('cfg-model').value = cfg.model || '';
    $('cfg-web').value = cfg.amapWebKey || '';
    $('cfg-js').value = cfg.amapJsKey || '';
    $('cfg-sec').value = cfg.securityCode || '';
    $('settings-modal').hidden = false;
  }

  function closeSettings() { $('settings-modal').hidden = true; }

  function saveSettings() {
    var oldJs = cfg.amapJsKey;
    saveConfig({
      deepseekKey: $('cfg-deepseek').value.trim(),
      deepseekBase: $('cfg-base').value.trim() || 'https://api.deepseek.com',
      model: $('cfg-model').value.trim() || 'deepseek-chat',
      amapWebKey: $('cfg-web').value.trim(),
      amapJsKey: $('cfg-js').value.trim(),
      securityCode: $('cfg-sec').value.trim()
    });
    closeSettings();
    toast('配置已保存');
    if (oldJs !== cfg.amapJsKey && map) {
      toast('JS API Key 已变更，即将刷新页面', 1600);
      setTimeout(function () { location.reload(); }, 900);
      return;
    }
    setStatus(cfg.amapJsKey && cfg.securityCode ? '配置已就绪' : '仅 REST 可用', cfg.amapJsKey && cfg.securityCode ? 'ok' : '');
  }

  function bind() {
    $('input').addEventListener('input', autoResize);
    $('input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    $('btn-send').addEventListener('click', function () { send(); });
    $('suggestions').addEventListener('click', function (e) {
      if (e.target.classList.contains('chip')) send(e.target.textContent);
    });
    $('chat').addEventListener('click', function (e) {
      var card = e.target.closest('.cap-card');
      if (card) send(card.dataset.prompt);
    });
    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () { switchTab(t.dataset.tab); });
    });
    $('btn-theme').addEventListener('click', function () { setTheme(cfg.theme === 'dark' ? 'light' : 'dark'); });
    $('btn-settings').addEventListener('click', openSettings);
    $('btn-open-settings').addEventListener('click', openSettings);
    $('btn-save-config').addEventListener('click', saveSettings);
    $('settings-modal').addEventListener('click', function (e) { if (e.target.dataset.close) closeSettings(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('settings-modal').hidden) closeSettings(); });
    $('btn-clear').addEventListener('click', function () {
      history = [];
      $('chat').innerHTML = welcomeHTML;
      toast('对话已清空');
    });
    $('btn-mode').addEventListener('click', function () { setMapMode(cfg.viewMode === '3D' ? '2D' : '3D'); });
    $('btn-locate').addEventListener('click', function () {
      if (!map || !window.AMap.Geolocation) return toast('交互地图或定位插件未就绪');
      var geo = new window.AMap.Geolocation({ enableHighAccuracy: true, timeout: 10000 });
      geo.getCurrentPosition(function (status, result) {
        if (status !== 'complete' || !result.position) return toast('定位失败，请检查权限');
        var p = [result.position.lng, result.position.lat];
        map.setZoomAndCenter(15, p);
        markers.push({ name: '当前位置', location: p, address: result.formattedAddress || '' });
        renderMap();
        toast('已定位当前位置');
      });
    });
    $('btn-clear-map').addEventListener('click', function () { markers = []; route = null; renderMap(); toast('已清除地图标注'); });
    $('trace-clear').addEventListener('click', function () { traceItems = []; renderTrace(); });
  }

  function boot() {
    mapHint = $('map-hint');
    document.documentElement.dataset.theme = cfg.theme;
    welcomeHTML = $('chat').innerHTML;
    bind();
    renderTrace();
    syncModeBtn();
    setStatus(cfg.amapJsKey && cfg.securityCode ? '就绪' : '仅 REST 可用', cfg.amapJsKey && cfg.securityCode ? 'ok' : '');
    if (cfg.amapJsKey && cfg.securityCode) {
      switchTab('interactive');
      mountMap().then(function (ok) { setStatus(ok ? '交互地图就绪' : '静态地图兜底', ok ? 'ok' : 'err'); });
    } else {
      showMapHint('请在设置中配置 JS API Key 与安全密钥后使用交互地图');
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
