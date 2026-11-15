import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar, Name, roleLine } from "@/components/app/kit";
import { MessageButton } from "@/components/app/controls";
import { PostItem } from "@/components/app/post-item";
import { getMe, peopleByIds } from "@/lib/queries/people";
import { getPost } from "@/lib/queries/posts";
import { Comments } from "./comments";

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [detail, me] = await Promise.all([getPost(id), getMe()]);
  if (!detail) notFound();
  const { post, comments, mine } = detail;
  const people = await peopleByIds([post.author_id, ...comments.map((c) => c.author_id)]);
  const author = people[post.author_id];
  return (
    <main className="page cols-2">
      <div>
        <Link href={post.group_id ? `/groups/${post.group_id}` : "/feed"} className="btn quiet sm" style={{ marginLeft: -8 }}><ArrowLeft size={14} /> Back</Link>
        <PostItem post={post} author={author} mine={mine.map((m) => m.kind)} meId={me?.id ?? null} detail />
        <div className="pin" />
        <Comments postId={post.id} comments={comments} people={people} meId={me?.id ?? null} />
      </div>
      {author && (
        <aside className="panel sticky">
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <Avatar p={author} size={52} />
            <div><b><Name p={author} /></b><div className="sm muted">{roleLine(author)}</div></div>
          </div>
          {me?.id !== author.id && <div className="row" style={{ marginTop: 14 }}><MessageButton id={author.id} label={`Message ${author.name.split(" ")[0]}`} primary /></div>}
        </aside>
      )}
    </main>
  );
}
