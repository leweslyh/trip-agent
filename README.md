# 出行小助手 · chenzhiheng

纯前端出行智能体：双击 `index.html` 即可运行，无后端、无构建、无端口依赖。

## 已集成能力

- DeepSeek Function Calling 多轮工具循环，按用户意图自主调用工具。
- 高德 Web 服务：IP 定位、地理/逆地理编码、关键字/周边搜索、路径规划、天气、静态地图。
- 高德 JS API 2.0：可交互 2D/3D 地图、标注、路线绘制、视野自适应、浏览器定位；加载失败自动回退静态地图。
- 高德地铁图与调用轨迹面板。
- 语音输入：优先使用浏览器自带语音识别；不可用或失败时自动调用硅基流动语音识别模型转写。
- 浅色/深色主题、工具调用卡片、安全的 Markdown 渲染。

## 运行

1. 用系统浏览器打开 `index.html`。若高德 Key 配置了域名白名单，建议使用 `python -m http.server 8080` 后访问 `http://localhost:8080`。
2. 硅基流动语音 Key 已内置；DeepSeek 与高德 Key 请点右上角「设置」填写，仅保存在本机浏览器。
3. 点击「语音输入」或在输入框中键入需求，Enter 发送，Shift + Enter 换行。

所有配置仅保存在当前浏览器的 `localStorage`，不会上传到服务器。实时地点、路线、天气等数据均来自高德开放平台，不由模型编造。

## 文件结构

```
index.html          页面骨架
css/style.css       主题与布局
js/config.js        内置凭据与本地配置
js/rest.js          高德 Web 服务封装
js/amap.js          高德 JS API 2.0 交互地图
js/view.js          面板、静态图、地铁图、调用轨迹
js/tools.js         工具定义与执行器
js/deepseek.js      DeepSeek 流式请求与 tool_calls 聚合
js/voice.js         语音输入与硅基流动转写
js/app.js           界面交互与智能体主循环
```

`chenzhiheng` 为作品目录标识，用于隔离不同作品的本地配置。
