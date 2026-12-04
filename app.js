'use strict';

/* ==================== 1. 常量与状态 ==================== */
const SETTINGS_KEY = 'tripAgent.settings.v1';
const HISTORY_KEY = 'tripAgent.history.v1';
const MAX_ROUNDS = 5;

const DEFAULT_SETTINGS = {
  deepseekKey: '',
  deepseekBase: 'https://api.deepseek.com',
  model: 'deepseek-flash',
  amapWebKey: '',
  amapJsKey: '',
  securityJsCode: '',
  theme: 'light',
  bgColor: '#f5f7fb'
};

const COURSE_KEYS = {
  deepseekKey: '',
  deepseekBase: 'https://api.deepseek.com',
  model: 'deepseek-flash',
  amapWebKey: '',
  amapJsKey: '',
  securityJsCode: ''
};

const SYSTEM_PROMPT = `你是「出行小助手」，一个只依据真实工具数据回答的出行智能体。

【硬性规则】
1. 坐标、距离、时长、天气、POI、路线等实时信息必须来自工具返回值，禁止编造、估算或凭记忆填写。工具失败时如实说明并给出可操作建议。
2. 涉及地点/位置/路线/天气/地图的请求，必须先调用相应工具再回答；不要只凭常识回答实时信息。
3. 用户只给地点名称时，先用 geocode_address 得到「经度,纬度」再调用其他工具。所有坐标统一使用「经度,纬度」格式。
4. 把结果画到地图：已配置 JS API 时优先 show_interactive_map；未配置或失败时用 show_static_map。地铁用 show_subway_map。
5. 按距离推荐出行方式：小于 1.5 km 建议步行；1.5–8 km 建议骑行或公交；8–25 km 建议公交/地铁或驾车；大于 25 km 优先驾车/高铁（无高铁工具时说明需自行查询）。最终以工具返回的距离和时长为准，并说明道路拥堵会变化。
6. 回答用简体中文 Markdown：用 ## 小标题、列表、表格，并用 **加粗** 突出关键数据；语气简洁友好；结尾可给出一条下一步建议。
7. 每次只调用必要的工具，避免重复调用同一工具；一轮内可调用多个工具。
8. 不要输出工具原始 JSON，不要编造高德不存在的接口或字段。`;

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'ip_locate',
      description: '获取当前网络 IP 对应的省份、城市、adcode 和大致中心坐标。用户未说明所在位置时使用。',
      parameters: { type: 'object', properties: {}, required: [] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'geocode_address',
      description: '把地址或地点名称解析成经纬度坐标。返回 location 字符串「经度,纬度」和 adcode。',
      parameters: {
        type: 'object',
        properties: {
          address: { type: 'string', description: '地址或地点名称' },
          city: { type: 'string', description: '可选：限定城市以提高准确率' }
        },
        required: ['address']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'reverse_geocode',
      description: '把经纬度坐标反向解析成详细地址，并可返回附近地点。',
      parameters: {
        type: 'object',
        properties: { location: { type: 'string', description: '坐标字符串「经度,纬度」' } },
        required: ['location']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_places',
      description: '按关键词搜索城市内的地点 POI，返回名称、地址、坐标和类别。',
      parameters: {
        type: 'object',
        properties: {
          keywords: { type: 'string', description: '搜索关键词，如「咖啡馆」「故宫」' },
          city: { type: 'string', description: '可选：城市名称或 adcode' }
        },
        required: ['keywords']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_nearby',
      description: '搜索某个坐标周边的地点 POI。',
      parameters: {
        type: 'object',
        properties: {
          location: { type: 'string', description: '中心点坐标「经度,纬度」' },
          keywords: { type: 'string', description: '可选：分类关键词，如「餐厅」「加油站」' },
          radius: { type: 'integer', description: '可选：搜索半径，单位米，默认 1000' }
        },
        required: ['location']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'plan_route',
      description: '规划驾车/步行/骑行/公交路线，返回真实距离、预计时长、道路轨迹点数量和分步指引。',
      parameters: {
        type: 'object',
        properties: {
          origin: { type: 'string', description: '起点：坐标「经度,纬度」或地点名称' },
          destination: { type: 'string', description: '终点：坐标「经度,纬度」或地点名称' },
          mode: { type: 'string', enum: ['driving', 'walking', 'cycling', 'transit'], description: '出行方式，默认 driving' },
          city: { type: 'string', description: '可选：公交规划所需城市' }
        },
        required: ['origin', 'destination']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'query_weather',
      description: '查询城市实时天气和未来三天预报。',
      parameters: {
        type: 'object',
        properties: { city: { type: 'string', description: '城市名称或 6 位 adcode' } },
        required: ['city']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'show_static_map',
      description: '显示高德静态地图图片。可传 location/markers/path；若只传 origin 与 destination，会自动补全真实道路轨迹；补全失败则不画线。',
      parameters: {
        type: 'object',
        properties: {
          location: { type: 'string', description: '可选：地图中心点「经度,纬度」' },
          zoom: { type: 'integer', description: '可选：缩放级别 1-17' },
          markers: {
            type: 'array',
            description: '可选：标注点，最多 10 个',
            items: {
              type: 'object',
              properties: {
                location: { type: 'string', description: '坐标「经度,纬度」' },
                label: { type: 'string', description: '标注文字，1 个中文字符或 A-Z' },
                color: { type: 'string', description: '可选：如 0xEB5757' }
              },
              required: ['location']
            }
          },
          path: { type: 'string', description: '可选：折线轨迹「经度,纬度;经度,纬度;...」' },
          origin: { type: 'string', description: '可选：起点，与 destination 配合自动补全轨迹' },
          destination: { type: 'string', description: '可选：终点' },
          mode: { type: 'string', enum: ['driving', 'walking', 'cycling', 'transit'], description: '可选：补全轨迹的出行方式' },
          title: { type: 'string', description: '可选：地图标题' }
        },
        required: []
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'show_interactive_map',
      description: '显示可拖动、缩放的 2D/3D 交互地图，支持标注、路线折线和视野自适应。未配置 JS API 时自动退回静态地图。',
      parameters: {
        type: 'object',
        properties: {
          center: { type: 'string', description: '可选：中心点「经度,纬度」' },
          zoom: { type: 'integer', description: '可选：缩放级别' },
          viewMode: { type: 'string', enum: ['2D', '3D'], description: '可选：2D 或 3D，默认 2D' },
          markers: { type: 'array', description: '可选：标注点数组，元素含 location 与 label', items: { type: 'object', properties: { location: { type: 'string' }, label: { type: 'string' } }, required: ['location'] } },
          path: { type: 'string', description: '可选：路线折线「经度,纬度;...」' },
          fitView: { type: 'boolean', description: '可选：是否自动调整视野，默认 true' }
        },
        required: []
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'show_subway_map',
      description: '显示城市地铁图，使用高德官方地铁图。',
      parameters: {
        type: 'object',
        properties: {
          city: { type: 'string', description: '城市名称，如「北京」，也可直接传 4 位 adcode' }
        },
        required: ['city']
      }
    }
  }
];

const CITY_ADCODE = {
  北京: '1100', 上海: '3100', 广州: '4401', 深圳: '4403', 成都: '5101', 杭州: '3301',
  南京: '3201', 武汉: '4201', 西安: '6101', 重庆: '5000', 天津: '1200', 苏州: '3205',
  郑州: '4101', 长沙: '4301', 青岛: '3702', 大连: '2102', 宁波: '3302', 厦门: '3502',
  昆明: '5301', 合肥: '3401', 济南: '3701', 福州: '3501', 无锡: '3202', 沈阳: '2101',
  哈尔滨: '2301', 石家庄: '1301', 太原: '1401', 南昌: '3601', 贵阳: '5201', 南宁: '4501',
  兰州: '6201', 长春: '2201', 呼和浩特: '1501', 海口: '4601', 兰州新区: '6201'
};

let settings = loadSettings();
const state = {
  busy: false,
  history: [],
  trace: [],
  callSeq: 0,
  staticMap: null,
  map: null,
  mapData: null,
  mapCenter: null,
  controlsAdded: false,
  lastRoute: null,
  activeTab: 'static'
};
let jsApiPromise = null;
let subwayPromise = null;
let toastTimer = null;

/* ==================== 2. 通用工具 ==================== */
function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
  } catch (e) {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { toast('浏览器存储不可用，设置仅本次有效'); }
}

function saveHistory() {
  try {
    const slim = state.history.filter(m => m.role === 'user' || m.role === 'assistant').slice(-40);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(slim));
  } catch (e) { /* 忽略存储异常 */ }
}

function restoreHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    if (!Array.isArray(list)) return;
    list.forEach(m => {
      if (m.role === 'user') addMessage('user', m.content || '');
      else if (m.role === 'assistant') addMessage('assistant', m.content || '');
    });
    state.history = list.filter(m => m.role === 'user' || m.role === 'assistant');
  } catch (e) { /* 忽略 */ }
}

function trimHistory() {
  state.history = state.history.filter(m => m.role === 'user' || m.role === 'assistant').slice(-40);
}

function toast(msg, ms = 3200) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escapeAttr(s) { return escapeHtml(s); }

function inlineMd(text) {
  let t = escapeHtml(text);
  t = t.replace(/`([^`]+)`/g, (_, c) => `<code>${c}</code>`);
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, txt, url) => {
    const safe = /^https?:\/\//i.test(url) ? url : '#';
    return `<a href="${escapeAttr(safe)}" target="_blank" rel="noopener noreferrer">${txt}</a>`;
  });
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  return t;
}

function renderMarkdown(src) {
  const lines = String(src == null ? '' : src).replace(/\r/g, '').split('\n');
  let html = '';
  let i = 0;
  let listType = null;
  const closeList = () => { if (listType) { html += `</${listType}>`; listType = null; } };

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (/^```/.test(trimmed)) {
      closeList();
      const lang = trimmed.slice(3).trim();
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) { buf.push(lines[i]); i++; }
      i++;
      html += `<pre><code class="lang-${escapeAttr(lang)}">${escapeHtml(buf.join('\n'))}</code></pre>`;
      continue;
    }
    if (!trimmed) { closeList(); i++; continue; }

    if (/^\|.*\|$/.test(trimmed) && i + 1 < lines.length && /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
      closeList();
      const cells = row => row.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const head = cells(trimmed);
      i += 2;
      const body = [];
      while (i < lines.length && /^\|.*\|$/.test(lines[i].trim())) { body.push(cells(lines[i])); i++; }
      html += '<table><thead><tr>' + head.map(c => `<th>${inlineMd(c)}</th>`).join('') +
        '</tr></thead><tbody>' + body.map(r => '<tr>' + r.map(c => `<td>${inlineMd(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>';
      continue;
    }

    let m;
    if ((m = trimmed.match(/^(#{1,4})\s+(.*)$/))) {
      closeList(); const lv = m[1].length;
      html += `<h${lv}>${inlineMd(m[2])}</h${lv}>`; i++; continue;
    }
    if ((m = trimmed.match(/^>\s?(.*)$/))) {
      closeList(); html += `<blockquote>${inlineMd(m[1])}</blockquote>`; i++; continue;
    }
    if ((m = trimmed.match(/^[-*+]\s+(.*)$/))) {
      if (listType !== 'ul') { closeList(); html += '<ul>'; listType = 'ul'; }
      html += `<li>${inlineMd(m[1])}</li>`; i++; continue;
    }
    if ((m = trimmed.match(/^\d+[.)]\s+(.*)$/))) {
      if (listType !== 'ol') { closeList(); html += '<ol>'; listType = 'ol'; }
      html += `<li>${inlineMd(m[1])}</li>`; i++; continue;
    }
    closeList();
    html += `<p>${inlineMd(trimmed)}</p>`;
    i++;
  }
  closeList();
  return html;
}

/* ==================== 3. 界面基础 ==================== */
function switchTab(name) {
  state.activeTab = name;
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
  if (name === 'interactive' && state.map) setTimeout(() => { try { state.map.resize(); } catch (e) {} }, 60);
}

function roundBadge(text) {
  const el = document.getElementById('roundBadge');
  if (!text) { el.hidden = true; el.textContent = ''; return; }
  el.hidden = false; el.textContent = text;
}

function setBusy(busy) {
  state.busy = busy;
  document.getElementById('sendBtn').disabled = busy;
  document.getElementById('userInput').disabled = busy;
}

function applyTheme() {
  document.documentElement.dataset.theme = settings.theme === 'dark' ? 'dark' : 'light';
  document.body.style.setProperty('--bg', settings.bgColor || DEFAULT_SETTINGS.bgColor);
  document.getElementById('themeBtn').textContent = settings.theme === 'dark' ? '☀️ 浅色' : '🌙 深色';
}

function updateBadge() {
  const el = document.getElementById('configBadge');
  const hasCore = !!(settings.deepseekKey && settings.amapWebKey);
  el.textContent = hasCore ? (settings.amapJsKey ? '密钥已配置 · 地图可用' : '密钥已配置 · 静态地图兜底') : '未配置密钥';
  el.className = 'badge ' + (hasCore ? 'badge-ok' : 'badge-warn');
}

function addMessage(role, text, opts = {}) {
  const box = document.getElementById('messages');
  const welcome = box.querySelector('.welcome');
  if (welcome) welcome.remove();
  const wrap = document.createElement('div');
  wrap.className = 'msg ' + role;
  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.textContent = role === 'user' ? '我' : '✦';
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  if (role === 'assistant' && !opts.plain) {
    const md = document.createElement('div');
    md.className = 'markdown';
    md.innerHTML = renderMarkdown(text);
    bubble.appendChild(md);
  } else {
    bubble.textContent = text;
  }
  wrap.append(avatar, bubble);
  box.appendChild(wrap);
  box.scrollTop = box.scrollHeight;
  return bubble;
}

function toolCardHtml(name, args) {
  const card = document.createElement('div');
  card.className = 'tool-card';
  card.dataset.status = 'running';
  const head = document.createElement('div');
  head.className = 'tool-head';
  const icon = document.createElement('span');
  icon.textContent = '⚙️';
  const strong = document.createElement('strong');
  strong.textContent = name;
  const status = document.createElement('span');
  status.className = 'status';
  status.textContent = '执行中…';
  head.append(icon, strong, status);
  const argsBox = document.createElement('div');
  argsBox.className = 'tool-args';
  argsBox.textContent = JSON.stringify(args, null, 2);
  const resBox = document.createElement('div');
  resBox.className = 'tool-result';
  resBox.textContent = '等待结果…';
  card.append(head, argsBox, resBox);
  document.getElementById('messages').appendChild(card);
  const box = document.getElementById('messages');
  box.scrollTop = box.scrollHeight;
  return { card, status, resBox };
}

function summarizeResult(r) {
  if (!r) return '';
  if (r.ok === false) return '错误：' + r.error;
  const keys = ['location', 'city', 'address', 'formatted_address', 'distance_km', 'duration_min', 'weather',
    'temperature', 'count', 'note', 'point_count', 'markers', 'points', 'viewMode', 'adcode', 'province'];
  const parts = [];
  keys.forEach(k => {
    const v = r[k];
    if (v !== undefined && v !== null && v !== '') {
      parts.push(k + ': ' + (typeof v === 'object' ? JSON.stringify(v).slice(0, 100) : v));
    }
  });
  if (r.places) parts.push('地点: ' + r.places.slice(0, 3).map(p => p.name).join('、'));
  if (r.forecast) parts.push('预报: ' + r.forecast.map(f => `${f.date} ${f.dayweather} ${f.daytemp}~${f.nighttemp}℃`).join('；'));
  if (r.steps) parts.push('指引: ' + r.steps.slice(0, 3).join(' / '));
  return parts.join('\n') || JSON.stringify(r).slice(0, 300);
}

function pushTrace(name, args, seq) {
  const id = ++state.callSeq;
  const item = document.createElement('div');
  item.className = 'trace-item';
  item.dataset.status = 'running';
  item.dataset.seq = String(seq);
  const top = document.createElement('div');
  top.className = 'trace-top';
  const code = document.createElement('code');
  code.textContent = name;
  const st = document.createElement('span');
  st.className = 'trace-status';
  st.textContent = '执行中';
  const time = document.createElement('span');
  time.className = 'time';
  time.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  top.append(code, st, time);
  const pre = document.createElement('pre');
  pre.textContent = JSON.stringify(args, null, 2);
  item.append(top, pre);
  const list = document.getElementById('traceList');
  const empty = list.querySelector('.empty-state');
  if (empty) empty.remove();
  list.appendChild(item);
  list.scrollTop = list.scrollHeight;
  document.getElementById('traceCount').textContent = String(list.children.length);
  return id;
}

function updateTrace(id, result) {
  const items = document.querySelectorAll('.trace-item');
  const item = items[items.length - 1];
  if (!item) return;
  item.dataset.status = result.ok === false ? 'error' : 'ok';
  item.querySelector('.trace-status').textContent = result.ok === false ? '失败' : '成功';
  const pre = document.createElement('pre');
  pre.textContent = summarizeResult(result);
  item.appendChild(pre);
}

function clearTrace() {
  const list = document.getElementById('traceList');
  list.innerHTML = '<div class="empty-state small"><div class="empty-icon">🛠️</div><p>暂无工具调用记录。</p></div>';
  document.getElementById('traceCount').textContent = '0';
}

/* ==================== 4. 高德 Web 服务 ==================== */
const AMAP_ERRORS = {
  10000: '请求参数有误，请检查工具参数后重试。',
  10001: 'Key 无效：请确认填写的是高德「Web 服务」Key，且已开通对应服务。',
  10002: '服务不可用或参数组合有误，请检查 Key 的服务权限。',
  10003: '没有查询到结果，请更换关键词或补充城市名。',
  10004: '接口访问量超出配额，请在高德控制台查看用量，或稍后重试。',
  10005: '缺少必填参数，请补全地址或坐标。',
  10006: '请求方式不正确，本页只使用 GET 调用 Web 服务。',
  10007: '请求参数非法，请检查城市、坐标或关键词格式。',
  10008: '请求参数过长，请缩短关键词。',
  10009: '请求 IP 不在白名单，请在高德控制台绑定当前 IP 或关闭 IP 白名单。',
  10010: '请求域名不在白名单，请在高德控制台配置域名白名单。',
  10011: 'Key 尚未绑定域名或 IP，请到高德控制台完成绑定。',
  10012: '该 Key 已被禁用或欠费，请到高德控制台检查状态。',
  20000: '高德服务暂时不可用，请稍后重试。'
};

function amapError(data) {
  if (!data) return '高德接口未返回数据。';
  if (String(data.status) === '1') return null;
  const code = String(data.infocode || '');
  const hint = AMAP_ERRORS[code] || '请检查 Key 类型（Web 服务 Key 不可与 JS API Key 混用）、服务权限与请求参数。';
  return `高德接口错误 ${code}：${data.info || '未知错误'}。${hint}`;
}

function jsonp(url, params, timeout = 12000) {
  return new Promise((resolve, reject) => {
    const cb = '__trip_amap_' + (++jsonpSeq) + '_' + Date.now();
    const u = new URL(url);
    Object.entries({ ...params, output: 'json', callback: cb }).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
    });
    const script = document.createElement('script');
    script.src = u.toString();
    script.charset = 'utf-8';
    let done = false;
    const timer = setTimeout(() => finish(new Error('高德接口请求超时（JSONP）')), timeout);
    function finish(err, data) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { delete window[cb]; } catch (e) { window[cb] = undefined; }
      script.remove();
      if (err) reject(err); else resolve(data);
    }
    window[cb] = data => finish(null, data);
    script.onerror = () => finish(new Error('高德接口请求失败：网络被拦截或 Key 无效'));
    document.head.appendChild(script);
  });
}

let jsonpSeq = 0;

async function fetchJson(url, params, timeout = 8000) {
  const u = new URL(url);
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
  });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(u.toString(), { signal: ctrl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function amapGet(path, params = {}) {
  if (!settings.amapWebKey) {
    throw new Error('尚未配置高德「Web 服务」Key，请在设置中填写。注意它与 JS API Key 不能混用。');
  }
  const url = 'https://restapi.amap.com' + path;
  let data;
  try {
    data = await fetchJson(url, { ...params, key: settings.amapWebKey });
  } catch (e) {
    data = await jsonp(url, { ...params, key: settings.amapWebKey });
  }
  const err = amapError(data);
  if (err) throw new Error(err);
  return data;
}

async function resolveLocation(value, city) {
  if (!value) throw new Error('缺少位置参数');
  const s = String(value).trim();
  if (/^-?\d{1,3}\.\d+\s*,\s*-?\d{1,3}\.\d+$/.test(s)) {
    return s.split(',').map(x => x.trim()).join(',');
  }
  const d = await amapGet('/v3/geocode/geo', { address: s, city: city || undefined });
  const geo = d.geocodes && d.geocodes[0];
  if (!geo) throw new Error(`无法解析位置「${s}」，请补充城市名或提供更详细的地址。`);
  return geo.location;
}

function collectPolyline(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach(n => collectPolyline(n, out)); return out; }
  if (typeof node.polyline === 'string' && node.polyline.includes(',')) out.push(node.polyline);
  Object.keys(node).forEach(k => {
    if (k === 'polyline') return;
    const v = node[k];
    if (v && typeof v === 'object') collectPolyline(v, out);
  });
  return out;
}

function polylineToPoints(strings) {
  const pts = [];
  strings.forEach(s => {
    String(s).split(';').forEach(p => {
      const parts = p.trim().split(',');
      if (parts.length !== 2) return;
      const lng = Number(parts[0]); const lat = Number(parts[1]);
      if (!isFinite(lng) || !isFinite(lat)) return;
      const pt = [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
      const last = pts[pts.length - 1];
      if (!last || last[0] !== pt[0] || last[1] !== pt[1]) pts.push(pt);
    });
  });
  return pts;
}

function simplifyPoints(pts, max = 40) {
  if (pts.length <= max) return pts;
  const out = [];
  for (let i = 0; i < max; i++) out.push(pts[Math.round(i * (pts.length - 1) / (max - 1))]);
  return out;
}

function parsePath(p) {
  if (!p) return [];
  if (Array.isArray(p)) {
    return p.map(x => Array.isArray(x) ? x : (typeof x === 'string' ? x.split(',').map(Number) : []))
      .filter(a => a.length === 2 && a.every(n => isFinite(Number(n)))).map(a => [Number(a[0]), Number(a[1])]);
  }
  if (typeof p === 'string') return polylineToPoints([p]);
  return [];
}

function normalizeMarkers(list) {
  if (!Array.isArray(list)) return [];
  return list.map(m => {
    if (typeof m === 'string') return { location: m, label: '', color: '' };
    const loc = m.location || m.lnglat || (m.lng !== undefined && m.lat !== undefined ? `${m.lng},${m.lat}` : '');
    return { location: String(loc), label: String(m.label || m.name || ''), color: String(m.color || '') };
  }).filter(m => /^-?\d{1,3}\.\d+\s*,\s*-?\d{1,3}\.\d+$/.test(m.location.trim()));
}

function parseCenter(v) {
  if (!v) return null;
  if (Array.isArray(v) && v.length === 2) return [Number(v[0]), Number(v[1])];
  if (typeof v === 'string') {
    const s = v.trim();
    if (/^-?\d{1,3}\.\d+\s*,\s*-?\d{1,3}\.\d+$/.test(s)) return s.split(',').map(x => Number(x.trim()));
  }
  return null;
}

function clampZoom(z) { return Math.min(17, Math.max(1, Number(z) || 12)); }

async function ipFallbackCity() {
  const urls = ['https://ipwho.is/', 'https://ipapi.co/json/'];
  for (const u of urls) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(u, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const j = await res.json();
      const city = j.city || j.city_name || '';
      const region = j.region || j.province || '';
      if (city) return region + city;
    } catch (e) { /* 继续下一个降级源 */ }
  }
  return '';
}

/* ==================== 5. 地图渲染 ==================== */
function renderStaticMap() {
  const stage = document.getElementById('staticStage');
  const sm = state.staticMap;
  if (!sm) return;
  switchTab('static');
  stage.innerHTML = '';
  const img = document.createElement('img');
  img.alt = '高德静态地图';
  img.src = sm.url;
  img.onerror = () => {
    stage.innerHTML = '<div class="empty-state"><div class="empty-icon">⚠️</div>' +
      '<p>静态地图加载失败：请检查高德 Web 服务 Key 是否开通静态地图服务。</p>' +
      '<p class="muted">编辑器内置预览可能拦截地图数据，建议用系统浏览器打开 index.html。</p></div>';
  };
  stage.appendChild(img);
  document.getElementById('staticTitle').textContent = sm.title || '静态地图';
  document.getElementById('staticMeta').textContent = `${sm.point_count || 0} 个轨迹点 · 高德 Web 服务`;
  document.getElementById('copyStaticUrl').disabled = false;
}

function ensureJsApi() {
  if (window.AMap && window.AMap.Map) return Promise.resolve(window.AMap);
  if (jsApiPromise) return jsApiPromise;
  if (!settings.amapJsKey || !settings.securityJsCode) {
    return Promise.reject(new Error('未配置高德 Web 端 JS API Key 或安全密钥。'));
  }
  jsApiPromise = new Promise((resolve, reject) => {
    window._AMapSecurityConfig = { securityJsCode: settings.securityJsCode };
    const cb = '__tripAmapReady';
    window[cb] = () => resolve(window.AMap);
    const script = document.createElement('script');
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(settings.amapJsKey)}&callback=${cb}&plugin=AMap.Scale,AMap.ToolBar`;
    script.onerror = () => { jsApiPromise = null; reject(new Error('高德 JS API 脚本加载失败，请检查网络与 JS API Key。')); };
    document.head.appendChild(script);
    setTimeout(() => {
      if (!window.AMap) { jsApiPromise = null; reject(new Error('高德 JS API 加载超时。')); }
    }, 15000);
  });
  return jsApiPromise;
}

