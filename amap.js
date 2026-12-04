/**
 * amap.js —— 高德「Web 服务」能力封装（纯前端，无需后端）
 *
 * 能力：地理编码/逆编码、关键字/周边搜索、驾车/步行/骑行/公交路线规划、
 *       天气查询、IP 定位（IPv6 降级）、静态地图。
 *
 * 静态地图约定：
 *   - paths 的 fillcolor 必须留空，否则折线会被封闭成多边形、多画一条起终点直线；
 *   - 轨迹点抽稀到 40 点，控制 URL 长度；
 *   - 只给起终点时先补全真实道路轨迹，补全失败则不画线。
 */
(function (global) {
  'use strict';

  const REST = 'https://restapi.amap.com';
  const LS = { key: 'amap.webkey', proxy: 'amap.proxy', city: 'amap.defaultCity' };

  function getLS(k, d) { try { return localStorage.getItem(k) || d || ''; } catch (e) { return d || ''; } }
  function setLS(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) {} }

  const cfg = {
    get key() { return getLS(LS.key).trim(); },
    set key(v) { setLS(LS.key, (v || '').trim()); },
    get proxy() { return getLS(LS.proxy).trim(); },
    set proxy(v) { setLS(LS.proxy, (v || '').trim()); },
    get defaultCity() { return getLS(LS.city).trim(); },
    set defaultCity(v) { setLS(LS.city, (v || '').trim()); }
  };

  class AmapError extends Error {
    constructor(message, info) { super(message); this.name = 'AmapError'; this.info = info || ''; }
  }

  const HINTS = {
    INVALID_USER_KEY: '高德 Key 无效，请确认填写的是「Web 服务」类型的 Key',
    INVALID_USER_SCODE: 'Key 与安全密钥不匹配，或该 Key 不支持 Web 服务',
    USER_KEY_RECYCLED: '高德 Key 已被回收，请重新创建',
    DAILY_QUERY_OVER_LIMIT: '今日调用量已超出配额',
    ACCESS_TOO_FREQUENT: '请求过于频繁，请稍后再试',
    INSUFFICIENT_PRIVILEGES: '该 Key 无此接口权限，请在高德控制台开通',
    SERVICE_NOT_AVAILABLE: '高德服务暂不可用',
    INVALID_PARAMS: '请求参数不合法'
  };
  function describe(data) { return HINTS[String(data && data.info || '')] || (data && data.info) || '高德接口返回异常'; }

  /* ---------- 请求层：fetch → JSONP → 代理 ---------- */

  function buildUrl(path, params) {
    const p = new URLSearchParams();
    Object.keys(params || {}).forEach(function (k) {
      const v = params[k];
      if (v === undefined || v === null || v === '') return;
      p.set(k, Array.isArray(v) ? v.join('|') : String(v));
    });
    p.set('key', cfg.key);
    p.set('output', 'json');
    return REST + path + '?' + p.toString();
  }

  function fetchJson(url, timeout) {
    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, timeout || 9000);
    return fetch(url, { signal: ctrl.signal, mode: 'cors' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || typeof data !== 'object') throw new Error('返回内容无法解析');
        return data;
      })
      .finally(function () { clearTimeout(timer); });
  }

  function jsonp(url, timeout) {
    return new Promise(function (resolve, reject) {
      const cb = '__amap_cb_' + Date.now() + '_' + Math.random().toString(36).slice(2);
      const script = document.createElement('script');
      let done = false;
      const timer = setTimeout(function () { finish(new Error('JSONP 超时')); }, timeout || 9000);
      function finish(err, data) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        script.onerror = script.onload = null;
        if (script.parentNode) script.parentNode.removeChild(script);
        try { delete global[cb]; } catch (e) { global[cb] = undefined; }
        err ? reject(err) : resolve(data);
      }
      global[cb] = function (data) { finish(null, data); };
      script.onerror = function () { finish(new Error('JSONP 加载失败')); };
      script.src = url + '&callback=' + cb;
      document.head.appendChild(script);
    });
  }

  function proxyUrl(url) {
    const p = cfg.proxy;
    if (!p) return '';
    return p.indexOf('{url}') >= 0 ? p.replace('{url}', encodeURIComponent(url)) : p + encodeURIComponent(url);
  }

  function call(path, params) {
    if (!cfg.key) throw new AmapError('请先在高德开放平台申请「Web 服务」类型 Key 并填写');
    const url = buildUrl(path, params);
    const runners = [
      function () { return fetchJson(url, 9000); },
      function () { return jsonp(url, 6000); }
    ];
    if (cfg.proxy) runners.push(function () { return fetchJson(proxyUrl(url), 16000); });

    let lastErr = null;
    function next(i) {
      if (i >= runners.length) {
        const tip = cfg.proxy ? '网络或跨域请求失败，请检查代理地址。' : '浏览器跨域请求被拦截：可配置跨域代理前缀后重试。';
        throw new AmapError(tip + (lastErr ? '（' + lastErr.message + '）' : ''));
      }
      return runners[i]().then(function (data) {
        if (data && data.status !== undefined && String(data.status) !== '1') throw new AmapError(describe(data), data.info);
        if (!data || data.status === undefined) throw new Error('返回结构异常');
        return data;
      }).catch(function (err) {
        if (err instanceof AmapError) throw err;
        lastErr = err;
        return next(i + 1);
      });
    }
    return next(0);
  }

  /* ---------- 工具 ---------- */

  const LATLNG_RE = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/;
  function parseLocation(loc) {
    if (!loc) return null;
    if (typeof loc === 'object' && loc.lng !== undefined && loc.lat !== undefined) {
      return { lng: Number(loc.lng), lat: Number(loc.lat) };
    }
    const m = LATLNG_RE.exec(String(loc));
    if (!m) return null;
    const lng = parseFloat(m[1]), lat = parseFloat(m[2]);
    if (!isFinite(lng) || !isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) return null;
    return { lng: lng, lat: lat };
  }
  function toLocString(loc) { const p = parseLocation(loc); return p ? p.lng.toFixed(6) + ',' + p.lat.toFixed(6) : ''; }
  function isLatLng(v) { return !!parseLocation(v); }
  function isIPv6(ip) { const s = String(ip || '').trim(); return /^[0-9a-fA-F:]+$/.test(s) && s.indexOf(':') >= 0; }

  function formatDistance(meters) {
    const m = Number(meters) || 0;
    if (m < 1000) return Math.round(m) + ' 米';
    if (m < 100000) return (m / 1000).toFixed(1) + ' 公里';
    return Math.round(m / 1000) + ' 公里';
  }
  function formatDuration(seconds) {
    const s = Number(seconds) || 0;
    if (s < 60) return Math.round(s) + ' 秒';
    const min = Math.round(s / 60);
    if (min < 60) return min + ' 分钟';
    const h = Math.floor(min / 60), m = min % 60;
    return h + ' 小时' + (m ? ' ' + m + ' 分钟' : '');
  }
  function simplify(points, max) {
    const limit = max || 40;
    if (!Array.isArray(points) || points.length <= limit) return points || [];
    const step = Math.ceil(points.length / limit);
    const out = [];
    for (let i = 0; i < points.length; i += step) out.push(points[i]);
    const last = points[points.length - 1];
    if (out[out.length - 1] !== last) out.push(last);
    return out;
  }

  function normalizePoi(p) {
    const loc = parseLocation(p.location);
    return {
      id: p.id || '',
      name: p.name || '未命名地点',
      type: (p.type || '').split(';').slice(-1)[0] || '',
      address: typeof p.address === 'string' ? p.address : '',
      location: loc ? loc.lng.toFixed(6) + ',' + loc.lat.toFixed(6) : '',
      tel: typeof p.tel === 'string' ? p.tel : '',
      district: p.adname || '',
      distance: p.distance ? Math.round(Number(p.distance)) : null,
      rating: (p.biz_ext && p.biz_ext.rating) || '',
      cost: (p.biz_ext && p.biz_ext.cost) || '',
      lng: loc ? loc.lng : null,
      lat: loc ? loc.lat : null
    };
  }

  /* ---------- 地理编码 / 逆编码 ---------- */

  async function geocode(address, city) {
    const data = await call('/v3/geocode/geo', { address: address, city: city || cfg.defaultCity });
    const g = (data.geocodes || [])[0];
    if (!g) throw new AmapError('没有找到「' + address + '」的坐标，请补充城市或换个说法');
    const loc = parseLocation(g.location);
    return {
      formatted: g.formatted_address || address,
      location: loc.lng.toFixed(6) + ',' + loc.lat.toFixed(6),
      lng: loc.lng, lat: loc.lat,
      level: g.level || '', adcode: g.adcode || '',
      province: g.province || '',
      city: typeof g.city === 'string' ? g.city : (g.province || ''),
      district: typeof g.district === 'string' ? g.district : ''
    };
  }

  async function regeo(location) {
    const data = await call('/v3/geocode/regeo', { location: toLocString(location), extensions: 'base', radius: 1000 });
    const r = data.regeocode || {};
    const c = r.addressComponent || {};
    return {
      formatted: typeof r.formatted_address === 'string' ? r.formatted_address : '',
      province: c.province || '',
      city: typeof c.city === 'string' ? c.city : (c.province || ''),
      district: c.district || '',
      township: c.township || '',
      adcode: c.adcode || '',
      citycode: c.citycode || ''
    };
  }

  async function resolvePoint(input, city) {
    if (isLatLng(input)) {
      const p = parseLocation(input);
      return { location: toLocString(p), lng: p.lng, lat: p.lat, name: String(input), resolved: false };
    }
    const g = await geocode(String(input || ''), city);
    return { location: g.location, lng: g.lng, lat: g.lat, name: g.formatted, resolved: true, geocode: g };
  }

  /* ---------- 搜索 ---------- */

  async function searchKeywords(keywords, options) {
    const opt = options || {};
    if (!keywords) throw new AmapError('请提供搜索关键词');
    const data = await call('/v3/place/text', {
      keywords: keywords,
      types: opt.types || '',
      city: opt.city || cfg.defaultCity,
      citylimit: opt.citylimit === undefined ? 'false' : String(!!opt.citylimit),
      children: 1,
      offset: Math.min(Math.max(Number(opt.pageSize) || 10, 1), 25),
      page: Math.max(Number(opt.page) || 1, 1),
      extensions: 'all'
    });
    const pois = (data.pois || []).map(normalizePoi).filter(function (p) { return p.location; });
    return { keyword: keywords, count: Number(data.count) || pois.length, city: opt.city || cfg.defaultCity || '', pois: pois };
  }

  async function searchAround(keywords, options) {
    const opt = options || {};
    const center = await resolvePoint(opt.location, opt.city);
    const radius = Math.min(Math.max(Number(opt.radius) || 2000, 100), 50000);
    const data = await call('/v3/place/around', {
      location: center.location,
      keywords: keywords || '',
      types: opt.types || '',
      radius: radius,
      sortrule: opt.sortrule || 'distance',
      offset: Math.min(Math.max(Number(opt.pageSize) || 10, 1), 25),
      page: Math.max(Number(opt.page) || 1, 1),
      extensions: 'all'
    });
    const pois = (data.pois || []).map(normalizePoi).filter(function (p) { return p.location; });
    return { center: center, radius: radius, keyword: keywords || '全部类型', count: pois.length, pois: pois };
  }

  /* ---------- 路线规划 ---------- */

  function flattenPolylines(steps) {
    const out = [];
    (steps || []).forEach(function (s) {
      String(s.polyline || '').split(';').forEach(function (pt) {
        if (pt && pt !== out[out.length - 1]) out.push(pt);
      });
    });
    return out;
  }

  const MODE_NAME = { driving: '驾车', walking: '步行', bicycling: '骑行', transit: '公交' };
  const MODE_ALIAS = { 驾车: 'driving', 开车: 'driving', 步行: 'walking', 走路: 'walking', 骑行: 'bicycling', 骑车: 'bicycling', 自行车: 'bicycling', 公交: 'transit', 地铁: 'transit', 公共交通: 'transit', riding: 'bicycling' };

  async function planRoute(mode, options) {
    const opt = options || {};
    const key = String(mode || 'driving').trim();
    const m = MODE_NAME[key] ? key : (MODE_ALIAS[key] || 'driving');
    const origin = await resolvePoint(opt.origin, opt.city);
    const destination = await resolvePoint(opt.destination, opt.city);

    if (m === 'driving' || m === 'walking') {
      const params = m === 'driving'
        ? { origin: origin.location, destination: destination.location, strategy: 0, extensions: 'all', ferry: 1 }
        : { origin: origin.location, destination: destination.location };
      const data = await call(m === 'driving' ? '/v3/direction/driving' : '/v3/direction/walking', params);
      const path = ((data.route || {}).paths || [])[0];
      if (!path) throw new AmapError('没有规划出' + MODE_NAME[m] + '路线');
      const steps = (path.steps || []).map(function (s) { return { instruction: s.instruction || s.road || '继续前行', road: s.road || '', distance: Number(s.distance) || 0, polyline: s.polyline || '' }; });
      return {
        mode: m, modeName: MODE_NAME[m], origin: origin, destination: destination,
        distance: Number(path.distance) || 0, duration: Number(path.duration) || 0,
        toll: m === 'driving' ? Number(path.tolls) || 0 : 0,
        taxiCost: m === 'driving' ? Number((data.route || {}).taxi_cost) || 0 : 0,
        trafficLights: m === 'driving' ? Number(path.traffic_lights) || 0 : 0,
        steps: steps, path: flattenPolylines(steps), polylines: flattenPolylines(steps)
      };
    }

    if (m === 'bicycling') {
      const data = await call('/v4/direction/bicycling', { origin: origin.location, destination: destination.location });
      const path = ((data.data || {}).paths || [])[0];
      if (!path) throw new AmapError('没有规划出骑行路线');
      const steps = (path.steps || []).map(function (s) { return { instruction: s.instruction || s.road || '继续前行', road: s.road || '', distance: Number(s.distance) || 0, polyline: s.polyline || '' }; });
      return {
        mode: 'bicycling', modeName: MODE_NAME.bicycling, origin: origin, destination: destination,
        distance: Number(path.distance) || 0, duration: Number(path.duration) || 0,
        steps: steps, path: flattenPolylines(steps), polylines: flattenPolylines(steps)
      };
    }

    // 公交
    let city = opt.city || '';
    if (!city) {
      const r = await regeo(origin.location);
      city = r.city || r.province || cfg.defaultCity;
    }
    const data = await call('/v3/direction/transit/integrated', {
      origin: origin.location, destination: destination.location,
      city: city, cityd: opt.cityd || '', strategy: 0, extensions: 'all'
    });
    const transits = (data.route || {}).transits || [];
    if (!transits.length) throw new AmapError('没有规划出公交方案，可能距离过远或城市信息不正确');
    const plans = transits.slice(0, 3).map(function (t, i) {
      return {
        index: i + 1,
        distance: Number(t.distance) || 0, duration: Number(t.duration) || 0, cost: Number(t.cost) || 0,
        walking: Number(t.walking_distance) || 0,
        lines: (t.segments || []).map(function (seg) {
          return (seg.bus && seg.bus.buslines && seg.bus.buslines[0] && seg.bus.buslines[0].name) || (seg.railway && seg.railway.name) || '';
        }).filter(Boolean)
      };
    });
    const best = plans[0];
    return {
      mode: 'transit', modeName: MODE_NAME.transit, city: city, origin: origin, destination: destination,
      distance: best.distance, duration: best.duration, cost: best.cost, plans: plans, path: [], polylines: []
    };
  }

  /* ---------- 天气 ---------- */

  async function weather(city) {
    let target = city || cfg.defaultCity;
    if (!target) throw new AmapError('请提供城市名称或 6 位 adcode');

    async function raw(t) {
      const base = await call('/v3/weather/weatherInfo', { city: t, extensions: 'base' }).catch(function () { return null; });
      const all = await call('/v3/weather/weatherInfo', { city: t, extensions: 'all' }).catch(function () { return null; });
      return { base: base, all: all };
    }

    let r = await raw(target);
    if (!(r.base && r.base.lives && r.base.lives.length) && !(r.all && r.all.forecasts && r.all.forecasts.length)) {
      if (/^\d{6}$/.test(String(target))) throw new AmapError('没有查询到该地区的天气数据');
      const g = await geocode(String(target), '');
      target = g.adcode || g.city || target;
      r = await raw(target);
      if (!(r.base && r.base.lives && r.base.lives.length) && !(r.all && r.all.forecasts && r.all.forecasts.length)) {
        throw new AmapError('没有查询到该地区的天气数据');
      }
    }

    const live = (r.base && r.base.lives && r.base.lives[0]) || null;
    const forecast = (r.all && r.all.forecasts && r.all.forecasts[0]) || null;
    return {
      query: target,
      city: (live && live.city) || (forecast && forecast.city) || String(target),
      province: (live && live.province) || (forecast && forecast.province) || '',
      adcode: (live && live.adcode) || (forecast && forecast.adcode) || '',
      reportTime: (live && live.reporttime) || (forecast && forecast.reporttime) || '',
      live: live ? { weather: live.weather, temperature: live.temperature, wind: (live.winddirection || '') + '风 ' + (live.windpower || ''), humidity: live.humidity } : null,
      casts: ((forecast && forecast.casts) || []).map(function (c) {
        return { date: c.date, week: c.week, day: c.dayweather, night: c.nightweather, dayTemp: c.daytemp, nightTemp: c.nighttemp, wind: (c.daywind || '') + '风 ' + (c.daypower || '') };
      })
    };
  }

  /* ---------- IP 定位（IPv6 降级） ---------- */

  async function ipLocate(ip) {
    // IPv6 降级：高德 /v3/ip 对 IPv6 支持有限，去掉 ip 参数让其按请求来源（通常 IPv4）判断。
    const queryIp = (ip && !isIPv6(ip)) ? String(ip).trim() : '';
    let data;
    try {
      data = await call('/v3/ip', { ip: queryIp });
    } catch (e) {
      if (queryIp) data = await call('/v3/ip', {}); // 显式 IPv4 失败 → 降级为按来源 IP
      else throw e;
    }

    let center = null;
    if (data.rectangle) {
      const seg = String(data.rectangle).split(';');
      if (seg.length === 2) {
        const a = parseLocation(seg[0]), b = parseLocation(seg[1]);
        if (a && b) center = { lng: (a.lng + b.lng) / 2, lat: (a.lat + b.lat) / 2 };
      }
    }
    const result = {
      province: data.province || '', city: data.city || '', adcode: data.adcode || '',
      rectangle: data.rectangle || '',
      center: center ? center.lng.toFixed(6) + ',' + center.lat.toFixed(6) : '',
      lng: center ? center.lng : null, lat: center ? center.lat : null,
      district: '', address: ''
    };
    if (center) {
      try {
        const r = await regeo(result.center);
        result.address = r.formatted;
        result.district = r.district;
        result.adcode = r.adcode || result.adcode;
        result.city = result.city || r.city;
      } catch (e) { /* 逆地理失败不影响定位 */ }
    }
    if (!result.city && !result.province) throw new AmapError('无法根据当前 IP 识别城市');
    return result;
  }

  /* ---------- 静态地图 ---------- */

  function buildMarkers(points) {
    if (!points || !points.length) return '';
    const colors = ['0x3155f5', '0x12b8a6', '0xe04057'];
    return points.slice(0, 4).map(function (pt, i) {
      const p = parseLocation(pt.location || pt);
      if (!p) return '';
      const color = pt.color || colors[i % colors.length];
      const label = String(pt.label || i + 1).charAt(0).toUpperCase();
      return 'mid,' + color + ',' + label + ':' + p.lng.toFixed(6) + ',' + p.lat.toFixed(6);
    }).filter(Boolean).join('|');
  }

  /** 构造 paths 样式串。fillcolor 必须留空，否则折线会被封闭成多边形。 */
  function buildPath(points, color, weight) {
    const list = simplify(points, 40); // 抽稀到 40 点
    if (!list || list.length < 2) return '';
    // 格式：粗细,颜色,透明度,填充颜色,填充透明度:坐标序列 —— 填充颜色留空
    return (weight || 6) + ',' + (color || '0x3155f5') + ',0.9,,:' + list.join(';');
  }

  function bboxCenter(list) {
    const parsed = (list || []).map(parseLocation).filter(Boolean);
    if (!parsed.length) return null;
    let minLng = 999, maxLng = -999, minLat = 999, maxLat = -999;
    parsed.forEach(function (p) {
      minLng = Math.min(minLng, p.lng); maxLng = Math.max(maxLng, p.lng);
      minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat);
    });
    return { lng: (minLng + maxLng) / 2, lat: (minLat + maxLat) / 2 };
  }

  function estimateZoom(points) {
    const parsed = (points || []).map(parseLocation).filter(Boolean);
    if (parsed.length < 2) return 14;
    let minLng = 999, maxLng = -999, minLat = 999, maxLat = -999;
    parsed.forEach(function (p) {
      minLng = Math.min(minLng, p.lng); maxLng = Math.max(maxLng, p.lng);
      minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat);
    });
    const span = Math.max(maxLng - minLng, maxLat - minLat);
    if (span < 0.004) return 15;
    if (span < 0.012) return 14;
    if (span < 0.035) return 12;
    if (span < 0.09) return 11;
    if (span < 0.3) return 10;
    if (span < 0.8) return 9;
    return 7;
  }

  /** 同步构造静态地图 URL：path 需为已确定轨迹（>=2 点），points 为标注。 */
  function staticMapUrl(opt) {
    const o = opt || {};
    const path = (Array.isArray(o.path) && o.path.length >= 2) ? o.path : [];
    const raw = path.concat((o.points || []).map(function (p) { return p.location || p; }));
    const c = parseLocation(o.center) || bboxCenter(raw);
    if (!c) return '';

    const params = new URLSearchParams();
    params.set('location', c.lng.toFixed(6) + ',' + c.lat.toFixed(6));
    params.set('zoom', String(o.zoom || estimateZoom(raw)));
    params.set('size', o.size || '750*460');
    params.set('scale', String(o.scale || 2));

    const markers = buildMarkers(o.points);
    if (markers) params.set('markers', markers);
    if (path.length) {
      const p = buildPath(path, o.color, o.weight);
      if (p) params.set('paths', p);
    }
    params.set('key', cfg.key);
    return REST + '/v3/staticmap?' + params.toString();
  }

  /** 只给起终点时，补全真实道路轨迹；失败返回空数组（即不画线）。 */
  async function fillRoadPath(origin, destination, mode) {
    try {
      const route = await planRoute(mode || 'driving', { origin: origin, destination: destination });
      return route.path && route.path.length >= 2 ? route.path : [];
    } catch (e) {
      return [];
    }
  }

  /**
   * 异步构造静态地图 URL。
   * 当只给起终点（origin+destination，或 path 恰为 2 点）时，先补全真实道路轨迹；
   * 补全失败则不画线（仅保留起终点标注）。
   */
  async function staticMap(opt) {
    const o = opt || {};
    let path = [];
    let needFill = false;

    if (o.origin && o.destination) {
      const a = await resolvePoint(o.origin, o.city);
      const b = await resolvePoint(o.destination, o.city);
      path = [a.location, b.location];
      needFill = true;
    } else if (Array.isArray(o.path) && o.path.length >= 2) {
      path = o.path.map(function (p) { return toLocString(p); }).filter(Boolean);
      if (path.length === 2) needFill = true;
    }

    if (needFill && o.autoRoute !== false) {
      path = await fillRoadPath(path[0], path[1], o.routeMode || 'driving');
    }

    return staticMapUrl({ size: o.size, scale: o.scale, color: o.color, weight: o.weight, points: o.points, center: o.center, path: path });
  }

  function amapLink(opt) {
    const o = opt || {};
    const first = (o.points && o.points[0]) || {};
    const loc = parseLocation(first.location || first || o.center);
    if (!loc) return '';
    const name = encodeURIComponent(first.name || o.title || '目标位置');
    return 'https://uri.amap.com/marker?position=' + loc.lng + ',' + loc.lat + '&name=' + name + '&coordinate=gaode&callnative=0';
  }

  /* ---------- 导出 ---------- */

  global.Amap = {
    cfg: cfg,
    AmapError: AmapError,
    call: call,
    parseLocation: parseLocation,
    toLocString: toLocString,
    isLatLng: isLatLng,
    isIPv6: isIPv6,
    formatDistance: formatDistance,
    formatDuration: formatDuration,
    simplify: simplify,
    geocode: geocode,
    regeo: regeo,
    resolvePoint: resolvePoint,
    searchKeywords: searchKeywords,
    searchAround: searchAround,
    planRoute: planRoute,
    weather: weather,
    ipLocate: ipLocate,
    staticMapUrl: staticMapUrl,
    staticMap: staticMap,
    fillRoadPath: fillRoadPath,
    buildMarkers: buildMarkers,
    buildPath: buildPath,
    estimateZoom: estimateZoom,
    amapLink: amapLink
  };
})(window);
