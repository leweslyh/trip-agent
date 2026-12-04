/* 配置管理：内置语音凭据 + localStorage 覆盖，所有密钥仅保存在本机浏览器 */
window.App = window.App || {};

App.Config = (function () {
  const PROJECT_ID = String(window.PROJECT_ID || 'default');
  const KEY = 'travel-agent.config.v2.' + PROJECT_ID;
  const LEGACY = 'travel-agent.config.v1.' + PROJECT_ID;

  /* 内置凭据：课程演示用；用户可在设置中覆盖 */
  const BUILTIN = {
    deepseekKey: '',
    amapWebKey: '',
    amapJsKey: '',
    securityCode: '',
    siliconKey: 'sk-qxpniwjjoskcakvtjfyjczxtmpqzdnqmppflykdajrwsevcp'
  };

  const defaults = {
    ...BUILTIN,
    deepseekBase: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    siliconBase: 'https://api.siliconflow.cn/v1',
    asrModel: 'FunAudioLLM/SenseVoiceSmall',
    theme: 'light',
    viewMode: '2D',
    tab: 'auto'
  };

  const REQUIRED = Object.keys(BUILTIN);
  let current = { ...defaults };

  function read(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function normalize() {
    REQUIRED.forEach(k => {
      if (!current[k]) current[k] = BUILTIN[k];
    });
  }

  function load() {
    const stored = read(KEY) || read(LEGACY);
    current = { ...defaults, ...(stored || {}) };
    normalize();
    return current;
  }

  function save(patch) {
    current = { ...current, ...(patch || {}) };
    normalize();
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
  const projectId = () => PROJECT_ID;

  load();

  return { defaults, load, save, get, readyForChat, hasJsApi, webKey, isFile, projectId };
})();
