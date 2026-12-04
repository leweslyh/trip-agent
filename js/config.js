/**
 * config.js —— 配置存储与通用工具
 *
 * 配置来源优先级：localStorage（页面设置） > window.APP_CONFIG（可选的本地预置） > DEFAULTS
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'travel-agent.settings.v1';

  var DEFAULTS = {
    deepseekKey: '',
    deepseekBase: 'https://api.deepseek.com',
    deepseekModel: 'deepseek-chat',
    proxyPrefix: '',        // DeepSeek 直连遇 CORS 时的代理前缀（可留空）
    amapWebKey: '',         // 高德「Web 服务」Key：REST 接口
    amapJsKey: '',          // 高德「Web 端(JS API)」Key：交互地图与 JS 服务
    amapSecurity: '',       // JS API 安全密钥 securityJsCode
    defaultCity: '北京',
    theme: 'dark'
  };

  var preset = global.APP_CONFIG || {};

  function readSaved() {
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }

  var cache = null;

  var Store = {
    get: function () {
      if (cache) return cache;
      var saved = readSaved();
      cache = {};
      Object.keys(DEFAULTS).forEach(function (k) {
        var v = saved[k];
        if (v === undefined || v === null || v === '') v = preset[k];
        cache[k] = (v === undefined || v === null || v === '') ? DEFAULTS[k] : v;
      });
      cache.deepseekBase = String(cache.deepseekBase).replace(/\/+$/, '');
      return cache;
    },
    save: function (patch) {
      var next = Object.assign({}, Store.get(), patch || {});
      try {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch (e) { /* 隐私模式忽略 */ }
      cache = next;
      return next;
    },
    reset: function () {
      try { global.localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
      cache = null;
    },
    /** 配置完备度：model 大模型 / map JS API / web Web 服务 */
    ready: function () {
      var s = Store.get();
      return {
        model: !!s.deepseekKey,
        map: !!s.amapJsKey,
        web: !!(s.amapWebKey || s.amapJsKey)
      };
    }
  };

  var Util = {
    escapeHtml: function (str) {
      return String(str === null || str === undefined ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    },
    /** 米 → 友好文本 */
    distance: function (meters) {
      var n = Number(meters);
      if (!isFinite(n) || n <= 0) return '—';
      if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1) + ' 公里';
      return Math.round(n) + ' 米';
    },
    /** 秒 → 友好文本 */
    duration: function (seconds) {
      var n = Number(seconds);
      if (!isFinite(n) || n <= 0) return '—';
      var h = Math.floor(n / 3600);
      var m = Math.round((n % 3600) / 60);
      if (h > 0) return h + ' 小时' + (m ? ' ' + m + ' 分钟' : '');
      return m + ' 分钟';
    },
    /** 解析 "116.397,39.909" / [lng,lat] / {lng,lat} → [lng,lat] */
    parseLngLat: function (input) {
      if (Array.isArray(input) && input.length === 2) {
        var a0 = Number(input[0]), a1 = Number(input[1]);
        return isFinite(a0) && isFinite(a1) ? [a0, a1] : null;
      }
      if (input && typeof input === 'object' && input.lng !== undefined && input.lat !== undefined) {
        return [Number(input.lng), Number(input.lat)];
      }
      if (typeof input !== 'string') return null;
      var m = input.replace(/\s/g, '').match(/^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/);
      if (!m) return null;
      var lng = Number(m[1]), lat = Number(m[2]);
      if (Math.abs(lng) > 180 || Math.abs(lat) > 90) return null;
      return [lng, lat];
    },
    now: function () {
      var d = new Date();
      var p = function (v) { return v < 10 ? '0' + v : '' + v; };
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
        ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    },
    sleep: function (ms) {
      return new Promise(function (r) { setTimeout(r, ms); });
    }
  };

  global.Store = Store;
  global.Util = Util;
})(window);
