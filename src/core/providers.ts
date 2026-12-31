/**
 * The platforms KeySquirrel knows, and how their keys look. Recognition runs on the device; nothing is
 * sent anywhere. Any other platform works too: it's saved under the name you, or its site, give it.
 */

export type Kind = "ai" | "data" | "cloud" | "dev" | "payments";
export const KINDS: Kind[] = ["ai", "data", "cloud", "dev", "payments"];

export interface Provider {
  id: string;
  name: string;
  kind: Kind;
  /** Colour of the letter shown when there's no logo. */
  color: string;
  /** The variable name its own docs use. */
  env: string;
  /** And for the public half, where credentials come in pairs. */
  idEnv?: string;
  /** Where keys are made and revoked. Opened in a new tab, never fetched. */
  console?: string;
  baseUrl?: string;
  /** More sites where its keys are made, besides the console's own. "*." covers subdomains. */
  sites?: string[];
}

export const PROVIDERS: Provider[] = [
  { id: "openai", name: "OpenAI", kind: "ai", color: "#10a37f", env: "OPENAI_API_KEY", console: "https://platform.openai.com/api-keys", baseUrl: "https://api.openai.com/v1" },
  { id: "anthropic", name: "Anthropic", kind: "ai", color: "#d97757", env: "ANTHROPIC_API_KEY", console: "https://platform.claude.com/settings/keys", baseUrl: "https://api.anthropic.com", sites: ["console.anthropic.com"] },
  { id: "google", name: "Google Gemini", kind: "ai", color: "#4285f4", env: "GEMINI_API_KEY", console: "https://aistudio.google.com/apikey", baseUrl: "https://generativelanguage.googleapis.com", sites: ["console.cloud.google.com"] },
  { id: "deepseek", name: "DeepSeek", kind: "ai", color: "#4d6bfe", env: "DEEPSEEK_API_KEY", console: "https://platform.deepseek.com/api_keys", baseUrl: "https://api.deepseek.com" },
  { id: "moonshot", name: "Moonshot · Kimi", kind: "ai", color: "#16191e", env: "MOONSHOT_API_KEY", console: "https://platform.kimi.com/console/api-keys", baseUrl: "https://api.moonshot.cn/v1", sites: ["platform.moonshot.cn", "platform.kimi.ai", "platform.moonshot.ai"] },
  { id: "dashscope", name: "阿里云百炼 · 通义", kind: "ai", color: "#ff6a00", env: "DASHSCOPE_API_KEY", console: "https://bailian.console.aliyun.com/?apiKey=1", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
  { id: "zhipu", name: "智谱 GLM", kind: "ai", color: "#3859ff", env: "ZHIPUAI_API_KEY", console: "https://open.bigmodel.cn/usercenter/apikeys", baseUrl: "https://open.bigmodel.cn/api/paas/v4", sites: ["bigmodel.cn", "z.ai"] },
  { id: "volcengine", name: "火山方舟 · 豆包", kind: "ai", color: "#1664ff", env: "ARK_API_KEY", console: "https://console.volcengine.com/ark", baseUrl: "https://ark.cn-beijing.volces.com/api/v3" },
  { id: "hunyuan", name: "腾讯云 · 混元", kind: "ai", color: "#0055e9", env: "HUNYUAN_API_KEY", console: "https://console.cloud.tencent.com/hunyuan/api-key", baseUrl: "https://api.hunyuan.cloud.tencent.com/v1" },
  { id: "qianfan", name: "百度千帆 · 文心", kind: "ai", color: "#2932e1", env: "QIANFAN_API_KEY", console: "https://console.bce.baidu.com/qianfan/ais/console/apiKey", baseUrl: "https://qianfan.baidubce.com/v2" },
  { id: "minimax", name: "MiniMax", kind: "ai", color: "#f23f5d", env: "MINIMAX_API_KEY", console: "https://platform.minimaxi.com/user-center/basic-information/interface-key", baseUrl: "https://api.minimaxi.com/v1", sites: ["platform.minimax.io"] },
  { id: "stepfun", name: "阶跃星辰", kind: "ai", color: "#005aff", env: "STEPFUN_API_KEY", console: "https://platform.stepfun.com/interface-key", baseUrl: "https://api.stepfun.com/v1" },
  { id: "siliconflow", name: "SiliconFlow", kind: "ai", color: "#7c3aed", env: "SILICONFLOW_API_KEY", console: "https://cloud.siliconflow.cn/account/ak", baseUrl: "https://api.siliconflow.cn/v1", sites: ["cloud.siliconflow.com"] },
  { id: "openrouter", name: "OpenRouter", kind: "ai", color: "#6467f2", env: "OPENROUTER_API_KEY", console: "https://openrouter.ai/settings/keys", baseUrl: "https://openrouter.ai/api/v1" },
  { id: "xai", name: "xAI Grok", kind: "ai", color: "#111111", env: "XAI_API_KEY", console: "https://console.x.ai", baseUrl: "https://api.x.ai/v1" },
  { id: "groq", name: "Groq", kind: "ai", color: "#f55036", env: "GROQ_API_KEY", console: "https://console.groq.com/keys", baseUrl: "https://api.groq.com/openai/v1" },
  { id: "mistral", name: "Mistral", kind: "ai", color: "#fa520f", env: "MISTRAL_API_KEY", console: "https://console.mistral.ai/api-keys", baseUrl: "https://api.mistral.ai/v1", sites: ["admin.mistral.ai"] },
  { id: "together", name: "Together AI", kind: "ai", color: "#0f6fff", env: "TOGETHER_API_KEY", console: "https://api.together.ai/settings/api-keys", baseUrl: "https://api.together.xyz/v1" },
  { id: "cohere", name: "Cohere", kind: "ai", color: "#39594d", env: "COHERE_API_KEY", console: "https://dashboard.cohere.com/api-keys", baseUrl: "https://api.cohere.com" },
  { id: "perplexity", name: "Perplexity", kind: "ai", color: "#20808d", env: "PERPLEXITY_API_KEY", console: "https://www.perplexity.ai/settings/api", baseUrl: "https://api.perplexity.ai" },
  { id: "huggingface", name: "Hugging Face", kind: "ai", color: "#ffb000", env: "HF_TOKEN", console: "https://huggingface.co/settings/tokens" },
  { id: "replicate", name: "Replicate", kind: "ai", color: "#202020", env: "REPLICATE_API_TOKEN", console: "https://replicate.com/account/api-tokens" },
  { id: "fal", name: "fal", kind: "ai", color: "#7a3cff", env: "FAL_KEY", console: "https://fal.ai/dashboard/keys" },
  { id: "cerebras", name: "Cerebras", kind: "ai", color: "#f05a28", env: "CEREBRAS_API_KEY", console: "https://cloud.cerebras.ai" },
  { id: "fireworks", name: "Fireworks", kind: "ai", color: "#6720ff", env: "FIREWORKS_API_KEY", console: "https://fireworks.ai/account/api-keys", sites: ["app.fireworks.ai"] },
  { id: "elevenlabs", name: "ElevenLabs", kind: "ai", color: "#000000", env: "ELEVENLABS_API_KEY", console: "https://elevenlabs.io/app/settings/api-keys" },
  { id: "coze", name: "扣子 Coze", kind: "ai", color: "#4d53e8", env: "COZE_API_TOKEN", console: "https://www.coze.cn/open/oauth/pats", sites: ["www.coze.com"] },
  { id: "dify", name: "Dify", kind: "ai", color: "#1677ff", env: "DIFY_API_KEY", console: "https://cloud.dify.ai", baseUrl: "https://api.dify.ai/v1" },
  { id: "langsmith", name: "LangSmith", kind: "ai", color: "#1c3c3c", env: "LANGSMITH_API_KEY", console: "https://smith.langchain.com/settings" },
  { id: "langfuse", name: "Langfuse", kind: "ai", color: "#e11312", env: "LANGFUSE_SECRET_KEY", idEnv: "LANGFUSE_PUBLIC_KEY", console: "https://cloud.langfuse.com", sites: ["us.cloud.langfuse.com"] },

  { id: "firecrawl", name: "Firecrawl", kind: "data", color: "#fa5d19", env: "FIRECRAWL_API_KEY", console: "https://www.firecrawl.dev/app/api-keys", baseUrl: "https://api.firecrawl.dev" },
  { id: "apify", name: "Apify", kind: "data", color: "#246dff", env: "APIFY_TOKEN", console: "https://console.apify.com/settings/integrations", baseUrl: "https://api.apify.com/v2" },
  { id: "brightdata", name: "Bright Data", kind: "data", color: "#3d7ffc", env: "BRIGHTDATA_API_KEY", console: "https://brightdata.com/cp/setting/users" },
  { id: "tavily", name: "Tavily", kind: "data", color: "#3b82f6", env: "TAVILY_API_KEY", console: "https://app.tavily.com", baseUrl: "https://api.tavily.com" },
  { id: "exa", name: "Exa", kind: "data", color: "#1f40ed", env: "EXA_API_KEY", console: "https://dashboard.exa.ai/api-keys", baseUrl: "https://api.exa.ai" },
  { id: "serpapi", name: "SerpApi", kind: "data", color: "#2b7de9", env: "SERPAPI_API_KEY", console: "https://serpapi.com/manage-api-key" },
  { id: "serper", name: "Serper", kind: "data", color: "#1a56db", env: "SERPER_API_KEY", console: "https://serper.dev/api-keys" },
  { id: "brave", name: "Brave Search", kind: "data", color: "#fb542b", env: "BRAVE_API_KEY", console: "https://api-dashboard.search.brave.com/app/keys" },
  { id: "jina", name: "Jina", kind: "data", color: "#eb6161", env: "JINA_API_KEY", console: "https://jina.ai/api-dashboard" },
  { id: "browserbase", name: "Browserbase", kind: "data", color: "#f03603", env: "BROWSERBASE_API_KEY", console: "https://www.browserbase.com/settings" },
  { id: "pinecone", name: "Pinecone", kind: "data", color: "#1c17ff", env: "PINECONE_API_KEY", console: "https://app.pinecone.io" },

  { id: "aws", name: "AWS", kind: "cloud", color: "#ff9900", env: "AWS_SECRET_ACCESS_KEY", idEnv: "AWS_ACCESS_KEY_ID", console: "https://console.aws.amazon.com/iam/home#/security_credentials", sites: ["*.console.aws.amazon.com"] },
  { id: "cloudflare", name: "Cloudflare", kind: "cloud", color: "#f38020", env: "CLOUDFLARE_API_TOKEN", console: "https://dash.cloudflare.com/profile/api-tokens" },
  { id: "vercel", name: "Vercel", kind: "cloud", color: "#000000", env: "VERCEL_TOKEN", console: "https://vercel.com/account/settings/tokens" },
  { id: "aliyun", name: "阿里云", kind: "cloud", color: "#ff6a00", env: "ALIBABA_CLOUD_ACCESS_KEY_SECRET", idEnv: "ALIBABA_CLOUD_ACCESS_KEY_ID", console: "https://ram.console.aliyun.com/profile/access-keys" },
  { id: "tencentcloud", name: "腾讯云", kind: "cloud", color: "#0052d9", env: "TENCENTCLOUD_SECRET_KEY", idEnv: "TENCENTCLOUD_SECRET_ID", console: "https://console.cloud.tencent.com/cam/capi" },
  { id: "supabase", name: "Supabase", kind: "cloud", color: "#3ecf8e", env: "SUPABASE_SECRET_KEY", console: "https://supabase.com/dashboard/project/_/settings/api-keys" },
  { id: "netlify", name: "Netlify", kind: "cloud", color: "#05bdba", env: "NETLIFY_AUTH_TOKEN", console: "https://app.netlify.com/user/applications" },
  { id: "railway", name: "Railway", kind: "cloud", color: "#0b0d0e", env: "RAILWAY_TOKEN", console: "https://railway.com/account/tokens" },
  { id: "render", name: "Render", kind: "cloud", color: "#000000", env: "RENDER_API_KEY", console: "https://dashboard.render.com/u/settings" },
  { id: "neon", name: "Neon", kind: "cloud", color: "#34d59a", env: "NEON_API_KEY", console: "https://console.neon.tech/app/settings/api-keys" },
  { id: "upstash", name: "Upstash", kind: "cloud", color: "#00c98d", env: "UPSTASH_API_KEY", console: "https://console.upstash.com/account/api" },
  { id: "digitalocean", name: "DigitalOcean", kind: "cloud", color: "#0080ff", env: "DIGITALOCEAN_TOKEN", console: "https://cloud.digitalocean.com/account/api/tokens" },

  { id: "github", name: "GitHub", kind: "dev", color: "#24292f", env: "GITHUB_TOKEN", console: "https://github.com/settings/tokens" },
  { id: "gitlab", name: "GitLab", kind: "dev", color: "#fc6d26", env: "GITLAB_TOKEN", console: "https://gitlab.com/-/user_settings/personal_access_tokens" },
  { id: "npm", name: "npm", kind: "dev", color: "#cb3837", env: "NPM_TOKEN", console: "https://www.npmjs.com/settings" },
  { id: "figma", name: "Figma", kind: "dev", color: "#f24e1e", env: "FIGMA_TOKEN", console: "https://www.figma.com/settings" },
  { id: "slack", name: "Slack", kind: "dev", color: "#4a154b", env: "SLACK_BOT_TOKEN", console: "https://api.slack.com/apps" },
  { id: "discord", name: "Discord", kind: "dev", color: "#5865f2", env: "DISCORD_TOKEN", console: "https://discord.com/developers/applications" },
  { id: "telegram", name: "Telegram Bot", kind: "dev", color: "#229ed9", env: "TELEGRAM_BOT_TOKEN", console: "https://t.me/BotFather" },
  { id: "notion", name: "Notion", kind: "dev", color: "#000000", env: "NOTION_API_KEY", console: "https://www.notion.so/profile/integrations" },
  { id: "airtable", name: "Airtable", kind: "dev", color: "#18bfff", env: "AIRTABLE_TOKEN", console: "https://airtable.com/create/tokens" },
  { id: "linear", name: "Linear", kind: "dev", color: "#5e6ad2", env: "LINEAR_API_KEY", console: "https://linear.app/settings/account/security" },
  { id: "sentry", name: "Sentry", kind: "dev", color: "#362d59", env: "SENTRY_AUTH_TOKEN", console: "https://sentry.io/settings/account/api/auth-tokens/", sites: ["*.sentry.io"] },
  { id: "postman", name: "Postman", kind: "dev", color: "#ff6c37", env: "POSTMAN_API_KEY", console: "https://go.postman.co/settings/me/api-keys" },
  { id: "sendgrid", name: "SendGrid", kind: "dev", color: "#1a82e2", env: "SENDGRID_API_KEY", console: "https://app.sendgrid.com/settings/api_keys" },
  { id: "resend", name: "Resend", kind: "dev", color: "#000000", env: "RESEND_API_KEY", console: "https://resend.com/api-keys" },

  { id: "stripe", name: "Stripe", kind: "payments", color: "#635bff", env: "STRIPE_SECRET_KEY", console: "https://dashboard.stripe.com/apikeys" },
  { id: "shopify", name: "Shopify", kind: "payments", color: "#7ab55c", env: "SHOPIFY_ACCESS_TOKEN", console: "https://admin.shopify.com" },
];

const byId = new Map(PROVIDERS.map((p) => [p.id, p]));
/** undefined for a platform that isn't in the list. */
export const getProvider = (id: string): Provider | undefined => byId.get(id);

// ---------- sites ----------

/** Places where keys get filled in rather than made. */
const DEPLOY_SITES = ["zeabur.com", "fly.io", "*.app.n8n.cloud"];

/** Telegram's link opens a chat, not a place that shows keys. */
const consoleSite = (p: Provider) => (p.console && p.id !== "telegram" ? [new URL(p.console).host] : []);

/** Every site the extension works on without being asked: where these platforms show or take keys. */
export const SITES: string[] = [...new Set([...PROVIDERS.flatMap((p) => [...consoleSite(p), ...(p.sites ?? [])]), ...DEPLOY_SITES])].sort();
export const SITE_MATCHES: string[] = SITES.map((s) => `https://${s}/*`);

const covers = (site: string, host: string) => (site.startsWith("*.") ? host.endsWith(site.slice(1)) : host === site);
export const isKnownSite = (host: string) => SITES.some((s) => covers(s, host));

/** The platforms whose console this is. Tencent Cloud's console serves two. */
export function providersAt(host: string): string[] {
  return PROVIDERS.filter((p) => [...consoleSite(p), ...(p.sites ?? [])].some((s) => covers(s, host))).map((p) => p.id);
}

// ---------- formats ----------

interface Rule {
  re: RegExp;
  providers: string[];
  /** The public start of the key, which dashboards show. */
  prefix?: RegExp;
}

/** Specific beginnings first, shared shapes last. Exported for the iOS app's copy. */
export const RULES: Rule[] = [
  { re: /^sk-ant-(admin|api)\d*-[\w-]{20,}$/, providers: ["anthropic"], prefix: /^sk-ant-(admin|api)\d*-/ },
  { re: /^sk-or-v\d+-[a-f0-9]{32,}$/i, providers: ["openrouter"], prefix: /^sk-or-v\d+-/ },
  { re: /^sk-(proj|svcacct|admin)-[\w-]{20,}$/, providers: ["openai"], prefix: /^sk-(proj|svcacct|admin)-/ },
  { re: /^sk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}$/, providers: ["openai"], prefix: /^sk-/ },
  { re: /^(sk|pk)-lf-[a-f0-9-]{36}$/, providers: ["langfuse"], prefix: /^(sk|pk)-lf-/ },
  { re: /^AIza[\w-]{30,40}$/, providers: ["google"], prefix: /^AIza/ },
  { re: /^AQ\.[\w-]{30,}$/, providers: ["google"], prefix: /^AQ\./ },
  { re: /^gsk_[A-Za-z0-9]{40,}$/, providers: ["groq"], prefix: /^gsk_/ },
  { re: /^xai-[A-Za-z0-9]{40,}$/, providers: ["xai"], prefix: /^xai-/ },
  { re: /^pplx-[A-Za-z0-9]{40,}$/, providers: ["perplexity"], prefix: /^pplx-/ },
  { re: /^hf_[A-Za-z0-9]{30,}$/, providers: ["huggingface"], prefix: /^hf_/ },
  { re: /^r8_[A-Za-z0-9]{30,}$/, providers: ["replicate"], prefix: /^r8_/ },
  { re: /^csk-[a-z0-9]{40,}$/, providers: ["cerebras"], prefix: /^csk-/ },
  { re: /^fw_[A-Za-z0-9]{20,}$/, providers: ["fireworks"], prefix: /^fw_/ },
  { re: /^tgp_v\d_[\w-]{30,}$/, providers: ["together"], prefix: /^tgp_v\d_/ },
  { re: /^sk_[a-f0-9]{48}$/, providers: ["elevenlabs"], prefix: /^sk_/ },
  { re: /^bce-v3\/ALTAK-[\w-]+\/[a-f0-9]{30,}$/, providers: ["qianfan"], prefix: /^bce-v3\/ALTAK-/ },
  { re: /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}:[a-f0-9]{32}$/, providers: ["fal"] },
  { re: /^pat_[A-Za-z0-9]{50,}$/, providers: ["coze"], prefix: /^pat_/ },
  { re: /^(app|dataset)-[A-Za-z0-9]{24}$/, providers: ["dify"], prefix: /^(app|dataset)-/ },
  { re: /^lsv2_(pt|sk)_[a-f0-9]{32}_[a-f0-9]{10}$/, providers: ["langsmith"], prefix: /^lsv2_(pt|sk)_/ },

  { re: /^fc-[a-f0-9]{32}$/, providers: ["firecrawl"], prefix: /^fc-/ },
  { re: /^apify_api_[A-Za-z0-9]{30,}$/, providers: ["apify"], prefix: /^apify_api_/ },
  { re: /^tvly-[\w-]{20,}$/, providers: ["tavily"], prefix: /^tvly-(dev-|prod-)?/ },
  { re: /^BSA[\w-]{24,}$/, providers: ["brave"], prefix: /^BSA/ },
  { re: /^jina_[A-Za-z0-9_-]{40,}$/, providers: ["jina"], prefix: /^jina_/ },
  { re: /^bb_(live|test)_[\w-]{20,}$/, providers: ["browserbase"], prefix: /^bb_(live|test)_/ },
  { re: /^pcsk_[A-Za-z0-9]{5,6}_[A-Za-z0-9]{50,}$/, providers: ["pinecone"], prefix: /^pcsk_/ },

  { re: /^(AKIA|ASIA)[A-Z0-9]{16}$/, providers: ["aws"], prefix: /^(AKIA|ASIA)/ },
  { re: /^ABSK[A-Za-z0-9+/]{100,}={0,2}$/, providers: ["aws"], prefix: /^ABSK/ },
  { re: /^cf(ut|at|k)_[\w-]{40,}$/, providers: ["cloudflare"], prefix: /^cf(ut|at|k)_/ },
  { re: /^vc[piark]_[\w-]{20,}$/, providers: ["vercel"], prefix: /^vc[piark]_/ },
  { re: /^LTAI[A-Za-z0-9]{12,26}$/, providers: ["aliyun"], prefix: /^LTAI/ },
  { re: /^AKID[A-Za-z0-9]{28,36}$/, providers: ["tencentcloud"], prefix: /^AKID/ },
  { re: /^sb_(secret|publishable)_[\w-]{20,}$/, providers: ["supabase"], prefix: /^sb_(secret|publishable)_/ },
  { re: /^sbp_[a-z0-9]{40,}$/, providers: ["supabase"], prefix: /^sbp_/ },
  { re: /^nfp_[\w-]{36,}$/, providers: ["netlify"], prefix: /^nfp_/ },
  { re: /^rnd_[A-Za-z0-9]{24,}$/, providers: ["render"], prefix: /^rnd_/ },
  { re: /^napi_[a-z0-9]{40,}$/, providers: ["neon"], prefix: /^napi_/ },
  { re: /^do[orp]_v1_[a-f0-9]{64}$/, providers: ["digitalocean"], prefix: /^do[orp]_v1_/ },

  { re: /^gh[pousr]_[A-Za-z0-9]{36,}$/, providers: ["github"], prefix: /^gh[pousr]_/ },
  { re: /^github_pat_[A-Za-z0-9_]{50,}$/, providers: ["github"], prefix: /^github_pat_/ },
  { re: /^gl(pat|dt|ptt|rt|soat|oas)-[\w.-]{20,}$/, providers: ["gitlab"], prefix: /^gl[a-z]+-/ },
  { re: /^npm_[A-Za-z0-9]{36}$/, providers: ["npm"], prefix: /^npm_/ },
  { re: /^figd_[\w-]{30,}$/, providers: ["figma"], prefix: /^figd_/ },
  { re: /^xox[bpae]-[\w-]{20,}$/, providers: ["slack"], prefix: /^xox[bpae]-/ },
  { re: /^xapp-\d-[A-Z0-9]+-\d+-[a-z0-9]+$/, providers: ["slack"], prefix: /^xapp-/ },
  { re: /^\d{8,12}:[\w-]{35}$/, providers: ["telegram"] },
  { re: /^(secret_|ntn_)[A-Za-z0-9]{40,}$/, providers: ["notion"], prefix: /^(secret_|ntn_)/ },
  { re: /^pat[A-Za-z0-9]{14}\.[a-f0-9]{64}$/, providers: ["airtable"], prefix: /^pat/ },
  { re: /^lin_api_[A-Za-z0-9]{30,}$/, providers: ["linear"], prefix: /^lin_api_/ },
  { re: /^sntry[su]_[\w+/=]{60,}$/, providers: ["sentry"], prefix: /^sntry[su]_/ },
  { re: /^PMAK-[a-f0-9]{24}-[a-f0-9]{34}$/i, providers: ["postman"], prefix: /^PMAK-/ },
  { re: /^SG\.[\w-]{20,}\.[\w-]{20,}$/, providers: ["sendgrid"], prefix: /^SG\./ },
  { re: /^re_[A-Za-z0-9_]{20,}$/, providers: ["resend"], prefix: /^re_/ },

  { re: /^(sk|rk)_(live|test)_[A-Za-z0-9]{20,}$/, providers: ["stripe"], prefix: /^(sk|rk)_(live|test)_/ },
  { re: /^whsec_[A-Za-z0-9+/=]{24,}$/, providers: ["stripe"], prefix: /^whsec_/ },
  { re: /^shp(at|ca|pa|ss)_[a-fA-F0-9]{32}$/, providers: ["shopify"], prefix: /^shp(at|ca|pa|ss)_/ },

  { re: /^[a-f0-9]{32}\.[A-Za-z0-9]{16}$/, providers: ["zhipu"] },
  // Many OpenAI-compatible platforms share the bare "sk-", so these return every candidate.
  { re: /^sk-[a-f0-9]{32}$/, providers: ["deepseek", "dashscope"], prefix: /^sk-/ },
  { re: /^sk-[a-z]{48}$/, providers: ["siliconflow"], prefix: /^sk-/ },
  { re: /^sk-[A-Za-z0-9]{48}$/, providers: ["moonshot", "openai", "hunyuan"], prefix: /^sk-/ },
  { re: /^sk-[\w-]{20,}$/, providers: ["openai", "deepseek", "moonshot", "dashscope", "siliconflow"], prefix: /^sk-/ },
];

