/**
 * app.js —— 交互装配：设置、主题、会话、地图初始化
 */
(function (global) {
  'use strict';

  var history = [];
  var busy = false;

  var $ = function (id) { return document.getElementById(id); };

  /* ==================== 主题 ==================== */

  function applyTheme(theme) {
    var root = document.documentElement;
    root.setAttribute('data-theme', theme === 'light' ? 'light' : 'dark');
    var btn = $('themeBtn');
    if (btn) btn.setAttribute('aria-label', theme === 'light' ? '切换到深色' : '切换到浅色');
    try {
      global.AmapKit && global.AmapKit.getMap() &&
        global.AmapKit.getMap().setMapStyle(theme === 'light' ? 'amap://styles/normal' : 'amap://styles/darkblue');
    } catch (e) { /* ignore */ }
  }

  /* ==================== 状态提示 ==================== */

  function refreshStatus() {
    var ready = global.Store.ready();
    var chip = $('statusChip');
    var text = $('statusText');
    if (!chip || !text) return;

    var level = 'ok';
    var label = '已就绪';
    if (!ready.model) { level = 'warn'; label = '缺少模型 Key'; }
    else if (!ready.web) { level = 'warn'; label = '缺少高德 Key'; }
    else if (!ready.map) { level = 'mid'; label = '兜底模式'; }

    chip.className = 'status-chip ' + level;
    text.textContent = label;
    chip.title = ready.map ? 'JS API 2.0 地图已启用' : '未配置 JS API Key，使用静态地图与 REST 服务';
  }

  /* ==================== 会话 ==================== */

  function handleSend(text) {
    text = String(text || '').trim();
    if (!text || busy) return;

    if (!global.Store.ready().model) {
      global.UI.toast('请先在「设置」中填写 DeepSeek API Key', 'err');
      openSettings();
      return;
    }

    var input = $('userInput');
    if (input) { input.value = ''; input.style.height = 'auto'; }

    busy = true;
    global.UI.setBusy(true);
    global.UI.addUser(text);

    var assistant = global.UI.createAssistant();
    var finished = false;
    var fallbackText = '';

    global.Agent.run(text, history, function (evt) {
      if (evt.type === 'tool-start') assistant.toolStart(evt);
      else if (evt.type === 'tool-end') assistant.toolEnd(evt);
      else if (evt.type === 'thinking' && !finished) assistant.thinking();
    }).then(function (res) {
      finished = true;
      fallbackText = res.text;
      assistant.finish(res.text);
      history.push({ role: 'user', content: text });
      history.push({ role: 'assistant', content: res.text });
      if (history.length > 16) history = history.slice(-16);
    }).catch(function (err) {
      finished = true;
      assistant.fail((err && err.message) || String(err));
    }).then(function () {
      busy = false;
      global.UI.setBusy(false);
      if (input) input.focus();
      return fallbackText;
    });
  }

  /* ==================== 设置面板 ==================== */

  var FIELD_MAP = {
    deepseekKey: 'deepseekKey',
    deepseekBase: 'deepseekBase',
    deepseekModel: 'deepseekModel',
    proxyPrefix: 'proxyPrefix',
    amapWebKey: 'amapWebKey',
    amapJsKey: 'amapJsKey',
    amapSecurity: 'amapSecurity',
    defaultCity: 'defaultCity'
  };

  function openSettings() {
    var cfg = global.Store.get();
    Object.keys(FIELD_MAP).forEach(function (id) {
      var el = $(id);
      if (el) el.value = cfg[FIELD_MAP[id]] || '';
    });
    var modal = $('settingsModal');
    if (modal) modal.hidden = false;
  }

  function closeSettings() {
    var modal = $('settingsModal');
    if (modal) modal.hidden = true;
  }

  function collectSettings() {
    var out = {};
    Object.keys(FIELD_MAP).forEach(function (id) {
      var el = $(id);
      if (el) out[FIELD_MAP[id]] = el.value.trim();
    });
    return out;
  }

  function saveSettings() {
    var next = global.Store.save(collectSettings());
    applyTheme(next.theme);
    refreshStatus();
    closeSettings();
    global.UI.toast('设置已保存到本机浏览器');

    if (next.amapJsKey) {
      global.AmapKit.init().then(function () {
        hideMapPlaceholder();
        refreshStatus();
      }).catch(function (err) {
        showMapPlaceholder('JS API 地图加载失败：' + err.message, true);
        refreshStatus();
      });
    }
    if (next.defaultCity) global.AmapKit.setCity(next.defaultCity);
  }

  function testAmap() {
    var out = $('testResult');
    if (!out) return;
    out.className = 'test-result';
    out.textContent = '测试中…';
    global.Store.save(collectSettings());

    global.AmapKit.getWeather(global.Store.get().defaultCity)
      .then(function (w) {
        out.className = 'test-result ok';
        out.textContent = '高德 Web 服务正常：' + w.live.city + ' ' + w.live.weather + ' ' + w.live.temperature + '℃';
        return global.AmapKit.init();
      })
      .then(function (map) {
        if (map) global.UI.toast('JS API 地图已就绪');
        refreshStatus();
      })
      .catch(function (err) {
        out.className = 'test-result err';
        out.textContent = '高德接口异常：' + err.message;
      });
  }

  function testLLM() {
    var out = $('testResult');
    if (!out) return;
    out.className = 'test-result';
    out.textContent = '测试中…';
    global.Store.save(collectSettings());

    global.Agent.testLLM().then(function (res) {
      out.className = 'test-result ok';
      out.textContent = res.message;
    }).catch(function (err) {
      out.className = 'test-result err';
      out.textContent = '大模型连接失败：' + err.message;
    });
  }

  /* ==================== 地图占位 ==================== */

  function showMapPlaceholder(message, isError) {
    var box = $('mapPlaceholder');
    if (!box) return;
    box.hidden = false;
    box.classList.toggle('error', !!isError);
    var p = box.querySelector('p');
    if (p) p.textContent = message;
  }

  function hideMapPlaceholder() {
    var box = $('mapPlaceholder');
    if (box) box.hidden = true;
  }

  /* ==================== 启动 ==================== */

  function bindEvents() {
    var form = $('composerForm');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        handleSend($('userInput').value);
      });
    }

    var input = $('userInput');
    if (input) {
      input.addEventListener('input', function () {
        input.style.height = 'auto';
        input.style.height = Math.min(input.scrollHeight, 160) + 'px';
      });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          handleSend(input.value);
        }
      });
    }

    document.querySelectorAll('[data-query]').forEach(function (node) {
      node.addEventListener('click', function () {
        var q = node.getAttribute('data-query');
        if (input) { input.value = q; input.focus(); }
        handleSend(q);
      });
    });

    var bind = function (id, fn) {
      var el = $(id);
      if (el) el.addEventListener('click', fn);
    };

    bind('settingsBtn', openSettings);
    bind('closeSettings', closeSettings);
    bind('cancelSettings', closeSettings);
    bind('saveSettings', saveSettings);
    bind('testAmap', testAmap);
    bind('testLLM', testLLM);
    bind('resetBtn', function () {
      global.UI.clearMessages();
      history = [];
      global.AmapKit.clearOverlays();
      global.UI.toast('已新建对话');
    });
    bind('themeBtn', function () {
      var cur = global.Store.get().theme === 'light' ? 'dark' : 'light';
      global.Store.save({ theme: cur });
      applyTheme(cur);
    });
    bind('clearKeys', function () {
      global.Store.reset();
      Object.keys(FIELD_MAP).forEach(function (id) { if ($(id)) $(id).value = ''; });
      global.AmapKit.clearOverlays();
      refreshStatus();
      global.UI.toast('本地密钥已清除');
    });

    // 密码框显隐
    document.querySelectorAll('.eye-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = $(btn.getAttribute('data-target'));
        if (!target) return;
        target.type = target.type === 'password' ? 'text' : 'password';
      });
    });

    // 点击遮罩关闭
    var modal = $('settingsModal');
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeSettings();
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeSettings();
    });
  }

  function boot() {
    global.UI.bind();
    bindEvents();

    var cfg = global.Store.get();
    applyTheme(cfg.theme);
    if (cfg.defaultCity) global.AmapKit.setCity(cfg.defaultCity);
    refreshStatus();

    if (!cfg.amapJsKey) {
      showMapPlaceholder('填写「Web 端 (JS API)」Key 与安全密钥后，这里将显示可拖拽的交互地图', false);
      if (cfg.amapWebKey) {
        // 有 Web 服务 Key 时，先展示默认城市静态地图
        var city = cfg.defaultCity || '北京';
        global.AmapKit.geocode(city).then(function (g) {
          var url = global.AmapKit.staticMapUrl({ lnglat: g.lnglat, zoom: 10 });
          var shot = $('mapStatic');
          if (url && shot) { shot.src = url; shot.hidden = false; hideMapPlaceholder(); }
          global.AmapKit.setCity(g.city || city, g.lnglat);
        }).catch(function () { /* 静默失败 */ });
      }
    } else {
      global.AmapKit.init().then(function () {
        hideMapPlaceholder();
        refreshStatus();
      }).catch(function (err) {
        showMapPlaceholder('JS API 地图加载失败：' + err.message, true);
      });
    }

    if (!cfg.deepseekKey) {
      setTimeout(function () { global.UI.toast('首次使用请先在「设置」中填写 API Key'); }, 700);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
