(function () {
  'use strict';
  var TA = window.TA;
  var ui = TA.ui = TA.ui || {};
  var dom = {};

  function cache() {
    [
      'chatScroll', 'welcome', 'messages', 'typing', 'typingText', 'input', 'sendBtn',
      'composerStatus', 'dsStatus', 'webStatus', 'jsStatus', 'configHint', 'traceCount',
      'traceList', 'traceEmpty', 'canvasMeta', 'interactiveMap', 'interactiveEmpty',
      'interactiveEmptyText', 'mapNotice', 'fitBtn', 'staticImage', 'staticEmpty',
      'staticLoading', 'staticError', 'staticOpen', 'subwayMap', 'subwayEmpty',
      'subwayStatus', 'subwayMeta', 'subwayCity', 'toast'
    ].forEach(function (id) { dom[id] = document.getElementById(id); });
  }

  function scrollBottom() {
    if (!dom.chatScroll) return;
    dom.chatScroll.scrollTop = dom.chatScroll.scrollHeight;
  }

  /* ---------------- 对话渲染 ---------------- */

  ui.hideWelcome = function () {
    if (dom.welcome) dom.welcome.classList.add('hidden');
  };

  ui.appendUserMessage = function (text) {
    var el = document.createElement('div');
    el.className = 'msg msg-user';
    el.innerHTML = '<div class="bubble">' + TA.escapeHtml(text) + '</div>';
    dom.messages.appendChild(el);
    scrollBottom();
  };

  ui.errorMessage = function (text) {
    var el = document.createElement('div');
    el.className = 'msg msg-assistant msg-error';
    el.innerHTML = '<div class="msg-head"><span class="msg-avatar">DS</span><span>出行小助手</span></div>' +
      '<div class="bubble">' + TA.escapeHtml(text) + '</div>';
    dom.messages.appendChild(el);
    scrollBottom();
  };

  ui.beginAssistantTurn = function () {
    ui.hideWelcome();
    var el = document.createElement('div');
    el.className = 'msg msg-assistant';
    el.innerHTML = '<div class="msg-head"><span class="msg-avatar">DS</span><span>出行小助手</span>' +
      '<span class="msg-time">' + TA.nowTime() + '</span></div>' +
      '<div class="bubble"><div class="bubble-text"></div><div class="msg-tools"></div>' +
      '<div class="msg-note hidden"></div></div>';
    dom.messages.appendChild(el);
    scrollBottom();

    var textBox = el.querySelector('.bubble-text');
    var toolsBox = el.querySelector('.msg-tools');
    var note = el.querySelector('.msg-note');
    var hasContent = false;

    return {
      appendText: function (text) {
        var block = document.createElement('div');
        block.className = 'text-block';
        block.innerHTML = TA.formatText(text);
        textBox.appendChild(block);
        hasContent = true;
        note.classList.add('hidden');
        scrollBottom();
      },
      addTool: function (label, args) {
        var pill = document.createElement('span');
        pill.className = 'tool-pill';
        pill.dataset.label = label;
        pill.innerHTML = '<i></i>' + TA.escapeHtml(label) + '…';
        pill.title = TA.summarizeArgs(args);
        toolsBox.appendChild(pill);
        scrollBottom();
        return pill;
      },
      updateTool: function (pill, status, message, ms) {
        if (!pill) return;
        var label = pill.dataset.label || '工具';
        pill.className = 'tool-pill ' + (status === 'ok' ? 'ok' : 'err');
        pill.innerHTML = '<i></i>' + TA.escapeHtml(label) +
          (status === 'ok' ? '' : ' · 失败') +
          (status === 'ok' && ms ? ' · ' + (ms / 1000).toFixed(1) + 's' : '');
        pill.title = message || '';
        hasContent = true;
      },
      setStatus: function (text) {
        note.classList.remove('hidden');
        note.textContent = text;
      },
      setError: function (text) {
        el.classList.add('msg-error');
        note.classList.remove('hidden');
        note.textContent = '请求失败：' + text;
        hasContent = true;
      },
      finish: function () {
        if (!hasContent) {
          note.classList.remove('hidden');
          note.textContent = '没有返回可显示的内容，请重试。';
        } else {
          note.classList.add('hidden');
        }
        scrollBottom();
      }
    };
  };

  ui.resetChat = function () {
    dom.messages.innerHTML = '';
    dom.welcome.classList.remove('hidden');
    dom.typing.classList.add('hidden');
    dom.composerStatus.classList.add('hidden');
  };

  ui.setBusy = function (busy) {
    dom.sendBtn.disabled = busy;
    dom.composerStatus.classList.toggle('hidden', !busy);
    dom.composerStatus.textContent = busy ? 'Agent 正在处理，请稍候…' : '';
    dom.typing.classList.toggle('hidden', !busy);
  };

  ui.setTyping = function (text) {
    if (!dom.typingText) return;
    dom.typingText.textContent = text || 'Agent 正在思考…';
  };

  /* ---------------- 面板 ---------------- */

  ui.showPanel = function (name) {
    TA.state.activeTab = name;
    TA.$$('.tab').forEach(function (tab) {
      tab.classList.toggle('active', tab.dataset.tab === name);
    });
    TA.$$('.panel').forEach(function (panel) {
      panel.classList.toggle('active', panel.dataset.panel === name);
    });
    if (name === 'interactive') {
      var ready = !!TA.state.interactiveMap;
      dom.interactiveEmpty.classList.toggle('hidden', ready);
      dom.fitBtn.classList.toggle('hidden', !ready);
      if (ready) {
        setTimeout(function () {
          try { TA.state.interactiveMap.resize(); } catch (e) { /* 忽略 */ }
        }, 80);
      }
    }
    if (name === 'subway' && TA.state.subwayData && TA.state.subwayData.adcode) {
      dom.subwayEmpty.classList.add('hidden');
      dom.subwayMeta.textContent = 'adcode ' + TA.state.subwayData.adcode;
    }
  };

  ui.setCanvasMeta = function (text) {
    if (dom.canvasMeta) dom.canvasMeta.textContent = text || '';
  };

  ui.mapNotice = function (text) {
    if (!dom.mapNotice) return;
    dom.mapNotice.textContent = text;
    dom.mapNotice.classList.remove('hidden');
  };

  ui.hideMapNotice = function () {
    if (dom.mapNotice) dom.mapNotice.classList.add('hidden');
  };

  ui.showStaticMap = function (url) {
    var img = dom.staticImage;
    dom.staticEmpty.classList.add('hidden');
    dom.staticLoading.classList.remove('hidden');
    dom.staticError.classList.add('hidden');
    img.classList.add('hidden');
    img.onload = function () {
      dom.staticLoading.classList.add('hidden');
      img.classList.remove('hidden');
    };
    img.onerror = function () {
      dom.staticLoading.classList.add('hidden');
      img.classList.add('hidden');
      dom.staticError.textContent = '静态地图加载失败：请检查 Web 服务 Key 是否有效、是否开通静态地图权限，或今日配额是否用完。';
      dom.staticError.classList.remove('hidden');
    };
    img.src = url;
    TA.state.staticData = { url: url };
    dom.staticOpen.href = url;
    dom.staticOpen.classList.remove('hidden');
  };

  /* ---------------- 调用轨迹 ---------------- */

  ui.renderTrace = function () {
    var list = TA.state.trace || [];
    dom.traceCount.textContent = String(list.length);
    dom.traceEmpty.classList.toggle('hidden', list.length > 0);
    if (!list.length) {
      dom.traceList.innerHTML = '';
      return;
    }
    var html = list.map(function (item, index) {
      var statusText = item.status === 'ok' ? '成功' : (item.status === 'error' ? '失败' : '进行中');
      var statusClass = item.status === 'ok' ? 'ok' : (item.status === 'error' ? 'err' : 'running');
      var timeText = TA.nowTime(new Date(item.startedAt)) +
        (item.status === 'running' ? ' · 调用中' : ' · ' + item.duration + 'ms');
      var argText = TA.summarizeArgs(item.args) || '（无参数）';
      var detail = '';
      if (item.status === 'error') {
        detail = '错误：' + item.error;
      } else if (item.result) {
        try { detail = JSON.stringify(item.result, null, 2); } catch (e) { detail = '结果无法序列化'; }
      }
      return '<div class="trace-item">' +
        '<div class="trace-main">' +
        '<div class="trace-icon">' + String(index + 1).padStart(2, '0') + '</div>' +
        '<div class="trace-body">' +
        '<div class="trace-title"><b>' + TA.escapeHtml(item.label || item.name) + '</b>' +
        '<span class="trace-status ' + statusClass + '"><i></i>' + statusText + '</span>' +
        '<span class="trace-time">' + timeText + '</span></div>' +
        '<div class="trace-args">' + TA.escapeHtml(item.name) + ' ' + TA.escapeHtml(argText) + '</div>' +
        (item.summary ? '<div class="trace-summary">' + TA.escapeHtml(item.summary) + '</div>' : '') +
        '</div></div>' +
        '<details class="trace-details"><summary>查看参数与数据</summary>' +
        '<pre class="trace-json">' + TA.escapeHtml(
          '参数：' + (TA.summarizeArgs(item.args) || '{}') + '\n\n' + (detail || '无返回数据')
        ) + '</pre></details>' +
        '</div>';
    }).join('');
    dom.traceList.innerHTML = html;
  };

  // core.js 在增删轨迹后会调用 TA.renderTrace
  TA.renderTrace = ui.renderTrace;

  /* ---------------- 配置状态 ---------------- */

  ui.updateConfigState = function () {
    var settings = TA.state.settings || {};
    var status = TA.configStatus();

    dom.dsStatus.className = 'status-chip' + (status.deepseek ? ' ok' : '');
    dom.dsStatus.innerHTML = '<i></i>' + (status.deepseek ? 'DeepSeek 已配置' : 'DeepSeek 未配置');

    dom.webStatus.className = 'status-chip' + (status.web ? ' ok' : '');
    dom.webStatus.innerHTML = '<i></i>' + (status.web ? 'Web 服务已配置' : 'Web 服务未配置');

    var jsWarn = !!settings.amapJsKey && !settings.amapSecurityCode;
    dom.jsStatus.className = 'status-chip' + (status.js ? ' ok' : (jsWarn ? ' warn' : ''));
    dom.jsStatus.innerHTML = '<i></i>' +
      (status.js ? 'JS API 已配置' : (jsWarn ? 'JS API 缺安全密钥' : 'JS API 未配置'));

    dom.configHint.classList.toggle('hidden', status.deepseek && status.web);

    if (status.js) {
      dom.interactiveEmptyText.textContent = '输入出行需求，Agent 调用地图工具时会在这里绘制地点与路线。';
    } else {
      dom.interactiveEmptyText.textContent = '配置 Web 端 JS API Key 与安全密钥后，交互地图会在这里绘制；仅有 Web 服务 Key 时可用静态地图。';
    }
  };

  ui.openSettings = function () {
    var settings = TA.state.settings || {};
    document.getElementById('cfgDeepseek').value = settings.deepseekKey || '';
    document.getElementById('cfgModel').value = settings.model || 'deepseek-chat';
    document.getElementById('cfgWebKey').value = settings.amapWebKey || '';
    document.getElementById('cfgJsKey').value = settings.amapJsKey || '';
    document.getElementById('cfgSecurity').value = settings.amapSecurityCode || '';
    var msg = document.getElementById('settingsMsg');
    msg.textContent = '';
    msg.className = 'settings-msg';
    document.getElementById('showKeys').checked = false;
    TA.$$('.reveal').forEach(function (btn) { btn.textContent = '显示'; });
    TA.$$('.config-field input[data-original]').forEach(function (input) {
      input.type = input.dataset.original;
    });
    document.getElementById('settingsModal').classList.remove('hidden');
    if (!settings.deepseekKey) setTimeout(function () { document.getElementById('cfgDeepseek').focus(); }, 80);
  };

  ui.closeSettings = function () {
    document.getElementById('settingsModal').classList.add('hidden');
  };

  function readForm() {
    return {
      deepseekKey: document.getElementById('cfgDeepseek').value.trim(),
      model: document.getElementById('cfgModel').value.trim() || 'deepseek-chat',
      amapWebKey: document.getElementById('cfgWebKey').value.trim(),
      amapJsKey: document.getElementById('cfgJsKey').value.trim(),
      amapSecurityCode: document.getElementById('cfgSecurity').value.trim()
    };
  }

  function saveSettingsFromForm() {
    var next = readForm();
    var msg = document.getElementById('settingsMsg');
    if (!next.deepseekKey) {
      msg.className = 'settings-msg err';
      msg.textContent = '请填写 DeepSeek API Key，否则无法进行对话。';
      return;
    }
    TA.saveSettings(next);
    ui.updateConfigState();
    if (!next.amapWebKey && !next.amapJsKey) {
      msg.className = 'settings-msg err';
      msg.textContent = '已保存，但未填写高德 Key：地图、路线、天气工具都将不可用。';
      TA.toast('已保存，但缺少高德 Key', 'err');
      return;
    }
    if (next.amapJsKey && !next.amapSecurityCode) {
      msg.className = 'settings-msg err';
      msg.textContent = '已保存。JS API Key 缺少安全密钥，交互地图与地铁图将无法加载。';
      TA.toast('已保存，JS API 缺少安全密钥', 'err');
      return;
    }
    msg.className = 'settings-msg ok';
    msg.textContent = '配置已保存到本机 localStorage。';
    TA.toast('配置已保存', 'ok');
    setTimeout(ui.closeSettings, 450);
  }

  function clearSettingsFromForm() {
    TA.clearSettings();
    ['cfgDeepseek', 'cfgModel', 'cfgWebKey', 'cfgJsKey', 'cfgSecurity'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.value = id === 'cfgModel' ? 'deepseek-chat' : '';
    });
    var msg = document.getElementById('settingsMsg');
    msg.className = 'settings-msg ok';
    msg.textContent = '本机保存的配置已清除。';
    ui.updateConfigState();
    TA.toast('已清除本机配置', 'ok');
  }

  function toggleReveal(btn) {
    var input = document.getElementById(btn.dataset.reveal);
    if (!input) return;
    if (!input.dataset.original) input.dataset.original = input.type;
    var show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.textContent = show ? '隐藏' : '显示';
  }

  function toggleAllKeys(checked) {
    ['cfgDeepseek', 'cfgWebKey', 'cfgJsKey', 'cfgSecurity'].forEach(function (id) {
      var input = document.getElementById(id);
      if (!input) return;
      if (!input.dataset.original) input.dataset.original = input.type;
      input.type = checked ? 'text' : 'password';
    });
    TA.$$('.reveal').forEach(function (btn) { btn.textContent = checked ? '隐藏' : '显示'; });
  }

  function autosize() {
    if (!dom.input) return;
    dom.input.style.height = 'auto';
    dom.input.style.height = Math.min(dom.input.scrollHeight, 132) + 'px';
  }

  function sendFromInput() {
    if (TA.state.busy) {
      TA.toast('上一轮请求尚未结束', 'err');
      return;
    }
    var text = dom.input.value.trim();
    if (!text) return;
    dom.input.value = '';
    autosize();
    TA.sendMessage(text);
  }

  async function loadSubwayManual() {
    var value = (dom.subwayCity.value || '').trim();
    if (!value) {
      TA.toast('请输入城市名或 adcode', 'err');
      return;
    }
    dom.subwayStatus.textContent = '加载中…';
    try {
      var payload = /^\d{4,6}$/.test(value) ? { adcode: value } : { city: value };
      await TA.renderSubway(payload);
      ui.showPanel('subway');
      dom.subwayStatus.textContent = '已加载 ' + value;
      ui.setCanvasMeta('地铁图 · ' + value);
    } catch (error) {
      dom.subwayStatus.textContent = '加载失败';
      TA.toast((error && error.message) || '地铁图加载失败', 'err');
    }
  }

  ui.init = function () {
    cache();

    document.getElementById('themeBtn').addEventListener('click', function () {
      var theme = TA.toggleTheme();
      TA.applyMapTheme();
      TA.toast(theme === 'dark' ? '已切换到深色主题' : '已切换到浅色主题');
    });

    ['settingsBtn', 'openSettingsInline', 'emptySettingsBtn'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('click', ui.openSettings);
    });

    TA.$$('[data-close-settings]').forEach(function (el) {
      el.addEventListener('click', ui.closeSettings);
    });

    document.getElementById('saveSettingsBtn').addEventListener('click', saveSettingsFromForm);
    document.getElementById('clearSettingsBtn').addEventListener('click', clearSettingsFromForm);
    document.getElementById('showKeys').addEventListener('change', function (event) {
      toggleAllKeys(event.target.checked);
    });
    TA.$$('.reveal').forEach(function (btn) {
      btn.addEventListener('click', function () { toggleReveal(btn); });
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') ui.closeSettings();
    });

    dom.sendBtn.addEventListener('click', sendFromInput);
    dom.input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        sendFromInput();
      }
    });
    dom.input.addEventListener('input', autosize);

    document.getElementById('newChatBtn').addEventListener('click', function () {
      TA.resetConversation();
      TA.toast('已开始新对话', 'ok');
      dom.input.focus();
    });

    TA.$$('#suggestions button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var prompt = btn.dataset.prompt || btn.textContent.trim();
        ui.hideWelcome();
        TA.sendMessage(prompt);
      });
    });

    TA.$$('.tab').forEach(function (tab) {
      tab.addEventListener('click', function () { ui.showPanel(tab.dataset.tab); });
    });

    TA.$$('.seg').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        TA.$$('.seg').forEach(function (item) { item.classList.toggle('active', item === btn); });
        TA.state.mapView = btn.dataset.view;
        if (!TA.state.mapData) return;
        try {
          await TA.renderInteractiveMap(TA.state.mapData, TA.state.mapView);
          ui.showPanel('interactive');
          ui.setCanvasMeta('交互地图 · ' + TA.state.mapView);
        } catch (error) {
          TA.toast((error && error.message) || '切换视图失败', 'err');
        }
      });
    });

    document.getElementById('clearMapBtn').addEventListener('click', function () {
      TA.clearInteractiveMap();
      ui.hideMapNotice();
      dom.interactiveEmpty.classList.remove('hidden');
      dom.fitBtn.classList.add('hidden');
      ui.setCanvasMeta('等待 Agent 调用工具');
      TA.toast('地图已清除', 'ok');
    });

    dom.fitBtn.addEventListener('click', function () {
      if (!TA.fitInteractiveMap()) TA.toast('还没有可缩放的标注', 'err');
    });

    document.getElementById('subwayLoadBtn').addEventListener('click', loadSubwayManual);
    dom.subwayCity.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') loadSubwayManual();
    });

    ui.renderTrace();
    ui.updateConfigState();
    ui.setTyping('Agent 正在思考…');
    autosize();
  };
})();
