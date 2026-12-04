(function () {
  'use strict';
  var TA = window.TA;

  var API_URL = 'https://api.deepseek.com/chat/completions';
  var MAX_ROUNDS = 6;
  var MAX_TOOL_CHARS = 6000;

  TA.SYSTEM_PROMPT = [
    '你是「出行小助手」，一个由 DeepSeek Function Calling 驱动、通过高德地图工具获取实时数据的出行规划 Agent。',
    '',
    '必须遵守：',
    '1. 地点、地址、坐标、路线、距离、耗时、天气、电话等实时信息只能来自工具返回结果，禁止凭记忆或推测编造。',
    '2. 缺少数据就调用工具。工具报错时如实说明失败原因，可调整参数重试一次；仍然失败就明确告诉用户无法获取，绝不能用编造内容替代。',
    '3. 坐标统一用"经度,纬度"，必须来自工具结果（如 search_places 或 geocode_address 的 location 字段）。',
    '4. 用户希望"画出来/标出来"时调用 draw_map；交互地图不可用时可用 draw_static_map；地铁相关用 show_subway_map；路线规划后路线会自动绘制。',
    '5. 回答用中文，先给结论，再给要点；列表不超过 8 条；不要输出 HTML 代码。',
    '6. 回答最后单独一行注明数据来源，例如「数据来源：高德地点搜索、高德路线规划」。',
    '7. 不要向用户解释工具的技术细节（JSONP、Key、Function Calling 等），除非用户主动询问配置。'
  ].join('\n');

  function nowStamp() {
    var d = new Date();
    var week = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0') + ' 周' + week + ' ' + TA.nowTime(d);
  }

  function buildMessages() {
    var messages = [{
      role: 'system',
      content: TA.SYSTEM_PROMPT + '\n\n当前时间：' + nowStamp() + '（北京时间）'
    }];
    return messages.concat(TA.state.context);
  }

  function safeJson(value) {
    var text;
    try {
      text = JSON.stringify(value);
    } catch (e) {
      text = '{"error":"工具结果无法序列化"}';
    }
    if (text.length > MAX_TOOL_CHARS) {
      text = text.slice(0, MAX_TOOL_CHARS) + '…（结果过长已截断）';
    }
    return text;
  }

  function trimContext() {
    var context = TA.state.context;
    if (context.length <= 24) return;
    var start = context.length - 24;
    while (start < context.length && context[start].role !== 'user') start++;
    TA.state.context = context.slice(start);
  }

  async function callDeepSeek() {
    var settings = TA.state.settings || {};
    if (!settings.deepseekKey) {
      throw new Error('尚未配置 DeepSeek API Key，请点击右上角"配置"填写');
    }
    var response;
    try {
      response = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + settings.deepseekKey
        },
        body: JSON.stringify({
          model: settings.model || 'deepseek-chat',
          messages: buildMessages(),
          tools: TA.TOOLS,
          tool_choice: 'auto',
          temperature: 0.3,
          stream: false
        })
      });
    } catch (e) {
      throw new Error('无法连接 DeepSeek 接口，请检查网络、代理或浏览器跨域限制');
    }

    var raw = await response.text();
    var data = null;
    try { data = JSON.parse(raw); } catch (e) { /* 保留原文便于报错 */ }

    if (!response.ok) {
      var message = data && data.error && data.error.message ? data.error.message : ('HTTP ' + response.status);
      if (response.status === 401) message = 'DeepSeek API Key 无效，请重新配置';
      else if (response.status === 402) message = 'DeepSeek 账户余额不足';
      else if (response.status === 429) message = 'DeepSeek 请求过于频繁，请稍后重试';
      else if (response.status === 400 && /tool/i.test(message)) message = 'DeepSeek 模型不支持工具调用，请换用 deepseek-chat';
      throw new Error(message);
    }
    if (!data || !data.choices || !data.choices.length) {
      throw new Error('DeepSeek 未返回有效结果');
    }
    return data.choices[0].message || {};
  }

  async function runTool(toolCall, turn) {
    var name = (toolCall.function && toolCall.function.name) || '';
    var label = TA.TOOL_LABELS[name] || name || '工具';
    var args = {};
    var parseError = '';

    try {
      args = JSON.parse((toolCall.function && toolCall.function.arguments) || '{}') || {};
    } catch (e) {
      parseError = '工具参数不是合法 JSON';
    }

    var trace = TA.addTrace({ name: name, label: label, args: args, status: 'running' });
    var pill = turn.addTool(label, args);

    if (parseError) {
      TA.updateTrace(trace.id, { status: 'error', error: parseError });
      turn.updateTool(pill, 'error', parseError);
      return { content: { error: parseError } };
    }

    turn.setStatus('Agent 正在调用「' + label + '」…');
    try {
      var output = (await TA.executeTool(name, args)) || {};
      var summary = output.summary || '';
      TA.updateTrace(trace.id, { status: 'ok', summary: summary, result: output.result || null });
      turn.updateTool(pill, 'ok', summary);
      return { content: output.result || {} };
    } catch (error) {
      var message = (error && error.message) || '工具调用失败';
      TA.updateTrace(trace.id, { status: 'error', error: message });
      turn.updateTool(pill, 'error', message);
      return { content: { error: message } };
    }
  }

  TA.sendMessage = async function (rawText) {
    var text = String(rawText == null ? '' : rawText).trim();
    if (!text || TA.state.busy) return;
    if (!(TA.state.settings || {}).deepseekKey) {
      TA.ui.appendUserMessage(text);
      TA.ui.errorMessage('尚未配置 DeepSeek API Key。请点击右上角"配置"，填入 DeepSeek Key 与高德 Key 后再试。');
      TA.ui.openSettings();
      return;
    }

    TA.state.busy = true;
    TA.setBusy(true);
    TA.ui.appendUserMessage(text);
    TA.ui.hideWelcome();
    TA.state.context.push({ role: 'user', content: text });
    trimContext();

    var turn = TA.ui.beginAssistantTurn();
    var rounds = 0;
    var answered = false;

    try {
      while (rounds < MAX_ROUNDS) {
        rounds++;
        turn.setStatus(rounds === 1 ? 'Agent 正在思考…' : 'Agent 正在整理结果…');
        var message = await callDeepSeek();
        var toolCalls = message.tool_calls || [];

        if (toolCalls.length) {
          TA.state.context.push({
            role: 'assistant',
            content: message.content || '',
            tool_calls: toolCalls
          });
          if (message.content && String(message.content).trim()) {
            turn.appendText(message.content);
          }
          for (var i = 0; i < toolCalls.length; i++) {
            var outcome = await runTool(toolCalls[i], turn);
            TA.state.context.push({
              role: 'tool',
              tool_call_id: toolCalls[i].id,
              content: safeJson(outcome.content)
            });
          }
          trimContext();
          continue;
        }

        var finalText = String(message.content || '').trim();
        TA.state.context.push({ role: 'assistant', content: finalText });
        turn.appendText(finalText || '（模型没有返回内容，请重试）');
        answered = true;
        break;
      }

      if (!answered) {
        turn.appendText('本轮工具调用超过上限，已暂停。可以补充条件后再问我。');
      }
    } catch (error) {
      var message = (error && error.message) || '请求失败，请稍后重试';
      if (/已停止/.test(message)) message = '已停止本次请求。';
      turn.setError(message);
      if (TA.state.context.length && TA.state.context[TA.state.context.length - 1].role === 'user') {
        TA.state.context.pop();
      }
    } finally {
      TA.state.busy = false;
      TA.setBusy(false);
      turn.finish();
      TA.ui.updateConfigState();
    }
  };

  TA.resetConversation = function () {
    TA.state.context = [];
    TA.state.busy = false;
    TA.setBusy(false);
    TA.ui.resetChat();
  };

  TA.setBusy = function (busy) {
    TA.state.busy = !!busy;
    if (TA.ui && TA.ui.setBusy) TA.ui.setBusy(!!busy);
  };
})();
