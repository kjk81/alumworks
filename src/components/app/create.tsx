"use client";

import { CalendarPlus, Download, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createEvent, createEventSeries } from "@/app/actions/events";
import { createGroup } from "@/app/actions/groups";
import { addCalendar, importEventLink } from "@/app/actions/imports";
import type { CityRow, InterestRow } from "@/lib/models";
import { addDays, atLocal, localYmd, WEEKDAYS } from "@/lib/time";
import { AUDIENCE_LABEL } from "@/lib/ui";
import type { Audience, ProfileKind } from "@/lib/vocab";
import { useAct } from "./act";
import { Sheet } from "./sheet";

type Ctx = { cities: CityRow[]; myCity: string | null; myKind: ProfileKind; interests?: InterestRow[] };

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const audiencesFor = (k: ProfileKind): Audience[] => (k === "official" ? ["all", "alumni", "student"] : ["all", k as Audience]);
const cityOf = (cities: CityRow[], code: string) => cities.find((c) => c.code === code);

function CitySelect({ cities, value, name = "city", optional }: { cities: CityRow[]; value: string | null; name?: string; optional?: boolean }) {
  return (
    <label className="fl">City
      <select className="field" name={name} defaultValue={value ?? ""}>
        {optional && <option value="">No city (online)</option>}
        {cities.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
      </select>
    </label>
  );
}

// ---------- groups ----------

export function NewGroupButton({ cities, myCity, myKind, interests = [] }: Ctx) {
  const [open, setOpen] = useState(false);
  const { act, pending } = useAct();
  const router = useRouter();
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const c = cityOf(cities, str(fd, "city"));
    act(
      () => createGroup({
        name: str(fd, "name"), description: str(fd, "description"), topic: str(fd, "topic") || undefined, city: c?.code ?? null,
        lat: c?.lat, lng: c?.lon, audience: str(fd, "audience") as Audience, joinPolicy: fd.get("invite") === "on" ? "invite" : "open",
      }),
      { ok: "Group created", refresh: false, then: (r) => r && router.push(`/groups/${r.id}`) },
    );
  };
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}><Plus size={15} /> Start a group</button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Start a group">
        <form className="form" onSubmit={submit}>
          <label className="fl">Name<input className="field" name="name" required maxLength={80} placeholder="GT Climbers of Midtown" autoFocus /></label>
          <label className="fl">What it’s for<textarea className="field" name="description" rows={3} maxLength={1000} placeholder="Who should join, and what you do together" /></label>
          <div className="grid2">
            <label className="fl">Topic
              <select className="field" name="topic" defaultValue="">
                <option value="">None</option>
                {interests.map((i) => <option key={i.slug} value={i.slug}>{i.label}</option>)}
              </select>
            </label>
            <CitySelect cities={cities} value={myCity} optional />
          </div>
          <label className="fl">Who can see it
            <select className="field" name="audience" defaultValue="all">{audiencesFor(myKind).map((a) => <option key={a} value={a}>{AUDIENCE_LABEL[a]}</option>)}</select>
          </label>
          <label className="row" style={{ gap: 8 }}><input type="checkbox" name="invite" /> Invite only (people need an invite to join)</label>
          <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn" disabled={pending}>{pending ? "Creating…" : "Create group"}</button></div>
        </form>
      </Sheet>
    </>
  );
}

// ---------- events ----------

