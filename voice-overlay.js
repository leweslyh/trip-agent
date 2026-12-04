/* 通用语音输入补丁：浏览器 SpeechRecognition 优先，失败回退硅基流动转写 */
(function () {
  'use strict';

  var SF_KEY = 'sk-qxpniwjjoskcakvtjfyjczxtmpqzdnqmppflykdajrwsevcp';
  var SF_BASE = 'https://api.siliconflow.cn/v1';
  var ASR_MODEL = 'FunAudioLLM/SenseVoiceSmall';

  var input = null;
  var button = null;
  var status = null;
  var mode = '';
  var recognition = null;
  var recorder = null;
  var stream = null;
  var chunks = [];
  var mime = '';
  var timer = 0;

  function injectStyle() {
    if (document.getElementById('voice-overlay-style')) return;
    var style = document.createElement('style');
    style.id = 'voice-overlay-style';
    style.textContent =
      '.voice-overlay-btn{margin-left:6px;padding:5px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#0f766e;font:12px/1.4 inherit;cursor:pointer;white-space:nowrap}' +
      '.voice-overlay-btn:hover{border-color:#14b8a6;background:#f0fdfa}' +
      '.voice-overlay-btn.active{background:#dc2626;border-color:#dc2626;color:#fff}' +
      '.voice-overlay-btn:disabled{opacity:.5;cursor:not-allowed}' +
      '.voice-overlay-status{margin-left:4px;font-size:11px;color:#64748b}';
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
    var area = el.getBoundingClientRect().width * el.getBoundingClientRect().height;
    if (area > 4000) s += 1;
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

  function setStatus(text, kind) {
    if (!status) return;
    status.textContent = text || '';
    status.style.color = kind === 'err' ? '#dc2626' : kind === 'ok' ? '#059669' : kind === 'busy' ? '#0f766e' : '#64748b';
  }

  function setActive(active) {
    if (!button) return;
    button.textContent = active ? '停止语音' : '语音输入';
    button.classList.toggle('active', !!active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  }

  function clearRuntime() {
    clearInterval(timer);
    timer = 0;
    if (stream) {
      stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
      stream = null;
    }
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.onstop = null; recorder.stop(); } catch (e) {}
    }
    recorder = null;
    chunks = [];
    mime = '';
    recognition = null;
  }

  function finish(statusText, kind) {
    clearRuntime();
    mode = '';
    setActive(false);
    setStatus(statusText || '', kind);
  }

  function startBrowser() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return false;
    try { recognition = new SR(); } catch (e) { return false; }

    recognition.lang = 'zh-CN';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    var finalText = '';
    mode = 'browser';
    setActive(true);
    setStatus('请说话…（浏览器识别）', 'busy');

    recognition.onresult = function (event) {
      var interim = '';
      for (var i = event.resultIndex; i < event.results.length; i++) {
        var item = event.results[i];
        var text = item[0] && item[0].transcript ? item[0].transcript : '';
        if (item.isFinal) finalText += text;
        else interim += text;
      }
      if (finalText || interim) {
        setValue(finalText + interim);
        setStatus('识别中：' + (finalText + interim).slice(-32), 'busy');
      }
    };

    recognition.onerror = function (event) {
      var code = event && event.error ? event.error : 'unknown';
      if (code === 'aborted') { finish('', ''); return; }
      if (code === 'no-speech') { finish('没有听到声音，请重试', 'warn'); return; }
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        finish('麦克风权限被拒绝，请允许后重试', 'err');
        return;
      }
      setStatus('浏览器识别失败，切换语音转写…', 'warn');
      clearRuntime();
      mode = '';
      startRecorder();
    };

    recognition.onend = function () {
      if (mode !== 'browser') return;
      var ok = !!finalText.trim();
      finish(ok ? '已识别，可点击发送' : '未识别到内容', ok ? 'ok' : 'warn');
    };

    try { recognition.start(); return true; } catch (e) { finish('', ''); return false; }
  }

  function pickMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    var list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
    for (var i = 0; i < list.length; i++) {
      try { if (MediaRecorder.isTypeSupported(list[i])) return list[i]; } catch (e) {}
    }
    return '';
  }

  async function startRecorder() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      finish('当前浏览器不支持语音输入与录音', 'err');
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
    mode = 'recording';
    try {
      recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : undefined);
    } catch (e) {
      finish('录音初始化失败', 'err');
      return;
    }
    recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    try { recorder.start(250); } catch (e) { finish('录音启动失败', 'err'); return; }

    setActive(true);
    setStatus('录音中 · 再次点击结束', 'busy');
    var started = Date.now();
    clearInterval(timer);
    timer = setInterval(function () {
      if (mode !== 'recording') return;
      var sec = Math.floor((Date.now() - started) / 1000);
      setStatus('录音中 ' + sec + 's · 再次点击结束', 'busy');
      if (sec >= 60) stopRecorder();
    }, 300);
  }

  async function transcribe(blob, ext) {
    if (!SF_KEY) throw new Error('尚未配置硅基流动 API Key');
    if (blob.size > 12 * 1024 * 1024) throw new Error('录音过长，请缩短后重试');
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
      throw new Error('语音转写请求失败：' + (e && e.message ? e.message : '网络异常'));
    }
    var text = await res.text();
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!res.ok) {
      var msg = (data && ((data.error && data.error.message) || data.message || data.detail)) || text.slice(0, 160) || ('HTTP ' + res.status);
      if (res.status === 401) throw new Error('硅基流动 API Key 无效');
      if (res.status === 402 || res.status === 403) throw new Error('硅基流动账户余额不足：' + msg);
      throw new Error('语音转写失败：' + msg);
    }
    var result = (data && (data.text || (data.segments && data.segments.map(function (s) { return s.text; }).join('')))) || '';
    if (!String(result).trim()) throw new Error('没有识别到语音内容');
    return String(result).trim();
  }

  async function stopRecorder() {
    if (mode !== 'recording') return;
    mode = 'transcribing';
    clearInterval(timer);
    setActive(true);
    setStatus('正在转写语音…', 'busy');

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
    clearRuntime();

    if (!blob.size) { finish('没有录到声音', 'err'); return; }
    try {
      var text = await transcribe(blob, ext);
      appendValue(text);
      finish('已转写，可点击发送', 'ok');
    } catch (e) {
      finish(e && e.message ? e.message : '语音转写失败', 'err');
    }
  }

  function toggle() {
    if (mode === 'recording') { stopRecorder(); return; }
    if (mode === 'browser') {
      if (recognition) { try { recognition.stop(); } catch (e) { finish('', ''); } }
      return;
    }
    if (mode === 'transcribing') return;
    if (!startBrowser()) startRecorder();
  }

  function init() {
    if (document.querySelector('[data-action="voice"], [id*="voice" i], [id*="mic" i]')) return;
    injectStyle();
    input = findInput();
    if (!input) return;

    button = document.createElement('button');
    button.type = 'button';
    button.className = 'voice-overlay-btn';
    button.textContent = '语音输入';
    button.title = '浏览器语音识别优先，失败自动调用硅基流动转写';
    button.addEventListener('click', toggle);

    status = document.createElement('span');
    status.className = 'voice-overlay-status';
    status.textContent = '';

    input.insertAdjacentElement('afterend', status);
    input.insertAdjacentElement('afterend', button);
    setStatus('浏览器优先 · 可语音输入', '');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
