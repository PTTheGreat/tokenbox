import { useCallback, useEffect, useRef, useState } from "react";
import type { Plan } from "../shared/protocol";
import { roomFor } from "../core/plan";
import { Button, Dialog, useAction, useApp } from "./parts";

/** What this account may hold, and how many more keys fit. Starts from what this device was last told, then asks. */
export function usePlan(open: boolean, keys: number) {
  const { account } = useApp();
  const [plan, setPlan] = useState<Plan | null>(null);
  const now = useRef(plan);
  now.current = plan;
  const ask = useCallback(async () => {
    const p = await account.plan();
    setPlan(p);
    return p;
  }, [account]);
  useEffect(() => {
    if (!open) return;
    const quietly = () => void ask().catch(() => {});
    void account.knownPlan().then((p) => p && !now.current && setPlan(p));
    quietly();
    // Coming back, perhaps from buying it on the phone.
    const back = () => document.visibilityState === "visible" && now.current?.limit != null && quietly();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [open, account, ask]);
  return { plan, room: roomFor(plan, keys), ask };
}

/** "I've bought it": looks again, and says so when there is nothing yet. */
export function Bought({ ask, onDone, className }: { ask: () => Promise<Plan | null>; onDone: () => void; className?: string }) {
  const { t, toast } = useApp();
  const a = useAction();
  return (
    <Button
      className={className}
      busy={a.busy}
      onClick={() =>
        void a.run(async () => {
          const p = await ask();
          if (p?.limit != null) return toast(t.up_not_yet);
          toast(t.up_done);
          onDone();
        })
      }
    >
      {t.up_bought}
    </Button>
  );
}

/** The lifetime version. It's sold in the iPhone app, and unlocks every app that opens this vault. */
export function Upgrade({ plan, room, ask, onClose }: { plan: Plan; room: number; ask: () => Promise<Plan | null>; onClose: () => void }) {
  const { t } = useApp();
  return (
    <Dialog title={room ? t.up_t : t.up_full(plan.limit!)} onClose={onClose} narrow>
      <p className="muted">{room ? t.up_free(plan.limit!) : t.up_full_b}</p>
      <div className="up">
        <b>{t.up_what}</b>
        <p>{t.up_what_b}</p>
      </div>
      <p className="hint">{t.up_where}</p>
      <footer>
        <Button onClick={onClose}>{t.close}</Button>
        <Bought className="primary" ask={ask} onDone={onClose} />
      </footer>
    </Dialog>
  );
}
