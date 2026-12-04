/* 出行小助手：纯前端、无构建、无后端。密钥仅存 localStorage。 */
(function () {
  'use strict';

  var SETTINGS_KEY = 'travelAssistant.settings.v1';
  var THEME_KEY = 'travelAssistant.theme.v1';
  var DEEPSEEK_ENDPOINT = '/chat/completions';
  var MAX_AGENT_ROUNDS = 8;

  var DEFAULTS = {
    deepseekKey: '',
    deepseekBase: 'https://api.deepseek.com',
    deepseekModel: 'deepseek-flash',
    amapKey: '',
    jsApiKey: '',
    jsApiSecret: ''
  };

  var SUBWAY_CITIES = {
    '北京': 1100, '上海': 3100, '广州': 4400, '深圳': 4403, '天津': 1200,
    '重庆': 5000, '成都': 5100, '杭州': 3300, '武汉': 4200, '南京': 3200,
    '西安': 6100, '苏州': 3205, '郑州': 4100, '长沙': 4300, '青岛': 3700,
    '沈阳': 2100, '大连': 2102, '合肥': 3400, '宁波': 3302, '佛山': 4406,
    '东莞': 4419, '福州': 3500, '厦门': 3502, '昆明': 5300, '无锡': 3202,
    '石家庄': 1300, '南宁': 4500, '贵阳': 5200, '济南': 3701, '常州': 3204,
    '温州': 3303, '哈尔滨': 2300, '长春': 2200, '南昌': 3600, '太原': 1400,
    '兰州': 6200, '洛阳': 4103, '乌鲁木齐': 6500
  };

  var SYSTEM_PROMPT = [
    '你是「出行小助手」，只使用已声明的工具来完成用户的出行相关请求，并基于工具返回的真实数据作答。',
    '',
    '铁律（违反即视为失败）：',
    '1. 所有实时或事实性信息——所在城市、坐标、地址、POI、天气、温度、路线、距离、耗时、票价、地铁线路——必须来自工具接口的真实返回结果。严禁编造、猜测、套用记忆中的数值或用示例数据填充。',
    '2. 工具未配置、调用失败或返回空结果时，必须如实说明失败原因与缺失配置，绝不能自行补造数据。',
    '3. 不得虚构工具名或参数；工具参数必须是合法 JSON。参数不全时先根据上下文推断，确实无法推断时向用户询问。',
    '4. 绝不在回答中输出任何 API Key、安全密钥、请求 URL 中的 key 字段。',
    '5. 用户使用地名而非坐标时，先调用 geocode 得到坐标，再调用后续工具（如 plan_route、search_nearby）。询问本地信息且未给位置时，先调用 ip_locate。',
    '6. 需要展示地图时优先调用 show_interactive_map（可拖拽缩放的 JS API 2.0 地图，支持 2D/3D、标注与路线折线）；show_static_map 仅在交互地图不可用时兜底为静态图片。所有地点/路线结果会自动同步到交互地图。地铁图使用 show_subway_map。',
    '7. 回答用简洁中文，先给结论，再列关键数据，并注明数据来源（高德地图）。多位结果可用短列表。不要复述完整接口 JSON。',
    '8. 不要声称已联网搜索网页；你只有下面这些工具。'
  ].join('\n');

  var TOOLS = [
    {
      type: 'function',
      function: {
        name: 'ip_locate',
        description: '通过高德 IP 定位接口查询 IP 所在省市与大致范围。不传 ip 时定位当前公网出口 IP。返回的是 IP 归属城市，不等同于 GPS 精确位置。',
        parameters: {
          type: 'object',
          properties: {
            ip: { type: 'string', description: '可选，IPv4 地址；留空则使用当前出口 IP' }
          }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'geocode',
        description: '把结构化地址或地标名称转换为经纬度（高德地理编码）。返回 location 格式为「经度,纬度」，可供其他工具使用。',
        parameters: {
          type: 'object',
          properties: {
            address: { type: 'string', description: '要查询的地址或地标名称，例如「北京市朝阳区阜通东大街6号」' },
            city: { type: 'string', description: '可选，限定城市名称，提高准确率' }
          },
          required: ['address']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'reverse_geocode',
        description: '把经纬度转换为结构化地址（高德逆地理编码），可返回附近 POI 与行政区信息。',
        parameters: {
          type: 'object',
          properties: {
            location: { type: 'string', description: '必填，经纬度，格式「经度,纬度」' },
            radius: { type: 'integer', description: '可选，附近 POI 搜索半径，米，默认 300' }
          },
          required: ['location']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'search_places',
        description: '按关键字在城市内搜索地点 POI（高德关键词搜索）。返回真实名称、地址、坐标。',
        parameters: {
          type: 'object',
          properties: {
            keywords: { type: 'string', description: '搜索关键字，例如「咖啡馆」「故宫」' },
            city: { type: 'string', description: '可选，城市名称或城市编码' },
            page: { type: 'integer', description: '可选，页码，从 1 开始，默认 1' },
            pageSize: { type: 'integer', description: '可选，每页条数，1-25，默认 10' }
          },
          required: ['keywords']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'search_nearby',
        description: '以某个经纬度为中心搜索周边 POI（高德周边搜索）。',
        parameters: {
          type: 'object',
          properties: {
            location: { type: 'string', description: '必填，中心点经纬度，格式「经度,纬度」' },
            keywords: { type: 'string', description: '可选，搜索关键字；留空则搜索所有周边 POI' },
            radius: { type: 'integer', description: '可选，搜索半径，米，默认 1000，最大 50000' },
            page: { type: 'integer', description: '可选，页码，默认 1' },
            pageSize: { type: 'integer', description: '可选，每页条数，1-25，默认 10' }
          },
          required: ['location']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'plan_route',
        description: '规划驾车/步行/公交/骑行路线（高德路径规划）。origin 与 destination 必须是「经度,纬度」坐标，请先 geocode。返回距离、时长与路线坐标。',
        parameters: {
          type: 'object',
          properties: {
            origin: { type: 'string', description: '起点经纬度，格式「经度,纬度」' },
            destination: { type: 'string', description: '终点经纬度，格式「经度,纬度」' },
            mode: { type: 'string', enum: ['driving', 'walking', 'transit', 'bicycling'], description: '出行方式，默认 driving；transit 为公交地铁' },
            city: { type: 'string', description: '公交模式必填，出发城市名称' },
            cityd: { type: 'string', description: '公交模式可选，到达城市名称' }
          },
          required: ['origin', 'destination']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'get_weather',
        description: '查询指定城市的实时天气与天气预报（高德天气查询）。返回实况与多日预报，数据来自接口。',
        parameters: {
          type: 'object',
          properties: {
            city: { type: 'string', description: '城市名称或高德 adcode，例如「北京」或「110000」' }
          },
          required: ['city']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'show_static_map',
        description: '展示地图：已配置 JS API 时优先渲染可拖拽缩放的交互地图，仅在交互地图不可用时退为静态地图图片兜底。用于展示中心点、标注与折线路径。',
        parameters: {
          type: 'object',
          properties: {
            center: { type: 'string', description: '可选，地图中心「经度,纬度」；有 markers/paths 时可省略' },
            zoom: { type: 'integer', description: '可选，缩放级别 1-17；省略则自动计算' },
            markers: {
              type: 'array', description: '可选，最多 10 个标注',
              items: {
                type: 'object',
                properties: {
                  lng: { type: 'number' }, lat: { type: 'number' },
                  label: { type: 'string', description: '标注文字，1 个字符或单字' },
                  title: { type: 'string', description: '地点名称' }
                },
                required: ['lng', 'lat']
              }
            },
            paths: { type: 'array', description: '可选，最多 4 条折线；每条是分号分隔的「经度,纬度」序列，例如 "116.1,39.9;116.2,40.0"', items: { type: 'string' } },
            labels: {
              type: 'array', description: '可选，最多 10 个文字标签',
              items: {
                type: 'object',
                properties: { lng: { type: 'number' }, lat: { type: 'number' }, content: { type: 'string' } },
                required: ['lng', 'lat', 'content']
              }
            }
          }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'show_interactive_map',
        description: '在右侧显示高德 JS API 2.0 交互地图，可切换 2D/3D、拖拽缩放，并绘制标注与路径。仅在配置了 JS API Key 与安全密钥时可用。',
        parameters: {
          type: 'object',
          properties: {
            center: { type: 'string', description: '可选，中心点「经度,纬度」' },
            zoom: { type: 'integer', description: '可选，缩放级别 3-19，默认 13' },
            viewMode: { type: 'string', enum: ['2D', '3D'], description: '可选，地图维度，默认沿用当前设置' },
            markers: {
              type: 'array',
              items: {
                type: 'object',
                properties: { lng: { type: 'number' }, lat: { type: 'number' }, title: { type: 'string' }, label: { type: 'string' } },
                required: ['lng', 'lat']
              }
            },
            paths: { type: 'array', description: '折线路径数组，每条为分号分隔的「经度,纬度」序列', items: { type: 'string' } },
            fitView: { type: 'boolean', description: '可选，是否自动缩放到覆盖全部覆盖物，默认 true' }
          }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'show_subway_map',
        description: '显示高德地铁图 JS API 的城市地铁线路图。city 传中文城市名（如「北京」），或传 adcode（如 1100）。仅在配置了 JS API Key 时可用。',
        parameters: {
          type: 'object',
          properties: {
            city: { type: 'string', description: '城市名称，例如「上海」；与 adcode 二选一' },
            adcode: { type: 'string', description: '可选，地铁图城市代码，例如「3100」' }
          }
        }
      }
    }
  ];

  // ---------- state ----------
  var settings = Object.assign({}, DEFAULTS);
  var chatHistory = [];
  var traces = [];
  var busy = false;
  var currentController = null;
  var toastTimer = null;

  var mapState = {
    center: [116.397428, 39.90923],
    zoom: 13,
    markers: [],
    paths: [],
    labels: [],
    viewMode: '2D',
    staticUrl: ''
  };

  var amapLoader = { key: null, promise: null };
  var subwayLoader = { key: null, promise: null };
  var jsApiUnavailable = false;
  var mapInstance = null;
  var mapOverlays = [];
  var mapControlsReady = false;
  var subwayInstance = null;
  var jsonpSeq = 0;

  // ---------- helpers ----------
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function formatText(s) {
    var t = esc(s);
    t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
    t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    return t.replace(/\n/g, '<br>');
  }
  function clamp(n, lo, hi) { n = Number(n); return isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo; }
  function parsePair(str) {
    var lng, lat;
    if (Array.isArray(str)) {
      lng = Number(str[0]); lat = Number(str[1]);
    } else if (str && typeof str === 'object') {
      if (str.position !== undefined) return parsePair(str.position);
      lng = str.lng !== undefined ? str.lng : (str.lon !== undefined ? str.lon : str.longitude);
      lat = str.lat !== undefined ? str.lat : str.latitude;
      lng = Number(lng); lat = Number(lat);
    } else {
      var m = String(str || '').trim().match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
      if (!m) return null;
      lng = Number(m[1]); lat = Number(m[2]);
    }
    if (!isFinite(lng) || !isFinite(lat)) return null;
    return [lng, lat];
  }
  function parsePath(str) {
    if (Array.isArray(str)) return str.map(parsePair).filter(Boolean);
    return String(str || '').split(';').map(parsePair).filter(Boolean);
  }
  function pathToString(points, limit) {
    var pts = downsample(points || [], limit || 300);
    return pts.map(function (p) { return Number(p[0]).toFixed(6) + ',' + Number(p[1]).toFixed(6); }).join(';');
  }
  function downsample(arr, max) {
    if (arr.length <= max) return arr;
    var out = [], step = (arr.length - 1) / (max - 1);
    for (var i = 0; i < max; i++) out.push(arr[Math.round(i * step)]);
    return out;
  }
  function nowLabel() {
    var d = new Date();
    return [d.getHours(), d.getMinutes(), d.getSeconds()].map(function (n) { return String(n).padStart(2, '0'); }).join(':');
  }
  function compact(obj) {
    try { return JSON.stringify(obj); } catch (e) { return String(obj); }
  }
  function maskSecrets(value) {
    var str = typeof value === 'string' ? value : compact(value);
    var secrets = [settings.deepseekKey, settings.amapKey, settings.jsApiKey, settings.jsApiSecret].filter(function (s) { return s && s.length > 3; });
    secrets.forEach(function (s) { str = str.split(s).join('***'); });
    return str;
  }
  function toast(msg, isError) {
    var el = $('toast');
    el.textContent = msg;
    el.className = 'toast' + (isError ? ' error' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3600);
  }
  function ok(data, summary, modelData) { return { ok: true, data: data, summary: summary, modelData: modelData === undefined ? data : modelData }; }
  function fail(msg) { return { ok: false, summary: msg, data: { error: msg }, modelData: { error: msg } }; }
  function requireAmapKey() {
    if (!settings.amapKey) return fail('未配置高德 Web 服务 Key，无法调用该接口。请在「配置密钥」中填写。');
    return null;
  }
  function requireJsApi() {
    if (!settings.jsApiKey || !settings.jsApiSecret) return fail('未配置高德 Web 端 JS API Key 与安全密钥，无法使用该功能。请在「配置密钥」中填写。');
    return null;
  }
  function jsApiEnabled() {
    return !!(settings.jsApiKey && settings.jsApiSecret && !jsApiUnavailable);
  }

  // ---------- settings ----------
  function loadSettings() {
    try {
      var raw = localStorage.getItem(SETTINGS_KEY);
      settings = Object.assign({}, DEFAULTS, raw ? JSON.parse(raw) : {});
    } catch (e) {
      settings = Object.assign({}, DEFAULTS);
    }
    var theme = 'light';
    try { theme = localStorage.getItem(THEME_KEY) || 'light'; } catch (e) {}
    document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
  }
  function persistSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { toast('浏览器拒绝写入 localStorage', true); }
  }
  function fillSettingsForm() {
    $('cfg-deepseek-key').value = settings.deepseekKey;
    $('cfg-deepseek-base').value = settings.deepseekBase;
    $('cfg-deepseek-model').value = settings.deepseekModel;
    $('cfg-amap-key').value = settings.amapKey;
    $('cfg-js-key').value = settings.jsApiKey;
    $('cfg-js-secret').value = settings.jsApiSecret;
  }
  function updateStatus() {
    var chips = [
      ['status-deepseek', !!settings.deepseekKey, settings.deepseekKey ? 'DeepSeek 已配置' : 'DeepSeek 未配置'],
      ['status-amap', !!settings.amapKey, settings.amapKey ? '高德服务已配置' : '高德服务未配置'],
      ['status-jsapi', jsApiEnabled(), jsApiUnavailable ? '交互地图不可用（已降级）' : (settings.jsApiKey && settings.jsApiSecret ? '交互地图已就绪' : '交互地图未启用')]
    ];
    chips.forEach(function (c) {
      var el = $(c[0]);
      el.className = 'status-pill ' + (c[1] ? 'on' : 'off');
      el.innerHTML = '<i></i>' + esc(c[2]);
    });
    var ph = $('interactive-placeholder');
    if (jsApiUnavailable) {
      ph.querySelector('p').textContent = '交互地图加载失败，已降级为静态地图';
      ph.querySelector('span').textContent = '本地 file:// 打开时高德 JS API 可能受限，或 JS API Key / 安全密钥配置有误；静态地图与其余工具不受影响';
    } else if (settings.jsApiKey && settings.jsApiSecret) {
      ph.querySelector('p').textContent = '交互地图已就绪';
      ph.querySelector('span').textContent = '发送地图相关指令后，这里会优先显示高德 JS API 2.0 交互地图';
    } else {
      ph.querySelector('p').textContent = '交互地图未启用';
      ph.querySelector('span').textContent = '在配置中填写「高德 Web 端 JS API Key + 安全密钥」后自动加载；之后会优先显示交互地图';
    }
  }
  function resetMapLoaders() {
    document.querySelectorAll('script[data-travel-amap]').forEach(function (s) { s.remove(); });
    try { delete window.AMap; } catch (e) { window.AMap = undefined; }
    try { delete window.subway; } catch (e) { window.subway = undefined; }
    mapInstance = null;
    mapOverlays = [];
    mapControlsReady = false;
    subwayInstance = null;
    jsApiUnavailable = false;
    amapLoader = { key: null, promise: null };
    subwayLoader = { key: null, promise: null };
    $('amap-container').innerHTML = '';
    $('subway-container').innerHTML = '';
    $('interactive-placeholder').hidden = false;
    $('subway-placeholder').hidden = false;
  }
  function saveSettingsFromForm(e) {
    e.preventDefault();
    var next = {
      deepseekKey: $('cfg-deepseek-key').value.trim(),
      deepseekBase: $('cfg-deepseek-base').value.trim() || DEFAULTS.deepseekBase,
      deepseekModel: $('cfg-deepseek-model').value.trim() || DEFAULTS.deepseekModel,
      amapKey: $('cfg-amap-key').value.trim(),
      jsApiKey: $('cfg-js-key').value.trim(),
      jsApiSecret: $('cfg-js-secret').value.trim()
    };
    var jsChanged = next.jsApiKey !== settings.jsApiKey || next.jsApiSecret !== settings.jsApiSecret;
    settings = next;
    persistSettings();
    if (jsChanged) resetMapLoaders();
    updateStatus();
    if (jsApiEnabled()) activateTab('interactive');
    closeSettings();
    toast('配置已保存到本机浏览器');
  }
  function clearSettings() {
    if (!window.confirm('确定清空全部配置？此操作只删除本机浏览器中的密钥。')) return;
    settings = Object.assign({}, DEFAULTS);
    try { localStorage.removeItem(SETTINGS_KEY); } catch (e) {}
    resetMapLoaders();
    fillSettingsForm();
    updateStatus();
    activateTab('static');
    toast('已清空本机配置');
  }
  function openSettings() { fillSettingsForm(); $('settings-modal').hidden = false; }
  function closeSettings() { $('settings-modal').hidden = true; }
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(THEME_KEY, theme); } catch (e) {}
    if (mapInstance) {
      try { mapInstance.setMapStyle(theme === 'dark' ? 'amap://styles/dark' : 'amap://styles/normal'); } catch (e) {}
    }
  }

  // ---------- trace ----------
  function addTrace(kind, title, summary, detail, status) {
    var item = { kind: kind, title: title, summary: summary, detail: detail || {}, status: status || 'info', time: nowLabel() };
    traces.push(item);
    renderTrace();
  }
  function renderTrace() {
    $('trace-count').textContent = String(traces.length);
    var list = $('trace-list');
    if (!traces.length) {
      list.innerHTML = '<div class="trace-empty">暂无调用记录。发送一条消息后，这里会逐步显示完整轨迹。</div>';
      return;
    }
    list.innerHTML = traces.map(function (t) {
      var detail = maskSecrets(t.detail);
      return '<div class="trace-item ' + esc(t.status) + '">' +
        '<div class="trace-card">' +
          '<div class="trace-top"><span class="trace-kind">' + esc(t.kind) + '</span>' +
            '<span class="trace-title">' + esc(t.title) + '</span>' +
            '<span class="trace-time">' + esc(t.time) + '</span></div>' +
          (t.summary ? '<div class="trace-summary">' + esc(t.summary) + '</div>' : '') +
          '<details class="trace-details"><summary>查看原始数据</summary><pre>' + esc(detail) + '</pre></details>' +
        '</div></div>';
    }).join('');
    list.scrollTop = list.scrollHeight;
  }

  // ---------- HTTP ----------
  function amapJsonp(url) {
    return new Promise(function (resolve, reject) {
      var cb = '__travelCb_' + Date.now() + '_' + (++jsonpSeq);
      var s = document.createElement('script');
      var timer = setTimeout(function () { cleanup(); reject(new Error('高德接口请求超时')); }, 15000);
      function cleanup() { clearTimeout(timer); delete window[cb]; if (s.parentNode) s.parentNode.removeChild(s); }
      window[cb] = function (data) { cleanup(); resolve(data); };
      s.onerror = function () { cleanup(); reject(new Error('高德接口加载失败')); };
      s.src = url + '&callback=' + cb;
      document.head.appendChild(s);
    });
  }
  async function amapRequest(path, params) {
    var qs = new URLSearchParams();
    Object.keys(params || {}).forEach(function (k) {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') qs.set(k, String(params[k]));
    });
    qs.set('key', settings.amapKey);
    qs.set('output', 'json');
    var url = 'https://restapi.amap.com' + path + '?' + qs.toString();
    var json;
    try {
      var res = await fetch(url, { mode: 'cors', cache: 'no-store' });
      json = await res.json();
    } catch (e) {
      json = await amapJsonp(url);
    }
    if (!json || json.status !== '1' || json.infocode !== '10000') {
      throw new Error((json && json.info ? json.info : '接口返回异常') + '（' + (json && json.infocode ? json.infocode : '未知错误') + '）');
    }
    return json;
  }
  async function amapRequestSafe(path, params) {
    var missing = requireAmapKey();
    if (missing) return missing;
    try { return ok(await amapRequest(path, params)); } catch (e) { return fail('高德接口调用失败：' + e.message); }
  }
  async function callDeepSeek(messages, signal) {
    var base = settings.deepseekBase.replace(/\/+$/, '');
    var url = base + DEEPSEEK_ENDPOINT;
    var res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + settings.deepseekKey },
      body: JSON.stringify({
        model: settings.deepseekModel,
        messages: messages,
        tools: TOOLS,
        tool_choice: 'auto',
        temperature: 0.2,
        max_tokens: 2048,
        stream: false
      }),
      signal: signal
    });
    var text = await res.text();
    var json;
    try { json = JSON.parse(text); } catch (e) { throw new Error('响应不是 JSON（HTTP ' + res.status + '）：' + text.slice(0, 160)); }
    if (!res.ok) throw new Error((json.error && json.error.message) || ('HTTP ' + res.status));
    if (!json.choices || !json.choices[0]) throw new Error('接口响应中没有 choices');
    return json;
  }

  // ---------- map rendering ----------
  function normalizeMapArgs(args) {
    var center = parsePair(args && args.center) || mapState.center;
    var markers = (args && Array.isArray(args.markers) ? args.markers : []).slice(0, 10).map(function (m) {
      var p = parsePair(m);
      return p ? { position: p, title: m.title || '', label: String(m.label || '').slice(0, 1) } : null;
    }).filter(Boolean);
    var paths = (args && Array.isArray(args.paths) ? args.paths : []).slice(0, 4).map(function (p) { return parsePath(p); }).filter(function (p) { return p.length > 1; });
    var labels = (args && Array.isArray(args.labels) ? args.labels : []).slice(0, 10).map(function (l) {
      var p = parsePair(l);
      return p ? { position: p, content: String(l.content || '').slice(0, 15) } : null;
    }).filter(Boolean);
    return { center: center, zoom: args && args.zoom ? clamp(args.zoom, 3, 19) : mapState.zoom, markers: markers, paths: paths, labels: labels };
  }
  function mergeMapState(n) {
    mapState.center = n.center;
    mapState.zoom = n.zoom;
    mapState.markers = n.markers;
    mapState.paths = n.paths;
    mapState.labels = n.labels;
  }
  function buildStaticUrl(state) {
    var p = new URLSearchParams();
    p.set('key', settings.amapKey);
    p.set('location', state.center[0].toFixed(6) + ',' + state.center[1].toFixed(6));
    p.set('zoom', String(clamp(state.zoom, 1, 17)));
    p.set('size', '900*520');
    p.set('scale', '2');
    if (state.markers.length) {
      p.set('markers', state.markers.map(function (m) {
        var label = m.label || m.title.slice(0, 1) || 'A';
        return 'mid,0x2563EB,' + label + ':' + m.position[0].toFixed(6) + ',' + m.position[1].toFixed(6);
      }).join('|'));
    }
    if (state.paths.length) {
      p.set('paths', state.paths.slice(0, 4).map(function (pts) {
        return '5,0x2563EB,0.9,,:' + pathToString(pts, 240);
      }).join('|'));
    }
    if (state.labels.length) {
      p.set('labels', state.labels.map(function (l) {
        return l.content + ',0,1,13,0xFFFFFF,0x2563EB:' + l.position[0].toFixed(6) + ',' + l.position[1].toFixed(6);
      }).join('|'));
    }
    return 'https://restapi.amap.com/v3/staticmap?' + p.toString();
  }
  function renderStaticMap(url, meta) {
    mapState.staticUrl = url;
    $('static-image').src = url;
    $('static-image').hidden = false;
    $('static-placeholder').hidden = true;
    $('static-link').href = url;
    $('static-link').hidden = false;
    $('static-meta').textContent = meta || '由高德 Web 服务静态地图接口生成';
  }
  function syncStaticFromState(meta) {
    if (!settings.amapKey) return;
    renderStaticMap(buildStaticUrl(mapState), meta);
  }
  function activateTab(name) {
    document.querySelectorAll('.tab').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === name); });
    ['static', 'interactive', 'subway', 'trace'].forEach(function (n) {
      var panel = $('panel-' + n);
      panel.hidden = n !== name;
      panel.classList.toggle('active', n === name);
    });
    $('open-image').hidden = name !== 'static' || !mapState.staticUrl;
  }
  function markJsApiUnavailable() {
    jsApiUnavailable = true;
    updateStatus();
    $('interactive-placeholder').hidden = false;
  }

  function loadAMap() {
    if (jsApiUnavailable) return Promise.reject(new Error('交互地图此前加载失败，请重新保存配置后重试'));
    if (!settings.jsApiKey || !settings.jsApiSecret) return Promise.reject(new Error('未配置 JS API Key 或安全密钥'));
    if (window.AMap && amapLoader.key === settings.jsApiKey) return Promise.resolve(window.AMap);
    if (amapLoader.promise && amapLoader.key === settings.jsApiKey) return amapLoader.promise;
    document.querySelectorAll('script[data-travel-amap]').forEach(function (s) { s.remove(); });
    try { delete window.AMap; } catch (e) { window.AMap = undefined; }
    mapInstance = null;
    mapOverlays = [];
    mapControlsReady = false;
    window._AMapSecurityConfig = { securityJsCode: settings.jsApiSecret };
    amapLoader.key = settings.jsApiKey;
    amapLoader.promise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.dataset.travelAmap = '1';
      s.src = 'https://webapi.amap.com/maps?v=2.0&key=' + encodeURIComponent(settings.jsApiKey) +
        '&plugin=AMap.Scale,AMap.ToolBar';
      s.onload = function () {
        if (window.AMap) resolve(window.AMap);
        else { markJsApiUnavailable(); reject(new Error('JS API 未初始化')); }
      };
      s.onerror = function () {
        markJsApiUnavailable();
        reject(new Error('高德 JS API 脚本加载失败，请检查 Key 与安全密钥，或改用静态地图'));
      };
      document.head.appendChild(s);
    });
    return amapLoader.promise;
  }
  function raf(fn) {
    if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(fn);
    else setTimeout(fn, 16);
  }
  function waitForContainer(el, timeoutMs) {
    return new Promise(function (resolve) {
      var start = Date.now();
      (function tick() {
        if (el && el.clientWidth > 0 && el.clientHeight > 0) return resolve(true);
        if (Date.now() - start > (timeoutMs || 2500)) return resolve(false);
        raf(tick);
      })();
    });
  }
  function attachMapControls(AMap, map) {
    if (mapControlsReady) return;
    mapControlsReady = true;
    var missing = [];
    if (!AMap.Scale) missing.push('AMap.Scale');
    if (!AMap.ToolBar) missing.push('AMap.ToolBar');
    try { if (AMap.Scale) map.addControl(new AMap.Scale({ position: 'LB' })); } catch (e) {}
    try { if (AMap.ToolBar) map.addControl(new AMap.ToolBar({ position: 'RT' })); } catch (e) {}
    if (!missing.length || typeof AMap.plugin !== 'function') return;
    try {
      AMap.plugin(missing, function () {
        if (missing.indexOf('AMap.Scale') >= 0 && AMap.Scale) {
          try { map.addControl(new AMap.Scale({ position: 'LB' })); } catch (e) {}
        }
        if (missing.indexOf('AMap.ToolBar') >= 0 && AMap.ToolBar) {
          try { map.addControl(new AMap.ToolBar({ position: 'RT' })); } catch (e) {}
        }
      });
    } catch (e) {}
  }
  function ensureMap(AMap) {
    if (mapInstance) return mapInstance;
    var container = $('amap-container');
    if (!container || !container.clientWidth || !container.clientHeight) {
      throw new Error('地图容器尚未可见，请稍后重试');
    }
    var is3D = mapState.viewMode === '3D';
    mapInstance = new AMap.Map('amap-container', {
      center: mapState.center,
      zoom: mapState.zoom,
      viewMode: is3D ? '3D' : '2D',
      pitch: is3D ? 55 : 0,
      rotateEnable: is3D,
      pitchEnable: is3D,
      dragEnable: true,
      zoomEnable: true,
      scrollWheel: true,
      doubleClickZoom: true,
      keyboardEnable: true,
      jogEnable: true,
      animateEnable: true,
      resizeEnable: true,
      mapStyle: document.documentElement.dataset.theme === 'dark' ? 'amap://styles/dark' : 'amap://styles/normal'
    });
    attachMapControls(AMap, mapInstance);
    mapInstance.on('click', function (ev) {
      var lng = ev.lnglat.getLng(), lat = ev.lnglat.getLat();
      var info = new AMap.InfoWindow({ content: '<div style="padding:4px 8px;font-size:12px">' + lng.toFixed(6) + ', ' + lat.toFixed(6) + '</div>', offset: new AMap.Pixel(0, -28) });
      info.open(mapInstance, [lng, lat]);
    });
    return mapInstance;
  }
  function setViewMode(mode) {
    mapState.viewMode = mode === '3D' ? '3D' : '2D';
    document.querySelectorAll('.seg').forEach(function (b) { b.classList.toggle('active', b.dataset.view === mapState.viewMode); });
    if (!mapInstance) return;
    try {
      mapInstance.setViewMode(mapState.viewMode);
      mapInstance.setPitch(mapState.viewMode === '3D' ? 55 : 0);
      if (typeof mapInstance.setRotateEnable === 'function') mapInstance.setRotateEnable(mapState.viewMode === '3D');
    } catch (e) {}
  }
  async function renderInteractive(args, opts) {
    opts = opts || {};
    var AMap = await loadAMap();
    // 面板可见后再初始化地图，避免容器尺寸为 0
    activateTab('interactive');
    var visible = await waitForContainer($('amap-container'));
    if (!visible) throw new Error('交互地图面板不可见，无法初始化');
    var n = normalizeMapArgs(args);
    if (args && args.viewMode) mapState.viewMode = args.viewMode === '3D' ? '3D' : '2D';
    mergeMapState(n);
    var map = ensureMap(AMap);
    try { map.resize(); } catch (e) {}
    mapOverlays.forEach(function (o) { map.remove(o); });
    mapOverlays = [];
    n.markers.forEach(function (m) {
      var marker = new AMap.Marker({
        position: m.position,
        title: m.title,
        label: m.label ? { content: m.label, direction: 'top' } : undefined
      });
      if (m.title) {
        marker.on('click', function () {
          var info = new AMap.InfoWindow({ content: '<div style="padding:4px 8px;font-size:12px">' + esc(m.title) + '</div>', offset: new AMap.Pixel(0, -30) });
          info.open(map, m.position);
        });
      }
      map.add(marker);
      mapOverlays.push(marker);
    });
    n.paths.forEach(function (pts) {
      var line = new AMap.Polyline({
        path: pts, strokeColor: '#2563EB', strokeWeight: 6, strokeOpacity: 0.85, lineJoin: 'round'
      });
      map.add(line);
      mapOverlays.push(line);
    });
    if (AMap.Text) {
      n.labels.forEach(function (l) {
        var text = new AMap.Text({ position: l.position, text: l.content, anchor: 'bottom-center', style: { 'font-size': '12px' } });
        map.add(text);
        mapOverlays.push(text);
      });
    }
    map.setCenter(n.center);
    map.setZoom(n.zoom);
    setViewMode(mapState.viewMode);
    $('interactive-placeholder').hidden = true;
    if (mapOverlays.length && opts.fitView !== false) {
      try { map.setFitView(mapOverlays, false, [45, 45, 45, 45]); } catch (e) {}
    }
    $('map-note').textContent = 'IP 定位按钮使用高德 Web 服务；地图来自 JS API 2.0';
    return { center: n.center, zoom: n.zoom, markers: n.markers.length, paths: n.paths.length, viewMode: mapState.viewMode };
  }
  function loadSubwayApi() {
    if (!settings.jsApiKey) return Promise.reject(new Error('未配置 JS API Key'));
    if (window.subway && subwayLoader.key === settings.jsApiKey) return Promise.resolve(window.subway);
    if (subwayLoader.promise && subwayLoader.key === settings.jsApiKey) return subwayLoader.promise;
    document.querySelectorAll('script[data-travel-subway]').forEach(function (s) { s.remove(); });
    try { delete window.subway; } catch (e) { window.subway = undefined; }
    subwayLoader.key = settings.jsApiKey;
    subwayLoader.promise = new Promise(function (resolve, reject) {
      var cb = '__travelSubwayReady';
      var timer = setTimeout(function () { reject(new Error('地铁图脚本加载超时')); }, 15000);
      window[cb] = function () { clearTimeout(timer); resolve(window.subway); };
      var s = document.createElement('script');
      s.dataset.travelSubway = '1';
      s.src = 'https://webapi.amap.com/subway?v=1.0&key=' + encodeURIComponent(settings.jsApiKey) + '&callback=' + cb;
      s.onerror = function () { clearTimeout(timer); reject(new Error('地铁图脚本加载失败，请检查 JS API Key')); };
      document.head.appendChild(s);
    });
    return subwayLoader.promise;
  }
  function resolveAdcode(city, adcode) {
    if (adcode && /^\d+$/.test(String(adcode))) return Number(adcode);
    var key = String(city || '').replace(/市$/, '').trim();
    if (SUBWAY_CITIES[key]) return SUBWAY_CITIES[key];
    var found = Object.keys(SUBWAY_CITIES).filter(function (k) { return key && (key.indexOf(k) >= 0 || k.indexOf(key) >= 0); });
    return found.length ? SUBWAY_CITIES[found[0]] : null;
  }
  function waitSubwayComplete(instance) {
    return new Promise(function (resolve) {
      if (!instance) return resolve(false);
      var settled = false;
      var timer = setTimeout(function () { finish(false); }, 5000);
      function finish(okValue) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(okValue);
      }
      try {
        if (instance.event && typeof instance.event.on === 'function') {
          instance.event.on('subway.complete', function () { finish(true); });
        } else if (typeof instance.on === 'function') {
          instance.on('complete', function () { finish(true); });
        } else {
          finish(false);
        }
      } catch (e) { finish(false); }
    });
  }
  async function renderSubway(city, adcode) {
    var code = resolveAdcode(city, adcode);
    if (!code) throw new Error('未能识别该城市的地铁图代码，请在右侧下拉框中手动选择城市');
    if (!settings.jsApiKey) throw new Error('未配置高德 Web 端 JS API Key');
    var subway = await loadSubwayApi();
    if (typeof subway !== 'function') throw new Error('地铁图脚本未就绪（全局 subway 不可用）');
    activateTab('subway');
    var container = $('subway-container');
    var visible = await waitForContainer(container);
    if (!visible) throw new Error('地铁图面板不可见，无法初始化');
    if (subwayInstance && typeof subwayInstance.destroy === 'function') {
      try { subwayInstance.destroy(); } catch (e) {}
    }
    subwayInstance = null;
    container.innerHTML = '';
    subwayInstance = subway('subway-container', { adcode: code });
    $('subway-placeholder').hidden = true;
    $('subway-city').value = String(code);
    var loaded = await waitSubwayComplete(subwayInstance);
    return { city: city || '未知', adcode: code, complete: loaded };
  }

  // ---------- tools ----------
  function collectPolylines(node, out, depth) {
    if (!node || depth > 8 || out.length > 4) return;
    if (typeof node === 'string' && node.indexOf(',') > 0 && node.indexOf(';') > 0) { out.push(node); return; }
    if (Array.isArray(node)) { node.forEach(function (x) { collectPolylines(x, out, depth + 1); }); return; }
    if (typeof node === 'object') {
      Object.keys(node).forEach(function (k) {
        if (k === 'polyline' || k === 'polyline_list') collectPolylines(node[k], out, depth + 1);
      });
    }
  }
  function poisSummary(pois) {
    return pois.slice(0, 10).map(function (p) {
      return { name: p.name, address: p.address || '', location: p.location, tel: p.tel || '', type: p.type || '' };
    });
  }
  function applySpatialResult(args, paths, markers, meta) {
    var n = normalizeMapArgs({
      center: args && args.center ? args.center : (markers[0] ? markers[0].position : null),
      zoom: (args && args.zoom) || 14,
      markers: markers,
      paths: paths || []
    });
    mergeMapState(n);
    if (!jsApiEnabled()) {
      syncStaticFromState(meta);
      activateTab('static');
      return Promise.resolve(null);
    }
    return renderInteractive({ center: n.center.join(','), zoom: n.zoom, markers: markers, paths: paths || [] }, { fitView: true })
      .catch(function (e) {
        toast('交互地图加载失败，已降级为静态地图：' + e.message, true);
        syncStaticFromState(meta);
        activateTab('static');
        return null;
      });
  }

  async function executeTool(name, args) {
    args = args || {};
    switch (name) {
      case 'ip_locate': {
        var r = await amapRequestSafe('/v3/ip', { ip: args.ip || '' });
        if (!r.ok) return r;
        var d = r.data;
        var center = parsePair(d.location);
        if (!center && d.rectangle) {
          var box = String(d.rectangle).split(';').map(parsePair).filter(Boolean);
          if (box.length === 2) center = [(box[0][0] + box[1][0]) / 2, (box[0][1] + box[1][1]) / 2];
        }
        var summary = [d.province, d.city].filter(Boolean).join('') + '（IP 归属，非精确 GPS 位置）';
        if (center) applySpatialResult({ center: center.join(','), zoom: 11 }, [], [{ position: center, title: 'IP 归属地：' + summary, label: '定' }], 'IP 归属地 · 地图展示');
        return ok(d, summary, { province: d.province, city: d.city, adcode: d.adcode, rectangle: d.rectangle, approximateCenter: center });
      }
      case 'geocode': {
        var r1 = await amapRequestSafe('/v3/geocode/geo', { address: args.address, city: args.city || '' });
        if (!r1.ok) return r1;
        var g = r1.data.geocodes && r1.data.geocodes[0];
        if (!g) return fail('地理编码没有返回匹配结果');
        var gp = parsePair(g.location);
        if (gp) applySpatialResult({ center: gp.join(','), zoom: 15 }, [], [{ position: gp, title: g.formatted_address || args.address, label: '址' }], '地理编码结果 · 地图展示');
        return ok(g, (g.formatted_address || args.address) + ' → ' + g.location, {
          formatted_address: g.formatted_address, location: g.location,
          adcode: g.adcode, citycode: g.citycode, level: g.level
        });
      }
      case 'reverse_geocode': {
        var r2 = await amapRequestSafe('/v3/geocode/regeo', { location: args.location, radius: args.radius || 300, extensions: 'all' });
        if (!r2.ok) return r2;
        var rg = r2.data.regeocode || {};
        var ac = rg.addressComponent || {};
        var nearby = (rg.pois || []).slice(0, 5).map(function (p) { return p.name; });
        var rp = parsePair(args.location);
        if (rp) applySpatialResult({ center: rp.join(','), zoom: 16 }, [], [{ position: rp, title: rg.formatted_address || '逆地理编码位置', label: '址' }], '逆地理编码结果 · 地图展示');
        return ok(rg, rg.formatted_address || '逆地理编码完成', {
          formatted_address: rg.formatted_address,
          province: ac.province, city: ac.city, district: ac.district,
          township: ac.township, adcode: ac.adcode, nearbyPOIs: nearby
        });
      }
      case 'search_places': {
        var r3 = await amapRequestSafe('/v3/place/text', {
          keywords: args.keywords, city: args.city || '', page: args.page || 1,
          offset: clamp(args.pageSize || 10, 1, 25), extensions: 'base'
        });
        if (!r3.ok) return r3;
        var pois = r3.data.pois || [];
        if (!pois.length) return fail('未搜索到相关地点，请调整关键字或城市');
        var markers = pois.slice(0, 10).map(function (p, i) {
          var pos = parsePair(p.location);
          return pos ? { position: pos, title: p.name, label: String(i + 1) } : null;
        }).filter(Boolean);
        applySpatialResult({ center: markers[0] && markers[0].position.join(','), zoom: 13 }, [], markers, '搜索结果点位 · 高德静态地图');
        return ok(r3.data, '找到 ' + pois.length + ' 个地点（本页），已在地图标注', poisSummary(pois));
      }
      case 'search_nearby': {
        var center = parsePair(args.location);
        if (!center) return fail('location 参数格式错误，应为「经度,纬度」');
        var r4 = await amapRequestSafe('/v3/place/around', {
          location: center.join(','), keywords: args.keywords || '', radius: clamp(args.radius || 1000, 1, 50000),
          page: args.page || 1, offset: clamp(args.pageSize || 10, 1, 25), extensions: 'base'
        });
        if (!r4.ok) return r4;
        var pois2 = r4.data.pois || [];
        if (!pois2.length) return fail('周边没有搜索到相关 POI');
        var markers2 = pois2.slice(0, 10).map(function (p, i) {
          var pos = parsePair(p.location);
          return pos ? { position: pos, title: p.name, label: String(i + 1) } : null;
        }).filter(Boolean);
        applySpatialResult({ center: center.join(','), zoom: 14 }, [], markers2, '周边搜索结果 · 高德静态地图');
        return ok(r4.data, '周边找到 ' + pois2.length + ' 个地点（本页），已在地图标注', poisSummary(pois2));
      }
      case 'plan_route': {
        var origin = parsePair(args.origin), dest = parsePair(args.destination);
        if (!origin || !dest) return fail('起点或终点坐标格式错误，应为「经度,纬度」');
        var mode = args.mode || 'driving';
        var pathMap = { driving: '/v3/direction/driving', walking: '/v3/direction/walking', transit: '/v3/direction/transit/integrated', bicycling: '/v3/direction/bicycling' };
        if (!pathMap[mode]) return fail('不支持的出行方式：' + mode);
        var params = { origin: origin.join(','), destination: dest.join(',') };
        if (mode === 'transit') { params.city = args.city || ''; params.cityd = args.cityd || args.city || ''; }
        var r5 = await amapRequestSafe(pathMap[mode], params);
        if (!r5.ok) return r5;
        var route = r5.data.route || {};
        var lines = [], distance = '', duration = '', extra = {};
        if (mode === 'transit') {
          var t = route.transits && route.transits[0];
          if (!t) return fail('没有返回公交路线方案');
          duration = t.duration || ''; distance = t.distance || '';
          extra = { cost: t.cost, transits: t.transit_desc, walkingDistance: t.walking_distance };
          (t.segments || []).forEach(function (seg) { collectPolylines(seg, lines, 0); });
        } else {
          var p0 = route.paths && route.paths[0];
          if (!p0) return fail('没有返回路线方案');
          distance = p0.distance || ''; duration = p0.duration || '';
          extra = { tolls: p0.tolls, trafficLights: p0.traffic_lights };
          (p0.steps || []).forEach(function (step) { if (step.polyline) lines.push(step.polyline); });
        }
        var polylines = lines.slice(0, 4).map(function (l) { return pathToString(parsePath(l), 300); }).filter(Boolean);
        var markers3 = [
          { position: origin, title: '起点', label: '起' },
          { position: dest, title: '终点', label: '终' }
        ];
        var modeName = { driving: '驾车', walking: '步行', transit: '公交地铁', bicycling: '骑行' }[mode];
        applySpatialResult({ center: origin.join(','), zoom: 13 }, polylines, markers3, '路线规划结果 · 高德静态地图');
        return ok(r5.data, modeName + '路线：距离 ' + (distance || '未提供') + ' 米，耗时 ' + (duration || '未提供') + ' 秒', {
          mode: modeName, distance: distance, duration: duration, extra: extra,
          polylineCount: polylines.length,
          note: '距离与时长均来自高德路径规划接口，未估算'
        });
      }
      case 'get_weather': {
        var r6 = await amapRequestSafe('/v3/weather/weatherInfo', { city: args.city, extensions: 'base' });
        if (!r6.ok) return r6;
        var r7 = await amapRequestSafe('/v3/weather/weatherInfo', { city: args.city, extensions: 'all' });
        if (!r7.ok) return r7;
        var live = (r6.data.lives || [])[0] || {};
        var forecast = (r7.data.forecasts || [])[0] || {};
        var casts = (forecast.casts || []).slice(0, 4).map(function (c) {
          return { date: c.date, dayweather: c.dayweather, nightweather: c.nightweather, daytemp: c.daytemp, nighttemp: c.nighttemp, wind: c.daywind + ' ' + c.daypower };
        });
        var wd = [live.city, live.weather, live.temperature + '℃'].filter(Boolean).join(' · ');
        return ok({ lives: r6.data.lives, forecasts: r7.data.forecasts }, wd || '天气查询完成', {
          city: live.city || forecast.city, live: live, forecast: casts,
          reportTime: live.report_time || forecast.reporttime, note: '全部来自高德天气查询接口'
        });
      }
      case 'show_static_map': {
        var n = normalizeMapArgs(args);
        mergeMapState(n);
        // 配置了 JS API 时优先交互地图，静态地图只在失败时兜底
        if (jsApiEnabled()) {
          try {
            var mi = await renderInteractive(args, { fitView: args.fitView !== false });
            $('map-note').textContent = 'JS API 2.0 交互地图 · 静态地图已作为兜底';
            return ok({ center: n.center, zoom: n.zoom, renderer: 'jsapi2' }, '交互地图已显示（JS API 2.0）', mi);
          } catch (e) {
            if (!settings.amapKey) return fail('交互地图加载失败，且未配置高德 Web 服务 Key，无法降级为静态地图：' + e.message);
          }
        }
        if (!settings.amapKey) return requireAmapKey();
        var url = buildStaticUrl(n);
        renderStaticMap(url, '高德静态地图 · ' + new Date().toLocaleString('zh-CN'));
        activateTab('static');
        return ok({ url: url.replace(settings.amapKey, '***'), center: n.center, zoom: n.zoom }, '静态地图已生成', {
          center: n.center.join(','), zoom: n.zoom, markers: n.markers.length, paths: n.paths.length,
          displayedTab: 'static'
        });
      }
      case 'show_interactive_map': {
        var miss = requireJsApi();
        if (miss) return miss;
        activateTab('interactive');
        try {
          var info = await renderInteractive(args, { fitView: args.fitView !== false });
          return ok(info, '交互地图已显示（' + info.viewMode + '），标注 ' + info.markers + ' 个，路径 ' + info.paths + ' 条', info);
        } catch (e) {
          if (settings.amapKey) {
            try { mergeMapState(normalizeMapArgs(args)); } catch (e2) {}
            syncStaticFromState('交互地图失败 · 静态地图兜底');
            activateTab('static');
          }
          return fail('交互地图加载失败：' + e.message + (settings.amapKey ? '（已显示静态地图兜底）' : ''));
        }
      }
      case 'show_subway_map': {
        if (!settings.jsApiKey) return fail('未配置高德 Web 端 JS API Key，无法显示地铁图');
        activateTab('subway');
        try {
          var info2 = await renderSubway(args.city, args.adcode || $('subway-city').value);
          return ok(info2, '已显示 ' + (args.city || info2.adcode) + ' 地铁图（高德地铁图 JS API）', info2);
        } catch (e) {
          return fail('地铁图加载失败：' + e.message);
        }
      }
      default:
        return fail('未知工具：' + name + '，请只调用已声明的工具');
    }
  }

  // ---------- chat ----------
  function resetChat() {
    chatHistory = [];
    $('chat-log').innerHTML =
      '<div class="welcome-card">' +
        '<div class="welcome-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11Z" /><circle cx="12" cy="10" r="2.5" /></svg></div>' +
        '<h3>你好，我是出行小助手</h3>' +
        '<p>我会通过工具获取真实数据来回答位置、天气、搜索、路线和地图问题。实时信息一律来自接口返回结果，不会编造。</p>' +
        '<p class="welcome-tip">首次使用请先点击右上角「配置密钥」，填写 DeepSeek Key 与高德 Key。</p>' +
      '</div>';
  }
  function addMessage(role, text, opts) {
    opts = opts || {};
    var wrap = document.createElement('div');
    wrap.className = 'message ' + role;
    var avatar = document.createElement('div');
    avatar.className = 'msg-avatar';
    avatar.textContent = role === 'user' ? '我' : 'AI';
    var main = document.createElement('div');
    main.className = 'msg-main';
    var bubble = document.createElement('div');
    bubble.className = 'msg-bubble' + (opts.note ? ' note-bubble' : '');
    bubble.innerHTML = opts.typing ? '<div class="typing"><i></i><i></i><i></i></div>' : formatText(text);
    var meta = document.createElement('div');
    meta.className = 'msg-meta';
    main.appendChild(bubble);
    main.appendChild(meta);
    wrap.appendChild(avatar);
    wrap.appendChild(main);
    $('chat-log').appendChild(wrap);
    $('chat-log').scrollTop = $('chat-log').scrollHeight;
    return { wrap: wrap, bubble: bubble, meta: meta };
  }
  function setMessage(obj, text, note) {
    obj.bubble.className = 'msg-bubble' + (note ? ' note-bubble' : '');
    obj.bubble.innerHTML = formatText(text);
  }
  function addToolChip(msgObj, name) {
    var chip = document.createElement('span');
    chip.className = 'tool-chip';
    chip.innerHTML = '<span class="spin"></span>' + esc(name);
    msgObj.meta.appendChild(chip);
    return chip;
  }
  function finishToolChip(chip, success) {
    chip.className = 'tool-chip' + (success ? '' : ' failed');
    chip.innerHTML = (success ? '✓ ' : '✕ ') + chip.textContent.replace(/^[\s✓✕]*/, '');
    var spin = chip.querySelector('.spin');
    if (spin) spin.remove();
  }
  function setBusy(value) {
    busy = value;
    $('send-btn').disabled = value;
    $('stop-btn').hidden = !value;
    $('agent-state').textContent = value ? '正在调用工具…' : '待命中';
    document.querySelector('.dot').className = 'dot ' + (value ? 'dot-accent busy' : 'dot-accent');
  }
  async function runAgent(text) {
    if (busy) return;
    if (!settings.deepseekKey) { openSettings(); toast('请先配置 DeepSeek Key', true); return; }
    setBusy(true);
    currentController = new AbortController();
    addMessage('user', text);
    chatHistory.push({ role: 'user', content: text });
    var working = addMessage('assistant', '', { typing: true });
    addTrace('REQUEST', '请求 DeepSeek', '模型 ' + settings.deepseekModel + '，上下文 ' + (chatHistory.length) + ' 条', {
      model: settings.deepseekModel, messageCount: chatHistory.length, tools: TOOLS.map(function (t) { return t.function.name; })
    }, 'info');
    try {
      var finished = false;
      for (var round = 0; round < MAX_AGENT_ROUNDS; round++) {
        var resp = await callDeepSeek([{ role: 'system', content: SYSTEM_PROMPT }].concat(chatHistory), currentController.signal);
        var msg = resp.choices[0].message || {};
        var calls = msg.tool_calls || [];
        if (calls.length) {
          chatHistory.push({ role: 'assistant', content: msg.content || null, tool_calls: calls });
          for (var i = 0; i < calls.length; i++) {
            if (currentController.signal.aborted) throw new DOMException('已停止', 'AbortError');
            var tc = calls[i];
            var fn = (tc.function && tc.function.name) || 'unknown';
            var rawArgs = (tc.function && tc.function.arguments) || '{}';
            var args = null;
            try { args = JSON.parse(rawArgs); } catch (e) { args = null; }
            addTrace('TOOL', '模型调用工具：' + fn, fn + '(' + maskSecrets(rawArgs).slice(0, 240) + ')', {
              id: tc.id, name: fn, arguments: args === null ? rawArgs : args, round: round + 1
            }, 'info');
            var chip = addToolChip(working, fn);
            var result;
            if (args === null) result = fail('工具参数不是合法 JSON，请重新构造参数');
            else {
              try { result = await executeTool(fn, args); }
              catch (e) { result = fail('工具执行异常：' + e.message); }
            }
            finishToolChip(chip, result.ok);
            addTrace(result.ok ? 'RESULT' : 'ERROR', '工具返回：' + fn, result.summary, result.data, result.ok ? 'ok' : 'error');
            chatHistory.push({
              role: 'tool', tool_call_id: tc.id,
              content: compact({ success: result.ok, summary: result.summary, data: result.modelData })
            });
          }
          continue;
        }
        var answer = msg.content || '（模型未返回文本内容）';
        setMessage(working, answer);
        chatHistory.push({ role: 'assistant', content: answer });
        addTrace('ANSWER', '最终回答', answer.slice(0, 160), { content: answer, usage: resp.usage }, 'ok');
        finished = true;
        break;
      }
      if (!finished) {
        setMessage(working, '已达到最大工具调用轮数（' + MAX_AGENT_ROUNDS + '），本轮已停止。请简化问题后重试。', true);
        addTrace('ERROR', '达到最大调用轮数', '已停止继续调用工具', {}, 'error');
      }
    } catch (e) {
      if (e && e.name === 'AbortError') {
        setMessage(working, '已停止生成。', true);
        addTrace('ERROR', '用户中断', '请求已取消', {}, 'error');
      } else {
        var message = e && e.message ? e.message : String(e);
        setMessage(working, '请求失败：' + message + '\n\n请检查网络、DeepSeek Key 与模型名称后重试。', true);
        addTrace('ERROR', '请求失败', message, { error: message }, 'error');
        toast(message, true);
      }
    } finally {
      setBusy(false);
      currentController = null;
      $('chat-input').focus();
    }
  }

  // ---------- events ----------
  function bindEvents() {
    $('settings-btn').addEventListener('click', openSettings);
    $('settings-close').addEventListener('click', closeSettings);
    $('settings-cancel').addEventListener('click', closeSettings);
    $('settings-form').addEventListener('submit', saveSettingsFromForm);
    $('settings-clear').addEventListener('click', clearSettings);
    $('settings-modal').addEventListener('click', function (e) { if (e.target === $('settings-modal')) closeSettings(); });
    document.querySelectorAll('.reveal').forEach(function (b) {
      b.addEventListener('click', function () {
        var input = $(b.dataset.for);
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        b.textContent = show ? '隐藏' : '显示';
      });
    });
    $('theme-toggle').addEventListener('click', function () {
      applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    });
    $('clear-chat').addEventListener('click', function () {
      if (busy) return;
      resetChat();
      toast('对话已清空');
    });
    $('chat-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var text = $('chat-input').value.trim();
      if (!text || busy) return;
      $('chat-input').value = '';
      runAgent(text);
    });
    $('chat-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        $('chat-form').requestSubmit();
      }
    });
    $('stop-btn').addEventListener('click', function () { if (currentController) currentController.abort(); });
    document.querySelectorAll('#quick-row .chip').forEach(function (b) {
      b.addEventListener('click', function () {
        if (busy) return;
        $('chat-input').value = b.dataset.q;
        $('chat-form').requestSubmit();
      });
    });
    document.querySelectorAll('.tab').forEach(function (b) {
      b.addEventListener('click', function () { activateTab(b.dataset.tab); });
    });
    $('clear-trace').addEventListener('click', function () { traces = []; renderTrace(); });
    $('open-image').addEventListener('click', function () {
      if (mapState.staticUrl) window.open(mapState.staticUrl, '_blank', 'noopener');
    });
    document.querySelectorAll('.seg').forEach(function (b) {
      b.addEventListener('click', function () {
        setViewMode(b.dataset.view);
        mapState.viewMode = b.dataset.view;
      });
    });
    $('map-fit').addEventListener('click', function () {
      if (!mapInstance || !mapOverlays.length) { toast('当前没有可适应的覆盖物'); return; }
      try { mapInstance.setFitView(mapOverlays, false, [45, 45, 45, 45]); } catch (e) { toast(e.message, true); }
    });
    window.addEventListener('resize', function () {
      if (!mapInstance) return;
      try { mapInstance.resize(); } catch (e) {}
    });
    $('map-locate').addEventListener('click', async function () {
      if (!settings.amapKey) { toast('请先配置高德 Web 服务 Key', true); return; }
      try {
        var d = await amapRequest('/v3/ip', {});
        var center = parsePair(d.location);
        if (!center && d.rectangle) {
          var box = String(d.rectangle).split(';').map(parsePair).filter(Boolean);
          if (box.length === 2) center = [(box[0][0] + box[1][0]) / 2, (box[0][1] + box[1][1]) / 2];
        }
        if (!center) { toast('IP 定位未返回坐标'); return; }
        var label = [d.province, d.city].filter(Boolean).join('') || '未知';
        var markers = [{ position: center, title: 'IP 大致位置：' + label, label: '定' }];
        await applySpatialResult({ center: center.join(','), zoom: 12 }, [], markers, '我的位置（IP 归属）· 地图展示');
        toast('已按 IP 归属定位到 ' + label + '（非精确 GPS）');
      } catch (e) { toast('定位失败：' + e.message, true); }
    });
    var citySelect = $('subway-city');
    Object.keys(SUBWAY_CITIES).forEach(function (name) {
      var opt = document.createElement('option');
      opt.value = String(SUBWAY_CITIES[name]);
      opt.textContent = name;
      citySelect.appendChild(opt);
    });
    citySelect.value = '1100';
    $('subway-load').addEventListener('click', async function () {
      if (!settings.jsApiKey) { toast('请先配置高德 JS API Key', true); return; }
      try { await renderSubway('', citySelect.value); activateTab('subway'); }
      catch (e) { toast('地铁图加载失败：' + e.message, true); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('settings-modal').hidden) closeSettings();
    });
  }

  // ---------- init ----------
  loadSettings();
  fillSettingsForm();
  updateStatus();
  bindEvents();
  renderTrace();
  // 配置了 JS API 时默认展示交互地图，静态地图作为兜底
  if (jsApiEnabled()) activateTab('interactive');
})();
