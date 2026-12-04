(function () {
  'use strict';
  var TA = window.TA;
  var jsonpSeq = 0;

  var ERROR_MAP = {
    INVALID_USER_KEY: '高德 Key 无效，请检查是否填写正确',
    USERKEY_PLAT_NOMATCH: 'Key 平台类型不匹配：检索/路线/天气请使用 Web 服务 Key',
    INSUFFICIENT_PRIVILEGES: '该 Key 没有调用此接口的权限',
    DAILY_QUERY_OVER_LIMIT: '高德接口今日配额已用完',
    INVALID_USER_SCODE: '安全密钥无效，请检查 JS API 安全密钥',
    INVALID_PARAMS: '高德接口参数不完整',
    SERVICE_NOT_AVAILABLE: '高德服务暂时不可用，请稍后重试',
    INVALID_USER_DOMAIN: 'JS API Key 的域名白名单不包含当前页面'
  };

  function friendlyAmapError(data) {
    if (!data) return '高德接口未返回数据';
    var info = data.info || '';
    return ERROR_MAP[info] || ('高德接口返回错误：' + (info || data.infocode || '未知错误'));
  }

  function requireWebKey() {
    var key = (TA.state.settings || {}).amapWebKey;
    if (!key) throw new Error('未配置高德 Web 服务 Key，无法调用实时地图数据');
    return key;
  }

  TA.amapRequest = function (path, params) {
    var key;
    try { key = requireWebKey(); } catch (e) { return Promise.reject(e); }
    return new Promise(function (resolve, reject) {
      var callbackName = '__amap_jsonp_' + (++jsonpSeq) + '_' + Date.now();
      var query = new URLSearchParams();
      Object.keys(params || {}).forEach(function (name) {
        var value = params[name];
        if (value !== undefined && value !== null && value !== '') query.set(name, value);
      });
      query.set('key', key);
      query.set('output', 'json');
      query.set('callback', callbackName);

      var script = document.createElement('script');
      var finished = false;
      var timer = setTimeout(function () {
        finish(new Error('高德接口请求超时，请检查网络或 Key'));
      }, 15000);

      function cleanup() {
        clearTimeout(timer);
        delete window[callbackName];
        if (script.parentNode) script.parentNode.removeChild(script);
      }
      function finish(error, data) {
        if (finished) return;
        finished = true;
        cleanup();
        if (error) reject(error); else resolve(data);
      }
      window[callbackName] = function (data) {
        if (!data || String(data.status) !== '1') {
          finish(new Error(friendlyAmapError(data)));
        } else {
          finish(null, data);
        }
      };
      script.src = 'https://restapi.amap.com' + path + '?' + query.toString();
      script.async = true;
      script.onerror = function () {
        finish(new Error('高德接口脚本加载失败，请检查网络、Key 或浏览器拦截设置'));
      };
      document.head.appendChild(script);
    });
  };

  TA.locationString = function (value) {
    if (Array.isArray(value) && value.length >= 2) {
      var lng = Number(value[0]);
      var lat = Number(value[1]);
      if (isFinite(lng) && isFinite(lat)) return lng.toFixed(6) + ',' + lat.toFixed(6);
    }
    if (value && typeof value === 'object' && value.lng != null && value.lat != null) {
      return TA.locationString([value.lng, value.lat]);
    }
    var text = String(value == null ? '' : value).trim();
    if (/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(text)) {
      var parts = text.split(',').map(Number);
      return parts[0].toFixed(6) + ',' + parts[1].toFixed(6);
    }
    return '';
  };

  TA.locationArray = function (value) {
    var text = TA.locationString(value);
    return text ? text.split(',').map(Number) : null;
  };

  TA.formatDistance = function (meters) {
    var n = Number(meters);
    if (!isFinite(n)) return '';
    return n >= 1000 ? (n / 1000).toFixed(1) + ' 公里' : Math.round(n) + ' 米';
  };

  TA.formatDuration = function (seconds) {
    var n = Number(seconds);
    if (!isFinite(n)) return '';
    var minutes = Math.round(n / 60);
    return minutes >= 60
      ? Math.floor(minutes / 60) + ' 小时 ' + (minutes % 60) + ' 分钟'
      : minutes + ' 分钟';
  };

  function normalizePoi(poi) {
    if (!poi || !poi.location) return null;
    var address = poi.address;
    if (Array.isArray(address)) address = address.join('');
    return {
      id: poi.id || '',
      name: poi.name || '未命名地点',
      type: poi.type || '',
      address: typeof address === 'string' ? address : '',
      location: TA.locationString(poi.location),
      tel: typeof poi.tel === 'string' ? poi.tel : '',
      province: poi.pname || '',
      city: poi.cityname || '',
      district: poi.adname || '',
      distance: poi.distance ? Number(poi.distance) : null,
      business_area: poi.business_area || ''
    };
  }

  function normalizePois(list) {
    return (list || []).map(normalizePoi).filter(Boolean);
  }

  TA.parsePolyline = function (value) {
    if (!value || typeof value !== 'string') return [];
    return value.split(';').map(function (pair) {
      var parts = pair.split(',').map(Number);
      return parts.length === 2 && isFinite(parts[0]) && isFinite(parts[1]) ? parts : null;
    }).filter(Boolean);
  };

  function mergePath(points) {
    var result = [];
    (points || []).forEach(function (point) {
      var last = result[result.length - 1];
      if (!last || last[0] !== point[0] || last[1] !== point[1]) result.push(point);
    });
    return result;
  }

  TA.amap = TA.amap || {};

  TA.amap.ip = async function () {
    var data = await TA.amapRequest('/v3/ip', {});
    return {
      province: data.province || '',
      city: data.city || data.province || '',
      adcode: data.adcode || '',
      rectangle: data.rectangle || ''
    };
  };

  TA.amap.geocode = async function (address, city) {
    if (!address) throw new Error('地理编码需要地址');
    var data = await TA.amapRequest('/v3/geocode/geo', { address: address, city: city || '' });
    var list = data.geocodes || [];
    if (!list.length) throw new Error('高德未找到该地址，请换一个更具体的名称');
    var first = list[0];
    return {
      formatted_address: first.formatted_address || address,
      location: first.location || '',
      province: first.province || '',
      city: first.city || '',
      district: first.district || '',
      adcode: first.adcode || '',
      level: first.level || ''
    };
  };

  TA.amap.regeocode = async function (location, radius) {
    var coord = TA.locationString(location);
    if (!coord) throw new Error('逆地理编码需要 "经度,纬度" 坐标');
    var data = await TA.amapRequest('/v3/geocode/regeo', {
      location: coord,
      extensions: 'all',
      radius: TA.clamp(radius || 1000, 0, 3000)
    });
    var re = data.regeocode || {};
    var component = re.addressComponent || {};
    return {
      formatted_address: re.formatted_address || '',
      province: component.province || '',
      city: component.city || component.province || '',
      district: component.district || '',
      township: component.township || '',
      adcode: component.adcode || '',
      neighborhood: component.neighborhood ? (component.neighborhood.name || '') : '',
      pois: (re.pois || []).slice(0, 12).map(function (poi) {
        return {
          name: poi.name || '',
          type: poi.type || '',
          address: poi.address || '',
          location: poi.location || '',
          distance: poi.distance ? Number(poi.distance) : null
        };
      })
    };
  };

  TA.amap.searchText = async function (keywords, city, types, pageSize) {
    if (!keywords) throw new Error('关键字搜索需要关键词');
    var data = await TA.amapRequest('/v3/place/text', {
      keywords: keywords,
      city: city || '',
      citylimit: city ? 'true' : 'false',
      types: types || '',
      offset: TA.clamp(pageSize || 10, 1, 25),
      page: 1,
      extensions: 'all'
    });
    var pois = normalizePois(data.pois);
    TA.state.lastPois = pois;
    return { count: Number(data.count) || pois.length, pois: pois };
  };

  TA.amap.searchAround = async function (location, keywords, radius, types, pageSize) {
    var coord = TA.locationString(location);
    if (!coord) throw new Error('周边搜索需要 "经度,纬度" 中心点');
    var data = await TA.amapRequest('/v3/place/around', {
      location: coord,
      keywords: keywords || '',
      types: types || '',
      radius: TA.clamp(radius || 3000, 0, 50000),
      sortrule: 'distance',
      offset: TA.clamp(pageSize || 10, 1, 25),
      page: 1,
      extensions: 'all'
    });
    var pois = normalizePois(data.pois);
    TA.state.lastPois = pois;
    return { count: Number(data.count) || pois.length, pois: pois };
  };

  TA.amap.route = async function (originValue, destinationValue, mode, city) {
    var origin = TA.locationString(originValue);
    var destination = TA.locationString(destinationValue);
    if (!origin) origin = (await TA.amap.geocode(String(originValue || ''), city)).location;
    if (!destination) destination = (await TA.amap.geocode(String(destinationValue || ''), city)).location;
    if (!origin || !destination) throw new Error('无法解析起点或终点坐标');

    var type = mode || 'driving';
    var data, pathData, steps = [], path = [];

    if (type === 'transit') {
      data = await TA.amapRequest('/v3/direction/transit/integrated', {
        origin: origin, destination: destination, city: city || '', cityd: city || '',
        strategy: 0, extensions: 'all'
      });
      var transits = data.route && data.route.transits;
      if (!transits || !transits.length) throw new Error('高德未返回公共交通方案');
      var transit = transits[0];
      (transit.segments || []).forEach(function (segment) {
        if (segment.walking && segment.walking.steps) {
          segment.walking.steps.forEach(function (step) {
            path = path.concat(TA.parsePolyline(step.polyline));
          });
          steps.push({
            type: 'walk', instruction: '步行',
            distance: Number(segment.walking.distance) || 0,
            duration: Number(segment.walking.duration) || 0
          });
        }
        if (segment.bus && segment.bus.buslines && segment.bus.buslines[0]) {
          var line = segment.bus.buslines[0];
          path = path.concat(TA.parsePolyline(line.polyline));
          steps.push({
            type: 'bus',
            instruction: (line.name || '公交') + '：' +
              (line.departure_stop ? line.departure_stop.name : '上车') + ' → ' +
              (line.arrival_stop ? line.arrival_stop.name : '下车'),
            distance: Number(line.distance) || 0,
            duration: Number(line.duration) || 0
          });
        }
        if (segment.railway) {
          var railway = segment.railway;
          steps.push({
            type: 'railway',
            instruction: (railway.name || '铁路') + '：' +
              (railway.departure_stop ? railway.departure_stop.name : '') + ' → ' +
              (railway.arrival_stop ? railway.arrival_stop.name : ''),
            distance: Number(railway.distance) || 0,
            duration: Number(railway.time) || 0
          });
        }
      });
      pathData = { distance: Number(transit.distance) || 0, duration: Number(transit.duration) || 0 };
    } else {
      var endpoint = type === 'walking' ? 'walking' : (type === 'bicycling' ? 'bicycling' : 'driving');
      data = await TA.amapRequest('/v3/direction/' + endpoint, {
        origin: origin, destination: destination,
        strategy: type === 'driving' ? 0 : undefined,
        extensions: 'all'
      });
      var paths = data.route && data.route.paths;
      if (!paths || !paths.length) throw new Error('高德未返回路线方案');
      var selected = paths[0];
      pathData = { distance: Number(selected.distance) || 0, duration: Number(selected.duration) || 0 };
      (selected.steps || []).forEach(function (step) {
        path = path.concat(TA.parsePolyline(step.polyline));
        steps.push({
          type: type,
          instruction: step.instruction || step.road || '沿道路前行',
          road: step.road || '',
          distance: Number(step.distance) || 0,
          duration: Number(step.duration) || 0
        });
      });
    }

    var result = {
      mode: type,
      origin: origin,
      destination: destination,
      city: city || '',
      distance: pathData.distance,
      duration: pathData.duration,
      distance_text: TA.formatDistance(pathData.distance),
      duration_text: TA.formatDuration(pathData.duration),
      steps: steps.slice(0, 30),
      path: mergePath(path)
    };
    TA.state.lastRoute = result;
    return result;
  };
})();
