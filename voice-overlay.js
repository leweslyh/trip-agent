/* 通用语音输入补丁：浏览器本地识别与硅基流动云端转写并行，取优先成功的结果 */
(function () {
  'use strict';

  var SF_KEY = 'sk-qxpniwjjoskcakvtjfyjczxtmpqzdnqmppflykdajrwsevcp';
  var SF_BASE = 'https://api.siliconflow.cn/v1';
  var ASR_MODEL = 'FunAudioLLM/SenseVoiceSmall';
  var ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>';
  var CLOUD_LIMIT = 60000;

  var input = null;
  var button = null;
  var mode = '';
  var recognition = null;
  var recorder = null;
  var stream = null;
  var chunks = [];
  var mime = '';
  var cloudTimer = 0;
  var cloudStartedAt = 0;
  var settled = false;

  function injectStyle() {
    if (document.getElementById('voice-overlay-style')) return;
    var style = document.createElement('style');
    style.id = 'voice-overlay-style';
    style.textContent =
      '.voice-overlay-btn{margin-left:6px;width:32px;height:30px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#0f766e;cursor:pointer;vertical-align:middle;flex:0 0 auto}' +
      '.voice-overlay-btn:hover{border-color:#14b8a6;background:#f0fdfa}' +
      '.voice-overlay-btn.active{background:#dc2626;border-color:#dc2626;color:#fff}' +
      '.voice-overlay-btn:disabled{opacity:.5;cursor:not-allowed}';
    document.head.appendChild(style);
  }

  function visible(el) {
    return !!(el && (el.offsetParent !== null || el.getClientRects().length));
  }

  function score(el) {
    var s = 0;
    var tag = el.tagName.toLowerCase();
    var id = String(el.id || '').toLowerCase();
    var cls = String(el.className || '').toLowerCase();
    var ph = String(el.getAttribute('placeholder') || '').toLowerCase();
    var type = String(el.getAttribute('type') || '').toLowerCase();
    if (type === 'search' || type === 'password' || type === 'hidden' || type === 'number') s -= 5;
    if (tag === 'textarea') s += 4;
    if (el.isContentEditable) s += 3;
    if (/input|chat|message|prompt|question|query|ask|user|content/.test(id + ' ' + cls)) s += 3;
    if (/输入|提问|消息|问题|说点|发送|content|message|ask|question/.test(ph)) s += 2;
    var rect = el.getBoundingClientRect();
    if (rect.width * rect.height > 4000) s += 1;
    return s;
  }

  function findInput() {
    var preferred = document.getElementById('lhrInput');
    if (preferred) return preferred;
    var candidates = Array.prototype.slice.call(document.querySelectorAll(
      'textarea, input[type="text"], input:not([type]), [contenteditable="true"]'
    )).filter(visible);
    if (!candidates.length) return null;
    candidates.sort(function (a, b) { return score(b) - score(a); });
    return score(candidates[0]) > 0 ? candidates[0] : null;
  }

  function getValue() {
    if (!input) return '';
    return input.isContentEditable ? String(input.textContent || '') : String(input.value || '');
  }

  function setValue(text) {
    if (!input) return;
    var value = String(text || '');
    if (input.isContentEditable) input.textContent = value;
    else input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    try { input.focus(); } catch (e) {}
  }

  function appendValue(text) {
    var value = String(text || '').trim();
    if (!value) return;
    var prev = getValue().replace(/\s+$/, '');
    setValue(prev ? prev + ' ' + value : value);
  }

  function setStatus(text) {
    if (!button) return;
    button.title = text || '语音输入';
    button.setAttribute('aria-label', text || '语音输入');
  }

  function setActive(active) {
    if (!button) return;
    button.classList.toggle('active', !!active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  }

  function cleanupBrowser() {
    var rec = recognition;
    recognition = null;
    if (!rec) return;
    try { rec.onresult = null; rec.onerror = null; rec.onend = null; } catch (e) {}
    try { if (rec.abort) rec.abort(); } catch (e) {}
  }

  function cleanupCloud() {
    clearInterval(cloudTimer);
    cloudTimer = 0;
    cloudStartedAt = 0;
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.onstop = null; recorder.stop(); } catch (e) {}
    }
    recorder = null;
    chunks = [];
    mime = '';
    if (stream) {
      stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
      stream = null;
    }
  }

  function cleanupAll() {
    cleanupBrowser();
    cleanupCloud();
  }

  function finish(statusText) {
    cleanupAll();
    mode = '';
    settled = false;
    setActive(false);
    setStatus(statusText || '语音输入');
  }

  function settle(text) {
    var value = String(text || '').trim();
    if (settled || !value) return;
    settled = true;
    cleanupAll();
    mode = '';
    setActive(false);
    appendValue(value);
    setStatus('语音识别完成');
  }

  function startBrowserPath() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return false;
    try { recognition = new SR(); } catch (e) { return false; }

    recognition.lang = 'zh-CN';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = function (event) {
      if (settled) return;
      var finalText = '';
      for (var i = 0; i < event.results.length; i++) {
        var item = event.results[i];
        if (item.isFinal) finalText += item[0] && item[0].transcript ? item[0].transcript : '';
      }
      if (finalText.trim()) settle(finalText);
    };

    recognition.onerror = function () {
      if (settled) return;
      cleanupBrowser();
      if (mode === 'race' && !recorder) finish('语音识别失败');
    };

    recognition.onend = function () {
      if (settled) return;
      cleanupBrowser();
      if (mode === 'race' && !recorder) finish('未识别到内容');
    };

    try { recognition.start(); return true; } catch (e) { cleanupBrowser(); return false; }
  }

  function pickMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    var list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
    for (var i = 0; i < list.length; i++) {
      try { if (MediaRecorder.isTypeSupported(list[i])) return list[i]; } catch (e) {}
    }
    return '';
  }

  async function transcribe(blob, ext) {
    if (!SF_KEY) throw new Error('尚未配置硅基流动 API Key');
    if (blob.size > 12 * 1024 * 1024) throw new Error('录音过长');
    var form = new FormData();
    form.append('file', blob, 'voice_' + Date.now() + '.' + ext);
    form.append('model', ASR_MODEL);
    var res;
    try {
      res = await fetch(SF_BASE.replace(/\/+$/, '') + '/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + SF_KEY },
        body: form
      });
    } catch (e) {
      throw new Error('语音转写请求失败');
    }
    var text = await res.text();
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!res.ok) {
      var msg = (data && ((data.error && data.error.message) || data.message || data.detail)) || text.slice(0, 120) || ('HTTP ' + res.status);
      throw new Error('语音转写失败：' + msg);
    }
    var result = (data && (data.text || (data.segments && data.segments.map(function (s) { return s.text; }).join('')))) || '';
    if (!String(result).trim()) throw new Error('没有识别到语音内容');
    return String(result).trim();
  }

  async function stopCloudAndTranscribe() {
    if (!recorder) return;
    clearInterval(cloudTimer);
    cloudTimer = 0;
    mode = 'transcribing';
    setStatus('正在转写语音');

    var rec = recorder;
    if (rec && rec.state !== 'inactive') {
      await new Promise(function (resolve) {
        rec.onstop = resolve;
        try { rec.stop(); } catch (e) { resolve(); }
      });
    }

    var type = mime || 'audio/webm';
    var blob = new Blob(chunks, { type: type });
    var ext = type.indexOf('mp4') >= 0 ? 'mp4' : type.indexOf('ogg') >= 0 ? 'ogg' : 'webm';
    cleanupCloud();

    if (!blob.size) {
      if (!recognition) finish('没有录到声音');
      return;
    }

    try {
      settle(await transcribe(blob, ext));
    } catch (e) {
      if (!recognition) finish(e && e.message ? e.message : '语音转写失败');
    }
  }

  async function startCloudPath(browserStarted) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      if (!browserStarted) finish('当前浏览器不支持语音输入');
      return;
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
      });
    } catch (e) {
      if (!browserStarted) finish('无法访问麦克风');
      return;
    }

    mime = pickMime();
    chunks = [];
    cloudStartedAt = Date.now();
    try {
      recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : undefined);
    } catch (e) {
      cleanupCloud();
      if (!browserStarted) finish('录音初始化失败');
      return;
    }

    recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    try {
      recorder.start(250);
    } catch (e) {
      cleanupCloud();
      if (!browserStarted) finish('录音启动失败');
      return;
    }

    setStatus('点击停止并转写');
    clearInterval(cloudTimer);
    cloudTimer = setInterval(function () {
      if (mode !== 'race' || !recorder) return;
      if (Date.now() - cloudStartedAt >= CLOUD_LIMIT) stopCloudAndTranscribe();
    }, 250);
  }

  function startRace() {
    settled = false;
    mode = 'race';
    setActive(true);
    setStatus('语音识别中');
    var browserStarted = startBrowserPath();
    startCloudPath(browserStarted);
  }

  function toggle() {
    if (mode === 'race') {
      if (recorder && recorder.state === 'recording') {
        cleanupBrowser();
        stopCloudAndTranscribe();
      } else {
        cleanupBrowser();
        finish('语音输入已取消');
      }
      return;
    }
    if (mode === 'transcribing') return;
    startRace();
  }

  function init() {
    if (document.querySelector('[data-action="voice"], [id*="voice" i], [id*="mic" i]')) return;
    injectStyle();
    input = findInput();
    if (!input) return;

    button = document.createElement('button');
    button.type = 'button';
    button.className = 'voice-overlay-btn';
    button.innerHTML = ICON;
    button.title = '语音输入';
    button.setAttribute('aria-label', '语音输入');
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', toggle);

    input.insertAdjacentElement('afterend', button);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
