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

### Will the address change?

{{host}} is the address for the trial. A permanent one will follow. Passkeys belong to an address, so after the move you may need your recovery code once to add a new passkey. Keep that code safe. Your saved keys aren't affected.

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

### How do I export?

Choose "Export encrypted backup" in Settings. Opening it takes your recovery code. You can also copy a single key, or copy it as an environment variable.

### How do I delete my account and all data?

Choose "Delete vault" in Settings and confirm with your passkey. It's removed from the server and this device, and can't be brought back.
