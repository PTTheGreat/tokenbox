/** The landing page as plain HTML, made while building (scripts/site.ts). The app takes its place once it has loaded. */
import { renderToStaticMarkup } from "react-dom/server";
import { Api } from "../core/api";
import { MemoryCache } from "../core/cache";
import { dict, type Lang } from "../ui/i18n";
import { Landing } from "../ui/Landing";
import { Provide } from "../ui/parts";
import type { Platform } from "../ui/platform";

const nothing = async () => {};

const platform = (lang: Lang): Platform => ({
  kind: "web",
  api: new Api(""),
  cache: new MemoryCache(),
  site: "",
  base: "",
  lang: { initial: lang, save() {} },
  used: { load: async () => ({}), mark: nothing },
  tell() {},
  listen: () => () => {},
  copy: nothing,
});

const page = (lang: Lang) => (
  <div lang={lang === "zh" ? "zh-CN" : "en"}>
    <Provide platform={platform(lang)}>
      <Landing has={false} onCreate={nothing} onOpen={nothing} onRecover={() => {}} />
    </Provide>
  </div>
);

/** What a search result shows. */
export const about = (lang: Lang) => ({ title: dict[lang].page_title, text: dict[lang].page_about });

/** The page's security policy ignores styles written into the HTML, so sizes become class names. */
export const still = (lang: Lang) =>
  renderToStaticMarkup(page(lang))
    .replace(/class="plogo" style="width:(\d+)px[^"]*"/g, 'class="plogo at-$1"')
    .replace(/ style="[^"]*"/g, "")
    // The wall of logos is far down, and the app fills it in. Everything else should arrive before it.
    .replace(/<span title="[^"]*">(<span class="plogo at-44")[^>]*>.*?<\/span><\/span>/g, "<span>$1></span></span>")
    .replace(/<link rel="preload"[^>]*>/g, "");
