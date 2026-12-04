/* 界面渲染：对话、结果卡片、工具轨迹、右侧面板状态 */
(function () {
  'use strict';

  var XL = window.XL = window.XL || {};
  var esc = XL.escapeHtml;
  var typingEl = null;

  function chatEl() { return XL.$('#chat'); }

  function scrollBottom() {
    var el = chatEl();
    if (el) el.scrollTop = el.scrollHeight;
  }

  function addUser(text) {
    var el = chatEl();
    if (!el) return;
    var wrap = document.createElement('div');
    wrap.className = 'msg msg-user';
    wrap.innerHTML = '<div class="bubble">' + esc(text) + '</div>';
    el.appendChild(wrap);
    scrollBottom();
  }

  function addBot(content, isHtml) {
    var el = chatEl();
    if (!el) return null;
    var wrap = document.createElement('div');
    wrap.className = 'msg msg-bot';
    wrap.innerHTML = '<div class="msg-avatar">途</div><div class="bubble">' +
      (isHtml ? content : XL.md(content)) + '</div>';
    el.appendChild(wrap);
    scrollBottom();
    return wrap;
  }

  function addNote(text, type) {
    var note = document.createElement('div');
    note.className = 'note ' + (type ? 'note-' + type : 'note-info');
    note.textContent = text;
    return note;
  }

  function noteInBot(text, type) {
    var wrap = addBot('', true);
    if (!wrap) return;
    wrap.querySelector('.bubble').appendChild(addNote(text, type));
    scrollBottom();
  }

  function typing(on) {
    var el = chatEl();
    if (!el) return;
    if (on) {
      if (typingEl) return;
      typingEl = document.createElement('div');
      typingEl.className = 'msg msg-bot';
      typingEl.innerHTML = '<div class="msg-avatar">途</div><div class="bubble">' +
        '<span class="typing"><i></i><i></i><i></i></span></div>';
      el.appendChild(typingEl);
      scrollBottom();
    } else if (typingEl) {
      typingEl.remove();
      typingEl = null;
    }
  }

  function clear() {
    var el = chatEl();
    if (el) el.innerHTML = '';
    typingEl = null;
  }

  /* ------------------------------ 卡片 ------------------------------ */
  function weatherCard(w) {
    if (w.type === 'live') {
      return '<div class="card"><div class="card-head"><span class="card-title">' + esc(w.city) +
        ' 实时天气</span><span class="badge badge-green">实况</span></div><div class="card-body">' +
        '<div class="kv"><dt>天气</dt><dd>' + esc(w.weather) + '</dd></div>' +
        '<div class="kv"><dt>气温</dt><dd>' + w.temperature + ' ℃</dd></div>' +
        '<div class="kv"><dt>湿度</dt><dd>' + w.humidity + ' %</dd></div>' +
        '<div class="kv"><dt>风力</dt><dd>' + esc(w.windDirection) + '风 ' + esc(w.windPower) + ' 级</dd></div>' +
        '<div class="kv"><dt>发布</dt><dd>' + esc(w.reporttime) + '</dd></div>' +
        '</div></div>';
    }
    var today = w.casts[0] || {};
    var list = (w.casts || []).slice(0, 4).map(function (c) {
      return '<div class="fc"><b>' + esc(c.date.slice(5)) + '</b><span>' + esc(c.week || '') + '</span>' +
        '<em>' + esc(c.dayWeather) + '</em><span>' + c.nightTemp + '~' + c.dayTemp + '℃</span></div>';
    }).join('');
    return '<div class="card"><div class="card-head"><span class="card-title">' + esc(w.city) +
      ' 天气预报</span><span class="badge">' + today.dayTemp + '℃</span></div><div class="card-body">' +
      '<div class="forecast">' + list + '</div>' +
      '<div class="kv" style="margin-top:8px"><dt>发布</dt><dd>' + esc(w.reporttime) + ' · 高德天气</dd></div>' +
      '</div></div>';
  }

  function poisCard(p) {
    var list = (p.pois || []).map(function (poi, i) {
      var dist = poi.distance != null ? XL.fmtDistance(poi.distance) : '';
      return '<li><span class="poi-idx">' + (i + 1) + '</span><div class="poi-main">' +
        '<div class="poi-name">' + esc(poi.name) + '</div>' +
        '<div class="poi-sub">' + esc(poi.address || poi.type || '暂无地址') + '</div></div>' +
        (dist ? '<span class="poi-dist">' + dist + '</span>' : '') + '</li>';
    }).join('');
    var title = p.keyword ? '「' + p.keyword + '」' : '周边地点';
    var sub = p.radius ? '周边 ' + p.radius + ' 米' : (p.city || '');
    return '<div class="card"><div class="card-head"><span class="card-title">' + esc(title) +
      '</span><span class="badge">' + (p.pois || []).length + ' 个</span></div>' +
      '<div class="card-body"><div class="poi-sub" style="margin-bottom:6px">' + esc(sub || '高德 POI') + '</div>' +
      '<ul class="card-list">' + list + '</ul></div></div>';
  }

  function placeCard(p, title) {
    return '<div class="card"><div class="card-head"><span class="card-title">' + esc(title || '地点解析') +
      '</span><span class="badge badge-green">已定位</span></div><div class="card-body">' +
      '<div class="kv"><dt>名称</dt><dd>' + esc(p.name || p.formatted || '—') + '</dd></div>' +
      (p.address ? '<div class="kv"><dt>地址</dt><dd>' + esc(p.address) + '</dd></div>' : '') +
      '<div class="kv"><dt>坐标</dt><dd>' + XL.toCoordStr(p.location) + '</dd></div>' +
      (p.adcode ? '<div class="kv"><dt>adcode</dt><dd>' + esc(p.adcode) + '</dd></div>' : '') +
      '</div></div>';
  }

  function addressCard(p) {
    return '<div class="card"><div class="card-head"><span class="card-title">' + esc(XL.toCoordStr(p.location)) +
      '</span><span class="badge">逆地理编码</span></div><div class="card-body">' +
      '<div class="kv"><dt>地址</dt><dd>' + esc(p.formatted || '—') + '</dd></div>' +
      '<div class="kv"><dt>区域</dt><dd>' + esc((p.province || '') + (p.city || '') + (p.district || '') + (p.township || '')) + '</dd></div>' +
      (p.pois && p.pois.length ? '<div class="kv"><dt>周边</dt><dd>' + esc(p.pois.join('、')) + '</dd></div>' : '') +
      '</div></div>';
  }

  function locationCard(p) {
    return '<div class="card"><div class="card-head"><span class="card-title">IP 定位</span><span class="badge">城市级</span></div>' +
      '<div class="card-body">' +
      '<div class="kv"><dt>地区</dt><dd>' + esc(p.label || '—') + '</dd></div>' +
      (p.adcode ? '<div class="kv"><dt>adcode</dt><dd>' + esc(p.adcode) + '</dd></div>' : '') +
      '<div class="kv"><dt>说明</dt><dd>基于网络出口 IP 的城市级定位，精度有限</dd></div>' +
      '</div></div>';
  }

  function stepsHtml(route) {
    var steps = (route.steps || []).filter(function (s) {
      return s.distance > 0 || s.instruction;
    }).slice(0, 30);
    if (!steps.length) return '<li>暂无详细路段</li>';
    return steps.map(function (s) {
      return '<li>' + esc(s.instruction || s.road || '前行') +
        (s.distance ? '（' + XL.fmtDistance(s.distance) + '）' : '') + '</li>';
    }).join('');
  }

  function routeCard(p) {
    var opts = (p.routes || []).map(function (r, i) {
      return '<button class="route-opt' + (i === 0 ? ' is-on' : '') + '" type="button" data-route-index="' + i + '">' +
        '<span class="ro-main"><span class="ro-title">' + esc(r.label || ('方案 ' + (i + 1))) + '</span>' +
        '<span class="ro-sub">' + XL.fmtDistance(r.distance) + ' · ' + esc(XL.tools.MODE_CN[r.mode] || '') +
        (r.cost ? ' · 约 ' + r.cost + ' 元' : '') + '</span></span>' +
        '<span class="ro-num"><b>' + XL.fmtDuration(r.duration) + '</b><span>' + XL.fmtArriveTime(r.duration) + ' 到达</span></span>' +
        '</button>';
    }).join('');
    return '<div class="card" data-kind="route"><div class="card-head">' +
      '<span class="card-title">' + esc(p.origin.name) + ' → ' + esc(p.destination.name) + '</span>' +
      '<span class="badge">' + esc(XL.tools.MODE_CN[p.mode] || p.mode) + '</span></div>' +
      '<div class="card-body"><div class="route-opts">' + opts + '</div>' +
      '<ol class="steps" data-steps>' + stepsHtml(p.routes[0]) + '</ol></div></div>';
  }

  function staticCard(p) {
    return '<div class="card"><div class="card-head"><span class="card-title">静态地图</span>' +
      '<span class="badge">Web服务</span></div><div class="card-body">' +
      '<div class="kv"><dt>中心</dt><dd>' + XL.toCoordStr(p.center) + '</dd></div>' +
      '<div class="kv"><dt>缩放</dt><dd>' + p.zoom + '</dd></div>' +
      '<div class="kv"><dt>标注</dt><dd>' + (p.markers ? p.markers.length : 0) + ' 个</dd></div>' +
      '<div style="margin-top:8px"><a class="btn btn-ghost" href="' + esc(p.url) + '" target="_blank" rel="noopener">查看原图</a></div>' +
      '</div></div>';
  }

  function mapCard(p) {
    var text = {
      show: '已切换到交互地图面板', center: '交互地图已居中到指定位置', markers: '已在地图上标注点位',
      route: '已在地图上绘制路线', mode: '地图视角已切换为 ' + (p.mode || ''), traffic: '路况图层已更新', clear: '地图图层已清除'
    }[p.action] || '交互地图已更新';
    return '<div class="card"><div class="card-head"><span class="card-title">交互地图</span>' +
      '<span class="badge badge-green">JS API 2.0</span></div><div class="card-body">' +
      '<div class="kv"><dt>操作</dt><dd>' + esc(text) + '</dd></div>' +
      (p.location ? '<div class="kv"><dt>坐标</dt><dd>' + XL.toCoordStr(p.location) + '</dd></div>' : '') +
      '</div></div>';
  }

  function subwayCard(p) {
    return '<div class="card"><div class="card-head"><span class="card-title">' + esc(p.city) + ' 地铁图</span>' +
      '<span class="badge">地铁图 API</span></div><div class="card-body">' +
      '<div class="kv"><dt>城市码</dt><dd>' + esc(p.adcode) + '</dd></div>' +
      '<div class="kv"><dt>位置</dt><dd>右侧「地铁图」面板</dd></div></div></div>';
  }

  function render(ui) {
    if (!ui || !ui.payload) return '';
    switch (ui.kind) {
      case 'weather': return weatherCard(ui.payload);
      case 'poi': return poisCard(ui.payload);
      case 'place': return placeCard(ui.payload, '地点解析');
      case 'address': return addressCard(ui.payload);
      case 'location': return locationCard(ui.payload);
      case 'route': return routeCard(ui.payload);
      case 'static': return staticCard(ui.payload);
      case 'map': return mapCard(ui.payload);
      case 'subway': return subwayCard(ui.payload);
      default: return '';
    }
  }

  var lastRoute = null;
  var lastRouteCard = null;

  function showCard(ui) {
    if (!ui || !ui.payload) return;
    var wrap = addBot('', true);
    if (!wrap) return;
    var bubble = wrap.querySelector('.bubble');
    bubble.insertAdjacentHTML('beforeend', render(ui));
    if (ui.kind === 'route') {
      lastRoute = ui.payload;
      lastRouteCard = bubble.querySelector('.card[data-kind="route"]');
    }
    scrollBottom();
  }

  function selectRoute(index) {
    if (!lastRoute || !lastRouteCard) return;
    var routes = lastRoute.routes || [];
    if (!routes[index]) return;
    XL.$$('.route-opt', lastRouteCard).forEach(function (btn, i) {
      btn.classList.toggle('is-on', i === index);
    });
    var steps = lastRouteCard.querySelector('[data-steps]');
    if (steps) steps.innerHTML = stepsHtml(routes[index]);
    if (typeof XL.ui.onRouteSelect === 'function') XL.ui.onRouteSelect(index, lastRoute);
  }

  /* ------------------------------ 轨迹 ------------------------------ */
  function trace(t) {
    var list = XL.$('#traceList');
    if (!list) return;
    var item = document.createElement('li');
    item.className = 'trace-item' + (t.ok ? '' : ' is-err');
    var argsText = Object.keys(t.args || {}).length ? JSON.stringify(t.args) : '{}';
    var result = t.ok ? (t.text || '已完成') : (t.error || '调用失败');
    item.innerHTML = '<div class="trace-top"><span class="trace-name">' + esc(t.label || t.name) +
      '</span><span class="trace-time">' + t.ms + ' ms</span></div>' +
      '<div class="trace-line">参数 ' + esc(argsText) + '</div>' +
      '<div class="trace-line">' + (t.ok ? '结果 ' : '错误 ') + esc(result) + '</div>';
    list.appendChild(item);
    list.scrollTop = list.scrollHeight;
    var empty = XL.$('#traceEmpty');
    if (empty) empty.hidden = true;
    var count = XL.$('#traceCount');
    if (count) count.textContent = String(list.children.length) + ' 次';
  }

  function clearTrace() {
    var list = XL.$('#traceList');
    if (list) list.innerHTML = '';
    var empty = XL.$('#traceEmpty');
    if (empty) empty.hidden = false;
    var count = XL.$('#traceCount');
    if (count) count.textContent = '0 次';
  }

  /* ------------------------------ 面板 ------------------------------ */
  function setStatic(url, meta) {
    var img = XL.$('#staticMapImg');
    var empty = XL.$('#staticMapEmpty');
    if (!img || !empty) return;
    img.hidden = false;
    empty.hidden = true;
    img.src = url;
    img.onerror = function () {
      img.hidden = true;
      empty.hidden = false;
      empty.innerHTML = '<strong>静态地图加载失败</strong><span>请检查 Web服务 Key 是否开通「静态地图」权限</span>';
    };
    var m = XL.$('#staticMeta');
    if (m && meta) m.textContent = meta;
  }

  function staticPlaceholder(text) {
    var img = XL.$('#staticMapImg');
    var empty = XL.$('#staticMapEmpty');
    if (img) img.hidden = true;
    if (!empty) return;
    empty.hidden = false;
    empty.innerHTML = '<strong>静态地图需要 Web服务 Key</strong><span>' + esc(text) + '</span>';
  }

  function mapFallback(show, text) {
    var el = XL.$('#mapFallback');
    if (!el) return;
    el.hidden = !show;
    if (show && text) el.innerHTML = '<strong>交互地图不可用</strong><span>' + esc(text) + '</span>';
  }

  function subwayPlaceholder(show, title, text) {
    var el = XL.$('#subwayEmpty');
    if (!el) return;
    el.hidden = !show;
    if (show) el.innerHTML = '<strong>' + esc(title || '地铁图未加载') + '</strong><span>' + esc(text || '') + '</span>';
  }

  function engineHint(text) { var el = XL.$('#engineHint'); if (el) el.textContent = text; }

  function bind() {
    var chat = chatEl();
    if (chat) {
      chat.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-route-index]');
        if (!btn) return;
        selectRoute(Number(btn.getAttribute('data-route-index')) || 0);
      });
    }
  }

  XL.ui = {
    bind: bind,
    addUser: addUser,
    addBot: addBot,
    addNote: addNote,
    noteInBot: noteInBot,
    typing: typing,
    clear: clear,
    showCard: showCard,
    render: render,
    trace: trace,
    clearTrace: clearTrace,
    setStatic: setStatic,
    staticPlaceholder: staticPlaceholder,
    mapFallback: mapFallback,
    subwayPlaceholder: subwayPlaceholder,
    engineHint: engineHint,
    scrollBottom: scrollBottom,
    onRouteSelect: null
  };

})();
