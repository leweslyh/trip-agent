/* DeepSeek 导航页原有交互 + 出行助手补丁 */
(function () {
  'use strict';

  var RESOURCES = [
    { name: 'DeepSeek 官网', category: '官方产品', desc: '对话体验与最新模型入口', url: 'https://chat.deepseek.com', tags: ['对话', '官方'] },
    { name: 'DeepSeek API 文档', category: '开发文档', desc: 'Chat Completions、Function Calling 与模型说明', url: 'https://api-docs.deepseek.com', tags: ['API', 'Function Calling'] },
    { name: 'DeepSeek Platform', category: '开发工具', desc: '创建 API Key、查看用量与模型权限', url: 'https://platform.deepseek.com', tags: ['Key', '控制台'] },
    { name: 'deepseek-ai GitHub', category: '开源项目', desc: '模型仓库、推理框架与示例工程', url: 'https://github.com/deepseek-ai', tags: ['GitHub', '开源'] },
    { name: 'DeepSeek-V3 技术报告', category: '论文资料', desc: '模型架构、训练策略与评测结果', url: 'https://github.com/deepseek-ai/DeepSeek-V3', tags: ['论文', 'V3'] },
    { name: 'DeepSeek-R1 技术报告', category: '论文资料', desc: '强化学习与推理能力研究', url: 'https://github.com/deepseek-ai/DeepSeek-R1', tags: ['论文', '推理'] },
    { name: 'API 快速开始', category: '开发文档', desc: '鉴权、请求格式与常见错误码', url: 'https://api-docs.deepseek.com/quick_start', tags: ['入门', 'API'] },
    { name: 'Function Calling 指南', category: '开发文档', desc: '工具定义、参数回填与多轮调用', url: 'https://api-docs.deepseek.com/guides/function_calling', tags: ['工具', 'Agent'] },
    { name: '开发者社区', category: '社区讨论', desc: '问题排查、经验分享与案例讨论', url: 'https://github.com/deepseek-ai', tags: ['社区', '问答'] },
    { name: '模型价格与配额', category: '开发工具', desc: '查看模型计费、上下文长度与速率限制', url: 'https://platform.deepseek.com', tags: ['价格', '配额'] }
  ];

  var LS_KEY = 'liuhengrui.trip-agent.config.v1';
  var DEFAULTS = {
    deepseekKey: '',
    deepseekBase: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    amapWebKey: '',
    amapJsKey: '',
    securityCode: ''
  };

  var cfg = loadConfig();
  var state = { category: '全部', keyword: '', sort: 'default' };
  var mapInstance = null;
  var lastMarkers = [];
  var lastRoute = null;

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

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------------- 原有导航页 ---------------- */
  function renderResources() {
    var grid = document.getElementById('resourceGrid');
    if (!grid) return;
    var list = RESOURCES.filter(function (r) {
      var catOk = state.category === '全部' || r.category === state.category;
      var hay = (r.name + ' ' + r.desc + ' ' + r.tags.join(' ')).toLowerCase();
      return catOk && hay.indexOf(state.keyword.toLowerCase()) >= 0;
    });
    if (state.sort === 'name') list.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh-CN'); });
    if (state.sort === 'category') list.sort(function (a, b) { return a.category.localeCompare(b.category, 'zh-CN'); });

    grid.innerHTML = list.map(function (r) {
      return '<article class="resource-card">' +
        '<div class="resource-top"><span class="resource-category">' + esc(r.category) + '</span></div>' +
        '<h3>' + esc(r.name) + '</h3><p>' + esc(r.desc) + '</p>' +
        '<div class="resource-tags">' + r.tags.map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('') + '</div>' +
        '<a href="' + esc(r.url) + '" target="_blank" rel="noopener noreferrer">访问资源 ↗</a>' +
        '</article>';
    }).join('');

    var empty = document.getElementById('emptyState');
    if (empty) empty.hidden = list.length > 0;
    var count = document.getElementById('resultCount');
    if (count) count.textContent = '共 ' + list.length + ' 个资源';
    var statResources = document.getElementById('statResources');
    if (statResources) statResources.textContent = String(RESOURCES.length);
    var statCategories = document.getElementById('statCategories');
    if (statCategories) {
      statCategories.textContent = String(RESOURCES.reduce(function (acc, r) {
        if (acc.indexOf(r.category) < 0) acc.push(r.category);
        return acc;
      }, []).length);
    }
  }

  function renderPills() {
    var pills = document.getElementById('categoryPills');
    if (!pills) return;
    var cats = ['全部'];
    RESOURCES.forEach(function (r) { if (cats.indexOf(r.category) < 0) cats.push(r.category); });
    pills.innerHTML = cats.map(function (c) {
      return '<button type="button" class="pill' + (c === state.category ? ' active' : '') + '" data-category="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');
  }

  function initGallery() {
    renderPills();
    renderResources();

    document.querySelectorAll('[data-search]').forEach(function (el) {
      el.addEventListener('input', function () {
        state.keyword = el.value.trim();
        document.querySelectorAll('[data-search]').forEach(function (other) {
          if (other !== el) other.value = el.value;
        });
        renderResources();
      });
    });

    var pills = document.getElementById('categoryPills');
    if (pills) pills.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-category]');
      if (!btn) return;
      state.category = btn.dataset.category;
      renderPills();
      renderResources();
    });

    var sort = document.getElementById('sortSelect');
    if (sort) sort.addEventListener('change', function () { state.sort = sort.value; renderResources(); });

    var reset = document.getElementById('resetBtn');
    if (reset) reset.addEventListener('click', function () {
      state = { category: '全部', keyword: '', sort: 'default' };
      document.querySelectorAll('[data-search]').forEach(function (el) { el.value = ''; });
      if (sort) sort.value = 'default';
      renderPills();
      renderResources();
    });

    var top = document.getElementById('backToTop');
    if (top) top.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
        e.preventDefault();
        var hero = document.getElementById('heroSearch');
        if (hero) hero.focus();
      }
    });
  }

  /* ---------------- 出行助手面板 ---------------- */
  function injectAgent() {
    if (document.getElementById('lhrAgentPanel')) return;
    var style = document.createElement('style');
    style.textContent =
      '#lhrAgentToggle{position:fixed;right:22px;bottom:22px;z-index:9998;border:0;border-radius:999px;padding:12px 18px;background:#0f766e;color:#fff;font:14px/1 inherit;cursor:pointer;box-shadow:0 8px 24px rgba(15,118,110,.35)}' +
      '#lhrAgentPanel{position:fixed;right:22px;bottom:22px;width:430px;max-width:calc(100vw - 28px);height:610px;max-height:calc(100vh - 40px);z-index:9999;display:none;flex-direction:column;background:#fff;border:1px solid #e2e8f0;border-radius:16px;box-shadow:0 24px 60px rgba(15,23,42,.25);overflow:hidden;font:13px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif;color:#0f172a}' +
      '#lhrAgentPanel.open{display:flex}' +
      '.lhr-head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #e2e8f0;background:linear-gradient(135deg,#f0fdfa,#fff)}' +
      '.lhr-head b{flex:1;font-size:14px}' +
      '.lhr-head button{border:1px solid #cbd5e1;background:#fff;border-radius:7px;padding:4px 8px;cursor:pointer;font:inherit}' +
      '.lhr-tabs{display:flex;gap:4px;padding:8px 10px;border-bottom:1px solid #e2e8f0}' +
      '.lhr-tabs button{flex:1;border:0;background:#f1f5f9;border-radius:7px;padding:6px;cursor:pointer;font:inherit}' +
      '.lhr-tabs button.active{background:#0f766e;color:#fff}' +
      '.lhr-body{flex:1;min-height:0;display:flex;flex-direction:column}' +
      '.lhr-pane{flex:1;min-height:0;overflow:auto;padding:10px;display:none}' +
      '.lhr-pane.active{display:block}' +
      '#lhrMapPane{padding:0;background:#eef2f7}' +
      '#lhrMap{width:100%;height:100%;min-height:360px}' +
      '.lhr-msg{margin:0 0 10px;padding:8px 10px;border-radius:10px;background:#f1f5f9;white-space:pre-wrap}' +
      '.lhr-msg.user{background:#0f766e;color:#fff;margin-left:36px}' +
      '.lhr-chip{padding:5px 9px;margin:0 0 6px;border-radius:999px;background:#ecfdf5;color:#047857;font-size:12px;display:inline-block}' +
      '.lhr-chip.err{background:#fef2f2;color:#b91c1c}' +
      '.lhr-composer{border-top:1px solid #e2e8f0;padding:8px;display:flex;gap:6px;align-items:flex-end}' +
      '.lhr-composer textarea{flex:1;min-height:42px;max-height:110px;resize:vertical;border:1px solid #cbd5e1;border-radius:9px;padding:8px;font:inherit}' +
      '.lhr-composer button{border:0;border-radius:9px;padding:9px 12px;background:#0f766e;color:#fff;cursor:pointer;font:inherit}' +
      '.lhr-settings{padding:10px;border-bottom:1px solid #e2e8f0;background:#f8fafc;display:none}' +
      '.lhr-settings.open{display:block}' +
      '.lhr-settings label{display:block;margin:6px 0 2px;font-size:12px;color:#475569}' +
      '.lhr-settings input{width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:7px;padding:6px;font:inherit}';
    document.head.appendChild(style);

    var toggle = document.createElement('button');
    toggle.id = 'lhrAgentToggle';
    toggle.type = 'button';
    toggle.textContent = '出行助手';

    var panel = document.createElement('section');
    panel.id = 'lhrAgentPanel';
    panel.innerHTML =
      '<div class="lhr-head"><b>出行助手 · 刘恒瑞</b>' +
      '<button type="button" id="lhrSetBtn">设置</button>' +
      '<button type="button" id="lhrCloseBtn">关闭</button></div>' +
      '<div class="lhr-settings" id="lhrSettings">' +
      '<label>DeepSeek API Key</label><input id="lhrDsKey" type="password" placeholder="sk-..." />' +
      '<label>接口地址</label><input id="lhrDsBase" value="https://api.deepseek.com" />' +
      '<label>模型</label><input id="lhrModel" value="deepseek-chat" />' +
      '<label>高德 Web 服务 Key</label><input id="lhrWebKey" type="password" />' +
      '<label>高德 JS API Key</label><input id="lhrJsKey" type="password" />' +
      '<label>安全密钥 securityJsCode</label><input id="lhrSec" type="password" />' +
      '<button type="button" id="lhrSaveCfg" style="margin-top:8px">保存配置</button></div>' +
      '<div class="lhr-tabs"><button type="button" class="active" data-pane="chat">对话</button>' +
      '<button type="button" data-pane="map">地图</button>' +
      '<button type="button" data-pane="trace">轨迹</button></div>' +
      '<div class="lhr-body">' +
      '<div class="lhr-pane active" data-pane="chat" id="lhrChatPane"></div>' +
      '<div class="lhr-pane" data-pane="map" id="lhrMapPane"><div id="lhrMap"></div></div>' +
      '<div class="lhr-pane" data-pane="trace" id="lhrTracePane"></div>' +
      '</div>' +
      '<div class="lhr-composer"><textarea id="lhrInput" placeholder="例如：规划从天安门到颐和园的驾车路线"></textarea>' +
      '<button type="button" id="lhrSend">发送</button></div>';

    document.body.appendChild(toggle);
    document.body.appendChild(panel);

    toggle.addEventListener('click', function () { panel.classList.toggle('open'); });
    document.getElementById('lhrCloseBtn').addEventListener('click', function () { panel.classList.remove('open'); });
    document.getElementById('lhrSetBtn').addEventListener('click', function () {
      var s = document.getElementById('lhrSettings');
      s.classList.toggle('open');
      document.getElementById('lhrDsKey').value = cfg.deepseekKey || '';
      document.getElementById('lhrDsBase').value = cfg.deepseekBase || '';
      document.getElementById('lhrModel').value = cfg.model || '';
      document.getElementById('lhrWebKey').value = cfg.amapWebKey || '';
      document.getElementById('lhrJsKey').value = cfg.amapJsKey || '';
      document.getElementById('lhrSec').value = cfg.securityCode || '';
    });
    document.getElementById('lhrSaveCfg').addEventListener('click', function () {
      saveConfig({
        deepseekKey: document.getElementById('lhrDsKey').value.trim(),
        deepseekBase: document.getElementById('lhrDsBase').value.trim(),
        model: document.getElementById('lhrModel').value.trim() || 'deepseek-chat',
        amapWebKey: document.getElementById('lhrWebKey').value.trim(),
        amapJsKey: document.getElementById('lhrJsKey').value.trim(),
        securityCode: document.getElementById('lhrSec').value.trim()
      });
      addChat('system', '配置已保存到本机浏览器。');
    });

    panel.querySelectorAll('[data-pane]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var name = btn.dataset.pane;
        panel.querySelectorAll('[data-pane]').forEach(function (b) { b.classList.toggle('active', b.dataset.pane === name); });
        if (name === 'map' && cfg.amapJsKey && cfg.securityCode) loadJsApi().then(function () { if (mapInstance) mapInstance.resize(); });
      });
    });

    var input = document.getElementById('lhrInput');
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    document.getElementById('lhrSend').addEventListener('click', send);
  }

  function addChat(role, text) {
    var pane = document.getElementById('lhrChatPane');
    if (!pane) return;
    var el = document.createElement('div');
    el.className = 'lhr-msg ' + role;
    el.textContent = text;
    pane.appendChild(el);
    pane.scrollTop = pane.scrollHeight;
  }

  function addChip(text, isErr) {
    var pane = document.getElementById('lhrTracePane');
    if (!pane) return;
    var el = document.createElement('div');
    el.className = 'lhr-chip' + (isErr ? ' err' : '');
    el.textContent = text;
    pane.appendChild(el);
    addChat('system', text);
  }

  function amapCall(path, params) {
    if (!cfg.amapWebKey) throw new Error('请先在设置中填写高德 Web 服务 Key');
    var sp = new URLSearchParams();
    Object.keys(params || {}).forEach(function (k) {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') sp.append(k, params[k]);
    });
    sp.append('key', cfg.amapWebKey);
    sp.append('output', 'JSON');
    return fetch('https://restapi.amap.com' + path + '?' + sp.toString())
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (String(data.status) !== '1') throw new Error('高德接口错误：' + (data.info || '未知原因'));
        return data;
      });
  }

  function coord(v, city) {
    var s = String(v || '').trim();
    var m = s.match(/^([\d.]+),([\d.]+)$/);
    if (m) return [Number(m[1]), Number(m[2])];
    return amapCall('/v3/geocode/geo', { address: s, city: city }).then(function (data) {
      var g = (data.geocodes || [])[0];
      if (!g || !g.location) throw new Error('无法解析地点：' + s);
      return g.location.split(',').map(Number);
    });
  }

  function pathOf(str) {
    return String(str || '').split(';').filter(Boolean).map(function (seg) {
      var p = seg.split(',').map(Number);
      return p.length === 2 && !isNaN(p[0]) && !isNaN(p[1]) ? p : null;
    }).filter(Boolean);
  }

  function parseRoute(mode, data) {
    var route = data.route || {};
    if (mode === 'transit') {
      var t = (route.transits || [])[0];
      if (!t) throw new Error('未找到公交方案');
      var points = [];
      (t.segments || []).forEach(function (seg) {
        if (seg.walking) (seg.walking.steps || []).forEach(function (w) { points = points.concat(pathOf(w.polyline)); });
        if (seg.bus && seg.bus.buslines && seg.bus.buslines[0]) points = points.concat(pathOf(seg.bus.buslines[0].polyline));
        if (seg.railway) points = points.concat(pathOf(seg.railway.polyline));
      });
      return { distance: t.distance, duration: t.duration, points: points };
    }
    var p = (route.paths || [])[0];
    if (!p) throw new Error('未找到可用路线');
    var pts = [];
    (p.steps || []).forEach(function (s) { pts = pts.concat(pathOf(s.polyline)); });
    return { distance: p.distance, duration: p.duration, points: pts };
  }

  var TOOLS = [
    {
      type: 'function',
      function: {
        name: 'geocode_address',
        description: '地址转经纬度并在地图标注',
        parameters: { type: 'object', properties: { address: { type: 'string' }, city: { type: 'string' } }, required: ['address'] }
      }
    },
    {
      type: 'function',
      function: {
        name: 'search_poi',
        description: '搜索地点或周边 POI',
        parameters: { type: 'object', properties: { keywords: { type: 'string' }, city: { type: 'string' }, location: { type: 'string' }, radius: { type: 'number' } }, required: ['keywords'] }
      }
    },
    {
      type: 'function',
      function: {
        name: 'plan_route',
        description: '驾车、步行、骑行或公交路径规划',
        parameters: { type: 'object', properties: { mode: { type: 'string', enum: ['driving', 'walking', 'riding', 'transit'] }, origin: { type: 'string' }, destination: { type: 'string' }, city: { type: 'string' } }, required: ['mode', 'origin', 'destination'] }
      }
    },
    {
      type: 'function',
      function: {
        name: 'query_weather',
        description: '查询城市实时天气或预报',
        parameters: { type: 'object', properties: { city: { type: 'string' }, type: { type: 'string', enum: ['now', 'forecast'] } }, required: ['city'] }
      }
    },
    {
      type: 'function',
      function: {
        name: 'show_static_map',
        description: '生成静态地图图片',
        parameters: { type: 'object', properties: { location: { type: 'string' }, zoom: { type: 'number' } }, required: [] }
      }
    }
  ];

  async function executeTool(name, args) {
    if (name === 'geocode_address') {
      var g = await coord(args.address, args.city);
      lastMarkers = [{ name: args.address, location: g }];
      lastRoute = null;
      drawMap();
      return { ok: true, label: '已定位 ' + args.address, content: JSON.stringify({ location: g.join(',') }) };
    }
    if (name === 'search_poi') {
      var data;
      if (args.location) {
        var c = await coord(args.location, args.city);
        data = await amapCall('/v3/place/around', { location: c.join(','), keywords: args.keywords, radius: args.radius || 3000, offset: 10 });
      } else {
        data = await amapCall('/v3/place/text', { keywords: args.keywords, city: args.city, offset: 10 });
      }
      var pois = (data.pois || []).slice(0, 10).map(function (p) {
        return { name: p.name, address: p.address, location: p.location };
      }).filter(function (p) { return p.location; });
      lastMarkers = pois.map(function (p) { return { name: p.name, location: p.location.split(',').map(Number) }; });
      lastRoute = null;
      drawMap();
      return { ok: true, label: '找到 ' + pois.length + ' 个地点', content: JSON.stringify({ count: pois.length, pois: pois }) };
    }
    if (name === 'plan_route') {
      var mode = args.mode || 'driving';
      var o = await coord(args.origin, args.city);
      var d = await coord(args.destination, args.city);
      var pathMap = { driving: '/v3/direction/driving', walking: '/v3/direction/walking', riding: '/v3/direction/bicycling', transit: '/v3/direction/transit/integrated' };
      if (!pathMap[mode]) throw new Error('不支持的出行方式');
      var params = { origin: o.join(','), destination: d.join(','), extensions: 'all' };
      if (mode === 'transit') { params.city = args.city || o[0]; params.cityd = args.city || d[0]; }
      var rdata = await amapCall(pathMap[mode], params);
      var route = parseRoute(mode, rdata);
      lastRoute = { points: route.points, mode: mode };
      lastMarkers = [{ name: '起点', location: o }, { name: '终点', location: d }];
      drawMap();
      return {
        ok: true,
        label: '路线 ' + Math.round(route.distance / 1000) + ' 公里 / ' + Math.round(route.duration / 60) + ' 分钟',
        content: JSON.stringify({ distance: route.distance, duration: route.duration, mode: mode })
      };
    }
    if (name === 'query_weather') {
      var adcode = /^\d{6}$/.test(args.city) ? args.city : null;
      if (!adcode) {
        var gd = await amapCall('/v3/geocode/geo', { address: args.city });
        var gg = (gd.geocodes || [])[0];
        if (!gg) throw new Error('未找到城市：' + args.city);
        adcode = gg.adcode;
      }
      var wd = await amapCall('/v3/weather/weatherInfo', { city: adcode, extensions: args.type === 'forecast' ? 'all' : 'base' });
      var item = (args.type === 'forecast' ? wd.forecasts : wd.lives)[0];
      if (!item) throw new Error('未获取到天气');
      return { ok: true, label: item.city + ' 天气已查询', content: JSON.stringify(item) };
    }
    if (name === 'show_static_map') {
      var center = args.location;
      if (!center && lastMarkers.length) center = lastMarkers[0].location.join(',');
      if (!center) throw new Error('请提供地点或先搜索地点');
      var url = 'https://restapi.amap.com/v3/staticmap?location=' + encodeURIComponent(center) +
        '&zoom=' + (args.zoom || 12) + '&size=750*500&markers=mid,0x2563eb,A:' + encodeURIComponent(center) + '&key=' + encodeURIComponent(cfg.amapWebKey);
      var pane = document.getElementById('lhrChatPane');
      var img = document.createElement('img');
      img.src = url;
      img.alt = '高德静态地图';
      img.style.cssText = 'max-width:100%;border-radius:8px;margin-top:8px';
      pane.appendChild(img);
      return { ok: true, label: '已生成静态地图', content: JSON.stringify({ center: center }) };
    }
    throw new Error('未知工具：' + name);
  }

  function loadJsApi() {
    if (window.AMap && mapInstance) return Promise.resolve(true);
    if (!cfg.amapJsKey || !cfg.securityCode) return Promise.resolve(false);
    if (window.AMap && window.AMap.Map) return Promise.resolve(true);
    window._AMapSecurityConfig = { securityJsCode: cfg.securityCode };
    return new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = 'https://webapi.amap.com/maps?v=2.0&key=' + encodeURIComponent(cfg.amapJsKey);
      s.onload = function () { resolve(!!(window.AMap && window.AMap.Map)); };
      s.onerror = function () { resolve(false); };
      document.head.appendChild(s);
    });
  }

  function drawMap() {
    if (!lastMarkers.length && !lastRoute) return;
    loadJsApi().then(function (ok) {
      if (!ok) return;
      var el = document.getElementById('lhrMap');
      if (!mapInstance) {
        mapInstance = new window.AMap.Map(el, { zoom: 12, center: lastMarkers[0] ? lastMarkers[0].location : [116.397428, 39.90923], resizeEnable: true });
      } else {
        mapInstance.clearMap();
      }
      var overlays = [];
      lastMarkers.forEach(function (m) {
        var marker = new window.AMap.Marker({ position: m.location, title: m.name });
        mapInstance.add(marker);
        overlays.push(marker);
      });
      if (lastRoute && lastRoute.points.length) {
        var line = new window.AMap.Polyline({ path: lastRoute.points, strokeColor: '#2563eb', strokeWeight: 5 });
        mapInstance.add(line);
        overlays.push(line);
      }
      if (overlays.length) mapInstance.setFitView(overlays);
    });
  }

  async function callModel(messages, tools) {
    if (!cfg.deepseekKey) throw new Error('请先在设置中填写 DeepSeek API Key');
    var base = String(cfg.deepseekBase || 'https://api.deepseek.com').replace(/\/+$/, '');
    var url = /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';
    var body = {
      model: cfg.model || 'deepseek-chat',
      messages: messages,
      stream: false,
      temperature: 0.5,
      max_tokens: 1600
    };
    if (tools && tools.length) { body.tools = tools; body.tool_choice = 'auto'; }
    var res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.deepseekKey },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      var text = await res.text();
      throw new Error('DeepSeek 接口错误（' + res.status + '）：' + text.slice(0, 200));
    }
    var data = await res.json();
    var choice = (data.choices || [])[0] || {};
    return { content: (choice.message && choice.message.content) || '', toolCalls: (choice.message && choice.message.tool_calls) || [] };
  }

  async function send() {
    var input = document.getElementById('lhrInput');
    var text = String(input.value || '').trim();
    if (!text) return;
    input.value = '';
    addChat('user', text);
    var messages = [
      { role: 'system', content: '你是出行小助手。所有地点、路线、天气等实时信息必须通过工具获取，禁止编造。用简体中文简洁回答，并在结果已上图时说明。' },
      { role: 'user', content: text }
    ];
    for (var round = 0; round < 4; round++) {
      try {
        var result = await callModel(messages, round < 3 ? TOOLS : []);
        if (result.content) addChat('ai', result.content);
        if (!result.toolCalls.length) break;
        messages.push({ role: 'assistant', content: result.content || '', tool_calls: result.toolCalls });
        for (var i = 0; i < result.toolCalls.length; i++) {
          var tc = result.toolCalls[i];
          var args = {};
          try { args = JSON.parse(tc.function.arguments || '{}'); } catch (e) { args = {}; }
          try {
            var out = await executeTool(tc.function.name, args);
            addChip('✓ ' + out.label, false);
            messages.push({ role: 'tool', tool_call_id: tc.id, content: out.content });
          } catch (e) {
            var msg = e && e.message ? e.message : '工具调用失败';
            addChip('✗ ' + msg, true);
            messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify({ error: msg }) });
          }
        }
      } catch (err) {
        addChat('ai', '⚠️ ' + (err && err.message ? err.message : '请求失败'));
        break;
      }
    }
  }

  function boot() {
    initGallery();
    injectAgent();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
