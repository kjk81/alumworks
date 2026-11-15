"use client";

import { Check } from "lucide-react";
import { useState, useTransition } from "react";
import { completeOnboarding } from "@/app/actions/profile";
import type { GroupRec } from "@/lib/models";
import { humanError } from "@/lib/ui";

type G = GroupRec & { cityName: string | null };

export function PickGroups({ groups }: { groups: G[] }) {
  const [picked, setPicked] = useState<string[]>(() => groups.filter((g) => g.join_policy === "open" && g.reasons.length).slice(0, 3).map((g) => g.id));
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const name = (id: string) => groups.find((g) => g.id === id)?.name ?? id;

  const finish = (ids: string[]) =>
    start(async () => {
      setErr("");
      const r = await completeOnboarding(ids);
      if (!r.ok) return setErr(humanError(r.error));
      const failed = r.data?.failed ?? [];
      if (failed.length) sessionStorage.setItem("swarm-flash", `Couldn’t join ${failed.map((f) => name(f.group_id)).join(", ")}: ${failed[0].error}`);
      const next = sessionStorage.getItem("swarm-next");
      sessionStorage.removeItem("swarm-next");
      location.href = next && /^\/(?!\/)/.test(next) ? next : "/feed";
    });

  return (
    <div className="form">
      {groups.length ? (
        <div role="group" aria-label="Groups to join">
          {groups.map((g) => {
            const on = picked.includes(g.id);
            const invite = g.join_policy === "invite";
            return (
              <label key={g.id} className={`pick ${on ? "on" : ""} ${invite ? "off" : ""}`}>
                <input type="checkbox" className="sr-only" checked={on} disabled={invite} onChange={() => setPicked((l) => (on ? l.filter((x) => x !== g.id) : [...l, g.id]))} />
                <span className="box" aria-hidden>{on && <Check size={14} strokeWidth={3} />}</span>
                <span style={{ minWidth: 0 }}>
                  <b>{g.name}</b>
                  <span className="sm muted" style={{ display: "block" }}>{[g.cityName, `${g.member_count} members`, invite && "Invite only"].filter(Boolean).join(" · ")}</span>
                  {g.reasons.length > 0 && <span className="reason" style={{ display: "block" }}>{g.reasons.join(" · ")}</span>}
                </span>
              </label>
            );
          })}
        </div>
      ) : (
        <p className="sm muted">No groups to suggest yet. You can start one later from Groups.</p>
      )}
      {err && <p className="sm alert" role="alert">{err}</p>}
      <div className="row" style={{ justifyContent: "space-between" }}>
        <button type="button" className="btn quiet" disabled={pending} onClick={() => finish([])}>Skip for now</button>
        <button type="button" className="btn" disabled={pending} onClick={() => finish(picked)}>
          {pending ? "Joining…" : picked.length ? `Join ${picked.length} and continue` : "Continue"}
        </button>
      </div>
    </div>
  );
}