export function NewEventButton({ cities, myCity, myKind, groupId, label = "Host an event" }: Ctx & { groupId?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const { act, pending } = useAct();
  const router = useRouter();
  const tzFor = (code: string) => cityOf(cities, code)?.tz ?? "America/New_York";
  const today = localYmd(new Date(), tzFor(myCity ?? "ATL"));

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const c = cityOf(cities, str(fd, "city"));
    const base = {
      title: str(fd, "title"), description: str(fd, "description"), venueName: str(fd, "venue"), address: str(fd, "address"),
      city: c?.code ?? null, lat: c?.lat, lng: c?.lon, groupId, audience: str(fd, "audience") as Audience,
    };
    const vis = str(fd, "visibility");
    if (repeat) {
      return act(
        () => createEventSeries({
          ...base, weekday: Number(str(fd, "weekday")), startTime: str(fd, "time"), durationMinutes: Number(str(fd, "duration")) || 120,
          intervalWeeks: Number(str(fd, "every")) || 1, startsOn: str(fd, "date") || undefined, tz: c?.tz, visibility: vis === "group" ? "group" : "public",
        }),
        { ok: "Recurring meetup created. The next 8 weeks are on the calendar.", then: () => setOpen(false) },
      );
    }
    const tz = tzFor(str(fd, "city"));
    const start = atLocal(str(fd, "date"), str(fd, "time"), tz);
    if (start.getTime() < Date.now()) return act(async () => ({ ok: false as const, error: "Pick a time in the future." }));
    const endT = str(fd, "end");
    const cap = Number(str(fd, "capacity"));
    act(
      () => createEvent({
        ...base, startsAt: start.toISOString(), endsAt: endT ? atLocal(str(fd, "date"), endT, tz).toISOString() : undefined,
        visibility: (vis || "public") as "public" | "group" | "private", capacity: cap > 0 ? cap : undefined,
      }),
      { ok: "Event created. You’re marked going.", refresh: false, then: (id) => id && router.push(`/events/${id}`) },
    );
  };

  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}><CalendarPlus size={15} /> {label}</button>
      <Sheet open={open} onClose={() => setOpen(false)} title={repeat ? "New recurring meetup" : "New event"}>
        <form className="form" onSubmit={submit}>
          <div className="chips" role="radiogroup" aria-label="Event type">
            <button type="button" role="radio" aria-checked={!repeat} className={`chip ${!repeat ? "on" : ""}`} onClick={() => setRepeat(false)}>One time</button>
            <button type="button" role="radio" aria-checked={repeat} className={`chip ${repeat ? "on" : ""}`} onClick={() => setRepeat(true)}>Repeats weekly</button>
          </div>
          <label className="fl">Title<input className="field" name="title" required maxLength={120} placeholder={repeat ? "Saturday run club" : "Alumni happy hour at Ponce City"} autoFocus /></label>
          {repeat ? (
            <div className="grid3">
              <label className="fl">Day<select className="field" name="weekday" defaultValue="6">{WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
              <label className="fl">Time<input className="field" name="time" type="time" required defaultValue="08:00" /></label>
              <label className="fl">Every
                <select className="field" name="every" defaultValue="1"><option value="1">week</option><option value="2">2 weeks</option><option value="4">4 weeks</option></select>
              </label>
              <label className="fl">Length<select className="field" name="duration" defaultValue="120"><option value="60">1 hour</option><option value="90">90 min</option><option value="120">2 hours</option><option value="180">3 hours</option></select></label>
              <label className="fl">Starting<input className="field" name="date" type="date" min={today} defaultValue={today} /></label>
            </div>
          ) : (
            <div className="grid3">
              <label className="fl">Date<input className="field" name="date" type="date" required min={today} defaultValue={addDays(today, 3)} /></label>
              <label className="fl">Starts<input className="field" name="time" type="time" required defaultValue="18:30" /></label>
              <label className="fl">Ends<input className="field" name="end" type="time" /></label>
            </div>
          )}
          <div className="grid2">
            <CitySelect cities={cities} value={myCity ?? "ATL"} />
            <label className="fl">Venue<input className="field" name="venue" placeholder="Bar, park, office…" /></label>
          </div>
          <label className="fl">Address<input className="field" name="address" /></label>
          <label className="fl">Details<textarea className="field" name="description" rows={3} maxLength={4000} /></label>
          <div className="grid2">
            <label className="fl">Who’s invited
              <select className="field" name="audience" defaultValue="all">{audiencesFor(myKind).map((a) => <option key={a} value={a}>{AUDIENCE_LABEL[a]}</option>)}</select>
            </label>
            <label className="fl">Listed
              <select className="field" name="visibility" defaultValue="public">
                <option value="public">Public in AlumWorks</option>
                {groupId && <option value="group">Group members only</option>}
                {!repeat && <option value="private">Invite only</option>}
              </select>
            </label>
          </div>
          {!repeat && <label className="fl" style={{ maxWidth: 200 }}>Capacity<span className="hint">Optional</span><input className="field" name="capacity" type="number" min={1} /></label>}
          <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn" disabled={pending}>{pending ? "Creating…" : repeat ? "Create meetup" : "Create event"}</button></div>
        </form>
      </Sheet>
    </>
  );
}

