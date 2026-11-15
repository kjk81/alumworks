"use client";

import { useState } from "react";
import { useApp } from "@/components/store";
import { PersonCard } from "@/components/ui";

const OPEN = ["Mentoring", "Hiring", "Coffee", "Investing", "Internship", "Co-op", "Full-time"];

export default function DirectoryPage() {
  const a = useApp();
  const [q, setQ] = useState("");
  const [who, setWho] = useState<"alumni" | "students">(a.role === "student" ? "alumni" : "students");
  const [city, setCity] = useState("");
  const [open, setOpen] = useState("");
  const [sort, setSort] = useState("name");

  const ql = q.toLowerCase();
  const rows = a.people
    .filter(
      (p) =>
        !p.official &&
        p.id !== a.me.id &&
        !!p.stu === (who === "students") &&
        (!ql || `${p.name} ${p.co} ${p.role} ${p.int.join(" ")}`.toLowerCase().includes(ql)) &&
        (!city || p.city === city) &&
        (!open || p.open.includes(open)),
    )
    .sort((x, y) => (sort === "yr" ? (y.yr ?? 0) - (x.yr ?? 0) : sort === "dist" ? a.dist(x.city) - a.dist(y.city) : x.name.localeCompare(y.name)));

  return (
    <>
      <div className="fil">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, company, role or interest" aria-label="Search directory" />
        <select value={who} onChange={(e) => setWho(e.target.value as "alumni" | "students")} aria-label="Who">
          <option value="alumni">Alumni</option>
          <option value="students">Students</option>
        </select>
        <select value={city} onChange={(e) => setCity(e.target.value)} aria-label="City">
          <option value="">All cities</option>
          {a.cities.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
        <select value={open} onChange={(e) => setOpen(e.target.value)} aria-label="Open to">
          <option value="">Open to anything</option>
          {OPEN.map((o) => <option key={o}>{o}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
          <option value="name">Sort: name</option>
          <option value="yr">Sort: class year</option>
          <option value="dist">Sort: distance</option>
        </select>
      </div>
      <div className="grid">
        {rows.map((p) => <PersonCard key={p.id} p={p} />)}
        {rows.length === 0 && <div className="muted">No {who} match those filters.</div>}
      </div>
    </>
  );
}