function ensureSubwayApi() {
  if (window.subway) return Promise.resolve(true);
  if (subwayPromise) return subwayPromise;
  if (!settings.amapJsKey) return Promise.reject(new Error('地铁图需要配置高德 Web 端 JS API Key。'));
  subwayPromise = new Promise((resolve, reject) => {
    if (settings.securityJsCode) window._AMapSecurityConfig = { securityJsCode: settings.securityJsCode };
    const cb = '__tripSubwayReady';
    window[cb] = () => resolve(true);
    const script = document.createElement('script');
    script.src = `https://webapi.amap.com/subway?v=1.0&key=${encodeURIComponent(settings.amapJsKey)}&callback=${cb}`;
    script.onerror = () => { subwayPromise = null; reject(new Error('地铁图脚本加载失败，请检查网络与 JS API Key。')); };
    document.head.appendChild(script);
    setTimeout(() => {
      if (!window.subway) { subwayPromise = null; reject(new Error('地铁图脚本加载超时。')); }
    }, 15000);
  });
  return subwayPromise;
}

function addMapControls(AMap) {
  if (state.controlsAdded) return;
  ['Scale', 'ToolBar'].forEach(name => {
    if (typeof AMap[name] === 'function') {
      try { state.map.addControl(new AMap[name]()); } catch (e) { /* 插件存在性保护 */ }
    }
  });
  state.controlsAdded = true;
}

