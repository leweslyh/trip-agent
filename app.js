/* ============ 配置（可点击右上角齿轮在页面里填写） ============ */
const DEFAULT_CONFIG = {
  amapKey: '',          // 高德「Web服务 / JS API」Key
  amapSecurityCode: '', // 高德 JS API 安全密钥 securityJsCode
  deepseekKey: '',      // DeepSeek API Key
  deepseekModel: 'deepseek-chat'
};

const CONFIG = loadConfig();
function loadConfig() {
  try {
    const s = localStorage.getItem('trip_assistant_config');
    if (s) return Object.assign({}, DEFAULT_CONFIG, JSON.parse(s));
  } catch (e) {}
  return Object.assign({}, DEFAULT_CONFIG);
}
function saveConfig() {
  localStorage.setItem('trip_assistant_config', JSON.stringify(CONFIG));
}

/* ============ DOM ============ */
const $ = (id) => document.getElementById(id);
const messagesEl = $('messages'), inputEl = $('input'), sendBtn = $('send'), chipsEl = $('chips');
const btnSettings = $('btn-settings'), modal = $('modal'), btnCancel = $('btn-cancel'), btnSave = $('btn-save');
const btnLocate = $('btn-locate'), btn3d = $('btn-3d'), btnSubway = $('btn-subway');
const mapEl = $('map'), mapImgEl = $('map-img');
const subwayPanel = $('subway-panel'), subwayMapEl = $('subway-map'), subwayCityEl = $('subway-city');

/* ============ 高德 JS API 加载 ============ */
let map = null, geocoder = null, placeSearch = null;
let isInteractive = false; // 交互地图是否就绪（否则用静态地图兜底）
let overlays = [];   // 当前地图上的临时覆盖物（marker/polyline）
let pathPoints = []; // 用于计算视野范围

/* 面板可见后再初始化地图 */
function waitForVisible(el) {
  return new Promise((resolve) => {
    if (el.offsetWidth > 0 && el.offsetHeight > 0) return resolve();
    const obs = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) { obs.disconnect(); resolve(); }
    });
    obs.observe(el);
    setTimeout(() => { obs.disconnect(); resolve(); }, 3000);
  });
}

function loadAMap() {
  return new Promise((resolve, reject) => {
    if (window.AMap) return resolve();
    if (!CONFIG.amapKey) return reject(new Error('缺少高德 Key'));
    window._AMapSecurityConfig = { securityJsCode: CONFIG.amapSecurityCode || CONFIG.amapKey };
    const s = document.createElement('script');
    s.src = `https://webapi.amap.com/maps?v=2.0&key=${CONFIG.amapKey}`;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('高德地图加载失败'));
    document.head.appendChild(s);
  });
}

/* 插件存在性保护：只加载缺失的插件，已存在则直接使用 */
function ensurePlugins(names, cb) {
  const missing = names.filter(n => !AMap[n.replace(/^AMap\./, '')]);
  if (!missing.length) return cb();
  if (typeof AMap.plugin !== 'function') return setTimeout(() => ensurePlugins(names, cb), 200);
  AMap.plugin(missing, cb);
}

function initMap() {
  return new Promise((resolve) => {
    map = new AMap.Map('map', { zoom: 11, center: [116.397428, 39.90923], viewMode: '2D' });
    ensurePlugins(['AMap.Geocoder', 'AMap.PlaceSearch', 'AMap.Scale', 'AMap.ToolBar'], () => {
      geocoder = new AMap.Geocoder({ city: '全国' });
      placeSearch = new AMap.PlaceSearch({ pageSize: 5 });
      if (AMap.Scale) map.addControl(new AMap.Scale());
      if (AMap.ToolBar) map.addControl(new AMap.ToolBar());
      resolve();
    });
  });
}

function toggle3D() {
  if (!map) return;
  if ((map.getPitch() || 0) < 30) {
    if (map.setViewMode) map.setViewMode('3D');
    map.setPitch(60);
    btn3d.textContent = '2D';
  } else {
    map.setPitch(0);
    if (map.setViewMode) map.setViewMode('2D');
    btn3d.textContent = '3D';
  }
}

