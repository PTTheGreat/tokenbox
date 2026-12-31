/**
 * Known API-key formats. Detection runs locally on paste; nothing is sent anywhere.
 * Patterns are deliberately conservative: when a format is shared by several
 * providers (the bare "sk-" family), we return every candidate and let the user pick.
 */

export interface Provider {
  id: string;
  name: string;
  /** brand-ish colour for the monogram avatar */
  color: string;
  /** suggested environment variable name */
  env: string;
  /** where keys are managed / revoked (opened in a new tab, never fetched) */
  console?: string;
  /** default base URL for API calls, shown as a hint */
  baseUrl?: string;
  category: "ai" | "cloud" | "dev" | "payments" | "other";
}

export const PROVIDERS: Provider[] = [
  { id: "openai", name: "OpenAI", color: "#10a37f", env: "OPENAI_API_KEY", console: "https://platform.openai.com/api-keys", baseUrl: "https://api.openai.com/v1", category: "ai" },
  { id: "anthropic", name: "Anthropic", color: "#d97757", env: "ANTHROPIC_API_KEY", console: "https://console.anthropic.com/settings/keys", baseUrl: "https://api.anthropic.com", category: "ai" },
  { id: "google", name: "Google Gemini", color: "#4285f4", env: "GEMINI_API_KEY", console: "https://aistudio.google.com/apikey", baseUrl: "https://generativelanguage.googleapis.com", category: "ai" },
  { id: "deepseek", name: "DeepSeek", color: "#4d6bfe", env: "DEEPSEEK_API_KEY", console: "https://platform.deepseek.com/api_keys", baseUrl: "https://api.deepseek.com", category: "ai" },
  { id: "moonshot", name: "Moonshot · Kimi", color: "#16191e", env: "MOONSHOT_API_KEY", console: "https://platform.moonshot.cn/console/api-keys", baseUrl: "https://api.moonshot.cn/v1", category: "ai" },
  { id: "dashscope", name: "阿里云百炼 · 通义", color: "#ff6a00", env: "DASHSCOPE_API_KEY", console: "https://bailian.console.aliyun.com/?apiKey=1", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", category: "ai" },
  { id: "zhipu", name: "智谱 GLM", color: "#3859ff", env: "ZHIPUAI_API_KEY", console: "https://open.bigmodel.cn/usercenter/apikeys", baseUrl: "https://open.bigmodel.cn/api/paas/v4", category: "ai" },
  { id: "volcengine", name: "火山方舟 · 豆包", color: "#1664ff", env: "ARK_API_KEY", console: "https://console.volcengine.com/ark", baseUrl: "https://ark.cn-beijing.volces.com/api/v3", category: "ai" },
  { id: "siliconflow", name: "SiliconFlow", color: "#7c3aed", env: "SILICONFLOW_API_KEY", console: "https://cloud.siliconflow.cn/account/ak", baseUrl: "https://api.siliconflow.cn/v1", category: "ai" },
  { id: "openrouter", name: "OpenRouter", color: "#6467f2", env: "OPENROUTER_API_KEY", console: "https://openrouter.ai/settings/keys", baseUrl: "https://openrouter.ai/api/v1", category: "ai" },
  { id: "xai", name: "xAI Grok", color: "#111111", env: "XAI_API_KEY", console: "https://console.x.ai", baseUrl: "https://api.x.ai/v1", category: "ai" },
  { id: "groq", name: "Groq", color: "#f55036", env: "GROQ_API_KEY", console: "https://console.groq.com/keys", baseUrl: "https://api.groq.com/openai/v1", category: "ai" },
  { id: "mistral", name: "Mistral", color: "#fa520f", env: "MISTRAL_API_KEY", console: "https://console.mistral.ai/api-keys", baseUrl: "https://api.mistral.ai/v1", category: "ai" },
  { id: "perplexity", name: "Perplexity", color: "#20808d", env: "PERPLEXITY_API_KEY", console: "https://www.perplexity.ai/settings/api", category: "ai" },
  { id: "huggingface", name: "Hugging Face", color: "#ffb000", env: "HF_TOKEN", console: "https://huggingface.co/settings/tokens", category: "ai" },
  { id: "replicate", name: "Replicate", color: "#202020", env: "REPLICATE_API_TOKEN", console: "https://replicate.com/account/api-tokens", category: "ai" },
  { id: "cerebras", name: "Cerebras", color: "#f05a28", env: "CEREBRAS_API_KEY", console: "https://cloud.cerebras.ai", category: "ai" },
  { id: "fireworks", name: "Fireworks", color: "#6720ff", env: "FIREWORKS_API_KEY", console: "https://fireworks.ai/account/api-keys", category: "ai" },
  { id: "tavily", name: "Tavily", color: "#3b82f6", env: "TAVILY_API_KEY", console: "https://app.tavily.com", category: "ai" },
  { id: "elevenlabs", name: "ElevenLabs", color: "#000000", env: "ELEVENLABS_API_KEY", console: "https://elevenlabs.io/app/settings/api-keys", category: "ai" },
  { id: "github", name: "GitHub", color: "#24292f", env: "GITHUB_TOKEN", console: "https://github.com/settings/tokens", category: "dev" },
  { id: "aws", name: "AWS", color: "#ff9900", env: "AWS_ACCESS_KEY_ID", console: "https://console.aws.amazon.com/iam/home#/security_credentials", category: "cloud" },
  { id: "cloudflare", name: "Cloudflare", color: "#f38020", env: "CLOUDFLARE_API_TOKEN", console: "https://dash.cloudflare.com/profile/api-tokens", category: "cloud" },
  { id: "vercel", name: "Vercel", color: "#000000", env: "VERCEL_TOKEN", console: "https://vercel.com/account/settings/tokens", category: "cloud" },
  { id: "supabase", name: "Supabase", color: "#3ecf8e", env: "SUPABASE_SECRET_KEY", console: "https://supabase.com/dashboard/project/_/settings/api-keys", category: "cloud" },
  { id: "stripe", name: "Stripe", color: "#635bff", env: "STRIPE_SECRET_KEY", console: "https://dashboard.stripe.com/apikeys", category: "payments" },
  { id: "slack", name: "Slack", color: "#4a154b", env: "SLACK_BOT_TOKEN", console: "https://api.slack.com/apps", category: "dev" },
  { id: "notion", name: "Notion", color: "#000000", env: "NOTION_API_KEY", console: "https://www.notion.so/profile/integrations", category: "dev" },
  { id: "linear", name: "Linear", color: "#5e6ad2", env: "LINEAR_API_KEY", console: "https://linear.app/settings/account/security", category: "dev" },
  { id: "sendgrid", name: "SendGrid", color: "#1a82e2", env: "SENDGRID_API_KEY", console: "https://app.sendgrid.com/settings/api_keys", category: "dev" },
  { id: "resend", name: "Resend", color: "#000000", env: "RESEND_API_KEY", console: "https://resend.com/api-keys", category: "dev" },
  { id: "telegram", name: "Telegram Bot", color: "#229ed9", env: "TELEGRAM_BOT_TOKEN", console: "https://t.me/BotFather", category: "dev" },
  { id: "custom", name: "其他 / 自定义", color: "#64748b", env: "API_KEY", category: "other" },
];

const byId = new Map(PROVIDERS.map((p) => [p.id, p]));
export const getProvider = (id: string | undefined): Provider => byId.get(id ?? "") ?? byId.get("custom")!;

interface Rule {
  re: RegExp;
  providers: string[];
  /** visible, non-secret prefix (used for the fingerprint) */
  prefix?: RegExp;
  label?: string;
}

// Order matters: specific prefixes first, generic shapes last.
export const RULES: Rule[] = [
  { re: /^sk-ant-admin\d*-[\w-]{20,}$/, providers: ["anthropic"], prefix: /^sk-ant-admin\d*-/, label: "Admin key" },
  { re: /^sk-ant-api\d*-[\w-]{20,}$/, providers: ["anthropic"], prefix: /^sk-ant-api\d*-/ },
  { re: /^sk-or-v\d+-[a-f0-9]{32,}$/i, providers: ["openrouter"], prefix: /^sk-or-v\d+-/ },
  { re: /^sk-proj-[\w-]{20,}$/, providers: ["openai"], prefix: /^sk-proj-/, label: "Project key" },
  { re: /^sk-svcacct-[\w-]{20,}$/, providers: ["openai"], prefix: /^sk-svcacct-/, label: "Service account" },
  { re: /^sk-admin-[\w-]{20,}$/, providers: ["openai"], prefix: /^sk-admin-/, label: "Admin key" },
  { re: /^sk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}$/, providers: ["openai"], prefix: /^sk-/ },
  { re: /^AIza[\w-]{30,40}$/, providers: ["google"], prefix: /^AIza/ },
  { re: /^gsk_[A-Za-z0-9]{40,}$/, providers: ["groq"], prefix: /^gsk_/ },
  { re: /^xai-[A-Za-z0-9]{40,}$/, providers: ["xai"], prefix: /^xai-/ },
  { re: /^pplx-[A-Za-z0-9]{40,}$/, providers: ["perplexity"], prefix: /^pplx-/ },
  { re: /^hf_[A-Za-z0-9]{30,}$/, providers: ["huggingface"], prefix: /^hf_/ },
  { re: /^r8_[A-Za-z0-9]{30,}$/, providers: ["replicate"], prefix: /^r8_/ },
  { re: /^csk-[a-z0-9]{40,}$/, providers: ["cerebras"], prefix: /^csk-/ },
  { re: /^fw_[A-Za-z0-9]{20,}$/, providers: ["fireworks"], prefix: /^fw_/ },
  { re: /^tvly-[\w-]{20,}$/, providers: ["tavily"], prefix: /^tvly-(dev-|prod-)?/ },
  { re: /^sk_[a-f0-9]{48}$/, providers: ["elevenlabs"], prefix: /^sk_/ },
  { re: /^(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}$/, providers: ["github"], prefix: /^gh[pousr]_/ },
  { re: /^github_pat_[A-Za-z0-9_]{50,}$/, providers: ["github"], prefix: /^github_pat_/, label: "Fine-grained PAT" },
  { re: /^(AKIA|ASIA)[A-Z0-9]{16}$/, providers: ["aws"], prefix: /^(AKIA|ASIA)/, label: "Access key ID" },
  { re: /^(sk|rk)_(live|test)_[A-Za-z0-9]{20,}$/, providers: ["stripe"], prefix: /^(sk|rk)_(live|test)_/ },
  { re: /^sb_(secret|publishable)_[\w-]{20,}$/, providers: ["supabase"], prefix: /^sb_(secret|publishable)_/ },
  { re: /^xox[bpae]-[\w-]{20,}$/, providers: ["slack"], prefix: /^xox[bpae]-/ },
  { re: /^(secret_|ntn_)[A-Za-z0-9]{40,}$/, providers: ["notion"], prefix: /^(secret_|ntn_)/ },
  { re: /^lin_api_[A-Za-z0-9]{30,}$/, providers: ["linear"], prefix: /^lin_api_/ },
  { re: /^SG\.[\w-]{20,}\.[\w-]{20,}$/, providers: ["sendgrid"], prefix: /^SG\./ },
  { re: /^re_[A-Za-z0-9_]{20,}$/, providers: ["resend"], prefix: /^re_/ },
  { re: /^\d{6,12}:[\w-]{35}$/, providers: ["telegram"] },
  { re: /^[a-f0-9]{32}\.[A-Za-z0-9]{16}$/, providers: ["zhipu"] },
  // The bare "sk-" family: many OpenAI-compatible platforms share it.
  { re: /^sk-[a-f0-9]{32}$/, providers: ["deepseek", "dashscope"], prefix: /^sk-/ },
  { re: /^sk-[a-z]{48}$/, providers: ["siliconflow"], prefix: /^sk-/ },
  { re: /^sk-[A-Za-z0-9]{48}$/, providers: ["moonshot", "openai", "siliconflow"], prefix: /^sk-/ },
  { re: /^sk-[\w-]{20,}$/, providers: ["openai", "deepseek", "moonshot", "dashscope", "siliconflow"], prefix: /^sk-/ },
];

