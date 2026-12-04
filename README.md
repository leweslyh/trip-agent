# 出行小助手 · DeepSeek × 高德（纯前端）

双击 `index.html` 即可使用的出行智能体：左侧与 DeepSeek 对话，右侧显示真实的高德地图。
模型通过 **Function Calling** 自主调用高德接口，把地点、路线、天气和地铁线网展示出来；所有实时数据都来自接口，不编造。

无后端、无构建、无端口依赖。

## 运行

1. 双击 `index.html`（`file://` 协议）。
2. 点右上角「设置」，填入密钥后保存。
3. 直接在输入框提问，或点欢迎区的能力卡 / 底部快捷问句。

> 也可以用一个静态服务器打开（`python3 -m http.server 8080`）。当高德 Key 配置了域名白名单、`file://` 被拒绝时，用 `http://localhost:8080` 更稳妥。

## 需要配置的密钥

| 配置项 | 用途 | 获取方式 |
| --- | --- | --- |
| DeepSeek API Key | 对话与 Function Calling | [platform.deepseek.com](https://platform.deepseek.com/api_keys) |
| 高德 **Web 服务** Key | IP 定位、编码/逆编码、POI 搜索、路径规划、天气、静态地图 | 控制台新建 Key → 服务平台选「Web服务」 |
| 高德 **Web 端(JS API)** Key + 安全密钥 | 交互地图 2D / 3D、标注、路线绘制、浏览器定位 | 同一应用下新建 Key → 服务平台选「Web端(JS API)」，并生成 `securityJsCode` |

两类高德 Key 不能混用：REST 接口只读「Web 服务 Key」，交互地图只读「JS API Key + 安全密钥」。
所有配置仅写入本机 `localStorage`，不会上传。

## 能力与工具

| 工具 | 高德接口 / 能力 | 展示位置 |
| --- | --- | --- |
| `ip_locate` | `/v3/ip` | 交互地图标注城市中心 |
| `geocode` | `/v3/geocode/geo` | 交互地图标点 |
| `regeo` | `/v3/geocode/regeo` | 地址 + 周边 POI，交互地图标点 |
| `search_poi` | `/v3/place/text`、`/v3/place/around` | 多个 POI 标注并自动缩放 |
| `route_plan` | 驾车 / 步行 / 骑行 / 公交（`/v3/direction/*`） | 折线 + 起终点标记 |
| `weather` | `/v3/weather/weatherInfo` | 对话中的实况 / 预报 |
| `static_map` | `/v3/staticmap` | 「静态地图」面板图片 |
| `show_metro` | 高德地铁线网页面 | 「地铁图」面板 iframe |
| `map_control` | 切面板、切 2D/3D、居中、切主题、清除标注 | 右侧展示区 |

交互地图就绪时，所有标注与路线会直接画在图上；未配置 JS API 或加载失败时自动回退到静态地图。
「调用轨迹」会记录每次工具调用的参数、耗时与返回摘要。

## 目录结构

```
index.html        页面骨架（对话 + 展示区 + 设置弹窗）
css/style.css     主题变量与全部样式（浅色 / 深色）
js/config.js      localStorage 配置读写
js/rest.js        高德 Web 服务（优先 fetch，失败回退 JSONP）
js/amap.js        高德 JS API 2.0：地图、标注、路线、定位、2D/3D
js/view.js        右侧面板：静态图、地铁图、调用轨迹
js/tools.js       Function Calling 工具声明与执行器
js/deepseek.js    DeepSeek 流式对话与 tool_calls 聚合
js/app.js         界面交互、系统提示词、智能体主循环
```

## 常见问题

- **DeepSeek 报 CORS / 网络错误**：`api.deepseek.com` 已允许 `Origin: null`，一般可直连；若你的网络环境仍被拦截，可在设置里把「接口地址」改成自己的转发地址（只需转发 `/chat/completions` 并支持 `stream`）。
- **地图空白 / `INVALID_USER_SCODE`**：安全密钥未填或与 JS API Key 不属于同一应用。
- **`INVALID_USER_KEY`**：多半是把 JS API Key 填到了「Web 服务 Key」，或反之。
- **`INVALID_USER_DOMAIN`**：该 Key 配置了域名白名单，`file://` 不在白名单内；改用 `http://localhost` 打开，或在控制台移除白名单。
- **浏览器定位失败**：`AMap.Geolocation` 需要 HTTPS 或 `localhost`，并需用户授权；`file://` 下建议用「IP 定位」工具。
- **公交规划失败**：`route_plan` 的 `transit` 模式必须提供 `city`。
- **天气查不到**：确认 `city` 是城市名或 6 位 adcode，并确认 Web 服务 Key 已开通天气接口额度。
