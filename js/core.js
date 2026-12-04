(function () {
  'use strict';

  var TA = window.TA = window.TA || {};

  var STORAGE_SETTINGS = 'travel_assistant_settings_v1';
  var STORAGE_THEME = 'travel_assistant_theme_v1';
  var DEFAULT_SETTINGS = {
    deepseekKey: '',
    model: 'deepseek-chat',
    amapWebKey: '',
    amapJsKey: '',
    amapSecurityCode: ''
  };

  TA.$ = function (selector, root) { return (root || document).querySelector(selector); };
  TA.$$ = function (selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  };

  TA.escapeHtml = function (value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
    });
  };

  TA.escapeAttr = function (value) {
    return TA.escapeHtml(value).replace(/\n/g, ' ');
  };

  TA.formatText = function (text) {
    var safe = TA.escapeHtml(text == null ? '' : text).replace(/\r\n/g, '\n');
    if (!safe.trim()) return '';
    var blocks = safe.split(/\n{2,}/);
    return blocks.map(function (block) {
      var lines = block.split('\n');
      var listLines = lines.filter(function (line) { return /^\s*[-*•]\s+/.test(line); });
      if (listLines.length === lines.length && lines.length > 0) {
        return '<ul>' + lines.map(function (line) {
          return '<li>' + inline(line.replace(/^\s*[-*•]\s+/, '')) + '</li>';
        }).join('') + '</ul>';
      }
      return '<p>' + lines.map(function (line) { return inline(line); }).join('<br>') + '</p>';
    }).join('');
  };

  function inline(value) {
    return value
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }

  TA.uid = function (prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  };

  TA.nowTime = function (date) {
    var d = date || new Date();
    return [d.getHours(), d.getMinutes(), d.getSeconds()].map(function (n) {
      return String(n).padStart(2, '0');
    }).join(':');
  };

  TA.truncate = function (value, max) {
    var text = String(value == null ? '' : value);
    return text.length > max ? text.slice(0, max) + '…' : text;
  };

  TA.clamp = function (value, min, max) {
    var n = Number(value);
    if (!isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
  };

  TA.loadSettings = function () {
    var settings = Object.assign({}, DEFAULT_SETTINGS);
    try {
      var raw = localStorage.getItem(STORAGE_SETTINGS);
      if (raw) {
        var saved = JSON.parse(raw);
        Object.keys(DEFAULT_SETTINGS).forEach(function (key) {
          if (typeof saved[key] === 'string') settings[key] = saved[key];
        });
      }
    } catch (e) { /* localStorage 可能被浏览器禁用 */ }
    TA.state.settings = settings;
    return settings;
  };

  TA.saveSettings = function (next) {
    var settings = Object.assign({}, DEFAULT_SETTINGS, TA.state.settings || {}, next || {});
    TA.state.settings = settings;
    try { localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings)); } catch (e) {}
    return settings;
  };

  TA.clearSettings = function () {
    TA.state.settings = Object.assign({}, DEFAULT_SETTINGS);
    try { localStorage.removeItem(STORAGE_SETTINGS); } catch (e) {}
    return TA.state.settings;
  };

  TA.configStatus = function () {
    var s = TA.state.settings || DEFAULT_SETTINGS;
    return {
      deepseek: !!s.deepseekKey,
      web: !!s.amapWebKey,
      js: !!(s.amapJsKey && s.amapSecurityCode)
    };
  };

  TA.state = {
    settings: Object.assign({}, DEFAULT_SETTINGS),
    busy: false,
    context: [],
    trace: [],
    activeTab: 'interactive',
    mapView: '2D',
    mapData: null,
    staticData: null,
    subwayData: null,
    lastPois: [],
    lastRoute: null,
    interactiveMap: null,
    interactiveReady: false,
    jsScriptPromise: null,
    jsScriptKey: '',
    subwayScriptPromise: null,
    subwayScriptKey: '',
    subwayInstance: null,
    toastTimer: null,
    stopRequested: false
  };

  TA.initTheme = function () {
    var theme = 'light';
    try {
      var saved = localStorage.getItem(STORAGE_THEME);
      if (saved === 'dark' || saved === 'light') theme = saved;
    } catch (e) {}
    document.documentElement.setAttribute('data-theme', theme);
    return theme;
  };

  TA.toggleTheme = function () {
    var current = document.documentElement.getAttribute('data-theme') || 'light';
    var next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(STORAGE_THEME, next); } catch (e) {}
    return next;
  };

  TA.toast = function (message, type) {
    var el = TA.$('#toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast show' + (type ? ' ' + type : '');
    clearTimeout(TA.state.toastTimer);
    TA.state.toastTimer = setTimeout(function () { el.className = 'toast'; }, 3000);
  };

  TA.addTrace = function (entry) {
    var trace = Object.assign({
      id: TA.uid('trace'),
      name: '',
      label: '',
      args: {},
      status: 'running',
      startedAt: Date.now(),
      duration: 0,
      summary: '',
      result: null,
      error: ''
    }, entry || {});
    TA.state.trace.push(trace);
    if (TA.renderTrace) TA.renderTrace();
    return trace;
  };

  TA.updateTrace = function (id, patch) {
    var trace = TA.state.trace.find(function (item) { return item.id === id; });
    if (!trace) return null;
    Object.assign(trace, patch || {});
    if (trace.startedAt && trace.status !== 'running') {
      trace.duration = Date.now() - trace.startedAt;
    }
    if (TA.renderTrace) TA.renderTrace();
    return trace;
  };

  TA.clearTrace = function () {
    TA.state.trace = [];
    if (TA.renderTrace) TA.renderTrace();
  };

  TA.summarizeArgs = function (args) {
    if (!args || typeof args !== 'object') return '';
    try {
      var text = JSON.stringify(args);
      return TA.truncate(text, 180);
    } catch (e) {
      return '';
    }
  };
})();