export interface Detection {
  /** Candidate platforms, best first. Empty when the format isn't one we know. */
  providers: string[];
  /** Such as "sk-ant-api03-". */
  prefix: string;
}

export function detectKey(raw: string): Detection {
  const key = raw.trim();
  const rule = RULES.find((r) => r.re.test(key));
  return { providers: rule?.providers ?? [], prefix: (rule?.prefix && key.match(rule.prefix)?.[0]) ?? "" };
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

const ENV_WORDS: [RegExp, string][] = [
  [/CLAUDE/, "anthropic"], [/GOOGLE_(API|GENAI|GENERATIVE)/, "google"], [/KIMI/, "moonshot"], [/QWEN|BAILIAN/, "dashscope"],
  [/ZHIPU|GLM|BIGMODEL/, "zhipu"], [/^ARK_|DOUBAO|VOLC/, "volcengine"], [/GROK/, "xai"], [/PPLX/, "perplexity"],
  [/^HF_|HUGGING/, "huggingface"], [/^GH_/, "github"], [/^AWS_/, "aws"], [/^CF_/, "cloudflare"], [/^CO_API/, "cohere"],
  [/LANGCHAIN/, "langsmith"], [/ALIBABA_CLOUD|ALIYUN/, "aliyun"], [/TENCENT/, "tencentcloud"],
];

/** Guess the platform from a variable name such as OPENAI_API_KEY. */
export function providerFromEnvName(name: string): string | undefined {
  const n = name.toUpperCase();
  const words = n.split(/[^A-Z0-9]+/);
  return (
    PROVIDERS.find((p) => p.env === n)?.id ??
    ENV_WORDS.find(([re]) => re.test(n))?.[1] ??
    PROVIDERS.find((p) => words.includes(p.id.toUpperCase()))?.id
  );
}
