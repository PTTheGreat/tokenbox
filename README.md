<p align="center"><img src="public/icons/icon-128.png" width="72" alt="" /></p>
<h1 align="center">TokenBox</h1>
<p align="center"><b>你的 API Key 保险箱</b> · A private vault for API keys and tokens</p>
<p align="center">仅存于本机 · 零知识加密 · 从不联网</p>

---

很多 AI 平台的 API Key 只在创建时显示一次。关掉那个窗口之后，你就再也看不到它，过几个月也记不清哪一把是给哪个项目用的。

TokenBox 是专门为 API Key 设计的本地保险箱：粘贴即识别服务商，记下用途、项目、环境和到期日，用和密码管理器同等级别的加密保存在你自己的设备上。

![TokenBox](docs/screenshots/detail.png)

## 功能

- **粘贴即识别**：本地识别 30+ 种密钥格式（OpenAI、Anthropic、Gemini、DeepSeek、Kimi、通义、智谱、豆包、OpenRouter、Groq、xAI、GitHub、AWS、Stripe……），同一格式可能属于多家时会列出候选。
- **指纹对照**：显示 `sk-ant-api03-…x7Qa` 这样的指纹，和服务商后台的掩码一对就知道是哪一把；搜索框直接输入末四位即可找到。
- **记下“这是干嘛的”**：用途、项目、环境（开发/预发/生产）、所属账号、Base URL、到期日、标签、附加字段（如 AWS Secret、Org ID）。
- **轮换记录**：更换密钥时自动保留旧密钥的指纹和时间。
- **安全体检**：已过期、即将过期、重复保存、超过 180 天未轮换、没写用途，全部在本机检查。
- **一键复制**：复制密钥或复制为 `.env` 行，30 秒后自动清空剪贴板。
- **批量导入**：粘贴 `.env` 内容批量入库；导出/导入加密备份，在设备之间迁移。
- **一键打开服务商控制台**，方便吊销或轮换。

## 形态

| 形态 | 状态 | 说明 |
| --- | --- | --- |
| Web 轻应用（PWA） | ✅ 可用 | 离线可用，可“添加到主屏幕”装在 iPhone / Android / 桌面上。 |
| 浏览器插件（Chrome / Edge） | ✅ 可用 | 工具栏弹窗；网页上选中一段 key，右键“保存到 TokenBox”。不申请任何网站权限。 |
| iOS 原生应用 | 🗺 规划中 | Face ID 解锁、分享扩展，见 [docs/ios.md](docs/ios.md)。 |

![Extension](docs/screenshots/extension.png)

## 安全

主密码 → Argon2id（64 MiB，3 轮）→ 解开 256 位保险箱密钥 → AES-256-GCM 加密每一条记录（连名称和用途也加密）。另有一把只显示一次的恢复密钥，用于忘记主密码时找回。没有服务器、没有账号、没有统计，CSP 从浏览器层面禁止应用联网。

完整设计和威胁模型见 [SECURITY.md](SECURITY.md)。

## 开发

```bash
npm install
npm run dev              # Web 应用，http://localhost:5173
npm test                 # 加密核心、服务商识别、体检的单元测试
npm run build            # Web 应用 → dist/
npm run build:extension  # 浏览器插件 → dist-extension/
```

安装插件：打开 `chrome://extensions`，开启“开发者模式”，点“加载已解压的扩展程序”，选择 `dist-extension/` 目录。

```
src/core/       加密、存储、保险箱、服务商识别、体检（与界面无关，可复用到 iOS 的测试向量）
src/ui/         React 界面（Web 与插件共用）
src/web/        PWA 入口
src/extension/  MV3 插件：弹窗、后台、离屏文档
tests/          Vitest
```

## English

TokenBox is a local-first, zero-knowledge vault for API keys. Paste a key and it recognises the provider on-device, records what the key is for, where it's used and when it expires, and encrypts everything with Argon2id + AES-256-GCM. It ships as an offline PWA and a Chrome/Edge extension that requests no host permissions and cannot make network requests. See [SECURITY.md](SECURITY.md) for the design.

## License

MIT
