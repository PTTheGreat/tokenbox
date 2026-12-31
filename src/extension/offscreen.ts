// The only page that can touch the clipboard once the popup has closed. It clears it and nothing else.
chrome.runtime.onMessage.addListener((msg: { target?: string }, sender, reply) => {
  if (sender.id !== chrome.runtime.id || msg.target !== "offscreen") return;
  const t = document.getElementById("t") as HTMLTextAreaElement;
  // An empty copy is ignored, so leave a space.
  t.value = " ";
  t.select();
  document.execCommand("copy");
  reply(true);
});
