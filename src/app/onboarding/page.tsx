import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isLive } from "@/lib/supabase/env";
import { OnboardingForm } from "./form";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  if (!isLive()) redirect("/feed");
  const sb = await createClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) redirect("/login");
  const { data: mine } = await sb.from("profiles").select("id").eq("user_id", data.user.id).maybeSingle();
  if (mine) redirect("/feed");
  const [{ data: cities }, { data: colleges }] = await Promise.all([
    sb.from("cities").select("code,name").order("name"),
    sb.from("colleges").select("code,name").order("name"),
  ]);
  const gt = (data.user.email ?? "").toLowerCase().endsWith("@gatech.edu");
  return <OnboardingForm cities={cities ?? []} colleges={colleges ?? []} gt={gt} />;
}
