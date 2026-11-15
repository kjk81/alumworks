import "server-only";
import { check, read } from "@/lib/server/action";
import type { CommentRow, PostRow, Reacted } from "@/lib/models";
import type { OppType, PostKind } from "@/lib/vocab";

export type PostFilters = {
  kinds?: PostKind[];
  groupId?: string; // a group's board; omit for the main feed (no group posts)
  authorId?: string; // one person's posts, including group posts you can see
  oppTypes?: OppType[];
  city?: string;
  q?: string;
  before?: string; // created_at cursor
  limit?: number;
};

/** Feed / opportunities board, newest first. Visibility (audience, group membership) is enforced by RLS. */
export function listPosts(f: PostFilters = {}) {
  return read(async (sb) => {
    let q = sb.from("posts").select("*").order("created_at", { ascending: false }).limit(f.limit ?? 30);
    if (f.authorId) q = q.eq("author_id", f.authorId);
    else q = f.groupId ? q.eq("group_id", f.groupId) : q.is("group_id", null);
    if (f.kinds?.length) q = q.in("kind", f.kinds);
    if (f.oppTypes?.length) q = q.in("opp_type", f.oppTypes);
    if (f.city) q = q.eq("city", f.city);
    if (f.q) q = q.textSearch("search", f.q, { type: "websearch", config: "english" });
    if (f.before) q = q.lt("created_at", f.before);
    q = q.or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);
    return check(await q) as PostRow[];
  }, [] as PostRow[]);
}

export type PostDetail = { post: PostRow; comments: CommentRow[]; mine: Reacted[] };

export function getPost(id: string) {
  return read(async (sb) => {
    const me = check(await sb.rpc("my_profile_id")) as string | null;
    const [p, comments, mine] = await Promise.all([
      sb.from("posts").select("*").eq("id", id).maybeSingle(),
      sb.from("post_comments").select("*").eq("post_id", id).order("created_at"),
      sb.from("post_reactions").select("post_id,kind").eq("post_id", id).eq("profile_id", me ?? ""),
    ]);
    const post = check(p) as PostRow | null;
    if (!post) return null;
    return { post, comments: check(comments) as CommentRow[], mine: check(mine) as Reacted[] } satisfies PostDetail;
  }, null as PostDetail | null);
}

/** Your reactions on a set of posts (to render liked / "I'm in" / interested state). */
export function myReactions(postIds: string[]) {
  return read(async (sb) => {
    const me = check(await sb.rpc("my_profile_id")) as string | null;
    if (!me || !postIds.length) return [];
    return check(await sb.from("post_reactions").select("post_id,kind").eq("profile_id", me).in("post_id", postIds)) as Reacted[];
  }, [] as Reacted[]);
}
