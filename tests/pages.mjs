/**
 * Stand-ins for the sites where keys are made and used, served on their real addresses so the
 * extension treats them like the real thing. Each copies one habit those sites have that can break
 * an extension. The keys are made up.
 */
const mixed = "Rk9vTm2xLb7QwZ4sYpC8nHd3JfGe6KuA1oXi5MtEr0VqWzSjBaNlPhDyUgOcIvT";
const hex = "9f3a17c04be28d56e1b70c5d2a4f8e93".repeat(4);

export const KEYS = {
  openrouter: `sk-or-v1-${hex.slice(0, 60)}c41e`,
  openrouter2: `sk-or-v1-${hex.slice(7, 67)}77d0`,
  firecrawl: `fc-${hex.slice(3, 31)}41be`,
  openhub: `${mixed.slice(4, 44)}8Kp2`,
  awsId: "AKIAIOSFODNN7EXAMPLE",
  awsSecret: `${mixed.slice(10, 46)}pL9z`,
};

const STYLE = `
  :root{font:15px/1.5 "Geist Variable","PingFang SC","Noto Sans SC",system-ui,sans-serif;color:#1c2024;background:#fff}
  *{box-sizing:border-box} body{margin:0} h1{font-size:24px;margin:0 0 6px} p{margin:0;color:#60646c}
  .top{display:flex;align-items:center;gap:12px;height:58px;padding:0 28px;border-bottom:1px solid #e6e8eb;font-weight:600}
  .top small{margin-left:auto;font-weight:400;color:#8b8d98} .dot{width:22px;height:22px;border-radius:7px;background:var(--c)}
  main{max-width:860px;padding:44px 28px} table{width:100%;margin-top:26px;border-collapse:collapse} td,th{padding:13px 8px;text-align:left;border-bottom:1px solid #e6e8eb;font-weight:400} th{color:#60646c;font-size:13.5px}
  button{font:inherit;font-weight:500;height:38px;padding:0 16px;border:1px solid #d5d9de;border-radius:8px;background:#fff;color:inherit;cursor:pointer} button.go{background:var(--c);border-color:var(--c);color:#fff}
  input,textarea{font:inherit;width:100%;height:40px;padding:8px 12px;border:1px solid #d5d9de;border-radius:8px;background:#fff;color:inherit} textarea{height:40px;resize:none;white-space:nowrap;overflow:hidden} label{display:block;margin:0 0 6px;font-size:14px;font-weight:500}
  :is(input,textarea):focus{outline:2px solid var(--c);outline-offset:-1px}
  .shade{position:fixed;inset:0;display:grid;place-items:center;background:#0006} .box{width:480px;padding:26px;border-radius:14px;background:#fff;box-shadow:0 24px 60px #0004} .box h2{margin:0 0 6px;font-size:19px} .box footer{display:flex;justify-content:flex-end;gap:10px;margin-top:22px}
  .key{display:flex;gap:8px;margin-top:16px} .key code{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:9px 12px;border-radius:8px;background:#f3f4f6;font-size:13px} [hidden]{display:none!important}
  .drawer{position:fixed;inset:0 0 0 auto;width:660px;padding:30px;background:#fff;box-shadow:-20px 0 60px #0003} .pair{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:26px 0}
`;
const top = (name) => `<div class="top"><span class="dot"></span>${name}<small>模拟页面，key 都是假的</small></div>`;
const page = (title, color, body, script = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>${STYLE}:root{--c:${color}}</style></head><body>${body}<script>const $=(s)=>document.querySelector(s);${script}</script></body></html>`;

/** Keeps the cursor inside its dialog, the way Radix and most component libraries do. */
const TRAP = `
  let last; const box=$(".box");
  document.addEventListener("focusin",(e)=>{ if($(".shade").hidden) return; box.contains(e.target) ? last=e.target : last?.focus(); });
  document.addEventListener("focusout",(e)=>{ if(!$(".shade").hidden && e.relatedTarget && !box.contains(e.relatedTarget)) last?.focus(); });
  document.addEventListener("pointerdown",(e)=>{ if(!$(".shade").hidden && !box.contains(e.target)) $(".shade").hidden=true; });
`;

/** Notices changes the way React does: only through the prototype's setter, followed by an input event. */
const CONTROLLED = `
  window.state={};
  for(const el of document.querySelectorAll("[data-state]")){
    const real=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value"); let seen="";
    Object.defineProperty(el,"value",{configurable:true,get(){return real.get.call(this)},set(v){seen=v;real.set.call(this,v)}});
    el.addEventListener("input",()=>{const v=real.get.call(el); if(v!==seen){seen=v;state[el.dataset.state]=v;} real.set.call(el,state[el.dataset.state]??"");});
  }
`;

const PAGES = {
  // A strict policy that allows no frames, and a dialog that fights for the cursor.
  "openrouter.ai": () =>
    page("API Keys | OpenRouter", "#6467f2", `${top("OpenRouter")}<main><h1>API Keys</h1><p>Manage your keys to access all models.</p><p style="margin-top:22px"><button class="go" id="new">Create</button></p><table><tr><th>Name</th><th>Key</th><th>Last used</th></tr><tr id="made" hidden><td></td><td><code>sk-or-v1-9f3...c41e</code></td><td>Never</td></tr></table></main>
      <div class="shade" hidden><div class="box" role="dialog" aria-modal="true"><div id="ask"><h2>Create API Key</h2><p style="margin-bottom:18px">Give it a name you'll recognise.</p><label for="name">Name</label><input id="name" placeholder='e.g. "Chatbot Key"'><footer><button id="no">Cancel</button><button class="go" id="create">Create</button></footer></div>
      <div id="show" hidden><h2>Your new key</h2><p>Please copy it now. You won't be able to see it again.</p><div class="key"><code></code><button id="copy">Copy</button></div><footer><button id="done">Done</button></footer></div></div></div>`,
      `${TRAP} let key=${JSON.stringify([KEYS.openrouter, KEYS.openrouter2])}, n=0;
      $("#new").onclick=()=>{$(".shade").hidden=false;$("#ask").hidden=false;$("#show").hidden=true;$("#name").value="";$("#name").focus()};
      $("#no").onclick=$("#done").onclick=()=>{$(".shade").hidden=true};
      $("#create").onclick=()=>{$("#ask").hidden=true;$("#show").hidden=false;$("#show code").textContent=key[n];$("#made").hidden=false;$("#made td").textContent=$("#name").value;$("#copy").textContent="Copy";$("#copy").focus()};
      $("#copy").onclick=async()=>{await navigator.clipboard.writeText(key[n++]);$("#copy").textContent="Copied"};`),

  // Copies the old way: select a read-only field, then execCommand.
  "www.firecrawl.dev": () =>
    page("API Keys - Firecrawl", "#fa5d19", `${top("Firecrawl")}<main><h1>API Keys</h1><p>Use this key to scrape and crawl.</p><div class="key" style="max-width:560px"><input id="k" readonly value="${KEYS.firecrawl}"><button class="go" id="copy">Copy</button></div></main>`,
      `$("#copy").onclick=()=>{$("#k").select();document.execCommand("copy");$("#copy").textContent="Copied"};`),

  // A platform nobody has heard of, with a key that has no recognisable format.
  "console.openhub.example": () =>
    page("API Keys · OpenHub", "#0a7d5c", `${top("OpenHub")}<main><h1>API Keys</h1><p>Create and manage access to your workspace.</p><div class="key" style="max-width:560px"><code id="k">${KEYS.openhub}</code><button class="go" id="copy" aria-label="Copy API key">Copy</button></div><p style="margin-top:26px">Project ID</p><div class="key" style="max-width:560px"><code>3f2a9b1c-7d4e-4f60-8a21-5c9e0b7d1f38</code><button id="pid" aria-label="Copy project ID">Copy</button></div></main>`,
      `$("#copy").onclick=()=>navigator.clipboard.write([new ClipboardItem({"text/plain":new Blob([$("#k").textContent],{type:"text/plain"})})]);$("#pid").onclick=()=>navigator.clipboard.writeText("3f2a9b1c-7d4e-4f60-8a21-5c9e0b7d1f38");`),

  // Two halves, copied one after the other, inside a frame.
  "us-east-1.console.aws.amazon.com": (url) =>
    url.pathname === "/frame"
      ? page("Create access key", "#ff9900", `<main><h1>Retrieve access keys</h1><p>This is the only time the secret access key can be viewed.</p><table><tr><th>Access key</th><th>Secret access key</th></tr><tr><td>${KEYS.awsId} <button id="id" aria-label="Copy access key">Copy</button></td><td>•••••••••••• <button id="secret" aria-label="Copy secret access key">Copy</button></td></tr></table></main>`,
          `$("#id").onclick=()=>navigator.clipboard.writeText("${KEYS.awsId}");$("#secret").onclick=()=>navigator.clipboard.writeText("${KEYS.awsSecret}");`)
      : page("IAM | Global", "#ff9900", `${top("AWS")}<iframe src="/frame" allow="clipboard-write" style="width:100%;height:420px;border:0"></iframe>`),

  // Everything outside the drawer ignores the mouse, and the fields are controlled.
  "vercel.com": () =>
    page("Environment Variables – Vercel", "#000", `<div style="pointer-events:none">${top("Vercel")}<main><h1>Environment Variables</h1><p>Values are encrypted at rest.</p></main></div><div class="drawer" role="dialog" style="pointer-events:auto"><h1>Add Environment Variable</h1><p>blog · Production</p><div class="pair"><div><label>Key</label><input data-state="key" aria-label="environment variable key" placeholder="CLIENT_KEY..."></div><div><label>Value</label><textarea data-state="value" aria-label="secret value"></textarea></div></div><label for="note">Note</label><input id="note" placeholder="Optional"><p style="margin-top:24px"><button class="go" id="save">Save</button> <span id="said"></span></p></div>`,
      `${CONTROLLED} document.body.style.pointerEvents="none"; $("#save").onclick=()=>{$("#said").textContent=state.key&&state.value?"Saved "+state.key:"Nothing to save"};`),

  // Isolated so tightly that no other origin can be framed.
  "replicate.com": () => page("API tokens – Replicate", "#202020", `${top("Replicate")}<main><h1>API tokens</h1><div class="key"><code>r8_…</code><button id="copy">Copy</button></div></main>`, `$("#copy").onclick=()=>navigator.clipboard.writeText("r8_${mixed.slice(0, 37)}");`),
};

export async function servePages(ctx) {
  await ctx.route((url) => url.host in PAGES, (route) => {
    const url = new URL(route.request().url());
    if (route.request().resourceType() !== "document") return route.fulfill({ status: 204 });
    return route.fulfill({
      contentType: "text/html",
      headers: {
        ...(url.host === "openrouter.ai" ? { "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-src 'none'; require-trusted-types-for 'script'" } : {}),
        ...(url.host === "replicate.com" ? { "cross-origin-embedder-policy": "require-corp", "cross-origin-opener-policy": "same-origin" } : {}),
      },
      body: PAGES[url.host](url),
    });
  });
}
