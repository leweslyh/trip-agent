/**
 * agent.js —— DeepSeek 智能体（Function Calling 工具调用循环）
 *
 * 流程：用户输入 → DeepSeek 决策 → 返回 tool_calls → 前端调用高德接口 → 结果回传模型 → 输出自然语言
 */
(function (global) {
  'use strict';

  var SYSTEM_PROMPT = [
    '你是「行知 · 出行小助手」，一个中文出行智能体。你的大脑是 DeepSeek，手脚是高德地图工具。',
    '',
    '必须遵守：',
    '1. 凡涉及地点、周边、路线、天气、坐标、当前位置等实时地理信息，必须先调用对应工具，严禁凭记忆编造地址、距离、耗时与天气。',
    '2. 用户没有说明城市时使用默认城市；若用户提到外地地名，请从上下文推断并把城市参数传给工具。',
    '3. 参数要准确：地点用用户原话；坐标统一写成「经度,纬度」。',
    '4. 路径规划 mode 只能是 driving / walking / riding / transit；公交规划必须带 city。',
    '5. 一次回答中如需要多个信息，可以连续调用多个工具（例如先查天气再规划路线）。',
    '6. 工具返回后，用简洁中文总结：地点给名称+地址；路线给方案、距离、耗时、2-4 个关键转向；天气给实况+未来趋势；定位给省市。',
    '7. 工具报错就如实说明并给出建议，不要编造结果。',
    '8. 不输出原始 JSON、不输出思考过程，控制在 200 字以内（用户要求详细除外）。'
  ].join('\n');

  var TOOLS = [
    {
      type: 'function',
      function: {
        name: 'search_place',
        description: '高德关键字搜索：按关键词查找地点/POI/地址，返回名称、地址、坐标、电话、营业信息。适合「XX在哪」「搜一下XX」。',
        parameters: {
          type: 'object',
          properties: {
            keywords: { type: 'string', description: '搜索关键词，如「故宫博物院」「火锅」「充电桩」' },
            city: { type: 'string', description: '城市名称或 adcode，如「北京」；用户未指定可留空' },
            type: { type: 'string', description: '可选 POI 分类码或分类名，如「餐饮服务」「地铁站」' }
          },
          required: ['keywords']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'search_around',
        description: '高德周边搜索：以某地点或坐标为中心，搜索指定半径内的 POI。适合「附近」「周边」「旁边有什么」。',
        parameters: {
          type: 'object',
          properties: {
            keywords: { type: 'string', description: '要找的类别或关键词，如「咖啡馆」「停车场」；留空则返回综合周边' },
            center: { type: 'string', description: '中心点：地点名称或「经度,纬度」，也可写「我的位置」' },
            radius: { type: 'integer', description: '半径（米），默认 2000，最大 50000' },
            city: { type: 'string', description: '中心点所在城市，可选' }
          },
          required: ['center']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'plan_route',
        description: '高德路径规划：规划驾车/步行/骑行/公交地铁路线，返回距离、耗时、过路费、关键步骤，并在交互地图上绘制路线。',
        parameters: {
          type: 'object',
          properties: {
            origin: { type: 'string', description: '起点：地点名称或「经度,纬度」，可用「我的位置」' },
            destination: { type: 'string', description: '终点：地点名称或「经度,纬度」' },
            mode: { type: 'string', enum: ['driving', 'walking', 'riding', 'transit'], description: '出行方式，默认 driving' },
            city: { type: 'string', description: '城市名称，公交地铁规划必填' }
          },
          required: ['origin', 'destination']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'get_weather',
        description: '高德天气查询：查询城市实况天气与未来 3-4 天预报。',
        parameters: {
          type: 'object',
          properties: {
            city: { type: 'string', description: '城市名称或 adcode；留空则自动定位当前城市' }
          },
          required: []
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'geocode',
        description: '地理编码：把地点/地址转换为经纬度坐标，用于需要精确坐标的场景。',
        parameters: {
          type: 'object',
          properties: {
            address: { type: 'string', description: '地点或详细地址' },
            city: { type: 'string', description: '所在城市，可选' }
          },
          required: ['address']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'locate_me',
        description: '定位当前位置：优先浏览器 GPS 定位，失败时用 IP 定位回退，返回所在城市与坐标。',
        parameters: { type: 'object', properties: {}, required: [] }
      }
    },
    {
      type: 'function',
      function: {
        name: 'show_map',
        description: '把某个地点定位到交互地图（或静态地图）上并放大展示。适合「在地图上看看」「标出来」。',
        parameters: {
          type: 'object',
          properties: {
            place: { type: 'string', description: '地点名称或「经度,纬度」' },
            zoom: { type: 'integer', description: '缩放级别 3-17，默认 15' }
          },
          required: ['place']
        }
      }
    }
  ];

  var LABELS = {
    search_place: '关键字搜索',
    search_around: '周边搜索',
    plan_route: '路径规划',
    get_weather: '天气查询',
    geocode: '地理编码',
    locate_me: '定位',
    show_map: '地图展示'
  };

  var Kit = function () { return global.AmapKit; };

  var EXECUTORS = {
    search_place: function (a) {
      return Kit().searchPlace(a.keywords, a.city, a.type).then(function (list) {
        if (!list.length) throw new Error('没有找到与「' + a.keywords + '」相关的地点');
        Kit().renderPois(list.slice(0, 10));
        return { count: list.length, places: list.slice(0, 8) };
      });
    },

    search_around: function (a) {
      return Kit().resolveLocation(a.center, a.city).then(function (center) {
        var radius = a.radius || 2000;
        return Kit().searchAround(a.keywords, center.lnglat, radius).then(function (list) {
          if (!list.length) throw new Error('中心点周边 ' + radius + ' 米内没有找到相关地点');
          Kit().renderPois(list.slice(0, 10), { center: center.lnglat, radius: radius });
          return { center: center.name, radius: radius, count: list.length, places: list.slice(0, 8) };
        });
      });
    },

    plan_route: function (a) {
      return Kit().planRoute(a).then(function (r) {
        return {
          mode: r.modeText,
          origin: r.origin,
          destination: r.destination,
          distance: global.Util.distance(r.distance),
          duration: global.Util.duration(r.time),
          tolls: r.tolls ? '¥' + r.tolls : '',
          steps: r.steps
        };
      });
    },

    get_weather: function (a) {
      return Kit().getWeather(a.city).then(function (w) {
        return {
          city: w.live.city || a.city,
          now: w.live.weather + ' ' + w.live.temperature + '℃',
          wind: w.live.windDirection + w.live.windPower + '级',
          humidity: w.live.humidity ? w.live.humidity + '%' : '',
          forecast: w.forecasts.map(function (f) {
            return f.date + ' ' + f.dayWeather + ' ' + f.nightTemp + '~' + f.dayTemp + '℃';
          })
        };
      });
    },

    geocode: function (a) {
      return Kit().geocode(a.address, a.city).then(function (g) {
        return {
          address: a.address,
          formatted: g.name,
          location: g.lnglat[0] + ',' + g.lnglat[1],
          city: g.city
        };
      });
    },

    locate_me: function () {
      return Kit().locatePrecise().then(function (loc) {
        if (loc.lnglat && Kit().isReady()) Kit().focus(loc.lnglat, 13);
        return {
          city: loc.city,
          address: loc.name,
          location: loc.lnglat ? loc.lnglat[0] + ',' + loc.lnglat[1] : '',
          source: loc.source === 'gps' ? '浏览器定位' : 'IP 定位'
        };
      });
    },

    show_map: function (a) {
      return Kit().resolveLocation(a.place).then(function (loc) {
        var zoom = Math.min(Math.max(a.zoom || 15, 3), 17);
        if (Kit().isReady()) {
          Kit().renderPois([{ name: loc.name, address: '', lnglat: loc.lnglat }]);
          Kit().focus(loc.lnglat, zoom);
          return { place: loc.name, location: loc.lnglat.join(','), mode: '交互地图' };
        }
        var url = Kit().staticMapUrl({ lnglat: loc.lnglat, zoom: zoom });
        if (!url) throw new Error('缺少高德 Key，无法生成地图');
        return { place: loc.name, location: loc.lnglat.join(','), mode: '静态地图', image: url };
      });
    }
  };

  function emit(onEvent, payload) {
    if (typeof onEvent === 'function') {
      try { onEvent(payload); } catch (e) { /* ignore */ }
    }
  }

  /** 拼接请求地址：直连或经 CORS 代理 */
  function endpoint() {
    var s = global.Store.get();
    var base = String(s.deepseekBase || 'https://api.deepseek.com').replace(/\/+$/, '');
    var target = base + '/chat/completions';
    var prefix = s.proxyPrefix;
    if (prefix) {
      if (prefix.indexOf('{url}') >= 0) return prefix.replace('{url}', encodeURIComponent(target));
      return prefix + encodeURIComponent(target);
    }
    return target;
  }

  function requestModel(messages) {
    var s = global.Store.get();
    if (!s.deepseekKey) return Promise.reject(new Error('尚未填写 DeepSeek API Key'));

    return fetch(endpoint(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + s.deepseekKey
      },
      body: JSON.stringify({
        model: s.deepseekModel || 'deepseek-chat',
        messages: messages,
        tools: TOOLS,
        tool_choice: 'auto',
        temperature: 0.3,
        max_tokens: 2000,
        stream: false
      })
    }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (txt) {
          var msg = 'HTTP ' + res.status;
          if (res.status === 401) msg = 'API Key 无效或已过期';
          if (res.status === 402) msg = '账户余额不足';
          if (res.status === 429) msg = '请求过于频繁，请稍后再试';
          throw new Error(msg + '：' + String(txt || '').slice(0, 160));
        });
      }
      return res.json();
    }).then(function (json) {
      if (!json || !json.choices || !json.choices.length) {
        throw new Error('大模型未返回有效结果');
      }
      return json.choices[0].message || {};
    });
  }

  function executeTool(name, args) {
    var fn = EXECUTORS[name];
    if (!fn) return Promise.resolve({ ok: false, error: '未知工具：' + name });
    var p;
    try {
      p = Promise.resolve(fn(args || {}));
    } catch (e) {
      p = Promise.reject(e);
    }
    return p.then(function (data) {
      return { ok: true, data: data };
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || String(err) };
    });
  }

  function run(userText, history, onEvent) {
    var messages = [{ role: 'system', content: SYSTEM_PROMPT }]
      .concat(history || [])
      .concat([{ role: 'user', content: userText }]);

    function loop(round) {
      if (round > 5) {
        return Promise.resolve({ text: '工具调用次数已达上限，请把问题拆小一点再问我一次。' });
      }
      emit(onEvent, { type: 'thinking' });
      return requestModel(messages).then(function (msg) {
        var calls = msg.tool_calls || [];
        var outgoing = { role: 'assistant', content: msg.content || '' };
        if (calls.length) {
          outgoing.tool_calls = calls.map(function (c) {
            return {
              id: c.id,
              type: 'function',
              function: {
                name: (c.function || {}).name || '',
                arguments: (c.function || {}).arguments || '{}'
              }
            };
          });
        }
        messages.push(outgoing);

        if (!calls.length) {
          var text = (msg.content || '').trim() || '抱歉，这次没有生成有效内容，请换个说法再试。';
          return { text: text };
        }

        var chain = Promise.resolve();
        calls.forEach(function (call) {
          chain = chain.then(function () {
            var fn = call.function || {};
            var name = fn.name || 'unknown';
            var args = {};
            try { args = JSON.parse(fn.arguments || '{}'); } catch (e) { args = {}; }
            var meta = { id: call.id, name: name, label: LABELS[name] || name, args: args };
            emit(onEvent, Object.assign({ type: 'tool-start' }, meta));

            return executeTool(name, args).then(function (result) {
              emit(onEvent, Object.assign({ type: 'tool-end', result: result }, meta));
              messages.push({
                role: 'tool',
                tool_call_id: call.id,
                content: JSON.stringify(result).slice(0, 6000)
              });
            });
          });
        });

        return chain.then(function () { return loop(round + 1); });
      });
    }

    return loop(0);
  }

  function testLLM() {
    return requestModel([{ role: 'user', content: '只回复两个字：正常' }]).then(function (msg) {
      return { ok: true, message: '大模型连接正常，回复：' + (msg.content || '').trim() };
    });
  }

  global.Agent = {
    run: run,
    testLLM: testLLM,
    TOOLS: TOOLS,
    LABELS: LABELS
  };
})(window);
