import { useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../ui/App";
import { Intro } from "../ui/Intro";
import { Provide, useApp } from "../ui/parts";
import type { Intent, Platform } from "../ui/platform";
import { useDoor } from "./door";
import { tickets, type SaveTicket, type ToPage } from "./messages";
import { extensionPlatform, page, send, signInWindow, siteBehind } from "./platform";
import { SaveForm } from "./SaveForm";
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import "../ui/styles.css";

const params = new URLSearchParams(location.search);
const intent = params.get("auth") as Intent | null;
const popup = !intent && !params.has("full");

/** Keys nobody has answered for yet come first, then what there is to know before using it. */
function Waiting({ first, intro, then }: { first: SaveTicket[]; intro: boolean; then: Platform }) {
  const [left, setLeft] = useState(first);
  const [introduced, setIntroduced] = useState(!intro);
  if (!left.length && introduced) return <App platform={then} />;
  if (!left.length) return <Provide platform={then}><div className={then.compact ? "app compact" : "app"}><Intro onDone={() => setIntroduced(true)} /></div></Provide>;
  return (
    <Provide platform={then} key={left[0].id}>
      <Ask ticket={left[0]} next={() => setLeft(left.slice(1))} />
    </Provide>
  );
}

function Ask({ ticket, next }: { ticket: SaveTicket; next: () => void }) {
  const { platform } = useApp();
  const { door } = useDoor();
  if (door.at === "loading") return null;
  const answered = () => send({ type: "answered", ticket: ticket.id });
  return (
    <div className="app compact asking">
      <SaveForm ticket={ticket} door={door} unlock={null} signIn={platform.authWindow!} onSaved={answered} onDone={next} onClose={() => (answered(), next())} />
    </div>
  );
}

/** A card that's on its page right now is answered there. */
const onScreen = (t: SaveTicket) => chrome.tabs.sendMessage<ToPage, boolean>(t.tab, { type: "showing", ticket: t.id }, { frameId: t.frame }).catch(() => false);

const base = await extensionPlatform();
const platform: Platform = popup
  ? {
      ...base,
      compact: true,
      here: await siteBehind(),
      authWindow: (i) => void signInWindow(i, "popup").then(() => window.close()),
      openFull: () => void chrome.tabs.create({ url: page("full=1") }).then(() => window.close()),
      done: () => setTimeout(() => window.close(), 900),
    }
  : { ...base, intent: intent ?? undefined, onOpened: intent ? () => send({ type: "opened", popup: params.get("from") === "popup" }) : undefined };

const waiting: SaveTicket[] = [];
if (popup) for (const t of await tickets()) if (t.kind === "save" && !(await onScreen(t))) waiting.push(t);
createRoot(document.getElementById("root")!).render(<Waiting first={waiting} intro={!intent && !(await base.cards!.load()).asked} then={platform} />);
