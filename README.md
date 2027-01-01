<p align="center"><img src="public/icons/icon-192.png" width="80" alt="" /></p>
<h1 align="center">KeySquirrel</h1>
<p align="center">只显示一次的 key，替你收好。</p>

很多平台的 API key 只在创建时显示一次。关掉那个窗口就再也看不到，过几个月也记不清哪一把用在哪。KeySquirrel 专门保管它们：复制一把新 key，它就弹出来问你用来做什么；下次要用，搜两个字就找到。用 passkey 打开，在你的设备之间加密同步。

![首页](docs/screenshots/landing.png)

> 现在就能用：[keysquirrel.tokendance.life](https://keysquirrel.tokendance.life)

## 它怎么用

- **复制了就问你存不存。** 装上插件，看过它读什么并同意之后，在平台网页上复制新 key，卡片自己弹出来，平台和名字已经填好。同一份凭证的两半会放在一起，换掉的旧 key 留在记录里。
- **要填的地方，点一下就填好。** 在 Vercel、GitHub 这类页面点到 key 的输入框，选一把，变量名和值一起填上。
- **agent 自己来拿。** Claude Code、Codex、Cursor 缺 key 时会来要，按一下指纹就给它。也能替项目填好 `.env`，换了 key 自动更新。
- **不只是大模型。** 认识 69 家平台，包括爬虫、云服务、开发工具和支付。没有的也能加，名字会从网页上认出来。
- **找得到。** 按用途、平台、标签或 key 的后四位搜。当前网站的和最近用过的排在前面，按回车就复制。
- **碰一下就进。** 用指纹、面容或设备密码打开。不用邮箱，也没有主密码。
- **每台设备都有。** 断网也能打开和修改，联网后自动合并，两边同时换过 key 也不会丢掉任何一把。
- **体检。** 找出过期、重复、没写用途和用了太久的 key，全部在本机检查。

![复制后自动弹出](docs/screenshots/save.png)

![保险箱](docs/screenshots/vault.png)

![手机上](docs/screenshots/phone.png)

| 形态 | 状态 |
| --- | --- |
| 网页，可以安装到桌面和手机主屏幕 | 可用 |
| Chrome / Edge 插件，需要 130 或更新的版本 | 可用，还没有上架，[在首页下载试用版](https://keysquirrel.tokendance.life/#get) |
| 命令行工具和 MCP，给 agent 用，需要 Node.js 20 或更新的版本 | 可用，`npm install -g https://keysquirrel.tokendance.life/download/keysquirrel.tgz`，见 [docs/agents.md](docs/agents.md) |
| iOS 应用 | 内测中，见 [docs/ios.md](docs/ios.md)，现在可以把网页添加到主屏幕 |

## 安全

key 在你的设备上加密后才上传，服务器只有密文。能解开它的只有你的 passkey 和一个只显示一次的恢复码，两样都不会发给服务器。

插件安装时只能访问自己的网站。它先告诉你会读什么，你同意之后，才在认识的平台和你自己加过的网站上运行，判断都在你的电脑上完成。它具体读什么、防不住什么、服务器能知道什么，都写在[安全说明](docs/site/security.zh.md)（[English](docs/site/security.en.md)）、[技术版](docs/site/security-details.zh.md)（[English](SECURITY.md)）和[隐私政策](docs/site/privacy.zh.md)里。目前没有做过第三方安全审计。

## 在本地运行

需要 Node.js 22.13 以上。

```bash
npm install
npm run dev              # http://localhost:5173，网页、服务端和本地数据库一起启动
npm test                 # 单元测试和服务端测试
npm run build:extension -- --mode preview  # 插件，输出到 dist-extension/
```

安装插件：打开 `chrome://extensions`，开启开发者模式，选“加载未打包的扩展程序”，选中 `dist-extension/`。本地版插件连接的是 `localhost:5173`，要先运行网页。

端到端测试需要 Chrome：先 `npm run build:extension -- --mode preview`，在一个终端运行 `npm run preview`，再在另一个终端运行 `npm run test:e2e`。日常用的 Chrome 已经不能从命令行加载插件，所以先装测试专用的那一版：`npx playwright-core install chromium`，再加上环境变量 `CHROME_CHANNEL=chromium`。插件测试用的是仿照平台做的页面（`tests/pages.mjs`）和假 key，不会访问真的网站。

```
src/core/       加密、同步、passkey、平台识别，和界面无关
src/ui/         界面，网页和插件共用
src/web/        网页入口和离线支持。`/` 是介绍页（`/zh`、`/en` 是固定语言的），`/app` 是保险箱
scripts/        把介绍页写成静态网页，打包插件，生成图标和商店图片
src/extension/  插件
src/cli/        命令行工具和 MCP 服务
worker/         服务端（Cloudflare Workers + D1）
migrations/     数据库结构
docs/site/      隐私政策、安全说明和帮助页的文字
docs/agents.md  agent 和终端怎么用上 key
docs/vaults.md  一个账号多个保险箱的数据格式和接口，为共享打底，界面还没有用到
```

## 上线

网站在 [keysquirrel.tokendance.life](https://keysquirrel.tokendance.life)，由 [TokenDance](https://tokendance.life) 运营。部署步骤在 [docs/launch.md](docs/launch.md)，Chrome 商店要填的内容在 [docs/store/listing.md](docs/store/listing.md)，商店版还没有提交。

`npm run rehearse` 用正式的配置打包，在本机冒充那个域名，把上面的端到端测试跑一遍，不碰线上。同样的测试也能直接在线上跑，见 [tests/live.mjs](tests/live.mjs)，它会删掉自己建的保险箱。

## License

MIT。平台图标和字体的来源见 [THIRD_PARTY.md](THIRD_PARTY.md)。
