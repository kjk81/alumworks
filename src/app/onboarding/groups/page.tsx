import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthFrame } from "@/components/app/auth-frame";
import { vocabulary } from "@/lib/queries/discovery";
import { recommendGroups } from "@/lib/queries/groups";
import { getMe } from "@/lib/queries/people";
import { isLive } from "@/lib/supabase/env";
import { PickGroups } from "./pick";

export const metadata: Metadata = { title: "Pick your groups" };
export const dynamic = "force-dynamic";

export default async function OnboardingGroupsPage() {
  if (!isLive()) redirect("/feed");
  const me = await getMe();
  if (!me) redirect("/onboarding");
  if (me.onboarded_at) redirect("/feed");
  const [groups, vocab] = await Promise.all([recommendGroups(12), vocabulary()]);
  const city = (c: string | null) => vocab.cities.find((x) => x.code === c)?.name ?? null;
  return (
    <AuthFrame wide>
      <h1 className="h1">Find your people</h1>
      <p className="muted" style={{ margin: "6px 0 20px" }}>Step 2 of 2. Groups are where meetups get planned. The ones checked fit you best; join as many as you like.</p>
      <PickGroups groups={groups.map((g) => ({ ...g, cityName: city(g.city) }))} />
    </AuthFrame>
  );
}
