// Offscreen document whose only job is to clear the clipboard after the popup has closed.
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.target !== "offscreen" || msg.type !== "clear-clipboard") return;
  const t = document.getElementById("t") as HTMLTextAreaElement;
  t.value = " ";
  t.select();
  document.execCommand("copy");
  t.value = "";
});
