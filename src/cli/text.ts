/** What the terminal tool says. Errors tell what to do next, because an agent may be the one reading them. */
const zh = {
  help: (site: string) => `KeySquirrel：让 agent 和终端里的程序用上你存的 key

  keysquirrel connect                     连接这台电脑，在浏览器里选可以用哪几把 key
  keysquirrel agents                      接到 Claude Code、Codex 和 Cursor 上，它们要用 key 时会自己来拿
  keysquirrel disconnect                  断开这台电脑，删掉存在这里的 key

  keysquirrel list                        看这台电脑能用哪些 key，不显示内容
  keysquirrel run --use 博客 -- npm test   带着这把 key 运行一个命令，按用途、平台、标签或后四位找
  keysquirrel run -- npm test             带着全部能用的 key 运行
  keysquirrel fill --use 博客              填进这个文件夹的 .env，以后换了 key 会自动更新
  keysquirrel ask Firecrawl               要一把还没给这台电脑的 key

  key 在代码里叫别的名字时，在 --use 后面加上 --as 名字。
  run 的输出传给别的程序时，里面的 key 会被遮住。要原样输出，加上 --show。

改选哪些 key，或者远程断开这台电脑：${site}/app 的设置`,
  comma: "、",
  terminal: "终端",
  opening: "已经在浏览器里打开 KeySquirrel。选好 key，再回到这里。",
  open_here: "浏览器没有打开的话，用这台电脑打开这个网址：",
  timeout: "等了 10 分钟没有结果。准备好了再运行一次 keysquirrel connect。",
  page_title: "连接好了",
  page_body: "可以关掉这个页面，回到终端。",
  page_bad: "这个链接已经用过或者不完整。请回到终端，再运行一次 keysquirrel connect。",
  connected: (n: number) => `连接好了，这台电脑可以用 ${n} 把 key。`,
  connected_later: "连接好了，不过现在连不上 KeySquirrel，还没取到 key。下次用的时候会再取一次。",
  stored: (path: string) => `它们加密存在 ${path}，钥匙也在同一个文件里：在这台电脑上用你的账号运行的程序都能读到。`,
  not_connected: "这台电脑还没有连接。请先运行 keysquirrel connect。",
  was_disconnected: "这台电脑已经被断开，存在这里的 key 也删掉了。要再用，运行 keysquirrel connect。",
  offline_empty: "现在连不上 KeySquirrel，这台电脑上也还没有存过 key。请检查网络后再试。",
  offline_first: "浏览器里已经连接好了，但这个终端连不上 KeySquirrel，还没取到 key。请检查网络后再运行 keysquirrel list。如果要经过代理才能上网，先设置 HTTPS_PROXY。",
  offline: "连不上 KeySquirrel，用的是上次存在这台电脑上的 key。",
  damaged: "存在这台电脑上的内容打不开了。请运行 keysquirrel connect 重新连接。",
  none: (site: string) => `还没有给这台电脑任何 key。到 ${site}/app 的设置里选。`,
  no_match: (q: string) => `没有找到“${q}”。这台电脑能用的是：`,
  many: (q: string) => `“${q}”找到不止一把，请说得更具体：`,
  held: (program: string, names: string) => `没有把 ${names} 交给 ${program}，否则它会改用这把 key 计费。确实要用的话，加上 --use。`,
  not_found: (cmd: string) => `找不到命令 ${cmd}。`,
  disconnected: "已断开，存在这台电脑上的 key 删掉了。",
  disconnected_here: (site: string) => `存在这台电脑上的 key 删掉了，但是现在连不上 KeySquirrel。请到 ${site}/app 的设置里再断开一次。`,
  unknown: (cmd: string) => `没有 ${cmd} 这个命令。`,
  timeout_ask: "等了 10 分钟没有结果。需要的话再要一次。",
  offline_ask: "现在连不上 KeySquirrel，没法要新的 key。请检查网络后再试。",
  ask_more: "要用别的 key，运行 keysquirrel ask 加上平台的名字。",
  only_by_name: "同名的有几把，用它要加 --use",
  usage: "写法不对。看看 keysquirrel --help 里的例子。",
  unknown_flag: (flag: string) => `没有 ${flag} 这个选项。看看 keysquirrel --help。`,
  bad_name: (name: string) => `“${name}”不能当变量名。`,
  env_done: (path: string, names: string) => `已经填进 ${path}：${names}。以后在 KeySquirrel 里换了 key，这里会跟着更新。`,
  env_ignored: "也把它加进了 .gitignore，不会被提交到 Git。",
  env_not: (name: string) => `“${name}”不像是放 key 的文件。可以填的有 .env、.env.local、.dev.vars 这一类。`,
  env_no_folder: (path: string) => `没有 ${path} 这个文件夹。`,
  env_tracked: (name: string) => `${name} 在 Git 里，填进去会把 key 提交上去，所以没有填。先运行 git rm --cached ${name}，并确认 .gitignore 里有它。`,
  env_taken: (file: string, name: string) => `${file} 里的 ${name} 已经有内容，而且不是 KeySquirrel 填的，可能是唯一的一份，所以没有动它。确定不要了，加上 --replace，或者先删掉那一行。`,
  agents_ask: (names: string) => `接到 ${names} 上吗？以后它们要用 key 时会自己来拿，缺的会问你。(Y/n) `,
  agents_done: (names: string) => `接好了：${names}。新开一个对话就能用，直接说“用我博客那把 key 跑一下”。`,
  agents_failed: (names: string) => `没能改 ${names} 的设置。请把下面这段加进它的 MCP 设置：`,
  agents_other: "别的 agent 支持 MCP 的话，把下面这段加进它的设置：",
  agents_later: "想让 agent 自己来拿 key，运行 keysquirrel agents。",
};

