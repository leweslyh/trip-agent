/* DeepSeek 工具定义 + 执行器：全部数据来自高德接口，禁止编造 */
window.App = window.App || {};

App.Tools = (function () {
  let lastCenter = [116.397428, 39.90923];
  let lastRoute = null;

  const isCoord = v => /^\d{1,3}(\.\d+)?,\d{1,3}(\.\d+)?$/.test(String(v || '').trim());
  const round1 = n => Math.round(Number(n) * 10) / 10;
  const fmtDist = m => (m >= 1000 ? round1(m / 1000) + ' 公里' : Math.round(m) + ' 米');
  const fmtDur = s => {
    const sec = Math.max(0, Math.round(Number(s) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.round((sec % 3600) / 60);
    return h ? h + ' 小时' + (m ? ' ' + m + ' 分钟' : '') : m + ' 分钟';
  };
  const coordText = p => p[0].toFixed(6) + ',' + p[1].toFixed(6);
  const pick = App.Rest.pick;
  // 拼接省市区时去掉重复项，例如「北京市 + 北京市 + 朝阳区」
  const regionText = (...parts) => {
    const out = [];
    parts.forEach(v => {
      const s = String(pick(v) || '').trim();
      if (s && !out.includes(s)) out.push(s);
    });
    return out.join(' ');
  };

  async function resolveAdcode(city) {
    const name = String(city || '').trim();
    if (!name) throw new Error('缺少城市名称');
    if (/^\d{6}$/.test(name)) return name;
    const data = await App.Rest.geo(name);
    const g = (data.geocodes || [])[0];
    if (!g || !g.adcode) throw new Error('未找到城市：' + name);
    return g.adcode;
  }

  async function ensureCoord(value, city) {
    const v = String(value || '').trim();
    if (!v) throw new Error('缺少坐标或地点名称');
    if (isCoord(v)) return v.split(',').map(Number);

    const data = await App.Rest.geo(v, city);
    const g = (data.geocodes || [])[0];
    if (!g || !g.location) throw new Error('无法解析地点：' + v);
    return g.location.split(',').map(Number);
  }

  function sample(points, max) {
    if (!points || points.length <= max) return points || [];
    const step = Math.ceil(points.length / max);
    const out = [];
    for (let i = 0; i < points.length; i += step) out.push(points[i]);
    if (out[out.length - 1] !== points[points.length - 1]) out.push(points[points.length - 1]);
    return out;
  }

  async function ipLocate(args) {
    const data = await App.Rest.ip(args.ip);
    const center = App.Rest.rectCenter(data.rectangle);
    const region = regionText(data.province, data.city);
    if (!region) throw new Error('该 IP 无法定位（可能是内网地址）');

    let plotted = false;
    if (center) {
      lastCenter = center;
      if (App.Amap.isReady()) {
        App.Amap.showMarkers([{ name: region, address: 'IP 定位城市中心', location: center }]);
        plotted = true;
      }
    }

    return {
      label: 'IP 定位：' + region + (plotted ? '（已上图）' : ''),
      data: {
        province: pick(data.province),
        city: pick(data.city),
        adcode: pick(data.adcode),
        rectangle: pick(data.rectangle),
        center: center ? coordText(center) : null,
        drawnOnMap: plotted
      }
    };
  }

  async function geocode(args) {
    const address = String(args.address || '').trim();
    if (!address) throw new Error('请提供要解析的地址');

    const data = await App.Rest.geo(address, args.city);
    const g = (data.geocodes || [])[0];
    if (!g || !g.location) throw new Error('未解析出坐标：' + address);

    const loc = g.location.split(',').map(Number);
    lastCenter = loc;

    let plotted = false;
    if (App.Amap.isReady()) {
      App.Amap.showMarkers([{
        name: pick(g.formatted_address) || address,
        address: regionText(g.province, g.city, g.district),
        location: loc
      }]);
      plotted = true;
    }

    return {
      label: '已定位：' + (pick(g.formatted_address) || address),
      data: {
        address,
        formattedAddress: pick(g.formatted_address),
        location: coordText(loc),
        province: pick(g.province),
        city: pick(g.city),
        district: pick(g.district),
        adcode: pick(g.adcode),
        level: pick(g.level),
        drawnOnMap: plotted
      }
    };
  }

  async function regeo(args) {
    const loc = await ensureCoord(args.location, args.city);
    const data = await App.Rest.regeo(coordText(loc), {
      radius: Number(args.radius) || 1000,
      extensions: args.extensions === 'all' ? 'all' : 'base'
    });
    const rc = data.regeocode || {};
    const ac = rc.addressComponent || {};
    const pois = (rc.pois || []).slice(0, 8).map(p => ({
      name: pick(p.name),
      distance: p.distance ? Math.round(Number(p.distance)) + ' 米' : ''
    }));

    lastCenter = loc;
    if (App.Amap.isReady()) {
      App.Amap.showMarkers([{ name: pick(rc.formatted_address) || '当前坐标', address: coordText(loc), location: loc }]);
    }

    return {
      label: '位置解析：' + (pick(rc.formatted_address) || coordText(loc)),
      data: {
        location: coordText(loc),
        formattedAddress: pick(rc.formatted_address),
        province: pick(ac.province),
        city: pick(ac.city),
        district: pick(ac.district),
        township: pick(ac.township),
        adcode: pick(ac.adcode),
        citycode: pick(ac.citycode),
        nearbyPois: pois
      }
    };
  }

  async function searchPoi(args) {
    const keywords = String(args.keywords || '').trim();
    if (!keywords && !args.types) throw new Error('请提供搜索关键词');

    const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 25);
    let loc = null;
    if (args.location) loc = await ensureCoord(args.location, args.city);

    const data = loc
      ? await App.Rest.around({
          location: coordText(loc),
          keywords,
          types: args.types,
          radius: Number(args.radius) || 3000,
          offset: limit
        })
      : await App.Rest.text({ keywords, city: args.city, types: args.types, offset: limit });

    const pois = (data.pois || []).map(p => ({
      name: pick(p.name),
      address: pick(p.address) || regionText(p.pname, p.cityname, p.adname),
      location: pick(p.location),
      tel: pick(p.tel),
      type: pick(p.type),
      distance: p.distance ? Math.round(Number(p.distance)) + ' 米' : ''
    })).filter(p => p.location);

    if (!pois.length) {
      return { label: '未找到「' + (keywords || args.types) + '」相关地点', data: { count: 0, pois: [] } };
    }

    const markers = pois.map(p => ({
      name: p.name,
      address: p.address,
      location: p.location.split(',').map(Number)
    })).filter(m => m.location.length === 2 && !isNaN(m.location[0]));

    let plotted = false;
    if (App.Amap.isReady()) {
      App.Amap.showMarkers(markers);
      plotted = true;
    }
    if (markers.length) lastCenter = markers[0].location;

    return {
      label: '搜索到 ' + pois.length + ' 个地点' + (plotted ? '（已上图）' : ''),
      data: {
        keywords: keywords || args.types,
        city: args.city || '',
        around: !!loc,
        count: pois.length,
        drawnOnMap: plotted,
        pois
      }
    };
  }

  async function routePlan(args) {
    const raw = String(args.mode || 'driving').toLowerCase();
    const modeMap = {
      驾车: 'driving', 开车: 'driving', driving: 'driving', car: 'driving',
      步行: 'walking', walking: 'walking', walk: 'walking',
      骑行: 'riding', riding: 'riding', bike: 'riding', bicycling: 'riding',
      公交: 'transit', 地铁: 'transit', transit: 'transit', bus: 'transit'
    };
    const mode = modeMap[raw] || 'driving';

    const origin = await ensureCoord(args.origin, args.city || args.cityd);
    const dest = await ensureCoord(args.destination, args.cityd || args.city);

    let city = args.city;
    if (mode === 'transit') {
      city = city || args.cityd;
      if (!city) throw new Error('公交/地铁规划需要提供城市名称（city）');
    }

    const data = await App.Rest.direction(mode, {
      origin: coordText(origin),
      destination: coordText(dest),
      city,
      cityd: args.cityd,
      strategy: args.strategy === undefined ? 0 : Number(args.strategy) || 0
    });

    const route = App.Rest.parseRoute(mode, data);
    if (!route.points.length) throw new Error('未解析到路线坐标，请换一种出行方式');

    lastRoute = { points: route.points, mode };
    lastCenter = route.points[Math.floor(route.points.length / 2)] || origin;

    let plotted = false;
    if (App.Amap.isReady()) {
      App.Amap.drawRoute(route.points, mode, [
        { name: '起点', address: String(args.origin), location: origin, kind: 'start' },
        { name: '终点', address: String(args.destination), location: dest, kind: 'end' }
      ]);
      plotted = true;
    }

    const modeName = { driving: '驾车', walking: '步行', riding: '骑行', transit: '公交' }[mode];
    const steps = route.steps.slice(0, 12).map(s => ({
      instruction: s.text,
      distance: s.distance ? fmtDist(s.distance) : ''
    }));

    return {
      label: modeName + ' ' + fmtDist(route.distance) + ' / 约 ' + fmtDur(route.duration) + (plotted ? '（已上图）' : ''),
      data: {
        mode,
        modeName,
        origin: { name: String(args.origin), location: coordText(origin) },
        destination: { name: String(args.destination), location: coordText(dest) },
        distance: fmtDist(route.distance),
        duration: fmtDur(route.duration),
        cost: route.cost ? route.cost + ' 元' : '',
        walkingDistance: route.walkingDistance ? fmtDist(route.walkingDistance) : '',
        trafficLights: route.trafficLights || 0,
        tolls: route.tolls ? route.tolls + ' 元' : '',
        drawnOnMap: plotted,
        steps
      }
    };
  }

  async function weather(args) {
    const city = String(args.city || '').trim();
    if (!city) throw new Error('请提供城市名称');
    const adcode = await resolveAdcode(city);
    const type = args.type === 'forecast' ? 'forecast' : 'now';
    const data = await App.Rest.weather(adcode, type);

    if (type === 'now') {
      const live = (data.lives || [])[0];
      if (!live) throw new Error('未获取到该城市实时天气');
      return {
        label: live.city + ' ' + live.weather + ' ' + live.temperature + '℃',
        data: {
          city: live.city,
          province: live.province,
          weather: live.weather,
          temperature: live.temperature + '℃',
          windDirection: live.winddirection + '风',
          windPower: live.windpower + '级',
          humidity: live.humidity + '%',
          reportTime: live.reporttime
        }
      };
    }

    const fc = (data.forecasts || [])[0];
    if (!fc) throw new Error('未获取到该城市天气预报');
    const casts = (fc.casts || []).slice(0, 4).map(c => ({
      date: c.date,
      week: c.week,
      dayWeather: c.dayweather,
      nightWeather: c.nightweather,
      dayTemp: c.daytemp + '℃',
      nightTemp: c.nighttemp + '℃',
      wind: c.daywind + '风 ' + c.daypower + '级'
    }));

    return {
      label: fc.city + ' 未来 ' + casts.length + ' 天预报',
      data: { city: fc.city, province: fc.province, reportTime: fc.reporttime, casts }
    };
  }

  async function staticMap(args) {
    let center;
    if (args.location) {
      center = await ensureCoord(args.location, args.city);
    } else if (lastRoute && args.with_route) {
      center = lastRoute.points[Math.floor(lastRoute.points.length / 2)];
    } else {
      center = lastCenter;
    }

    const zoom = Math.min(Math.max(Number(args.zoom) || 12, 3), 17);
    const size = /^\d{2,4}\*\d{2,4}$/.test(String(args.size || '')) ? String(args.size) : '750*500';
    const markers = args.marker === false ? undefined : 'mid,0x2563eb,A:' + coordText(center);

    let paths;
    if (args.path && Array.isArray(args.path) && args.path.length > 1) {
      const pts = sample(args.path, 80).map(p => (Array.isArray(p) ? p.join(',') : p));
      paths = '6,0x2563eb,1,,:' + pts.join(';');
    } else if (lastRoute && args.with_route) {
      paths = '6,0x2563eb,1,,:' + sample(lastRoute.points, 80).map(p => p.join(',')).join(';');
    }

    const url = App.Rest.staticUrl({ location: coordText(center), zoom, size, scale: 2, markers, paths });
    App.View.staticImage(url, '中心点 ' + coordText(center) + ' · 缩放 ' + zoom + ' · 高德静态地图接口');

    return {
      label: '已生成静态地图（缩放 ' + zoom + '）',
      data: { center: coordText(center), zoom, size, url, note: '已展示在「静态地图」面板' }
    };
  }

  async function showMetro(args) {
    const city = String(args.city || '').trim();
    if (!city) throw new Error('请提供要查看的城市');
    const adcode = await resolveAdcode(city);
    App.View.showMetro(adcode, city);
    return {
      label: '已打开 ' + city + ' 地铁图',
      data: { city, adcode, url: 'https://map.amap.com/subway/index.html?city=' + adcode }
    };
  }

  async function mapControl(args) {
    const action = String(args.action || '').trim();

    if (action === 'switch_tab') {
      const tab = String(args.tab || '');
      if (!['interactive', 'static', 'metro', 'trace'].includes(tab)) throw new Error('未知面板：' + tab);
      App.View.switchTab(tab, false);
      return { label: '已切换到「' + tab + '」面板', data: { tab } };
    }

    if (action === 'set_mode') {
      const mode = args.mode === '3D' ? '3D' : '2D';
      if (!App.Config.hasJsApi()) throw new Error('未配置 JS API Key，无法切换 3D');
      App.View.switchTab('interactive', false);
      await App.Amap.mount();
      if (!App.Amap.isReady()) throw new Error('交互地图未就绪，请检查 JS API Key 与安全密钥');
      await App.Amap.setMode(mode);
      App.View.syncModeBtn();
      return { label: '交互地图已切换为 ' + mode, data: { mode } };
    }

    if (action === 'center') {
      if (!App.Amap.isReady()) throw new Error('交互地图未就绪，请先配置 JS API Key');
      const loc = await ensureCoord(args.location, args.city);
      App.Amap.center(loc, Number(args.zoom) || 14);
      return { label: '地图已定位到 ' + coordText(loc), data: { location: coordText(loc) } };
    }

    if (action === 'theme') {
      const theme = args.theme === 'dark' ? 'dark' : 'light';
      if (App.Theme && App.Theme.set) App.Theme.set(theme);
      return { label: '主题已切换为' + (theme === 'dark' ? '深色' : '浅色'), data: { theme } };
    }

    if (action === 'clear') {
      App.Amap.clear();
      return { label: '已清除地图标注与路线', data: { cleared: true } };
    }

    throw new Error('未知操作：' + action);
  }

  const specs = [
    {
      type: 'function',
      function: {
        name: 'ip_locate',
        description: '用 IP 定位到城市级（无需用户授权），返回省份、城市、adcode 与范围中心点。用户问「我在哪个城市」或不知道城市时可先用它。',
        parameters: {
          type: 'object',
          properties: {
            ip: { type: 'string', description: '可选，指定 IP；留空则定位当前访问 IP' }
          },
          required: []
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'geocode',
        description: '地理编码：中文地址 / 地名转经纬度，并在交互地图上标点。',
        parameters: {
          type: 'object',
          properties: {
            address: { type: 'string', description: '地址或地点名，如「北京市朝阳区阜通东大街6号」' },
            city: { type: 'string', description: '城市名，提高解析准确度' }
          },
          required: ['address']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'regeo',
        description: '逆地理编码：经纬度转结构化地址与周边 POI。用户给坐标或问「这是哪里」时使用。',
        parameters: {
          type: 'object',
          properties: {
            location: { type: 'string', description: '「经度,纬度」；也可传地名，会自动先编码' },
            radius: { type: 'number', description: '周边检索半径（米），默认 1000' },
            extensions: { type: 'string', enum: ['base', 'all'], description: 'base 只返回地址，all 额外返回周边 POI' }
          },
          required: ['location']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'search_poi',
        description: '关键字搜索或周边搜索地点（POI），结果自动标注在交互地图上。',
        parameters: {
          type: 'object',
          properties: {
            keywords: { type: 'string', description: '关键词，如「咖啡馆」「加油站」' },
            city: { type: 'string', description: '限定城市名或 adcode，如「杭州」' },
            location: { type: 'string', description: '可选，周边搜索中心「经度,纬度」或地名' },
            radius: { type: 'number', description: '周边搜索半径（米），默认 3000' },
            types: { type: 'string', description: '可选，POI 分类编码或分类名' },
            limit: { type: 'number', description: '返回条数，默认 10，最大 25' }
          },
          required: ['keywords']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'route_plan',
        description: '两点间路径规划（驾车 / 步行 / 骑行 / 公交地铁），并把路线绘到交互地图。参数可为地名或经纬度。',
        parameters: {
          type: 'object',
          properties: {
            mode: { type: 'string', enum: ['driving', 'walking', 'riding', 'transit'], description: '出行方式' },
            origin: { type: 'string', description: '起点，地名或「经度,纬度」' },
            destination: { type: 'string', description: '终点，地名或「经度,纬度」' },
            city: { type: 'string', description: '所在城市名，公交 / 地铁必填' },
            cityd: { type: 'string', description: '可选，目的城市名（跨城公交）' },
            strategy: { type: 'number', description: '可选，0 速度优先 / 1 费用优先 / 2 距离优先 / 3 不走高速 / 4 躲避拥堵' }
          },
          required: ['mode', 'origin', 'destination']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'weather',
        description: '查询城市实时天气（type=now）或未来几天预报（type=forecast）。',
        parameters: {
          type: 'object',
          properties: {
            city: { type: 'string', description: '城市名或 adcode，如「北京」「杭州」' },
            type: { type: 'string', enum: ['now', 'forecast'], description: 'now 实时，forecast 预报' }
          },
          required: ['city']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'static_map',
        description: '生成高德静态地图图片并展示在「静态地图」面板。适合看整体区域截图，或未配置 JS API Key 时展示地图。',
        parameters: {
          type: 'object',
          properties: {
            location: { type: 'string', description: '中心点「经度,纬度」或地名；省略则用最近一次地图中心' },
            zoom: { type: 'number', description: '缩放 3-17，默认 12' },
            size: { type: 'string', description: '尺寸「宽*高」，默认 750*500，最大 1024*1024' },
            marker: { type: 'boolean', description: '是否在中心点画标记，默认 true' },
            with_route: { type: 'boolean', description: '是否叠加最近一次规划的路线' },
            path: {
              type: 'array',
              description: '可选，自定义路径点数组，如 [[116.3,39.9],[116.4,39.95]]',
              items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }
            }
          },
          required: []
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'show_metro',
        description: '打开指定城市的高德地铁线网图，展示在「地铁图」面板。',
        parameters: {
          type: 'object',
          properties: {
            city: { type: 'string', description: '城市名或 adcode，如「北京」「上海」' }
          },
          required: ['city']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'map_control',
        description: '控制右侧展示区：切面板、切 2D/3D、地图居中、切主题、清除标注。',
        parameters: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: ['switch_tab', 'set_mode', 'center', 'theme', 'clear'],
              description: 'switch_tab 切面板；set_mode 切 2D/3D；center 居中；theme 切深浅色；clear 清除标注'
            },
            tab: { type: 'string', enum: ['interactive', 'static', 'metro', 'trace'], description: 'action=switch_tab 时的目标面板' },
            mode: { type: 'string', enum: ['2D', '3D'], description: 'action=set_mode 时目标视角' },
            theme: { type: 'string', enum: ['light', 'dark'], description: 'action=theme 时目标主题' },
            location: { type: 'string', description: 'action=center 时的中心点' },
            zoom: { type: 'number', description: 'action=center 时的缩放级别' },
            city: { type: 'string', description: '可选，地址解析时的城市提示' }
          },
          required: ['action']
        }
      }
    }
  ];

  const executors = {
    ip_locate: ipLocate,
    geocode,
    regeo,
    search_poi: searchPoi,
    route_plan: routePlan,
    weather,
    static_map: staticMap,
    show_metro: showMetro,
    map_control: mapControl
  };

  async function execute(name, rawArgs) {
    const fn = executors[name];
    const started = performance.now();

    let args = {};
    try {
      args = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : (rawArgs || {});
    } catch (e) {
      args = {};
    }

    const cost = () => Math.round(performance.now() - started);

    if (!fn) {
      const msg = '未知工具：' + name;
      App.View.addTrace({ tool: name, ok: false, ms: cost(), summary: msg, args, raw: { error: msg } });
      return { ok: false, label: msg, content: JSON.stringify({ error: msg }) };
    }

    try {
      const result = await fn(args);
      App.View.addTrace({ tool: name, ok: true, ms: cost(), summary: result.label, args, raw: result.data });
      let content = JSON.stringify(result.data);
      if (content.length > 2400) content = content.slice(0, 2400) + '…(已截断)';
      return { ok: true, label: result.label, content };
    } catch (err) {
      const msg = (err && err.message) || '调用失败';
      App.View.addTrace({ tool: name, ok: false, ms: cost(), summary: msg, args, raw: { error: msg } });
      App.View.setStatus('接口调用失败', 'err');
      return { ok: false, label: msg, content: JSON.stringify({ error: msg }) };
    }
  }

  return { specs, execute };
})();
