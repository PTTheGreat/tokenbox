# Chrome 应用商店：要填的内容

名称和摘要来自插件包（`vite.extension.config.ts` 的 `LOCALES`），不用在后台填。图片用 `npm run preview` 加 `node scripts/store.mjs` 重新生成。

## 商品详情

| 字段 | 内容 |
| --- | --- |
| 类别 | Developer Tools（开发者工具） |
| 语言 | 中文（简体）、English |
| 商店图标 | `public/icons/icon-128.png` |
| 截图 | `zh/1.png` 到 `5.png`，`en/1.png` 到 `5.png` |
| 小宣传图 | `promo-440x280.png` |
| 大宣传图 | `promo-1400x560.png` |
| 首页网址 | https://keysquirrel.tokendance.life |
| 支持网址 | https://keysquirrel.tokendance.life/support |
| 隐私政策 | https://keysquirrel.tokendance.life/privacy |

### 中文说明

```
很多平台的 API key 只在创建时显示一次。关掉那个窗口就再也看不到，过几个月也记不清哪一把用在哪。KeySquirrel 专门保管它们。

• 复制了就问你存不存。在平台上复制一把新 key，卡片自己弹出来，平台和名字已经填好。写一句它用来做什么，选个标签，保存就行。
• 要填的地方，点一下就填好。点到 key 的输入框，选一把，变量名和值一起填上。
• 找得到。按用途、平台、标签或者后四位搜，按回车就复制。当前网站的 key 排在最前面。
• 不只是大模型。认识几十家平台的 key，包括爬虫、云服务、开发工具和支付。没有的平台也能自己加。
• 每台设备都有。在网页、插件和手机上打开的是同一个保险箱，断网也能用。

安全
• key 在你的设备上加密后才上传，服务器只有密文，我们也打不开。
• 用 passkey 打开：指纹、面容或设备密码。没有主密码，不用邮箱。
• 复制之后，剪贴板会自动清空。

它会读什么
安装后，插件先告诉你它在网页上读什么，你同意了才开始运行，而且只在认识的平台和你自己加的网站上。它读你复制的文字、旁边的说明和网页地址，用来认出 key；读你点中的输入框的名称，用来判断它是不是在要 key。判断都在你的电脑上完成，网页内容不会发出去。你点了保存，key 和它的来源网址才会加密上传。在卡片上解锁时，服务器会核对一次当前网站的域名，不保存。

需要 Chrome 130 或更新的版本，以及支持 PRF 的 passkey，例如 iCloud 钥匙串、Google 密码管理器或 1Password。

KeySquirrel 是独立的产品，和它认识的各个平台没有隶属或合作关系。
```

### English description

```
Many platforms show an API key once, when you create it. Close that window and it's gone, and a few months later nobody remembers which key does what. KeySquirrel looks after them.

• It asks as you copy. Copy a new key and a card pops up with the platform and name already filled in. Say what it's for, pick a tag, save.
• One click fills it in. Click a field that asks for a key and choose one. The variable name goes in along with the value.
• You'll find it again. Search by purpose, platform, tag or the last four characters, and press Enter to copy. Keys for the site you're on come first.
• Not just AI keys. It knows the keys of dozens of platforms for scraping, cloud, developer tools and payments, and you can add your own.
• On every device. The website, the extension and your phone open the same vault, also offline.

Security
• Keys are encrypted on your device before they're uploaded. The server only has ciphertext, and we can't open it either.
• Opens with a passkey: your fingerprint, face or device PIN. No master password and no email.
• The clipboard is cleared after you copy.

What it reads
After installing, the extension first tells you what it reads on web pages and runs only once you agree, only on platforms it knows and sites you add. It reads the text you copy, the words next to it and the page address, to recognise a key, and the label of a field you click, to tell whether it asks for one. All of that is decided on your computer, and page content isn't sent anywhere. A key and the address it came from are encrypted and uploaded only when you press Save. When you unlock from a card, the server checks the current site's domain once and doesn't keep it.

Needs Chrome 130 or later and a passkey that supports PRF, such as iCloud Keychain, Google Password Manager or 1Password.

KeySquirrel is an independent product and isn't affiliated with the platforms it recognises.
```

## 隐私权规范（Privacy practices）

审核员看英文，照抄即可。

**Single purpose**

> KeySquirrel keeps a person's API keys and tokens: it saves a key when they copy it, and fills it in where they need it.

**Permission justification**

| Permission | Reason |
| --- | --- |
| `storage` | Keeps an encrypted copy of the vault so it opens offline, plus settings. While the vault is open, its key is held in session storage, in memory only. |
| `contextMenus` | Adds "Save to KeySquirrel" and "Fill from KeySquirrel" to the right-click menu. |
| `alarms` | Locks the vault when idle, clears a copied key from the clipboard, and drops keys that were copied but not saved after ten minutes. |
| `offscreen` | A service worker can't reach the clipboard, so an offscreen document clears it after a key was copied. |
| `clipboardWrite` | Copies a key when the user presses Copy, and clears it later. The extension never reads the clipboard. |
| `scripting` | Runs the packaged page scripts on the sites the user has allowed, and on a single page when they use the right-click menu there. |
| `activeTab` | Lets the right-click menu work on the current page, and lets the popup list the keys for the current site first. |
| Host `https://keysquirrel.tokendance.life/*` | Our own site. The extension uses its passkeys and syncs encrypted records with it. |
| Optional hosts `https://*/*`, `http://*/*` | None is granted at install. The first screen explains what is read on web pages; if the user agrees, it requests the sites of the platforms it knows (listed there). Users can also add single sites, because keys are issued and entered on any number of consoles, including self-hosted ones. |

**Remote code**: No, I am not using remote code. 所有代码都在包里。

**Data usage**，勾选这几项：

- **Authentication information**：用户保存的 key，加密后上传；passkey 的公钥。
- **Website content**：key 的来源网址，加密后和 key 一起上传；复制的文字和输入框名称，只在本机读取。
- **Web history**：在卡片上解锁时，当前网站的域名会随登录信息发到服务器，核对后丢弃。只有域名，也不留记录，但它确实离开了设备，所以照实勾选。
- **Other user data**（2027 年 1 月起新增的选项，表单里有就勾）：随机的账号编号。

需要写说明时用这段：

> When the user unlocks the vault from a card on a web page, that site's domain is part of the browser's signed passkey response. The server verifies it and doesn't store it. A random account number tells vaults apart.

三条声明都可以如实勾选：不出售或转给第三方；不用于与单一用途无关的目的；不用于判断信用或放贷。

## 测试说明（Test instructions）

> No account or password is needed.
>
> 1. After installing, a tab opens that explains what the extension reads. Press "Turn it on" and choose Allow in Chrome's prompt.
> 2. Press "Create a vault with a passkey" and confirm with Touch ID, Windows Hello or Google Password Manager. The passkey must support PRF: Windows 11 with current updates, macOS 15 or later, or Google Password Manager. Save the recovery code that's shown once.
> 3. Open the key page of a supported platform (for example https://openrouter.ai/settings/keys), create a key and press Copy. A card appears in the top right corner. Press Save.
> 4. Without an account on such a platform: select any word on any page, right-click and choose "Save to KeySquirrel". The same card appears.
> 5. To see filling, open a page with a field for an API key on a supported platform, click into the empty field and choose a key from the list.
>
> Deleting the vault: Settings, "Delete vault".
