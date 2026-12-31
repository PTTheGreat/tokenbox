<p align="center"><img src="public/icons/icon-192.png" width="80" alt="" /></p>
<h1 align="center">KeySquirrel</h1>
<p align="center">只显示一次的 key，存进来就不会丢。</p>

很多 AI 平台的 API key 只在创建时显示一次。关掉那个窗口就再也看不到，过几个月也记不清哪一把用在哪。KeySquirrel 专门保管它们：粘贴就认得出是哪家的，记下用途，用 passkey 打开，在你的设备之间同步。

![首页](docs/screenshots/landing.png)

> 还没有正式上线。域名没定，现在只能在本地运行。

## 它怎么用

- **粘贴就行。** 在页面任意位置粘贴，自动识别二十多家平台的格式。整份 `.env` 也可以一次导入。
- **碰一下就进。** 用指纹、面容或设备密码打开。不用邮箱，也没有主密码。
- **每台设备都有。** 在一台上存，另一台切回来就能看到。断网也能打开和修改，联网后自动合并，两边同时换过 key 也不会丢掉任何一把。
- **找得到。** 按名称、用途、项目或 key 的后四位搜索，后四位和平台后台显示的一致。
- **换过的 key 有记录。** 旧 key 会留在历史里。
- **体检。** 找出过期、重复、没写用途和用了太久的 key，全部在本机检查。

![保险箱](docs/screenshots/vault.png)

| 形态 | 状态 |
| --- | --- |
| 网页，可以安装到桌面和手机主屏幕 | 可用 |
| Chrome / Edge 插件：选中网页上的 key，右键保存 | 可用 |
| iOS 应用 | 计划中，见 [docs/ios.md](docs/ios.md)，现在可以把网页添加到主屏幕 |

## 安全

key 在你的设备上加密后才上传，服务器只有密文。能解开它的只有你的 passkey 和一个只显示一次的恢复码，两样都不会发给服务器。

它防不住什么、服务器能知道什么，都写在 [SECURITY.md](SECURITY.md) 里。目前没有做过第三方安全审计。

## 在本地运行

需要 Node.js 22.13 以上。

```bash
npm install
npm run dev              # http://localhost:5173，网页、服务端和本地数据库一起启动
npm test                 # 单元测试和服务端测试
npm run build:extension  # 插件，输出到 dist-extension/
```

安装插件：打开 `chrome://extensions`，开启开发者模式，选“加载已解压的扩展程序”，选中 `dist-extension/`。本地版插件连接的是 `localhost:5173`，要先运行网页。

端到端测试需要 Chrome：先 `npm run build:extension`，在一个终端运行 `npm run preview`，再在另一个终端运行 `npm run test:e2e`。

```
src/core/       加密、同步、passkey、平台识别，和界面无关
src/ui/         界面，网页和插件共用
src/web/        网页入口和离线支持
src/extension/  插件
worker/         服务端（Cloudflare Workers + D1）
migrations/     数据库结构
```

## 上线（还没有执行过）

1. 在 `site.config.ts` 填域名。**有人注册之后就不能再换**，因为 passkey 绑定域名。
2. `npx cf d1 create keysquirrel`，把得到的 id 填进 `cloudflare.config.ts`。
3. `npx cf d1 migrations apply <id>`，然后 `npm run build && npx cf deploy`。
4. 插件上架后，把商店分配的插件 id 加进 `cloudflare.config.ts` 的 `EXTENSION_ORIGINS`。

## License

MIT。平台图标和字体的来源见 [THIRD_PARTY.md](THIRD_PARTY.md)。
