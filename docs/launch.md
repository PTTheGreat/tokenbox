# 上线步骤

2027 年 1 月 1 日已经在 `keysquirrel.tokendance.life` 上线，做完了第 1 到 4 步。所有者决定长期用这个网址。标了“要所有者同意”的几步会改动线上的东西，或者花钱，或者撤不回来。

部署前随时可以跑 `npm run rehearse`：它用 `site.config.ts` 里的域名打包，在本机冒充那个域名，把网页和插件的全部流程走一遍，不会碰到线上。

## 1. 域名（要所有者同意）

`keysquirrel.tokendance.life` 是 `tokendance.life` 的子域名，部署时自动建一条 DNS 记录和一张证书，不动主站和其他记录。Worker 必须放在 `tokendance.life` 所在的 Cloudflare 账号。

## 2. 填配置

`site.config.ts`：

- `PRODUCTION_HOST`：现在用的域名。
- `OPERATOR`：页面和隐私政策里写的运营者名字，在 `src/ui/brand.ts`，和 App Store、Chrome 商店的开发者名字用同一个。介绍页的“凭什么相信”里也写了一次（`src/ui/i18n.ts`），改名时一起改。
- `CONTACT`：联系邮箱，第 5 步做完再填。没填时，页面请大家去 GitHub 留言。

改了 `docs/site/privacy.*.md` 的内容，要一起改更新日期。

## 3. 数据库（要所有者同意）

```bash
npx cf auth login                # 在浏览器里点同意
npx cf auth whoami               # 确认有 tokendance.life 所在的账号
npx cf d1 create --name keysquirrel --primary-location-hint apac
```

`apac` 让主数据库靠近亚洲的用户。位置在创建时决定，之后换要搬数据。

把返回的 id 填进 `cloudflare.config.ts` 的 `PRODUCTION_DATABASE_ID`，然后建表：

```bash
npx cf d1 migrations apply <id>
```

## 4. 部署（要所有者同意）

```bash
npm run typecheck && npm test && npm run rehearse
npx cf deploy --dry-run          # 看一眼：域名、数据库 id、ORIGINS
npx cf deploy
```

域名的 DNS 和证书由 Cloudflare 自动配好，可能要等几分钟。之后检查：

- `/robots.txt`、`/sitemap.xml`、`/llms.txt` 是真的文件，乱写的网址返回 404。
- 介绍页 `/`（以及固定语言的 `/zh`、`/en`）、保险箱 `/app`、`/privacy`、`/security`、`/security-details`、`/support` 都能打开。
- 介绍页上的插件能下载，版本和网站一致。它在部署时自动打包。插件上架以后，把 `src/ui/Landing.tsx` 里的下载按钮换成商店链接。
- `/.well-known/apple-app-site-association` 返回 200 和 `application/json`，没有跳转。
- 响应里有 `content-security-policy` 和 `strict-transport-security`。
- 用真的指纹创建一个保险箱，存一把假的 key，再换一台设备打开。

服务器代码放在香港（`cloudflare.config.ts` 里的 `placement`），离数据库最近。2027-01-01 比过东京、新加坡和香港，香港访问数据库最快。

从中国大陆访问，免费版会把请求送到洛杉矶，一个来回要 1 到 15 秒，这是线路问题，改代码解决不了。应用因此尽量不等网络：网页和加密副本都在本机，登录过的设备碰一下就打开，同步在后台进行。第一次打开网页、第一次登录和同步仍然要走这条线路。

`tokendance.life` 开着 Bot Fight Mode，Cloudflare 会往网页里加一段自己的脚本。`public/_headers` 里的 `no-transform` 让它不加，新增页面时要一起写上。它也可能拦住 iOS 应用的请求，免费版不能单独放行一个子域名，真的拦到了，只能整个关掉，或者换到单独的域名。

出问题时，在 Cloudflare 后台这个 Worker 的 Deployments 页回到上一个版本。数据库的改动不会跟着回退，所以改表只加不改，让上一个版本在新表上也能照常运行。

## 5. 联系邮箱（要所有者同意）

在 Cloudflare 后台给 `tokendance.life` 打开 Email Routing，把一个地址（例如 `keysquirrel@tokendance.life`）转发到所有者的邮箱，然后填进 `CONTACT`。先看一眼这个域名现在有没有别的收信设置，Email Routing 会改它的 MX 记录。免费，收件邮箱会收到一封确认信，要点一下。

## 6. GitHub（要所有者同意）

- 代码在 `main`，已经做完。
- 仓库设置 › Security 里打开 **Private vulnerability reporting**。安全说明里的“私下报告”链接要靠它。

## 7. Chrome 商店（要所有者同意）

