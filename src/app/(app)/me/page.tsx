import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { vocabulary } from "@/lib/queries/discovery";
import { getMe } from "@/lib/queries/people";
import { ProfileEditor } from "./editor";

export const metadata: Metadata = { title: "Edit profile" };

export default async function MePage() {
  const [me, vocab] = await Promise.all([getMe(), vocabulary()]);
  if (!me) redirect("/feed");
  return (
    <main className="page" style={{ maxWidth: 760 }}>
      <div className="page-head">
        <div><h1 className="h1">Your profile</h1><p className="muted">What alumni and students see when they find you.</p></div>
        <Link href={`/people/${me.id}`} className="btn line">View profile</Link>
      </div>
      <ProfileEditor me={me} cities={vocab.cities} colleges={vocab.colleges} interests={vocab.interests} />
    </main>
  );
}
