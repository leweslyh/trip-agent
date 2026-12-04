(function () {
  'use strict';
  var TA = window.TA;

  var MODE_LABEL = { driving: '驾车', transit: '公共交通', walking: '步行', bicycling: '骑行' };

  // 地铁图需要 4 位城市编码；常见城市直接内置，避免额外依赖 Web 服务 Key 做地理编码
  var CITY_ADCODE = {
    北京: '1100', 上海: '3100', 广州: '4401', 深圳: '4403', 成都: '5101', 杭州: '3301',
    南京: '3201', 武汉: '4201', 西安: '6101', 重庆: '5000', 天津: '1200', 苏州: '3205',
    郑州: '4101', 长沙: '4301', 青岛: '3702', 沈阳: '2101', 大连: '2102', 昆明: '5301',
    合肥: '3401', 福州: '3501', 厦门: '3502', 济南: '3701', 宁波: '3302', 无锡: '3202',
    南昌: '3601', 南宁: '4501', 贵阳: '5201', 石家庄: '1301', 长春: '2201', 哈尔滨: '2301',
    太原: '1401', 兰州: '6201', 乌鲁木齐: '6501', 香港: '8100', 台北: '7100'
  };

  TA.TOOL_LABELS = {
    locate_city: 'IP 定位',
    geocode_address: '地理编码',
    reverse_geocode: '逆地理编码',
    search_places: '地点搜索',
    plan_route: '路线规划',
    query_weather: '天气查询',
    draw_map: '绘制交互地图',
    draw_static_map: '生成静态地图',
    show_subway_map: '加载地铁图'
  };

  TA.TOOLS = [
    {
      type: 'function',
      function: {
        name: 'locate_city',
        description: '通过高德 IP 定位判断用户当前所在城市（较粗略，通常到城市或城区），并返回附近少量地点。用户问"我在哪""附近有什么"时先调用。',
        parameters: { type: 'object', properties: {}, required: [] }
      }
    },
    {
      type: 'function',
      function: {
        name: 'geocode_address',
        description: '把文字地址解析为经纬度坐标，用于确认地名位置或为路线规划取坐标。',
        parameters: {
          type: 'object',
          properties: {
            address: { type: 'string', description: '地址或地名，如"成都市武侯祠大街231号"' },
            city: { type: 'string', description: '可选，限定城市' }
          },
          required: ['address']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'reverse_geocode',
        description: '根据经纬度反查地址（省市区、街道），并返回附近 POI。',
        parameters: {
          type: 'object',
          properties: {
            location: { type: 'string', description: '"经度,纬度"' },
            radius: { type: 'number', description: '附近 POI 半径（米），默认 1000' }
          },
          required: ['location']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'search_places',
        description: '高德地点搜索。传 center 为周边搜索（按距离排序），否则为城市内关键字搜索。',
        parameters: {
          type: 'object',
          properties: {
            keywords: { type: 'string', description: '关键词，周边搜索可留空' },
            city: { type: 'string', description: '城市名或 adcode' },
            center: { type: 'string', description: '可选，"经度,纬度"，填了就是周边搜索' },
            radius: { type: 'number', description: '周边搜索半径（米），默认 3000' },
            types: { type: 'string', description: '可选，高德 POI 分类码' },
            limit: { type: 'number', description: '返回条数，默认 8，最大 20' }
          },
          required: []
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'plan_route',
        description: '高德路线规划（驾车/公交/步行/骑行），返回距离、耗时与分段指引，并自动在地图绘制路线。',
        parameters: {
          type: 'object',
          properties: {
            origin: { type: 'string', description: '起点坐标或地名' },
            destination: { type: 'string', description: '终点坐标或地名' },
            mode: { type: 'string', enum: ['driving', 'transit', 'walking', 'bicycling'], description: '出行方式，默认 driving' },
            city: { type: 'string', description: '城市名，公共交通规划必要' }
          },
          required: ['origin', 'destination']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'query_weather',
        description: '查询城市实时天气与未来几天预报。',
        parameters: {
          type: 'object',
          properties: { city: { type: 'string', description: '城市名或 adcode' } },
          required: ['city']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'draw_map',
        description: '在右侧交互地图标注地点并连线（需 JS API Key，缺失时自动降级为静态地图）。坐标必须来自其它工具的真实结果。',
        parameters: {
          type: 'object',
          properties: {
            markers: {
              type: 'array',
              description: '标注地点，最多 12 个',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  address: { type: 'string' },
                  location: { type: 'string', description: '"经度,纬度"，缺省时按名称地理编码' },
                  label: { type: 'string', description: '短标签，如 A、1、起' }
                },
                required: ['name']
              }
            },
            path: { type: 'array', description: '可选连线坐标 [[经度,纬度], ...]', items: { type: 'array', items: { type: 'number' } } },
            center: { type: 'string', description: '可选中心点' },
            zoom: { type: 'number', description: '缩放 3-18，默认 12' }
          },
          required: ['markers']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'draw_static_map',
        description: '用高德静态地图接口出图，显示在"静态地图"标签页，只需 Web 服务 Key。',
        parameters: {
          type: 'object',
          properties: {
            center: { type: 'string', description: '中心点，省略时取第一个标记' },
            zoom: { type: 'number', description: '缩放 3-18，默认 12' },
            markers: {
              type: 'array',
              description: '标注地点，最多 8 个',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  location: { type: 'string', description: '"经度,纬度"' },
                  label: { type: 'string', description: '单字符标签' }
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
        name: 'show_subway_map',
        description: '在"地铁图"标签页加载城市轨道交通示意图，可选高亮线路或规划起终点。',
        parameters: {
          type: 'object',
          properties: {
            city: { type: 'string', description: '城市名' },
            adcode: { type: 'string', description: '城市 adcode，如"1100"' },
            line: { type: 'string', description: '可选，线路名如"1号线"' },
            start: { type: 'string', description: '可选，起点站' },
            end: { type: 'string', description: '可选，终点站' }
          },
          required: []
        }
      }
    }
  ];

  /* ---------------- 内部辅助 ---------------- */

  function rectCenter(rect) {
    var parts = String(rect || '').split(';');
    if (parts.length !== 2) return '';
    var a = parts[0].split(',').map(Number);
    var b = parts[1].split(',').map(Number);
    if (!isFinite(a[0]) || !isFinite(a[1]) || !isFinite(b[0]) || !isFinite(b[1])) return '';
    return ((a[0] + b[0]) / 2).toFixed(6) + ',' + ((a[1] + b[1]) / 2).toFixed(6);
  }

  function distanceText(meters) {
    return meters == null || meters === '' ? '' : TA.formatDistance(meters);
  }

  function compactPoi(poi) {
    return {
      name: poi.name,
      type: poi.type,
      address: poi.address,
      location: poi.location,
      tel: poi.tel || '',
      distance: distanceText(poi.distance)
    };
  }

  function normalizePath(value) {
    if (typeof value === 'string') return TA.parsePolyline(value);
    if (!Array.isArray(value)) return [];
    return value.map(function (item) {
      var loc = TA.locationString(item);
      return loc ? loc.split(',').map(Number) : null;
    }).filter(Boolean);
  }

  async function normalizeMarkers(list, city) {
    var markers = [];
    var items = Array.isArray(list) ? list.slice(0, 12) : [];
    var budget = 6;
    for (var i = 0; i < items.length; i++) {
      var item = items[i] || {};
      var name = String(item.name || '').trim();
      if (!name) continue;
      var location = TA.locationString(item.location);
      var address = String(item.address || '');
      if (!location && budget > 0) {
        budget--;
        try {
          var geo = await TA.amap.geocode(name, city || '');
          location = geo.location;
          if (!address) address = geo.formatted_address;
        } catch (e) { location = ''; }
      }
      if (!location) continue;
      markers.push({
        name: name,
        address: address,
        location: location,
        label: String(item.label || String.fromCharCode(65 + (markers.length % 26))).slice(0, 2)
      });
    }
    return markers;
  }

  async function plotToMap(data) {
    var status = TA.configStatus();
    var markers = data.markers || [];
    if (status.js) {
      // 先切到地图标签页，避免在隐藏容器（尺寸为 0）里初始化地图
      if (TA.ui) TA.ui.showPanel('interactive');
      await TA.renderInteractiveMap(data, TA.state.mapView);
      if (TA.ui) {
        TA.ui.showPanel('interactive');
        TA.ui.setCanvasMeta('交互地图 · ' + markers.length + ' 个标记' +
          (data.path && data.path.length > 1 ? ' · 含路线' : ''));
      }
      return 'interactive';
    }
    if (status.web) {
      var url = TA.amap.staticMapUrl({ center: data.center, zoom: data.zoom, markers: markers });
      if (TA.ui) {
        TA.ui.showStaticMap(url);
        TA.ui.showPanel('static');
        TA.ui.setCanvasMeta('静态地图 · ' + markers.length + ' 个标记');
      }
      return 'static';
    }
    throw new Error('未配置高德 Key，无法绘制地图');
  }

  /* ---------------- 工具实现 ---------------- */

  async function locateCity() {
    var ip = await TA.amap.ip();
    var center = rectCenter(ip.rectangle);
    var result = {
      province: ip.province || '',
      city: ip.city || ip.province || '',
      adcode: ip.adcode || '',
      approximate_center: center,
      address: '',
      nearby: []
    };
    if (center) {
      try {
        var re = await TA.amap.regeocode(center, 2000);
        result.address = re.formatted_address;
        result.district = re.district;
        result.township = re.township;
        result.nearby = re.pois.slice(0, 6).map(function (poi) {
          return { name: poi.name, type: poi.type, location: poi.location, distance: distanceText(poi.distance) };
        });
      } catch (e) { /* 逆地理失败时保留 IP 结果 */ }
    }
    result.note = 'IP 定位精度有限，approximate_center 是城市范围中心，只能作为附近搜索的参考点';
    return {
      summary: (result.city || '未知城市') + (result.district ? ' · ' + result.district : ''),
      result: result
    };
  }

  async function geocodeAddress(input) {
    var geo = await TA.amap.geocode(String(input.address || '').trim(), String(input.city || '').trim());
    return { summary: geo.formatted_address, result: geo };
  }

  async function reverseGeocode(input) {
    var re = await TA.amap.regeocode(input.location, input.radius);
    return {
      summary: re.formatted_address || '坐标已解析',
      result: {
        formatted_address: re.formatted_address,
        province: re.province,
        city: re.city,
        district: re.district,
        township: re.township,
        neighborhood: re.neighborhood,
        nearby: re.pois.slice(0, 8).map(function (poi) {
          return {
            name: poi.name, type: poi.type, address: poi.address,
            location: poi.location, distance: distanceText(poi.distance)
          };
        })
      }
    };
  }

  async function searchPlaces(input) {
    var keywords = String(input.keywords || '').trim();
    var city = String(input.city || '').trim();
    var center = TA.locationString(input.center || '');
    var limit = TA.clamp(input.limit || 8, 1, 20);
    if (!center && !keywords) throw new Error('地点搜索至少需要关键词或中心点');

    var data = center
      ? await TA.amap.searchAround(center, keywords, input.radius || 3000, input.types, limit)
      : await TA.amap.searchText(keywords, city, input.types, limit);
    var pois = data.pois || [];
    if (!pois.length) throw new Error('高德未返回匹配地点，请换关键词或扩大搜索范围');

    var result = { count: data.count, center: center, pois: pois.map(compactPoi) };
    try {
      await plotToMap({
        center: center || pois[0].location,
        zoom: center ? 14 : 12,
        markers: pois.slice(0, 10).map(function (poi, index) {
          return { name: poi.name, address: poi.address, location: poi.location, label: String(index + 1) };
        }),
        path: []
      });
      result.plotted = true;
    } catch (e) {
      result.plotted = false;
      result.plot_error = e.message;
    }
    return { summary: (keywords || '周边地点') + ' · ' + pois.length + ' 个结果', result: result };
  }

  async function planRoute(input) {
    var mode = MODE_LABEL[input.mode] ? input.mode : 'driving';
    var city = String(input.city || '').trim();
    var originText = String(input.origin || '').trim();
    var destText = String(input.destination || '').trim();
    if (!originText || !destText) throw new Error('路线规划需要起点和终点');

    var origin = TA.locationString(originText);
    var destination = TA.locationString(destText);
    if (!origin) {
      var from = await TA.amap.geocode(originText, city);
      origin = from.location;
      if (!city) city = from.city;
    }
    if (!destination) {
      var to = await TA.amap.geocode(destText, city);
      destination = to.location;
      if (!city) city = to.city;
    }
    if (mode === 'transit' && !city) throw new Error('公共交通规划需要城市名');

    var route = await TA.amap.route(origin, destination, mode, city);
    var result = {
      mode: mode,
      mode_text: MODE_LABEL[mode],
      city: city,
      origin: route.origin,
      destination: route.destination,
      distance: route.distance_text,
      duration: route.duration_text,
      steps: route.steps.slice(0, 12).map(function (step) {
        return { instruction: step.instruction, distance: distanceText(step.distance) };
      })
    };
    try {
      await plotToMap({
        center: route.origin,
        zoom: 12,
        markers: [
          { name: '起点', location: route.origin, label: '起' },
          { name: '终点', location: route.destination, label: '终' }
        ],
        path: route.path
      });
      result.plotted = true;
    } catch (e) {
      result.plotted = false;
      result.plot_error = e.message;
    }
    return {
      summary: MODE_LABEL[mode] + ' · ' + route.distance_text + ' · ' + route.duration_text,
      result: result
    };
  }

  async function queryWeather(input) {
    var weather = await TA.amap.weather(input.city);
    var summary = weather.city + ' 天气';
    if (weather.live) summary = weather.city + ' ' + weather.live.weather + ' ' + weather.live.temperature + '℃';
    return {
      summary: summary,
      result: {
        city: weather.city,
        adcode: weather.adcode,
        reporttime: weather.reporttime,
        live: weather.live,
        forecast: weather.casts.slice(0, 4)
      }
    };
  }

  async function drawMap(input) {
    var markers = await normalizeMarkers(input.markers, '');
    if (!markers.length) throw new Error('没有可用坐标的标注点，请先获取地点坐标');
    var path = normalizePath(input.path);
    var center = TA.locationString(input.center) || markers[0].location;
    var zoom = TA.clamp(input.zoom || (path.length > 1 ? 12 : 13), 3, 18);
    var kind = await plotToMap({ center: center, zoom: zoom, markers: markers, path: path });
    return {
      summary: (kind === 'interactive' ? '交互地图' : '静态地图') + ' · ' + markers.length + ' 个标记',
      result: {
        plotted: true, kind: kind, center: center, zoom: zoom,
        marker_count: markers.length, has_path: path.length > 1
      }
    };
  }

  async function drawStaticMap(input) {
    var markers = await normalizeMarkers(input.markers, '');
    var center = TA.locationString(input.center) || (markers[0] && markers[0].location) || '';
    if (!center) throw new Error('静态地图需要中心点或至少一个带坐标的标记');
    var url = TA.amap.staticMapUrl({ center: center, zoom: input.zoom || 12, markers: markers });
    if (TA.ui) {
      TA.ui.showStaticMap(url);
      TA.ui.showPanel('static');
      TA.ui.setCanvasMeta('静态地图 · ' + markers.length + ' 个标记');
    }
    return {
      summary: '静态地图已生成',
      result: { plotted: true, center: center, marker_count: markers.length }
    };
  }

  async function showSubway(input) {
    var payload = {
      city: String(input.city || '').trim(),
      adcode: String(input.adcode || '').trim(),
      line: String(input.line || '').trim(),
      start: String(input.start || '').trim(),
      end: String(input.end || '').trim()
    };
    if (!payload.city && !payload.adcode) throw new Error('地铁图需要城市名或 adcode');
    if (!payload.adcode && payload.city) {
      var shortCity = payload.city.replace(/市$/, '').replace(/特别行政区$/, '');
      payload.adcode = CITY_ADCODE[shortCity] || CITY_ADCODE[payload.city] || '';
    }
    if (TA.ui) {
      TA.ui.showPanel('subway');
      TA.ui.setCanvasMeta('正在加载地铁图…');
    }
    await TA.renderSubway(payload);
    if (TA.ui) {
      TA.ui.showPanel('subway');
      TA.ui.setCanvasMeta('地铁图 · ' + (payload.city || payload.adcode));
    }
    return {
      summary: (payload.city || payload.adcode) + ' 地铁图',
      result: {
        loaded: true,
        city: payload.city,
        adcode: (TA.state.subwayData && TA.state.subwayData.adcode) || '',
        line: payload.line,
        start: payload.start,
        end: payload.end
      }
    };
  }

  TA.executeTool = async function (name, args) {
    var input = args && typeof args === 'object' ? args : {};
    switch (name) {
      case 'locate_city': return locateCity();
      case 'geocode_address': return geocodeAddress(input);
      case 'reverse_geocode': return reverseGeocode(input);
      case 'search_places': return searchPlaces(input);
      case 'plan_route': return planRoute(input);
      case 'query_weather': return queryWeather(input);
      case 'draw_map': return drawMap(input);
      case 'draw_static_map': return drawStaticMap(input);
      case 'show_subway_map': return showSubway(input);
      default: throw new Error('未知工具：' + name);
    }
  };
})();
