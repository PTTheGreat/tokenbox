# Privacy policy

Last updated: 1 January 2027

KeySquirrel is run by {{operator}}. It consists of the website {{host}}, a browser extension, a terminal tool and an iOS app, and this policy covers all of them.

## In one line

What you save is encrypted on your device before it's uploaded. We can't see it or open it. There are no ads and no analytics, and no data is sold.

## What the server holds

| What | What for |
| --- | --- |
| Encrypted records: keys, names, platforms, tags, notes and settings. We can tell how many there are and roughly how big, not what's in them | Syncing between your devices |
| A random account number and when it was created. We don't ask for an email, name or phone number | Telling vaults apart |
| Each passkey's public key, who provides it (such as "Apple Passwords"), when it was added and last used | Signing you in, and listing them in Settings |
| A check value for your recovery code. It can't open the vault or reveal the code | Verifying the recovery code |
| A check value for your session, which expires 30 days after your passkey was last checked | Keeping you signed in |
| For each computer connected with the terminal tool: the keys you gave it, encrypted, a check value for its credential, and when it was connected and last used. We can't see what the computer is called or which keys it has | Letting agents and programs on that computer use the keys you chose |
| If you bought the lifetime version: where (Apple), a check value of the transaction number, when it was registered, and when it was refunded if it was | Unlocking the website, the extension and the iPhone app |

The secret your passkey produces and the recovery code itself are never sent to the server. That's why we can't decrypt your data, and can't reset it for you either.

## What passes through and isn't kept

- **Your network (IP) address**, which every website receives. We use it to limit how often someone can try to sign in, and don't write it to the database.
- **The domain of the site you're on.** When you open the vault from the extension's card on a web page, your browser includes that site's domain (such as openrouter.ai) in the sign-in message. The server checks it and drops it. We keep no record of where you've been.
- **Error records.** When something fails on the server, it notes which endpoint and which error. These are deleted automatically after a few days and contain none of your data.

## What the browser extension reads

Once installed, the extension first explains what it reads. Until you agree, it runs on no web page. After that it runs on the platforms it knows and on sites you add yourself, for two purposes only: offering to save a key you've just copied, and filling a field that asks for one. To do that it reads:

- text you copy, the words next to the button or in the dialog, and the page's title and address, to tell whether it's a key, which platform it's from and what it's called;
- the label of a field you click, to tell whether it asks for a key;
- the name you give a key on the platform's own page, to fill in the card for you.

All of this is decided on your computer. Page content isn't sent to us or to anyone else. Anything that isn't a key is dropped at once. A key you copied but didn't save stays in memory only and is cleared after about ten minutes. Only when you press Save are the key, its name and the address it came from encrypted and put in your vault.

If you right-click on a page and choose "Save to KeySquirrel" or "Fill from KeySquirrel", the extension runs on that page until you leave it.

You can turn this off in the extension's settings at any time, or take back its access to sites in your browser.

KeySquirrel's use of this information complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements: it's used only for the features above, not passed on, not used for advertising, and not read by people.

## What the terminal tool reads

Only its own file, the `.env` files that you or your agent ask it to fill in (and the `.gitignore` next to them), and the settings of the agents you add it to. What an agent says a key is for is shown in your browser and isn't sent to us. What an agent or program does with a key once it has it is up to its own policy.

## What the website and the iOS app read

They read the clipboard only when you press Paste or paste something yourself. On iOS, a key you copy stays on this device (it isn't shared through Universal Clipboard) and is cleared after the time set in Settings. Face ID and Touch ID are checked by the system, and the app never receives them.

## What stays on your device

An encrypted copy of the vault, so it opens offline; your language; and when each key was last used. That last one never leaves the device and only sorts the list.

If you install the terminal tool on a computer and connect it, there's one more file there, with an encrypted copy of the keys you gave it and what opens them. Any program running as you on that computer can read it. When you let it fill in a `.env` file, the keys are in that file as plain text, as if you'd typed them. After you disconnect the computer, the tool deletes its file, and the keys it put in `.env` files, the next time it runs with a network.

## Buying the lifetime version

The free version holds up to 20 keys. The lifetime version is bought in the iPhone app, and Apple takes the payment. We don't receive your name, email, card number or billing address.

After you pay, the app sends our server the receipt Apple signed. It contains the transaction number, what was bought, the price and the region. The server checks it, drops it, and keeps only what the table above lists. If you get a refund, Apple tells our server.

Your device counts your keys itself. Nothing extra is reported for that.

## Who else handles the data

[Cloudflare](https://www.cloudflare.com/privacypolicy/) provides the servers and the database. It stores and transmits the above on our behalf, possibly outside your country. Nobody else receives it. If the law required us to hand over data, we could only hand over what's listed here, and the records would still be encrypted.

## Keeping and deleting

Data is kept until you delete it. Choose "Delete vault" in Settings and it's removed from the server right away, and from Cloudflare's database backups within 30 days. There is one exception: for a purchase that was refunded, a check value of its transaction number and the date of the refund stay, no longer tied to any vault, so that the same receipt can't be used again. Uninstalling the app or the extension alone doesn't delete what's on the server.

You can also view, change and export everything in Settings at any time. We don't know which vault belongs to whom, so we can't look one up or delete one by name or email.

## Children

KeySquirrel is a tool for developers and isn't meant for children under 14.

## Changes

If this policy changes, this page and the date above change with it. If the extension ever needs to read more, it will say so in the extension and ask again.

## Contact

{{contact}}
