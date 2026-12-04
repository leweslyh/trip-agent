/**
 * amap.js —— 高德开放平台能力层
 *
 * 同时使用两套服务：
 *   1. Web 服务（REST，restapi.amap.com）：天气、IP 定位、地理编码、POI 搜索、静态地图、路径规划兜底
 *   2. Web 端 JS API 2.0（webapi.amap.com）：交互地图、覆盖物绘制、JS 版路径规划服务
 *
 * 只配置「Web 服务」Key 时自动降级为纯 REST 模式（地图区域展示静态地图图片）。
 */
(function (global) {
  'use strict';

  var REST_HOST = 'https://restapi.amap.com';
  var JS_HOST = 'https://webapi.amap.com/maps';

  var PLUGINS = [
    'AMap.PlaceSearch', 'AMap.Driving', 'AMap.Walking', 'AMap.Riding',
    'AMap.Transfer', 'AMap.Geocoder', 'AMap.Geolocation',
    'AMap.Scale', 'AMap.ToolBar'
  ];

  var state = {
    map: null,
    mapReady: false,
    loading: null,
    jsError: '',
    overlays: [],
    infoWindow: null,
    city: '',
    cityCenter: null,
    currentLocation: null,
    ipPromise: null,
    lastRoute: null
  };

  /* ==================== 基础设施 ==================== */

  function pick(v) { return typeof v === 'string' ? v : ''; }

  function restKey() {
    var s = global.Store.get();
    return s.amapWebKey || s.amapJsKey || '';
  }

  function hasKey() { return !!restKey(); }
  function hasJsKey() { return !!global.Store.get().amapJsKey; }

  function restGet(path, params) {
    var key = restKey();
    if (!key) return Promise.reject(new Error('未配置高德 Key，请在「设置」中填写'));
    var query = Object.keys(params || {}).filter(function (k) {
      var v = params[k];
      return v !== '' && v !== null && v !== undefined;
    }).map(function (k) {
      return k + '=' + encodeURIComponent(params[k]);
    }).join('&');
    var url = REST_HOST + path + '?key=' + encodeURIComponent(key) + (query ? '&' + query : '');

    return fetch(url, { method: 'GET', credentials: 'omit', cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('高德接口 HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || String(data.status) !== '1') {
          var info = pick(data && data.info) || '接口返回异常';
          var code = pick(data && data.infocode);
          throw new Error(info + (code ? '（' + code + '）' : ''));
        }
        return data;
      });
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var old = document.querySelector('script[data-amap-loader]');
      if (old) old.parentNode.removeChild(old);
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.setAttribute('data-amap-loader', '1');
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('高德 JS API 脚本加载失败，请检查网络或 Key 类型')); };
      document.head.appendChild(s);
    });
  }

  /** 加载 JS API 2.0 并创建地图；无 JS Key 时直接返回 null（纯 REST 模式） */
  function ensureMap() {
    if (state.mapReady) return Promise.resolve(state.map);
    if (!hasJsKey()) return Promise.resolve(null);
    if (state.loading) return state.loading;

    var s = global.Store.get();
    var src = JS_HOST + '?v=2.0&key=' + encodeURIComponent(s.amapJsKey) +
      '&plugin=' + PLUGINS.map(encodeURIComponent).join(',');

    state.loading = new Promise(function (resolve, reject) {
      if (s.amapSecurity) {
        global._AMapSecurityConfig = { securityJsCode: s.amapSecurity };
      }
      loadScript(src).then(function () {
        if (!global.AMap) throw new Error('高德 JS API 未正确加载');
        var AMap = global.AMap;
        return new Promise(function (res) {
          var done = false;
          var finish = function () { if (!done) { done = true; res(); } };
          try { AMap.plugin(PLUGINS, finish); } catch (e) { finish(); }
          setTimeout(finish, 5000);
        });
      }).then(function () {
        var AMap = global.AMap;
        state.map = new AMap.Map('map', {
          viewMode: '2D',
          zoom: 12,
          center: state.cityCenter || [116.397428, 39.90923],
          mapStyle: 'amap://styles/darkblue',
          resizeEnable: true,
          showLabel: true
        });
        try {
          state.map.addControl(new AMap.Scale({ position: 'LB' }));
          state.map.addControl(new AMap.ToolBar({ position: 'RT', offset: new AMap.Pixel(12, 12) }));
        } catch (e) { /* 控件失败不影响主流程 */ }
        state.infoWindow = new AMap.InfoWindow({ offset: new AMap.Pixel(0, -36), isCustom: false });
        return new Promise(function (res) {
          var done = false;
          var finish = function () {
            if (done) return;
            done = true;
            state.mapReady = true;
            res();
          };
          state.map.on('complete', finish);
          setTimeout(finish, 4000);
        });
      }).then(function () {
        state.jsError = '';
        resolve(state.map);
      }).catch(function (err) {
        state.jsError = (err && err.message) || 'JS API 加载失败';
        state.loading = null;
        reject(err);
      });
    });

    return state.loading;
  }

  /* ==================== 覆盖物 ==================== */

  function clearOverlays() {
    if (!state.map) return;
    if (state.infoWindow) state.infoWindow.close();
    state.map.remove(state.overlays);
    state.overlays = [];
  }

  function add(overlay) {
    if (!state.map) return overlay;
    state.overlays.push(overlay);
    state.map.add(overlay);
    return overlay;
  }

  function pin(index) {
    return '<div class="map-pin"><span>' + index + '</span></div>';
  }

  function flag(text, type) {
    return '<div class="map-flag ' + type + '">' + text + '</div>';
  }

  function openInfo(position, html) {
    if (!state.map || !state.infoWindow) return;
    state.infoWindow.setContent('<div class="map-iw">' + html + '</div>');
    state.infoWindow.open(state.map, position);
  }

  /** 渲染 POI 点，可选中心圆 */
  function renderPois(pois, opts) {
    if (!state.map) return;
    var AMap = global.AMap;
    opts = opts || {};
    clearOverlays();

    (pois || []).forEach(function (p, i) {
      if (!p.lnglat) return;
      var marker = new AMap.Marker({
        position: p.lnglat,
        content: pin(i + 1),
        offset: new AMap.Pixel(-14, -34),
        title: p.name,
        zIndex: 120 + i
      });
      marker.on('click', function () {
        openInfo(p.lnglat,
          '<h5><i>' + (i + 1) + '</i>' + global.Util.escapeHtml(p.name) + '</h5>' +
          '<p>' + global.Util.escapeHtml(p.address || '暂无地址') + '</p>' +
          (p.tel ? '<p>电话：' + global.Util.escapeHtml(p.tel) + '</p>' : '') +
          (p.distance ? '<p>距离：' + global.Util.distance(p.distance) + '</p>' : ''));
      });
      add(marker);
    });

    if (opts.center) {
      if (opts.radius) {
        add(new AMap.Circle({
          center: opts.center,
          radius: opts.radius,
          strokeColor: '#2ee6c5',
          strokeWeight: 1.5,
          strokeOpacity: 0.9,
          fillColor: '#2ee6c5',
          fillOpacity: 0.07
        }));
      }
      add(new AMap.Marker({
        position: opts.center,
        content: '<div class="map-center"></div>',
        offset: new AMap.Pixel(-9, -9),
        zIndex: 200
      }));
    }

    fitView();
  }

  function fitView(extra) {
    if (!state.map) return;
    var list = state.overlays.concat(extra || []);
    if (!list.length) return;
    try {
      state.map.setFitView(list, false, [60, 60, 60, 60], 17);
    } catch (e) { /* ignore */ }
  }

  /** 绘制路线折线 + 起终点标记 */
  function renderRoute(route) {
    if (!state.map || !route) return;
    var AMap = global.AMap;
    clearOverlays();

    if (route.path && route.path.length > 1) {
      add(new AMap.Polyline({
        path: route.path,
        strokeColor: '#0c3b3a',
        strokeWeight: 12,
        strokeOpacity: 0.5,
        lineJoin: 'round',
        zIndex: 80
      }));
      add(new AMap.Polyline({
        path: route.path,
        strokeColor: '#2ee6c5',
        strokeWeight: 7,
        strokeOpacity: 0.95,
        lineJoin: 'round',
        lineCap: 'round',
        showDir: true,
        zIndex: 90
      }));
    }

    if (route.originPoint) {
      add(new AMap.Marker({
        position: route.originPoint,
        content: flag('起', 'start'),
        offset: new AMap.Pixel(-15, -15),
        zIndex: 210
      }));
    }
    if (route.destinationPoint) {
      add(new AMap.Marker({
        position: route.destinationPoint,
        content: flag('终', 'end'),
        offset: new AMap.Pixel(-15, -15),
        zIndex: 210
      }));
    }
    fitView();
  }

  /* ==================== 定位 / 地理编码 ==================== */

  function rectCenter(rect) {
    var parts = String(rect || '').split(';');
    if (parts.length !== 2) return null;
    var a = parts[0].split(','), b = parts[1].split(',');
    var x1 = Number(a[0]), y1 = Number(a[1]), x2 = Number(b[0]), y2 = Number(b[1]);
    if (![x1, y1, x2, y2].every(isFinite)) return null;
    return [(x1 + x2) / 2, (y1 + y2) / 2];
  }

  /** IP 定位（REST，支持 CORS，无需安全密钥） */
  function locateIp(force) {
    if (state.ipPromise && !force) return state.ipPromise;
    state.ipPromise = restGet('/v3/ip', {}).then(function (d) {
      var city = pick(d.city) || pick(d.province);
      if (!city) throw new Error('IP 定位未返回城市信息');
      var info = {
        province: pick(d.province),
        city: city,
        adcode: pick(d.adcode),
        center: rectCenter(d.rectangle)
      };
      state.city = city;
      state.cityCenter = info.center;
      return info;
    }).catch(function (err) {
      state.ipPromise = null;
      throw err;
    });
    return state.ipPromise;
  }

  /** 浏览器精确定位（JS API Geolocation），失败回退 IP 定位 */
  function locatePrecise() {
    if (!state.mapReady || !global.AMap || !global.AMap.Geolocation) {
      return locateIp().then(function (ip) {
        return {
          lnglat: ip.center,
          name: ip.city + '（IP 定位）',
          city: ip.city,
          source: 'ip'
        };
      });
    }
    return new Promise(function (resolve) {
      var geo = new global.AMap.Geolocation({
        enableHighAccuracy: true,
        timeout: 6000,
        needAddress: true
      });
      geo.getCurrentPosition(function (status, result) {
        if (status === 'complete' && result && result.position) {
          var comp = result.addressComponent || {};
          state.currentLocation = {
            lnglat: [result.position.lng, result.position.lat],
            name: result.formattedAddress || '我的位置',
            city: pick(comp.city) || pick(comp.province) || state.city,
            source: 'gps'
          };
          resolve(state.currentLocation);
        } else {
          locateIp().then(function (ip) {
            resolve({
              lnglat: ip.center,
              name: ip.city + '（IP 定位）',
              city: ip.city,
              source: 'ip'
            });
          }).catch(function () {
            resolve({ lnglat: null, name: '', city: state.city, source: 'none' });
          });
        }
      });
    });
  }

  function geocode(address, city) {
    return restGet('/v3/geocode/geo', {
      address: address,
      city: city || state.city || ''
    }).then(function (d) {
      var g = (d.geocodes && d.geocodes[0]) || null;
      var ll = g ? global.Util.parseLngLat(g.location) : null;
      if (!ll) throw new Error('未找到「' + address + '」的位置');
      return {
        lnglat: ll,
        name: pick(g.formatted_address) || address,
        city: pick(g.city) || city || state.city,
        adcode: pick(g.adcode)
      };
    });
  }

  /** 把任意输入（坐标 / 地名 / 我的位置）解析为坐标 */
  function resolveLocation(input, city) {
    var coords = global.Util.parseLngLat(input);
    if (coords) return Promise.resolve({ lnglat: coords, name: String(input), source: 'coord', city: city || '' });

    var text = String(input || '').trim();
    if (!text || /^(我的位置|当前位置|这里|附近|我附近|我现在的位置)$/.test(text)) {
      if (state.currentLocation && state.currentLocation.lnglat) return Promise.resolve(state.currentLocation);
      return locatePrecise().then(function (loc) {
        if (loc.lnglat) return loc;
        throw new Error('无法定位当前位置，请检查浏览器的定位权限');
      });
    }
    if (text.length > 30) text = text.slice(0, 30);

    return geocode(text, city).catch(function () {
      return searchPlace(text, city, '', 1).then(function (list) {
        if (!list.length) throw new Error('无法解析位置：' + input);
        return { lnglat: list[0].lnglat, name: list[0].name, city: list[0].cityname, source: 'poi' };
      });
    });
  }

  /* ==================== POI 搜索 ==================== */

  function toPoi(p) {
    var ll = global.Util.parseLngLat(p.location);
    if (!ll) return null;
    var addr = pick(p.address) || [pick(p.pname), pick(p.cityname), pick(p.adname)].filter(Boolean).join('');
    return {
      name: pick(p.name),
      type: pick(p.type),
      address: addr,
      tel: pick(p.tel),
      lnglat: ll,
      distance: p.distance ? Number(p.distance) : 0,
      cityname: pick(p.cityname),
      adname: pick(p.adname)
    };
  }

  function searchPlace(keywords, city, type, pageSize) {
    return restGet('/v3/place/text', {
      keywords: keywords || '',
      types: type || '',
      city: city || state.city || '',
      citylimit: city ? 'true' : '',
      offset: Math.min(pageSize || 10, 25),
      page: 1,
      extensions: 'all'
    }).then(function (d) {
      return (d.pois || []).map(toPoi).filter(Boolean);
    });
  }

  function searchAround(keywords, center, radius, city) {
    var loc = Array.isArray(center) ? center.join(',') : center;
    return restGet('/v3/place/around', {
      location: loc,
      keywords: keywords || '',
      radius: Math.min(radius || 2000, 50000),
      offset: 15,
      page: 1,
      extensions: 'all'
    }).then(function (d) {
      return (d.pois || []).map(toPoi).filter(Boolean);
    });
  }

  /* ==================== 路径规划 ==================== */

  var MODE_TEXT = { driving: '驾车', walking: '步行', riding: '骑行', transit: '公交地铁' };

  function flattenSteps(steps) {
    var path = [];
    (steps || []).forEach(function (s) {
      (s.path || []).forEach(function (pt) { path.push([pt.lng, pt.lat]); });
    });
    return path;
  }

  /** JS 服务：驾车 / 步行 / 骑行 */
  function jsSimpleRoute(mode, origin, destination) {
    return new Promise(function (resolve, reject) {
      var AMap = global.AMap;
      var Ctor = mode === 'walking' ? AMap.Walking : mode === 'riding' ? AMap.Riding : AMap.Driving;
      var service = new Ctor({ extensions: 'all' });
      service.search(origin, destination, function (status, result) {
        if (status !== 'complete' || !result.routes || !result.routes.length) {
          reject(new Error('未找到' + MODE_TEXT[mode] + '路线'));
          return;
        }
        var r = result.routes[0];
        resolve({
          distance: Number(r.distance) || 0,
          time: Number(r.time) || 0,
          tolls: r.tolls,
          trafficLights: r.traffic_lights,
          path: flattenSteps(r.steps),
          steps: (r.steps || []).map(function (s) { return s.instruction || ''; }).filter(Boolean)
        });
      });
    });
  }

  /** JS 服务：公交地铁 */
  function jsTransitRoute(origin, destination, city) {
    return new Promise(function (resolve, reject) {
      var AMap = global.AMap;
      var service = new AMap.Transfer({
        city: city || state.city,
        cityd: city || state.city,
        policy: AMap.TransferPolicy ? AMap.TransferPolicy.LEAST_TIME : 0,
        extensions: 'all'
      });
      service.search(origin, destination, function (status, result) {
        if (status !== 'complete' || !result.plans || !result.plans.length) {
          reject(new Error('未找到公交方案，请确认城市信息'));
          return;
        }
        var plan = result.plans[0], path = [], steps = [];
        (plan.segments || []).forEach(function (seg) {
          if (seg.walking && seg.walking.steps) {
            path = path.concat(flattenSteps(seg.walking.steps));
            seg.walking.steps.forEach(function (s) { if (s.instruction) steps.push(s.instruction); });
          }
          var bus = seg.transit && seg.transit.bus;
          if (bus && bus.buslines && bus.buslines[0]) {
            var line = bus.buslines[0];
            if (line.path) line.path.forEach(function (pt) { path.push([pt.lng, pt.lat]); });
            steps.push('乘坐 ' + pick(line.name) + '：' +
              pick(line.departure_stop && line.departure_stop.name) + ' 上车 → ' +
              pick(line.arrival_stop && line.arrival_stop.name) + ' 下车');
          }
          var rail = seg.transit && seg.transit.railway;
          if (rail && rail.departure_stop && rail.arrival_stop) {
            path.push([rail.departure_stop.location.lng, rail.departure_stop.location.lat]);
            path.push([rail.arrival_stop.location.lng, rail.arrival_stop.location.lat]);
            steps.push('乘坐 ' + pick(rail.name) + ' 至 ' + pick(rail.arrival_stop.name));
          }
        });
        resolve({
          distance: Number(plan.distance) || 0,
          time: Number(plan.time) || 0,
          cost: plan.cost,
          path: path,
          steps: steps
        });
      });
    });
  }

  /** REST 兜底：无 JS API Key 时也能规划 */
  function restRoute(mode, origin, destination, city) {
    var o = origin.join(','), d = destination.join(',');
    if (mode === 'transit') {
      return restGet('/v3/direction/transit/integrated', {
        origin: o, destination: d, city: city || state.city, cityd: city || state.city,
        extensions: 'all'
      }).then(function (data) {
        var plan = data.route && data.route.transits && data.route.transits[0];
        if (!plan) throw new Error('未找到公交方案');
        var path = [], steps = [];
        (plan.segments || []).forEach(function (seg) {
          var walking = seg.walking && seg.walking.steps;
          if (walking) {
            path = path.concat(flattenSteps(walking));
            walking.forEach(function (s) { if (s.instruction) steps.push(s.instruction); });
          }
          var bl = seg.bus && seg.bus.buslines && seg.bus.buslines[0];
          if (bl) {
            (bl.polyline || '').split(';').forEach(function (pt) {
              var xy = pt.split(',');
              if (xy.length === 2) path.push([Number(xy[0]), Number(xy[1])]);
            });
            steps.push('乘坐 ' + pick(bl.name) + '：' + pick(bl.departure_stop && bl.departure_stop.name) +
              ' 上车 → ' + pick(bl.arrival_stop && bl.arrival_stop.name) + ' 下车');
          }
        });
        return {
          distance: Number(plan.distance) || 0,
          time: Number(plan.duration) || 0,
          cost: plan.cost,
          path: path,
          steps: steps
        };
      });
    }

    var pathName = mode === 'walking' ? '/v3/direction/walking'
      : mode === 'riding' ? '/v4/direction/bicycling' : '/v3/direction/driving';

    return restGet(pathName, { origin: o, destination: d, extensions: 'all' })
      .then(function (data) {
        var r = mode === 'riding'
          ? (data.data && data.data.paths && data.data.paths[0])
          : (data.route && data.route.paths && data.route.paths[0]);
        if (!r) throw new Error('未找到' + MODE_TEXT[mode] + '路线');
        var steps = r.steps || [];

        // v4 骑行接口用 polyline（"lng,lat;lng,lat"），v3 用 path 数组
        var path = [];
        if (mode === 'riding') {
          steps.forEach(function (s) {
            if (typeof s.polyline === 'string' && s.polyline) {
              s.polyline.split(';').forEach(function (pt) {
                var xy = pt.split(',');
                if (xy.length === 2 && isFinite(Number(xy[0]))) {
                  path.push([Number(xy[0]), Number(xy[1])]);
                }
              });
            } else {
              path = path.concat(flattenSteps([s]));
            }
          });
        } else {
          path = flattenSteps(steps);
        }

        return {
          distance: Number(r.distance) || 0,
          time: Number(r.duration || r.time) || 0,
          tolls: r.tolls,
          trafficLights: r.traffic_lights,
          path: path,
          steps: steps.map(function (s) { return s.instruction || ''; }).filter(Boolean)
        };
      });
  }

  /**
   * 统一路径规划入口
   * @param {{origin:string,destination:string,mode:string,city:string}} args
   */
  function planRoute(args) {
    var mode = (args.mode || 'driving').toLowerCase();
    if (['driving', 'walking', 'riding', 'transit'].indexOf(mode) < 0) mode = 'driving';

    // 公交规划必须有城市：缺省时优先用参数/已知城市，其次 IP 定位
    var cityReady = Promise.resolve(args.city || state.city || '');
    if (mode === 'transit' && !args.city && !state.city) {
      cityReady = locateIp().then(function (ip) { return ip.city; }).catch(function () { return ''; });
    }

    return Promise.all([
      cityReady,
      resolveLocation(args.origin, args.city),
      resolveLocation(args.destination, args.city)
    ]).then(function (arr) {
      var city = arr[0] || '';
      var o = arr[1], d = arr[2];
      var runner;
      if (state.mapReady) {
        runner = mode === 'transit'
          ? jsTransitRoute(o.lnglat, d.lnglat, city || o.city || d.city)
          : jsSimpleRoute(mode, o.lnglat, d.lnglat);
      } else {
        runner = Promise.resolve();
      }

      var fallback = function (err) {
        return restRoute(mode, o.lnglat, d.lnglat, city || o.city || d.city).catch(function () {
          throw err;
        });
      };

      return Promise.resolve(runner).then(function (r) {
        return r || restRoute(mode, o.lnglat, d.lnglat, city || o.city || d.city);
      }).catch(fallback).then(function (r) {
        var route = {
          mode: mode,
          modeText: MODE_TEXT[mode],
          origin: o.name,
          destination: d.name,
          originPoint: o.lnglat,
          destinationPoint: d.lnglat,
          distance: r.distance,
          time: r.time,
          cost: r.cost,
          tolls: r.tolls,
          trafficLights: r.trafficLights,
          path: r.path || [],
          steps: (r.steps || []).slice(0, 8)
        };
        state.lastRoute = route;
        renderRoute(route);
        if (state.map && !route.path.length) {
          state.map.setFitView(null, false, [60, 60, 60, 60], 15);
        }
        return route;
      });
    });
  }

  /* ==================== 天气 ==================== */

  function getWeather(city) {
    var target = city || state.city;
    if (!target) {
      return locateIp().then(function (ip) { return getWeather(ip.city); });
    }
    return Promise.all([
      restGet('/v3/weather/weatherInfo', { city: target }).catch(function () { return null; }),
      restGet('/v3/weather/weatherInfo', { city: target, extensions: 'all' }).catch(function () { return null; })
    ]).then(function (res) {
      var liveRaw = res[0] && res[0].lives && res[0].lives[0];
      var fc = res[1] && res[1].forecasts && res[1].forecasts[0];
      if (!liveRaw && !fc) throw new Error('「' + target + '」暂无天气数据，请确认城市名称');

      var casts = (fc && fc.casts) || [];
      var live = liveRaw ? {
        city: pick(liveRaw.city),
        province: pick(liveRaw.province),
        weather: pick(liveRaw.weather),
        temperature: pick(liveRaw.temperature),
        windDirection: pick(liveRaw.winddirection),
        windPower: pick(liveRaw.windpower),
        humidity: pick(liveRaw.humidity),
        reportTime: pick(liveRaw.reporttime)
      } : {
        city: pick(fc && fc.city),
        province: pick(fc && fc.province),
        weather: pick(casts[0] && casts[0].dayweather),
        temperature: pick(casts[0] && casts[0].daytemp),
        windDirection: pick(casts[0] && casts[0].daywind),
        windPower: pick(casts[0] && casts[0].daypower),
        humidity: '',
        reportTime: pick(fc && fc.reporttime)
      };

      return {
        live: live,
        forecasts: casts.map(function (c) {
          return {
            date: pick(c.date),
            week: pick(c.week),
            dayWeather: pick(c.dayweather),
            nightWeather: pick(c.nightweather),
            dayTemp: pick(c.daytemp),
            nightTemp: pick(c.nighttemp),
            dayWind: pick(c.daywind),
            dayPower: pick(c.daypower)
          };
        })
      };
    });
  }

  /* ==================== 静态地图 ==================== */

  function staticMapUrl(opts) {
    var key = restKey();
    var ll = opts.lnglat;
    if (!key || !ll) return '';
    var params = [
      'location=' + ll[0] + ',' + ll[1],
      'zoom=' + (opts.zoom || 14),
      'size=' + (opts.size || '600*360'),
      'scale=2',
      'key=' + encodeURIComponent(key)
    ];
    if (opts.markers !== false) {
      params.push('markers=' + encodeURIComponent('mid,0x2EE6C5,A:' + ll[0] + ',' + ll[1]));
    }
    return REST_HOST + '/v3/staticmap?' + params.join('&');
  }

  /* ==================== 导出 ==================== */

  global.AmapKit = {
    state: state,
    init: ensureMap,
    isReady: function () { return state.mapReady; },
    jsError: function () { return state.jsError; },
    hasKey: hasKey,
    hasJsKey: hasJsKey,
    clearOverlays: clearOverlays,
    renderPois: renderPois,
    renderRoute: renderRoute,
    locateIp: locateIp,
    locatePrecise: locatePrecise,
    resolveLocation: resolveLocation,
    geocode: geocode,
    searchPlace: searchPlace,
    searchAround: searchAround,
    planRoute: planRoute,
    getWeather: getWeather,
    staticMapUrl: staticMapUrl,
    getCity: function () { return state.city; },
    setCity: function (city, center) {
      if (city) state.city = city;
      if (center) state.cityCenter = center;
    },
    focus: function (lnglat, zoom) {
      if (state.map && lnglat) state.map.setZoomAndCenter(zoom || 15, lnglat);
    },
    getMap: function () { return state.map; }
  };
})(window);
