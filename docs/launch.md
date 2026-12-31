# 上线步骤

还没有执行过。标了“要所有者同意”的几步会改动线上的东西，或者花钱，或者撤不回来。

上线前随时可以跑 `npm run rehearse`：它用正式域名的配置打包，在本机冒充那个域名，把网页和插件的全部流程走一遍，不会碰到线上。

## 1. 域名（要所有者同意）

在要放这个服务的 Cloudflare 账号里买 `keysquirrel.dev`。域名和 Worker 必须在同一个账号。

有人注册之后，域名就不能再换了：passkey 绑定域名，换了之后每个人都要用恢复码进来，重新添加 passkey。

## 2. 填配置

`site.config.ts`：

- `PRODUCTION_HOST = "keysquirrel.dev"`
- `OPERATOR`：隐私政策里写的运营者名字，和 App Store、Chrome 商店的开发者名字用同一个。

把 `docs/site/privacy.*.md` 里的更新日期改成上线那天。

## 3. 数据库（要所有者同意）

```bash
npx cf auth login                # 在浏览器里点同意
npx cf auth whoami               # 确认是买域名的那个账号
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

- `https://keysquirrel.dev`、`/privacy`、`/security`、`/support` 都能打开。
- 响应里有 `content-security-policy` 和 `strict-transport-security`。
- 用真的指纹创建一个保险箱，存一把假的 key，再换一台设备打开。

出问题时，在 Cloudflare 后台这个 Worker 的 Deployments 页回到上一个版本。数据库的改动不会跟着回退。

## 5. 联系邮箱（要所有者同意）

隐私政策和帮助页上写的是 `support@keysquirrel.dev`。在 Cloudflare 后台打开 Email Routing，把它转发到所有者的邮箱。免费，收件邮箱会收到一封确认信，要点一下。

## 6. GitHub（要所有者同意）

- 把分支合并进 `main`。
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

## 以后更新

- 加新平台：只改 `src/core/providers.ts`。新网址不在已同意的范围里，设置里会出现一行，让用户自己打开。Chrome 不会因此停用插件。
- 插件要读更多内容：先改 `src/ui/Intro.tsx` 的说明和隐私政策，并且让用户重新同意一次。
- 数据库改表：在 `migrations/` 里加新文件，先运行第 3 步的 `migrations apply`，再部署。
