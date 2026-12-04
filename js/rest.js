/* 高德 Web 服务（REST）客户端：优先 fetch，失败（含 file:// 跨域）时回退 JSONP */
window.App = window.App || {};

App.Rest = (function () {
  const BASE = 'https://restapi.amap.com';

  const pick = v => (Array.isArray(v) ? v.join('') : v || '');

  function qs(params) {
    const sp = new URLSearchParams();
    Object.keys(params).forEach(k => {
      const v = params[k];
      if (v !== undefined && v !== null && v !== '') sp.append(k, v);
    });
    return sp.toString();
  }

  function jsonp(url) {
    return new Promise((resolve, reject) => {
      const cb = '__amap_cb_' + Math.random().toString(36).slice(2);
      const script = document.createElement('script');
      let done = false;

      const timer = setTimeout(() => finish(new Error('高德接口请求超时，请检查网络')), 15000);

      function finish(err, data) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { delete window[cb]; } catch (e) { window[cb] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
        err ? reject(err) : resolve(data);
      }

      window[cb] = data => finish(null, data);
      script.onerror = () => finish(new Error('高德接口加载失败，请检查 Key 与网络'));
      script.src = url + '&callback=' + cb;
      document.head.appendChild(script);
    });
  }

  async function fetchJson(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function buildUrl(path, params) {
    const key = App.Config.webKey();
    if (!key) throw new Error('未配置「高德 Web 服务 Key」，请在设置中填写');
    return BASE + path + '?' + qs({ ...params, key, output: 'JSON' });
  }

  async function call(path, params) {
    const url = buildUrl(path, params);
    let data;

    // 高德接口允许跨域（含 Origin: null），优先 fetch；失败再回退 JSONP
    try {
      data = await fetchJson(url);
    } catch (e) {
      data = await jsonp(url);
    }

    if (String(data.status) !== '1') {
      throw new Error('高德接口返回错误：' + (data.info || data.infocode || '未知原因'));
    }
    return data;
  }

  /* ---------------- 接口封装 ---------------- */
  const ip = ipAddr => call('/v3/ip', { ip: ipAddr });
  const geo = (address, city) => call('/v3/geocode/geo', { address, city });
  const regeo = (location, opt) => call('/v3/geocode/regeo', {
    location,
    radius: (opt && opt.radius) || 1000,
    poitype: opt && opt.poitype,
    extensions: (opt && opt.extensions) || 'base'
  });

  const text = o => call('/v3/place/text', {
    keywords: o.keywords,
    city: o.city,
    types: o.types,
    citylimit: o.city ? 'true' : 'false',
    offset: o.offset || 10,
    page: o.page || 1,
    extensions: 'base'
  });

  const around = o => call('/v3/place/around', {
    location: o.location,
    keywords: o.keywords,
    types: o.types,
    radius: o.radius || 3000,
    offset: o.offset || 10,
    page: o.page || 1,
    extensions: 'base'
  });

  function direction(mode, o) {
    if (mode === 'transit') {
      return call('/v3/direction/transit/integrated', {
        origin: o.origin,
        destination: o.destination,
        city: o.city,
        cityd: o.cityd,
        strategy: o.strategy === undefined ? 0 : o.strategy,
        extensions: 'all'
      });
    }
    const path = { driving: '/v3/direction/driving', walking: '/v3/direction/walking', riding: '/v3/direction/bicycling' }[mode];
    if (!path) throw new Error('不支持的出行方式：' + mode);
    return call(path, {
      origin: o.origin,
      destination: o.destination,
      strategy: o.strategy === undefined ? 0 : o.strategy,
      extensions: 'all'
    });
  }

  function weather(city, type) {
    return call('/v3/weather/weatherInfo', {
      city,
      extensions: type === 'forecast' ? 'all' : 'base'
    });
  }

  function staticUrl(o) {
    const key = App.Config.webKey();
    if (!key) throw new Error('未配置「高德 Web 服务 Key」，请在设置中填写');
    // 静态图接口直接返回图片，不能带 output=JSON
    return BASE + '/v3/staticmap?' + qs({
      location: o.location,
      zoom: o.zoom || 12,
      size: o.size || '750*500',
      scale: o.scale || 2,
      markers: o.markers,
      paths: o.paths,
      traffic: o.traffic,
      key
    });
  }

  /* ---------------- 解析工具 ---------------- */
  function toPath(str) {
    if (!str) return [];
    return String(str).split(';').filter(Boolean).map(seg => {
      const p = seg.split(',').map(Number);
      return p.length === 2 && !isNaN(p[0]) && !isNaN(p[1]) ? p : null;
    }).filter(Boolean);
  }

  function parseRoute(mode, data) {
    const route = data.route || {};
    if (mode === 'transit') {
      const t = (route.transits || [])[0];
      if (!t) throw new Error('未找到可用公交方案');
      let points = [];
      const steps = [];
      (t.segments || []).forEach(seg => {
        if (seg.walking) {
          (seg.walking.steps || []).forEach(w => { points = points.concat(toPath(w.polyline)); });
          if (Number(seg.walking.distance) > 0) steps.push({ text: '步行 ' + seg.walking.distance + ' 米', distance: Number(seg.walking.distance) || 0 });
        }
        const bl = seg.bus && seg.bus.buslines && seg.bus.buslines[0];
        if (bl) {
          points = points.concat(toPath(bl.polyline));
          const from = pick(bl.departure_stop && bl.departure_stop.name);
          const to = pick(bl.arrival_stop && bl.arrival_stop.name);
          steps.push({ text: (bl.name || '公交') + '：' + from + ' → ' + to + (bl.via_num ? '（' + bl.via_num + ' 站）' : ''), distance: Number(bl.distance) || 0 });
        }
        if (seg.railway) {
          points = points.concat(toPath(seg.railway.polyline));
          steps.push({ text: (seg.railway.name || '铁路') + ' ' + (seg.railway.trip || ''), distance: Number(seg.railway.distance) || 0 });
        }
        if (seg.taxi) {
          steps.push({ text: '打车 ' + (seg.taxi.distance || 0) + ' 米', distance: Number(seg.taxi.distance) || 0 });
        }
      });
      return {
        distance: Number(t.distance) || 0,
        duration: Number(t.duration) || 0,
        cost: Number(t.cost) || 0,
        walkingDistance: Number(t.walking_distance) || 0,
        points,
        steps
      };
    }

    const p = (route.paths || [])[0];
    if (!p) throw new Error('未找到可用路线');
    let points = [];
    const steps = (p.steps || []).map(s => {
      points = points.concat(toPath(s.polyline));
      return {
        text: pick(s.instruction) || (s.road ? pick(s.road) : '继续前行'),
        road: pick(s.road),
        distance: Number(s.distance) || 0,
        duration: Number(s.duration) || 0
      };
    });
    return {
      distance: Number(p.distance) || 0,
      duration: Number(p.duration) || 0,
      tolls: Number(p.tolls) || 0,
      trafficLights: Number(p.traffic_lights) || 0,
      points,
      steps
    };
  }

  function rectCenter(rect) {
    if (!rect) return null;
    const parts = String(rect).split(';');
    if (parts.length < 2) return null;
    const a = parts[0].split(',').map(Number);
    const b = parts[1].split(',').map(Number);
    if (a.length !== 2 || b.length !== 2 || isNaN(a[0]) || isNaN(b[0])) return null;
    return [Number(((a[0] + b[0]) / 2).toFixed(6)), Number(((a[1] + b[1]) / 2).toFixed(6))];
  }

  return {
    call, ip, geo, regeo, text, around, direction, weather, staticUrl,
    toPath, parseRoute, rectCenter, pick
  };
})();
