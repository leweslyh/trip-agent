# AI 出行助手 · 作品仓库

本仓库收录 20 个纯前端「出行智能体」学生作品。每个作品占据一个独立分支，`main` 分支只保留仓库总说明。

作品以 DeepSeek Function Calling 为核心，按用户自然语言意图调用高德开放平台接口，获取真实地点、路线、天气与地图数据，并在各自界面中展示结果。所有作品均无后端、无构建流程，可直接静态托管。

## 仓库结构

```text
main                  仓库总说明（本文件）
chenyitong            学生作品分支
chenzhiheng           学生作品分支
...
```

每个作品分支的根目录就是一个独立站点，入口为 `index.html`。各分支保留原作者的界面风格与代码组织方式，并统一补充了图标语音输入按钮与密钥安全处理。

## 学生作品分支

| 分支 | 分支 | 分支 | 分支 |
| --- | --- | --- | --- |
| `chenyitong` | `chenzhiheng` | `cuihaoyang` | `fengyuezhe` |
| `gaobiran` | `gutianye` | `jihousheng` | `liuchengyue` |
| `liuhengrui` | `liujinghao` | `liweiyue` | `liushuhuan` |
| `lvzixuan` | `mamiyang` | `wangyixuan` | `wangzhixing` |
| `xuluzhou` | `yinyihan` | `zhangrenxi` | `zongziyue` |

> `liushuhuan` 为修正后的正确拼写，旧拼写 `lushuhuan` 不再使用。

## 已实现能力

- 自然语言理解与多轮 Function Calling 工具循环。
- 高德 Web 服务：IP 定位、地理编码、逆地理编码、关键字/周边搜索、路径规划、天气查询、静态地图。
- 高德 JS API 2.0：可交互 2D/3D 地图、标注、路线绘制、视野自适应、浏览器定位；加载失败时可回退到静态地图。
- 高德地铁图与工具调用轨迹展示。
- 每个界面新增一个 SVG 麦克风图标按钮：
  - 优先使用浏览器自带 `SpeechRecognition`；
  - 浏览器不支持或识别失败时，自动使用硅基流动 `FunAudioLLM/SenseVoiceSmall` 完成语音转文字；
  - 识别结果写入输入框，不自动发送。
- 保留各作者原有界面风格、功能卡片与布局，不做统一套壳替换。

## 本地运行

推荐在目标作品分支目录下启动静态服务器：

```bash
git clone https://github.com/leweslyh/trip-agent.git
cd trip-agent
git checkout <学生分支名>
python -m http.server 5173
```

然后浏览器访问：

```text
http://localhost:5173/
```

直接双击 `index.html` 在部分浏览器也可运行，但高德 JS API、域名白名单、麦克风权限与跨域策略通常对 `file://` 有限制，因此推荐本地静态服务器或 HTTPS 静态托管。

## 密钥与隐私约定

- 仓库中**不提交** DeepSeek API Key、高德 Web 服务 Key、高德 JS API Key 或安全密钥。
- 这些密钥由使用者在页面「设置」中填写，只保存在本机浏览器 `localStorage`。
- 按课程要求，仓库中仅内置一枚硅基流动 API Key，用于语音识别回退；这是唯一允许的例外。
- 高德 Web 服务 Key 与 Web 端 JS API Key 服务平台不同，不能混用；JS API 还需配套 `securityJsCode`。
- 若 JS API Key 设置了域名白名单，本地 `localhost` 或部署域名需加入白名单，否则交互地图会报 `INVALID_USER_DOMAIN`。
- 推送前应扫描全部分支，确认除硅基流动 Key 外没有任何 `sk-` 或 32 位 Key 形式字符串。

## 验证状态

- 20 个作品分支均可加载，入口为 `index.html`。
- 全部分支包含 `voice-overlay.js`，语音按钮为纯图标，无解释性文字。
- JavaScript 语法检查通过。
- 浏览器逐个打开检查无控制台错误。
- 已完成端到端验证：自然语言提问可触发高德工具调用，并在界面中展示真实结果。
- 仓库远端密钥扫描通过：仅保留内置的硅基流动语音 Key。
