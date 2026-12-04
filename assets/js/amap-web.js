/* 高德 Web 服务（REST）：仅使用「Web服务 Key」 */
(function () {
  'use strict';

  var BASE = 'https://restapi.amap.com';
  var TIMEOUT = 12000;

  var FRIENDLY = {
    INVALID_USER_KEY: '高德 Web服务 Key 无效，请检查设置中的「Web服务 Key」',
    USERKEY_PLAT_NOMATCH: '该 Key 与 Web服务 平台不匹配（JS API Key 不能调用 REST 接口）',
    INVALID_USER_SCODE: '安全密钥校验失败，请检查 securityJsCode',
    INVALID_USER_SIGNATURE: 'Key 签名校验失败',
    DAILY_QUERY_OVER_LIMIT: '今日调用量已达上限，请明日再试或更换 Key',
    USER_DAILY_QUERY_OVER_LIMIT: '今日调用量已达上限',
    INSUFFICIENT_PRIVILEGES: '该 Key 未开通此接口权限，请到高德控制台确认服务类型',
    SERVICE_NOT_AVAILABLE: '高德服务暂不可用，请稍后重试',
    INVALID_PARAMS: '请求参数有误，请补充更准确的地点或城市',
    UNKNOWN_ERROR: '高德服务返回未知错误，请稍后重试'
  };

  function AmapError(message, code) {
    this.name = 'AmapError';
    this.message = message || '高德服务异常';
    this.code = code || '';
  }
  AmapError.prototype = Object.create(Error.prototype);

  function requireWebKey() {
    var key = XL.webKey();
    if (!key) throw new AmapError('未配置高德「Web服务 Key」，该能力不可用。请在设置中填写后重试。', 'NO_WEB_KEY');
    return key;
  }

  function buildQuery(params) {
    return Object.keys(params).filter(function (k) {
      var v = params[k];
      return v !== undefined && v !== null && v !== '';
    }).map(function (k) {
      return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
    }).join('&');
  }

  async function request(path, params, timeout) {
    var key = requireWebKey();
    var url = BASE + path + '?' + buildQuery(Object.assign({ key: key }, params || {}));
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeout || TIMEOUT);
    var res;
    try {
      res = await fetch(url, { signal: ctrl.signal });
    } catch (err) {
      clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new AmapError('高德接口请求超时，请检查网络后重试', 'TIMEOUT');
      throw new AmapError('无法连接高德接口（网络异常或被浏览器拦截）', 'NETWORK');
    }
    clearTimeout(timer);
    if (!res.ok) throw new AmapError('高德接口返回 HTTP ' + res.status, 'HTTP_' + res.status);
    var data = await res.json();
    if (data.status !== '1') {
      var info = data.infocode || '';
      throw new AmapError(FRIENDLY[info] || ('高德服务返回错误：' + (data.info || '未知错误') + (info ? '（' + info + '）' : '')), info);
    }
    return data;
  }

  function parsePolyline(str) {
    if (!str || typeof str !== 'string') return [];
    return str.split(';').map(function (pair) {
      var p = pair.split(',');
      var lng = Number(p[0]);
      var lat = Number(p[1]);
      return isFinite(lng) && isFinite(lat) ? [lng, lat] : null;
    }).filter(Boolean);
  }

  function normalizePoi(raw) {
    if (!raw) return null;
    var loc = XL.parseLocation(raw.location);
    if (!loc) return null;
    var type = raw.type || '';
    if (typeof type === 'string' && type.indexOf(';') >= 0) type = type.split(';')[0];
    return {
      id: raw.id || '',
      name: raw.name || '未命名地点',
      address: typeof raw.address === 'string' ? raw.address : '',
      type: type,
      location: loc,
      distance: raw.distance ? Number(raw.distance) : null,
      tel: typeof raw.tel === 'string' ? raw.tel : ''
    };
  }

  /* IP 定位 */
  async function ipLocate() {
    var data = await request('/v3/ip', {});
    var center = null;
    if (data.rectangle) {
      var parts = String(data.rectangle).split(';');
      if (parts.length === 2) {
        var a = XL.parseLocation(parts[0]);
        var b = XL.parseLocation(parts[1]);
        if (a && b) center = { lng: (a.lng + b.lng) / 2, lat: (a.lat + b.lat) / 2 };
      }
    }
    return {
      province: typeof data.province === 'string' ? data.province : '',
      city: typeof data.city === 'string' ? data.city : '',
      adcode: data.adcode || '',
      rectangle: data.rectangle || '',
      center: center
    };
  }

  /* 地理编码 / 逆编码 */
  async function geocode(address, city) {
    var data = await request('/v3/geocode/geo', { address: address, city: city || '' });
    var g = (data.geocodes || [])[0];
    if (!g || !g.location) throw new AmapError('没有解析到「' + address + '」的坐标，请换一个更具体的地名', 'NO_RESULT');
    return {
      formatted: g.formatted_address || address,
      location: XL.parseLocation(g.location),
      adcode: g.adcode || '',
      city: typeof g.city === 'string' ? g.city : (g.province || ''),
      citycode: g.citycode || '',
      level: g.level || ''
    };
  }

  async function regeo(lng, lat) {
    var data = await request('/v3/geocode/regeo', {
      location: lng + ',' + lat, extensions: 'base', radius: 1000
    });
    var rc = data.regeocode || {};
    var ac = rc.addressComponent || {};
    return {
      formatted: rc.formatted_address || '',
      province: ac.province || '',
      city: typeof ac.city === 'string' && ac.city ? ac.city : (ac.province || ''),
      district: ac.district || '',
      adcode: ac.adcode || '',
      township: ac.township || '',
      street: ac.streetNumber && ac.streetNumber.street ? ac.streetNumber.street : '',
      pois: (rc.pois || []).slice(0, 3).map(function (p) { return p.name; })
    };
  }

  /* POI 检索 */
  async function searchText(keyword, city) {
    var data;
    try {
      data = await request('/v5/place/text', { keywords: keyword, city: city || '', page_size: 8, page_num: 1, show_fields: 'business' });
    } catch (err) {
      if (['INVALID_PARAMS', 'SERVICE_NOT_AVAILABLE', 'INSUFFICIENT_PRIVILEGES', 'UNKNOWN_ERROR'].indexOf(err.code) < 0) throw err;
      data = await request('/v3/place/text', { keywords: keyword, city: city || '', offset: 8, page: 1, extensions: 'base' });
    }
    return (data.pois || []).map(normalizePoi).filter(Boolean);
  }

  async function searchAround(keyword, lng, lat, radius) {
    var r = Math.min(Math.max(Number(radius) || 1500, 100), 50000);
    var data;
    try {
      data = await request('/v5/place/around', {
        keywords: keyword || '', location: lng + ',' + lat, radius: r,
        page_size: 8, page_num: 1, show_fields: 'business'
      });
    } catch (err) {
      if (['INVALID_PARAMS', 'SERVICE_NOT_AVAILABLE', 'INSUFFICIENT_PRIVILEGES', 'UNKNOWN_ERROR'].indexOf(err.code) < 0) throw err;
      data = await request('/v3/place/around', {
        keywords: keyword || '', location: lng + ',' + lat, radius: r, offset: 8, page: 1, extensions: 'base'
      });
    }
    return (data.pois || []).map(normalizePoi).filter(Boolean);
  }

  /* 路径规划 */
  function normalizeSteps(steps) {
    return (steps || []).map(function (s) {
      return {
        instruction: String(s.instruction || '').replace(/<[^>]+>/g, ''),
        road: typeof s.road === 'string' ? s.road : '',
        distance: Number(s.distance) || 0,
        duration: Number(s.duration) || 0,
        polyline: parsePolyline(s.polyline)
      };
    });
  }

  function routeFromPaths(paths, mode, label) {
    return (paths || []).slice(0, 3).map(function (p, i) {
      var steps = normalizeSteps(p.steps);
      var pts = [];
      steps.forEach(function (s) { pts = pts.concat(s.polyline); });
      return {
        mode: mode,
        label: (paths.length > 1 ? label + ' ' + (i + 1) : label),
        distance: Number(p.distance) || 0,
        duration: Number(p.duration) || 0,
        cost: p.tolls ? Number(p.tolls) : 0,
        steps: steps,
        path: pts.length > 1 ? pts : parsePolyline(p.polyline)
      };
    }).filter(function (r) { return r.distance > 0; });
  }

  async function planDriving(origin, destination) {
    var data = await request('/v3/direction/driving', { origin: origin, destination: destination, extensions: 'all', strategy: 0 });
    return routeFromPaths((data.route && data.route.paths) || [], 'driving', '驾车');
  }

  async function planWalking(origin, destination) {
    var data = await request('/v3/direction/walking', { origin: origin, destination: destination });
    return routeFromPaths((data.route && data.route.paths) || [], 'walking', '步行');
  }

  async function planBicycling(origin, destination) {
    var data = await request('/v4/direction/bicycling', { origin: origin, destination: destination });
    return routeFromPaths((data.data && data.data.paths) || [], 'bicycling', '骑行');
  }

  function parseTransit(transits) {
    return (transits || []).slice(0, 3).map(function (t) {
      var lines = [];
      var segments = [];
      (t.segments || []).forEach(function (seg) {
        if (seg.walking && seg.walking.distance) {
          segments.push({
            type: 'walk',
            title: '步行 ' + Math.round(Number(seg.walking.distance)) + ' 米',
            distance: Number(seg.walking.distance) || 0,
            polyline: parsePolyline(seg.walking.polyline)
          });
          return;
        }
        if (seg.bus && seg.bus.buslines && seg.bus.buslines.length) {
          var line = seg.bus.buslines[0];
          lines.push(line.name || '公交');
          segments.push({
            type: 'bus',
            title: line.name + '（' + (line.departure_stop ? line.departure_stop.name : '') +
              ' → ' + (line.arrival_stop ? line.arrival_stop.name : '') + '）',
            distance: Number(line.distance) || 0,
            polyline: parsePolyline(line.polyline)
          });
          return;
        }
        if (seg.railway) {
          lines.push(seg.railway.name || '铁路');
          var rp = [];
          if (seg.railway.departure_stop) rp.push(XL.parseLocation(seg.railway.departure_stop.location));
          if (seg.railway.arrival_stop) rp.push(XL.parseLocation(seg.railway.arrival_stop.location));
          segments.push({
            type: 'railway',
            title: seg.railway.name || '铁路',
            distance: Number(seg.railway.distance) || 0,
            polyline: rp.filter(Boolean).map(function (p) { return [p.lng, p.lat]; })
          });
          return;
        }
        if (seg.taxi && seg.taxi.distance) {
          segments.push({
            type: 'taxi',
            title: '出租车 ' + Math.round(Number(seg.taxi.distance)) + ' 米',
            distance: Number(seg.taxi.distance) || 0,
            polyline: parsePolyline(seg.taxi.polyline)
          });
        }
      });
      var path = [];
      segments.forEach(function (s) { path = path.concat(s.polyline); });
      return {
        mode: 'transit',
        label: lines.length ? lines.join(' → ') : '公共交通',
        distance: Number(t.distance) || 0,
        duration: Number(t.duration) || 0,
        cost: Number(t.cost) || 0,
        segments: segments,
        steps: segments.map(function (s) { return { instruction: s.title, road: s.title, distance: s.distance, polyline: s.polyline }; }),
        path: path
      };
    }).filter(function (r) { return r.distance > 0; });
  }

  async function planTransit(origin, destination, opts) {
    var data = await request('/v3/direction/transit/integrated', {
      origin: origin, destination: destination,
      city: (opts && opts.city) || '', cityd: (opts && opts.cityd) || '',
      extensions: 'all'
    });
    var route = data.route || {};
    return parseTransit(route.transits || []);
  }

  function toCoord(v) {
    var p = XL.parseLocation(v);
    if (!p) throw new AmapError('起点或终点坐标不合法', 'BAD_COORD');
    return p.lng.toFixed(6) + ',' + p.lat.toFixed(6);
  }

  async function planRoute(mode, origin, destination, opts) {
    var o = toCoord(origin);
    var d = toCoord(destination);
    if (mode === 'walking') return planWalking(o, d);
    if (mode === 'bicycling') return planBicycling(o, d);
    if (mode === 'transit') return planTransit(o, d, opts);
    return planDriving(o, d);
  }

  /* 天气 */
  async function getWeather(city, type) {
    var data = await request('/v3/weather/weatherInfo', {
      city: city, extensions: type === 'live' ? 'base' : 'all'
    });
    if (type === 'live') {
      var l = (data.lives || [])[0];
      if (!l) throw new AmapError('没有查询到「' + city + '」的实时天气', 'NO_RESULT');
      return {
        type: 'live', city: l.city, weather: l.weather,
        temperature: Number(l.temperature), humidity: Number(l.humidity),
        windDirection: l.winddirection, windPower: l.windpower, reporttime: l.reporttime
      };
    }
    var f = (data.forecasts || [])[0];
    if (!f) throw new AmapError('没有查询到「' + city + '」的天气预报', 'NO_RESULT');
    return {
      type: 'forecast', city: f.city, adcode: f.adcode, reporttime: f.reporttime,
      casts: (f.casts || []).map(function (c) {
        return {
          date: c.date, week: c.week,
          dayWeather: c.dayweather, nightWeather: c.nightweather,
          dayTemp: Number(c.daytemp), nightTemp: Number(c.nighttemp),
          dayWind: c.daywind, nightWind: c.nightwind,
          dayPower: c.daypower, nightPower: c.nightpower
        };
      })
    };
  }

  /* 静态地图：直接给 <img src>，避免跨域 */
  function staticMapUrl(opts) {
    var key = requireWebKey();
    var o = opts || {};
    var center = XL.parseLocation(o.center);
    var params = { key: key, size: o.size || '600*300', zoom: o.zoom || 13, scale: 2 };
    if (center) params.location = toCoord(center);
    if (o.markers && o.markers.length) {
      var styles = { start: ['large', '0x1c7355', '起'], end: ['large', '0xc02f3e', '终'], poi: ['mid', '0x64b18c', ''] };
      var groups = {};
      o.markers.slice(0, 10).forEach(function (m) {
        var loc = XL.parseLocation(m.location);
        if (!loc) return;
        var kind = m.kind === 'start' || m.kind === 'end' ? m.kind : 'poi';
        (groups[kind] = groups[kind] || []).push(toCoord(loc));
      });
      var parts = Object.keys(groups).map(function (kind) {
        return styles[kind].join(',') + ':' + groups[kind].join(';');
      });
      if (parts.length) params.markers = parts.join('|');
    }
    return BASE + '/v3/staticmap?' + buildQuery(params);
  }

  var XL = window.XL = window.XL || {};
  XL.AmapError = AmapError;
  XL.amap = {
    ipLocate: ipLocate, geocode: geocode, regeo: regeo,
    searchText: searchText, searchAround: searchAround,
    planRoute: planRoute, getWeather: getWeather, staticMapUrl: staticMapUrl
  };

})();
