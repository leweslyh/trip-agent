/* ===================================================================
   app.js —— 界面交互与总线连接
   =================================================================== */
(function (global) {
  'use strict';

  var Trip = global.Trip = global.Trip || {};
  var Config = Trip.Config;
  var Bus = Trip.Bus;
  var Rest = Trip.Rest;
  var MapView = Trip.MapView;
  var Agent = Trip.Agent;

  var els = {};
  var state = {
    currentView: 'map',
    currentAgentBubble: null,
    mapMode: 'none',
    theme: 'light',
    traceCount: 0,
    traceCards: {}
  };

  function $(id) { return document.getElementById(id); }

  function cacheDom() {
    els.pillAi = $('pillAi');
    els.pillRest = $('pillRest');
    els.pillMap = $('pillMap');
    els.btnTheme = $('btnTheme');
    els.btnClear = $('btnClear');
    els.btnConfig = $('btnConfig');
    els.chatScroll = $('chatScroll');
    els.welcome = $('welcome');
    els.input = $('input');
    els.btnSend = $('btnSend');
    els.traceBadge = $('traceBadge');
    els.traceList = $('traceList');
    els.traceEmpty = $('traceEmpty');
    els.btnClearTrace = $('btnClearTrace');
    els.weatherCard = $('weatherCard');
    els.wcCity = $('wcCity');
    els.wcDesc = $('wcDesc');
    els.wcTemp = $('wcTemp');
    els.wcMeta = $('wcMeta');
    els.wcForecast = $('wcForecast');
    els.wcFoot = $('wcFoot');
    els.routeCard = $('routeCard');
    els.rcMode = $('rcMode');
    els.rcDist = $('rcDist');
    els.rcTime = $('rcTime');
    els.rcSteps = $('rcSteps');
    els.rcClose = $('rcClose');
    els.btnZoomIn = $('btnZoomIn');
    els.btnZoomOut = $('btnZoomOut');
    els.btnReset = $('btnReset');
    els.btnViewMode = $('btnViewMode');
    els.modal = $('modal');
    els.fDsKey = $('fDsKey');
    els.fDsModel = $('fDsModel');
    els.fDsBase = $('fDsBase');
    els.btnTestDs = $('btnTestDs');
    els.testDsRes = $('testDsRes');
    els.fAmapRest = $('fAmapRest');
    els.btnTestRest = $('btnTestRest');
    els.testRestRes = $('testRestRes');
    els.fAmapJs = $('fAmapJs');
    els.fAmapSecret = $('fAmapSecret');
    els.fCity = $('fCity');
    els.fViewMode = $('fViewMode');
    els.btnWipe = $('btnWipe');
    els.btnSaveCfg = $('btnSaveCfg');
    els.toastWrap = $('toastWrap');
  }

  /* ---------------------------- 通用 ---------------------------- */
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function make(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function toast(message, type) {
    if (!els.toastWrap) return;
    var node = make('div', 'toast' + (type ? ' ' + type : ''), message);
    els.toastWrap.appendChild(node);
    setTimeout(function () {
      if (node.parentNode) node.parentNode.removeChild(node);
    }, 2800);
  }

  function setPill(node, ok, text, warn) {
    if (!node) return;
    node.className = 'pill' + (ok ? ' ok' : warn ? ' warn' : '');
    var txt = node.querySelector('.pill-txt');
    if (txt) txt.textContent = text;
  }

  function updatePills() {
    setPill(els.pillAi, Config.hasDeepSeek(), Config.hasDeepSeek() ? 'DeepSeek 已配置' : 'DeepSeek 未配置');
    setPill(els.pillRest, Config.hasRest(), Config.hasRest() ? '高德服务 Key 已配置' : '高德服务 Key 未配置');
    var mapText = state.mapMode === 'interactive' ? '交互地图已就绪'
      : state.mapMode === 'static' ? '静态地图模式'
        : state.mapMode === 'loading' ? '地图加载中…' : '地图未初始化';
    setPill(els.pillMap, state.mapMode === 'interactive' || state.mapMode === 'static', mapText, state.mapMode === 'loading');
  }

  function scrollBottom() {
    if (els.chatScroll) els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
  }

  /* ---------------------------- Markdown ---------------------------- */
  function inlineMd(text) {
    return String(text)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  }

  function renderMarkdown(src) {
    var parts = String(src == null ? '' : src).split(/```/);
    var html = '';

    parts.forEach(function (part, idx) {
      if (idx % 2 === 1) {
        html += '<pre class="code"><code>' + escapeHtml(part.replace(/^[a-zA-Z]+\n/, '')) + '</code></pre>';
        return;
      }

      var buf = [];
      var listType = null;
      function flush() {
        if (buf.length) {
          html += '<p>' + buf.join('<br>') + '</p>';
          buf = [];
        }
        if (listType) {
          html += '</' + listType + '>';
          listType = null;
        }
      }

      part.split(/\n/).forEach(function (line) {
        var t = line.trim();
        var bullet = t.match(/^[-*]\s+(.*)$/);
        var ordered = t.match(/^\d+[.)]\s+(.*)$/);
        if (bullet) {
          flush();
          if (listType !== 'ul') { html += '<ul>'; listType = 'ul'; }
          html += '<li>' + inlineMd(escapeHtml(bullet[1])) + '</li>';
          return;
        }
        if (ordered) {
          flush();
          if (listType !== 'ol') { html += '<ol>'; listType = 'ol'; }
          html += '<li>' + inlineMd(escapeHtml(ordered[1])) + '</li>';
          return;
        }
        if (!t) { flush(); return; }
        buf.push(inlineMd(escapeHtml(t)));
      });
      flush();
    });

    return html || '';
  }

  /* ---------------------------- 对话 ---------------------------- */
  function appendMessage(role, text, isHtml) {
    var wrap = make('div', 'msg ' + role);
    var avatar = make('div', 'avatar', role === 'user' ? '我' : '行');
    var bubble = make('div', 'bubble');
    if (isHtml) bubble.innerHTML = text;
    else bubble.textContent = text;
    wrap.appendChild(avatar);
    wrap.appendChild(bubble);
    els.chatScroll.appendChild(wrap);
    scrollBottom();
    return bubble;
  }

  function appendAgentBubble() {
    var wrap = make('div', 'msg agent');
    var avatar = make('div', 'avatar', '行');
    var bubble = make('div', 'bubble');
    var answer = make('div', 'answer');
    answer.innerHTML = '<span class="caret"></span> 正在思考…';
    var trace = make('div', 'trace');
    bubble.appendChild(answer);
    bubble.appendChild(trace);
    wrap.appendChild(avatar);
    wrap.appendChild(bubble);
    els.chatScroll.appendChild(wrap);
    scrollBottom();
    return bubble;
  }

  function setAgentAnswer(bubble, html, isError) {
    if (!bubble) return;
    var answer = bubble.querySelector('.answer');
    if (!answer) return;
    answer.innerHTML = html;
    if (isError) bubble.classList.add('err');
  }

  function autoGrow() {
    if (!els.input) return;
    els.input.style.height = 'auto';
    els.input.style.height = Math.min(els.input.scrollHeight, 120) + 'px';
  }

  function setBusy(busy) {
    if (els.input) els.input.disabled = busy;
    if (els.btnSend) els.btnSend.disabled = busy;
    if (els.btnClear) els.btnClear.disabled = busy;
  }

  function sendMessage(text) {
    text = String(text || '').trim();
    if (!text) return;
    if (Agent.isBusy()) { toast('请等待上一条消息处理完成'); return; }
    if (!Config.hasDeepSeek()) {
      toast('请先在「配置」中填写 DeepSeek API Key', 'err');
      Bus.emit('config:open');
      return;
    }

    if (els.welcome) els.welcome.hidden = true;
    appendMessage('user', text, false);
    els.input.value = '';
    autoGrow();

    var bubble = appendAgentBubble();
    state.currentAgentBubble = bubble;
    setBusy(true);

    Agent.send(text).then(function (answer) {
      setAgentAnswer(bubble, renderMarkdown(answer), false);
    }).catch(function (err) {
      setAgentAnswer(bubble, '<b>处理失败：</b>' + escapeHtml(err && err.message ? err.message : String(err)), true);
      toast('请求失败：' + (err && err.message ? err.message : '未知错误'), 'err');
    }).then(function () {
      state.currentAgentBubble = null;
      setBusy(false);
      scrollBottom();
    });
  }

  function clearChat() {
    if (Agent.isBusy()) return;
    Agent.reset();
    if (els.chatScroll) {
      var nodes = els.chatScroll.querySelectorAll('.msg');
      for (var i = 0; i < nodes.length; i++) nodes[i].parentNode.removeChild(nodes[i]);
    }
    if (els.welcome) els.welcome.hidden = false;
    state.currentAgentBubble = null;
    toast('对话已清空');
  }

  /* ---------------------------- 视图切换 ---------------------------- */
  function switchView(name) {
    if (!name || state.currentView === name) return;
    state.currentView = name;

    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle('active', tabs[i].getAttribute('data-view') === name);
    }
    var views = document.querySelectorAll('.view');
    for (var j = 0; j < views.length; j++) views[j].classList.remove('active');

    var map = $('viewMap');
    var metro = $('viewMetro');
    var trace = $('viewTrace');
    if (name === 'map' && map) map.classList.add('active');
    if (name === 'metro' && metro) metro.classList.add('active');
    if (name === 'trace' && trace) trace.classList.add('active');

    if (name === 'metro') {
      MapView.showSubway(Config.get().city || '深圳');
    }
  }

  function updateMapToolbar() {
    var interactive = state.mapMode === 'interactive';
    if (els.btnZoomIn) els.btnZoomIn.disabled = !interactive;
    if (els.btnZoomOut) els.btnZoomOut.disabled = !interactive;
    if (els.btnReset) els.btnReset.disabled = !interactive;
    if (els.btnViewMode) {
      els.btnViewMode.hidden = !interactive;
      els.btnViewMode.textContent = Config.get().viewMode === '3D' ? '2D' : '3D';
    }
  }

  /* ---------------------------- 调用轨迹 ---------------------------- */
  function pretty(value) {
    try { return JSON.stringify(value, null, 2); }
    catch (e) { return String(value); }
  }

  function updateChatTrace(t) {
    var bubble = state.currentAgentBubble;
    if (!bubble || t.kind !== 'tool') return;
    var box = bubble.querySelector('.trace');
    if (!box) return;

    var chip = null;
    var children = box.children;
    for (var i = 0; i < children.length; i++) {
      if (children[i].getAttribute('data-trace-id') === t.id) { chip = children[i]; break; }
    }

    if (t.phase === 'start') {
      chip = make('div', 'trace-item');
      chip.setAttribute('data-trace-id', t.id);
      chip.appendChild(make('span', 't-ic', '⌁'));
      chip.appendChild(make('span', 't-name', t.name));
      chip.appendChild(make('span', 't-arg', pretty(t.args)));
      chip.appendChild(make('span', 't-res', '调用中'));
      box.appendChild(chip);
      scrollBottom();
      return;
    }

    if (!chip) return;
    if (t.status === 'fail') chip.classList.add('fail');
    var res = chip.querySelector('.t-res');
    if (res) res.textContent = t.status === 'fail' ? '失败 · ' + (t.duration || 0) + 'ms' : (t.duration || 0) + 'ms';
  }

  function updateTracePanel(t) {
    if (!els.traceList || t.kind !== 'tool') return;
    if (els.traceEmpty) els.traceEmpty.hidden = true;

    var card = state.traceCards[t.id];
    if (!card) {
      card = document.createElement('details');
      card.className = 'trace-card';
      var summary = make('summary');
      var dot = make('span', 'tc-dot');
      var name = make('span', 'tc-name', t.name);
      var meta = make('span', 'tc-meta', '调用中');
      summary.appendChild(dot);
      summary.appendChild(name);
      summary.appendChild(meta);
      var body = make('div', 'tc-body');
      card.appendChild(summary);
      card.appendChild(body);
      els.traceList.insertBefore(card, els.traceList.firstChild);
      state.traceCards[t.id] = card;
    }

    if (t.phase === 'start') return;

    card.classList.add(t.status === 'fail' ? 'fail' : 'ok');
    var metaNode = card.querySelector('.tc-meta');
    if (metaNode) metaNode.textContent = (t.status === 'fail' ? '失败' : '成功') + ' · ' + (t.duration || 0) + 'ms';
    var bodyNode = card.querySelector('.tc-body');
    if (bodyNode) {
      bodyNode.innerHTML = '';
      var argsBlock = make('div', 'tc-block');
      argsBlock.appendChild(make('span', '', '入参'));
      argsBlock.appendChild(make('pre', '', pretty(t.args)));
      bodyNode.appendChild(argsBlock);

      var resBlock = make('div', 'tc-block');
      if (t.status === 'fail') {
        resBlock.appendChild(make('span', '', '错误'));
        resBlock.appendChild(make('pre', '', t.error || '未知错误'));
      } else {
        resBlock.appendChild(make('span', '', '返回'));
        resBlock.appendChild(make('pre', '', pretty(t.result)));
      }
      bodyNode.appendChild(resBlock);
    }

    state.traceCount += 1;
    if (els.traceBadge) els.traceBadge.textContent = String(state.traceCount);
  }

  function clearTrace() {
    state.traceCards = {};
    state.traceCount = 0;
    if (els.traceList) els.traceList.innerHTML = '';
    if (els.traceBadge) els.traceBadge.textContent = '0';
    if (els.traceEmpty) els.traceEmpty.hidden = false;
  }

  /* ---------------------------- 工具结果渲染 ---------------------------- */
  function setMeta(container, items) {
    if (!container) return;
    container.innerHTML = '';
    items.forEach(function (item) {
      if (item == null || item === '') return;
      container.appendChild(make('span', '', item));
    });
  }

  function renderWeather(data) {
    if (!els.weatherCard || !data) return;
    els.weatherCard.hidden = false;
    if (data.type === 'forecast') {
      var casts = data.casts || [];
      var first = casts[0] || {};
      els.wcCity.textContent = data.city || '—';
      els.wcDesc.textContent = '预报 · ' + (data.reporttime || '高德天气');
      els.wcTemp.innerHTML = escapeHtml(first.daytemp || '--') + '<small>°C</small>';
      setMeta(els.wcMeta, [
        first.nightweather ? '夜间 ' + first.nightweather : '',
        first.nighttemp ? first.nighttemp + '°C' : '',
        first.daywind ? first.daywind + (first.daypower || '') + '级' : ''
      ]);
      if (els.wcForecast) {
        els.wcForecast.innerHTML = '';
        casts.slice(1).forEach(function (c) {
          var row = make('div', 'wf-row');
          row.appendChild(make('b', '', c.date + (c.week ? ' 周' + c.week : '')));
          row.appendChild(make('span', '', (c.dayweather || '—') + ' / ' + (c.nightweather || '—')));
          row.appendChild(make('span', 'wf-temp', (c.nighttemp || '--') + '° ~ ' + (c.daytemp || '--') + '°'));
          els.wcForecast.appendChild(row);
        });
      }
      els.wcFoot.textContent = '数据来自高德天气接口 · ' + (data.reporttime || '');
    } else {
      els.wcCity.textContent = data.city || '—';
      els.wcDesc.textContent = data.weather || '—';
      els.wcTemp.innerHTML = escapeHtml(data.temperature || '--') + '<small>°C</small>';
      setMeta(els.wcMeta, [
        data.winddirection ? data.winddirection + '风 ' + (data.windpower || '') + '级' : '',
        data.humidity ? '湿度 ' + data.humidity + '%' : ''
      ]);
      if (els.wcForecast) els.wcForecast.innerHTML = '';
      els.wcFoot.textContent = '实况来自高德天气接口 · ' + (data.reporttime || '');
    }
  }

  function fmtDistance(meters) {
    var m = Number(meters) || 0;
    return m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m) + ' m';
  }

  function fmtDuration(seconds) {
    var s = Number(seconds) || 0;
    if (s >= 3600) return (s / 3600).toFixed(1) + ' 小时';
    if (s >= 60) return Math.round(s / 60) + ' 分钟';
    return Math.round(s) + ' 秒';
  }

  var MODE_LABELS = {
    driving: '驾车', walking: '步行', transit: '公交 / 地铁', bicycling: '骑行'
  };

  function renderRoute(payload) {
    if (!els.routeCard || !payload || !payload.route) return;
    var route = payload.route;
    var mode = MODE_LABELS[route.mode] || '路线';
    els.rcMode.textContent = mode;
    els.rcDist.textContent = fmtDistance(route.distance);
    els.rcTime.textContent = fmtDuration(route.duration);
    if (els.rcSteps) {
      els.rcSteps.innerHTML = '';
      (route.steps || []).slice(0, 10).forEach(function (step) {
        var text = typeof step === 'string' ? step : (step.instruction || step.road || '');
        if (text) els.rcSteps.appendChild(make('li', '', text));
      });
    }
    els.routeCard.hidden = false;
    switchView('map');

    var path = route.path || [];
    if (MapView.mode() === 'interactive') {
      if (path.length > 1) MapView.drawRoute(path);
    } else if (Config.hasRest() && payload.origin && payload.destination) {
      MapView.showStaticMap({
        center: payload.origin.location,
        zoom: 12,
        markers: [payload.origin.location, payload.destination.location]
      });
    }
  }

  function handleMarkers(data) {
    if (!data) return;
    var markers = (data.markers || []).filter(function (m) { return m && m.location; });
    if (!markers.length) return;
    switchView('map');
    var center = data.center || markers[0].location;
    if (MapView.mode() === 'interactive') {
      MapView.control({
        center: center,
        zoom: data.zoom || 13,
        markers: markers
      }).catch(function () {});
    } else {
      MapView.setMarkers(markers);
      MapView.centerOnCity(Config.get().city || '').catch(function () {});
    }
  }

  function handleToolUi(ev) {
    if (!ev) return;
    if (ev.type === 'weather') renderWeather(ev.data);
    else if (ev.type === 'route') renderRoute(ev.data);
    else if (ev.type === 'markers') handleMarkers(ev.data);
    else if (ev.type === 'static') {
      switchView('map');
      MapView.showStaticMap(ev.data);
    } else if (ev.type === 'map') {
      switchView('map');
      updateMapToolbar();
    } else if (ev.type === 'city') {
      if (ev.data && ev.data.city) MapView.centerOnCity(ev.data.city).catch(function () {});
    } else if (ev.type === 'subway') {
      switchView('metro');
    }
  }

  /* ---------------------------- 配置弹窗 ---------------------------- */
  function openConfig() {
    var cfg = Config.get();
    els.fDsKey.value = cfg.deepseekKey || '';
    els.fDsModel.value = cfg.deepseekModel || 'deepseek-chat';
    els.fDsBase.value = cfg.deepseekBase || 'https://api.deepseek.com';
    els.fAmapRest.value = cfg.amapRestKey || '';
    els.fAmapJs.value = cfg.amapJsKey || '';
    els.fAmapSecret.value = cfg.amapSecurityCode || '';
    els.fCity.value = cfg.city || '';
    els.fViewMode.value = cfg.viewMode === '3D' ? '3D' : '2D';
    els.testDsRes.textContent = '';
    els.testDsRes.className = 'test-res';
    els.testRestRes.textContent = '';
    els.testRestRes.className = 'test-res';
    els.modal.hidden = false;
  }

  function closeConfig() {
    if (els.modal) els.modal.hidden = true;
  }

  function setTestResult(node, text, ok) {
    node.textContent = text;
    node.className = 'test-res ' + (ok ? 'ok' : 'err');
  }

  function saveConfig() {
    var before = Config.get();
    var patch = {
      deepseekKey: els.fDsKey.value.trim(),
      deepseekModel: els.fDsModel.value.trim() || 'deepseek-chat',
      deepseekBase: els.fDsBase.value.trim() || 'https://api.deepseek.com',
      amapRestKey: els.fAmapRest.value.trim(),
      amapJsKey: els.fAmapJs.value.trim(),
      amapSecurityCode: els.fAmapSecret.value.trim(),
      city: els.fCity.value.trim() || '深圳',
      viewMode: els.fViewMode.value === '3D' ? '3D' : '2D'
    };
    var needsReload = ['deepseekKey', 'deepseekModel', 'deepseekBase', 'amapRestKey', 'amapJsKey', 'amapSecurityCode', 'city', 'viewMode']
      .some(function (k) { return before[k] !== patch[k]; });

    Config.save(patch);
    applyTheme(before.theme, false);
    updatePills();
    closeConfig();
    if (needsReload) {
      toast('地图 / 接口配置已保存，正在重新加载以应用');
      setTimeout(function () { global.location.reload(); }, 420);
    } else {
      toast('配置已保存', 'ok');
    }
  }

  function bindConfig() {
    if (els.btnConfig) els.btnConfig.addEventListener('click', openConfig);
    Bus.on('config:open', openConfig);

    var closers = document.querySelectorAll('[data-close]');
    for (var i = 0; i < closers.length; i++) closers[i].addEventListener('click', closeConfig);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && els.modal && !els.modal.hidden) closeConfig();
    });

    if (els.btnSaveCfg) els.btnSaveCfg.addEventListener('click', saveConfig);

    if (els.btnWipe) els.btnWipe.addEventListener('click', function () {
      Config.clear();
      closeConfig();
      global.location.reload();
    });

    if (els.btnTestDs) els.btnTestDs.addEventListener('click', function () {
      if (!els.fDsKey.value.trim()) { setTestResult(els.testDsRes, '请先填写 DeepSeek Key', false); return; }
      setTestResult(els.testDsRes, '测试中…', false);
      els.btnTestDs.disabled = true;
      var cfg = Config.get();
      Config.save({
        deepseekKey: els.fDsKey.value.trim(),
        deepseekModel: els.fDsModel.value.trim() || cfg.deepseekModel,
        deepseekBase: els.fDsBase.value.trim() || cfg.deepseekBase
      });
      Agent.testDeepSeek().then(function (res) {
        setTestResult(els.testDsRes, '连接成功：' + res, true);
      }).catch(function (err) {
        setTestResult(els.testDsRes, err.message || String(err), false);
      }).then(function () {
        els.btnTestDs.disabled = false;
      });
    });

    if (els.btnTestRest) els.btnTestRest.addEventListener('click', function () {
      var key = els.fAmapRest.value.trim();
      if (!key) { setTestResult(els.testRestRes, '请先填写高德 Web 服务 Key', false); return; }
      setTestResult(els.testRestRes, '测试中…', false);
      els.btnTestRest.disabled = true;
      Rest.test(key).then(function (city) {
        setTestResult(els.testRestRes, '连接成功：' + (city || '接口可用'), true);
      }).catch(function (err) {
        setTestResult(els.testRestRes, err.message || String(err), false);
      }).then(function () {
        els.btnTestRest.disabled = false;
      });
    });
  }

  /* ---------------------------- 事件绑定 ---------------------------- */
  function applyTheme(theme, persist) {
    var t = theme === 'dark' ? 'dark' : 'light';
    state.theme = t;
    document.documentElement.setAttribute('data-theme', t);
    if (els.btnTheme) els.btnTheme.textContent = t === 'dark' ? '浅色' : '深色';
    if (persist) Config.save({ theme: t });
    MapView.applyTheme(t);
  }

  function bindUi() {
    if (els.btnTheme) els.btnTheme.addEventListener('click', function () {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark', true);
    });
    if (els.btnClear) els.btnClear.addEventListener('click', clearChat);
    if (els.btnSend) els.btnSend.addEventListener('click', function () { sendMessage(els.input.value); });

    if (els.input) {
      els.input.addEventListener('input', autoGrow);
      els.input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendMessage(els.input.value);
        }
      });
    }

    var suggests = document.querySelectorAll('.suggest');
    for (var i = 0; i < suggests.length; i++) {
      suggests[i].addEventListener('click', function () {
        sendMessage(this.getAttribute('data-text') || '');
      });
    }

    var tabs = document.querySelectorAll('.tab');
    for (var j = 0; j < tabs.length; j++) {
      tabs[j].addEventListener('click', function () { switchView(this.getAttribute('data-view')); });
    }

    if (els.btnClearTrace) els.btnClearTrace.addEventListener('click', clearTrace);
    if (els.rcClose) els.rcClose.addEventListener('click', function () {
      els.routeCard.hidden = true;
      MapView.clearOverlays();
    });
    if (els.btnZoomIn) els.btnZoomIn.addEventListener('click', function () { MapView.zoomBy(1); });
    if (els.btnZoomOut) els.btnZoomOut.addEventListener('click', function () { MapView.zoomBy(-1); });
    if (els.btnReset) els.btnReset.addEventListener('click', function () { MapView.reset(); });
    if (els.btnViewMode) els.btnViewMode.addEventListener('click', function () {
      var next = Config.get().viewMode === '3D' ? '2D' : '3D';
      MapView.setViewMode(next);
    });
  }

  function bindBus() {
    Bus.on('agent:status', function (text) {
      if (!state.currentAgentBubble || !text) return;
      setAgentAnswer(state.currentAgentBubble, '<span class="caret"></span> ' + escapeHtml(text), false);
    });
    Bus.on('trace:add', function (t) {
      updateTracePanel(t);
      updateChatTrace(t);
    });
    Bus.on('tool:ui', handleToolUi);
    Bus.on('view:switch', function (name) { switchView(name); });
    Bus.on('map:mode', function (mode) {
      state.mapMode = mode;
      if (mode === 'interactive') Bus.emit('agent:status', '');
      updatePills();
      updateMapToolbar();
    });
    Bus.on('map:viewmode', updateMapToolbar);
  }

  /* ---------------------------- 启动 ---------------------------- */
  function init() {
    cacheDom();
    applyTheme(Config.get().theme || 'light', false);
    bindUi();
    bindBus();
    bindConfig();
    updatePills();
    updateMapToolbar();
    clearTrace();
    Agent.reset();
    MapView.boot();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
