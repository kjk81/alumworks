"use server";

import { check, run } from "@/lib/server/action";
import { requireHttps } from "@/lib/url";
import type { Audience, OppType, PostKind, Reaction } from "@/lib/vocab";

export type NewPost = {
  kind: PostKind;
  title: string;
  body?: string;
  audience?: Audience; // 'all' or your own kind (alumni-only posts, student-only posts)
  city?: string | null;
  groupId?: string;
  eventId?: string;
  // opportunity
  oppType?: OppType;
  company?: string;
  locationText?: string;
  remote?: boolean;
  applyUrl?: string;
  expiresAt?: string;
  // looking for people
  activity?: string;
  happensAt?: string;
};

/** Who may post what is enforced by RLS (see can_post in 0004_posts.sql). Resolves to the post id. */
export async function createPost(p: NewPost) {
  return run(async (sb, me) => {
    const row = check(
      await sb
        .from("posts")
        .insert({
          author_id: me, kind: p.kind, title: p.title, body: p.body ?? "", audience: p.audience ?? "all", city: p.city ?? null,
          group_id: p.groupId ?? null, event_id: p.eventId ?? null, opp_type: p.oppType ?? null, company: p.company ?? null,
          location_text: p.locationText ?? null, remote: p.remote ?? false, apply_url: requireHttps(p.applyUrl, "Apply link"),
          expires_at: p.expiresAt ?? null, activity: p.activity ?? null, happens_at: p.happensAt ?? null,
        })
        .select("id")
        .single(),
    ) as { id: string };
    return row.id;
  });
}

/** Deletes return no error when RLS filters the row out, so an empty result means "not yours" (or already gone). */
const deleted = (rows: unknown[] | null, message: string) => {
  if (!rows?.length) throw new Error(message);
};

export async function deletePost(postId: string) {
  return run(async (sb) => deleted(check(await sb.from("posts").delete().eq("id", postId).select("id")), "Post not found, or it isn't yours"));
}

/** like / "I'm in" / interested. Pass on=false to undo. */
export async function react(postId: string, kind: Reaction, on = true) {
  return run(async (sb, me) => {
    if (on) check(await sb.from("post_reactions").upsert({ post_id: postId, profile_id: me, kind }, { ignoreDuplicates: true }));
    else check(await sb.from("post_reactions").delete().eq("post_id", postId).eq("profile_id", me).eq("kind", kind));
  });
}

export async function comment(postId: string, body: string, parentId?: number) {
  return run(async (sb, me) => {
    const row = check(
      await sb.from("post_comments").insert({ post_id: postId, author_id: me, body, parent_id: parentId ?? null }).select("id").single(),
    ) as { id: number };
    return row.id;
  });
}

export async function deleteComment(commentId: number) {
  return run(async (sb) =>
    deleted(check(await sb.from("post_comments").delete().eq("id", commentId).select("id")), "Comment not found, or it isn't yours"),
  );
}
