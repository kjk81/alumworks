import { CalendarDays, Link2, MapPin } from "lucide-react";
import Link from "next/link";
import type { PostRow } from "@/lib/models";
import type { PersonCard } from "@/lib/queries/people";
import { formatClock } from "@/lib/time";
import { AUDIENCE_LABEL, OPP_LABEL, POST_KIND_LABEL, slashDate, whenLine } from "@/lib/ui";
import type { Reaction } from "@/lib/vocab";
import { unslug } from "@/lib/vocab";
import { Avatar, yearMajor } from "./kit";
import { PostActions } from "./post-actions";

export function PostItem({ post, author, mine, meId, detail }: { post: PostRow; author?: PersonCard; mine: Reaction[]; meId: string | null; detail?: boolean }) {
  const a = author ?? { id: post.author_id, name: "A Jacket", kind: "alumni", avatar_url: null, grad_year: null, job_title: "", company: "", headline: "", major: "" };
  const tags = [
    POST_KIND_LABEL[post.kind],
    post.opp_type && OPP_LABEL[post.opp_type],
    post.activity && unslug(post.activity),
    post.audience !== "all" && AUDIENCE_LABEL[post.audience],
  ].filter(Boolean) as string[];
  const Title = detail ? "h1" : "h2";
  const stamp = `${slashDate(post.created_at)} | ${formatClock(new Date(post.created_at))}`;
  return (
    <article className={`post hue-${post.kind}`}>
      <div className="byline">
        <Avatar p={a} size={22} />
        <Link href={`/people/${a.id}`} className="nm">{a.name}</Link>
        <span className="yr">{yearMajor(a)}</span>
        <span className="tags">{tags.map((t) => <span key={t} className="tag">{t}</span>)}</span>
      </div>
      <Title className="ttl">{detail ? post.title : <Link href={`/posts/${post.id}`}>{post.title}</Link>}</Title>
      {post.body && <p className={`body prose ${detail ? "" : "clamp"}`}>{post.body}</p>}
      {(post.company || post.location_text || post.remote || post.happens_at || post.expires_at || post.apply_url || post.event_id || (post.group_id && !detail)) && (
        <div className="meta">
          {post.company && <span>{post.company}</span>}
          {(post.location_text || post.remote) && <span><MapPin size={13} aria-hidden /> {[post.location_text, post.remote && "Remote OK"].filter(Boolean).join(" · ")}</span>}
          {post.happens_at && <span><CalendarDays size={13} aria-hidden /> {whenLine(post.happens_at)}</span>}
          {post.expires_at && <span>Closes {new Date(post.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" })}</span>}
          {post.apply_url && <a className="u" href={post.apply_url} target="_blank" rel="noreferrer"><Link2 size={13} aria-hidden /> Apply</a>}
          {post.event_id && <Link className="u" href={`/events/${post.event_id}`}>See the event</Link>}
          {post.group_id && !detail && <Link className="u" href={`/groups/${post.group_id}`}>Group post</Link>}
        </div>
      )}
      <PostActions post={post} mine={mine} isAuthor={meId === post.author_id} authorFirst={a.name.split(" ")[0] ?? ""} detail={detail} stamp={stamp} />
    </article>
  );
}
