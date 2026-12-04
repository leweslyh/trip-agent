/* ===================================================================
   agent.js —— DeepSeek Function Calling 调度器
   · 纯前端直连 DeepSeek /chat/completions
   · DeepSeek 自主选择工具；执行器只使用高德真实返回值
   · 所有工具调用写入调用轨迹，失败也如实记录
   =================================================================== */
(function (global) {
  'use strict';

  var Trip = global.Trip = global.Trip || {};
  var Config = Trip.Config;
  var Bus = Trip.Bus;
  var Rest = Trip.Rest;
  var MapView = Trip.MapView;

  var busy = false;
  var messages = [];
  var seq = 0;
  var MAX_ROUNDS = 6;

  var SYSTEM_PROMPT = [
    '你是“出行小助手”，只能通过提供的工具获取位置、地址、POI、路线、天气、静态地图、交互地图和地铁图信息。',
    '严禁编造任何未由工具返回的实时数据或地理数据，包括坐标、距离、耗时、天气、POI、线路、站点、票价与报告时间。',
    '用户询问实时/位置/路线/天气/地图时必须调用工具；工具失败或 Key 未配置时如实说明，不要猜测或补充。',
    '需要坐标时优先调用 geocode / reverse_geocode；route_plan 也接受地名，执行器会自动解析为坐标。',
    '回答使用中文，简洁清晰；可把米换算为公里、秒换算为分钟，但必须基于工具原值，并说明数据来自工具。',
    '不要输出工具 JSON 原文；把结果总结成自然语言。'
  ].join('\n');

  var TOOLS = [
    {
      type: 'function',
      function: {
        name: 'ip_location',
        description: '根据当前出口 IP 获取所在省/市/区域。结果可能与真实位置不一致，只能按接口返回内容描述。',
        parameters: { type: 'object', properties: {} }
      }
    },
    {
      type: 'function',
      function: {
        name: 'geocode',
        description: '把地址或地点名转换成高德经纬度坐标。',
        parameters: {
          type: 'object',
          properties: {
            address: { type: 'string', description: '地址或地点名，例如“深圳湾公园”' },
            city: { type: 'string', description: '限定城市，可选' }
          },
          required: ['address']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'reverse_geocode',
        description: '把“经度,纬度”坐标转换成结构化地址。',
        parameters: {
          type: 'object',
          properties: {
            location: { type: 'string', description: '格式必须为“经度,纬度”，例如 114.0579,22.5431' }
          },
          required: ['location']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'search_poi',
        description: '关键字搜索或周边搜索 POI。周边搜索需要中心点坐标；关键字搜索可只传关键字和城市。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['text', 'around'], description: 'text=关键字搜索，around=周边搜索' },
            keywords: { type: 'string', description: '搜索关键词' },
            city: { type: 'string', description: '关键字搜索限定城市' },
            location: { type: 'string', description: '周边搜索中心点“经度,纬度”' },
            radius: { type: 'number', description: '周边搜索半径，单位米，50 至 50000' },
            types: { type: 'string', description: 'POI 类型编码，可选' },
            size: { type: 'number', description: '返回数量，1 至 12' }
          },
          required: ['action']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'route_plan',
        description: '规划驾车、步行、公交/地铁或骑行路线。起终点可传地名或“经度,纬度”；若为地名会自动地理编码。',
        parameters: {
          type: 'object',
          properties: {
            origin: { type: 'string', description: '起点地名或坐标' },
            destination: { type: 'string', description: '终点地名或坐标' },
            mode: { type: 'string', enum: ['driving', 'walking', 'transit', 'bicycling'], description: '出行方式' },
            city: { type: 'string', description: '公交规划所在城市' },
            strategy: { type: 'number', description: '驾车策略，可选' }
          },
          required: ['origin', 'destination']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'weather',
        description: '查询城市天气实况或预报，直接使用高德天气接口返回值。',
        parameters: {
          type: 'object',
          properties: {
            city: { type: 'string', description: '城市名或六位 adcode，留空则用默认城市' },
            type: { type: 'string', enum: ['live', 'forecast'], description: 'live=实况，forecast=未来预报' }
          },
          required: []
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'static_map',
        description: '生成高德静态地图图片。center 可传坐标或地名，markers 可传坐标数组或带 location 的对象数组。',
        parameters: {
          type: 'object',
          properties: {
            center: { type: 'string', description: '中心点坐标或地名' },
            zoom: { type: 'number', description: '缩放级别，4 至 17' },
            markers: { type: 'array', items: { type: 'string' }, description: '最多 5 个“经度,纬度”坐标' }
          },
          required: ['center']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'interactive_map',
        description: '操作高德 JS API 2.0 交互地图：定位、设置 2D/3D 视角、标注点位、绘制路线。需要 Web 端 JS API Key。',
        parameters: {
          type: 'object',
          properties: {
            center: { type: 'string', description: '中心点坐标或地名' },
            zoom: { type: 'number', description: '缩放级别' },
            viewMode: { type: 'string', enum: ['2D', '3D'], description: '地图视角' },
            clear: { type: 'boolean', description: '是否先清除已有覆盖物' },
            markers: { type: 'array', items: { type: 'object' }, description: '点位数组，元素含 location，建议含 name' },
            route: { type: 'array', items: { type: 'string' }, description: '路线点数组，元素为“经度,纬度”' }
          },
          required: []
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'subway_map',
        description: '显示高德地铁图，可指定城市与起终点站名。需要 Web 端 JS API Key。',
        parameters: {
          type: 'object',
          properties: {
            city: { type: 'string', description: '城市名，例如“深圳”' },
            from: { type: 'string', description: '起点站名，可选' },
            to: { type: 'string', description: '终点站名，可选' }
          },
          required: []
        }
      }
    }
  ];

  /* ---------------------------- 工具函数 ---------------------------- */
  function errMsg(err) {
    return err && err.message ? err.message : String(err);
  }

  function redact(value, seen) {
    seen = seen || [];
    if (typeof value === 'string') {
      return value
        .replace(/([?&](?:key|access_token|token)=)[^&#\s]+/gi, '$1***');
    }
    if (value == null || typeof value !== 'object') return value;
    if (seen.indexOf(value) >= 0) return '[circular]';
    seen.push(value);
    if (Array.isArray(value)) {
      return value.map(function (v) { return redact(v, seen); });
    }
    var out = {};
    for (var k in value) {
      if (!Object.prototype.hasOwnProperty.call(value, k)) continue;
      if (/^(key|apikey|api_key|secret|securityjscode|authorization|token)$/i.test(k)) {
        out[k] = '***';
      } else {
        out[k] = redact(value[k], seen);
      }
    }
    return out;
  }

  function systemMessage() {
    var cfg = Config.get();
    var mode = MapView && MapView.mode ? MapView.mode() : 'none';
    return {
      role: 'system',
      content: SYSTEM_PROMPT +
        '\n默认城市：' + (cfg.city || '未设置') +
        '\n当前地图模式：' + mode +
        '\n本地日期：' + new Date().toLocaleDateString('zh-CN')
    };
  }

  function trimMessages() {
    if (messages.length <= 42) return;
    var kept = messages.slice(-41);
    messages = [systemMessage()].concat(kept);
    while (messages.length > 1 && messages[1].role === 'tool') messages.splice(1, 1);
  }

  function endpoint(base) {
    var b = String(base || 'https://api.deepseek.com').replace(/\/+$/, '');
    if (/\/chat\/completions$/.test(b)) return b;
    if (/\/v1$/.test(b)) return b + '/chat/completions';
    return b + '/chat/completions';
  }

  function parseArgs(raw) {
    if (!raw) return {};
    if (typeof raw === 'object') return raw;
    try { return JSON.parse(raw) || {}; }
    catch (e) { throw new Error('工具参数不是合法 JSON：' + String(raw).slice(0, 160)); }
  }

  function resolveLocation(input, city) {
    var val = String(input == null ? '' : input).trim();
    if (!val) return Promise.reject(new Error('缺少位置参数'));
    if (Rest.isLngLat(val)) {
      return Promise.resolve({ location: val.replace(/\s+/g, ''), label: val });
    }
    return Rest.geocode(val, city || '', Config.get().amapRestKey).then(function (list) {
      if (list && list[0] && list[0].location) {
        return { location: list[0].location, label: list[0].formatted || val };
      }
      throw new Error('无法解析位置：' + val);
    }).catch(function (err) {
      if (!Config.hasRest()) throw new Error('未配置高德 Web 服务 Key，无法解析位置：' + val);
      return Rest.district(val).then(function (d) {
        if (!d || !d.center) throw new Error('无法解析位置：' + val);
        return { location: d.center, label: d.name || val };
      }).catch(function () {
        throw new Error('无法解析位置：' + val + '（' + errMsg(err) + '）');
      });
    });
  }

  function normalizeMarkers(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    list.slice(0, 12).forEach(function (m) {
      if (typeof m === 'string') {
        if (Rest.isLngLat(m)) out.push({ location: m.replace(/\s+/g, ''), name: '' });
        return;
      }
      if (!m || typeof m !== 'object') return;
      if (m.location && Rest.isLngLat(String(m.location))) {
        out.push({ location: String(m.location).replace(/\s+/g, ''), name: m.name || '' });
        return;
      }
      var lng = Number(m.lng == null ? m.longitude : m.lng);
      var lat = Number(m.lat == null ? m.latitude : m.lat);
      if (isFinite(lng) && isFinite(lat)) {
        out.push({ location: lng + ',' + lat, name: m.name || '' });
      }
    });
    return out;
  }

  function normalizePath(path) {
    if (!Array.isArray(path)) return [];
    var out = [];
    path.forEach(function (p) {
      if (Array.isArray(p) && p.length >= 2) {
        var lng = Number(p[0]);
        var lat = Number(p[1]);
        if (isFinite(lng) && isFinite(lat)) out.push([lng, lat]);
      } else if (typeof p === 'string' && Rest.isLngLat(p)) {
        out.push(String(p).split(',').map(Number));
      }
    });
    return out;
  }

  /* ---------------------------- 工具执行 ---------------------------- */
  function executeTool(name, args) {
    args = args || {};

    if (name === 'ip_location') {
      return Rest.ipLocation().then(function (data) {
        return {
          data: data,
          ui: { type: 'city', data: { city: data.city || data.province } }
        };
      });
    }

    if (name === 'geocode') {
      return Rest.geocode(args.address, args.city, Config.get().amapRestKey).then(function (list) {
        return {
          data: list,
          ui: { type: 'markers', data: { markers: list, center: list[0] && list[0].location } }
        };
      });
    }

    if (name === 'reverse_geocode') {
      return Rest.regeocode(args.location).then(function (data) {
        return {
          data: data,
          ui: { type: 'markers', data: { markers: [{ location: args.location, name: data.formatted }], center: args.location } }
        };
      });
    }

    if (name === 'search_poi') {
      var action = String(args.action || 'text').toLowerCase();
      var size = Math.max(1, Math.min(12, Number(args.size) || 10));
      if (action === 'around') {
        return Rest.searchAround({
          location: args.location,
          keywords: args.keywords,
          types: args.types,
          radius: args.radius,
          size: size
        }).then(function (list) {
          return {
            data: list,
            ui: { type: 'markers', data: { markers: list, center: args.location } }
          };
        });
      }
      return Rest.searchText({
        keywords: args.keywords,
        city: args.city,
        types: args.types,
        size: size
      }).then(function (list) {
        return {
          data: list,
          ui: { type: 'markers', data: { markers: list, center: list[0] && list[0].location } }
        };
      });
    }

    if (name === 'route_plan') {
      if (!args.origin || !args.destination) return Promise.reject(new Error('路线规划需要起点和终点'));
      var mode = String(args.mode || 'driving').toLowerCase();
      var originP = resolveLocation(args.origin, args.city);
      var destP = resolveLocation(args.destination, args.city);
      return Promise.all([originP, destP]).then(function (pts) {
        return Rest.planRoute({
          origin: pts[0].location,
          destination: pts[1].location,
          mode: mode,
          city: args.city || Config.get().city,
          strategy: args.strategy
        }).then(function (route) {
          return {
            data: {
              origin: pts[0],
              destination: pts[1],
              mode: mode,
              distance: route.distance,
              duration: route.duration,
              cost: route.cost,
              taxi_cost: route.taxi_cost,
              steps: route.steps,
              path: route.path
            },
            ui: {
              type: 'route',
              data: {
                origin: pts[0],
                destination: pts[1],
                route: route
              }
            }
          };
        });
      });
    }

    if (name === 'weather') {
      return Rest.weather({
        city: args.city || Config.get().city,
        type: args.type === 'forecast' ? 'forecast' : 'live'
      }).then(function (data) {
        return { data: data, ui: { type: 'weather', data: data } };
      });
    }

    if (name === 'static_map') {
      return resolveLocation(args.center, Config.get().city).then(function (pt) {
        var markers = normalizeMarkers(args.markers);
        var url = Rest.staticMapUrl({
          center: pt.location,
          zoom: args.zoom,
          markers: markers.map(function (m) { return m.location; })
        });
        return {
          data: { center: pt.location, zoom: Number(args.zoom) || 12, url: url },
          ui: { type: 'static', data: { center: pt.location, zoom: args.zoom, markers: markers } }
        };
      });
    }

    if (name === 'interactive_map') {
      var centerP = args.center
        ? resolveLocation(args.center, Config.get().city)
        : Promise.resolve({ location: null, label: '' });
      return centerP.then(function (pt) {
        var markers = normalizeMarkers(args.markers);
        return MapView.control({
          center: pt.location,
          zoom: args.zoom,
          viewMode: args.viewMode,
          clear: !!args.clear,
          markers: markers,
          route: normalizePath(args.route)
        }).then(function (result) {
          return {
            data: result,
            ui: { type: 'map', data: { center: pt.location, viewMode: args.viewMode } }
          };
        });
      }).catch(function (err) {
        if (!Config.hasJsApi()) {
          throw new Error('未配置高德 Web 端 JS API Key，交互地图不可用；可在配置中改用静态地图');
        }
        throw err;
      });
    }

    if (name === 'subway_map') {
      var city = String(args.city || Config.get().city || '').trim();
      if (!city) return Promise.reject(new Error('缺少地铁图城市'));
      return MapView.showSubway(city, { from: args.from, to: args.to }).then(function (result) {
        return { data: result, ui: { type: 'subway', data: result } };
      });
    }

    return Promise.reject(new Error('未知工具：' + name));
  }

  function runTool(call) {
    var fn = call && call.function ? call.function : {};
    var name = fn.name || 'unknown';
    var id = call && call.id ? call.id : 'call_' + (++seq);
    var args = {};
    var started = Date.now();

    try { args = parseArgs(fn.arguments); }
    catch (e) {
      Bus.emit('trace:add', {
        id: id, phase: 'end', kind: 'tool', name: name, status: 'fail',
        args: { raw: String(fn.arguments || '').slice(0, 300) },
        error: errMsg(e), duration: Date.now() - started
      });
      return Promise.resolve({ content: JSON.stringify({ ok: false, error: errMsg(e) }) });
    }

    Bus.emit('trace:add', {
      id: id, phase: 'start', kind: 'tool', name: name,
      status: 'pending', args: redact(args)
    });

    return executeTool(name, args).then(function (res) {
      Bus.emit('trace:add', {
        id: id, phase: 'end', kind: 'tool', name: name, status: 'ok',
        args: redact(args), result: redact(res.data),
        duration: Date.now() - started
      });
      if (res.ui) Bus.emit('tool:ui', res.ui);
      return { content: JSON.stringify(res.data) };
    }, function (err) {
      var message = errMsg(err);
      Bus.emit('trace:add', {
        id: id, phase: 'end', kind: 'tool', name: name, status: 'fail',
        args: redact(args), error: message,
        duration: Date.now() - started
      });
      return { content: JSON.stringify({ ok: false, error: message }) };
    });
  }

  /* ---------------------------- DeepSeek ---------------------------- */
  function chatOnce(msgs, opts) {
    opts = opts || {};
    var cfg = Config.get();
    var key = String(cfg.deepseekKey || '').trim();
    if (!key) return Promise.reject(new Error('未配置 DeepSeek API Key，无法发起对话'));

    var body = {
      model: String(cfg.deepseekModel || 'deepseek-chat').trim(),
      messages: msgs,
      stream: false,
      temperature: 0.2,
      max_tokens: opts.maxTokens || 4096
    };
    if (!opts.noTools) {
      body.tools = TOOLS;
      body.tool_choice = 'auto';
    }

    return Trip.util.fetchJSON(endpoint(cfg.deepseekBase), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key
      },
      body: JSON.stringify(body)
    }, 60000).then(function (resp) {
      if (resp && resp.error) {
        throw new Error('DeepSeek 接口报错：' + (resp.error.message || JSON.stringify(resp.error)));
      }
      if (!resp || !resp.choices || !resp.choices.length) {
        throw new Error('DeepSeek 返回内容为空或格式异常');
      }
      return resp;
    }, function (err) {
      var message = errMsg(err);
      if (/HTTP 401/i.test(message)) message += '（DeepSeek Key 无效或权限不足）';
      if (/HTTP 429/i.test(message)) message += '（请求过于频繁或额度不足）';
      if (/Failed to fetch|NetworkError|网络异常/i.test(message)) {
        message += '（浏览器阻止了跨域请求，请检查网络或浏览器安全设置）';
      }
      throw new Error(message);
    });
  }

  function loop() {
    var round = 0;
    function next() {
      if (round >= MAX_ROUNDS) {
        return Promise.reject(new Error('工具调用轮次过多，已停止以避免无意义请求'));
      }
      round += 1;
      messages[0] = systemMessage();
      Bus.emit('agent:status', round === 1 ? '正在思考…' : '正在整理工具结果…');

      return chatOnce(messages).then(function (resp) {
        var msg = resp.choices[0].message || {};
        messages.push(msg);
        var calls = msg.tool_calls || [];
        if (!calls.length) {
          return msg.content || '工具已执行完成，但模型未返回文字结论。右侧可查看调用结果与轨迹。';
        }

        Bus.emit('agent:status', '正在调用 ' + calls.length + ' 个工具…');
        var chain = Promise.resolve();
        calls.forEach(function (call) {
          chain = chain.then(function () {
            return runTool(call).then(function (toolMsg) {
              messages.push({
                role: 'tool',
                tool_call_id: call.id,
                content: toolMsg.content
              });
            });
          });
        });
        return chain.then(function () {
          trimMessages();
          return next();
        });
      });
    }
    return next();
  }

  /* ---------------------------- 对外接口 ---------------------------- */
  var Agent = {
    send: function (text) {
      if (busy) return Promise.reject(new Error('上一条消息仍在处理中'));
      busy = true;
      messages.push({ role: 'user', content: String(text || '').trim() });
      return loop().then(function (answer) {
        messages.push({ role: 'assistant', content: answer });
        trimMessages();
        Bus.emit('agent:status', '');
        return answer;
      }).then(function (answer) {
        busy = false;
        return answer;
      }, function (err) {
        busy = false;
        Bus.emit('agent:status', '');
        throw err;
      });
    },
    reset: function () {
      messages = [systemMessage()];
    },
    isBusy: function () { return busy; },
    getTools: function () { return TOOLS; },
    testDeepSeek: function () {
      return chatOnce([{ role: 'user', content: '只回复 OK' }], { noTools: true, maxTokens: 16 })
        .then(function (resp) {
          var msg = resp.choices[0].message || {};
          return String(msg.content || '连接成功').trim().slice(0, 80);
        });
    }
  };

  Agent.reset();
  Trip.Agent = Agent;
})(window);
