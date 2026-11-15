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
  const { data: cities } = await sb.from("cities").select("code,name").order("name");
  const gt = (data.user.email ?? "").toLowerCase().endsWith("@gatech.edu");
  return <OnboardingForm cities={cities ?? []} gt={gt} />;
}
