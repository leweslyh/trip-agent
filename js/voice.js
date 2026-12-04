/* 语音输入：优先浏览器 SpeechRecognition，失败/不支持时回退硅基流动语音转文字 */
window.App = window.App || {};

App.Voice = (function () {
  let els = {};
  let onText = null;
  let mode = '';
  let recognition = null;
  let recorder = null;
  let stream = null;
  let chunks = [];
  let mime = '';
  let timer = 0;
  let startedAt = 0;

  function setStatus(text, kind) {
    if (!els.status) return;
    els.status.textContent = text;
    els.status.dataset.kind = kind || '';
  }

  function setActive(active) {
    if (!els.button) return;
    els.button.classList.toggle('active', !!active);
    els.button.textContent = active ? '停止语音' : '语音输入';
    els.button.setAttribute('aria-pressed', active ? 'true' : 'false');
  }

  function dispatchInput() {
    if (!els.input) return;
    els.input.dispatchEvent(new Event('input', { bubbles: true }));
    onText && onText(els.input.value);
  }

  function setDraft(text) {
    if (!els.input) return;
    els.input.value = String(text || '');
    dispatchInput();
  }

  function appendText(text) {
    const value = String(text || '').trim();
    if (!value || !els.input) return;
    const prev = els.input.value.replace(/\s+$/, '');
    els.input.value = prev ? prev + ' ' + value : value;
    els.input.focus();
    dispatchInput();
  }

  function clearRuntime() {
    clearInterval(timer);
    timer = 0;
    if (stream) {
      stream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
      stream = null;
    }
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.onstop = null; recorder.stop(); } catch (e) {}
    }
    recorder = null;
    chunks = [];
    mime = '';
    recognition = null;
    startedAt = 0;
  }

  function finish(status, kind) {
    clearRuntime();
    mode = '';
    setActive(false);
    if (status) setStatus(status, kind);
  }

  function startBrowserRecognition() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return false;

    try {
      recognition = new SR();
    } catch (e) {
      return false;
    }

    recognition.lang = 'zh-CN';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    let finalText = '';
    mode = 'browser';
    setActive(true);
    setStatus('请说话…（浏览器语音识别）', 'busy');

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const item = event.results[i];
        const text = item[0] && item[0].transcript ? item[0].transcript : '';
        if (item.isFinal) finalText += text;
        else interim += text;
      }
      if (finalText || interim) {
        setDraft(finalText + interim);
        setStatus('识别中：' + (finalText + interim).slice(-36), 'busy');
      }
    };

    recognition.onerror = (event) => {
      const code = event && event.error ? event.error : 'unknown';
      if (code === 'aborted') {
        finish('', '');
        return;
      }
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        finish('麦克风权限被拒绝，请允许后重试', 'err');
        return;
      }
      if (code === 'no-speech') {
        finish('没有听到声音，请靠近麦克风重试', 'warn');
        return;
      }
      setStatus('浏览器识别失败，正在切换语音转写…', 'warn');
      clearRuntime();
      mode = '';
      startRecorder();
    };

    recognition.onend = () => {
      if (mode !== 'browser') return;
      const ok = !!finalText.trim();
      finish(ok ? '已识别，可点击发送' : '未识别到内容，请重试', ok ? 'ok' : 'warn');
    };

    try {
      recognition.start();
      return true;
    } catch (e) {
      finish('', '');
      return false;
    }
  }

  function pickMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
    for (const type of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(type)) return type;
      } catch (e) {}
    }
    return '';
  }

  async function startRecorder() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      finish('当前浏览器既不支持语音识别，也无法录音', 'err');
      return;
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
      });
    } catch (e) {
      finish('无法访问麦克风：' + (e && e.message ? e.message : '权限被拒绝'), 'err');
      return;
    }

    mime = pickMime();
    chunks = [];
    startedAt = Date.now();
    mode = 'recording';

    try {
      recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : undefined);
    } catch (e) {
      finish('录音初始化失败：' + (e && e.message ? e.message : '未知错误'), 'err');
      return;
    }

    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    try { recorder.start(250); } catch (e) {
      finish('录音启动失败：' + (e && e.message ? e.message : '未知错误'), 'err');
      return;
    }

    setActive(true);
    setStatus('录音中 · 再次点击结束并转写', 'busy');
    clearInterval(timer);
    timer = setInterval(() => {
      if (mode !== 'recording') return;
      const sec = Math.floor((Date.now() - startedAt) / 1000);
      setStatus('录音中 ' + sec + 's · 再次点击结束', 'busy');
      if (sec >= 60) stopRecorder();
    }, 300);
  }

  async function transcribe(blob, ext) {
    const cfg = App.Config.get();
    const key = String(cfg.siliconKey || '').trim();
    if (!key) throw new Error('未配置硅基流动 API Key');
    if (blob.size > 12 * 1024 * 1024) throw new Error('录音过长，请缩短后重试');

    const base = String(cfg.siliconBase || 'https://api.siliconflow.cn/v1').replace(/\/+$/, '');
    const form = new FormData();
    form.append('file', blob, 'voice_' + Date.now() + '.' + ext);
    form.append('model', cfg.asrModel || 'FunAudioLLM/SenseVoiceSmall');

    let res;
    try {
      res = await fetch(base + '/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key },
        body: form
      });
    } catch (e) {
      throw new Error('语音转写请求失败：' + (e && e.message ? e.message : '网络异常'));
    }

    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }

    if (!res.ok) {
      const msg = (data && ((data.error && data.error.message) || data.message || data.detail)) || text.slice(0, 160) || ('HTTP ' + res.status);
      if (res.status === 401) throw new Error('硅基流动 API Key 无效');
      if (res.status === 402 || res.status === 403) throw new Error('硅基流动账户余额不足或无权限：' + msg);
      throw new Error('语音转写失败：' + msg);
    }

    const result = (data && (data.text || (data.segments && data.segments.map(s => s.text).join('')))) || '';
    if (!String(result).trim()) throw new Error('没有识别到语音内容，请靠近麦克风再说一次');
    return String(result).trim();
  }

  async function stopRecorder() {
    if (mode !== 'recording') return;
    mode = 'transcribing';
    clearInterval(timer);
    timer = 0;
    setStatus('正在转写语音…', 'busy');
    setActive(true);

    const rec = recorder;
    if (rec && rec.state !== 'inactive') {
      await new Promise(resolve => {
        rec.onstop = resolve;
        try { rec.stop(); } catch (e) { resolve(); }
      });
    }

    const type = mime || 'audio/webm';
    const blob = new Blob(chunks, { type });
    const ext = type.indexOf('mp4') >= 0 ? 'mp4' : type.indexOf('ogg') >= 0 ? 'ogg' : 'webm';
    clearRuntime();

    if (!blob.size) {
      finish('没有录到声音，请检查麦克风', 'err');
      return;
    }

    try {
      const text = await transcribe(blob, ext);
      appendText(text);
      finish('已转写，可点击发送', 'ok');
    } catch (e) {
      finish(e && e.message ? e.message : '语音转写失败', 'err');
    }
  }

  function toggle() {
    if (mode === 'browser' || mode === 'recording') {
      if (mode === 'recording') stopRecorder();
      else if (recognition) {
        try { recognition.stop(); } catch (e) { finish('', ''); }
      }
      return;
    }
    if (mode === 'transcribing') return;
    if (!startBrowserRecognition()) startRecorder();
  }

  function init(options) {
    els = {
      button: options && options.button,
      status: options && options.status,
      input: options && options.input
    };
    onText = options && typeof options.onText === 'function' ? options.onText : null;
    if (els.button) els.button.addEventListener('click', toggle);
    setStatus('语音输入：浏览器优先，失败自动转写', '');
    setActive(false);
  }

  return { init, toggle, isActive: () => !!mode };
})();
