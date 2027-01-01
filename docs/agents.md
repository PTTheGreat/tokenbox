# Keys for agents and other programs in the terminal

Saving a key is one half. The other is getting it to where it's used, and today that's mostly a coding agent saying "put your key in .env" and a person going to look for it. Here the agent asks KeySquirrel instead, and the person answers with a touch.

A person gives some of their keys to a computer. Programs there get them in one of two ways:

- `keysquirrel run` starts a program with keys in its environment, under the usual names such as `OPENAI_API_KEY`.
- `keysquirrel fill` puts them into a project's `.env` file, and keeps them up to date there.

Both work with anything. The program sees the key itself. That was a choice: almost everything can use a key that way, and almost nothing can use one it isn't allowed to see. So the line is drawn at which keys a computer gets, not at what its programs do with them.

## Compared with 1Password

1Password does this well for teams, and some of it is the same here: keys in the environment of one process, no key in an MCP answer, approval by the person. What's different comes from being about API keys and nothing else:

| | 1Password | KeySquirrel |
|---|---|---|
| Before a project can use a key | Create an Environment for it and add variables | Nothing. The key already knows its variable name |
| A key that's missing | The person adds it to the Environment first | The agent asks, and it can be chosen or saved on the spot |
| What a terminal can reach | An approved session of its CLI reaches the account | The keys chosen for this computer |
| `.env` files | Mounted, never on the disk. Mac and Linux | Written in plain text, kept out of Git, updated and cleared. Any system |
| Needs | Its desktop app | A browser |

The `.env` row is the one where 1Password is safer. A mount needs a program that's always running, and some tools don't get along with it.

## The pieces

| | |
|---|---|
| `src/cli/` | The tool, and the MCP server in it (`mcp.ts`). One file without dependencies, packed as an npm package by `scripts/site.ts` and served from the site at `/download/keysquirrel.tgz`, always the same version as the site. Node.js 20 or later |
| `src/core/computers.ts` | What the vault's side does: connecting, sealing the keys for a computer, replacing them when something changes |
| `src/ui/Agents.tsx` | The choice of keys, and the list of computers in Settings |
| `worker/computers.ts`, `migrations/0004_computers.sql` | What the server keeps |

## Connecting

1. `keysquirrel connect` makes a key pair for this one occasion, listens on a free port of `127.0.0.1`, and opens `/app#connect=…` with its public key, the port, a random state and the computer's name. What follows the `#` isn't sent to the server, and the page takes it out of the address at once.
2. The person opens the vault with their passkey and chooses keys. Nothing is chosen beforehand.
3. The browser makes a random 256-bit key and a random token for the computer. It encrypts the chosen keys under that key and uploads them with the token's SHA-256.
4. It encrypts the key and token for the tool's public key (ECDH P-256, HKDF-SHA-256, AES-256-GCM) and goes to `http://127.0.0.1:<port>/connected?answer=…`. Only the program that started this can open the answer, so a link sent by someone else gains them nothing: their program isn't listening on your computer. The browser's history has only ciphertext.
5. The tool checks the state, and stores the key and token.

## When an agent needs one more

`keysquirrel agents` adds the tool to Claude Code, Codex and Cursor as an MCP server (`keysquirrel mcp`), which each of them starts by itself. It isn't one of the agent's own commands, so a sandbox around those doesn't keep it from opening a browser or using the network. It has three tools, and none of them returns a key's value:

| | |
|---|---|
| `list_keys` | What this computer may use: purpose, platform, tags, variable names, last four characters. And how to use them |
| `request_key` | Asks the person. `what` and `why` are the agent's own words, and the page shows them as such |
| `fill_env_file` | The same as `keysquirrel fill` |

`request_key` opens `/app#connect=…` with the computer's id and the question. The person unlocks with their passkey, finds the likeliest key already picked, and allows it, or saves a new one there and then. The browser adds it to the computer's set. The tool notices within two seconds and the agent goes on. If the computer isn't connected yet, the same page connects it, with that one key.

An agent's tool call can't wait forever, so after 45 seconds the answer is "not yet". Asking again with the same words goes on waiting, without opening another page.

## Afterwards

- The chosen keys, and the key that seals them for the computer, are also in an encrypted record of the vault. So any device with the vault open notices when a chosen key has changed, been archived or deleted, seals the new set and uploads it. The iOS app doesn't yet: a change made there arrives once the website or the extension has been opened.
- Before each use the tool asks the server for the latest set, unless it did so in the last 30 seconds. After 3 seconds without an answer it uses the set it has, and says so.
- Revisions only go up, and id and revision are authenticated with the ciphertext. The server can't make up a set, mix two, or go back to an older one than the computer has seen. It could withhold a newer one.
- When the computer is disconnected, the server forgets its row. The tool is told so on its next use and deletes its file. A computer that never goes online again keeps the file, so **after losing one, replace its keys at their platforms**.

## What's on the computer

One file that only the person's account may read (mode 0600), with the token, the key and the encrypted set:

- macOS: `~/Library/Application Support/KeySquirrel/computer.json`
- Linux: `$XDG_STATE_HOME/keysquirrel/computer.json`, or `~/.local/state/keysquirrel/computer.json`
- Windows: `%LOCALAPPDATA%\KeySquirrel\computer.json`

The encryption there keeps keys out of a search through the disk, and no more: what opens them is in the same file. Any program that runs as that person can read them, which is exactly what they're asked to agree to.

`keysquirrel disconnect` deletes it, and takes the tool out of the agents' settings again.

## `run`

- Without `--use`, a program gets every key the computer has. Where several share a variable name, the favorite wins, then the newest. `--use` finds keys by purpose, platform, tag or last four characters, and gives only those.
- `claude` isn't given `ANTHROPIC_API_KEY`, nor `codex` its `CODEX_API_KEY`, unless it's asked for with `--use`: they would stop using the person's subscription and bill the key instead. The tool says when it holds one back.
- Names that change how programs run, such as `PATH`, `NODE_OPTIONS` and `LD_PRELOAD`, are never set.
- When its output goes to another program, such as an agent, keys in it are replaced by `[OPENAI_API_KEY]`. That keeps them out of conversations and logs by accident, and `--show` turns it off. In the person's own terminal nothing is changed.
- `--as NAME` after a `--use` is for code that calls the key something else.
- `list` shows purposes, variable names and the last four characters.

## `fill`

- Only files meant for keys: `.env`, `.env.local`, `.dev.vars` and the like, and no `.env.example`.
- Not if Git tracks the file. If Git doesn't ignore it yet, it goes into `.gitignore` first.
- A value that's there and isn't a placeholder may be the only copy of a key, so it stays, unless the tool wrote it or `--replace` is given.
- The tool remembers where it put which key. When the key is replaced in the vault, so is the line, the next time the tool or an agent runs. When the key is taken back or the computer disconnected, the line is emptied. A line someone has edited since is theirs.

## What the server knows

How many computers an account has connected, when each was connected and last used (to the hour), and roughly how large its set of keys is. Not the computer's name, and not which keys it has: both are in encrypted records.

## Checks

`tests/computers.test.ts` and `tests/computers-server.test.ts` cover sealing, forged and replayed answers, and who may ask for what. `tests/cli.test.ts` covers hiding keys in output and the agents' settings. `tests/e2e-agents.mjs` installs the tool from the site and goes through all of it with a real browser, a real Git repository and a simulated agent.

Not tested: Windows.
