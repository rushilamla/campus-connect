"use client";
import { hiddenPost, useMutations } from "./Mutations";
import {
  Action,
  AuthorLink,
  PageTitle,
  DateLabel,
  PostCard,
  Report,
} from "@/components/Community";
import { Form, Submit, useFormPending } from "@/components/Form";
import { interact } from "@/app/actions";
import type { Post, Profile } from "@/lib/posts";
import type { Reply } from "@/lib/thread";
function ReplyBody() {
  const pending = useFormPending();
  return <label>Reply<textarea name="body" rows={2} required maxLength={300} readOnly={pending} /></label>;
}

export function ThreadContent({
  p,
  profile,
  comments,
}: {
  p: Post;
  profile: Profile;
  comments?: Reply[];
}) {
  const id = p.id;
  const changes = useMutations()?.changes ?? [];
  if (hiddenPost(changes, p)) return <section className="column thread-view"><PageTitle back>Post</PageTitle><p role="status" className="panel muted">Post unavailable.</p></section>;
  const replies = comments && [...new Map([...comments, ...changes.flatMap(c =>
    c.post === id && c.reply ? [c.reply] : [])].map(reply => [reply.id, reply])).values()]
    .filter(reply => !changes.some(c => (c.op === "delete-comment" && c.id === reply.id) ||
      (c.op === "block" && c.id === reply.author_id)));
  return (
    <section className="column thread-view">
      <PageTitle back>Post</PageTitle>
      <PostCard p={replies ? { ...p, comments: [{ count: replies.length }] } : p} profile={profile} detail />
      <section className="thread-replies" aria-busy={comments === undefined}>
        {comments && profile.status === "active" && p.status === "approved" && (
          <Form
            className="stack reply-form"
            action={interact}
            fields={{ op: "comment", post: id }}
          >
            <ReplyBody />
            <Submit>Post reply</Submit>
          </Form>
        )}
        <h2 className="subheading">Replies</h2>
        {comments === undefined && (
          <p role="status" className="panel muted">
            Loading replies...
          </p>
        )}
        {replies?.length === 0 && (
          <p className="panel muted">No replies yet.</p>
        )}
        {replies?.map((c) => (
          <article className="post reply" id={"reply-" + c.id} key={c.id}>
            <AuthorLink author={c.author} photo />
            <div className="post-content">
              <AuthorLink author={c.author} />{" "}
              <DateLabel value={c.created_at} />
              <p className="body">{c.body}</p>
              <div className="tools">
                {c.id.startsWith("pending-") ? <small role="status">Posting...</small> : <>
                <Report comment id={c.id} post={id} />
                {c.author_id === profile.id && (
                  <Action op="delete-comment" id={c.id} post={id}>
                    Delete my comment
                  </Action>
                )}</>}
              </div>
            </div>
          </article>
        ))}

      </section>
    </section>
  );
}
