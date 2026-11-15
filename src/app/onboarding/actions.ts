"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isLive } from "@/lib/supabase/env";

// Students: @gatech.edu account (enforced in the database). Alumni: any email, plus student ID, last name and grad year.
export async function createProfile(_prev: { error?: string } | undefined, form: FormData): Promise<{ error?: string }> {
  if (!isLive()) redirect("/feed");
  const sb = await createClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) redirect("/login");

  const s = (k: string) => String(form.get(k) ?? "").trim();
  const kind = s("kind");
  if (!["student", "alumni"].includes(kind)) return { error: "Pick student or alumni." };
  if (!s("first_name")) return { error: "Add your first name." };
  const studentId = s("student_id").replace(/\D/g, "") || null;
  const gradYear = /^\d{4}$/.test(s("grad_year")) ? Number(s("grad_year")) : null;
  if (kind === "alumni" && (!s("last_name") || !studentId || !gradYear)) {
    return { error: "Alumni sign up with student ID, last name and graduation year." };
  }

  const { error } = await sb.rpc("create_my_profile", {
    p_kind: kind,
    p_first_name: s("first_name"),
    p_last_name: s("last_name"),
    p_grad_year: gradYear,
    p_student_id: studentId,
    p_city: s("city") || null,
    p_college: s("college") || null,
    p_major: s("major"),
    p_headline: s("headline"),
    p_company: s("company"),
  });
  if (error) return { error: error.message };
  redirect("/feed");
}
