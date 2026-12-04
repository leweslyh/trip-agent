/* 应用入口：设置、对话流程、右侧面板联动 */
(function () {
  'use strict';

  var messages = [];
  var busy = false;
  var userLocation = null;
  var lastStatic = null;
  var lastStaticMeta = '';
  var subwayCitiesLoaded = false;

  var THEME_KEY = 'xl-theme';

  function setBusy(on) {
    var btn = XL.$('#sendBtn');
    if (btn) {
      btn.disabled = on;
      btn.textContent = on ? '思考中…' : '发送';
    }
  }

  /* ------------------------------ 状态展示 ------------------------------ */
  function setChip(id, ok, text) {
    var el = XL.$('#' + id);
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-on', Boolean(ok));
  }

  function refreshStatus() {
    setChip('chipLLM', XL.hasLLM(), '大模型：' + (XL.hasLLM() ? 'DeepSeek' : '本地规则'));
    setChip('chipWeb', XL.hasWeb(), 'Web服务：' + (XL.hasWeb() ? '已配置' : '未配置'));
    setChip('chipMap', XL.hasMap(), 'JS API：' + (XL.hasMap() ? '已配置' : '未配置'));
    XL.ui.engineHint(XL.hasLLM() ? 'DeepSeek Function Calling' : '本地规则引擎 · 仅调用真实工具');
  }

  /* ------------------------------ 主题 ------------------------------ */
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light');
    var btn = XL.$('#btnTheme');
    if (btn) btn.textContent = theme === 'dark' ? '☀' : '◐';
    try { localStorage.setItem(THEME_KEY, theme); } catch (e) { /* ignore */ }
  }

  function toggleTheme() {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  }

  /* ------------------------------ 设置 ------------------------------ */
  function fillForm() {
    var map = {
      fLlmKey: 'llmKey', fLlmBase: 'llmBase', fLlmModel: 'llmModel',
      fWebKey: 'webKey', fMapKey: 'mapKey', fSecurityCode: 'securityCode', fCity: 'city'
    };
    Object.keys(map).forEach(function (id) {
      var el = XL.$('#' + id);
      if (el) el.value = XL.config[map[id]] || '';
    });
  }

  function openSettings() {
    fillForm();
    var modal = XL.$('#settingsModal');
    if (modal) modal.hidden = false;
  }

  function closeSettings() {
    var modal = XL.$('#settingsModal');
    if (modal) modal.hidden = true;
  }

  function saveSettings() {
    var get = function (id) { var el = XL.$('#' + id); return el ? el.value.trim() : ''; };
    XL.saveConfig({
      llmKey: get('fLlmKey'), llmBase: get('fLlmBase') || 'https://api.deepseek.com',
      llmModel: get('fLlmModel') || 'deepseek-chat',
      webKey: get('fWebKey'), mapKey: get('fMapKey'),
      securityCode: get('fSecurityCode'), city: get('fCity') || '杭州'
    });
    closeSettings();
    refreshStatus();
    XL.toast('配置已保存', 'ok');
    if (XL.hasMap() && !XL.map.isReady()) initMap();
  }

  function resetSettings() {
    XL.resetConfig();
    fillForm();
    refreshStatus();
    XL.toast('已恢复默认配置');
  }

  /* ------------------------------ 封面 ------------------------------ */
  function showCover() {
    var cover = XL.$('#cover');
    if (cover) cover.classList.remove('is-hidden');
  }

  function hideCover() {
    var cover = XL.$('#cover');
    if (cover) cover.classList.add('is-hidden');
  }

  /* ------------------------------ 欢迎语 ------------------------------ */
  function welcome() {
    XL.ui.clear();
    XL.ui.addBot('我是 **途语**，你的出行助手。地点、路线、天气、地铁数据都来自高德接口，不会凭空生成。\n\n直接说出你的目的地，或者点下方的示例开始。');
    showCover();
    var missing = [];
    if (!XL.hasWeb()) missing.push('Web服务 Key（检索/路线/天气/静态图）');
    if (!XL.hasMap()) missing.push('JS API Key（交互地图/地铁图）');
    if (!XL.hasLLM()) missing.push('DeepSeek Key（不填则用本地规则引擎）');
    if (missing.length) {
      XL.ui.noteInBot('尚未配置：' + missing.join('；') + '。点击右上角「设置」填入后保存即可。', 'warn');
    }
  }

  /* ------------------------------ 面板联动 ------------------------------ */
  function staticMetaOf(ui) {
    var p = ui.payload || {};
    if (ui.kind === 'weather') return (p.city || '') + ' · 高德天气';
    if (ui.kind === 'poi') return (p.keyword || '周边') + ' · ' + (p.pois || []).length + ' 个结果';
    if (ui.kind === 'route') return p.origin.name + ' → ' + p.destination.name;
    if (ui.kind === 'place') return p.name;
    if (ui.kind === 'address') return p.formatted || '逆地理编码';
    if (ui.kind === 'location') return p.label || 'IP 定位';
    return '高德静态地图';
  }

  function setStatic(url, meta) {
    lastStatic = url;
    lastStaticMeta = meta || '';
    XL.ui.setStatic(url, meta);
  }

  function applyStatic(ui) {
    if (!ui.static) return;
    setStatic(ui.static, staticMetaOf(ui));
  }

  function syncMapButtons() {
    var mode = XL.map.viewMode();
    var b2 = XL.$('#btnMap2D'), b3 = XL.$('#btnMap3D');
    if (b2) b2.classList.toggle('is-on', mode !== '3D');
    if (b3) b3.classList.toggle('is-on', mode === '3D');
  }

  async function initMap() {
    if (!XL.hasMap()) {
      XL.ui.mapFallback(true, '未配置「Web端 (JS API) Key」，配置后自动启用交互地图。');
      return false;
    }
    var stage = XL.$('#mapStage');
    if (!stage) return false;
    try {
      await XL.map.init(stage);
      XL.ui.mapFallback(false);
      syncMapButtons();
      return true;
    } catch (err) {
      XL.ui.mapFallback(true, err.message);
      return false;
    }
  }

  async function handleMapAction(m) {
    if (!m) return;
    if (m.action === 'clear') {
      XL.map.clearPois();
      XL.map.clearRoute();
      return;
    }
    if (m.action === 'mode') {
      XL.map.setViewMode(m.mode);
      syncMapButtons();
      return;
    }
    if (m.action === 'traffic') {
      var on = XL.map.toggleTraffic(m.trafficOn);
      var btn = XL.$('#btnTraffic');
      if (btn) btn.classList.toggle('is-on', on);
      return;
    }
    if (m.action === 'route' && m.path && m.path.length > 1) {
      XL.map.drawRoute([{ path: m.path, mode: 'driving', label: '路线', steps: [] }], null, 0);
      return;
    }
    if (m.location) {
      XL.map.setCenter(m.location, m.zoom || 16);
      if (m.action === 'locate') XL.map.openInfo(m.location, '当前设备位置');
    }
  }

  async function applyMap(m) {
    if (!m) return;
    if (!XL.hasMap()) {
      XL.ui.mapFallback(true, '未配置「Web端 (JS API) Key」，配置后自动启用交互地图。');
      return;
    }
    try {
      if (!XL.map.isReady()) {
        var ok = await initMap();
        if (!ok) return;
      }
      XL.ui.mapFallback(false);
      if (m.action) await handleMapAction(m);
      if (m.pois) XL.map.showPois(m.pois);
      if (m.markers && !m.pois) XL.map.showPois(m.markers);
      if (m.center) XL.map.setCenter(m.center, m.zoom);
      if (m.routes) XL.map.drawRoute(m.routes, m.endpoints, m.index || 0);
    } catch (err) {
      XL.ui.mapFallback(true, err.message);
    }
  }

  async function loadSubwayPanel(input) {
    var value = String(input || '').trim();
    try {
      XL.ui.subwayPlaceholder(true, '正在加载地铁图', '首次加载需下载高德地铁图 SDK');
      var adcode = value;
      if (!/^\d{4,6}$/.test(value)) {
        if (!XL.hasWeb()) {
          XL.ui.subwayPlaceholder(true, '需要城市编码', '未配置 Web服务 Key，无法把城市名解析为 adcode。可在设置中填写，或选择带编码的城市。');
          return;
        }
        var g = await XL.amap.geocode(value || XL.city(), '');
        adcode = String(g.adcode || '').slice(0, 4);
      }
      await XL.subway.load(adcode);
      XL.ui.subwayPlaceholder(false);
      if (!subwayCitiesLoaded) {
        subwayCitiesLoaded = true;
        XL.subway.cities().then(function (list) {
          var sel = XL.$('#subwayCity');
          if (!sel || !list.length) return;
          sel.innerHTML = '<option value="">默认城市（' + XL.escapeHtml(XL.city()) + '）</option>' + list.map(function (c) {
            return '<option value="' + XL.escapeHtml(c.adcode) + '">' + XL.escapeHtml(c.name) + '</option>';
          }).join('');
          var hit = list.filter(function (c) { return c.name.indexOf(XL.city()) >= 0; })[0];
          if (hit) sel.value = hit.adcode;
        });
      }
    } catch (err) {
      XL.ui.subwayPlaceholder(true, '地铁图加载失败', err.message);
    }
  }

  function applyUI(ui) {
    if (!ui) return;
    if (ui.static) applyStatic(ui);
    if (ui.map) applyMap(ui.map);
    if (ui.kind === 'map') applyMap(ui.payload);
    if (ui.kind === 'subway') loadSubwayPanel(ui.payload.adcode || ui.payload.city);
  }

  function onTool(t) {
    XL.ui.trace(t);
    if (!t.ok) return;
    XL.ui.showCard(t.ui);
    applyUI(t.ui);
  }

  /* ------------------------------ 对话 ------------------------------ */
  async function send(text) {
    if (busy) return;
    var content = String(text || '').trim();
    if (!content) return;
    hideCover();
    busy = true;
    setBusy(true);
    XL.ui.addUser(content);
    XL.ui.typing(true);

    var ctx = { city: XL.city(), userLocation: userLocation, history: messages.slice(-10) };
    var answer = '';
    try {
      var res = await XL.agent.run(content, ctx, { onTool: onTool });
      answer = (res && res.text) || '';
      XL.ui.typing(false);
      if (answer) XL.ui.addBot(answer);
      else XL.ui.noteInBot('没有获得有效回答，请换个说法再试一次。', 'warn');
    } catch (err) {
      XL.ui.typing(false);
      XL.ui.noteInBot((err && err.message) || '请求失败，请稍后重试', 'err');
    } finally {
      XL.ui.typing(false);
      busy = false;
      setBusy(false);
    }

    if (answer) {
      messages.push({ role: 'user', content: content });
      messages.push({ role: 'assistant', content: answer });
      if (messages.length > 20) messages = messages.slice(messages.length - 20);
    }
  }

  function newChat() {
    messages = [];
    welcome();
    XL.ui.clearTrace();
    XL.toast('已开始新对话');
  }

  function autoGrow(el) {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 132) + 'px';
  }

  function refreshStatic() {
    if (!lastStatic) {
      XL.toast('还没有静态地图，先问一个地点或路线');
      return;
    }
    var base = lastStatic.replace(/([?&])_t=\d+/g, '');
    var sep = base.indexOf('?') >= 0 ? '&' : '?';
    setStatic(base + sep + '_t=' + Date.now(), lastStaticMeta);
    XL.toast('静态地图已刷新');
  }

  async function locateMe() {
    if (!XL.hasMap()) {
      XL.toast('需要配置「Web端 (JS API) Key」才能定位', 'err');
      return;
    }
    try {
      if (!XL.map.isReady()) {
        var ok = await initMap();
        if (!ok) return;
      }
      var loc = await XL.map.locate();
      userLocation = loc;
      XL.map.setCenter(loc, 16);
      XL.map.openInfo(loc, '当前设备位置', XL.toCoordStr(loc));
      XL.toast('已定位到当前设备位置', 'ok');
    } catch (err) {
      XL.toast(err.message, 'err');
    }
  }

  /* ------------------------------ 事件 ------------------------------ */
  function bindEvents() {
    var form = XL.$('#chatForm');
    var input = XL.$('#input');

    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var text = input ? input.value : '';
        if (input) { input.value = ''; autoGrow(input); }
        send(text);
      });
    }

    if (input) {
      input.addEventListener('input', function () { autoGrow(input); });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          if (form && form.requestSubmit) form.requestSubmit();
          else if (form) form.dispatchEvent(new Event('submit', { cancelable: true }));
        }
      });
    }

    var chips = XL.$('#chips');
    if (chips) {
      chips.addEventListener('click', function (e) {
        var btn = e.target.closest('.chip-btn');
        if (btn) send(btn.textContent.trim());
      });
    }

    var coverStart = XL.$('#coverStart');
    if (coverStart) coverStart.addEventListener('click', function () {
      if (input) input.focus();
    });
    var coverDemo = XL.$('#coverDemo');
    if (coverDemo) coverDemo.addEventListener('click', function () {
      if (!input) return;
      input.value = '从杭州东站到西湖怎么走';
      autoGrow(input);
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });

    var gear = XL.$('#btnSettings');
    if (gear) gear.addEventListener('click', openSettings);
    var modal = XL.$('#settingsModal');
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target.getAttribute('data-close')) closeSettings();
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeSettings();
    });

    var save = XL.$('#btnSave');
    if (save) save.addEventListener('click', saveSettings);
    var reset = XL.$('#btnReset');
    if (reset) reset.addEventListener('click', resetSettings);
    var theme = XL.$('#btnTheme');
    if (theme) theme.addEventListener('click', toggleTheme);
    var fresh = XL.$('#btnNew');
    if (fresh) fresh.addEventListener('click', newChat);
    var traceClear = XL.$('#btnTraceClear');
    if (traceClear) traceClear.addEventListener('click', XL.ui.clearTrace);
    var staticRefresh = XL.$('#btnStaticRefresh');
    if (staticRefresh) staticRefresh.addEventListener('click', refreshStatic);

    var b2 = XL.$('#btnMap2D');
    if (b2) b2.addEventListener('click', async function () {
      if (!XL.map.isReady() && !(await initMap())) return;
      XL.map.setViewMode('2D');
      syncMapButtons();
    });
    var b3 = XL.$('#btnMap3D');
    if (b3) b3.addEventListener('click', async function () {
      if (!XL.map.isReady() && !(await initMap())) return;
      XL.map.setViewMode('3D');
      syncMapButtons();
    });
    var traffic = XL.$('#btnTraffic');
    if (traffic) traffic.addEventListener('click', async function () {
      if (!XL.map.isReady() && !(await initMap())) return;
      var on = XL.map.toggleTraffic();
      traffic.classList.toggle('is-on', on);
      XL.toast(on ? '路况图层已开启' : '路况图层已关闭');
    });
    var locate = XL.$('#btnLocate');
    if (locate) locate.addEventListener('click', locateMe);

    var subwayBtn = XL.$('#btnSubwayLoad');
    if (subwayBtn) subwayBtn.addEventListener('click', function () {
      var sel = XL.$('#subwayCity');
      loadSubwayPanel(sel && sel.value ? sel.value : XL.city());
    });
    var subwaySel = XL.$('#subwayCity');
    if (subwaySel) subwaySel.addEventListener('change', function () {
      if (subwaySel.value) loadSubwayPanel(subwaySel.value);
    });

    XL.ui.onRouteSelect = function (index, payload) {
      if (!XL.map.isReady() || !payload) return;
      XL.map.drawRoute(payload.routes, {
        origin: payload.origin.location,
        destination: payload.destination.location
      }, index);
      var r = payload.routes[index];
      if (r) XL.toast((r.label || '方案') + '：' + XL.fmtDistance(r.distance) + ' · ' + XL.fmtDuration(r.duration));
    };
  }

  function init() {
    XL.loadConfig();
    var savedTheme = 'light';
    try { savedTheme = localStorage.getItem(THEME_KEY) || 'light'; } catch (e) { /* ignore */ }
    applyTheme(savedTheme);

    XL.ui.bind();
    refreshStatus();
    bindEvents();
    welcome();

    if (!XL.hasWeb()) {
      XL.ui.staticPlaceholder('在「设置」中填写高德 Web服务 Key 后，检索地点或规划路线会自动生成静态地图。');
    }
    if (XL.hasMap()) {
      setTimeout(function () { initMap(); }, 260);
    } else {
      XL.ui.mapFallback(true, '未配置「Web端 (JS API) Key」，配置后自动启用交互地图。');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