/* ============ 高德 Web 服务（REST，fetch + JSONP 兜底） ============ */
function jsonp(url) {
  return new Promise((resolve, reject) => {
    const cb = 'amap_cb_' + Math.random().toString(36).slice(2);
    const s = document.createElement('script');
    const timer = setTimeout(() => { cleanup(); reject(new Error('请求超时')); }, 15000);
    function cleanup() { clearTimeout(timer); delete window[cb]; s.remove(); }
    window[cb] = (d) => { cleanup(); resolve(d); };
    s.onerror = () => { cleanup(); reject(new Error('请求失败')); };
    s.src = url + (url.includes('?') ? '&' : '?') + 'callback=' + cb;
    document.body.appendChild(s);
  });
}

async function amapRest(path, params) {
  const q = Object.entries(Object.assign({ key: CONFIG.amapKey, output: 'JSON' }, params))
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const url = `https://restapi.amap.com${path}?${q}`;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } catch (e) {
    return await jsonp(url); // 兜底：高德部分接口用 JSONP 跨域
  }
}

/* ============ 静态地图兜底（Web服务 staticmap） ============ */
const ox = (c) => '0x' + (c || '#ff0000').replace('#', '').toUpperCase();

function showStaticMap({ markers, paths, center, zoom }) {
  const p = { location: center.join(','), zoom, size: '750*600', scale: 2, key: CONFIG.amapKey };
  if (markers) p.markers = markers;
  if (paths) p.paths = paths;
  const q = Object.entries(p).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  mapImgEl.src = `https://restapi.amap.com/v3/staticmap?${q}`;
  mapImgEl.style.display = 'block';
  mapEl.classList.add('hidden');
}
function enableStaticDefault() {
  mapEl.classList.add('hidden');
  showStaticMap({ center: [116.397428, 39.90923], zoom: 10 });
}
function zoomForDistance(m) {
  if (m <= 2000) return 15;
  if (m <= 10000) return 12;
  if (m <= 50000) return 10;
  if (m <= 200000) return 8;
  return 6;
}

/* REST 兜底数据源（无 JS API 时使用） */
async function geocodeREST(address) {
  const r = await amapRest('/v3/geocode/geo', { address, city: '' });
  if (r.status !== '1' || !r.geocodes || !r.geocodes.length) return null;
  const g = r.geocodes[0];
  const [lng, lat] = g.location.split(',').map(Number);
  return { lng, lat, formatted: g.formatted_address || address, adcode: g.adcode };
}
async function searchPoiREST(keyword, city) {
  const r = await amapRest('/v3/place/text', { keywords: keyword, city: city || '', offset: 5, page: 1 });
  if (r.status !== '1' || !r.pois || !r.pois.length) return null;
  return r.pois.map(p => ({ name: p.name, address: p.address || '', distance: p.distance, location: p.location.split(',').map(Number) }));
}

/* ============ 工具：天气 / 路线 / 地点 ============ */
async function getAdcode(cityName) {
  const d = await amapRest('/v3/config/district', { keywords: cityName, subdistrict: 0 });
  const ad = d.districts && d.districts[0];
  return ad ? { adcode: ad.adcode, name: ad.name } : null;
}

