"use client";

import { Heart, MessageSquare, Plus, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { startThread } from "@/app/actions/inbox";
import { deletePost, react } from "@/app/actions/posts";
import type { PostRow } from "@/lib/models";
import type { Reaction } from "@/lib/vocab";
import { useAct } from "./act";
import { Seats } from "./kit";

type Props = { post: PostRow; mine: Reaction[]; isAuthor: boolean; authorFirst: string; detail?: boolean; stamp?: string };

export function PostActions({ post, mine, isAuthor, authorFirst, detail, stamp }: Props) {
  const { act, pending } = useAct();
  const router = useRouter();
  const [on, setOn] = useState(() => new Set(mine));
  const [counts, setCounts] = useState({ like: post.like_count, in: post.in_count, interested: post.interested_count });

  const toggle = (k: Reaction) => {
    const next = !on.has(k);
    setOn((s) => {
      const n = new Set(s);
      if (next) n.add(k);
      else n.delete(k);
      return n;
    });
    setCounts((c) => ({ ...c, [k]: c[k] + (next ? 1 : -1) }));
    act(() => react(post.id, k, next), { refresh: false }).then((ok) => {
      if (!ok) {
        setOn((s) => {
          const n = new Set(s);
          if (next) n.delete(k);
          else n.add(k);
          return n;
        });
        setCounts((c) => ({ ...c, [k]: c[k] + (next ? -1 : 1) }));
      }
    });
  };

  const message = () => act(() => startThread(post.author_id, post.id), { refresh: false, then: (id) => id && router.push(`/inbox/${id}`) });

  return (
    <>
      {post.kind === "lfg" && (
        <div className="acts">
          <Seats faces={post.joiners} count={counts.in} me={on.has("in")} />
          <span className="grow" />
          <button className={`btn sm ${on.has("in") ? "on" : ""}`} onClick={() => toggle("in")} aria-pressed={on.has("in")}>
            {on.has("in") ? "You’re in" : "Hop on"}
          </button>
        </div>
      )}
    <div className="acts">
      {!detail && (
        <Link className="react" href={`/posts/${post.id}`} aria-label={`Comments, ${post.comment_count}`}>
          <MessageSquare size={15} fill="currentColor" strokeWidth={1.5} aria-hidden /> <span className="num">{post.comment_count}</span>
        </Link>
      )}
      <button className="react" onClick={() => toggle("like")} aria-pressed={on.has("like")} aria-label={`Like, ${counts.like}`}>
        <Heart size={15} fill="currentColor" strokeWidth={1.5} aria-hidden /> <span className="num">{counts.like}</span>
      </button>
      {post.kind === "opportunity" ? (
        <button className="react" onClick={() => toggle("interested")} aria-pressed={on.has("interested")} title={on.has("interested") ? "You’re interested" : "I’m interested"}>
          <Plus size={13} aria-hidden /> {on.has("interested") ? "Interested" : "I’m interested"} <span className="num">{counts.interested || ""}</span>
        </button>
      ) : null}
      {!isAuthor && (post.kind === "opportunity" || post.kind === "lfg") && (
        <button className="react" onClick={message} disabled={pending}>
          <Send size={12} aria-hidden /> Message {authorFirst}
        </button>
      )}
      {stamp && <span className="stamp num">{stamp}</span>}
      {detail && isAuthor && (
        <>
          <span className="grow" />
          <button
            className="btn danger sm"
            disabled={pending}
            onClick={() => confirm("Delete this post?") && act(() => deletePost(post.id), { ok: "Post deleted", refresh: false, then: () => router.push("/feed") })}
          >
            <Trash2 size={14} /> Delete post
          </button>
        </>
      )}
    </div>
    </>
  );
}
