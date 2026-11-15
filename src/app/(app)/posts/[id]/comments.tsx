"use client";

import { CornerDownRight, Trash2 } from "lucide-react";
import { useState } from "react";
import { comment, deleteComment } from "@/app/actions/posts";
import { useAct } from "@/components/app/act";
import { Avatar, Name } from "@/components/app/kit";
import type { CommentRow } from "@/lib/models";
import type { PersonCard } from "@/lib/queries/people";
import { ago } from "@/lib/ui";

type Ctx = { postId: string; people: Record<string, PersonCard>; meId: string | null; all: CommentRow[]; reply: number | null; setReply: (id: number | null) => void };

function CommentForm({ postId, parent, onDone }: { postId: string; parent?: number; onDone?: () => void }) {
  const { act, pending } = useAct();
  const [body, setBody] = useState("");
  return (
    <form
      className="row"
      style={{ flexWrap: "nowrap", marginTop: 8 }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!body.trim()) return;
        if (await act(() => comment(postId, body.trim(), parent), { ok: "Comment posted" })) {
          setBody("");
          onDone?.();
        }
      }}
    >
      <input className="field" value={body} onChange={(e) => setBody(e.target.value)} placeholder={parent ? "Write a reply" : "Add a comment"} aria-label={parent ? "Reply" : "Comment"} maxLength={2000} autoFocus={!!parent} />
      <button className="btn" disabled={pending || !body.trim()}>{pending ? "Posting…" : parent ? "Reply" : "Comment"}</button>
    </form>
  );
}

function OneComment({ c, depth = 0, ctx }: { c: CommentRow; depth?: number; ctx: Ctx }) {
  const { act, pending } = useAct();
  const a = ctx.people[c.author_id] ?? { id: c.author_id, name: "A Jacket", grad_year: null, avatar_url: null, kind: "alumni" };
  return (
    <div style={{ marginLeft: depth ? 44 : 0, paddingTop: 12 }}>
      <div className="row" style={{ alignItems: "start", flexWrap: "nowrap" }}>
        <Avatar p={a} size={32} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="sm"><b><Name p={a} /></b> <span className="muted">· {ago(c.created_at)}</span></div>
          <p className="prose" style={{ fontSize: 14.5 }}>{c.body}</p>
          <div className="row" style={{ gap: 2 }}>
            {!depth && ctx.meId && <button className="btn quiet sm" onClick={() => ctx.setReply(ctx.reply === c.id ? null : c.id)}><CornerDownRight size={13} /> Reply</button>}
            {c.author_id === ctx.meId && (
              <button className="btn quiet sm" style={{ color: "var(--alert)" }} disabled={pending} onClick={() => confirm("Delete this comment?") && act(() => deleteComment(c.id), { ok: "Comment deleted" })}>
                <Trash2 size={13} /> Delete
              </button>
            )}
          </div>
          {ctx.reply === c.id && <CommentForm postId={ctx.postId} parent={c.id} onDone={() => ctx.setReply(null)} />}
        </div>
      </div>
      {ctx.all.filter((k) => k.parent_id === c.id).map((k) => <OneComment key={k.id} c={k} depth={1} ctx={ctx} />)}
    </div>
  );
}

export function Comments({ postId, comments, people, meId }: { postId: string; comments: CommentRow[]; people: Record<string, PersonCard>; meId: string | null }) {
  const [reply, setReply] = useState<number | null>(null);
  const ctx: Ctx = { postId, people, meId, all: comments, reply, setReply };
  return (
    <section aria-label="Comments" style={{ marginTop: 18 }}>
      <h2 className="label" style={{ marginBottom: 4 }}>{comments.length} comment{comments.length === 1 ? "" : "s"}</h2>
      {meId && <CommentForm postId={postId} />}
      {comments.filter((c) => !c.parent_id).map((c) => <OneComment key={c.id} c={c} ctx={ctx} />)}
    </section>
  );
}
