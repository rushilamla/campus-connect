"use client";
import { hiddenPost, MutationError, MutationScope, useMutations } from "./Mutations";
import { LikeButton } from "./LikeButton";
import Link from "next/link";
import Image from "next/image";
import { interact } from "@/app/actions";
import { Form, Submit } from "./Form";
import { Icon } from "./Icon";
import { PostEditor } from "./PostEditor";
import { PublishForm } from "./ImagePicker";
import type { Post, Profile } from "@/lib/posts";


export function Avatar({ handle, path }: { handle: string; path?: string | null }) {
  return (
    <span className="avatar" aria-hidden="true">
      {path ? <Image unoptimized loading="eager" src={"/api/profile-image?path=" + encodeURIComponent(path)} alt="" width={96} height={96} /> : handle.slice(0, 2).toUpperCase()}
    </span>
  );
}
export function AuthorLink({ author, photo = false }: {
  author: Pick<Profile, "handle" | "display_name" | "avatar_path">;
  photo?: boolean;
}) {
  return <Link className="profile-link" href={"/profile/" + author.handle} aria-label={"Profile of @" + author.handle}>
    {photo ? <Avatar handle={author.handle} path={author.avatar_path} /> :
      <><strong>{author.display_name || "@" + author.handle}</strong>{author.display_name && <span className="author-handle"> @{author.handle}</span>}</>}
  </Link>;
}
export function PageContent({ profile, children }: { profile: Profile; children: React.ReactNode }) {
  return <MutationScope profile={profile}><MutationError />{children}</MutationScope>;
}

export function PageTitle({
  children,
  back = false,
  backHref,
  latest = false,
}: {
  children: React.ReactNode;
  back?: boolean;
  backHref?: string;
  latest?: boolean;
}) {
  return (
    <div className="page-title">
      {back && (
        <Link href={backHref ?? "/"} prefetch={backHref ? true : undefined} className="icon-button" aria-label={backHref ? "Back to discussion" : "Back to feed"}>
          <Icon name="back" />
        </Link>
      )}
      <h1>{children}</h1>
      {latest && (
        <span className="ordering">
          <Icon name="clock" size={15} />
          Latest first
        </span>
      )}
    </div>
  );
}
export function Composer({ kind, profile }: { kind: string; profile: Profile }) {
  return (
    <PublishForm kind={kind} profile={profile}>
      <Avatar handle={profile.handle} path={profile.avatar_path} />
      <PostEditor kind={kind} />
    </PublishForm>
  );
}
export function Action({
  op,
  post = "",
  id = "",
  children,
  className = "quiet",
}: {
  op: string;
  post?: string;
  id?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Form action={interact} fields={{ op, post, id }}>
      <Submit className={className}>{children}</Submit>
    </Form>
  );
}
export function Report({
  id,
  post,
  comment = false,
}: {
  id: string;
  post: string;
  comment?: boolean;
}) {
  return (
    <details className="report">
      <summary>Report</summary>
      <Form
        className="stack inset"
        action={interact}
        fields={{ op: comment ? "report-comment" : "report-post", id, post }}
      >
        <label>
          Reason for reporting
          <input name="reason" required maxLength={500} />
        </label>
        <Submit>Send report</Submit>
      </Form>
    </details>
  );
}
export function DateLabel({ value }: { value: string }) {
  return (
    <time dateTime={value} title={value}>
      {new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
        hour12: true,
      }).format(new Date(value))}
    </time>
  );
}
function PostOptions({ children }: { children: React.ReactNode }) {
  return (
    <details className="more">
      <summary className="icon-button" aria-label="Post options" title="Post options">
        <Icon name="more" size={18} />
      </summary>
      <div className="menu">{children}</div>
    </details>
  );
}

export function PostCard({ p, profile, detail = false, priorityImage = false, extraAction }: { p: Post; profile: Profile; detail?: boolean; priorityImage?: boolean; extraAction?: React.ReactNode }) {
  const mutations = useMutations();
  if (hiddenPost(mutations?.changes ?? [], p)) return null;
  const replies = p.comments[0].count,
    likes = p.like_count;
  return (
    <article className={detail ? "post post-detail" : "post post-preview"}>
      {!detail && <Link className="post-open" href={"/post/" + p.id} aria-label={"Open post by @" + p.author.handle + ": " + p.body.slice(0, 80)} />}
      <AuthorLink author={p.author} photo />
      <div className="post-content">
        <div className="post-meta">
          <AuthorLink author={p.author} />
          {["staff", "announcer"].includes(p.author.role) && (
            <span className="badge">Staff</span>
          )}
          {p.kind === "announcement" && (
            <span className="badge official">Official</span>
          )}
          {p.status !== "approved" && <span className="badge">Hidden</span>}
          <span className="dot" aria-hidden="true">
            ·
          </span>
          <Link className="date-link" href={"/post/" + p.id}>
            <DateLabel value={p.created_at} />
          </Link>
          <PostOptions>
              {extraAction}
              {profile.id!==p.author_id && profile.status==="active" && <Link className="quiet" href={"/messages?to="+encodeURIComponent(p.author.handle)}>Message @{p.author.handle}</Link>}
              {profile.id === p.author_id ? (
                <Action op="delete-post" post={p.id}>
                  Delete my post
                </Action>
              ) : (
                <Action op="block" id={p.author_id}>
                  Block @{p.author.handle}
                </Action>
              )}
              <Report id={p.id} post={p.id} />
          </PostOptions>
        </div>
        <p className="body">{p.body}</p>
        {p.image && (p.image_path?.endsWith(".mp4") ? (
          <video className="attachment" controls playsInline preload="metadata" src={p.image} aria-label={"Video attached by @" + p.author.handle} />
        ) : (
          <Image
            unoptimized
            src={p.image}
            preload={detail || priorityImage}
            width={800}
            height={520}
            className="attachment"
            alt={"Image attached by @" + p.author.handle}
          />
        ))}
        <div className="tools">
          <Link
            className="metric"
            href={"/post/" + p.id}
            aria-label={replies + " replies. Open thread"}
          >
            <Icon name="reply" size={18} />
            {replies}
          </Link>
          {profile.status === "active" && p.status === "approved" ? (
            <LikeButton id={p.id} liked={p.liked} count={likes} />
          ) : (
            <span className="metric">
              <Icon name="heart" size={18} />
              {likes}
              <span className="sr-only"> likes</span>
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
