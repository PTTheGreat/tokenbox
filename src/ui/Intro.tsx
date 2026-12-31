import { PROVIDERS, SITES } from "../core/providers";
import { LangSwitch } from "./Gate";
import { Icon } from "./icons";
import { Button, DocLink, ErrorNote, useAction, useApp } from "./parts";
import { Squirrel } from "./Squirrel";

/**
 * The first thing the extension shows: what it reads on web pages, what for, and a yes or no.
 * Until there's a yes it runs on none. Chrome then asks once more in its own words.
 */
export function Intro({ onDone }: { onDone: () => void }) {
  const { t, platform } = useApp();
  const a = useAction();
  const answer = (on: boolean) => void a.run(() => platform.cards!.setOn(on).then(onDone));
  return (
    <main className="gate forest intro">
      <div className="gate-lang"><LangSwitch /></div>
      <div className="gate-card wide">
        <Squirrel pose="sit" width={platform.compact ? 64 : 88} />
        <h1>{t.intro_t}</h1>
        <p>{t.intro_b(PROVIDERS.length)}</p>
        <div className="reads">
          <section><h2>{t.intro_reads}</h2><ul>{t.intro_reads_l.map((s) => <li key={s}><Icon.Check width={17} height={17} />{s}</li>)}</ul></section>
          <section className="never"><h2>{t.intro_never}</h2><ul>{t.intro_never_l.map((s) => <li key={s}><Icon.Close width={17} height={17} />{s}</li>)}</ul></section>
          <details><summary>{t.intro_sites(SITES.length)}</summary><p>{SITES.join("  ")}</p></details>
        </div>
        <div className="intro-go">
          <Button className="big outline" onClick={() => answer(false)}>{t.intro_no}</Button>
          <Button className="primary big" busy={a.busy} onClick={() => answer(true)}>{t.intro_yes}</Button>
        </div>
        <ErrorNote>{a.error}</ErrorNote>
        <p className="fine">{t.intro_later} <DocLink to="privacy" /></p>
      </div>
    </main>
  );
}
