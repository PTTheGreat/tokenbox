/**
 * The card on a web page. It runs in a frame of the extension's own, so the page around it can't
 * see what's in it. The page's script is told how big it is, when it's done, and, once you've
 * picked a key, what to put in the field.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Provide, useApp } from "../ui/parts";
import { Squirrel } from "../ui/Squirrel";
import { useDoor } from "./door";
import { FillList } from "./FillList";
import { TICKET, type FillTicket, type SaveTicket, type Ticket, type ToPage } from "./messages";
import { extensionPlatform, send, signInWindow } from "./platform";
import { SaveForm } from "./SaveForm";
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import "../ui/styles.css";

/** Seconds. */
const PATIENCE = 90;

const id = location.hash.slice(1);
const key = TICKET + id;

const load = async () => (await chrome.storage.session.get(key))[key] as Ticket | undefined;
const tell = (at: Ticket, m: ToPage) => chrome.tabs.sendMessage(at.tab, m, { frameId: at.frame }).catch(() => {});

function Card({ first }: { first: Ticket }) {
  const { platform } = useApp();
  const [ticket, setTicket] = useState(first);
  const { door, open } = useDoor();
  const box = useRef<HTMLDivElement>(null);

  // A second key copied from the same page joins the card that's already open.
  useEffect(() => {
    const heard = (changes: Record<string, chrome.storage.StorageChange>) => changes[key]?.newValue && setTicket(changes[key].newValue as Ticket);
    chrome.storage.session.onChanged.addListener(heard);
    void load().then((now) => now && setTicket(now));
    return () => chrome.storage.session.onChanged.removeListener(heard);
  }, []);

  useLayoutEffect(() => {
    const watch = new ResizeObserver(() => {
      const height = Math.ceil(box.current!.getBoundingClientRect().height);
      if (box.current!.firstElementChild?.childElementCount) void tell(first, { type: "size", ticket: id, height });
    });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, [first]);

  const answered = () => send({ type: "answered", ticket: id });
  const leave = () => void tell(first, { type: "close", ticket: id });
  const close = () => {
    answered();
    leave();
  };

  // Nothing to ask about a key that's already kept.
  const kept = door.at === "open" && ticket.kind === "save" && !ticket.asked && ticket.keys.every((k) => door.vault.items().some((it) => it.secret === k.secret || it.fields.some((f) => f.value === k.secret)));
  const settled = useRef(false);
  useEffect(() => {
    if (door.at === "loading" || settled.current) return;
    settled.current = true;
    if (kept) close();
  }, [door.at]);

  // After a while in view without an answer it steps aside. The key waits behind the toolbar button.
  useEffect(() => {
    if (ticket.kind === "fill") return;
    let left = PATIENCE;
    const again = () => void (left = PATIENCE);
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible" || --left > 0) return;
      clearInterval(timer);
      send({ type: "gone", ticket: id, why: "ignored" });
      leave();
    }, 1000);
    for (const e of ["pointerdown", "keydown"]) addEventListener(e, again);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className={ticket.kind === "fill" ? "card-root at-field" : "card-root"} ref={box}>
      <div className="card-in">
        {door.at === "loading" || (kept && !settled.current) ? null : ticket.kind === "save" ? (
          <>
            <Squirrel className="peek" pose="sit" width={104} />
            <SaveForm ticket={ticket as SaveTicket} door={door} unlock={open} signIn={(intent) => void signInWindow(intent, "card")} onSaved={answered} onDone={leave} onClose={close} />
          </>
        ) : (
          <FillList
            ticket={ticket as FillTicket}
            door={door}
            unlock={open}
            onClose={close}
            onFill={(it, v) => {
              void platform.used.mark(it.id);
              void tell(first, { type: "fill", ticket: id, value: v.value, name: v.name });
              answered();
            }}
          />
        )}
      </div>
    </div>
  );
}

const [platform, first] = await Promise.all([extensionPlatform(), load()]);
if (first) createRoot(document.getElementById("root")!).render(<Provide platform={platform}><Card first={first} /></Provide>);
