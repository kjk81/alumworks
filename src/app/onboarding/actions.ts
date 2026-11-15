"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isLive } from "@/lib/supabase/env";

export async function createProfile(_prev: { error?: string } | undefined, form: FormData): Promise<{ error?: string }> {
  if (!isLive()) redirect("/feed");
  const sb = await createClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) redirect("/login");

  const kind = String(form.get("kind") ?? "");
  const name = String(form.get("name") ?? "").trim();
  if (!["student", "alumni", "recruiter"].includes(kind)) return { error: "Pick a role." };
  if (!name) return { error: "Add your name." };
  const num = (k: string) => Number(form.get(k)) || null;

  const { error } = await sb.from("profiles").insert({
    user_id: data.user.id,
    kind,
    name,
    headline: String(form.get("headline") ?? "").trim(),
    company: String(form.get("company") ?? "").trim(),
    city: String(form.get("city") ?? "") || null,
    grad_year: num("grad_year"),
    major: String(form.get("major") ?? "").trim(),
  });
  if (error) return { error: error.message };
  redirect("/feed");
}
