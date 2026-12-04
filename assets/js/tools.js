/* 工具定义与执行器：所有数据来自高德真实接口，缺失配置时明确报错 */
(function () {
  'use strict';

  var MODE_CN = { driving: '驾车', walking: '步行', bicycling: '骑行', transit: '公交/地铁' };

  var LABEL = {
    ip_locate: 'IP 定位',
    geocode: '地理编码',
    regeo: '逆地理编码',
    search_place: '关键字搜索',
    search_nearby: '周边搜索',
    plan_route: '路径规划',
    get_weather: '天气查询',
    static_map: '静态地图',
    map_view: '交互地图',
    subway_map: '地铁图'
  };

  var SCHEMAS = [
    {
      type: 'function',
      function: {
        name: 'ip_locate',
        description: '基于当前网络 IP 粗略定位所在城市，返回省、市、adcode 与大致中心点。用于用户没有说明城市、需要默认位置时。',
        parameters: { type: 'object', properties: {}, required: [] }
      }
    },
    {
      type: 'function',
      function: {
        name: 'geocode',
        description: '将结构化地址/地名解析为经纬度坐标，返回格式化地址、adcode、城市。',
        parameters: {
          type: 'object',
          properties: {
            address: { type: 'string', description: '要解析的地址或地名，如「杭州东站」「北京市朝阳区阜通东大街6号」' },
            city: { type: 'string', description: '限定城市，可填城市名或 adcode，如「杭州」' }
          },
          required: ['address']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'regeo',
        description: '逆地理编码：根据经纬度返回所在省市区、乡镇街道与周边 POI。',
        parameters: {
          type: 'object',
          properties: {
            location: { type: 'string', description: '经纬度，格式「经度,纬度」，如 120.1551,30.2741' }
          },
          required: ['location']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'search_place',
        description: '按关键字搜索地点（POI），如「西湖」「杭州东站」「火锅」。返回名称、地址、类型、坐标。',
        parameters: {
          type: 'object',
          properties: {
            keyword: { type: 'string', description: '搜索关键字' },
            city: { type: 'string', description: '限定城市，默认使用配置城市' }
          },
          required: ['keyword']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'search_nearby',
        description: '在指定坐标周边按半径搜索 POI，如「附近的地铁站」「1 公里内的餐厅」。不传坐标时使用当前定位或地图中心。',
        parameters: {
          type: 'object',
          properties: {
            keyword: { type: 'string', description: '周边搜索关键字，可为空表示所有类型' },
            location: { type: 'string', description: '中心点「经度,纬度」，可省略' },
            radius: { type: 'number', description: '搜索半径（米），默认 1500，最大 50000' }
          },
          required: []
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'plan_route',
        description: '规划两点之间的路线，支持驾车、步行、骑行、公交地铁四种方式，返回距离、耗时、费用与主要路段。',
        parameters: {
          type: 'object',
          properties: {
            origin: { type: 'string', description: '起点地址或「经度,纬度」' },
            destination: { type: 'string', description: '终点地址或「经度,纬度」' },
            mode: { type: 'string', enum: ['driving', 'walking', 'bicycling', 'transit'], description: '出行方式，默认 driving' }
          },
          required: ['origin', 'destination']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'get_weather',
        description: '查询城市实时天气或未来几天预报（高德天气接口）。',
        parameters: {
          type: 'object',
          properties: {
            city: { type: 'string', description: '城市名或 adcode，默认配置城市' },
            type: { type: 'string', enum: ['live', 'forecast'], description: 'live=实况，forecast=预报（默认）' }
          },
          required: []
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'static_map',
        description: '生成静态地图图片并按地图中心展示，可标注一个或多个坐标点。适合快速预览位置关系。',
        parameters: {
          type: 'object',
          properties: {
            location: { type: 'string', description: '地图中心「经度,纬度」，可省略' },
            zoom: { type: 'number', description: '缩放级别 3-18，默认 13' },
            markers: {
              type: 'array',
              description: '需要标注的点',
              items: {
                type: 'object',
                properties: {
                  location: { type: 'string', description: '「经度,纬度」' },
                  name: { type: 'string' },
                  kind: { type: 'string', enum: ['start', 'end', 'poi'] }
                },
                required: ['location']
              }
            }
          },
          required: []
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'map_view',
        description: '控制交互式地图（JS API 2.0）：定位、居中、标注、绘制路线、切换 2D/3D、开关路况、清除图层。',
        parameters: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: ['show', 'locate', 'center', 'markers', 'route', 'mode', 'traffic', 'clear'],
              description: 'show=显示面板并定位；center=居中；markers=标注；route=画线；mode=切换视角；traffic=路况；clear=清除'
            },
            location: { type: 'string', description: '中心点/终点「经度,纬度」' },
            zoom: { type: 'number', description: '缩放级别' },
            mode: { type: 'string', enum: ['2D', '3D'], description: 'action=mode 时的视角' },
            trafficOn: { type: 'boolean', description: 'action=traffic 时是否开启' },
            markers: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  location: { type: 'string' },
                  name: { type: 'string' },
                  kind: { type: 'string', enum: ['start', 'end', 'poi'] }
                },
                required: ['location']
              }
            },
            path: { type: 'array', description: '路线坐标数组，元素为 [经度,纬度]' }
          },
          required: ['action']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'subway_map',
        description: '在右侧地铁图面板按城市渲染高德地铁线路图。',
        parameters: {
          type: 'object',
          properties: {
            city: { type: 'string', description: '城市名，默认配置城市，如「杭州」「北京」' },
            adcode: { type: 'string', description: '城市 adcode，可省略' }
          },
          required: []
        }
      }
    }
  ];

  function pointOf(v) {
    var p = XL.parseLocation(v);
    if (!p) throw new Error('坐标格式不正确，应为「经度,纬度」');
    return p;
  }

  async function resolvePlace(text, city) {
    var raw = String(text || '').trim();
    if (!raw) throw new Error('地点不能为空');
    var coord = XL.parseLocation(raw);
    if (coord) return { name: raw, location: coord, adcode: '', city: city || '' };
    if (!XL.hasWeb()) throw new Error('未配置高德「Web服务 Key」，无法解析地点「' + raw + '」。可以在设置中填写，或直接输入坐标（经度,纬度）。');
    var g = await XL.amap.geocode(raw, city || '');
    return {
      name: g.formatted || raw,
      location: g.location,
      adcode: g.adcode,
      city: g.city || city || ''
    };
  }

  function ok(tool, ui, llm, extra) {
    return Object.assign({ tool: tool, ok: true, ui: ui, llm: llm }, extra || {});
  }

  function staticUrlSafe(opts) {
    try { return XL.amap.staticMapUrl(opts); } catch (e) { return null; }
  }

  /* IP 定位 */
  async function execIp() {
    if (!XL.hasWeb()) throw new Error('未配置高德「Web服务 Key」，无法进行 IP 定位。请在设置中填写后重试。');
    var r = await XL.amap.ipLocate();
    if (!r.city && !r.province) throw new Error('IP 定位未返回城市信息（可能处于内网或境外网络）');
    var payload = {
      province: r.province, city: r.city, adcode: r.adcode,
      center: r.center, label: (r.province || '') + (r.city && r.city !== r.province ? ' ' + r.city : '')
    };
    var ui = { kind: 'location', payload: payload };
    ui.static = staticUrlSafe({ center: r.center, zoom: 11 });
    return ok('ip_locate', ui, 'IP 定位结果：' + payload.label + (r.adcode ? '（adcode ' + r.adcode + '）' : '') + '。');
  }

  /* 地理编码 */
  async function execGeocode(args) {
    var place = await resolvePlace(args.address, args.city || XL.city());
    var ui = { kind: 'place', payload: place };
    ui.static = staticUrlSafe({ center: place.location, zoom: 15, markers: [{ location: place.location, kind: 'poi', name: place.name }] });
    ui.map = { center: place.location, zoom: 15, markers: [{ location: place.location, name: place.name }] };
    return ok('geocode', ui, '「' + (args.address || place.name) + '」解析为 ' +
      place.location.lng.toFixed(5) + ',' + place.location.lat.toFixed(5) +
      (place.city ? '，位于' + place.city : '') + '。');
  }

  /* 逆地理编码 */
  async function execRegeo(args) {
    if (!XL.hasWeb()) throw new Error('未配置高德「Web服务 Key」，无法进行逆地理编码。');
    var p = pointOf(args.location);
    var r = await XL.amap.regeo(p.lng, p.lat);
    var payload = Object.assign({ location: p }, r);
    var ui = { kind: 'address', payload: payload };
    ui.static = staticUrlSafe({ center: p, zoom: 15, markers: [{ location: p, kind: 'poi' }] });
    return ok('regeo', ui, '坐标 ' + p.lng.toFixed(5) + ',' + p.lat.toFixed(5) + ' 位于：' + (r.formatted || '未知位置') + '。');
  }

  /* 关键字搜索 */
  async function execSearchPlace(args) {
    if (!XL.hasWeb()) throw new Error('未配置高德「Web服务 Key」，无法搜索地点。');
    var city = args.city || XL.city();
    var list = await XL.amap.searchText(args.keyword, city);
    if (!list.length) throw new Error('没有搜索到「' + args.keyword + '」相关地点，请换个关键词或城市试试');
    var ui = { kind: 'poi', payload: { keyword: args.keyword, city: city, pois: list } };
    ui.static = staticUrlSafe({ center: list[0].location, zoom: 13, markers: list.slice(0, 5) });
    ui.map = { pois: list };
    return ok('search_place', ui, '在' + city + '搜索「' + args.keyword + '」找到 ' + list.length + ' 个地点：' +
      list.slice(0, 5).map(function (p, i) { return (i + 1) + '. ' + p.name; }).join('；') + '。');
  }

  /* 周边搜索 */
  async function execNearby(args, ctx) {
    if (!XL.hasWeb()) throw new Error('未配置高德「Web服务 Key」，无法进行周边搜索。');
    var center = XL.parseLocation(args.location) || (ctx && ctx.userLocation) ||
      (XL.map.isReady() ? XL.map.getCenter() : null);
    var from = '指定位置';
    if (!center) {
      var city = XL.city();
      var g = await XL.amap.geocode(city, '');
      center = g.location;
      from = city;
    }
    var radius = Math.min(Math.max(Number(args.radius) || 1500, 100), 50000);
    var keyword = args.keyword || '';
    var list = await XL.amap.searchAround(keyword, center.lng, center.lat, radius);
    if (!list.length) throw new Error('在' + from + '周边 ' + radius + ' 米内没有找到' + (keyword ? '「' + keyword + '」' : '相关地点'));
    var payload = { keyword: keyword, center: center, radius: radius, pois: list, from: from };
    var ui = { kind: 'poi', payload: payload };
    ui.static = staticUrlSafe({ center: center, zoom: 14, markers: list.slice(0, 6) });
    ui.map = { center: center, zoom: 14, pois: list };
    return ok('search_nearby', ui, from + '周边 ' + radius + ' 米内找到 ' + list.length + ' 个' +
      (keyword || '地点') + '：' + list.slice(0, 5).map(function (p, i) { return (i + 1) + '. ' + p.name; }).join('；') + '。');
  }

  /* 路径规划 */
  async function execPlanRoute(args, ctx) {
    if (!XL.hasWeb()) throw new Error('未配置高德「Web服务 Key」，无法进行路径规划。');
    var mode = MODE_CN[args.mode] ? args.mode : 'driving';
    var city = (ctx && ctx.city) || XL.city();
    var origin = await resolvePlace(args.origin, city);
    var destination = await resolvePlace(args.destination, city);
    var routes = await XL.amap.planRoute(mode, origin.location, destination.location, {
      city: origin.adcode || '', cityd: destination.adcode || ''
    });
    if (!routes.length) throw new Error('没有规划出可用的' + MODE_CN[mode] + '路线，请检查起终点或换一种出行方式');
    var top = routes[0];
    var mid = { lng: (origin.location.lng + destination.location.lng) / 2, lat: (origin.location.lat + destination.location.lat) / 2 };
    var payload = { mode: mode, routes: routes, origin: origin, destination: destination };
    var ui = { kind: 'route', payload: payload };
    ui.static = staticUrlSafe({
      center: mid, zoom: 12,
      markers: [{ location: origin.location, kind: 'start' }, { location: destination.location, kind: 'end' }]
    });
    ui.map = { routes: routes, endpoints: { origin: origin.location, destination: destination.location }, index: 0 };
    var llm = MODE_CN[mode] + '方案 ' + routes.length + ' 条，推荐：' +
      XL.fmtDistance(top.distance) + '，约 ' + XL.fmtDuration(top.duration) +
      (top.cost ? '，费用约 ' + top.cost + ' 元' : '') +
      '，预计 ' + XL.fmtArriveTime(top.duration) + ' 到达。';
    return ok('plan_route', ui, llm);
  }

  /* 天气 */
  async function execWeather(args) {
    if (!XL.hasWeb()) throw new Error('未配置高德「Web服务 Key」，无法查询天气。');
    var city = String(args.city || XL.city()).trim();
    var type = args.type === 'live' ? 'live' : 'forecast';
    var w = await XL.amap.getWeather(city, type);
    var ui = { kind: 'weather', payload: w };
    var llm;
    if (type === 'live') {
      llm = w.city + '实时天气：' + w.weather + '，' + w.temperature + '℃，湿度 ' + w.humidity +
        '%，' + w.windDirection + '风 ' + w.windPower + ' 级（' + w.reporttime + ' 发布）。';
    } else {
      var today = w.casts[0];
      llm = w.city + '天气预报（' + w.reporttime + ' 发布）：' + today.date +
        ' 白天' + today.dayWeather + ' ' + today.dayTemp + '℃，夜间' + today.nightWeather + ' ' + today.nightTemp + '℃';
      if (w.casts[1]) llm += '；' + w.casts[1].date + ' ' + w.casts[1].dayWeather + ' ' + w.casts[1].nightTemp + '~' + w.casts[1].dayTemp + '℃';
      llm += '。';
    }
    try {
      var g = await XL.amap.geocode(city, '');
      ui.static = staticUrlSafe({ center: g.location, zoom: 10 });
    } catch (e) { /* 天气不强制展示地图 */ }
    return ok('get_weather', ui, llm);
  }

  /* 静态地图 */
  async function execStaticMap(args) {
    if (!XL.hasWeb()) throw new Error('未配置高德「Web服务 Key」，无法生成静态地图。');
    var center = XL.parseLocation(args.location) || (XL.map.isReady() ? XL.map.getCenter() : null);
    if (!center) {
      var g = await XL.amap.geocode(XL.city(), '');
      center = g.location;
    }
    var zoom = Math.min(Math.max(Number(args.zoom) || 13, 3), 18);
    var markers = Array.isArray(args.markers) ? args.markers : [];
    var url = XL.amap.staticMapUrl({ center: center, zoom: zoom, markers: markers });
    var payload = { url: url, center: center, zoom: zoom, markers: markers };
    return ok('static_map', { kind: 'static', payload: payload }, '已更新静态地图（中心 ' +
      center.lng.toFixed(5) + ',' + center.lat.toFixed(5) + '，缩放 ' + zoom + '，标注 ' + markers.length + ' 个点）。');
  }

  /* 交互地图控制 */
  async function execMapView(args) {
    if (!XL.hasMap()) throw new Error('未配置高德「Web端 (JS API) Key」，交互地图不可用。请先在设置中填写。');
    var action = args.action || 'show';
    var payload = { action: action };
    if (args.location) payload.location = pointOf(args.location);
    if (args.zoom) payload.zoom = Number(args.zoom);
    if (args.mode) payload.mode = args.mode === '3D' ? '3D' : '2D';
    if (args.markers) payload.markers = (args.markers || []).map(function (m) {
      var p = XL.parseLocation(m.location);
      return p ? { location: p, name: m.name || '', kind: m.kind || 'poi' } : null;
    }).filter(Boolean);
    if (args.path) payload.path = (args.path || []).map(function (pt) { return XL.parseLocation(pt); }).filter(Boolean);
    if (typeof args.trafficOn === 'boolean') payload.trafficOn = args.trafficOn;
    if (action === 'locate') {
      var loc = await XL.map.locate();
      payload.location = loc;
      payload.action = 'center';
    }
    var text = {
      show: '已切换到交互地图', locate: '已定位到当前设备位置', center: '交互地图已居中',
      markers: '已在地图上标注', route: '已在地图上绘制路线', mode: '地图视角已切换',
      traffic: '路况图层已更新', clear: '地图图层已清除'
    }[action] || '交互地图已更新';
    return ok('map_view', { kind: 'map', payload: payload }, text + '。');
  }

  /* 地铁图 */
  async function execSubway(args) {
    if (!XL.hasMap()) throw new Error('未配置高德「Web端 (JS API) Key」，无法渲染地铁图。');
    var city = String(args.city || XL.city()).trim();
    var adcode = String(args.adcode || '').trim();
    if (!adcode && XL.hasWeb()) {
      try {
        var g = await XL.amap.geocode(city, '');
        adcode = g.adcode || '';
      } catch (e) { adcode = ''; }
    }
    if (!adcode) {
      throw new Error('无法确定「' + city + '」的城市编码：请配置「Web服务 Key」以解析 adcode，或直接提供 adcode 参数');
    }
    var short = adcode.slice(0, 4);
    var payload = { city: city, adcode: short };
    return ok('subway_map', { kind: 'subway', payload: payload }, '正在加载 ' + city + ' 地铁图（adcode ' + short + '）。');
  }

  async function execute(name, args, ctx) {
    var a = args || {};
    switch (name) {
      case 'ip_locate': return execIp(a, ctx);
      case 'geocode': return execGeocode(a, ctx);
      case 'regeo': return execRegeo(a, ctx);
      case 'search_place': return execSearchPlace(a, ctx);
      case 'search_nearby': return execNearby(a, ctx);
      case 'plan_route': return execPlanRoute(a, ctx);
      case 'get_weather': return execWeather(a, ctx);
      case 'static_map': return execStaticMap(a, ctx);
      case 'map_view': return execMapView(a, ctx);
      case 'subway_map': return execSubway(a, ctx);
      default: throw new Error('未知工具：' + name);
    }
  }

  var XL = window.XL = window.XL || {};
  XL.tools = {
    schemas: SCHEMAS,
    run: execute,
    label: function (name) { return LABEL[name] || name; },
    MODE_CN: MODE_CN
  };

})();
