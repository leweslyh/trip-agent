/* 配置管理：所有密钥只保存在浏览器 localStorage，不上传任何服务器 */
window.App = window.App || {};

App.Config = (function () {
  const KEY = 'travel-agent.config.v2';
  const LEGACY = 'travel-agent.config.v1';

  const defaults = {
    deepseekKey: '',
    deepseekBase: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    amapWebKey: '',      // 高德 Web 服务（REST）
    amapJsKey: '',       // 高德 Web 端（JS API 2.0）
    securityCode: '',    // JS API 安全密钥 securityJsCode
    theme: 'light',
    viewMode: '2D',
    tab: 'auto'
  };

  let current = { ...defaults };

  function read(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function load() {
    const stored = read(KEY);
    if (stored) {
      current = { ...defaults, ...stored };
    } else {
      const legacy = read(LEGACY); // 兼容上一版配置
      if (legacy) current = { ...defaults, ...legacy };
    }
    return current;
  }

  function save(patch) {
    current = { ...current, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(current));
    } catch (e) {
      console.warn('[config] 保存失败：localStorage 不可用', e);
    }
    return current;
  }

  const get = () => current;
  const readyForChat = () => !!current.deepseekKey;
  const hasJsApi = () => !!(current.amapJsKey && current.securityCode);
  const webKey = () => current.amapWebKey;
  const isFile = () => location.protocol === 'file:';

  load();

  return { defaults, load, save, get, readyForChat, hasJsApi, webKey, isFile };
})();