async function applyInteractiveMap(opts = {}) {
  const AMap = await ensureJsApi();
  switchTab('interactive');
  await new Promise(r => requestAnimationFrame(() => r()));

  const center = parseCenter(opts.center) || state.mapCenter || [116.397428, 39.90923];
  const zoom = clampZoom(opts.zoom || 12);
  const viewMode = opts.viewMode === '3D' ? '3D' : '2D';
  const markers = normalizeMarkers(opts.markers);
  const points = parsePath(opts.path);

  if (!state.map) {
    state.map = new AMap.Map('interactiveMap', {
      center, zoom, viewMode, pitch: viewMode === '3D' ? 50 : 0, resizeEnable: true
    });
    addMapControls(AMap);
  }

  state.map.clearMap();
  const overlays = [];
  markers.forEach((m, i) => {
    const pos = m.location.split(',').map(x => Number(x.trim()));
    overlays.push(new AMap.Marker({
      position: pos,
      title: m.label || `地点 ${i + 1}`,
      label: m.label ? { content: String(m.label).slice(0, 12), direction: 'top' } : undefined
    }));
  });
  if (points.length > 1) {
    overlays.push(new AMap.Polyline({
      path: points, strokeColor: '#2f6fed', strokeWeight: 6, strokeOpacity: 0.85, lineJoin: 'round'
    }));
  }
  state.map.add(overlays);
  state.map.setViewMode(viewMode);
  if (typeof state.map.setPitch === 'function') state.map.setPitch(viewMode === '3D' ? 50 : 0);
  if (opts.center) state.map.setCenter(center);
  if (opts.zoom) state.map.setZoom(zoom);
  if (opts.fitView !== false && overlays.length) state.map.setFitView(overlays, false, [50, 50, 50, 50]);

  const c = state.map.getCenter();
  state.mapCenter = [c.lng, c.lat];
  state.mapData = { markers, points };
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === viewMode));
  return { ok: true, markers: markers.length, points: points.length, viewMode };
}

