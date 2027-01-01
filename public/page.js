// Chooses one of the two languages a page holds. Without it both are shown.
(() => {
  const root = document.documentElement;
  const saved = () => {
    try {
      return localStorage.getItem("ks:lang");
    } catch {
      return null;
    }
  };
  const asked = location.pathname.match(/^\/(zh|en)$/)?.[1] ?? new URLSearchParams(location.search).get("lang");
  const show = (lang) => {
    root.dataset.lang = lang;
    root.lang = lang === "zh" ? "zh-CN" : "en";
  };
  show([asked, saved()].find((l) => l === "zh" || l === "en") ?? (navigator.language.toLowerCase().startsWith("zh") ? "zh" : "en"));
  addEventListener("DOMContentLoaded", () => {
    const title = () => (document.title = `${document.querySelector(`article:lang(${root.lang}) h1`).textContent} | KeySquirrel`);
    const button = document.getElementById("lang");
    // The landing page brings its own.
    if (!button) return;
    button.hidden = false;
    button.addEventListener("click", () => {
      show(root.dataset.lang === "zh" ? "en" : "zh");
      localStorage.setItem("ks:lang", root.dataset.lang);
      history.replaceState(null, "", location.pathname);
      title();
    });
    title();
  });
})();