async function getWeather(city) {
  const ad = await getAdcode(city);
  if (!ad) return { text: `没有找到城市「${city}」` };
  // 实况(extensions=base) 与 预报(extensions=all) 需分别请求
  const [wBase, wAll] = await Promise.all([
    amapRest('/v3/weather/weatherInfo', { city: ad.adcode, extensions: 'base' }),
    amapRest('/v3/weather/weatherInfo', { city: ad.adcode, extensions: 'all' })
  ]);
  if (wBase.status !== '1' && wAll.status !== '1') return { text: `天气查询失败：${(wAll.info || wBase.info || '未知错误')}` };
  const live = wBase.lives && wBase.lives[0];
  const casts = wAll.forecasts && wAll.forecasts[0] && wAll.forecasts[0].casts;
  let text = `${ad.name}天气：`;
  if (live) text += `当前${live.weather}，${live.temperature}℃，${live.winddirection}风${live.windpower}级，湿度${live.humidity}%。`;
  if (casts) text += ' 未来预报：' + casts.map(c => `${c.date.slice(5)} ${c.dayweather}/${c.nightweather} ${c.nighttemp}~${c.daytemp}℃`).join('；');
  return { text, data: { live, casts, city: ad.name } };
}

function geocodeAddress(address) {
  if (!isInteractive || !geocoder) return geocodeREST(address);
  return new Promise((resolve) => {
    geocoder.getLocation(address, (status, result) => {
      if (status === 'complete' && result.geocodes && result.geocodes.length) {
        const g = result.geocodes[0];
        resolve({ lng: +g.location.lng, lat: +g.location.lat, formatted: g.formattedAddress, adcode: g.adcode });
      } else geocodeREST(address).then(resolve);
    });
  });
}

function parsePolyline(str) {
  if (!str) return [];
  return str.split(';').map(p => { const [lng, lat] = p.split(',').map(Number); return [lng, lat]; });
}

function clearOverlays() { overlays.forEach(o => o.setMap && o.setMap(null)); overlays = []; pathPoints = []; }

function fitToPoints(points) {
  if (!points || !points.length) return;
  if (points.length === 1) { map.setZoomAndCenter(15, points[0]); return; }
  const lngs = points.map(p => p[0]), lats = points.map(p => p[1]);
  const sw = new AMap.LngLat(Math.min(...lngs), Math.min(...lats));
  const ne = new AMap.LngLat(Math.max(...lngs), Math.max(...lats));
  map.setBounds(new AMap.Bounds(sw, ne));
}
function fitToPath() { fitToPoints(pathPoints); }

function drawRoute(polylineStr, color) {
  const path = parsePolyline(polylineStr);
  if (path.length < 2) return;
  const line = new AMap.Polyline({ path, strokeColor: color, strokeWeight: 6, strokeOpacity: .8, lineJoin: 'round' });
  line.setMap(map); overlays.push(line); pathPoints.push(...path);
}

function addMarker(lnglat, label) {
  const m = new AMap.Marker({ position: lnglat, label: label ? { content: label, direction: 'top' } : undefined });
  m.setMap(map); overlays.push(m); pathPoints.push(lnglat); return m;
}

/* 结果同步到地图（交互优先，静态兜底） */
function renderPoiOnMap(pois) {
  if (isInteractive) {
    clearOverlays();
    pois.forEach((p, i) => addMarker([p.location[0], p.location[1]], String(i + 1)));
    fitToPath();
  } else {
    const markers = pois.map((p, i) => `mid,0xFF0000,${i + 1}:${p.location[0]},${p.location[1]}`).join(';');
    showStaticMap({ markers, center: pois[0].location, zoom: 13 });
  }
}

function renderRouteOnMap(o, d, polylines, mode, distance) {
  const color = ROUTE_CFG[mode].color;
  if (isInteractive) {
    clearOverlays();
    addMarker([o.lng, o.lat], '起点');
    addMarker([d.lng, d.lat], '终点');
    polylines.forEach(s => drawRoute(s, color));
    fitToPath();
  } else {
    const markers = `mid,0xFF0000,A:${o.lng},${o.lat};mid,0x00B050,B:${d.lng},${d.lat}`;
    const paths = polylines.map(s => `6,${ox(color)},1,,:${s}`).join(';');
    showStaticMap({ markers, paths, center: [(o.lng + d.lng) / 2, (o.lat + d.lat) / 2], zoom: zoomForDistance(distance) });
  }
}

