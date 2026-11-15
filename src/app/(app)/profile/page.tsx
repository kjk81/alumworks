"use client";

import { useApp } from "@/components/store";
import { ProfileCard } from "@/components/ui";
import { INTERESTS } from "@/lib/types";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SLOTS = [["am", "Morning"], ["pm", "Afternoon"], ["eve", "Evening"]] as const;

export default function ProfilePage() {
  const a = useApp();
  const avail = a.me.avail ?? ["Tue-eve", "Thu-eve", "Sat-am"];
  return (
    <div className="layout">
      <div><ProfileCard p={a.me} mine /></div>
      <div className="stack">
        <div className="card side">
          <h3>Availability</h3>
          <p className="muted sm" style={{ margin: 0 }}>Alumni see when you are free to chat. Tap to toggle.</p>
          <div className="scroll-x">
            <div className="avail">
              <span></span>
              {DAYS.map((d) => <span key={d}>{d}</span>)}
              {SLOTS.map(([s, label]) => (
                <div key={s} style={{ display: "contents" }}>
                  <span style={{ textAlign: "left" }}>{label}</span>
                  {DAYS.map((d) => (
                    <button key={d} className={avail.includes(`${d}-${s}`) ? "on" : ""} onClick={() => a.toggleAvail(`${d}-${s}`)} aria-label={`${d} ${s}`} />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="card side">
          <h3>Interests</h3>
          <div className="row wrap" style={{ gap: 8 }}>
            {INTERESTS.map((i) => (
              <button key={i} className={`chip ${a.me.int.includes(i) ? "on" : ""}`} onClick={() => a.toggleInterest(i)}>{i}</button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
