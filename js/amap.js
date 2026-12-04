/* 高德 JS API 2.0：交互地图（2D/3D）、主题、标注、路线、定位 */
window.App = window.App || {};

App.Amap = (function () {
  const CDN = 'https://webapi.amap.com/maps?v=2.0&plugin=AMap.ToolBar,AMap.Scale,AMap.Geolocation';

  let map = null;
  let loadedKey = '';
  let mounting = null;
  let lastError = '';
  let markerDefs = [];
  let markerObjs = [];
  let routeDef = null;
  let pathObj = null;
  let infoWindow = null;
  let locMarker = null;

  const COLORS = { driving: '#2563eb', walking: '#16a34a', riding: '#f59e0b', transit: '#7c3aed' };
  const DEFAULT_CENTER = [116.397428, 39.90923];

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const styleOf = theme => (theme === 'dark' ? 'amap://styles/dark' : 'amap://styles/light');

  /* ---------------- 加载脚本 ---------------- */
  function load(key, sec) {
    if (window.AMap && loadedKey === key) return Promise.resolve();
    if (window.AMap && loadedKey && loadedKey !== key) {
      return Promise.reject(new Error('JS API Key 已变更，请刷新页面后生效'));
    }
    if (!key) return Promise.reject(new Error('未配置高德 JS API Key'));

    window._AMapSecurityConfig = { securityJsCode: sec || '' };

    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        err ? reject(err) : resolve();
      };

      const s = document.createElement('script');
      s.src = CDN + '&key=' + encodeURIComponent(key);
      s.onload = () => {
        if (!window.AMap) return done(new Error('JS API 加载异常，请检查 Key 类型是否为「Web端(JS API)」'));
        loadedKey = key;
        const plugins = ['AMap.ToolBar', 'AMap.Scale', 'AMap.Geolocation'];
        if (typeof window.AMap.plugin === 'function') {
          window.AMap.plugin(plugins, () => done());
        } else {
          done();
        }
      };
      s.onerror = () => done(new Error('高德 JS API 加载失败，请检查网络与 Key'));
      document.head.appendChild(s);
      setTimeout(() => done(new Error('高德 JS API 加载超时（15s）')), 15000);
    });
  }

  /* ---------------- 地图实例 ---------------- */
  function addControls() {
    try {
      map.addControl(new window.AMap.ToolBar({ position: { right: '16px', bottom: '70px' } }));
      map.addControl(new window.AMap.Scale());
    } catch (e) { /* 插件缺失不影响主流程 */ }
  }

  function initMap(center, zoom) {
    const cfg = App.Config.get();
    const el = document.getElementById('map');
    if (!el) throw new Error('找不到地图容器');

    map = new window.AMap.Map(el, {
      viewMode: cfg.viewMode === '3D' ? '3D' : '2D',
      zoom: zoom || 11,
      center: center || DEFAULT_CENTER,
      pitch: cfg.viewMode === '3D' ? 50 : 0,
      rotation: 0,
      mapStyle: styleOf(cfg.theme),
      showLabel: true,
      resizeEnable: true,
      zooms: [3, 20]
    });

    addControls();
    render();
    return map;
  }

  function mount() {
    if (map) { resize(); return Promise.resolve(true); }

    const el = document.getElementById('map');
    if (!el || !el.offsetParent) return Promise.resolve(false);
    if (!App.Config.hasJsApi()) return Promise.resolve(false);
    if (mounting) return mounting;

    const cfg = App.Config.get();
    lastError = '';
    mounting = load(cfg.amapJsKey, cfg.securityCode)
      .then(() => { initMap(); return true; })
      .catch(err => { lastError = (err && err.message) || '交互地图加载失败'; showHint(lastError); return false; })
      .then(v => { mounting = null; return v; }, e => { mounting = null; throw e; });

    return mounting;
  }

  function destroy() {
    if (map) { try { map.destroy(); } catch (e) {} }
    map = null;
    markerObjs = [];
    pathObj = null;
    infoWindow = null;
    locMarker = null;
  }

  function rebuild() {
    if (!map) return Promise.resolve();
    const c = map.getCenter();
    const z = map.getZoom();
    destroy();
    initMap(c ? [c.lng, c.lat] : null, z);
    resize();
    return Promise.resolve();
  }

  function resize() {
    if (!map) return;
    requestAnimationFrame(() => { try { map.resize(); } catch (e) {} });
  }

  /* ---------------- 覆盖物渲染 ---------------- */
  function markerContent(def, idx) {
    const cls = def.kind === 'start' ? ' start' : def.kind === 'end' ? ' end' : '';
    const label = def.label || (def.kind === 'start' ? '起' : def.kind === 'end' ? '终' : String(idx + 1));
    return '<div class="amap-pin' + cls + '"><span>' + esc(label) + '</span></div>';
  }

  function openInfo(def) {
    if (!map) return;
    if (!infoWindow) infoWindow = new window.AMap.InfoWindow({ offset: new window.AMap.Pixel(0, -26), isCustom: false });
    infoWindow.setContent(
      '<div class="info-window"><b>' + esc(def.name || '地点') + '</b>' +
      '<span>' + esc(def.address || def.location.join(',')) + '</span></div>'
    );
    infoWindow.open(map, def.location);
  }

  function render() {
    if (!map) return;

    if (markerObjs.length) { map.remove(markerObjs); markerObjs = []; }
    if (pathObj) { map.remove(pathObj); pathObj = null; }

    if (routeDef) {
      pathObj = new window.AMap.Polyline({
        path: routeDef.points,
        strokeColor: COLORS[routeDef.mode] || '#2563eb',
        strokeWeight: 6,
        strokeOpacity: 0.92,
        lineJoin: 'round',
        lineCap: 'round',
        showDir: true,
        zIndex: 60
      });
      map.add(pathObj);
    }

    markerDefs.forEach((def, i) => {
      const m = new window.AMap.Marker({
        position: def.location,
        content: markerContent(def, i),
        anchor: 'bottom-center',
        offset: new window.AMap.Pixel(0, 4),
        zIndex: def.kind ? 120 : 100
      });
      m.on('click', () => openInfo(def));
      map.add(m);
      markerObjs.push(m);
    });

    if (markerObjs.length) {
      map.setFitView(pathObj ? markerObjs.concat(pathObj) : markerObjs, false, [70, 70, 70, 70], 17);
    } else if (pathObj) {
      map.setFitView(pathObj, false, [70, 70, 70, 70], 17);
    }
  }

  /* ---------------- 对外能力 ---------------- */
  function isReady() { return !!map; }
  function error() { return lastError; }

  function showMarkers(defs) {
    markerDefs = (defs || []).filter(d => d && Array.isArray(d.location) && d.location.length === 2);
    routeDef = null;
    render();
    if (!markerDefs.length && map) map.setZoomAndCenter(11, DEFAULT_CENTER);
  }

  function drawRoute(points, mode, extras) {
    routeDef = { points, mode };
    markerDefs = [];
    if (extras && extras.length) markerDefs = extras;
    render();
  }

  function center(location, zoom) {
    if (!map || !location) return;
    map.setZoomAndCenter(zoom || 13, location);
  }

  function fit() { if (map) render(); }

  function clear() {
    markerDefs = [];
    routeDef = null;
    if (locMarker && map) { map.remove(locMarker); locMarker = null; }
    render();
    if (map) map.setZoomAndCenter(11, DEFAULT_CENTER);
  }

  function setTheme(theme) {
    if (!map) return;
    try { map.setMapStyle(styleOf(theme)); } catch (e) {}
  }

  function setMode(mode) {
    App.Config.save({ viewMode: mode === '3D' ? '3D' : '2D' });
    return map ? rebuild() : Promise.resolve();
  }

  function locate() {
    return new Promise((resolve, reject) => {
      if (!map) return reject(new Error('地图未就绪'));
      if (!window.AMap.Geolocation) return reject(new Error('定位插件未加载'));

      const geo = new window.AMap.Geolocation({
        enableHighAccuracy: true,
        timeout: 10000,
        zoomToAccuracy: true,
        position: 'RB'
      });

      geo.getCurrentPosition((status, result) => {
        if (status !== 'complete' || !result.position) {
          return reject(new Error((result && result.message) || '定位失败，请允许浏览器定位权限'));
        }
        const loc = [result.position.lng, result.position.lat];
        if (locMarker) map.remove(locMarker);
        locMarker = new window.AMap.Marker({
          position: loc,
          content: '<div style="width:14px;height:14px;border-radius:50%;background:#2563eb;border:3px solid #fff;box-shadow:0 0 0 7px rgba(37,99,235,.2)"></div>',
          offset: new window.AMap.Pixel(-10, -10)
        });
        map.add(locMarker);
        map.setZoomAndCenter(15, loc);
        resolve({ location: loc.join(','), address: result.formattedAddress || '' });
      });
    });
  }

  function showHint(text) {
    const hint = document.getElementById('map-hint');
    if (!hint) return;
    const p = hint.querySelector('p');
    if (p && text) p.textContent = text;
    hint.hidden = false;
  }

  function hideHint() {
    const hint = document.getElementById('map-hint');
    if (hint) hint.hidden = true;
  }

  function getCenter() {
    if (!map) return null;
    const c = map.getCenter();
    return c ? [Number(c.lng.toFixed(6)), Number(c.lat.toFixed(6))] : null;
  }

  return {
    load, mount, isReady, error, showMarkers, drawRoute, center, fit, clear,
    setTheme, setMode, locate, resize, showHint, hideHint, getCenter, rebuild,
    colors: COLORS
  };
})();
