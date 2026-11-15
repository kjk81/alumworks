import type { Metadata } from "next";
import Link from "next/link";
import { JoinButton } from "@/components/app/controls";
import { NewGroupButton } from "@/components/app/create";
import { Empty } from "@/components/app/kit";
import { vocabulary } from "@/lib/queries/discovery";
import { myGroups, recommendGroups } from "@/lib/queries/groups";
import { getMe } from "@/lib/queries/people";
import { AUDIENCE_LABEL } from "@/lib/ui";
import { unslug } from "@/lib/vocab";

export const metadata: Metadata = { title: "Groups" };

const mark = (name: string) => name.replace(/^GT\s+/i, "").split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

export default async function GroupsPage() {
  const [me, mine, recs, vocab] = await Promise.all([getMe(), myGroups(), recommendGroups(12), vocabulary()]);
  const city = (c: string | null) => vocab.cities.find((x) => x.code === c)?.name;
  const topic = (t: string | null) => (t ? vocab.interests.find((i) => i.slug === t)?.label ?? unslug(t) : null);
  const mineIds = new Set(mine.map((m) => m.group.id));

  return (
    <main className="page cols-2">
      <section>
        <div className="page-head">
          <div><h1 className="h1">Groups</h1><p className="muted">Alumni clubs, city chapters and crews that actually meet up.</p></div>
          {me && <NewGroupButton cities={vocab.cities} myCity={me.city} myKind={me.kind} interests={vocab.interests} />}
        </div>
        <h2 className="label" style={{ marginBottom: 4 }}>Picked for you</h2>
        {recs.filter((g) => !mineIds.has(g.id)).length ? recs.filter((g) => !mineIds.has(g.id)).map((g) => (
          <div key={g.id} className="gitem">
            <span className="gmark" aria-hidden>{mark(g.name)}</span>
            <div style={{ minWidth: 0 }}>
              <Link href={`/groups/${g.id}`} className="h3">{g.name}</Link>
              <div className="sm muted">{[topic(g.topic), city(g.city), `${g.member_count} members`, g.audience !== "all" && AUDIENCE_LABEL[g.audience], g.join_policy === "invite" && "Invite only"].filter(Boolean).join(" · ")}</div>
              {g.description && <p className="sm clamp" style={{ marginTop: 4 }}>{g.description}</p>}
              {g.reasons.length > 0 && <div className="reason">{g.reasons.join(" · ")}</div>}
            </div>
            <JoinButton groupId={g.id} policy={g.join_policy} small />
          </div>
        )) : <Empty title="No suggestions right now">Add interests and a city to your profile, or start a group yourself.</Empty>}
      </section>
      <aside className="sticky">
        <div className="side-h"><span className="label">Your groups</span></div>
        {mine.length ? mine.map(({ group: g, role }) => (
          <Link key={g.id} href={`/groups/${g.id}`} className="list-link">
            <span>{g.name}</span>
            <span className="muted xs">{role !== "member" ? role : `${g.member_count}`}</span>
          </Link>
        )) : <p className="sm muted">You haven’t joined any groups yet.</p>}
      </aside>
    </main>
  );
}
