"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { distText, streetViewUrl } from "@/lib/geo";
import { useApp } from "@/components/store";
import { ActBtn, Icon, ItemCard, cover, unit } from "@/components/ui";
import { INTERESTS, type Item } from "@/lib/types";

const SwarmMap = dynamic(() => import("@/components/map"), { ssr: false, loading: () => <div className="mapbox" /> });

export default function DiscoverPage() {
  const a = useApp();
  return (
    <>
      <div className="card interest">
        <h3>I&apos;m into…</h3>
        <div className="row wrap" style={{ gap: 8 }}>
          {INTERESTS.map((i) => <button key={i} className="chip" onClick={() => a.startInterest(i)}>{i}</button>)}
        </div>
        <p className="muted sm" style={{ margin: "10px 0 0" }}>
          Tap one. You join the nearest group, or start one and invite everyone with the same interest in {a.city(a.home).name}.
        </p>
      </div>
      <div className="row wrap" style={{ justifyContent: "space-between", marginBottom: 16 }}>
        <div className="seg">
          <button className={a.disc === "list" ? "on" : ""} onClick={() => a.setDisc("list")}><Icon n="list" s={16} /> List</button>
          <button className={a.disc === "map" ? "on" : ""} onClick={() => a.setDisc("map")}><Icon n="map" s={16} /> Map</button>
        </div>
        <label className="row sm muted">
          You are in
          <select className="field" style={{ width: "auto" }} value={a.home} onChange={(e) => a.setHome(e.target.value)}>
            {a.cities.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
        </label>
      </div>
      {a.disc === "list" ? <Shelves /> : <MapView />}
    </>
  );
}

function Shelf({ title, items, extra }: { title: string; items: Item[]; extra?: React.ReactNode }) {
  return (
    <section className="shelf">
      <h2>{title}</h2>
      {extra}
      <div className="rowscroll">
        {items.map((it) => <ItemCard key={it.id} it={it} />)}
        {items.length === 0 && <p className="muted">Nothing here yet.</p>}
      </div>
    </section>
  );
}

function Shelves() {
  const a = useApp();
  const [jtag, setJtag] = useState("all");
  const ev = a.items.filter((i) => i.kind === "event");
  const gr = a.items.filter((i) => i.kind === "group");
  const mine = a.me.int.map((i) => i.toLowerCase());
  const near = (x: Item, y: Item) => a.dist(x.city) - a.dist(y.city) || y.n - x.n;
  const jobs = a.items.filter((i) => i.kind === "job" && (jtag === "all" || i.tag === jtag)).sort(near);
  const tags = [["all", "All"], ["internship", "Internships"], ["full-time", "Full-time"], ["co-op", "Co-ops"], ["mentorship", "Mentorships"]];
  return (
    <>
      <Shelf title="Most popular alumni events" items={[...ev].sort((x, y) => y.n - x.n).slice(0, 8)} />
      <Shelf title="Closest to you" items={[...a.items].sort(near).slice(0, 8)} />
      <Shelf title="Recommended for your interests" items={a.items.filter((i) => mine.includes(i.tag)).slice(0, 8)} />
      <Shelf title="Popular local groups" items={[...gr].sort((x, y) => a.dist(x.city) - a.dist(y.city)).slice(0, 8)} />
      <Shelf
        title="Roles and mentorships"
        items={jobs}
        extra={
          <div className="row wrap" style={{ gap: 8, marginBottom: 12 }}>
            {tags.map(([k, l]) => <button key={k} className={`chip ${jtag === k ? "on" : ""}`} onClick={() => setJtag(k)}>{l}</button>)}
          </div>
        }
      />
    </>
  );
}

function MapView() {
  const a = useApp();
  const [type, setType] = useState("all");
  const [radius, setRadius] = useState(99999);
  const [sort, setSort] = useState("distance");

  const vis = useMemo(
    () => a.items.filter((i) => (type === "all" || i.kind === type) && a.dist(i.city) <= radius),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [a.items, type, radius, a.home],
  );
  const list = [...vis].sort((x, y) => (sort === "popular" ? y.n - x.n : a.dist(x.city) - a.dist(y.city) || y.n - x.n));
  const s = a.sel ? a.item(a.sel) : undefined;

  return (
    <div className="mapwrap">
      <SwarmMap items={vis} cities={a.cities} home={a.city(a.home)} sel={a.sel} focus={a.focus} onPickAction={a.setSel} onLocateAction={a.setHome} />
      <aside className="mapside">
        <div className="card side">
          <div className="row wrap" style={{ gap: 6, marginBottom: 10 }}>
            {[["all", "All"], ["event", "Events"], ["group", "Groups"], ["job", "Jobs"]].map(([k, l]) => (
              <button key={k} className={`chip ${type === k ? "on" : ""}`} onClick={() => setType(k)}>{l}</button>
            ))}
          </div>
          <div className="row">
            <select className="field" value={radius} onChange={(e) => setRadius(+e.target.value)} aria-label="Distance">
              <option value={99999}>Any distance</option>
              <option value={50}>Within 50 mi</option>
              <option value={500}>Within 500 mi</option>
              <option value={1500}>Within 1,500 mi</option>
            </select>
            <select className="field" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
              <option value="distance">Closest</option>
              <option value="popular">Most popular</option>
            </select>
          </div>
        </div>
        {s && (
          <div className="card detail">
            <div className="sq" style={{ width: "100%", height: 70, borderRadius: 14, ...cover(s.title) }} />
            <span className="tag" style={{ alignSelf: "flex-start" }}>{s.kind} · {s.tag}</span>
            <h3>{s.title}</h3>
            <span className="muted sm">{s.when}</span>
            <span className="muted sm"><Icon n="pin" s={13} /> {a.city(s.city).name} · {distText(a.dist(s.city))} · <b>{s.n}</b> {unit(s)}</span>
            <div className="row wrap">
              <ActBtn it={s} />
              <button className="btn ghost sm" onClick={() => a.openModal({ t: "item", id: s.id })}>Details</button>
              <a className="btn ghost sm" href={streetViewUrl(s.lat, s.lng)} target="_blank" rel="noopener noreferrer"><Icon n="pin" s={14} /> Street view</a>
            </div>
          </div>
        )}
        <div className="card list">
          {list.map((it) => (
            <button key={it.id} className="mini" onClick={() => a.showOnMap(it.id)} style={{ font: "inherit", color: "inherit", cursor: "pointer" }}>
              <div className="sq" style={cover(it.title)} />
              <div style={{ minWidth: 0, flex: 1, textAlign: "left" }}>
                <b className="sm">{it.title}</b>
                <div className="muted sm">{a.city(it.city).name} · {distText(a.dist(it.city))} · {it.n}</div>
              </div>
            </button>
          ))}
          {list.length === 0 && <p className="muted">Nothing in range.</p>}
        </div>
      </aside>
    </div>
  );
}