export interface Detection {
  /** candidate provider ids, best first; empty when unknown */
  providers: string[];
  label?: string;
  /** e.g. "sk-ant-api03-" — the non-secret visible prefix */
  prefix: string;
}

export function detectKey(raw: string): Detection {
  const key = raw.trim();
  for (const rule of RULES) {
    if (rule.re.test(key)) {
      const m = rule.prefix ? key.match(rule.prefix) : null;
      return { providers: rule.providers, label: rule.label, prefix: m ? m[0] : "" };
    }
  }
  return { providers: [], prefix: "" };
}

/**
 * The fingerprint is what provider dashboards show, e.g. "sk-ant-api03-…x7Qa".
 * It lets you match a saved key against the masked list on a console page.
 */
export function fingerprint(secret: string, prefix?: string): string {
  const s = secret.trim();
  if (!s) return "";
  const p = prefix ?? detectKey(s).prefix;
  const tail = s.slice(-4);
  if (s.length <= 8) return "•".repeat(s.length);
  return `${p}…${tail}`;
}

/** Parse KEY=VALUE lines (a .env file or shell exports). Comments and blanks are ignored. */
export function parseDotenv(text: string): { name: string; value: string }[] {
  const out: { name: string; value: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*[=:]\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, "");
    if (v) out.push({ name: m[1], value: v });
  }
  return out;
}

