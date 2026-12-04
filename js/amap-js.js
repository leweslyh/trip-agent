(function () {
  'use strict';
  var TA = window.TA;

  function jsConfig() {
    var s = TA.state.settings || {};
    if (!s.amapJsKey || !s.amapSecurityCode) {
      throw new Error('未配置 Web 端 JS API Key 或安全密钥，无法创建交互地图');
    }
    return s;
  }

  TA.loadAmapJs = function () {
    var s;
    try { s = jsConfig(); } catch (e) { return Promise.reject(e); }
    if (window.AMap) return Promise.resolve(window.AMap);
    if (TA.state.jsScriptPromise && TA.state.jsScriptKey === s.amapJsKey) {
      return TA.state.jsScriptPromise;
    }

    TA.state.jsScriptKey = s.amapJsKey;
    window._AMapSecurityConfig = { securityJsCode: s.amapSecurityCode };

    TA.state.jsScriptPromise = new Promise(function (resolve, reject) {
      var callbackName = '__amap_js_ready_' + Date.now();
      var script = document.createElement('script');
      var finished = false;
      var timer = setTimeout(function () {
        finish(new Error('高德 JS API 加载超时，请检查 Key、安全密钥与域名白名单'));
      }, 12000);

      function cleanup() {
        clearTimeout(timer);
        delete window[callbackName];
        if (script.parentNode) script.parentNode.removeChild(script);
      }
      function finish(error) {
        if (finished) return;
        finished = true;
        cleanup();
        if (error) reject(error); else resolve(window.AMap);
      }
      window[callbackName] = function () {
        if (window.AMap) finish(null);
        else finish(new Error('高德 JS API 初始化失败'));
      };
      script.src = 'https://webapi.amap.com/maps?v=2.0&key=' + encodeURIComponent(s.amapJsKey) +
        '&plugin=AMap.Scale,AMap.ToolBar,AMap.MoveAnimation&callback=' + callbackName;
      script.async = true;
      script.onload = function () { if (window.AMap) finish(null); };
      script.onerror = function () {
        finish(new Error('高德 JS API 脚本加载失败，请检查网络、Key 与域名白名单'));
      };
      document.head.appendChild(script);
    }).catch(function (error) {
      TA.state.jsScriptPromise = null;
      throw error;
    });
    return TA.state.jsScriptPromise;
  };

  TA.renderInteractiveMap = async function (data, mode) {
    var container = TA.$('#interactiveMap');
    if (!container) throw new Error('交互地图容器不存在');
    await TA.loadAmapJs();

    if (TA.state.interactiveMap) {
      TA.state.interactiveMap.destroy();
      TA.state.interactiveMap = null;
    }
    container.innerHTML = '';
    TA.state.mapData = data;
    TA.state.mapView = mode || '2D';

    var AMap = window.AMap;
    var center = TA.locationArray(data.center) || [116.397428, 39.90923];
    var map = new AMap.Map(container, {
      viewMode: TA.state.mapView === '3D' ? '3D' : '2D',
      zoom: TA.clamp(data.zoom || 12, 3, 18),
      center: center,
      pitch: TA.state.mapView === '3D' ? 50 : 0,
      rotation: 0,
      resizeEnable: true,
      mapStyle: document.documentElement.getAttribute('data-theme') === 'dark'
        ? 'amap://styles/dark' : 'amap://styles/normal'
    });
    try {
      map.addControl(new AMap.Scale());
      map.addControl(new AMap.ToolBar({ position: 'RB' }));
    } catch (e) { /* 插件不可用时不影响地图 */ }

    TA.state.interactiveMap = map;
    TA.state.mapOverlays = [];
    TA.state.mapInfoWindow = new AMap.InfoWindow({ offset: new AMap.Pixel(0, -30) });

    (data.markers || []).forEach(function (marker, index) {
      var location = TA.locationArray(marker.location);
      if (!location) return;
      var pin = document.createElement('div');
      pin.className = 'map-pin';
      pin.innerHTML = '<span>' + TA.escapeHtml(marker.label || String(index + 1)) + '</span>';
      var amapMarker = new AMap.Marker({
        position: location,
        title: marker.name || '',
        content: pin,
        offset: new AMap.Pixel(-13, -27)
      });
      amapMarker.on('click', function () {
        TA.state.mapInfoWindow.setContent(
          '<div class="map-info"><b>' + TA.escapeHtml(marker.name || '地点') + '</b>' +
          '<span>' + TA.escapeHtml(marker.address || '') + '</span></div>'
        );
        TA.state.mapInfoWindow.open(map, location);
      });
      map.add(amapMarker);
      TA.state.mapOverlays.push(amapMarker);
    });

    var path = (data.path || []).map(TA.locationArray).filter(Boolean);
    if (path.length > 1) {
      var polyline = new AMap.Polyline({
        path: path,
        strokeColor: '#2563eb',
        strokeWeight: 5,
        strokeOpacity: 0.85,
        lineJoin: 'round',
        showDir: true
      });
      map.add(polyline);
      TA.state.mapOverlays.push(polyline);
    }

    if (TA.state.mapOverlays.length) {
      map.setFitView(TA.state.mapOverlays, false, [70, 70, 90, 70]);
    } else {
      map.setZoomAndCenter(TA.clamp(data.zoom || 12, 3, 18), center);
    }
    TA.state.interactiveReady = true;
    return map;
  };

  TA.fitInteractiveMap = function () {
    if (!TA.state.interactiveMap) return false;
    if (TA.state.mapOverlays && TA.state.mapOverlays.length) {
      TA.state.interactiveMap.setFitView(TA.state.mapOverlays, false, [70, 70, 90, 70]);
    } else if (TA.state.mapData) {
      var center = TA.locationArray(TA.state.mapData.center);
      if (center) TA.state.interactiveMap.setZoomAndCenter(TA.state.mapData.zoom || 12, center);
    }
    return true;
  };

  TA.clearInteractiveMap = function () {
    if (TA.state.interactiveMap) {
      TA.state.interactiveMap.destroy();
      TA.state.interactiveMap = null;
    }
    TA.state.mapData = null;
    TA.state.mapOverlays = [];
    TA.state.interactiveReady = false;
    var container = TA.$('#interactiveMap');
    if (container) container.innerHTML = '';
  };

  TA.applyMapTheme = function () {
    if (!TA.state.interactiveMap || !window.AMap) return;
    try {
      TA.state.interactiveMap.setMapStyle(
        document.documentElement.getAttribute('data-theme') === 'dark'
          ? 'amap://styles/dark' : 'amap://styles/normal'
      );
    } catch (e) { /* 忽略主题切换失败 */ }
  };

  /* ---------------- 地铁图 ---------------- */
  TA.loadSubway = function () {
    var s;
    try { s = jsConfig(); } catch (e) { return Promise.reject(e); }
    if (typeof window.subway === 'function') return Promise.resolve(window.subway);
    if (TA.state.subwayScriptPromise && TA.state.subwayScriptKey === s.amapJsKey) {
      return TA.state.subwayScriptPromise;
    }

    TA.state.subwayScriptKey = s.amapJsKey;
    TA.state.subwayScriptPromise = new Promise(function (resolve, reject) {
      var callbackName = '__amap_subway_ready_' + Date.now();
      var script = document.createElement('script');
      var finished = false;
      var timer = setTimeout(function () {
        finish(new Error('高德地铁图 API 加载超时，请检查 JS API Key 与网络'));
      }, 15000);

      function cleanup() {
        clearTimeout(timer);
        delete window[callbackName];
        if (script.parentNode) script.parentNode.removeChild(script);
      }
      function finish(error) {
        if (finished) return;
        finished = true;
        cleanup();
        if (error) reject(error); else resolve(window.subway);
      }
      window[callbackName] = function () {
        if (typeof window.subway === 'function') finish(null);
        else finish(new Error('高德地铁图 API 初始化失败'));
      };
      script.src = 'https://webapi.amap.com/subway?v=1.0&key=' +
        encodeURIComponent(s.amapJsKey) + '&callback=' + callbackName;
      script.async = true;
      script.onload = function () {
        if (typeof window.subway === 'function') finish(null);
      };
      script.onerror = function () {
        finish(new Error('高德地铁图脚本加载失败，请检查网络与 JS API Key'));
      };
      document.head.appendChild(script);
    }).catch(function (error) {
      TA.state.subwayScriptPromise = null;
      throw error;
    });
    return TA.state.subwayScriptPromise;
  };

  function normalizeSubwayCode(value) {
    var digits = String(value || '').replace(/\D/g, '');
    if (digits.length >= 6) return digits.slice(0, 4);
    if (digits.length === 4) return digits;
    return '';
  }

  TA.renderSubway = async function (data) {
    var payload = data || {};
    await TA.loadSubway();

    var adcode = normalizeSubwayCode(payload.adcode);
    if (!adcode && payload.city) {
      var geo = await TA.amap.geocode(payload.city);
      adcode = normalizeSubwayCode(geo.adcode);
    }
    if (!adcode) throw new Error('地铁图需要城市 adcode，例如北京 1100、上海 3100');

    var stage = TA.$('#subwayMap');
    if (!stage) throw new Error('地铁图容器不存在');
    stage.innerHTML = '';
    var canvasId = 'subway_canvas_' + Date.now();
    var canvas = document.createElement('div');
    canvas.id = canvasId;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    stage.appendChild(canvas);

    var instance = window.subway(canvasId, { adcode: adcode });
    TA.state.subwayInstance = instance;
    TA.state.subwayData = Object.assign({}, payload, { adcode: adcode });

    return new Promise(function (resolve, reject) {
      var finished = false;
      var timer = setTimeout(function () {
        if (!finished) {
          finished = true;
          reject(new Error('地铁图渲染超时，请稍后重试或检查 Key 白名单'));
        }
      }, 15000);

      instance.event.on('subway.complete', function () {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        try {
          if (payload.line) instance.showLine(payload.line);
          if (payload.start && payload.end) {
            instance.setStart(payload.start);
            instance.setEnd(payload.end);
            instance.route(payload.start, payload.end, { closeBtn: true });
          }
        } catch (e) { /* 附加操作失败时仍显示地铁图 */ }
        resolve(instance);
      });
    });
  };
})();
