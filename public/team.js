// Sends the team waitlist form on /team. The page's CSP allows no form posts, so this does it with fetch.
addEventListener("DOMContentLoaded", () => {
  for (const form of document.querySelectorAll("form.waitlist")) {
    const zh = form.dataset.lang === "zh";
    const status = form.querySelector(".status");
    const button = form.querySelector("button");
    const say = (text) => (status.textContent = text);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      if (!form.elements.email.checkValidity() || !data.email) return say(zh ? "请填写一个有效的邮箱。" : "Please enter a valid email.");
      button.disabled = true;
      say(zh ? "正在提交…" : "Sending…");
      try {
        const res = await fetch("/api/waitlist", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: data.email, size: data.size, today: data.today, lang: zh ? "zh" : "en" }),
        });
        if (res.ok) {
          form.reset();
          return say(zh ? "收到了，开放时我们写信给你。" : "Thanks. We'll write when it opens.");
        }
        const { error } = await res.json().catch(() => ({}));
        say(
          error === "bad-email"
            ? zh ? "这个邮箱看起来不对，再检查一下？" : "That email doesn't look right. Check it again?"
            : error === "slow-down"
              ? zh ? "提交太频繁了，过一分钟再试。" : "Too many tries. Wait a minute and try again."
              : zh ? "没能提交，稍后再试。" : "Couldn't send it. Try again later.",
        );
      } catch {
        say(zh ? "连不上服务器，检查网络后再试。" : "Couldn't reach the server. Check your connection and try again.");
      } finally {
        button.disabled = false;
      }
    });
  }
});