/** Guess a provider from an environment variable name like OPENAI_API_KEY. */
export function providerFromEnvName(name: string): string | undefined {
  const n = name.toUpperCase();
  const hit = PROVIDERS.find((p) => p.id !== "custom" && p.env === n);
  if (hit) return hit.id;
  const words: [RegExp, string][] = [
    [/OPENAI/, "openai"], [/ANTHROPIC|CLAUDE/, "anthropic"], [/GEMINI|GOOGLE/, "google"],
    [/DEEPSEEK/, "deepseek"], [/MOONSHOT|KIMI/, "moonshot"], [/DASHSCOPE|QWEN|BAILIAN/, "dashscope"],
    [/ZHIPU|GLM|BIGMODEL/, "zhipu"], [/ARK|DOUBAO|VOLC/, "volcengine"], [/SILICON/, "siliconflow"],
    [/OPENROUTER/, "openrouter"], [/XAI|GROK/, "xai"], [/GROQ/, "groq"], [/MISTRAL/, "mistral"],
    [/PERPLEXITY|PPLX/, "perplexity"], [/^HF_|HUGGING/, "huggingface"], [/REPLICATE/, "replicate"],
    [/GITHUB|^GH_/, "github"], [/^AWS_/, "aws"], [/CLOUDFLARE|^CF_/, "cloudflare"], [/VERCEL/, "vercel"],
    [/SUPABASE/, "supabase"], [/STRIPE/, "stripe"], [/SLACK/, "slack"], [/NOTION/, "notion"],
    [/TELEGRAM/, "telegram"], [/RESEND/, "resend"], [/SENDGRID/, "sendgrid"], [/TAVILY/, "tavily"],
  ];
  return words.find(([re]) => re.test(n))?.[1];
}