const ROUTE_CFG = {
  driving: { path: '/v3/direction/driving', color: '#2563eb', name: '驾车', extra: { strategy: 0 } },
  walking: { path: '/v3/direction/walking', color: '#06b6d4', name: '步行', extra: {} },
  riding:  { path: '/v3/direction/bicycling', color: '#22c55e', name: '骑行', extra: {} },
  transit: { path: '/v3/direction/transit/integrated', color: '#f59e0b', name: '公交', extra: {} }
};

async function planRoute(origin, destination, mode) {
  mode = ROUTE_CFG[mode] ? mode : 'driving';
  const cfg = ROUTE_CFG[mode];
  const [o, d] = await Promise.all([geocodeAddress(origin), geocodeAddress(destination)]);
  if (!o) return { text: `没有找到起点「${origin}」` };
  if (!d) return { text: `没有找到终点「${destination}」` };

  const params = { origin: `${o.lng},${o.lat}`, destination: `${d.lng},${d.lat}`, extensions: 'all' };
  if (mode === 'transit') { params.city = o.adcode || ''; params.cityd = d.adcode || ''; }
  const r = await amapRest(cfg.path, Object.assign(params, cfg.extra));
  if (r.status !== '1') return { text: `${cfg.name}路线规划失败：${r.info || '未知错误'}` };

  const path0 = r.route && r.route.paths && r.route.paths[0];
  let distance = 0, duration = 0, desc = '', polylines = [];

  if (mode === 'transit') {
    const transits = r.route.transits || [];
    if (transits.length) {
      const t = transits[0];
      duration = t.duration || t.cost?.duration || 0;
      distance = t.distance || t.walking_distance || 0;
      desc = t.segments ? describeTransit(t.segments) : `共${transits.length}个方案`;
      polylines = collectTransitPolylines(t.segments);
    }
  } else if (path0) {
    distance = path0.distance || 0; duration = path0.duration || 0;
    polylines = (path0.steps || []).map(s => s.polyline).filter(Boolean);
  }

  renderRouteOnMap(o, d, polylines, mode, distance);

  const durTxt = duration > 60 ? `${Math.round(duration / 60)}分钟` : `${duration}秒`;
  const distTxt = distance >= 1000 ? (distance / 1000).toFixed(1) + '公里' : distance + '米';
  const text = `${cfg.name}路线：从「${o.formatted}」到「${d.formatted}」，全程约${distTxt}，预计${durTxt}。${desc}`;
  return { text, data: { mode, distance, duration, desc } };
}

function describeTransit(segments) {
  const parts = [];
  (segments || []).forEach(seg => {
    if (seg.bus && seg.bus.buslines) parts.push('乘' + seg.bus.buslines[0].name);
    if (seg.railway) parts.push('乘' + seg.railway.name);
    if (seg.walking) parts.push('步行' + seg.walking.distance + '米');
  });
  return parts.join(' → ');
}
function collectTransitPolylines(segments) {
  const lines = [];
  (segments || []).forEach(seg => {
    if (seg.walking && seg.walking.steps) seg.walking.steps.forEach(s => { if (s.polyline) lines.push(s.polyline); });
    if (seg.bus && seg.bus.buslines) seg.bus.buslines.forEach(b => { if (b.polyline) lines.push(b.polyline); });
  });
  return lines;
}

async function searchPoi(keyword, city) {
  let pois;
  if (isInteractive && placeSearch) {
    pois = await new Promise((resolve) => {
      placeSearch.setCity(city || '全国');
      placeSearch.search(keyword, (status, result) => {
        if (status !== 'complete' || !result.poiList || !result.poiList.pois) return resolve(null);
        resolve(result.poiList.pois.slice(0, 5).map(p => ({ name: p.name, address: p.address || '', distance: p.distance, location: [p.location.lng, p.location.lat] })));
      });
    });
  } else {
    pois = await searchPoiREST(keyword, city);
  }
  if (!pois || !pois.length) return { text: `没有找到「${keyword}」相关地点` };
  renderPoiOnMap(pois);
  const list = pois.map((p, i) => `${i + 1}. ${p.name}（${p.address || '地址未知'}）${p.distance ? ' 约' + p.distance + '米' : ''}`).join('\n');
  const text = `关于「${keyword}」为你找到：\n${list}`;
  return { text, data: { pois } };
}

