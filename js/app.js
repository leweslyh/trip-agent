/* 界面逻辑：主题、对话、智能体主循环、设置 */
window.App = window.App || {};

(function () {
  const els = {
    chat: document.getElementById('chat'),
    input: document.getElementById('input'),
    send: document.getElementById('btn-send'),
    suggestions: document.getElementById('suggestions'),
    modal: document.getElementById('settings-modal'),
    saveBtn: document.getElementById('btn-save-config'),
    envMode: document.getElementById('env-mode'),
    status: document.getElementById('status'),
    toast: document.getElementById('toast'),
    modeBtn: document.getElementById('btn-mode'),
    voiceBtn: document.getElementById('btn-voice'),
    voiceStatus: document.getElementById('voice-status')
  };

  const cfgFields = {
    deepseekKey: document.getElementById('cfg-deepseek'),
    deepseekBase: document.getElementById('cfg-deepseek-base'),
    model: document.getElementById('cfg-model'),
    amapWebKey: document.getElementById('cfg-amap-web'),
    amapJsKey: document.getElementById('cfg-amap-js'),
    securityCode: document.getElementById('cfg-amap-sec'),
    siliconKey: document.getElementById('cfg-silicon'),
    viewMode: document.getElementById('cfg-viewmode')
  };

  const TOOL_LABEL = {
    ip_locate: 'IP 定位',
    geocode: '地址解析',
    regeo: '位置反查',
    search_poi: '搜索地点',
    route_plan: '路径规划',
    weather: '查询天气',
    static_map: '生成静态地图',
    show_metro: '打开地铁图',
    map_control: '地图操作'
  };

  let history = [];
  let busy = false;
  let welcomeHTML = '';
  let mapKeyAtLoad = '';

  /* ---------------- 主题 ---------------- */
  App.Theme = {
    set(theme) {
      const t = theme === 'dark' ? 'dark' : 'light';
      document.documentElement.dataset.theme = t;
      App.Config.save({ theme: t });
      App.Amap.setTheme(t);
      return t;
    },
    toggle() {
      const cur = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
      const next = cur === 'dark' ? 'light' : 'dark';
      App.Theme.set(next);
      toast(next === 'dark' ? '已切换到深色主题' : '已切换到浅色主题');
    }
  };

  /* ---------------- 通用 UI ---------------- */
  function toast(msg, ms) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { els.toast.hidden = true; }, ms || 2600);
  }

  const scrollBottom = () => { els.chat.scrollTop = els.chat.scrollHeight; };

  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function renderMarkdown(src) {
    let s = escapeHtml(src);
    s = s.replace(/```([\s\S]*?)```/g, (m, c) => '<pre><code>' + c.replace(/^\n+|\n+$/g, '') + '</code></pre>');
    s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/^#{2,3}\s+(.*)$/gm, '<h3>$1</h3>');
    s = s.replace(/^[-*]\s+(.*)$/gm, '<li>$1</li>');
    s = s.replace(/(<li>[\s\S]*?<\/li>\s*)+/g, m => '<ul>' + m + '</ul>');
    s = s.replace(/<\/ul>\s*<ul>/g, '');
    return s.split(/\n{2,}/).map(block => {
      const t = block.trim();
      if (!t) return '';
      if (/^<(ul|pre|h3|li)/.test(t)) return t;
      return '<p>' + t.replace(/\n/g, '<br>') + '</p>';
    }).join('');
  }

  function addMessage(role, text) {
    const wrap = document.createElement('div');
    wrap.className = 'msg ' + role;
    wrap.innerHTML = '<div class="avatar ' + (role === 'user' ? 'me' : 'ai') + '">' + (role === 'user' ? '我' : 'AI') + '</div><div class="bubble"></div>';
    const bubble = wrap.querySelector('.bubble');
    bubble.innerHTML = role === 'user' ? escapeHtml(text).replace(/\n/g, '<br>') : renderMarkdown(text);
    els.chat.appendChild(wrap);
    scrollBottom();
    return wrap;
  }

  function createBubble() {
    const wrap = document.createElement('div');
    wrap.className = 'msg ai';
    wrap.innerHTML = '<div class="avatar ai">AI</div><div class="bubble"><span class="typing"><i></i><i></i><i></i></span></div>';
    els.chat.appendChild(wrap);
    scrollBottom();
    return { wrap, bubble: wrap.querySelector('.bubble') };
  }

  function createToolChip(name) {
    const safeName = TOOL_LABEL[name] || String(name || '工具');
    const trail = document.createElement('div');
    trail.className = 'tool-trail';
    const chip = document.createElement('div');
    chip.className = 'tool-chip';
    chip.innerHTML = '<span class="spin"></span>';
    chip.appendChild(Object.assign(document.createElement('span'), { className: 'txt', textContent: '正在' + safeName + '…' }));
    trail.appendChild(chip);
    els.chat.appendChild(trail);
    scrollBottom();

    const setText = (t) => { chip.querySelector('.txt').textContent = t; };

    return {
      trail,
      done(label) {
        chip.className = 'tool-chip done';
        chip.innerHTML = '<span>✓</span>';
        chip.appendChild(Object.assign(document.createElement('span'), { className: 'txt', textContent: (TOOL_LABEL[name] || name) + '：' + label }));
      },
      fail(label) {
        chip.className = 'tool-chip err';
        chip.innerHTML = '<span>!</span>';
        chip.appendChild(Object.assign(document.createElement('span'), { className: 'txt', textContent: (TOOL_LABEL[name] || name) + '失败：' + label }));
      },
      setText
    };
  }

  /* ---------------- 系统提示词 ---------------- */
  function systemPrompt() {
    const now = new Date();
    const time = now.toLocaleString('zh-CN', { hour12: false });
    const jsReady = App.Amap.isReady();
    return [
      '你是「出行小助手」，基于 DeepSeek + 高德地图，用简体中文回答。',
      '当前时间：' + time + '。交互地图：' + (jsReady ? '已就绪' : '未就绪') + '；JS API Key：' + (App.Config.hasJsApi() ? '已配置' : '未配置') + '。',
      '',
      '工具（所有实时数据必须通过工具获取，禁止编造地点、坐标、路线、天气数值）：',
      '- ip_locate：IP 定位到城市，用户不知道自己在哪时先调用。',
      '- geocode：地址转坐标并标点。',
      '- regeo：坐标转地址，或查某坐标周边有什么。',
      '- search_poi：关键字 / 周边搜索地点，结果自动上图。',
      '- route_plan：驾车 / 步行 / 骑行 / 公交规划并绘制路线；公交必须给 city。',
      '- weather：实时天气或未来预报。',
      '- static_map：生成静态地图图片，展示在静态地图面板。',
      '- show_metro：打开城市地铁图。',
      '- map_control：切换面板、切 2D/3D、地图居中、切主题、清除标注。',
      '',
      '规则：',
      '1. 先想清楚需要哪些工具，可以在一轮里并行调用多个（例如同时查天气和搜地点）。',
      '2. 用户没说城市时可先 ip_locate 或从上下文推断，仍不确定就直接问一句。',
      '3. 工具结果已在地图展示时，用一句话说明「已在右侧地图标注 / 绘制」。',
      '4. 用户明确要求 3D、深色、看地铁图、看轨迹时，调用 map_control 或 show_metro 真的去切换。',
      '5. 回答控制在 200 字内，可用小标题与列表，不要输出 JSON 或工具字段名。',
      '6. 工具失败时如实说明原因（常见是未配置 Key 或额度问题），不要假装成功。'
    ].join('\n');
  }

  /* ---------------- 智能体主循环 ---------------- */
  async function runAgent(userText) {
    addMessage('user', userText);
    history.push({ role: 'user', content: userText });

    const messages = [{ role: 'system', content: systemPrompt() }, ...history];
    const MAX_ROUNDS = 4;

    for (let round = 0; round < MAX_ROUNDS; round++) {
      const lastRound = round === MAX_ROUNDS - 1;
      const bubble = createBubble();
      let acc = '';
      let firstToken = true;

      let result;
      try {
        result = await App.DeepSeek.stream({
          messages,
          // 最后一轮不再提供工具，强制模型基于已有结果作答
          tools: lastRound ? [] : App.Tools.specs,
          onContent(chunk) {
            acc += chunk;
            if (firstToken) { firstToken = false; bubble.bubble.innerHTML = ''; }
            bubble.bubble.innerHTML = renderMarkdown(acc);
            scrollBottom();
          }
        });
      } catch (err) {
        if (firstToken) bubble.wrap.remove();
        addMessage('ai', '⚠️ ' + (err.message || '请求失败'));
        App.View.setStatus('对话接口异常', 'err');
        return;
      }

      if (!result.toolCalls.length) {
        if (!acc.trim()) bubble.wrap.remove();
        history.push({ role: 'assistant', content: acc });
        break;
      }

      if (!acc.trim()) bubble.wrap.remove();

      messages.push({
        role: 'assistant',
        content: result.content || '',
        tool_calls: result.toolCalls
      });

      for (const tc of result.toolCalls) {
        const chip = createToolChip(tc.function.name);
        const out = await App.Tools.execute(tc.function.name, tc.function.arguments);
        out.ok ? chip.done(out.label) : chip.fail(out.label);
        if (out.ok) App.View.setStatus('就绪', 'ok');
        messages.push({ role: 'tool', tool_call_id: tc.id, content: out.content });
      }

      scrollBottom();

      if (round === MAX_ROUNDS - 1) {
        addMessage('ai', '⚠️ 工具调用轮次已达上限，请把问题拆小一点再试。');
      }
    }
    scrollBottom();
  }

  function setBusy(v) {
    busy = v;
    els.send.disabled = v;
    els.input.disabled = v;
    if (els.voiceBtn) els.voiceBtn.disabled = v;
    if (!v) els.input.focus();
  }

  async function handleSend(text) {
    const msg = String(text != null ? text : els.input.value).trim();
    if (!msg || busy) return;

    if (!App.Config.readyForChat()) {
      openSettings();
      toast('请先填写 DeepSeek API Key');
      return;
    }

    const welcome = document.getElementById('welcome');
    if (welcome) welcome.remove();

    els.input.value = '';
    autoResize();
    setBusy(true);
    try {
      await runAgent(msg);
    } catch (err) {
      console.error(err);
      addMessage('ai', '⚠️ 出错了：' + (err.message || err));
    } finally {
      setBusy(false);
      scrollBottom();
    }
  }

  /* ---------------- 设置 ---------------- */
  function fillForm() {
    const cfg = App.Config.get();
    Object.keys(cfgFields).forEach(k => {
      if (cfgFields[k]) cfgFields[k].value = cfg[k] || '';
    });
  }

  function openSettings() {
    fillForm();
    els.modal.hidden = false;
  }

  function closeSettings() {
    els.modal.hidden = true;
  }

  async function saveSettings() {
    const prev = App.Config.get();
    const patch = {};
    Object.keys(cfgFields).forEach(k => {
      if (cfgFields[k]) patch[k] = cfgFields[k].value.trim();
    });

    App.Config.save(patch);
    closeSettings();
    toast(patch.model === 'deepseek-reasoner'
      ? '已保存；reasoner 不支持工具调用，建议用 deepseek-chat'
      : '配置已保存', patch.model === 'deepseek-reasoner' ? 4200 : 2400);

    mapKeyAtLoad = mapKeyAtLoad || prev.amapJsKey;
    const jsChanged = prev.amapJsKey !== patch.amapJsKey || prev.securityCode !== patch.securityCode;

    if (jsChanged && (window.AMap || App.Amap.isReady())) {
      toast('JS API Key 已变更，正在刷新页面…', 1500);
      setTimeout(() => location.reload(), 800);
      return;
    }

    if (App.Config.hasJsApi()) {
      App.View.switchTab('interactive', false);
      const ok = await App.Amap.mount();
      if (ok) {
        App.View.setStatus('交互地图就绪', 'ok');
      } else {
        App.View.switchTab('static', false);
        App.View.setStatus('交互地图不可用，已切静态图', 'err');
        toast('交互地图加载失败：' + (App.Amap.error() || '请检查 JS API Key 与安全密钥'), 5600);
      }
    } else {
      App.View.setStatus('仅静态地图', '');
    }

    if (App.Amap.isReady() && patch.viewMode !== prev.viewMode) {
      await App.Amap.setMode(patch.viewMode);
    }
    App.View.syncModeBtn();
  }

  /* ---------------- 交互 ---------------- */
  function autoResize() {
    els.input.style.height = 'auto';
    els.input.style.height = Math.min(els.input.scrollHeight, 120) + 'px';
  }

  function bind() {
    if (App.Voice) {
      App.Voice.init({
        button: els.voiceBtn,
        status: els.voiceStatus,
        input: els.input,
        onText: () => autoResize()
      });
    }

    els.input.addEventListener('input', autoResize);
    els.input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    });
    els.send.addEventListener('click', () => handleSend());

    els.suggestions.addEventListener('click', e => {
      const chip = e.target.closest('.chip');
      if (chip) handleSend(chip.textContent);
    });

    els.chat.addEventListener('click', e => {
      const card = e.target.closest('.cap-card');
      if (card) handleSend(card.dataset.prompt);
    });

    document.getElementById('btn-theme').addEventListener('click', () => App.Theme.toggle());
    document.getElementById('btn-settings').addEventListener('click', openSettings);
    document.getElementById('btn-open-settings').addEventListener('click', openSettings);
    els.saveBtn.addEventListener('click', saveSettings);

    document.getElementById('btn-clear-chat').addEventListener('click', () => {
      history = [];
      els.chat.innerHTML = welcomeHTML;
      toast('对话已清空');
    });

    els.modal.addEventListener('click', e => {
      if (e.target.dataset.close) closeSettings();
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !els.modal.hidden) closeSettings();
    });

    document.getElementById('btn-locate').addEventListener('click', async () => {
      if (!App.Amap.isReady()) return toast('交互地图未就绪，请先配置 JS API Key');
      try {
        const pos = await App.Amap.locate();
        toast('当前位置：' + (pos.address || pos.location));
      } catch (err) {
        toast(err.message);
      }
    });

    document.getElementById('btn-clear').addEventListener('click', () => {
      App.Amap.clear();
      toast('已清除地图标注');
    });
  }

  /* ---------------- 启动 ---------------- */
  (function boot() {
    const cfg = App.Config.get();

    document.documentElement.dataset.theme = cfg.theme === 'dark' ? 'dark' : 'light';
    els.envMode.textContent = App.Config.isFile() ? 'file:// 双击打开' : location.origin;

    welcomeHTML = els.chat.innerHTML;
    bind();
    App.View.init();

    if (cfg.tab === 'interactive' || (cfg.tab === 'auto' && App.Config.hasJsApi())) {
      App.View.setStatus('地图加载中', 'busy');
      App.Amap.mount().then(ok => {
        if (ok) {
          App.View.setStatus('交互地图就绪', 'ok');
          App.View.syncModeBtn();
          return;
        }
        App.View.switchTab('static', false);
        App.View.setStatus(App.Config.hasJsApi() ? '交互地图不可用，已切静态图' : '仅静态地图', App.Config.hasJsApi() ? 'err' : '');
        if (App.Config.hasJsApi()) {
          toast('交互地图加载失败：' + (App.Amap.error() || '请检查 JS API Key 与安全密钥'), 5600);
        }
      });
    } else {
      App.View.setStatus(App.Config.hasJsApi() ? '就绪' : '仅静态地图', App.Config.hasJsApi() ? 'ok' : '');
    }

    if (!cfg.deepseekKey) setTimeout(() => toast('首次使用请点右上角「设置」填写密钥', 4200), 600);
    if (App.Config.isFile() && !cfg.amapWebKey) {
      setTimeout(() => toast('提示：Web 服务 Key 与 JS API Key 是两种不同的 Key', 5200), 1400);
    }
    els.input.focus();
  })();
})();
