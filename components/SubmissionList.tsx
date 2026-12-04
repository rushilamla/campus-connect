import Link from "next/link";
import { member } from "@/lib/db";
import { changeSubmission } from "@/app/submission-actions";
import { Form, Submit } from "./Form";

const labels: Record<string,string> = {
  checking: "Checking", review: "In review", published: "Published", rejected: "Rejected", withdrawn: "Withdrawn",
};
type Evidence = { feedback?: string; observations?: { source: string; text: string }[]; notices?: { id: string; date: string; excerpt: string }[] };

export async function SubmissionList({ review = false, page = 0, from }: { review?: boolean; page?: number; from?: string }) {
  const { db, profile } = await member();
  const base = db.from("submissions").select("id,kind,body,media,media_expired,scanned,state,reason,evidence,revision,parent_id,changed_at");
  const query = review ? base.eq("state","review") : base.eq("author_id",profile.id);
  const { data, error } = await query.order("changed_at",{ascending: review}).order("id").range(page*20,page*20+20);
  if (error) return <p className="panel" role="alert">The submission queue is unavailable.</p>;
  const rows = data.slice(0,20);
  const paths = rows.flatMap(row => row.media && !row.media_expired ? [row.media as string] : []);
  const signed = paths.length ? await db.storage.from("post-images").createSignedUrls(paths,300) : null;
  const urls = new Map(signed?.data?.map(item => [item.path,item.signedUrl]));
  const route = review ? "/moderation" : "/submissions";
  const pageHref = (n: number) => route + "?page=" + n + (from ? "&from=" + encodeURIComponent(from) : "");
  return <>
    {!rows.length && <p className="panel">{review ? "No submissions awaiting review." : "No submissions yet."}</p>}
    {rows.map(row => {
      const common = {item:row.id, revision:String(row.revision)};
      const evidence = row.evidence as Evidence;
      const url = urls.get(row.media);
      const status = row.state === "rejected" && evidence.feedback === "retry" ? "Please retry"
        : row.state === "rejected" && evidence.feedback === "revise" ? "Revision needed" : labels[row.state];
      return <article className="panel case" key={row.id}>
        <h3>{status} · {row.kind}</h3>
        <blockquote>{row.body}</blockquote>
        {url && (row.media.endsWith(".mp4") ? <video controls playsInline preload="metadata" className="attachment" src={url} />
          : <a className="text-link" href={url} target="_blank" rel="noreferrer">Inspect original image</a>)}
        {row.reason && <p>{row.reason}</p>}
        {row.state==="published" && <Link className="text-link" href={"/post/"+(row.parent_id ?? row.id)}>View published {row.kind==="reply" ? "reply" : "post"}</Link>}
        {review ? <>
          {evidence.observations?.map((o,i)=><p key={i}><strong>{o.source}</strong> {o.text}</p>)}
          {evidence.notices?.map((n,i)=><p key={i}><Link className="text-link" href={"/post/"+n.id}>Official notice · {n.date}</Link> {n.excerpt}</p>)}
          <Form action={changeSubmission} fields={{...common,operation:"review"}} className="stack">
            <label>Decision<select name="outcome" defaultValue="rejected">
              <option value="rejected">Reject</option><option value="review">Request clarification</option>
              <option value="published" disabled={!!row.media && (!row.scanned || !url)}>Approve publication</option>
            </select></label>
            {row.kind!=="announcement" && <label><input type="checkbox" name="ordinary" /> I verified this is ordinary discussion and does not issue or republish a college order.</label>}
            <label>Reason for the author<textarea name="reason" required maxLength={950} /></label><Submit>Save decision</Submit>
          </Form>
        </> : !["published","withdrawn"].includes(row.state) && <>
          {!row.media_expired && <details><summary>Edit and resubmit</summary>
            <Form action={changeSubmission} fields={{...common,operation:"edit"}} className="stack">
              <label>Revised text<textarea name="body" defaultValue={row.body} maxLength={row.kind==="reply"?300:500} required /></label>
              <Submit>Submit revision</Submit>
            </Form></details>}
          {row.state==="rejected" && !row.media_expired && <Form action={changeSubmission} fields={{...common,operation:"appeal"}}><Submit className="quiet">Request human review</Submit></Form>}
          <Form action={changeSubmission} fields={{...common,operation:"withdraw"}}><Submit className="quiet">Withdraw submission</Submit></Form>
        </>}
      </article>;
    })}
    <nav className="panel" aria-label="Submission pages">
      {page>0 && <Link className="text-link" prefetch={true} href={pageHref(page-1)}>Previous page </Link>}
      {data.length>20 && <Link className="text-link" prefetch={true} href={pageHref(page+1)}>Next page</Link>}
    </nav>
  </>;
}
