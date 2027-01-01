# Help

## Contact

{{contact}}

If you've found a security problem, please [report it privately](https://github.com/PTTheGreat/tokenbox/security/advisories/new) rather than in public.

Please don't include keys or your recovery code. We don't need them and will never ask for them.

## Common questions

### I have a new phone or computer. How do I get in?

Your passkey travels with iCloud Keychain, Google Password Manager or 1Password. Sign in to those on the new device and open {{host}}. On someone else's computer, choose "Use a phone or tablet" and scan the code with your phone.

### I've lost every device

Use the recovery code you saved when you made the vault: open {{host}} and choose "Use a recovery code". Without the code and without a passkey nobody can open it, including us.

### How do I know it's the real KeySquirrel?

There is one address: {{host}}. Your passkey works only there, so a fake site can't call it up. A recovery code has no such protection: only enter it at this address, in our extension or in our app.

### It says my passkey provider can't open a vault

The vault needs a recent passkey feature called PRF. These have it: iCloud Keychain on iOS 18, macOS 15 or later, Google Password Manager, 1Password, and up-to-date Windows 11. The one built into Windows 10 doesn't. Scan with your phone there instead.

### I copied a key and nothing popped up

1. Click the squirrel in the toolbar and check in Settings that "Pop up by itself" is on.
2. If the site isn't one it knows, clicking the squirrel shows a line offering to pop up there too. Choose "Turn on".
3. Still nothing? Select the key, right-click, and choose "Save to KeySquirrel".
4. Right after installing, pages that were already open may need a reload.

### I saved a key under the wrong platform or purpose

Open it and choose Edit. You can change the platform, purpose and tags without touching the key.

### Does a key still work after I delete it here?

Yes. Deleting it from KeySquirrel only means it's no longer kept here. To stop it working, revoke it with the platform.

### How do I let Claude Code, Codex or Cursor use my keys?

You need a computer with Node.js 20 or later. In your terminal, run:

```
npm install -g https://{{host}}/download/keysquirrel.tgz
keysquirrel connect
```

Your browser opens. Unlock with your passkey and choose the keys for this computer. Back in the terminal, press Enter, and it's added to the agents you have. Then start a new conversation and say "run it with my blog key".

- **When a key is missing**, the agent asks for it. Your browser opens and says who wants it and what for, and one touch hands it over. If you don't have one yet, save it right there.
- **When a project reads a `.env` file**, let the agent fill it in, or run `keysquirrel fill --use blog` yourself. It makes sure the file stays out of Git. When you replace the key in KeySquirrel, the file is updated the next time you use an agent or the tool.
- **When an MCP server's settings ask for a key**, make its command `keysquirrel run --use blog -- the original command`, and the key doesn't have to be written there.
- **Any other agent** that supports MCP works too. `keysquirrel agents` shows what to add.

Agents that run in the cloud, such as Claude Code in the browser, can't reach your computer. Use their own settings for secrets.

### What can an agent do with a key?

Everything the key allows, spending money included. So give it keys with a limit and only the permissions it needs, set at the platform. It can also read the key itself. KeySquirrel keeps keys out of the conversation and hides them in what commands print, but it can't stop a program that means to leak one.

To take keys back, open "Agents and terminal" in Settings and choose Change or Disconnect. They're deleted there the next time that computer uses them online. If you've lost the computer, replace those keys at their platforms too.

### How do the free and lifetime versions differ?

The free version holds up to 20 keys and has every feature. The lifetime version has no limit, is paid for once, and unlocks the website, the extension and the iPhone app together. When the free version is full, you can still see, copy and edit what you have. You just can't add more, and deleting one you don't need makes room.

### How do I buy the lifetime version?

Open KeySquirrel on your iPhone and go to Settings, Lifetime. You can't pay on the website or in the extension for now.

### I've bought it, but the website or extension still says free

Check that the same vault is open on your iPhone, then press "I've bought it" again. If you changed phones or reinstalled the app, choose "Restore purchase" under Lifetime on your iPhone. One purchase works with one vault.

### How do I get a refund?

Apple handles it at [reportaproblem.apple.com](https://reportaproblem.apple.com). You go back to the free version, and every key you saved is still there.

### How do I export?

Choose "Export encrypted backup" in Settings. Opening it takes your recovery code. You can also copy a single key, or copy it as an environment variable.

### How do I delete my account and all data?

Choose "Delete vault" in Settings and confirm with your passkey. It's removed from the server and this device, and can't be brought back.
