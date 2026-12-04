/* 高德 JS API 2.0：交互地图（2D/3D）与地铁图，仅使用 JS API Key */
(function () {
  'use strict';

  var JS_SCRIPT_ID = 'xl-amap-js';
  var SUBWAY_SCRIPT_ID = 'xl-subway-sdk';
  var PLUGINS = ['AMap.ToolBar', 'AMap.Scale', 'AMap.Geolocation', 'AMap.AutoComplete', 'AMap.Geocoder', 'AMap.TileLayer.Traffic'];

  var state = {
    AMap: null, map: null, ready: false, viewMode: '2D',
    center: { lng: 120.1551, lat: 30.2741 }, zoom: 12,
    pois: [], route: null, traffic: false, infoWindow: null,
    container: null, markers: [], routeOverlays: [], trafficLayer: null,
    onPick: null
  };

  function loadSdk() {
    if (state.AMap) return Promise.resolve(state.AMap);
    if (!XL.hasMap()) return Promise.reject(new Error('未配置高德「Web端 (JS API) Key」，交互地图不可用'));
    window._AMapSecurityConfig = { securityJsCode: XL.securityCode() };
    var existing = document.getElementById(JS_SCRIPT_ID);
    if (existing) existing.remove();
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.id = JS_SCRIPT_ID;
      s.async = true;
      s.src = 'https://webapi.amap.com/maps?v=2.0&key=' + encodeURIComponent(XL.mapKey()) +
        '&plugin=' + encodeURIComponent(PLUGINS.join(','));
      s.onload = function () {
        if (!window.AMap) { reject(new Error('高德 JS API 加载失败，请检查 Key 是否有效')); return; }
        state.AMap = window.AMap;
        state.AMap.plugin(PLUGINS, function () { resolve(state.AMap); });
      };
      s.onerror = function () {
        s.remove();
        reject(new Error('高德 JS API 脚本加载失败（网络被拦截或 Key 未启用 Web端服务）'));
      };
      document.head.appendChild(s);
    });
  }

  function createMap() {
    var AMap = state.AMap;
    var map = new AMap.Map(state.container, {
      zoom: state.zoom,
      center: [state.center.lng, state.center.lat],
      viewMode: state.viewMode,
      zooms: [3, 20],
      resizeEnable: true,
      showLabel: true
    });
    if (state.viewMode === '3D') { map.setPitch(50); map.setRotation(0); }
    map.addControl(new AMap.ToolBar({ position: { right: '12px', bottom: '48px' }, liteStyle: true }));
    map.addControl(new AMap.Scale({ position: { left: '12px', bottom: '10px' } }));
    state.infoWindow = new AMap.InfoWindow({ offset: new AMap.Pixel(0, -18), closeWhenClickMap: true });
    map.on('click', function (e) {
      if (typeof state.onPick === 'function') state.onPick({ lng: e.lnglat.getLng(), lat: e.lnglat.getLat() });
    });
    state.map = map;
    state.ready = true;
    state.traffic = false;
    state.trafficLayer = new AMap.TileLayer.Traffic({ autoRefresh: true, interval: 180, zIndex: 10 });
    return map;
  }

  async function init(container) {
    if (!container) throw new Error('地图容器不存在');
    await loadSdk();
    state.container = container;
    if (state.map) { try { state.map.destroy(); } catch (e) { /* ignore */ } }
    createMap();
    return state.map;
  }

  function rebuild() {
    if (!state.container || !state.AMap) return;
    var trafficOn = state.traffic;
    if (state.map) {
      var c = state.map.getCenter();
      state.center = { lng: c.getLng(), lat: c.getLat() };
      state.zoom = state.map.getZoom();
      try { state.map.destroy(); } catch (e) { /* ignore */ }
    }
    state.map = null;
    state.ready = false;
    createMap();
    if (state.pois.length) showPois(state.pois, false);
    if (state.route) drawRoute(state.route.routes, state.route.endpoints, state.route.index, false);
    if (trafficOn) { state.map.add(state.trafficLayer); state.traffic = true; }
    return state.map;
  }

  function setViewMode(mode) {
    var next = mode === '3D' ? '3D' : '2D';
    if (next === state.viewMode && state.map) return state.viewMode;
    state.viewMode = next;
    if (state.map) rebuild();
    return state.viewMode;
  }

  function setCenter(loc, zoom) {
    if (!loc) return;
    state.center = { lng: loc.lng, lat: loc.lat };
    if (zoom) state.zoom = zoom;
    if (state.map) state.map.setZoomAndCenter(zoom || state.map.getZoom(), [loc.lng, loc.lat]);
  }

  function openInfo(loc, title, sub) {
    if (!state.map || !state.infoWindow) return;
    state.infoWindow.setContent('<div class="iw"><b>' + XL.escapeHtml(title || '位置') + '</b>' +
      (sub ? '<span>' + XL.escapeHtml(sub) + '</span>' : '') + '</div>');
    state.infoWindow.open(state.map, [loc.lng, loc.lat]);
  }

  function focusPoint(loc, title) {
    setCenter(loc, 15);
    openInfo(loc, title || '已定位');
  }

  function showPois(pois, fit) {
    if (!state.map) return;
    var AMap = state.AMap;
    state.map.remove(state.markers || []);
    state.markers = [];
    state.pois = pois || [];
    state.pois.forEach(function (p) {
      if (!p.location) return;
      var marker = new AMap.Marker({
        position: [p.location.lng, p.location.lat],
        content: '<div class="amap-pin"></div>',
        anchor: 'bottom-center',
        offset: new AMap.Pixel(-10, -20),
        zIndex: 120
      });
      marker.on('click', function () { openInfo(p.location, p.name, p.address || p.type || ''); });
      state.map.add(marker);
      state.markers.push(marker);
    });
    if (fit !== false && state.markers.length) state.map.setFitView(state.markers, false, [50, 50, 50, 50]);
  }

  function clearPois() {
    if (state.map) state.map.remove(state.markers || []);
    state.markers = [];
    state.pois = [];
  }

  function toggleTraffic(force) {
    var next = typeof force === 'boolean' ? force : !state.traffic;
    if (!state.map || !state.trafficLayer) return next;
    if (next) state.map.add(state.trafficLayer);
    else state.map.remove(state.trafficLayer);
    state.traffic = next;
    return next;
  }

  function getCenter() {
    if (!state.map) return null;
    var c = state.map.getCenter();
    return { lng: c.getLng(), lat: c.getLat() };
  }

  function isReady() { return Boolean(state.ready && state.map); }

  // 绿色梯度区分出行方式：主色 / 亮辅色 / 强调青柠 / 深林绿
  var ROUTE_COLOR = { driving: '#1c7355', walking: '#64b18c', bicycling: '#7db83e', transit: '#0d4634' };

  function drawRoute(routes, endpoints, index, fit) {
    if (!state.map) return;
    var AMap = state.AMap;
    state.map.remove(state.routeOverlays || []);
    state.routeOverlays = [];
    state.route = { routes: routes || [], endpoints: endpoints || null, index: index || 0 };
    (routes || []).forEach(function (r, i) {
      var path = (r.path || []).slice();
      if (path.length < 2) {
        path = [];
        (r.steps || []).forEach(function (s) { path = path.concat(s.polyline || []); });
      }
      if (path.length < 2) return;
      var active = i === (index || 0);
      var line = new AMap.Polyline({
        path: path,
        strokeColor: ROUTE_COLOR[r.mode] || '#1c7355',
        strokeWeight: active ? 7 : 4,
        strokeOpacity: active ? 0.95 : 0.3,
        lineJoin: 'round', lineCap: 'round',
        zIndex: active ? 60 : 40
      });
      state.map.add(line);
      state.routeOverlays.push(line);
    });

    if (endpoints && endpoints.origin) {
      var start = new AMap.Marker({
        position: [endpoints.origin.lng, endpoints.origin.lat],
        content: '<div class="amap-flag start">起</div>',
        anchor: 'bottom-center', offset: new AMap.Pixel(0, -4), zIndex: 150
      });
      state.map.add(start);
      state.routeOverlays.push(start);
    }
    if (endpoints && endpoints.destination) {
      var end = new AMap.Marker({
        position: [endpoints.destination.lng, endpoints.destination.lat],
        content: '<div class="amap-flag end">终</div>',
        anchor: 'bottom-center', offset: new AMap.Pixel(0, -4), zIndex: 150
      });
      state.map.add(end);
      state.routeOverlays.push(end);
    }

    if (fit !== false) {
      var targets = state.routeOverlays.slice();
      if (!targets.length && endpoints && endpoints.origin && endpoints.destination) {
        targets = [new AMap.LngLat(endpoints.origin.lng, endpoints.origin.lat),
          new AMap.LngLat(endpoints.destination.lng, endpoints.destination.lat)];
      }
      if (targets.length) state.map.setFitView(targets, false, [60, 60, 60, 60]);
    }
  }

  function clearRoute() {
    if (state.map) state.map.remove(state.routeOverlays || []);
    state.routeOverlays = [];
    state.route = null;
  }

  function locate() {
    if (!state.map) return Promise.reject(new Error('交互地图尚未就绪'));
    var geo = new state.AMap.Geolocation({
      enableHighAccuracy: true, timeout: 10000,
      showButton: false, showMarker: true, showCircle: false, panToLocation: true
    });
    return new Promise(function (resolve, reject) {
      geo.getCurrentPosition(function (status, result) {
        if (status === 'complete' && result.position) {
          resolve({ lng: result.position.getLng(), lat: result.position.getLat() });
        } else {
          reject(new Error((result && result.message) || '浏览器定位失败，请检查定位权限'));
        }
      });
    });
  }

  /* 地铁图 */
  var subwayState = { instance: null, city: '' };

  function loadSubwaySdk() {
    if (typeof window.subway === 'function') return Promise.resolve();
    if (!XL.hasMap()) return Promise.reject(new Error('地铁图需要配置高德「Web端 (JS API) Key」'));
    return new Promise(function (resolve, reject) {
      var cb = '__xlSubwayReady';
      var timer = setTimeout(function () { reject(new Error('地铁图 SDK 加载超时，请检查网络')); }, 15000);
      window[cb] = function () { clearTimeout(timer); resolve(); };
      var s = document.createElement('script');
      s.id = SUBWAY_SCRIPT_ID;
      s.src = 'https://webapi.amap.com/subway?v=1.0&key=' + encodeURIComponent(XL.mapKey()) + '&callback=' + cb;
      s.onerror = function () {
        clearTimeout(timer);
        reject(new Error('地铁图 SDK 加载失败（网络被拦截或 Key 未启用 Web端服务）'));
      };
      document.head.appendChild(s);
    });
  }

  function freshStage() {
    var old = document.getElementById('subwayStage');
    if (!old) return null;
    var div = document.createElement('div');
    div.className = 'subway-stage';
    div.id = 'subwayStage';
    old.parentNode.replaceChild(div, old);
    return div;
  }

  async function loadSubway(adcode) {
    await loadSubwaySdk();
    if (typeof window.subway !== 'function') throw new Error('地铁图 SDK 未正确初始化');
    freshStage();
    subwayState.instance = window.subway('subwayStage', adcode ? { adcode: String(adcode) } : { easy: 1 });
    subwayState.city = adcode ? String(adcode) : '';
    return subwayState.instance;
  }

  function getSubwayCities() {
    return new Promise(function (resolve) {
      if (typeof window.getCityList !== 'function') { resolve([]); return; }
      var done = false;
      var timer = setTimeout(function () { if (!done) resolve([]); }, 8000);
      try {
        window.getCityList(function (list) {
          done = true;
          clearTimeout(timer);
          resolve((list || []).map(function (c) {
            return { name: c.name || c.city || c.label || '', adcode: c.adcode || c.code || c.id || '' };
          }).filter(function (c) { return c.name && c.adcode; }));
        });
      } catch (e) {
        clearTimeout(timer);
        resolve([]);
      }
    });
  }

  var XL = window.XL = window.XL || {};
  XL.map = {
    init: init,
    isReady: isReady,
    setViewMode: setViewMode,
    viewMode: function () { return state.viewMode; },
    setCenter: setCenter,
    focusPoint: focusPoint,
    openInfo: openInfo,
    showPois: showPois,
    clearPois: clearPois,
    clearRoute: clearRoute,
    drawRoute: drawRoute,
    toggleTraffic: toggleTraffic,
    locate: locate,
    getCenter: getCenter,
    onPick: function (fn) { state.onPick = fn; }
  };
  XL.subway = {
    load: loadSubway,
    cities: getSubwayCities,
    ready: function () { return Boolean(subwayState.instance); }
  };

})();
