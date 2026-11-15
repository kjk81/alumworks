"use server";

import { mapPins, type Bbox } from "@/lib/queries/discovery";
import { searchPeople } from "@/lib/queries/people";
import type { Pin } from "@/lib/models";

/** Client-side reads (map panning, invite picker). Both run as the signed-in user, so RLS still applies. */
export async function pinsIn(box: Bbox, kinds: Pin["kind"][], q?: string) {
  return mapPins(box, { kinds, q: q || undefined, limit: 400 });
}

export async function findPeople(q: string) {
  if (!q.trim()) return [];
  return searchPeople({ q, limit: 8 });
}
