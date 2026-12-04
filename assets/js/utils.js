/* 通用工具 */
(function () {
  'use strict';

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /** 极简 Markdown：标题 / 列表 / 粗体 / 行内码 / 链接 / 分割线 */
  function md(text) {
    var src = String(text == null ? '' : text).replace(/\r\n/g, '\n').trim();
    if (!src) return '';
    var inline = function (s) {
      return escapeHtml(s)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    };
    var out = [];
    var list = null;
    var closeList = function () { if (list) { out.push('</' + list + '>'); list = null; } };
    src.split('\n').forEach(function (line) {
      var t = line.trim();
      if (!t) { closeList(); return; }
      var h = t.match(/^(#{1,4})\s+(.*)$/);
      if (h) { closeList(); out.push('<h3>' + inline(h[2]) + '</h3>'); return; }
      if (/^(-{3,}|\*{3,})$/.test(t)) { closeList(); out.push('<hr />'); return; }
      var ol = t.match(/^(\d+)[.、)]\s+(.*)$/);
      if (ol) {
        if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; }
        out.push('<li>' + inline(ol[2]) + '</li>');
        return;
      }
      var ul = t.match(/^[-*•]\s+(.*)$/);
      if (ul) {
        if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; }
        out.push('<li>' + inline(ul[1]) + '</li>');
        return;
      }
      closeList();
      out.push('<p>' + inline(t) + '</p>');
    });
    closeList();
    return out.join('');
  }

  function fmtDistance(m) {
    var n = Number(m);
    if (!isFinite(n) || n <= 0) return '—';
    return n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + ' 公里' : Math.round(n) + ' 米';
  }

  function fmtDuration(sec) {
    var n = Number(sec);
    if (!isFinite(n) || n <= 0) return '—';
    var m = Math.round(n / 60);
    if (m < 1) return '不到 1 分钟';
    if (m < 60) return m + ' 分钟';
    var h = Math.floor(m / 60);
    var rest = m % 60;
    return h + ' 小时' + (rest ? ' ' + rest + ' 分钟' : '');
  }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function fmtArriveTime(sec) {
    var n = Number(sec);
    if (!isFinite(n) || n <= 0) return '—';
    var d = new Date(Date.now() + n * 1000);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /** "lng,lat" / {lng,lat} / [lng,lat] -> {lng,lat} */
  function parseLocation(input) {
    if (!input) return null;
    if (typeof input === 'string') {
      var m = input.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
      if (!m) return null;
      var lng = Number(m[1]);
      var lat = Number(m[2]);
      if (!isFinite(lng) || !isFinite(lat)) return null;
      return { lng: lng, lat: lat };
    }
    if (Array.isArray(input) && input.length >= 2) {
      var a = Number(input[0]);
      var b = Number(input[1]);
      return isFinite(a) && isFinite(b) ? { lng: a, lat: b } : null;
    }
    if (typeof input === 'object' && input.lng != null && input.lat != null) {
      return { lng: Number(input.lng), lat: Number(input.lat) };
    }
    return null;
  }

  function toCoordStr(loc) {
    var p = parseLocation(loc);
    return p ? p.lng.toFixed(6) + ',' + p.lat.toFixed(6) : '';
  }

  function isCoord(text) { return Boolean(parseLocation(String(text || '').trim())); }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function debounce(fn, wait) {
    var timer = null;
    return function () {
      var args = arguments;
      var self = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(self, args); }, wait || 200);
    };
  }

  function toast(text, type) {
    var wrap = $('#toastWrap');
    if (!wrap) return;
    var el = document.createElement('div');
    el.className = 'toast' + (type ? ' toast-' + type : '');
    el.textContent = text;
    wrap.appendChild(el);
    setTimeout(function () {
      el.style.transition = 'opacity .2s ease';
      el.style.opacity = '0';
      setTimeout(function () { el.remove(); }, 220);
    }, 2600);
  }

  var XL = window.XL = window.XL || {};
  XL.$ = $;
  XL.$$ = $$;
  XL.escapeHtml = escapeHtml;
  XL.md = md;
  XL.fmtDistance = fmtDistance;
  XL.fmtDuration = fmtDuration;
  XL.fmtArriveTime = fmtArriveTime;
  XL.parseLocation = parseLocation;
  XL.toCoordStr = toCoordStr;
  XL.isCoord = isCoord;
  XL.sleep = sleep;
  XL.debounce = debounce;
  XL.toast = toast;
})();
