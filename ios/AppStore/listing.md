# KeySquirrel: App Store listing

Everything App Store Connect asks for, ready to paste. The app ships on
`keysquirrel.tokendance.life` for good (Tim's choice, 2027-01-01), so passkeys stay bound to it.
Should the domain ever change, the site's /.well-known/webauthn can name the new origin (see
docs/launch.md) and the app lists both domains under Associated Domains.

## App information

| Field | Value |
|---|---|
| Name | KeySquirrel |
| Bundle ID | `dev.keysquirrel.app` (ios/Config/App.xcconfig) |
| SKU | `keysquirrel-ios` |
| Primary language | Simplified Chinese |
| Primary category | Developer Tools |
| Secondary category | Productivity |
| Age rating | 4+ (no objectionable content; answer "No" to every question) |
| Price | Free |
| Privacy policy URL | https://keysquirrel.tokendance.life/privacy |
| Support URL | https://keysquirrel.tokendance.life/support |
| Marketing URL | https://keysquirrel.tokendance.life |
| Copyright | 2027 TokenDance |
| Availability | Every storefront except China mainland for now: it needs an ICP filing number (and, from 2027-01-31, the AI-content declaration). Add it once filed. |

## 简体中文

**副标题**（30 字以内）
API key 的保险箱，用 passkey 打开

**宣传文本**（170 字以内）
只显示一次的 key，收进来就不会丢。粘贴就认得出是哪家的，记下它用来做什么，在网页、浏览器插件和手机上都能打开。

**描述**
KeySquirrel 专门保管 API key 和 token：OpenAI、Anthropic、DeepSeek、GitHub、AWS、Cloudflare、Stripe 等 69 个平台，以及你自己用的任何服务。

粘贴就认得出来
认识几十家平台的 key 格式。你只要写一句它用来做什么，半年后还找得到。

碰一下就打开
用面容或指纹打开，不用邮箱，没有主密码可忘，也没有主密码可被骗走。

服务器只有密文
key 在你的手机上用 AES-256 加密后才上传，解密需要的东西由你的 passkey 或恢复码算出来，从不离开你的设备。

换台设备也还在
在网页或电脑上存的 key，手机上几秒后就能用。断网时照样能打开和修改，联网后自动合并，两台设备同时改也不会丢 key。

用得顺手
• 按工作、个人等标签分类，按最近使用排序
• 搜索用途、平台、标签或 key 的后四位
• 一键复制，或复制成环境变量
• 复制的 key 不会同步到别的设备，过一会儿自动从剪贴板清除
• 换 key 时旧的会留在历史里
• 快到期的 key 会提前提醒

丢了所有设备时，可以用创建时给你的恢复码找回。

**关键词**（100 字符以内，逗号分隔）
apikey,token,密钥,秘钥,开发者,passkey,openai,claude,deepseek,github,aws,保险箱,环境变量,env

## English

**Subtitle** (30 characters at most)
A passkey vault for API keys

**Promotional text**
The key you only see once, kept for good. Paste it and KeySquirrel knows whose it is; note what it's for, and open it on the web, in your browser and on your phone.

**Description**
KeySquirrel keeps API keys and tokens: OpenAI, Anthropic, DeepSeek, GitHub, AWS, Cloudflare, Stripe and 60 more platforms, plus anything else you use.

Recognised on paste. It knows the key formats of dozens of platforms. Add a line about what the key is for and you'll find it again in six months.

Opens with a touch. Face ID or Touch ID, no email, no master password to forget or to be phished.

The server only sees ciphertext. Keys are encrypted with AES-256 on your phone before they're uploaded. What decrypts them comes from your passkey or recovery code and never leaves your devices.

On every device. A key saved on the web is on your phone seconds later. It opens and edits offline and merges when you're back online, without losing a key if two devices changed it.

• Sort by tags such as work and personal; most recently used first
• Search by purpose, platform, tag or the last four characters
• Copy the key, or copy it as environment variables
• Copied keys stay off your other devices and clear from the clipboard after a while
• Replaced keys stay in the history
• Reminders before a key expires

Lost every device? Your recovery code opens the vault.

**Keywords**
api key,token,secret,developer,passkey,openai,claude,github,aws,vault,env,dotenv,credentials

## App privacy (the "nutrition label")

Apple counts data as collected when it leaves the device and is kept longer than one request,
readable or not, so declare what the server keeps:

| Data type | Linked to the user | Tracking | Purpose |
|---|---|---|---|
| Identifiers → **User ID** (the random account id) | Yes | No | App Functionality |
| User Content → **Other User Content** (encrypted records) | Yes | No | App Functionality |

Not collected: contact info, location, usage data, diagnostics, contacts, browsing history.
The IP address is used for rate limiting and not stored. There is no analytics, advertising or
tracking SDK. App/PrivacyInfo.xcprivacy declares the same two types.

In App Store Connect: "Do you or your third-party partners collect data from this app?" → Yes,
then tick only those two types, and for each: App Functionality; linked to identity: Yes;
used for tracking: No.

## Export compliance

Uses encryption: Yes. Qualifies for exemption: Yes, standard algorithms (AES-GCM, HKDF, SHA-256
from Apple's CryptoKit) used only to protect the user's own data. `ITSAppUsesNonExemptEncryption`
is set to NO in Info.plist, so no annual self-classification report is needed for this use.

## Notes for App Review

> KeySquirrel has no username or password. To try it, tap "用 passkey 创建保险箱" (Create a vault
> with a passkey) on a device signed in to iCloud with iCloud Keychain on, and confirm with Face ID
> or Touch ID. A recovery code is shown once; tick the box and continue. Then tap "+ 添加" and paste
> any text as a key (for example sk-proj-reviewtest0123456789abcdef). The paste button at the
> top right saves whatever key is on the clipboard, and the Share sheet in other apps offers
> "KeySquirrel" for text that contains a key.
>
> The same vault opens on https://keysquirrel.tokendance.life with the same passkey. Account deletion is in
> Settings (gear icon) → 删除账号和所有数据.

No demo account is needed: anyone can create a vault in seconds, and a shared account would need
a shared passkey, which isn't possible.

## Screenshots

Required: 6.9-inch iPhone (1320 × 2868). Because the app runs on iPad too, 13-inch iPad
(2064 × 2752) is also required.

Taken from Debug builds launched with `-demo unlocked` / `-demo locked` (see App/Sources/Demo.swift):
made-up keys, nothing real. Add screens: `-screen detail|add|settings`. Before shooting the add
screen, put some text on the simulator's clipboard (`echo tvly-dev-demo | xcrun simctl pbcopy <udid>`),
or the system Paste button shows as disabled. Suggested order and captions:

1. 列表 — "粘贴就认得出，按用途找得到"
2. 详情 — "一键复制，或复制成环境变量"
3. 新增 — "只问一句：它用来做什么？"
4. 锁定页 — "碰一下就打开，没有主密码"
5. 欢迎页 — "服务器只有密文"

## Before submitting

- [x] Site and sync server deployed, `/.well-known/apple-app-site-association`
      lists `4JJNG29W5T.dev.keysquirrel.app`
- [x] `/privacy` and `/support` pages live on the site
- [x] Sign up on the web, open the same vault in the app on a real iPhone (build 3)
- [ ] App Store Connect record created with the bundle id above
- [ ] Archive with the Release configuration and upload from Xcode (Product → Archive)
- [ ] Tim approves submitting for review