// ---------- imports ----------

export function ImportButton({ cities, myCity, groupId }: Omit<Ctx, "myKind"> & { groupId?: string }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"link" | "calendar">(groupId ? "calendar" : "link");
  const [needsTime, setNeedsTime] = useState(false);
  const { act, pending } = useAct();
  const router = useRouter();

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const url = str(fd, "url");
    const city = str(fd, "city") || undefined;
    if (mode === "calendar") {
      return act(() => addCalendar(url, { name: str(fd, "name"), city, groupId }), {
        ok: (r) => `Calendar added: ${r?.imported ?? 0} event${r?.imported === 1 ? "" : "s"} imported`,
        then: () => setOpen(false),
      });
    }
    const date = str(fd, "date");
    const tz = cityOf(cities, city ?? "")?.tz ?? "America/New_York";
    act(
      async () => {
        const r = await importEventLink(url, { city, title: str(fd, "title") || undefined, startsAt: date ? atLocal(date, str(fd, "time") || "18:00", tz).toISOString() : undefined });
        if (!r.ok && /start|title/i.test(r.error)) setNeedsTime(true);
        return r;
      },
      { ok: "Imported. You’re marked going.", refresh: false, then: (id) => id && router.push(`/events/${id}`) },
    );
  };

  return (
    <>
      <button className="btn line" onClick={() => setOpen(true)}><Download size={15} /> Import</button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Bring in an outside event">
        <form className="form" onSubmit={submit}>
          <div className="chips" role="radiogroup" aria-label="Import type">
            <button type="button" role="radio" aria-checked={mode === "link"} className={`chip ${mode === "link" ? "on" : ""}`} onClick={() => setMode("link")}>One event link</button>
            <button type="button" role="radio" aria-checked={mode === "calendar"} className={`chip ${mode === "calendar" ? "on" : ""}`} onClick={() => setMode("calendar")}>A whole calendar</button>
          </div>
          <p className="sm muted">
            {mode === "link"
              ? "Paste a Luma, Eventbrite or Partiful page. It shows up in AlumWorks with you marked going, so other Jackets see who’s headed there."
              : "Paste an iCal link (Luma calendar, public Google Calendar .ics). Its events import now and stay synced daily."}
          </p>
          <label className="fl">{mode === "link" ? "Event link" : "Calendar link"}
            <input className="field" name="url" required placeholder={mode === "link" ? "https://lu.ma/…" : "https://… or webcal://…"} autoFocus />
          </label>
          {mode === "calendar" && <label className="fl">Name<span className="hint">Optional</span><input className="field" name="name" placeholder="ATL Tech Week" /></label>}
          <CitySelect cities={cities} value={myCity} optional />
          {mode === "link" && needsTime && (
            <div className="panel wash form">
              <p className="sm">That page didn’t say everything we need. Fill in what’s missing.</p>
              <label className="fl">Title<input className="field" name="title" /></label>
              <div className="grid2">
                <label className="fl">Date<input className="field" name="date" type="date" /></label>
                <label className="fl">Time<input className="field" name="time" type="time" defaultValue="18:00" /></label>
              </div>
            </div>
          )}
          <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn" disabled={pending}>{pending ? "Importing…" : "Import"}</button></div>
        </form>
      </Sheet>
    </>
  );
}
