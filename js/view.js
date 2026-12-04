/* 右侧展示区：标签切换、静态地图、地铁图、调用轨迹 */
window.App = window.App || {};

App.View = (function () {
  const tabs = Array.from(document.querySelectorAll('.tab'));
  const panes = {};
  document.querySelectorAll('.pane').forEach(p => { panes[p.dataset.pane] = p; });

  const els = {
    badge: document.getElementById('trace-badge'),
    traceList: document.getElementById('trace-list'),
    traceClear: document.getElementById('trace-clear'),
    staticFig: document.getElementById('static-figure'),
    staticImg: document.getElementById('static-img'),
    staticCap: document.getElementById('static-caption'),
    staticOpen: document.getElementById('static-open'),
    staticEmpty: document.getElementById('static-empty'),
    metroFrame: document.getElementById('metro-frame'),
    metroEmpty: document.getElementById('metro-empty'),
    metroCity: document.getElementById('metro-city'),
    metroOpen: document.getElementById('metro-open'),
    modeBtn: document.getElementById('btn-mode'),
    status: document.getElementById('status'),
    statusText: document.getElementById('status-text')
  };

  const TOOL_NAMES = {
    ip_locate: 'IP 定位',
    geocode: '地理编码',
    regeo: '逆地理编码',
    search_poi: '地点搜索',
    route_plan: '路径规划',
    weather: '天气查询',
    static_map: '静态地图',
    show_metro: '地铁图',
    map_control: '地图控制'
  };

  let current = '';
  let traceItems = [];
  let lastStatic = '';

  /* ---------------- 标签 ---------------- */
  function resolveInitialTab() {
    const want = App.Config.get().tab || 'auto';
    if (want === 'auto' || !panes[want]) {
      return App.Config.hasJsApi() ? 'interactive' : 'static';
    }
    if (want === 'interactive' && !App.Config.hasJsApi()) return 'static';
    return want;
  }

  function switchTab(name, persist) {
    if (!panes[name]) return;
    current = name;

    tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    Object.keys(panes).forEach(k => { panes[k].hidden = k !== name; });

    if (persist !== false) App.Config.save({ tab: name });

    if (name === 'interactive') {
      App.Amap.mount().then(ok => {
        if (ok) { App.Amap.hideHint(); App.Amap.resize(); }
        syncModeBtn();
      });
    }
    syncModeBtn();
  }

  function syncModeBtn() {
    if (!els.modeBtn) return;
    const ready = current === 'interactive' && App.Amap.isReady();
    els.modeBtn.hidden = !ready;
    const mode = App.Config.get().viewMode === '3D' ? '3D' : '2D';
    els.modeBtn.textContent = mode === '3D' ? '切到 2D' : '切到 3D';
  }

  /* ---------------- 状态 ---------------- */
  function setStatus(text, state) {
    if (!els.status) return;
    els.statusText.textContent = text;
    els.status.className = 'status-pill' + (state ? ' ' + state : '');
  }

  /* ---------------- 静态地图 ---------------- */
  function showStatic(url, caption) {
    lastStatic = url;
    els.staticEmpty.hidden = true;
    els.staticFig.hidden = false;
    els.staticCap.textContent = caption || '';
    els.staticOpen.href = url;
    els.staticImg.src = url;
    switchTab('static', false);
  }

  /** 生成静态图 URL（供工具使用，不直接展示） */
  function staticImage(url, caption) {
    els.staticImg.onerror = () => {
      setStatus('静态地图加载失败', 'err');
      els.staticCap.textContent = '图片加载失败：请检查「高德 Web 服务 Key」是否正确、额度是否充足';
    };
    showStatic(url, caption);
  }

  /* ---------------- 地铁图 ---------------- */
  function showMetro(adcode, cityName) {
    const url = 'https://map.amap.com/subway/index.html?city=' + encodeURIComponent(adcode || '110000');
    if (els.metroFrame.dataset.city !== String(adcode)) {
      els.metroFrame.dataset.city = String(adcode);
      els.metroFrame.src = url;
    }
    els.metroFrame.hidden = false;
    els.metroEmpty.hidden = true;
    els.metroCity.textContent = (cityName || '城市') + ' · 地铁线网';
    els.metroOpen.href = url;
    switchTab('metro', false);
  }

  /* ---------------- 调用轨迹 ---------------- */
  function shortJson(v, limit) {
    let s;
    try {
      s = typeof v === 'string' ? v : JSON.stringify(v);
    } catch (e) {
      s = String(v);
    }
    if (!s) return '（空）';
    return s.length > (limit || 1200) ? s.slice(0, limit || 1200) + '\n…（已截断）' : s;
  }

  function renderTrace() {
    if (!els.badge) return;
    els.badge.textContent = String(traceItems.length);

    if (!traceItems.length) {
      els.traceList.innerHTML = '<div class="empty-state"><h3>暂无调用</h3><p>发起提问后，这里会按时间顺序列出工具名、参数、耗时与返回摘要。</p></div>';
      return;
    }

    els.traceList.innerHTML = traceItems.map((it, i) => {
      const time = it.time.toLocaleTimeString('zh-CN', { hour12: false });
      return (
        '<article class="trace-item' + (it.ok ? '' : ' err') + '">' +
          '<div class="trace-top">' +
            '<span class="t-time">' + time + '</span>' +
            '<b>' + escapeHtml(TOOL_NAMES[it.tool] || it.tool) + '</b>' +
            '<span class="t-flag">' + (it.ok ? '成功' : '失败') + '</span>' +
            '<span class="t-ms">' + it.ms + ' ms</span>' +
          '</div>' +
          '<p class="trace-sum">' + escapeHtml(it.summary || '') + '</p>' +
          '<details><summary>参数</summary><pre>' + escapeHtml(shortJson(it.args, 600)) + '</pre></details>' +
          '<details' + (i === 0 ? '' : '') + '><summary>返回</summary><pre>' + escapeHtml(shortJson(it.raw, 1200)) + '</pre></details>' +
        '</article>'
      );
    }).join('');
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function addTrace(entry) {
    traceItems.unshift({
      time: new Date(),
      tool: entry.tool,
      ok: !!entry.ok,
      ms: entry.ms || 0,
      summary: entry.summary || '',
      args: entry.args,
      raw: entry.raw
    });
    if (traceItems.length > 60) traceItems.length = 60;
    renderTrace();
  }

  function clearTrace() {
    traceItems = [];
    renderTrace();
  }

  function count() { return traceItems.length; }

  /* ---------------- 初始化 ---------------- */
  function init() {
    tabs.forEach(t => t.addEventListener('click', () => switchTab(t.dataset.tab)));
    els.traceClear.addEventListener('click', clearTrace);

    els.modeBtn.addEventListener('click', async () => {
      const mode = App.Config.get().viewMode === '3D' ? '2D' : '3D';
      await App.Amap.setMode(mode);
      syncModeBtn();
    });

    renderTrace();
    switchTab(resolveInitialTab(), false);
  }

  return {
    init, switchTab,
    showStatic, staticImage, showMetro,
    addTrace, clearTrace, count,
    setStatus, syncModeBtn,
    get currentTab() { return current; },
    get lastStatic() { return lastStatic; }
  };
})();
