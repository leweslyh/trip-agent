# 途语 · 出行助手

纯前端出行助手：**DeepSeek Function Calling** 调度 **高德 Web 服务** 与 **高德 JS API 2.0**，地点、路线、天气、地铁数据全部来自高德真实接口，不做演示数据兜底。
无后端、无构建步骤，直接用浏览器打开即可。

## 功能

| 能力 | 说明 |
| --- | --- |
| 智能对话 | DeepSeek `deepseek-chat` + Function Calling 自动调用工具；未配置 Key 时降级为本地规则引擎，仍只调用真实接口 |
| 地点解析 | 地理编码 / 逆地理编码 / 关键字 POI 检索 / 周边搜索（支持半径） |
| 路径规划 | 驾车、步行、骑行、公交地铁四方式，返回距离、耗时、费用、分路段与到达时间 |
| 天气 | 实时天气与未来预报（高德天气接口） |
| 地图展示 | 右侧静态地图（REST Staticmap）自动跟随查询更新；交互地图支持 2D/3D、缩放、路况、浏览器定位、点击选点 |
| 地铁图 | 高德地铁图 JS API，按城市/城市码切换线路图 |
| 可观测 | 每次工具调用的名称、参数、耗时、结果与错误都记录在「工具调用轨迹」 |

## 快速开始

静态站点，推荐用 http 打开（高德 JS API 的域名白名单通常绑定 `localhost` 等 http 来源）：

```bash
python3 -m http.server 8080
# 打开 http://localhost:8080
```

页面本身是经典脚本（非 ES Module），`file://` 也能渲染，但浏览器定位、地图安全密钥与 DeepSeek 跨域在 `file://` 下可能受限。

## 配置

点击右上角 **设置** 填写，密钥只保存在本机 `localStorage`；也可在 `assets/js/config.js` 的 `HARDCODED` 中内置。

| 配置 | 用途 |
| --- | --- |
| DeepSeek API Key | 对话与工具调度，默认 `https://api.deepseek.com`、`deepseek-chat`；留空则走本地规则引擎 |
| 高德 Web服务 Key | IP 定位、地理/逆地理编码、POI、路径规划、天气、静态地图（REST） |
| 高德 Web端 (JS API) Key | 交互地图、地铁图、浏览器定位 |
| securityJsCode | 与 JS API Key 成对生成的安全密钥（2021-12-02 后申请的 Key 必填） |
| 默认城市 | 用户未说明城市时使用，默认「杭州」 |

> 两类高德 Key 平台隔离、不能互换：REST 能力只认 Web服务 Key，交互地图/地铁图只认 JS API Key。
> 缺少某项 Key 时，对应工具会明确报错并在轨迹中标注，不会用假数据填充。

## 工具清单

| 工具 | 作用 | 依赖 |
| --- | --- | --- |
| `ip_locate` | 按网络 IP 城市级定位 | Web服务 |
| `geocode` | 地址 → 坐标 | Web服务 |
| `regeo` | 坐标 → 地址 | Web服务 |
| `search_place` | 关键字搜地点 | Web服务 |
| `search_nearby` | 周边半径搜索 | Web服务 |
| `plan_route` | 驾车/步行/骑行/公交地铁 | Web服务 |
| `get_weather` | 实时天气 / 预报 | Web服务 |
| `static_map` | 生成静态地图图片 | Web服务 |
| `map_view` | 交互地图控制（定位/标注/画线/2D-3D/路况/清除） | JS API |
| `subway_map` | 渲染城市地铁图 | JS API |

## 关于 CORS

DeepSeek 官方接口若未对浏览器跨域开放，页面会提示「无法连接 DeepSeek 接口」并自动改用本地规则引擎（路线、天气、地点等功能仍可用）。
如需浏览器内直连大模型，可在设置里把「接口地址」改为自己的转发地址（如 `https://your-proxy.com/v1`），本项目不内置后端。

## 目录结构

```
index.html               页面结构：左对话 + 右四面板（静态图/交互图/地铁图/轨迹）+ 设置弹窗
assets/css/style.css     浅色/深色主题、双栏骨架、卡片与面板样式
assets/js/
  config.js              配置读写（HARDCODED + localStorage）
  utils.js               DOM、格式化、轻量 Markdown、Toast
  amap-web.js            高德 Web 服务 REST 封装（定位/地理/POI/四种路径/天气/静态图）
  amap-js.js             高德 JS API 2.0 交互地图与地铁图
  tools.js               10 个工具声明与执行器
  agent.js               DeepSeek Function Calling 循环 + 本地规则降级
  chat.js                对话、结果卡片、工具轨迹、面板状态渲染
  app.js                 应用装配：设置、发送流程、面板联动
```

## 示例

- `杭州明天天气怎么样` → 天气卡片 + 静态地图
- `从杭州东站到西湖怎么走` → 多方案路线卡片，点击方案切换地图线条与分路段
- `西湖附近有什么好吃的` → 周边 POI 列表 + 静态图标注 + 交互图打点
- `打开杭州地铁图` → 右侧地铁图面板按 adcode 渲染
- `我当前位置在哪里` → IP 城市级定位（精度有限，会标注说明）

## 说明

- 纯前端意味着密钥暴露在浏览器，请使用配置了域名白名单与配额限制的 Key，不要放服务端高权限密钥。
- 交互地图与地铁图依赖高德 SDK 网络加载，加载失败时面板会给出具体原因。
- 路线、天气、POI 结果受实时路况、配额与城市覆盖影响；助手不会编造缺失数据。
