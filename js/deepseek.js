/* DeepSeek 对话：流式输出 + Function Calling */
window.App = window.App || {};

App.DeepSeek = (function () {
  function endpoint() {
    const base = String(App.Config.get().deepseekBase || 'https://api.deepseek.com').trim().replace(/\/+$/, '');
    if (/\/chat\/completions$/.test(base)) return base; // 允许直接填完整地址
    return base + '/chat/completions';
  }

  /**
   * 单轮流式对话
   * @returns {Promise<{content:string, toolCalls:Array}>}
   */
  async function stream({ messages, tools, onContent, onReasoning, signal }) {
    const cfg = App.Config.get();
    if (!cfg.deepseekKey) throw new Error('请先在设置中填写 DeepSeek API Key');

    const model = cfg.model || 'deepseek-chat';
    const body = {
      model,
      messages,
      stream: true,
      temperature: 0.6,
      max_tokens: 2048
    };
    // deepseek-reasoner 目前不支持 Function Calling
    if (tools && tools.length && model !== 'deepseek-reasoner') {
      body.tools = tools;
      body.tool_choice = 'auto';
    }

    let res;
    try {
      res = await fetch(endpoint(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + cfg.deepseekKey
        },
        body: JSON.stringify(body),
        signal
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      throw new Error('无法连接 DeepSeek（可能是浏览器跨域限制或网络异常），可在设置中填写转发地址后重试');
    }

    if (!res.ok) {
      let detail = '';
      try {
        const err = await res.json();
        detail = (err.error && err.error.message) || JSON.stringify(err);
      } catch (e) {
        detail = await res.text().catch(() => '');
      }
      throw new Error('DeepSeek 接口错误（' + res.status + '）：' + (detail || '未知错误'));
    }

    if (!res.body || !res.body.getReader) throw new Error('当前浏览器不支持流式响应，请更换 Chrome / Edge 最新版');
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let content = '';
    let reasoning = '';
    const toolMap = new Map();

    function handleLine(raw) {
      const line = raw.trim();
      if (!line || line[0] === ':') return;
      if (!line.startsWith('data:')) return;

      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') return;

      let json;
      try {
        json = JSON.parse(payload);
      } catch (e) {
        return;
      }

      const choice = json.choices && json.choices[0];
      const delta = choice && choice.delta;
      if (!delta) return;

      if (delta.reasoning_content) {
        reasoning += delta.reasoning_content;
        onReasoning && onReasoning(delta.reasoning_content);
      }

      if (delta.content) {
        content += delta.content;
        onContent && onContent(delta.content);
      }

      if (delta.tool_calls) {
        delta.tool_calls.forEach(tc => {
          const i = tc.index || 0;
          if (!toolMap.has(i)) toolMap.set(i, { id: '', type: 'function', function: { name: '', arguments: '' } });
          const item = toolMap.get(i);
          if (tc.id) item.id = tc.id;
          if (tc.function) {
            if (tc.function.name) item.function.name += tc.function.name;
            if (tc.function.arguments) item.function.arguments += tc.function.arguments;
          }
        });
      }
    }

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        handleLine(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 1);
      }
    }
    // 少数实现结尾不带换行，补处理残留内容
    if (buffer.trim()) handleLine(buffer);

    const toolCalls = [...toolMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, v], i) => ({
        id: v.id || 'call_' + Date.now() + '_' + i,
        type: 'function',
        function: { name: v.function.name, arguments: v.function.arguments || '{}' }
      }))
      .filter(tc => tc.function.name);

    return { content, reasoning, toolCalls };
  }

  return { stream };
})();
