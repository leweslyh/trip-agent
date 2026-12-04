# 出行小助手 · DeepSeek × 高德地图

纯前端出行规划 Agent：用自然语言描述需求，DeepSeek 通过 **Function Calling** 自主决定调用哪个高德工具，右侧面板同步展示地图、静态图、地铁图与完整调用轨迹。

- 无后端、无构建步骤、无 npm 依赖
- 双击 `index.html` 即可运行（也支持任意静态服务器）
- 密钥只保存在本机 `localStorage`，不会上传到除 DeepSeek / 高德以外的任何地方

## 快速开始

1. 双击 `index.html`（推荐 Chrome / Edge 最新版）。
2. 点击右上角 **配置**，填写：
   - **DeepSeek API Key**：`sk-...`，模型默认 `deepseek-chat`
   - **高德 Web 服务 Key**：用于地点搜索、路线规划、天气、静态地图
   - **高德 Web 端（JS API）Key + 安全密钥 securityJsCode**：用于交互地图与地铁图
3. 保存后直接提问，例如：
   - 我在哪里？附近有什么值得去的地方？
   - 帮我规划成都一日游，先去宽窄巷子，再去武侯祠，晚上吃火锅，并在地图上标出来
   - 北京今天天气怎么样？适合出门吗？
   - 从上海人民广场到迪士尼怎么坐地铁？

> 只填 Web 服务 Key 也能用：地图会自动降级为静态地图，只是没有交互缩放。

## 功能

| 区域 | 说明 |
| --- | --- |
| 左侧对话 | 流式以外的标准 Chat 接口；展示 Agent 调用了哪些工具、每个工具的结果摘要 |
| 交互地图 | 高德 JS API 2.0，支持 2D/3D、自定义标记、路线折线、适应视野、清除、深浅色主题 |
| 静态地图 | 高德 Web 服务 `staticmap`，只需 Web 服务 Key |
| 地铁图 | 高德地铁图 JS API，按城市加载并可高亮线路 / 规划起终点 |
| 调用轨迹 | 每次工具调用的参数、耗时、状态、返回 JSON，可展开查看 |
| 主题 | 浅色 / 深色切换，记忆到本地 |

## Agent 工具

| 工具 | 作用 | 依赖 |
| --- | --- | --- |
| `locate_city` | IP 定位到城市 + 反查附近地点 | Web 服务 Key |
| `geocode_address` | 地址 → 经纬度 | Web 服务 Key |
| `reverse_geocode` | 经纬度 → 地址 + 周边 POI | Web 服务 Key |
| `search_places` | 关键字搜索 / 周边搜索，自动标注地图 | Web 服务 Key |
| `plan_route` | 驾车 / 公交 / 步行 / 骑行路线，自动绘制 | Web 服务 Key |
| `query_weather` | 实时天气 + 未来预报 | Web 服务 Key |
| `draw_map` | 在交互地图标注、连线 | JS API Key（缺失时降级静态图） |
| `draw_static_map` | 生成静态地图图片 | Web 服务 Key |
| `show_subway_map` | 加载城市地铁图 | JS API Key |

约束：所有地点、坐标、路线、天气都来自高德返回值；工具失败时 Agent 会如实说明，不会编造结果。

## 目录结构

```
index.html          页面骨架、配置弹窗
styles.css          主题变量、布局、对话区样式
styles-panels.css   右侧面板、地图、轨迹、弹窗样式
favicon.svg
js/core.js          设置读写、主题、Toast、调用轨迹存储
js/amap.js          高德 Web 服务 JSONP 客户端、搜索、路线
js/amap-static.js   天气、静态地图 URL
js/amap-js.js       JS API 2.0 加载、交互地图、地铁图
js/tools.js         Function Calling 工具定义与执行器
js/agent.js         DeepSeek Agent 循环
js/ui.js            对话 / 面板 / 配置弹窗渲染与交互
js/main.js          启动入口
```

## 实现要点

- **前端直连高德 REST API**：`restapi.amap.com` 不允许浏览器跨域，因此统一走 **JSONP**（`callback` 参数），失败时给出中文错误提示。
- **两类 Key 不能混用**：Web 服务 Key 调 REST 接口；JS API Key + 安全密钥用于地图渲染。错误码 `USERKEY_PLAT_NOMATCH` / `INVALID_USER_SCODE` 会直接提示原因。
- **安全密钥**：JS API 加载前设置 `window._AMapSecurityConfig = { securityJsCode }`。
- **DeepSeek 直连**：`api.deepseek.com` 的预检响应允许 `Origin: null`，因此 `file://` 打开也能直接调用（无需代理）。

## 常见问题

**Q：地图空白 / 报 `INVALID_USER_SCODE`？**
A：JS API Key 与控制台里的「安全密钥」必须成对配置；本地文件访问时高德要求 `securityJsCode` 生效，不要只填 Key。

**Q：提示 Key 与平台不匹配？**
A：把「Web 服务」Key 填到 Web 服务输入框，把「Web 端(JS API)」Key 填到 JS API 输入框，两者不能互换。

**Q：静态地图显示加载失败？**
A：确认该 Key 已开通「静态地图」服务，且当日配额未用尽。

**Q：地铁图加载超时？**
A：地铁图接口同样校验 JS API Key 与安全密钥，并需要对应城市有地铁数据（如北京、上海、广州、成都等）。

**Q：对话报网络/跨域错误？**
A：检查网络与代理；企业网络若拦截 `api.deepseek.com`，需要在能访问该域名的环境中使用。
