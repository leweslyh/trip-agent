/* 配置管理：所有密钥仅存于本机 localStorage */
(function () {
  'use strict';

  var DEFAULTS = {
    llmKey: '', llmBase: 'https://api.deepseek.com', llmModel: 'deepseek-chat',
    webKey: '', mapKey: '', securityCode: '', city: '杭州'
  };
  var HARDCODED = {};
  var STORE_KEY = 'xl-config-v1';
  var config = Object.assign({}, DEFAULTS);

  function clean(obj) {
    var out = {};
    Object.keys(DEFAULTS).forEach(function (k) {
      var v = obj && obj[k];
      out[k] = typeof v === 'string' ? v.trim() : DEFAULTS[k];
    });
    return out;
  }

  function loadConfig() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { saved = null; }
    var merged = Object.assign({}, DEFAULTS, HARDCODED || {}, saved || {});
    var safe = clean(merged);
    Object.keys(safe).forEach(function (k) { config[k] = safe[k]; });
    return config;
  }

  function saveConfig(patch) {
    Object.keys(patch || {}).forEach(function (k) {
      if (k in DEFAULTS) config[k] = typeof patch[k] === 'string' ? patch[k].trim() : patch[k];
    });
    try { localStorage.setItem(STORE_KEY, JSON.stringify(clean(config))); } catch (e) { /* 隐私模式忽略 */ }
    return config;
  }

  function resetConfig() {
    Object.assign(config, clean(HARDCODED));
    try { localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
    return config;
  }

  var XL = window.XL = window.XL || {};
  XL.config = config;
  XL.DEFAULTS = DEFAULTS;
  XL.loadConfig = loadConfig;
  XL.saveConfig = saveConfig;
  XL.resetConfig = resetConfig;
  XL.hasLLM = function () { return Boolean((config.llmKey || '').trim()); };
  XL.hasWeb = function () { return Boolean((config.webKey || '').trim()); };
  XL.hasMap = function () { return Boolean((config.mapKey || '').trim()); };
  XL.webKey = function () { return (config.webKey || '').trim(); };
  XL.mapKey = function () { return (config.mapKey || '').trim(); };
  XL.securityCode = function () { return (config.securityCode || '').trim(); };
  XL.city = function () { return (config.city || '杭州').trim() || '杭州'; };
})();