/* ============ 地铁图（官方全局 subway API） ============ */
function loadSubwayScript() {
  return new Promise((resolve, reject) => {
    if (typeof window.subway === 'function') return resolve();
    const s = document.createElement('script');
    s.src = `https://webapi.amap.com/subway?v=1.0&key=${CONFIG.amapKey}`;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('地铁图加载失败'));
    document.head.appendChild(s);
  });
}

function setSubwayTitle(t) {
  const el = subwayPanel.querySelector('.subway-title');
  if (el) el.textContent = '🚇 ' + t;
}
function openSubwayPanel() { subwayPanel.classList.remove('hidden'); }
function closeSubwayPanel() { subwayPanel.classList.add('hidden'); }

async function showSubway(city) {
  try {
    const ad = await getAdcode(city);
    if (!ad) { addBot(`没有找到城市「${city}」`); return; }
    const code = (ad.adcode || '').slice(0, 4) || '1100';
    openSubwayPanel();
    subwayCityEl.value = city;
    setSubwayTitle(`${city}地铁图加载中…`);
    await loadSubwayScript();
    subwayMapEl.innerHTML = '';
    const inst = subway('subway-map', { adcode: code });
    if (inst && inst.event && inst.event.on) inst.event.on('subway.complete', () => setSubwayTitle(`${city}地铁图`));
    if (inst && typeof inst.complete === 'function') inst.complete(() => setSubwayTitle(`${city}地铁图`));
  } catch (e) {
    addBot('⚠️ ' + e.message);
  }
}

