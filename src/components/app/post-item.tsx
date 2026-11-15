import { CalendarDays, Link2, MapPin } from "lucide-react";
import Link from "next/link";
import type { PostRow } from "@/lib/models";
import type { PersonCard } from "@/lib/queries/people";
import { AUDIENCE_LABEL, ago, OPP_LABEL, POST_KIND_LABEL, whenLine } from "@/lib/ui";
import type { Reaction } from "@/lib/vocab";
import { unslug } from "@/lib/vocab";
import { Avatar, Name, roleLine } from "./kit";
import { PostActions } from "./post-actions";

export function PostItem({ post, author, mine, meId, detail }: { post: PostRow; author?: PersonCard; mine: Reaction[]; meId: string | null; detail?: boolean }) {
  const a = author ?? { id: post.author_id, name: "A Jacket", kind: "alumni", avatar_url: null, grad_year: null, job_title: "", company: "", headline: "", major: "" };
  const label = [
    POST_KIND_LABEL[post.kind],
    post.opp_type && OPP_LABEL[post.opp_type],
    post.activity && unslug(post.activity),
    post.audience !== "all" && AUDIENCE_LABEL[post.audience],
  ].filter(Boolean).join(" · ");
  const Title = detail ? "h1" : "h2";
  return (
    <article className={`post hue-${post.kind}`}>
      <div className="label k">{label}</div>
      <div className="byline">
        <Avatar p={a} />
        <div>
          <div className="nm"><Name p={a} /></div>
          <div className="sub">{[roleLine(a), ago(post.created_at)].filter(Boolean).join(" · ")}</div>
        </div>
      </div>
      <Title className={detail ? "h1" : "h2"}>{detail ? post.title : <Link href={`/posts/${post.id}`}>{post.title}</Link>}</Title>
      {post.body && <p className={`body prose ${detail ? "" : "clamp"}`}>{post.body}</p>}
      <div className="meta">
        {post.company && <span>{post.company}</span>}
        {(post.location_text || post.remote) && <span><MapPin size={13} style={{ display: "inline", verticalAlign: "-2px" }} /> {[post.location_text, post.remote && "Remote OK"].filter(Boolean).join(" · ")}</span>}
        {post.happens_at && <span><CalendarDays size={13} style={{ display: "inline", verticalAlign: "-2px" }} /> {whenLine(post.happens_at)}</span>}
        {post.expires_at && <span>Closes {new Date(post.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" })}</span>}
        {post.apply_url && <a className="u" href={post.apply_url} target="_blank" rel="noreferrer"><Link2 size={13} style={{ display: "inline", verticalAlign: "-2px" }} /> Apply</a>}
        {post.event_id && <Link className="u" href={`/events/${post.event_id}`}>See the event</Link>}
        {post.group_id && !detail && <Link className="u" href={`/groups/${post.group_id}`}>Group post</Link>}
      </div>
      <PostActions post={post} mine={mine} isAuthor={meId === post.author_id} authorFirst={a.name.split(" ")[0] ?? ""} detail={detail} />
    </article>
  );
}
