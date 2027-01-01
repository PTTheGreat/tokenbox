# How your keys are protected

KeySquirrel is built around one goal: only you can open your keys, and we can't. This page explains in plain words how that works, what we know, and what it can't protect you from.

## What happens to a key

{{journey}}

1. **It's scrambled on your device.** The moment you press Save, the key is encrypted on your phone or computer, along with its name, platform, tags and notes.
2. **Only the scrambled version leaves.** That's all the server ever receives, stores and passes on to your other devices.
3. **It's unscrambled on your device.** When you touch the sensor, your passkey works out the secret that decrypts it, right there. That secret is never sent to the server.

The encryption is AES-256. No publicly known method can break it.

## Who can open it

| Who | Can they? |
| --- | --- |
| You, with your passkey | Yes. Your fingerprint, face or device password is enough |
| You, with your recovery code | Yes. It's the spare key you get at the start, shown once |
| Us | No. We have no copy and can't reset it for you |
| Someone who steals the server's data | No. They'd get the same scrambled text, and there's no master password to guess |
| Someone who finds your device | Not while the vault is locked, unless they can also pass the device's fingerprint, face or password check. It locks after 10 idle minutes |

## What we know

- How many records you have, roughly how big they are, and when you sync.
- Who provides each passkey (such as "Apple Passwords"), and when it was added and used.
- Your network address. We use it to stop repeated sign-in attempts, and don't store it.
- The domain of a site, when you open the vault from the extension's card on it. Some sign-ins are checked against it, and then it's dropped.

We **don't know** which keys you keep, which platforms they're from, what you called them or what they're for. We don't have your email, name or phone number either, because we never ask.

## What it can't protect you from

No tool protects against everything. In these cases KeySquirrel can't help:

- **Malware on your device.** While the vault is open, a program that controls your device can see what's in it.
- **Someone else has your recovery code.** It opens everything, so look after it like cash.
- **Someone takes over our website.** The web version is sent to you by our site each time, and whoever controls the site could swap in a version that steals keys. Every web-based password manager has this risk. The code of the extension and the terminal tool is fixed once it's installed, so the risk is smaller there.
- **Keys you've used.** Once you fill a key into a site, that site has it.
- **Keys you've given to agents.** Programs running as you on a computer, agents included, can read the keys you chose for it. They can't reach the others. Set a spending limit at the platform for keys you give them.
- **Losing both your passkey and your recovery code.** Then nobody can open the vault, including us.

## What you can do

- Write the recovery code down and keep it away from your devices.
- Export an encrypted backup from Settings now and then.
- If you lose a device, remove its passkey in Settings on another one, disconnect it if it was connected for agents, then replace the keys that matter with their platforms.

## Why believe any of this

- **You know who is behind it.** KeySquirrel is made and run by {{operator}}.
- **The code is public.** The website, the extension and the server are all on [GitHub](https://github.com/PTTheGreat/tokenbox) for anyone to check.
- **Every release is checked first.** Automated tests save keys, sync, go offline and recover in real Chrome, then search everything that was sent or stored to confirm no readable key is in it.
- **You can look for yourself.** Open the Network tab in your browser's developer tools and save a key. The key and its name go out as scrambled text.

**Not done yet:** no independent security firm has audited KeySquirrel.

If you're technical, the [detailed version](/security-details) covers the algorithms, the data format and each test.

## Found a problem?

Please [tell us privately](https://github.com/PTTheGreat/tokenbox/security/advisories/new) first, so we can fix it before anyone uses it.