/* ============ 工具注册（给 DeepSeek 的 function calling） ============ */
const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_weather', description: '查询某城市实时天气和未来几天的天气预报',
      parameters: { type: 'object', properties: { city: { type: 'string', description: '城市名，如 北京、上海、深圳' } }, required: ['city'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'plan_route', description: '规划两个地点之间的出行路线（驾车/步行/骑行/公交）',
      parameters: { type: 'object', properties: {
        origin: { type: 'string', description: '起点，如 天安门' },
        destination: { type: 'string', description: '终点，如 故宫博物院' },
        mode: { type: 'string', enum: ['driving', 'walking', 'riding', 'transit'], description: '出行方式' }
      }, required: ['origin', 'destination'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_poi', description: '搜索地点/POI，如 附近的美食、酒店、景点',
      parameters: { type: 'object', properties: {
        keyword: { type: 'string', description: '搜索关键词' },
        city: { type: 'string', description: '城市名，可空' }
      }, required: ['keyword'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'show_subway', description: '展示某城市的地铁线路图',
      parameters: { type: 'object', properties: {
        city: { type: 'string', description: '城市名，如 北京、上海、广州' }
      }, required: ['city'] }
    }
  }
];

const TOOL_TAG = { get_weather: '🌤 天气查询', plan_route: '🗺 路径规划', search_poi: '📍 地点搜索', show_subway: '🚇 地铁图' };

/* ============ DeepSeek 调用 ============ */
async function callDeepSeek(messages) {
  if (!CONFIG.deepseekKey) throw new Error('请先在右上角设置 DeepSeek API Key');
  const res = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + CONFIG.deepseekKey },
    body: JSON.stringify({ model: CONFIG.deepseekModel, messages, tools: TOOLS, tool_choice: 'auto', temperature: 0.7 })
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw new Error('DeepSeek 错误 ' + res.status + (e.error?.message ? '：' + e.error.message : ''));
  }
  return res.json();
}

const SYSTEM_PROMPT = `你是「出行小助手」智能体，基于高德地图为用户提供天气、路线、地点服务。
规则：
1. 询问天气 → 调用 get_weather；
2. 询问路线/怎么走/导航/多远 → 调用 plan_route（根据语义判断 mode：开车=driving、走路/步行=walking、骑车=riding、公交/地铁=transit）；
3. 搜索地点/附近有什么 → 调用 search_poi；
4. 询问地铁图/地铁线路 → 调用 show_subway；
5. 拿到工具结果后用简洁友好的中文回答，突出关键信息；
6. 信息不足时（如缺起点或终点）请友好追问，不要编造数据。`;

/* ============ 聊天 UI ============ */
function addMessage(html, cls) {
  const div = document.createElement('div');
  div.className = 'msg ' + cls;
  div.innerHTML = html;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return div;
}
function addUser(text) { addMessage(escapeHtml(text), 'user'); }
function addBot(text) { addMessage(escapeHtml(text), 'bot'); }
function addCard(tag, html) { addMessage(`<div class="tag">${tag}</div>${html}`, 'card'); }
function addTyping(text) {
  const div = document.createElement('div');
  div.className = 'msg bot typing';
  div.id = 'typing';
  div.innerHTML = `<span></span><span></span><span></span> <i style="color:#94a3b8;font-style:normal;font-size:13px">${text || '思考中'}</i>`;
  messagesEl.appendChild(div); messagesEl.scrollTop = messagesEl.scrollHeight;
  return div;
}
function setTyping(text) {
  const t = $('typing');
  if (t) t.innerHTML = `<span></span><span></span><span></span> <i style="color:#94a3b8;font-style:normal;font-size:13px">${text}</i>`;
}
function removeTyping() { const t = $('typing'); if (t) t.remove(); }
function escapeHtml(s) { return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function renderWeather(data) {
  if (!data || !data.live) return '';
  const l = data.live;
  const days = (data.casts || []).map(c => `<div class="w-day"><div class="d">${c.date.slice(5)}</div><div class="t">${c.dayweather}</div><div class="t">${c.nighttemp}~${c.daytemp}℃</div></div>`).join('');
  return `<div class="weather-card"><div class="w-main"><div class="w-temp">${l.temperature}℃</div><div><div>${data.city} · ${l.weather}</div><div class="w-desc">${l.winddirection}风${l.windpower}级 · 湿度${l.humidity}%</div></div></div><div class="w-grid">${days}</div></div>`;
}
function renderPoi(data) {
  if (!data || !data.pois) return '';
  return `<div class="poi-list">${data.pois.map(p => `<div class="poi-item"><div><div class="name">${p.name}</div><div class="addr">${p.address || ''}</div></div><div class="dist">${p.distance ? p.distance + 'm' : ''}</div></div>`).join('')}</div>`;
}

/* ============ 主流程（function calling 循环） ============ */
async function runAgent(userText) {
  const messages = [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: userText }];
  let typing = addTyping('思考中…');
  try {
    for (let i = 0; i < 5; i++) {
      const data = await callDeepSeek(messages);
      const msg = data.choices[0].message;
      if (msg.tool_calls && msg.tool_calls.length) {
        messages.push({ role: 'assistant', content: msg.content || '', tool_calls: msg.tool_calls });
        for (const tc of msg.tool_calls) {
          const name = tc.function.name;
          setTyping('正在' + (TOOL_TAG[name] || name) + '…');
          let args = {};
          try { args = JSON.parse(tc.function.arguments || '{}'); } catch (e) {}
          let result;
          if (name === 'get_weather') result = await getWeather(args.city);
          else if (name === 'plan_route') result = await planRoute(args.origin, args.destination, args.mode);
          else if (name === 'search_poi') result = await searchPoi(args.keyword, args.city);
          else if (name === 'show_subway') { await showSubway(args.city); result = { text: `已为你打开${args.city || '城市'}的地铁图。` }; }
          else continue;
          if (result.data) {
            const cardHtml = name === 'get_weather' ? renderWeather(result.data) : (name === 'search_poi' ? renderPoi(result.data) : '');
            if (cardHtml) addCard(TOOL_TAG[name], cardHtml);
          }
          messages.push({ role: 'tool', tool_call_id: tc.id, content: result.text });
        }
        continue;
      }
      removeTyping();
      addBot(msg.content || '（没有更多内容）');
      return;
    }
    removeTyping(); addBot('抱歉，处理步骤过多，请换个方式再问一次。');
  } catch (e) {
    removeTyping();
    addBot('⚠️ ' + e.message);
  }
}

function send() {
  const text = inputEl.value.trim();
  if (!text) return;
  inputEl.value = '';
  addUser(text);
  runAgent(text);
}

/* ============ 事件 ============ */
sendBtn.addEventListener('click', send);
inputEl.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });

