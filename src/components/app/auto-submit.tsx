"use client";

import { ChevronDown } from "lucide-react";

/** A pill-shaped select that submits its GET form as soon as it changes. */
export function PillSelect({ name, value, label, options }: { name: string; value: string; label: string; options: [string, string][] }) {
  return (
    <span className="pill-select">
      <select name={name} defaultValue={value} aria-label={label} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <ChevronDown size={18} strokeWidth={2} aria-hidden />
    </span>
  );
}
