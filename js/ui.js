/**
 * ui.js —— 会话渲染层
 */
(function (global) {
  'use strict';

  var U = global.Util;
  var els = {};

  function bind() {
    els.chat = document.getElementById('chatScroll');
    els.welcome = document.getElementById('welcome');
    els.messages = document.getElementById('messages');
    els.toast = document.getElementById('toast');
  }

  /* ==================== 文本渲染 ==================== */

  function inline(text) {
    return text
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }

  /** 极简 Markdown：段落 / 无序列表 / 有序列表 / 加粗 / 行内代码 */
  function renderText(raw) {
    var lines = String(raw || '').split(/\r?\n/);
    var html = [];
    var listType = '';

    function closeList() {
      if (listType) { html.push('</' + listType + '>'); listType = ''; }
    }

    lines.forEach(function (line) {
      var t = line.trim();
      if (!t) { closeList(); return; }
      var ul = t.match(/^[-*•]\s+(.*)$/);
      var ol = t.match(/^\d+[.、)]\s+(.*)$/);
      if (ul || ol) {
        var want = ul ? 'ul' : 'ol';
        if (listType !== want) { closeList(); html.push('<' + want + '>'); listType = want; }
        html.push('<li>' + inline(U.escapeHtml(ul ? ul[1] : ol[1])) + '</li>');
        return;
      }
      if (/^#{1,4}\s+/.test(t)) {
        closeList();
        html.push('<h4>' + inline(U.escapeHtml(t.replace(/^#{1,4}\s+/, ''))) + '</h4>');
        return;
      }
      closeList();
      html.push('<p>' + inline(U.escapeHtml(t)) + '</p>');
    });
    closeList();
    return html.join('');
  }

  function scrollDown(force) {
    if (!els.chat) return;
    var near = els.chat.scrollHeight - els.chat.scrollTop - els.chat.clientHeight < 220;
    if (force || near) els.chat.scrollTop = els.chat.scrollHeight;
  }

  function hideWelcome() {
    if (els.welcome && !els.welcome.classList.contains('is-hidden')) {
      els.welcome.classList.add('is-hidden');
    }
  }

  /* ==================== 消息 ==================== */

  function addUser(text) {
    hideWelcome();
    var wrap = document.createElement('div');
    wrap.className = 'msg msg-user';
    wrap.innerHTML = '<div class="bubble">' + U.escapeHtml(text).replace(/\n/g, '<br>') + '</div>' +
      '<div class="avatar user-avatar">我</div>';
    els.messages.appendChild(wrap);
    scrollDown(true);
  }

  /** 创建 AI 消息容器，返回控制器 */
  function createAssistant() {
    hideWelcome();
    var wrap = document.createElement('div');
    wrap.className = 'msg msg-ai';
    wrap.innerHTML =
      '<div class="avatar ai-avatar">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">' +
      '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/></svg>' +
      '</div>' +
      '<div class="ai-body">' +
      '<div class="tool-trace"></div>' +
      '<div class="bubble typing"><i></i><i></i><i></i></div>' +
      '</div>';
    els.messages.appendChild(wrap);
    scrollDown(true);

    var trace = wrap.querySelector('.tool-trace');
    var bubble = wrap.querySelector('.bubble');
    var cards = document.createElement('div');
    cards.className = 'cards';
    wrap.querySelector('.ai-body').appendChild(cards);

    var tools = {};

    return {
      thinking: function () {
        bubble.classList.add('typing');
        if (!bubble.querySelector('i')) bubble.innerHTML = '<i></i><i></i><i></i>';
      },
      toolStart: function (payload) {
        var chip = document.createElement('div');
        chip.className = 'tool-chip running';
        chip.innerHTML = '<span class="spinner"></span><b>' + U.escapeHtml(payload.label) + '</b>' +
          '<span class="chip-args">' + U.escapeHtml(summarizeArgs(payload.args)) + '</span>';
        trace.appendChild(chip);
        tools[payload.id] = chip;
        scrollDown();
      },
      toolEnd: function (payload) {
        var chip = tools[payload.id];
        if (chip) {
          var ok = payload.result && payload.result.ok;
          chip.classList.remove('running');
          chip.classList.add(ok ? 'ok' : 'err');
          var icon = chip.querySelector('.spinner');
          if (icon) icon.outerHTML = '<span class="chip-dot"></span>';
          if (!ok) {
            var err = document.createElement('span');
            err.className = 'chip-error';
            err.textContent = payload.result && payload.result.error ? payload.result.error : '调用失败';
            chip.appendChild(err);
          }
        }
        if (payload.result && payload.result.ok) {
          renderCard(cards, payload.name, payload.result.data);
        }
        scrollDown();
      },
      finish: function (text) {
        bubble.classList.remove('typing');
        bubble.innerHTML = renderText(text);
        scrollDown();
      },
      fail: function (message) {
        bubble.classList.remove('typing');
        bubble.classList.add('error');
        bubble.innerHTML = '<strong>出错了</strong><p>' + U.escapeHtml(message) + '</p>' +
          '<p class="err-hint">请检查右上角「设置」中的 Key 与网络后重试。</p>';
        scrollDown(true);
      }
    };
  }

  function summarizeArgs(args) {
    if (!args) return '';
    var parts = [];
    ['keywords', 'center', 'place', 'origin', 'destination', 'city', 'address', 'mode'].forEach(function (k) {
      if (args[k]) parts.push(String(args[k]));
    });
    var s = parts.join(' → ');
    return s.length > 40 ? s.slice(0, 40) + '…' : s;
  }

  /* ==================== 结果卡片 ==================== */

  function renderCard(host, name, data) {
    if (!host || !data) return;
    var html = '';
    if (name === 'search_place' || name === 'search_around') html = placesCard(data);
    else if (name === 'plan_route') html = routeCard(data);
    else if (name === 'get_weather') html = weatherCard(data);
    else if (name === 'geocode' || name === 'locate_me') html = infoCard(data);
    else if (name === 'show_map' && data.image) html = mapCard(data);
    if (!html) return;

    var box = document.createElement('div');
    box.className = 'card';
    box.innerHTML = html;
    host.appendChild(box);

    // 点击地点卡片 → 地图聚焦
    box.querySelectorAll('[data-lnglat]').forEach(function (node) {
      node.addEventListener('click', function () {
        var ll = U.parseLngLat(node.getAttribute('data-lnglat'));
        if (ll && global.AmapKit.isReady()) {
          global.AmapKit.focus(ll, 16);
          toast('已在地图上定位：' + (node.getAttribute('data-name') || ''));
        }
      });
    });
  }

  function placesCard(data) {
    var list = data.places || [];
    var head = '<div class="card-head"><span class="card-icon">📍</span><b>' +
      (data.center ? '「' + U.escapeHtml(data.center) + '」周边' : '搜索结果') + '</b>' +
      '<span class="card-meta">共 ' + (data.count || list.length) + ' 个地点</span></div>';
    var items = list.map(function (p, i) {
      return '<button class="place-item" data-lnglat="' + p.lnglat.join(',') + '" data-name="' + U.escapeHtml(p.name) + '">' +
        '<span class="place-idx">' + (i + 1) + '</span>' +
        '<span class="place-main"><b>' + U.escapeHtml(p.name) + '</b>' +
        '<em>' + U.escapeHtml(p.address || '暂无地址') + '</em></span>' +
        '<span class="place-side">' + (p.distance ? U.distance(p.distance) : (p.tel || '')) + '</span>' +
        '</button>';
    }).join('');
    return head + '<div class="place-list">' + items + '</div>';
  }

  function routeCard(r) {
    var steps = (r.steps || []).slice(0, 5).map(function (s, i) {
      return '<li><i>' + (i + 1) + '</i><span>' + U.escapeHtml(s) + '</span></li>';
    }).join('');
    var meta = [
      '<span class="pill">' + U.escapeHtml(r.distance || '—') + '</span>',
      '<span class="pill">' + U.escapeHtml(r.duration || '—') + '</span>',
      r.tolls ? '<span class="pill">过路费 ' + U.escapeHtml(r.tolls) + '</span>' : ''
    ].join('');
    return '<div class="card-head"><span class="card-icon">🛣️</span><b>' + U.escapeHtml(r.origin) +
      ' → ' + U.escapeHtml(r.destination) + '</b><span class="card-meta">' + U.escapeHtml(r.mode) + '</span></div>' +
      '<div class="pill-row">' + meta + '</div>' +
      (steps ? '<ol class="step-list">' + steps + '</ol>' : '');
  }

  function weatherCard(w) {
    var rows = (w.forecast || []).map(function (f, i) {
      return '<div class="forecast-row' + (i === 0 ? ' today' : '') + '">' +
        '<span class="fc-date">' + U.escapeHtml(f.slice(0, 10)) + '</span>' +
        '<span class="fc-text">' + U.escapeHtml(f.slice(11)) + '</span></div>';
    }).join('');
    return '<div class="card-head"><span class="card-icon">🌤️</span><b>' + U.escapeHtml(w.city || '') + ' 天气</b>' +
      '<span class="card-meta">实况</span></div>' +
      '<div class="weather-now"><strong>' + U.escapeHtml(w.now || '') + '</strong>' +
      '<span>' + U.escapeHtml(w.wind || '') + (w.humidity ? ' · 湿度 ' + U.escapeHtml(w.humidity) : '') + '</span></div>' +
      '<div class="forecast">' + rows + '</div>';
  }

  function infoCard(d) {
    var rows = Object.keys(d).filter(function (k) { return d[k]; }).map(function (k) {
      var label = { address: '地点', formatted: '标准地址', location: '坐标', city: '城市', source: '来源' }[k] || k;
      return '<div class="kv"><span>' + label + '</span><b>' + U.escapeHtml(d[k]) + '</b></div>';
    }).join('');
    return '<div class="card-head"><span class="card-icon">🧭</span><b>位置信息</b></div>' +
      '<div class="kv-list">' + rows + '</div>';
  }

  function mapCard(d) {
    return '<div class="card-head"><span class="card-icon">🗺️</span><b>' + U.escapeHtml(d.place) + '</b>' +
      '<span class="card-meta">' + U.escapeHtml(d.mode || '') + '</span></div>' +
      '<img class="map-shot" src="' + d.image + '" alt="' + U.escapeHtml(d.place) + ' 地图">';
  }

  /* ==================== 提示条 ==================== */

  var toastTimer = null;
  function toast(message, type) {
    if (!els.toast) return;
    els.toast.textContent = message;
    els.toast.className = 'toast show' + (type ? ' ' + type : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.className = 'toast'; }, 2600);
  }

  function clearMessages() {
    if (els.messages) els.messages.innerHTML = '';
    if (els.welcome) els.welcome.classList.remove('is-hidden');
  }

  function setBusy(busy) {
    var btn = document.getElementById('sendBtn');
    if (btn) btn.disabled = !!busy;
    var input = document.getElementById('userInput');
    if (input) input.disabled = !!busy;
  }

  global.UI = {
    bind: bind,
    addUser: addUser,
    createAssistant: createAssistant,
    clearMessages: clearMessages,
    setBusy: setBusy,
    toast: toast,
    renderText: renderText
  };
})(window);