function syncInteractive(opts) {
  if (!settings.amapJsKey || !settings.securityJsCode) return Promise.resolve(false);
  return applyInteractiveMap(opts).catch(() => false);
}

async function resolveAdcode(city) {
  const s = String(city || '').trim();
  if (/^\d{4}$/.test(s)) return s;
  if (CITY_ADCODE[s]) return CITY_ADCODE[s];
  const plain = s.replace(/[市区省]$/, '');
  if (CITY_ADCODE[plain]) return CITY_ADCODE[plain];
  try {
    const d = await amapGet('/v3/geocode/geo', { address: s });
    const geo = d.geocodes && d.geocodes[0];
    if (geo && geo.adcode) return String(geo.adcode).slice(0, 4);
  } catch (e) { /* 使用本地映射兜底 */ }
  return null;
}

/* ==================== 6. 工具实现 ==================== */
async function toolIpLocate() {
  try {
    let d = await amapGet('/v3/ip', {});
    let province = d.province && d.province !== '未知' ? d.province : '';
    let city = d.city && d.city !== '未知' ? d.city : '';
    let location = d.location || '';
    let adcode = d.adcode || '';
    let note = 'IP 定位结果为运营商近似位置，并非精确 GPS。';

    if (!location && (province || city)) {
      const g = await amapGet('/v3/geocode/geo', { address: province + city });
      const geo = g.geocodes && g.geocodes[0];
      if (geo) { location = geo.location; adcode = adcode || geo.adcode; }
    }
    if (!province && !city && !location) {
      const fallback = await ipFallbackCity();
      if (!fallback) {
        return { ok: false, error: 'IP 定位失败，且第三方降级定位也不可用。请直接告诉我所在城市。' };
      }
      const g = await amapGet('/v3/geocode/geo', { address: fallback });
      const geo = g.geocodes && g.geocodes[0];
      if (!geo) return { ok: false, error: `降级定位到「${fallback}」，但高德地理编码未找到对应坐标。` };
      location = geo.location;
      adcode = geo.adcode;
      city = fallback;
      note = 'IPv6 或本地 IP 库未解析出位置，已通过第三方 IP 城市 + 高德地理编码降级定位。';
    }
    if (location) syncInteractive({ center: location, markers: [{ location, label: '当前位置' }] });
    return { ok: true, province, city, adcode, location, note };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

async function toolGeocode(args) {
  try {
    const d = await amapGet('/v3/geocode/geo', { address: args.address, city: args.city || undefined });
    const g = d.geocodes && d.geocodes[0];
    if (!g) return { ok: false, error: `未找到地址「${args.address}」，请补充城市名或换一种写法。` };
    const result = {
      ok: true,
      address: g.formatted_address,
      location: g.location,
      adcode: g.adcode,
      province: g.province,
      city: g.city,
      district: g.district
    };
    syncInteractive({ center: g.location, markers: [{ location: g.location, label: '地点' }] });
    return result;
  } catch (e) { return { ok: false, error: e.message }; }
}

async function toolReverseGeocode(args) {
  try {
    const d = await amapGet('/v3/geocode/regeo', { location: args.location, extensions: 'base' });
    const r = d.regeocode || {};
    const result = {
      ok: true,
      formatted_address: r.formatted_address || '',
      addressComponent: r.addressComponent || {},
      nearby: (r.pois || []).slice(0, 5).map(p => ({ name: p.name, location: p.location }))
    };
    syncInteractive({ center: args.location, markers: [{ location: args.location, label: '位置' }] });
    return result;
  } catch (e) { return { ok: false, error: e.message }; }
}

async function toolSearchPlaces(args) {
  try {
    const d = await amapGet('/v3/place/text', {
      keywords: args.keywords, city: args.city || undefined, offset: 10, page: 1, extensions: 'base'
    });
    const places = (d.pois || []).slice(0, 10).map(p => ({
      name: p.name, address: p.address || '', location: p.location, type: p.typename || ''
    }));
    if (!places.length) return { ok: false, error: `没有搜到「${args.keywords}」相关地点，请更换关键词或加上城市。` };
    const letters = 'ABCDEFGHIJ';
    syncInteractive({
      markers: places.map((p, i) => ({ location: p.location, label: letters[i] })), fitView: true
    });
    return { ok: true, count: places.length, places };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function toolSearchNearby(args) {
  try {
    const d = await amapGet('/v3/place/around', {
      location: args.location,
      keywords: args.keywords || undefined,
      radius: args.radius || 1000,
      offset: 10,
      page: 1,
      extensions: 'base'
    });
    const places = (d.pois || []).slice(0, 10).map(p => ({
      name: p.name, address: p.address || '', location: p.location, type: p.typename || ''
    }));
    if (!places.length) return { ok: false, error: '周边没有找到相关地点，请扩大 radius 或更换关键词。' };
    const letters = 'ABCDEFGHIJ';
    syncInteractive({
      center: args.location,
      markers: places.map((p, i) => ({ location: p.location, label: letters[i] })), fitView: true
    });
    return { ok: true, count: places.length, places };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function cityFromLocation(location) {
  try {
    const d = await amapGet('/v3/geocode/regeo', { location, extensions: 'base' });
    const c = d.regeocode && d.regeocode.addressComponent;
    return (c && (c.city || c.province)) || '';
  } catch (e) { return ''; }
}

async function routeInternal(originRaw, destinationRaw, mode, city) {
  const origin = await resolveLocation(originRaw, city);
  const destination = await resolveLocation(destinationRaw, city);
  let path = '/v3/direction/driving';
  let params = { origin, destination };
  if (mode === 'walking') path = '/v3/direction/walking';
  else if (mode === 'cycling') path = '/v3/direction/cycling';
  else if (mode === 'transit') {
    path = '/v3/direction/transit/integrated';
    params = { origin, destination, city: city || await cityFromLocation(origin) };
  }
  const d = await amapGet(path, params);
  const route = d.route || {};
  const item = (route.paths && route.paths[0]) || (route.transits && route.transits[0]);
  if (!item) throw new Error('未找到可用路线，请检查起终点是否准确或距离是否过近。');
  const points = polylineToPoints(collectPolyline(route));
  const steps = [];
  if (route.paths && route.paths[0] && route.paths[0].steps) {
    route.paths[0].steps.slice(0, 8).forEach(s => { if (s.instruction) steps.push(s.instruction); });
  } else if (route.transits && route.transits[0] && route.transits[0].segments) {
    route.transits[0].segments.slice(0, 8).forEach(s => {
      if (s.instruction) steps.push(s.instruction);
      if (s.bus && s.bus.buslines && s.bus.buslines[0]) steps.push('乘坐 ' + s.bus.buslines[0].name);
    });
  }
  return {
    origin, destination,
    distance: Number(item.distance || 0),
    duration: Number(item.duration || 0),
    points, steps
  };
}

async function toolPlanRoute(args) {
  try {
    const mode = args.mode || 'driving';
    const r = await routeInternal(args.origin, args.destination, mode, args.city);
    state.lastRoute = { ...r, mode };
    syncInteractive({
      center: r.origin,
      markers: [{ location: r.origin, label: '起' }, { location: r.destination, label: '终' }],
      path: r.points.map(p => p.join(',')).join(';'),
      fitView: true
    });
    return {
      ok: true,
      mode,
      origin: r.origin,
      destination: r.destination,
      distance_km: Number((r.distance / 1000).toFixed(2)),
      duration_min: Math.max(1, Math.round(r.duration / 60)),
      polyline_points: r.points.length,
      steps: r.steps,
      note: '轨迹已同步到交互地图；实时路况会变化，请以出行时为准。'
    };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function toolWeather(args) {
  try {
    let code = String(args.city || '').trim();
    if (!/^\d{6}$/.test(code)) {
      const g = await amapGet('/v3/geocode/geo', { address: code });
      const geo = g.geocodes && g.geocodes[0];
      if (!geo) return { ok: false, error: `未找到城市「${code}」。` };
      code = geo.adcode;
    }
    const liveD = await amapGet('/v3/weather/weatherInfo', { city: code, extensions: 'base' });
    const live = (liveD.lives && liveD.lives[0]) || {};
    let casts = [];
    try {
      const allD = await amapGet('/v3/weather/weatherInfo', { city: code, extensions: 'all' });
      const f = allD.forecasts && allD.forecasts[0];
      casts = f ? f.casts : [];
    } catch (e) { /* 预报失败不影响实况 */ }
    return {
      ok: true,
      city: live.city || String(args.city),
      weather: live.weather || '未知',
      temperature: live.temperature || '未知',
      winddirection: live.winddirection || '',
      windpower: live.windpower || '',
      humidity: live.humidity || '',
      reporttime: live.reporttime || '',
      forecast: casts.slice(0, 3).map(c => ({
        date: c.date, dayweather: c.dayweather, nightweather: c.nightweather,
        daytemp: c.daytemp, nighttemp: c.nighttemp
      }))
    };
  } catch (e) { return { ok: false, error: e.message }; }
}

function sanitizeLabel(label) {
  return String(label || '').replace(/[,:;|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 15);
}

async function toolStaticMap(args = {}) {
  try {
    if (!settings.amapWebKey) return { ok: false, error: '尚未配置高德 Web 服务 Key。' };
    let points = parsePath(args.path);
    const markers = normalizeMarkers(args.markers);
    if (args.location && !markers.length) markers.push({ location: args.location, label: '', color: '' });

    if (!points.length && (args.origin || args.destination)) {
      try {
        const r = await routeInternal(args.origin, args.destination, args.mode || 'driving', args.city);
        points = r.points;
        if (!markers.length) {
          markers.push({ location: r.origin, label: '起', color: '' });
          markers.push({ location: r.destination, label: '终', color: '' });
        }
      } catch (e) {
        // 只给起终点时先补全真实道路轨迹，补全失败则不画线
        points = [];
      }
    }
    if (!points.length && !args.origin && !args.destination && state.lastRoute) {
      points = state.lastRoute.points;
    }

    const simplified = simplifyPoints(points, 40);
    const query = ['key=' + encodeURIComponent(settings.amapWebKey), 'size=750*460'];
    if (args.location || (!markers.length && simplified.length <= 1)) {
      query.push('location=' + (args.location || '116.397428,39.90923'));
      query.push('zoom=' + clampZoom(args.zoom || 12));
    } else if (args.zoom) {
      query.push('zoom=' + clampZoom(args.zoom));
    }

    if (markers.length) {
      const letters = 'ABCDEFGHIJ';
      const list = markers.slice(0, 10);
      query.push('markers=' + list.map((m, i) =>
        `mid,${m.color || '0xEB5757'},${letters[i] || 'A'}:${m.location}`).join('|'));
      const labels = list.map((m, i) =>
        `${sanitizeLabel(m.label || letters[i] || '')},0,0,12,0xFFFFFF,0x1D4ED8:${m.location}`);
      query.push('labels=' + labels.join('|'));
    }

    if (simplified.length > 1) {
      // fillcolor 必须留空，否则折线被封闭成多边形并多画一条起终点直线
      const style = '6,0x2f6fed,1,,0.5';
      query.push('paths=' + style + ':' + simplified.map(p => p.join(',')).join(';'));
    }

    const url = 'https://restapi.amap.com/v3/staticmap?' + query.join('&');
    state.staticMap = {
      url,
      title: args.title || '静态地图',
      point_count: simplified.length
    };
    renderStaticMap();
    return {
      ok: true,
      url,
      title: state.staticMap.title,
      point_count: simplified.length,
      note: simplified.length > 1 ? '已绘制真实道路轨迹（抽稀至 40 点以内）' : '未获取到道路轨迹，仅显示标记点'
    };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function toolInteractiveMap(args = {}) {
  if (!settings.amapJsKey || !settings.securityJsCode) {
    const r = await toolStaticMap({
      location: args.center, markers: args.markers, path: args.path,
      title: '静态地图（JS API 未配置）'
    });
    return { ...r, fallback: true, note: '未配置高德 Web 端 JS API，已自动退回静态地图。' };
  }
  try {
    const r = await applyInteractiveMap(args);
    return { ...r, note: '交互地图已显示：可拖动、缩放，支持 2D/3D。' };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function toolSubwayMap(args = {}) {
  try {
    await ensureSubwayApi();
    const adcode = await resolveAdcode(args.city || '北京');
    if (!adcode) return { ok: false, error: `无法确定城市「${args.city}」的地铁 adcode，请直接输入 4 位 adcode。` };
    switchTab('subway');
    await new Promise(r => requestAnimationFrame(() => r()));
    const el = document.getElementById('subwayMap');
    el.innerHTML = '';
    return await new Promise(resolve => {
      let done = false;
      const finish = value => { if (done) return; done = true; resolve(value); };
      try {
        // 官方地铁图：全局 subway(容器id, {adcode})，不是 AMap.Subway
        const inst = window.subway('subwayMap', { adcode: String(adcode), theme: 'colorful' });
        inst.event.on('subway.complete', () => {
          finish({ ok: true, city: args.city || '', adcode, note: '地铁图加载完成。' });
        });
        setTimeout(() => finish({
          ok: true, city: args.city || '', adcode,
          note: '地铁图已发起加载；若面板空白，请检查 Key 是否开通地铁图服务。'
        }), 6000);
      } catch (e) {
        finish({ ok: false, error: '地铁图初始化失败：' + e.message });
      }
    });
  } catch (e) { return { ok: false, error: e.message }; }
}

const TOOL_IMPL = {
  ip_locate: toolIpLocate,
  geocode_address: toolGeocode,
  reverse_geocode: toolReverseGeocode,
  search_places: toolSearchPlaces,
  search_nearby: toolSearchNearby,
  plan_route: toolPlanRoute,
  query_weather: toolWeather,
  show_static_map: toolStaticMap,
  show_interactive_map: toolInteractiveMap,
  show_subway_map: toolSubwayMap
};

async function invokeTool(name, args) {
  const seq = ++state.callSeq;
  const ui = toolCardHtml(name, args);
  pushTrace(name, args, seq);
  let result;
  try {
    const fn = TOOL_IMPL[name];
    if (!fn) throw new Error(`未知工具「${name}」。可用工具：${Object.keys(TOOL_IMPL).join(', ')}`);
    result = await fn(args || {});
    if (result === null || result === undefined) result = { ok: true };
    if (typeof result !== 'object') result = { ok: true, data: result };
  } catch (e) {
    result = { ok: false, error: (e && e.message) || String(e) };
  }
  ui.card.dataset.status = result.ok === false ? 'error' : 'ok';
  ui.status.textContent = result.ok === false ? '失败' : '成功';
  ui.resBox.textContent = summarizeResult(result);
  updateTrace(null, result);
  return result;
}

/* ==================== 7. DeepSeek Agent 循环 ==================== */
function deepSeekError(status, detail) {
  const map = {
    400: '请求格式有误，可能是模型不支持当前参数（已尝试关闭思考模式）。',
    401: 'DeepSeek API Key 无效或已过期，请在设置中更换。',
    402: 'DeepSeek 账户余额不足，请充值后重试。',
    404: '接口地址不存在，请检查 API Base URL 是否为 https://api.deepseek.com。',
    429: '请求过于频繁或并发过高，请稍后再试。',
    500: 'DeepSeek 服务内部错误，请稍后重试。',
    503: 'DeepSeek 服务暂时不可用，请稍后重试。'
  };
  return `DeepSeek 请求失败（HTTP ${status}）：${map[status] || '请检查网络或密钥。'} ${detail ? '详情：' + detail.slice(0, 180) : ''}`;
}

async function callDeepSeek(messages) {
  const base = (settings.deepseekBase || 'https://api.deepseek.com').replace(/\/+$/, '');
  const url = base + '/chat/completions';
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + settings.deepseekKey };
  const body = {
    model: settings.model || 'deepseek-flash',
    messages,
    tools: TOOLS,
    tool_choice: 'auto',
    thinking: { type: 'disabled' }
  };

  let res;
  try {
    res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  } catch (e) {
    throw new Error('无法连接 DeepSeek：' + e.message + '。编辑器内置预览可能拦截外部请求，建议用系统浏览器打开 index.html。');
  }

  if (!res.ok) {
    let detail = '';
    try { detail = await res.text(); } catch (e) { /* 忽略 */ }
    if (res.status === 400 && /thinking/i.test(detail)) {
      const retryBody = { ...body };
      delete retryBody.thinking;
      try {
        res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(retryBody) });
      } catch (e) { throw new Error('重试 DeepSeek 请求失败：' + e.message); }
      if (!res.ok) throw new Error(deepSeekError(res.status, detail));
      return parseDeepSeekResponse(await res.json());
    }
    throw new Error(deepSeekError(res.status, detail));
  }
  return parseDeepSeekResponse(await res.json());
}

function parseDeepSeekResponse(json) {
  const choice = json && json.choices && json.choices[0];
  if (!choice) throw new Error('DeepSeek 返回内容为空：' + JSON.stringify(json || {}).slice(0, 200));
  return choice.message || {};
}

async function runAgent(text) {
  if (state.busy || !text.trim()) return;
  if (!settings.deepseekKey) { openSettings(); toast('请先配置 DeepSeek API Key'); return; }
  setBusy(true);
  addMessage('user', text);
  state.history.push({ role: 'user', content: text });
  const messages = [{ role: 'system', content: SYSTEM_PROMPT }, ...state.history];
  let lastHadTools = false;

  try {
    for (let round = 1; round <= MAX_ROUNDS; round++) {
      roundBadge(`第 ${round}/${MAX_ROUNDS} 轮 · 请求模型`);
      const msg = await callDeepSeek(messages);
      const tcs = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
      const assistantMsg = { role: 'assistant', content: msg.content || '' };
      if (tcs.length) assistantMsg.tool_calls = tcs;
      messages.push(assistantMsg);
      if (assistantMsg.content) state.history.push({ role: 'assistant', content: assistantMsg.content });

      if (!tcs.length) {
        addMessage('assistant', assistantMsg.content || '（模型未返回内容）');
        lastHadTools = false;
        break;
      }

      lastHadTools = true;
      if (assistantMsg.content) addMessage('assistant', assistantMsg.content);

      for (const tc of tcs) {
        const fn = tc.function || {};
        let args = {};
        try { args = JSON.parse(fn.arguments || '{}'); } catch (e) { args = {}; }
        roundBadge(`第 ${round}/${MAX_ROUNDS} 轮 · 执行 ${fn.name || '未知工具'}`);
        const result = await invokeTool(fn.name || 'unknown', args);
        messages.push({
          role: 'tool',
          tool_call_id: tc.id || ('call_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7)),
          content: JSON.stringify(result)
        });
      }
    }
    if (lastHadTools) {
      addMessage('assistant', `已达到 ${MAX_ROUNDS} 轮工具调用上限，本轮已停止。请简化需求或继续提问。`, { plain: true });
    }
  } catch (e) {
    addMessage('assistant', '抱歉，处理失败：' + (e && e.message ? e.message : String(e)), { plain: true });
  } finally {
    roundBadge('');
    setBusy(false);
    trimHistory();
    saveHistory();
  }
}

/* ==================== 8. 设置与事件 ==================== */
function openSettings() {
  document.getElementById('setDeepseekKey').value = settings.deepseekKey;
  document.getElementById('setBaseUrl').value = settings.deepseekBase;
  document.getElementById('setModel').value = settings.model;
  document.getElementById('setWebKey').value = settings.amapWebKey;
  document.getElementById('setJsKey').value = settings.amapJsKey;
  document.getElementById('setSecurityCode').value = settings.securityJsCode;
  document.getElementById('setTheme').value = settings.theme;
  document.getElementById('setBgColor').value = settings.bgColor || DEFAULT_SETTINGS.bgColor;
  document.getElementById('settingsModal').classList.remove('hidden');
}

function closeSettings() {
  document.getElementById('settingsModal').classList.add('hidden');
}

function saveSettingsFromForm() {
  const prev = { ...settings };
  settings = {
    deepseekKey: document.getElementById('setDeepseekKey').value.trim(),
    deepseekBase: document.getElementById('setBaseUrl').value.trim() || DEFAULT_SETTINGS.deepseekBase,
    model: document.getElementById('setModel').value.trim() || DEFAULT_SETTINGS.model,
    amapWebKey: document.getElementById('setWebKey').value.trim(),
    amapJsKey: document.getElementById('setJsKey').value.trim(),
    securityJsCode: document.getElementById('setSecurityCode').value.trim(),
    theme: document.getElementById('setTheme').value,
    bgColor: document.getElementById('setBgColor').value
  };
  saveSettings();
  applyTheme();
  updateBadge();
  closeSettings();

  const jsChanged = prev.amapJsKey !== settings.amapJsKey || prev.securityJsCode !== settings.securityJsCode;
  if (jsChanged && (state.map || window.subway)) {
    toast('JS API 密钥已更新，正在刷新页面以重新加载地图…', 2500);
    setTimeout(() => location.reload(), 900);
  } else {
    toast('设置已保存到本机浏览器，已即时生效');
  }
}

function bindEvents() {
  document.getElementById('sendBtn').addEventListener('click', () => {
    const input = document.getElementById('userInput');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    runAgent(text);
  });

  document.getElementById('userInput').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      document.getElementById('sendBtn').click();
    }
  });

  document.getElementById('quickPrompts').addEventListener('click', e => {
    const btn = e.target.closest('button[data-prompt]');
    if (!btn) return;
    const input = document.getElementById('userInput');
    input.value = btn.dataset.prompt;
    input.focus();
  });

  document.querySelector('.tabs').addEventListener('click', e => {
    const tab = e.target.closest('.tab');
    if (tab) switchTab(tab.dataset.tab);
  });

  document.querySelectorAll('[data-view]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!state.map) { toast('请先让模型显示交互地图'); return; }
      const mode = btn.dataset.view;
      state.map.setViewMode(mode);
      if (typeof state.map.setPitch === 'function') state.map.setPitch(mode === '3D' ? 50 : 0);
      document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b === btn));
      setTimeout(() => { try { state.map.resize(); } catch (e) {} }, 80);
    });
  });

  document.getElementById('loadSubway').addEventListener('click', async () => {
    const city = document.getElementById('subwayCity').value.trim();
    if (!city) { toast('请输入城市名或 4 位 adcode'); return; }
    const r = await invokeTool('show_subway_map', { city });
    if (r.ok === false) toast(r.error);
  });

  document.getElementById('clearTrace').addEventListener('click', clearTrace);

  document.getElementById('copyStaticUrl').addEventListener('click', async () => {
    if (!state.staticMap) return;
    try {
      await navigator.clipboard.writeText(state.staticMap.url);
      toast('静态地图图片地址已复制');
    } catch (e) {
      toast('浏览器禁止复制，请手动从控制台获取图片地址');
    }
  });

  document.getElementById('themeBtn').addEventListener('click', () => {
    settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
    saveSettings();
    applyTheme();
  });

  document.getElementById('settingsBtn').addEventListener('click', openSettings);
  document.getElementById('saveSettings').addEventListener('click', saveSettingsFromForm);
  document.getElementById('fillCourseKeys').addEventListener('click', () => {
    document.getElementById('setDeepseekKey').value = COURSE_KEYS.deepseekKey;
    document.getElementById('setBaseUrl').value = COURSE_KEYS.deepseekBase;
    document.getElementById('setModel').value = COURSE_KEYS.model;
    document.getElementById('setWebKey').value = COURSE_KEYS.amapWebKey;
    document.getElementById('setJsKey').value = COURSE_KEYS.amapJsKey;
    document.getElementById('setSecurityCode').value = COURSE_KEYS.securityJsCode;
    toast('示例密钥已清空，请自行填写后保存并启用');
  });
  document.getElementById('clearKeys').addEventListener('click', () => {
    ['setDeepseekKey', 'setWebKey', 'setJsKey', 'setSecurityCode'].forEach(id => { document.getElementById(id).value = ''; });
  });

  document.getElementById('settingsModal').addEventListener('click', e => {
    if (e.target.dataset.close) closeSettings();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeSettings();
  });

  document.getElementById('clearBtn').addEventListener('click', () => {
    if (!confirm('确定清空对话、调用轨迹与地图吗？密钥设置会保留。')) return;
    const box = document.getElementById('messages');
    box.innerHTML = '<div class="welcome"><div class="welcome-icon">🧭</div><h2>你好，我是出行小助手</h2>' +
      '<p>我可以帮你查位置、搜地点、规划路线、查天气，还能把结果直接画在地图上。</p>' +
      '<div class="welcome-note">所有实时数据均来自高德开放平台与 DeepSeek 工具调用，不会编造坐标、距离或天气。请先在「设置」中填入密钥。</div></div>';
    state.history = [];
    state.staticMap = null;
    state.lastRoute = null;
    document.getElementById('staticStage').innerHTML = '<div class="empty-state"><div class="empty-icon">🗺️</div><p>等待工具生成静态地图…</p></div>';
    document.getElementById('staticMeta').textContent = '等待工具生成…';
    document.getElementById('copyStaticUrl').disabled = true;
    if (state.map) state.map.clearMap();
    clearTrace();
    try { localStorage.removeItem(HISTORY_KEY); } catch (e) { /* 忽略 */ }
    switchTab('static');
    toast('对话与地图已清空');
  });

  window.addEventListener('resize', () => {
    if (state.map) { try { state.map.resize(); } catch (e) {} }
  });
}

function init() {
  applyTheme();
  updateBadge();
  restoreHistory();
  bindEvents();
  if (settings.amapJsKey && settings.securityJsCode) switchTab('interactive');
}

init();
