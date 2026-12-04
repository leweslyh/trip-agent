/**
 * agent.js —— DeepSeek 智能体循环（Function Calling）
 *
 * 流程：system 提示词 + 工具定义 → 请求 DeepSeek → 收到 tool_calls
 *       → 逐个执行（调用 Amap）→ 以 role:"tool" 回填 → 再次请求模型，最多 5 轮。
 * 铁律：坐标、距离、耗时、天气等实时/事实数据一律走工具获取，禁止编造。
 */
(function (global) {
  'use strict';

  const MAX_ROUNDS = 5; // 最多 5 轮

  const LS = { key: 'ds.key', base: 'ds.base', model: 'ds.model' };
  function getLS(k, d) { try { return localStorage.getItem(k) || d || ''; } catch (e) { return d || ''; } }
  function setLS(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) {} }

  const cfg = {
    get key() { return getLS(LS.key).trim(); },
    set key(v) { setLS(LS.key, (v || '').trim()); },
    get base() { return (getLS(LS.base, 'https://api.deepseek.com')).replace(/\/+$/, ''); },
    set base(v) { setLS(LS.base, (v || '').trim()); },
    get model() { return getLS(LS.model, 'deepseek-chat'); },
    set model(v) { setLS(LS.model, (v || '').trim()); }
  };

  /* ==================== 工具定义 ==================== */

  const TOOLS = [
    {
      type: 'function',
      function: {
        name: 'geocode_address',
        description: '把地址或地名解析为经纬度坐标（地理编码）。地名需转坐标或需确认地点位置时使用。',
        parameters: {
          type: 'object',
          properties: {
            address: { type: 'string', description: '结构化地址或地名，如「天安门」「北京市朝阳区阜通东大街6号」' },
            city: { type: 'string', description: '限定城市名，可省略' }
          },
          required: ['address']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'reverse_geocode',
        description: '把经纬度坐标反查为详细地址（逆地理编码），用于说明某个坐标在哪个城市、哪个区。',
        parameters: {
          type: 'object',
          properties: { location: { type: 'string', description: '坐标「经度,纬度」，如 116.397428,39.90923' } },
          required: ['location']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'search_keywords',
        description: '按关键词搜索地点/POI，如「西湖」「北京大学」「咖啡店」。用户明确说出地点名称或类型时使用。',
        parameters: {
          type: 'object',
          properties: {
            keywords: { type: 'string', description: '搜索关键词' },
            city: { type: 'string', description: '限定城市名或 adcode，可省略' },
            citylimit: { type: 'boolean', description: '是否只返回该城市内结果，默认 false' },
            page: { type: 'number', description: '页码，默认 1' },
            page_size: { type: 'number', description: '每页条数 1-25，默认 10' }
          },
          required: ['keywords']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'search_nearby',
        description: '以某坐标为中心做周边搜索，找附近餐厅、酒店、加油站、医院等。用户说「附近/周边」时使用。',
        parameters: {
          type: 'object',
          properties: {
            keywords: { type: 'string', description: '关键词，可为空表示不限类型' },
            location: { type: 'string', description: '中心点坐标「经度,纬度」或地名；省略则用用户当前位置' },
            radius: { type: 'number', description: '搜索半径（米），100-50000，默认 2000' },
            types: { type: 'string', description: '高德 POI 类型码，如 050000 餐饮、100000 住宿，可省略' },
            page_size: { type: 'number', description: '返回条数 1-25，默认 10' }
          }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'plan_route',
        description: '规划两点之间路线，支持驾车、步行、骑行、公交。起终点可为「经度,纬度」或地名。',
        parameters: {
          type: 'object',
          properties: {
            mode: { type: 'string', enum: ['driving', 'walking', 'bicycling', 'transit'], description: 'driving 驾车、walking 步行、bicycling 骑行、transit 公交' },
            origin: { type: 'string', description: '起点坐标或地名' },
            destination: { type: 'string', description: '终点坐标或地名' },
            city: { type: 'string', description: '公交规划所在城市，可省略（自动识别）' }
          },
          required: ['mode', 'origin', 'destination']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'query_weather',
        description: '查询指定城市实时天气和未来几天预报。',
        parameters: {
          type: 'object',
          properties: { city: { type: 'string', description: '城市名（如 北京）或 6 位 adcode；省略则用用户当前城市' } }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'locate_ip',
        description: '通过 IP 定位用户所在城市与大致坐标。用户问「我在哪」「当前城市」或需要当前位置时使用。',
        parameters: {
          type: 'object',
          properties: { ip: { type: 'string', description: '指定 IP（可选）；IPv6 会自动降级为按来源 IP 判断' } }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'show_static_map',
        description: '生成一张静态地图图片展示给用户，可标注多个地点、并画出一条路线。用户想看地图、要标注位置或路线时使用。',
        parameters: {
          type: 'object',
          properties: {
            title: { type: 'string', description: '地图标题，如「西湖周边咖啡馆」' },
            points: {
              type: 'array',
              description: '要标注的点，最多 4 个',
              items: {
                type: 'object',
                properties: {
                  location: { type: 'string', description: '坐标「经度,纬度」或地名' },
                  name: { type: 'string', description: '地点名称' }
                },
                required: ['location']
              }
            },
            origin: { type: 'string', description: '路线起点（坐标或地名），与 destination 成对出现时画路线' },
            destination: { type: 'string', description: '路线终点（坐标或地名）' },
            city: { type: 'string', description: '城市名，可省略' },
            route_mode: { type: 'string', enum: ['driving', 'walking', 'bicycling', 'transit'], description: '画路线用的出行方式，默认 driving' }
          }
        }
      }
    }
  ];

  /* ==================== 系统提示词 ==================== */

  function buildSystemPrompt(ctx) {
    const c = ctx || {};
    return [
      '你是「出行小助手」，一个基于高德地图数据的中文出行规划智能体，可以调用工具获取真实数据。',
      '当前时间：' + (c.now || new Date().toLocaleString('zh-CN', { hour12: false })),
      c.city ? '用户当前城市（IP 定位）：' + c.city : '用户当前城市未知',
      c.location ? '用户当前坐标：' + c.location : '用户当前坐标未知',
      '',
      '铁律（必须严格遵守）：',
      '1. 坐标、距离、耗时、天气、温度、POI 名称/地址/电话等实时或事实数据，一律通过工具获取，禁止凭记忆或猜测编造。',
      '2. 工具没返回的字段（如评分、营业时间、价格）不要编造；接口失败时如实说明，可换用其他工具或换个说法重试。',
      '',
      '工作规则：',
      '1. 查地点用 search_keywords；地名转坐标用 geocode_address；「附近/周边」用 search_nearby；「路线/怎么走/多远」用 plan_route；天气用 query_weather；「我在哪/当前城市」用 locate_ip。',
      '2. 周边搜索或路线规划需要坐标、但用户只给地名时，可让工具直接处理地名，或先 geocode_address。',
      '3. 涉及位置或路线时，主动调用 show_static_map 把结果画到地图上（最多 4 个标注点；路线只给 origin 与 destination）。',
      '4. 结果先给结论，再列关键信息（距离、耗时、地址、电话），用自然语言表述（如「约 12.4 公里，驾车约 28 分钟」）。',
      '5. POI 列表最多列 5 条，按距离或相关性排序，不要堆砌原始字段或 JSON。',
      '6. 用简体中文回答，简洁友好，使用 Markdown 列表。'
    ].join('\n');
  }

  /* ==================== DeepSeek 请求 ==================== */

  async function chat(messages, signal) {
    if (!cfg.key) throw new Error('请先填写 DeepSeek API Key');
    let res;
    try {
      res = await fetch(cfg.base + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.key },
        body: JSON.stringify({
          model: cfg.model,
          messages: messages,
          tools: TOOLS,
          tool_choice: 'auto',
          temperature: 0.3,
          stream: false
        }),
        signal: signal
      });
    } catch (err) {
      throw new Error('无法连接 DeepSeek 接口（' + cfg.base + '），可能是跨域或网络限制，请检查网络或更换可跨域的接口地址。');
    }
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.text()).slice(0, 300); } catch (e) {}
      throw new Error('DeepSeek 接口错误 HTTP ' + res.status + (detail ? '：' + detail : ''));
    }
    return res.json();
  }

  function parseArgs(raw) { if (!raw) return {}; try { return JSON.parse(raw); } catch (e) { return {}; } }

  /* ==================== 工具执行 ==================== */

  async function resolveToLocString(str, city) {
    const p = await global.Amap.resolvePoint(str, city);
    return p.location;
  }

  async function execStaticMap(args) {
    const points = [];
    for (const p of (args.points || [])) {
      try {
        const loc = await resolveToLocString(p.location, args.city);
        points.push({ location: loc, name: p.name || p.location });
      } catch (e) { /* 无法解析的点跳过 */ }
    }
    const url = await global.Amap.staticMap({
      points: points,
      origin: args.origin,
      destination: args.destination,
      city: args.city,
      routeMode: args.route_mode || 'driving'
    });
    return { url: url, title: args.title || '', points: points };
  }

  async function executeTool(name, args) {
    const A = global.Amap;
    switch (name) {
      case 'geocode_address': return A.geocode(args.address, args.city);
      case 'reverse_geocode': return A.regeo(args.location);
      case 'search_keywords': return A.searchKeywords(args.keywords, { city: args.city, citylimit: args.citylimit, page: args.page, pageSize: args.page_size });
      case 'search_nearby': return A.searchAround(args.keywords, { location: args.location, radius: args.radius, types: args.types, pageSize: args.page_size });
      case 'plan_route': return A.planRoute(args.mode, { origin: args.origin, destination: args.destination, city: args.city });
      case 'query_weather': return A.weather(args.city);
      case 'locate_ip': return A.ipLocate(args.ip);
      case 'show_static_map': return execStaticMap(args);
      default: throw new Error('未知工具：' + name);
    }
  }

  // 精简喂给模型的字段，去掉折线等大块数据，避免超长
  function trimForModel(data) {
    const d = JSON.parse(JSON.stringify(data || {}));
    if (d.polylines) d.polylines = '（已省略，用于地图绘制）';
    if (d.path) d.path = '（已省略，用于地图绘制）';
    if (d.steps) d.steps = d.steps.slice(0, 12);
    if (d.pois) d.pois = d.pois.slice(0, 8);
    if (d.casts) d.casts = d.casts.slice(0, 7);
    return d;
  }

  /* ==================== 智能体循环 ==================== */

  async function run(opts) {
    const messages = opts.messages;
    const onEvent = opts.onEvent || function () {};
    const maxRounds = opts.maxRounds || MAX_ROUNDS;

    for (let round = 0; round < maxRounds; round++) {
      const data = await chat(messages, opts.signal);
      const choice = (data.choices && data.choices[0]) || {};
      const msg = choice.message || {};
      messages.push(msg);

      const hasToolCalls = msg.tool_calls && msg.tool_calls.length;
      if (!hasToolCalls) {
        const content = (msg.content || '').trim();
        onEvent({ type: 'done', content: content });
        return { messages: messages, content: content };
      }

      onEvent({ type: 'round', round: round + 1 });

      // 逐个执行工具，并逐个以 role:"tool" 回填
      for (const tc of msg.tool_calls) {
        const fn = tc.function || {};
        const args = parseArgs(fn.arguments);
        onEvent({ type: 'tool-start', name: fn.name, args: args });
        let output;
        try {
          const result = await executeTool(fn.name, args);
          output = { ok: true, data: trimForModel(result) };
        } catch (err) {
          output = { ok: false, error: (err && err.message) || String(err) };
        }
        onEvent({ type: 'tool-result', name: fn.name, output: output });
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(output).slice(0, 8000)
        });
      }
    }

    const fallback = '处理步骤较多，请换一种更具体的说法试试。';
    onEvent({ type: 'done', content: fallback });
    return { messages: messages, content: fallback };
  }

  global.Agent = {
    cfg: cfg,
    MAX_ROUNDS: MAX_ROUNDS,
    tools: TOOLS,
    buildSystemPrompt: buildSystemPrompt,
    chat: chat,
    executeTool: executeTool,
    run: run
  };
})(window);