const CHIPS = ['北京今天天气怎么样', '从天安门到故宫怎么走', '帮我规划从天安门到鸟巢的驾车路线', '附近有什么好吃的美食', '上海到杭州的公交路线'];
CHIPS.forEach(c => {
  const b = document.createElement('button');
  b.className = 'chip'; b.textContent = c;
  b.addEventListener('click', () => { inputEl.value = c; send(); });
  chipsEl.appendChild(b);
});

btnSettings.addEventListener('click', () => {
  $('cfg-amap-key').value = CONFIG.amapKey;
  $('cfg-amap-code').value = CONFIG.amapSecurityCode;
  $('cfg-ds-key').value = CONFIG.deepseekKey;
  modal.classList.remove('hidden');
});
btnCancel.addEventListener('click', () => modal.classList.add('hidden'));
btnSave.addEventListener('click', () => {
  CONFIG.amapKey = $('cfg-amap-key').value.trim();
  CONFIG.amapSecurityCode = $('cfg-amap-code').value.trim();
  CONFIG.deepseekKey = $('cfg-ds-key').value.trim();
  saveConfig();
  location.reload();
});

btn3d.addEventListener('click', toggle3D);

btnLocate.addEventListener('click', () => {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(pos => {
    const p = [pos.coords.longitude, pos.coords.latitude];
    if (isInteractive) { clearOverlays(); addMarker(p, '我的位置'); map.setZoomAndCenter(15, p); }
    else showStaticMap({ center: p, zoom: 15, markers: `mid,0x0000FF,我:${p[0]},${p[1]}` });
  }, () => {}, { enableHighAccuracy: true, timeout: 8000 });
});

btnSubway.addEventListener('click', () => { openSubwayPanel(); subwayCityEl.focus(); });
$('btn-subway-go').addEventListener('click', () => { const c = subwayCityEl.value.trim(); if (c) showSubway(c); });
subwayCityEl.addEventListener('keydown', e => { if (e.key === 'Enter') { const c = subwayCityEl.value.trim(); if (c) showSubway(c); } });
$('btn-close-subway').addEventListener('click', closeSubwayPanel);

/* ============ 初始化 ============ */
(async function init() {
  if (!CONFIG.amapKey) {
    addBot('👋 你好！我是出行小助手。请先点击右上角 ⚙️ 填入高德 Key、安全密钥和 DeepSeek API Key，即可开始使用。');
    return;
  }
  const wantInteractive = !!(CONFIG.amapKey && CONFIG.amapSecurityCode);
  if (wantInteractive) {
    try {
      await loadAMap();
      await waitForVisible(mapEl); // 面板可见后再初始化地图
      await initMap();
      isInteractive = true;
      addBot('👋 你好！我是出行小助手。交互地图已就绪，可以问我：天气、路线、地点、地铁图。');
      return;
    } catch (e) {
      enableStaticDefault();
      addBot('⚠️ 交互地图加载失败，已切换为静态地图兜底：' + e.message);
      return;
    }
  }
  enableStaticDefault();
  addBot('👋 你好！未配置 JS API 安全密钥，当前为静态地图模式（Web服务仍可用）。可在右上角 ⚙️ 补全后刷新启用交互地图。');
})();
