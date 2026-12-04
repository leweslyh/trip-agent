/* ===================================================================
   map.js —— 右侧地图视图
   · 交互地图：高德 JS API 2.0（2D / 3D）
   · 静态地图：高德 Web 服务静态图
   · 地铁图：高德地铁图 JS API（Beta）
   =================================================================== */
(function (global) {
  'use strict';

  var Trip = global.Trip = global.Trip || {};
  var Config = Trip.Config;
  var Bus = Trip.Bus;
  var Rest = Trip.Rest;

  var els = {};
  var state = {
    mode: 'none',          // none | static | interactive
    amap: null,
    map: null,
    loading: null,
    markers: [],
    routeOverlays: [],
    cityCenter: null,
    pendingMarkers: null
  };

  var subway = {
    loading: null,
    inst: null,
    city: null,
    pending: null,
    ready: false
  };

  var SUBWAY_CITIES = [
    { name: '北京', adcode: '110000' },
    { name: '上海', adcode: '310000' },
    { name: '广州', adcode: '440100' },
    { name: '深圳', adcode: '440300' },
    { name: '成都', adcode: '510100' },
    { name: '杭州', adcode: '330100' },
    { name: '武汉', adcode: '420100' },
    { name: '南京', adcode: '320100' }
  ];

  /* ---------------------------- DOM ---------------------------- */
  function cacheDom() {
    els.container = document.getElementById('amapContainer');
    els.staticImg = document.getElementById('staticMapImg');
    els.staticTip = document.getElementById('staticTip');
    els.ph = document.getElementById('mapPh');
    els.phTitle = document.getElementById('phTitle');
    els.phDesc = document.getElementById('phDesc');
    els.phBtn = document.getElementById('phBtn');
    els.subwayBox = document.getElementById('subwayContainer');
    els.metroPh = document.getElementById('metroPh');
    els.metroMsg = document.getElementById('metroMsg');
    els.metroRetry = document.getElementById('metroRetry');
    els.chips = document.getElementById('cityChips');
  }

  function setMode(mode) {
    if (state.mode === mode) return;
    state.mode = mode;
    Bus.emit('map:mode', mode);
  }

  function placeholder(title, descHtml, btnLabel, onBtn) {
    if (!els.ph) return;
    els.ph.hidden = false;
    els.phTitle.textContent = title;
    els.phDesc.innerHTML = descHtml;
    if (btnLabel) {
      els.phBtn.hidden = false;
      els.phBtn.textContent = btnLabel;
      els.phBtn.onclick = onBtn || null;
    } else {
      els.phBtn.hidden = true;
      els.phBtn.onclick = null;
    }
  }

  function hidePlaceholder() {
    if (els.ph) els.ph.hidden = true;
  }

  function styleFor(theme) {
    return theme === 'dark' ? 'amap://styles/dark' : 'amap://styles/normal';
  }

  /* ---------------------------- JS API 加载 ---------------------------- */
  function loadAMap(cfg) {
    if (global.AMap && global.AMap.Map) return Promise.resolve(global.AMap);
    if (state.loading) return state.loading;

    state.loading = new Promise(function (resolve, reject) {
      if (cfg.amapSecurityCode) {
        global._AMapSecurityConfig = { securityJsCode: String(cfg.amapSecurityCode).trim() };
      }
      var script = document.createElement('script');
      script.async = true;
      script.src = 'https://webapi.amap.com/maps?v=2.0&key=' + encodeURIComponent(String(cfg.amapJsKey).trim()) +
        '&plugin=AMap.Scale,AMap.ToolBar';
      script.onload = function () {
        if (global.AMap && global.AMap.Map) resolve(global.AMap);
        else reject(new Error('高德 JS API 已加载但初始化失败，请检查 Key 类型是否为「Web 端(JS API)」'));
      };
      script.onerror = function () {
        reject(new Error('高德 JS API 脚本加载失败，请检查网络、Key 与安全密钥'));
      };
      document.head.appendChild(script);
    }).catch(function (err) {
      state.loading = null;
      throw err;
    });

    return state.loading;
  }

  /* ---------------------------- 交互地图 ---------------------------- */
  function ensureInteractive() {
    var cfg = Config.get();
    if (!String(cfg.amapJsKey || '').trim()) {
      return Promise.reject(new Error('未配置高德 Web 端 JS API Key'));
    }
    if (state.map) return Promise.resolve(state.map);

    return loadAMap(cfg).then(function (AMap) {
      state.amap = AMap;
      return new Promise(function (resolve, reject) {
        try {
          var map = new AMap.Map(els.container, {
            zoom: 12,
            center: [114.0579, 22.5431],
            viewMode: cfg.viewMode === '3D' ? '3D' : '2D',
            pitch: cfg.viewMode === '3D' ? 50 : 0,
            mapStyle: styleFor(cfg.theme),
            resizeEnable: true,
            showLabel: true
          });
          state.map = map;

          try {
            map.addControl(new AMap.Scale({ position: 'LB' }));
          } catch (e) { /* 插件缺失时忽略 */ }

          var settled = false;
          map.on('complete', function () {
            if (settled) return;
            settled = true;
            onInteractiveReady();
            resolve(map);
          });
          setTimeout(function () {
            if (settled) return;
            settled = true;
            onInteractiveReady();
            resolve(map);
          }, 2000);
        } catch (e) {
          reject(new Error('交互地图创建失败：' + (e && e.message ? e.message : e)));
        }
      });
    });
  }

  function onInteractiveReady() {
    if (els.staticImg) els.staticImg.hidden = true;
    if (els.staticTip) els.staticTip.hidden = true;
    hidePlaceholder();
    setMode('interactive');
    Bus.emit('map:ready', state.map);
    if (state.pendingMarkers) {
      var list = state.pendingMarkers;
      state.pendingMarkers = null;
      setMarkers(list);
    }
  }

  function centerOnCity(city) {
    if (!city) return Promise.resolve(null);
    if (!Config.hasRest()) return Promise.resolve(null);
    return Rest.district(city).then(function (d) {
      if (!d || !d.center) return null;
      var c = d.center.split(',').map(Number);
      state.cityCenter = c;
      if (state.map) state.map.setZoomAndCenter(Number(d.level === 'country' ? 6 : 11), c);
      return d;
    }).catch(function () { return null; });
  }

  /* ---------------------------- 覆盖物 ---------------------------- */
  function clearMarkers() {
    if (state.map && state.markers.length) {
      try { state.map.remove(state.markers); } catch (e) {}
    }
    state.markers = [];
  }

  function clearRoute() {
    if (state.map && state.routeOverlays.length) {
      try { state.map.remove(state.routeOverlays); } catch (e) {}
    }
    state.routeOverlays = [];
  }

  function clearOverlays() {
    clearMarkers();
    clearRoute();
  }

  function openInfo(poi, index, position) {
    if (!state.map || !state.amap) return;
    var AMap = state.amap;
    var html = '<div class="amap-iw">' +
      '<h5><i>' + index + '</i>' + escapeHtml(poi.name || '') + '</h5>' +
      (poi.address ? '<p>' + escapeHtml(poi.address) + '</p>' : '') +
      (poi.type ? '<p>' + escapeHtml(poi.type) + '</p>' : '') +
      (poi.tel ? '<p>电话：' + escapeHtml(poi.tel) + '</p>' : '') +
      (poi.distance ? '<p>距离：' + escapeHtml(String(poi.distance)) + ' 米</p>' : '') +
      '</div>';
    if (!state.infoWin) {
      state.infoWin = new AMap.InfoWindow({ isCustom: false, offset: new AMap.Pixel(0, -30), closeWhenClickMap: true });
    }
    state.infoWin.setContent(html);
    state.infoWin.open(state.map, position);
  }

  function setMarkers(list) {
    list = (list || []).filter(function (p) { return p && p.location; });

    if (state.mode !== 'interactive' || !state.map) {
      // 静态模式：用静态地图展示前几个点位
      if (list.length && Config.hasRest() && state.mode !== 'interactive') {
        try {
          showStaticMap({ center: list[0].location, zoom: 13, markers: list.map(function (p) { return p.location; }) });
        } catch (e) { /* 忽略 */ }
      }
      state.pendingMarkers = list;
      return { mode: state.mode, count: 0, note: '当前不是交互地图，已用静态图展示点位' };
    }

    var AMap = state.amap;
    clearMarkers();
    var self = this;
    list.slice(0, 12).forEach(function (poi, i) {
      var pos = String(poi.location).split(',').map(Number);
      if (!isFinite(pos[0]) || !isFinite(pos[1])) return;
      var marker = new AMap.Marker({
        position: pos,
        offset: new AMap.Pixel(-13, -34),
        title: poi.name || '',
        content: '<div class="amap-pin"><span>' + (i + 1) + '</span></div>',
        zIndex: 120 + i,
        extData: poi
      });
      marker.on('click', function () { openInfo(poi, i + 1, pos); });
      marker.setMap(state.map);
      state.markers.push(marker);
    });

    if (state.markers.length) {
      state.map.setFitView(state.markers, false, [70, 70, 90, 110], 15);
    }
    return { mode: 'interactive', count: state.markers.length };
  }

  function drawRoute(path) {
    if (!state.map || !state.amap || !path || path.length < 2) return false;
    var AMap = state.amap;
    clearRoute();

    var line = new AMap.Polyline({
      path: path,
      strokeColor: '#12b7a2',
      strokeOpacity: 0.92,
      strokeWeight: 6,
      strokeStyle: 'solid',
      lineJoin: 'round',
      lineCap: 'round',
      showDir: true,
      zIndex: 90
    });
    line.setMap(state.map);
    state.routeOverlays.push(line);

    var start = new AMap.Marker({
      position: path[0], offset: new AMap.Pixel(-14, -14), zIndex: 110,
      content: '<div class="amap-flag start">起</div>'
    });
    var end = new AMap.Marker({
      position: path[path.length - 1], offset: new AMap.Pixel(-14, -14), zIndex: 110,
      content: '<div class="amap-flag end">终</div>'
    });
    start.setMap(state.map);
    end.setMap(state.map);
    state.routeOverlays.push(start, end);

    state.map.setFitView([line], false, [70, 70, 90, 90], 16);
    return true;
  }

  /* ---------------------------- 静态地图 ---------------------------- */
  function showStaticMap(opt) {
    if (state.mode === 'interactive') return { mode: 'interactive', skipped: true };
    var url = Rest.staticMapUrl(opt || {});
    els.staticImg.src = url;
    els.staticImg.hidden = false;
    if (els.staticTip) els.staticTip.hidden = false;
    hidePlaceholder();
    setMode('static');
    return { mode: 'static', imageUrl: url };
  }

  function renderStaticDefault() {
    var cfg = Config.get();
    var city = cfg.city || '深圳';
    return Rest.district(city).then(function (d) {
      if (!d || !d.center) throw new Error('无法解析城市中心：' + city + '，请调整默认城市');
      state.cityCenter = d.center.split(',').map(Number);
      return showStaticMap({ center: d.center, zoom: 11 });
    });
  }

  /* ---------------------------- 对外控制 ---------------------------- */
  function control(opt) {
    opt = opt || {};
    return ensureInteractive().then(function (map) {
      if (opt.viewMode) setViewMode(opt.viewMode);
      if (opt.clear) clearOverlays();

      if (opt.center) {
        var c = String(opt.center).split(',').map(Number);
        if (c.length === 2 && isFinite(c[0]) && isFinite(c[1])) {
          if (opt.zoom) map.setZoomAndCenter(Number(opt.zoom), c);
          else map.setCenter(c);
        }
      } else if (opt.zoom) {
        map.setZoom(Number(opt.zoom));
      }

      var markerCount = 0;
      if (opt.markers && opt.markers.length) {
        var r = setMarkers(opt.markers);
        markerCount = r.count || 0;
      }
      var routeDrawn = false;
      if (opt.route && opt.route.length > 1) routeDrawn = drawRoute(opt.route);

      return {
        mode: 'interactive',
        zoom: map.getZoom(),
        center: map.getCenter().toArray ? map.getCenter().toArray() : null,
        markers: markerCount,
        routeDrawn: routeDrawn
      };
    });
  }

  function setViewMode(mode) {
    var m = String(mode || '').toUpperCase() === '3D' ? '3D' : '2D';
    Config.save({ viewMode: m });
    if (state.map) {
      try {
        state.map.setStatus({ viewMode: m });
        if (m === '3D') {
          state.map.setPitch(50);
          state.map.setRotation(15);
        } else {
          state.map.setPitch(0);
          state.map.setRotation(0);
        }
      } catch (e) { /* 低版本忽略 */ }
    }
    Bus.emit('map:viewmode', m);
    return m;
  }

  function applyTheme(theme) {
    if (state.map) {
      try { state.map.setMapStyle(styleFor(theme)); } catch (e) {}
    }
  }

  function zoomBy(delta) {
    if (!state.map) return false;
    var z = Number(state.map.getZoom()) + delta;
    z = Math.max(3, Math.min(19, z));
    state.map.setZoom(z);
    return true;
  }

  function reset() {
    if (!state.map) return false;
    clearOverlays();
    var c = state.cityCenter || [114.0579, 22.5431];
    state.map.setZoomAndCenter(11, c);
    try {
      state.map.setPitch(state.map.getStatus && state.map.getStatus().viewMode === '3D' ? 50 : 0);
    } catch (e) {}
    return true;
  }

  /* ---------------------------- 地铁图 ---------------------------- */
  function subwayAdcode(adcode) {
    var s = String(adcode || '');
    return s.length >= 6 ? s.slice(0, 4) : s;
  }

  function resolveSubwayAdcode(city) {
    var found = SUBWAY_CITIES.filter(function (c) { return c.name === city; })[0];
    if (found) return Promise.resolve(subwayAdcode(found.adcode));
    if (Config.hasRest()) {
      return Rest.district(city).then(function (d) {
        return d && d.adcode ? subwayAdcode(d.adcode) : '';
      }).catch(function () { return ''; });
    }
    return Promise.resolve('');
  }

  function renderChips(activeCity) {
    if (!els.chips) return;
    els.chips.innerHTML = '';
    SUBWAY_CITIES.forEach(function (c) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = c.name;
      if (activeCity === c.name) btn.className = 'active';
      btn.addEventListener('click', function () { showSubway(c.name); });
      els.chips.appendChild(btn);
    });
  }

  function metroFallback(msg) {
    if (!els.metroPh) return;
    els.metroPh.hidden = false;
    els.metroMsg.textContent = msg;
    Bus.emit('map:metro', { ok: false, message: msg });
  }

  function loadSubwayLib() {
    if (typeof global.subway === 'function') return Promise.resolve();
    if (subway.loading) return subway.loading;

    var key = String(Config.get().amapJsKey || '').trim();
    if (!key) return Promise.reject(new Error('未配置高德 Web 端 JS API Key，无法加载地铁图'));

    subway.loading = new Promise(function (resolve, reject) {
      var cbName = '__tripSubwayCb_' + Math.random().toString(36).slice(2);
      var settled = false;
      global[cbName] = function () {
        settled = true;
        if (typeof global.subway === 'function') resolve();
        else reject(new Error('地铁图脚本回调异常'));
      };
      var s = document.createElement('script');
      s.async = true;
      s.src = 'https://webapi.amap.com/subway?v=1.0&key=' + encodeURIComponent(key) + '&callback=' + cbName;
      s.onerror = function () {
        if (!settled) { settled = true; reject(new Error('地铁图脚本加载失败（检查 Web 端 Key 或网络）')); }
      };
      s.onload = function () {
        setTimeout(function () {
          if (settled) return;
          settled = true;
          if (typeof global.subway === 'function') resolve();
          else reject(new Error('地铁图脚本已加载但未初始化，Key 可能未开通该产品'));
        }, 400);
      };
      document.head.appendChild(s);
    }).catch(function (err) {
      subway.loading = null;
      throw err;
    });

    return subway.loading;
  }

  function showSubway(city, opt) {
    opt = opt || {};
    renderChips(city);

    if (!Config.hasJsApi()) {
      metroFallback('未配置高德 Web 端 JS API Key，地铁图不可用。请先在右上角「配置」中填入。');
      return Promise.resolve({ ok: false, error: '未配置 JS API Key' });
    }

    subway.pending = (opt.from || opt.to) ? { from: opt.from || '', to: opt.to || '' } : null;

    return new Promise(function (resolve) {
      // 等视图切换完成、容器有尺寸后再初始化
      setTimeout(function () {
        loadSubwayLib().then(function () {
          if (subway.inst && subway.city === city) {
            applyPendingRoute();
            resolve({ ok: true, city: city, reused: true });
            return;
          }
          return resolveSubwayAdcode(city).then(function (adcode) {
            try {
              els.subwayBox.innerHTML = '';
              els.metroPh.hidden = true;
              var inst = global.subway('subwayContainer', { adcode: adcode, easy: 1 });
              subway.inst = inst;
              subway.city = city;

              var done = false;
              inst.event.on('subway.complete', function () {
                done = true;
                clearTimeout(timer);
                subway.ready = true;
                applyPendingRoute();
                Bus.emit('map:metro', { ok: true, city: city });
                resolve({ ok: true, city: city, note: '已显示 ' + city + ' 地铁图（高德地铁图 JS API）' });
              });

              var timer = setTimeout(function () {
                if (done) return;
                metroFallback('地铁图加载超时：该城市可能没有地铁图数据，或当前 Key 无此产品权限。');
                resolve({ ok: false, error: '地铁图加载超时' });
              }, 10000);
            } catch (e) {
              metroFallback('地铁图初始化失败：' + (e && e.message ? e.message : e));
              resolve({ ok: false, error: String(e && e.message ? e.message : e) });
            }
          });
        }).catch(function (err) {
          metroFallback(err.message);
          resolve({ ok: false, error: err.message });
        });
      }, 90);
    });
  }

  function applyPendingRoute() {
    var pr = subway.pending;
    if (!pr || !subway.inst) return;
    try {
      if (pr.from) subway.inst.setStart(pr.from);
      if (pr.to) subway.inst.setEnd(pr.to);
      if (pr.from && pr.to) subway.inst.route(pr.from, pr.to);
    } catch (e) { /* 站点名不在图中时忽略 */ }
    subway.pending = null;
  }

  /* ---------------------------- 启动 ---------------------------- */
  function boot() {
    cacheDom();
    renderChips('');
    if (els.staticImg) {
      els.staticImg.onerror = function () {
        if (state.mode !== 'static') return;
        placeholder('静态地图加载失败', '请检查高德 Web 服务 Key 的权限与默认城市。<br>Key 错误时高德会返回错误 JSON 而不是图片。', '打开配置', function () { Bus.emit('config:open'); });
      };
      els.staticImg.onload = function () {
        if (state.mode === 'static') hidePlaceholder();
      };
    }
    if (els.metroRetry) {
      els.metroRetry.addEventListener('click', function () {
        showSubway(subway.city || Config.get().city || '深圳');
      });
    }

    var cfg = Config.get();

    if (cfg.amapJsKey) {
      ensureInteractive()
        .then(function () { return centerOnCity(cfg.city); })
        .then(function () {
          Bus.emit('map:mode', 'interactive');
        })
        .catch(function (err) {
          failInteractive(err);
        });
      return;
    }

    if (cfg.amapRestKey) {
      renderStaticDefault().catch(function (err) {
        placeholder('静态地图未加载', escapeHtml(err.message) + '<br>请检查 Web 服务 Key 与默认城市。', '打开配置', function () { Bus.emit('config:open'); });
      });
      return;
    }

    placeholder(
      '尚未配置高德 Key',
      '填「Web 端 JS API Key + 安全密钥」可启用可交互地图；<br>仅填「Web 服务 Key」则使用静态地图。',
      '打开配置',
      function () { Bus.emit('config:open'); }
    );
  }

  function failInteractive(err) {
    var msg = escapeHtml(err && err.message ? err.message : String(err));
    if (Config.hasRest()) {
      placeholder('交互地图加载失败', msg + '<br>已回退到静态地图，可在配置中修正 Key。', '打开配置', function () { Bus.emit('config:open'); });
      renderStaticDefault().catch(function (e) {
        placeholder('地图不可用', msg + '<br>' + escapeHtml(e.message), '打开配置', function () { Bus.emit('config:open'); });
      });
    } else {
      placeholder('交互地图加载失败', msg + '<br>请检查 Web 端 Key、安全密钥与网络。', '打开配置', function () { Bus.emit('config:open'); });
    }
    Bus.emit('map:mode', 'none');
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------------------------- 导出 ---------------------------- */
  Trip.MapView = {
    boot: boot,
    state: state,
    ensureInteractive: ensureInteractive,
    setMarkers: setMarkers,
    drawRoute: drawRoute,
    showStaticMap: showStaticMap,
    renderStaticDefault: renderStaticDefault,
    control: control,
    setViewMode: setViewMode,
    applyTheme: applyTheme,
    zoomBy: zoomBy,
    reset: reset,
    clearOverlays: clearOverlays,
    centerOnCity: centerOnCity,
    showSubway: showSubway,
    mode: function () { return state.mode; },
    placeholder: placeholder
  };
})(window);