const en: typeof zh = {
  help: (site) => `KeySquirrel: lets agents and programs in your terminal use the keys you saved

  keysquirrel connect                     connect this computer and choose its keys in the browser
  keysquirrel agents                      add it to Claude Code, Codex and Cursor, so they get the keys they need
  keysquirrel disconnect                  disconnect this computer and delete the keys kept here

  keysquirrel list                        show which keys this computer may use, never their values
  keysquirrel run --use blog -- npm test  run a command with a key, found by purpose, platform, tag or last four
  keysquirrel run -- npm test             run it with every key this computer may use
  keysquirrel fill --use blog             put it in this folder's .env, and keep it up to date there
  keysquirrel ask Firecrawl               ask for a key this computer doesn't have yet

  If your code calls the key something else, add --as NAME after --use.
  When run's output goes to another program, keys in it are hidden. Add --show to leave them in.

To change this computer's keys, or disconnect it from elsewhere: Settings at ${site}/app`,
  comma: ", ",
  terminal: "Your terminal",
  opening: "KeySquirrel is open in your browser. Choose the keys, then come back here.",
  open_here: "If no browser opened, open this address on this computer:",
  timeout: "Nothing happened for 10 minutes. Run keysquirrel connect again when you're ready.",
  page_title: "Connected",
  page_body: "You can close this page and go back to your terminal.",
  page_bad: "This link has been used or is incomplete. Go back to your terminal and run keysquirrel connect again.",
  connected: (n) => `Connected. This computer may use ${n} ${n === 1 ? "key" : "keys"}.`,
  connected_later: "Connected, but KeySquirrel can't be reached right now. The keys will be fetched the next time you use them.",
  stored: (path) => `They're encrypted in ${path}, next to what opens them: any program running as you on this computer can read them.`,
  not_connected: "This computer isn't connected yet. Run keysquirrel connect first.",
  was_disconnected: "This computer was disconnected, and the keys kept here are deleted. To use it again, run keysquirrel connect.",
  offline_empty: "KeySquirrel can't be reached, and no keys have been kept on this computer yet. Check your network and try again.",
  offline_first: "Connected in the browser, but this terminal can't reach KeySquirrel, so it has no keys yet. Check your network and run keysquirrel list. If you need a proxy to get online, set HTTPS_PROXY first.",
  offline: "KeySquirrel can't be reached. Using the keys last kept on this computer.",
  damaged: "What's kept on this computer can't be opened. Run keysquirrel connect to connect again.",
  none: (site) => `This computer hasn't been given any keys. Choose some in Settings at ${site}/app.`,
  no_match: (q) => `Nothing matches "${q}". This computer may use:`,
  many: (q) => `More than one key matches "${q}". Be more specific:`,
  held: (program, names) => `${names} wasn't given to ${program}, which would otherwise bill that key. Add --use if that's what you want.`,
  not_found: (cmd) => `Command not found: ${cmd}`,
  disconnected: "Disconnected. The keys kept on this computer are deleted.",
  disconnected_here: (site) => `The keys kept on this computer are deleted, but KeySquirrel can't be reached. Disconnect it once more in Settings at ${site}/app.`,
  unknown: (cmd) => `There is no command called ${cmd}.`,
  timeout_ask: "Nothing happened for 10 minutes. Ask again if it's still needed.",
  offline_ask: "KeySquirrel can't be reached, so there's no way to ask for another key. Check your network and try again.",
  ask_more: "For another key, run keysquirrel ask with the platform's name.",
  only_by_name: "one of several with this name, needs --use",
  usage: "That isn't how it's written. See the examples in keysquirrel --help.",
  unknown_flag: (flag) => `There is no option ${flag}. See keysquirrel --help.`,
  bad_name: (name) => `"${name}" can't be the name of a variable.`,
  env_done: (path, names) => `Filled in ${path}: ${names}. When you replace a key in KeySquirrel, it's updated here too.`,
  env_ignored: "Also added it to .gitignore, so it won't be committed.",
  env_not: (name) => `"${name}" doesn't look like a file for keys. Files such as .env, .env.local and .dev.vars are.`,
  env_no_folder: (path) => `There is no folder ${path}.`,
  env_tracked: (name) => `${name} is tracked by Git, and the key would be committed with it, so nothing was filled in. Run git rm --cached ${name} first, and make sure it's in .gitignore.`,
  env_taken: (file, name) => `${name} in ${file} already has a value that KeySquirrel didn't put there. It may be the only copy, so nothing was changed. If you don't need it, add --replace or delete that line.`,
  agents_ask: (names) => `Add it to ${names}? They'll get the keys they need by themselves, and ask you for the ones they don't have. (Y/n) `,
  agents_done: (names) => `Added to ${names}. Start a new conversation and say "run it with my blog key".`,
  agents_failed: (names) => `The settings of ${names} couldn't be changed. Please add this to its MCP settings:`,
  agents_other: "For any other agent that supports MCP, add this to its settings:",
  agents_later: "To let your agents get keys by themselves, run keysquirrel agents.",
};

export type Text = typeof zh;
export const text = (lang: "zh" | "en"): Text => (lang === "zh" ? zh : en);