1. 注册[开发者账号](https://chrome.google.com/webstore/devconsole)，一次性收费，要先给 Google 账号打开两步验证。
2. `npm run pack`，得到 `release/keysquirrel-<版本>.zip`。
3. 在后台“添加新项”上传它。只是存成草稿，不会提交。
4. 在“软件包”页点“查看公钥”，去掉首尾两行和换行，填进 `site.config.ts` 的 `EXTENSION_KEY`。这决定服务器认哪个插件，**填完必须重新部署一次**，否则商店版登录不了。
5. 用新的 `EXTENSION_KEY` 运行 `npm run build:extension`，手动加载 `dist-extension/`，确认它的 id 和商店里的一样，再用真的平台页面试一遍。
6. 按 [store/listing.md](store/listing.md) 填好介绍和隐私权规范，提交审核。

## 8. iOS

`/.well-known/apple-app-site-association` 和 App Store 的步骤见 [ios.md](ios.md)。

## 9. 开始收费（要所有者同意）

免费版存 20 把，终身版一次买断，只在 iPhone 应用里卖，买了之后网页、插件和 iPhone 一起解锁。服务器和界面都已经上线，由 `site.config.ts` 里的 `SALE_STARTS` 控制。它是 `null` 时，谁都没有数量限制，也看不到任何和收费有关的内容。

1. 在 App Store Connect 里填服务器通知网址，正式和沙盒都填 `https://keysquirrel.tokendance.life/api/apple/notifications`，版本选 Version 2。退款靠它通知。
2. 用 TestFlight 买一次（不收钱），确认网页和插件跟着解锁。
3. iOS 1.0 通过审核之后、提交 1.1 之前，合并 `feat/lifetime-privacy` 并部署。里面只有隐私政策关于购买的那段，所有者在 2027-01-01 看过，同意了。合并时改更新日期。不早放，是因为审核 1.0 的人会看到应用里还没有的内购。
4. 1.1 通过审核并且能下载以后，把 `SALE_STARTS` 填成接下来的某个时间，例如 `"2027-02-01T00:00:00Z"`，再合并 `feat/lifetime`（帮助、介绍页和 `llms.txt` 里的价格说明），一起部署。应用不用更新。
   - 那个时间之前创建的保险箱，自动得到终身版。**定了就不要改早**，否则有人会失去它。
   - 免费数量是 `FREE_KEYS`。改小会让一些人突然存不进去，改大没有影响。
   - 网页上写的价格在 `src/ui/i18n.ts` 的 `up_what`，和 App Store 里的价格一起改。
5. Chrome 商店要求开发者自己申报是不是商家（trader）。收费以后要重新判断一次。选“是”的话，商店会在插件页面上公开姓名、地址和电话，见[它的说明](https://developer.chrome.com/docs/webstore/program-policies/trader-verification-faq)。

数量由设备自己数，服务器不拦。服务器看得到条数，但是拦下来会让离线时存的 key 传不上去，丢 key 比多存几把严重得多。

## 万一要换域名

没有这个打算，这里只记下已经查清楚的办法。passkey 跟着域名走，保险箱里的数据不跟着走。换的时候数据库和 Worker 都不变，只是多一个网址，所以已经存的 key 都在。要处理的只是“怎么打开”。

**可行的办法**：旧网址放一个文件 `/.well-known/webauthn`，写明新网址可以用它的 passkey（WebAuthn 的 [Related Origin Requests](https://web.dev/articles/webauthn-related-origin-requests)）。用户在新网址上用旧 passkey 打开一次，马上添加一个新网址的 passkey，以后就不再需要旧的。Chrome 和 Edge 128、Safari 18、Firefox 152 起支持。在 Chrome 159 里试过：旧 passkey 在新网址上能用，算出的解密钥匙和原来一样；没写进文件的网站用不了。用真的 iCloud 钥匙串还没试过。

不支持的浏览器用恢复码打开，再添加 passkey。

要做的事：

1. 拿到新域名之后，才能把它写进那个文件。写一个还没买的域名，等于让买下它的人能用大家的 passkey。
2. 服务器同时认两个域名的 passkey（`expectedRPID`），记下每个 passkey 属于哪个。
3. 新网址的打开页多一行“以前在旧网址用过？”，打开之后请用户添加新的 passkey。
4. 换了域名要在 Google Search Console 重新验证。`public/google81c988e81ab3f651.html` 证明网站归所有者的 Google 账号管理，不要删。
5. 旧网址至少留一年，首页改成指向新网址。浏览器里只存在本机、还没同步的改动不会跟过去，所以旧网址要先同步完再跳转。
6. 插件的 `host_permissions` 换成新网址。Chrome 会停用插件，直到用户同意新的权限。旧网址先留在里面，才能用旧 passkey 打开。
7. iOS 的关联域名两个都写，发一个新版本。

## 以后更新

- 加新平台：只改 `src/core/providers.ts`。新网址不在已同意的范围里，设置里会出现一行，让用户自己打开。Chrome 不会因此停用插件。
- 插件要读更多内容：先改 `src/ui/Intro.tsx` 的说明和隐私政策，并且让用户重新同意一次。
- 数据库改表：在 `migrations/` 里加新文件，先用 `npx cf d1 time-travel get-bookmark <id>` 记下还原点，再运行第 3 步的 `migrations apply`，最后部署。真要还原时用 `npx cf d1 time-travel restore <id> --bookmark <还原点>`，但是还原点之后用户存的内容会一起丢掉，所以先考虑只退回 Worker 的版本。
