"use server";

import { check, run } from "@/lib/server/action";
import type { Prompt } from "@/lib/models";

/** Editable profile fields (kind, user_id and verified_at are not user-editable; the database enforces that). */
export type ProfilePatch = Partial<{
  firstName: string;
  lastName: string;
  pronouns: string;
  avatarUrl: string | null;
  headline: string;
  bio: string;
  jobTitle: string;
  company: string;
  industry: string;
  city: string | null;
  college: string | null;
  major: string;
  degree: string;
  gradYear: number | null;
  interests: string[];
  openTo: string[];
  downFor: string[];
  availability: string[];
  prompts: Prompt[];
  hometown: string;
  socials: Record<string, string>;
  discoverable: boolean;
}>;

const COLUMNS: Record<keyof ProfilePatch, string> = {
  firstName: "first_name",
  lastName: "last_name",
  pronouns: "pronouns",
  avatarUrl: "avatar_url",
  headline: "headline",
  bio: "bio",
  jobTitle: "job_title",
  company: "company",
  industry: "industry",
  city: "city",
  college: "college",
  major: "major",
  degree: "degree",
  gradYear: "grad_year",
  interests: "interests",
  openTo: "open_to",
  downFor: "down_for",
  availability: "availability",
  prompts: "prompts",
  hometown: "hometown",
  socials: "socials",
  discoverable: "discoverable",
};

export async function saveProfile(p: ProfilePatch) {
  return run(async (sb, me) => {
    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(p)) if (v !== undefined && k in COLUMNS) patch[COLUMNS[k as keyof ProfilePatch]] = v;
    if (Object.keys(patch).length) check(await sb.from("profiles").update(patch).eq("id", me));
  });
}

/** Last onboarding step: join the picked groups (from recommend_groups) and mark onboarding done. */
export async function completeOnboarding(groupIds: string[]) {
  return run(async (sb, me) => {
    const joined = groupIds.length ? (check(await sb.rpc("join_groups", { p_groups: groupIds })) as number) : 0;
    check(await sb.from("profiles").update({ onboarded_at: new Date().toISOString() }).eq("id", me));
    return joined;
  });
}
