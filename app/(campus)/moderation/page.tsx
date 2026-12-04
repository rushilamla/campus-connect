import { ModerationCase } from "@/components/Mutations";
import { SubmissionList } from "@/components/SubmissionList";
import { notFound } from "next/navigation";
import { member } from "@/lib/db";
import { interact } from "@/app/actions";
import { PageContent, DateLabel, PageTitle } from "@/components/Community";
import { Form, Submit } from "@/components/Form";
type Report = {
  id: string;
  reason: string;
  created_at: string;
  post_body: string;
  comment_body: string | null;
  reported_handle: string;
};
export default async function Moderation({searchParams}: {searchParams:Promise<{page?:string}>}) {
  const page = Math.max(0,parseInt((await searchParams).page ?? "",10)||0);
  const { db, profile } = await member();
  if (profile.role !== "moderator" || profile.status !== "active") notFound();
  const [queue, audit, messageReports] = await Promise.all([
    db.rpc("report_queue"),
    db
      .from("audit_log")
      .select("id,action,target_type,target_id,actor_id,created_at")
      .order("created_at", { ascending: false })
      .limit(100),
    db.rpc("dm_report_queue"),
  ]);
  if (queue.error || audit.error)
    throw new Error("Could not load moderation records.");
  return (
    <PageContent profile={profile}>
      <section className="column">
        <PageTitle back>Moderation</PageTitle>
        <h2 className="subheading">Before publication</h2>
        <SubmissionList review page={page} />
        <h2 className="subheading">Open reports</h2>
        {!queue.data.length && <p className="panel">No open reports.</p>}
        {(queue.data as Report[]).map((r) => (
          <ModerationCase key={r.id} id={r.id} op="moderate">
            <h3>
              Reported {r.comment_body ? "comment" : "post"} by @
              {r.reported_handle}
            </h3>
            <DateLabel value={r.created_at} />
            <p>
              <strong>Reason</strong> · {r.reason}
            </p>
            <p>Parent post</p>
            <blockquote>{r.post_body}</blockquote>
            {r.comment_body && (
              <>
                <p>Reported comment</p>
                <blockquote>{r.comment_body}</blockquote>
              </>
            )}
            <Form
              action={interact}
              className="stack"
              fields={{ op: "moderate", id: r.id }}
            >
              <label>
                Action
                <select name="decision">
                  <option value="resolve">Resolve report</option>
                  <option value="hide">Hide parent post</option>
                  <option value="suspend">Suspend reported author</option>
                </select>
              </label>
              <Submit>Apply action</Submit>
            </Form>
          </ModerationCase>
        ))}
        <h2 className="subheading">Message reports</h2>
        {messageReports.error ? <p className="panel">Message reports are unavailable.</p> :
          !messageReports.data.length ? <p className="panel">No open message reports.</p> :
          messageReports.data.map((r:{id:string;reason:string;body:string;handle:string;sent_at:string})=>
            <ModerationCase key={r.id} id={r.id} op="moderate-message"><h3>Message from @{r.handle}</h3><DateLabel value={r.sent_at}/>
              <blockquote>{r.body}</blockquote><p><strong>Reason</strong> · {r.reason}</p>
              <Form action={interact} fields={{op:"moderate-message",id:r.id}} className="stack">
                <label>Action<select name="decision"><option value="resolve">Resolve report</option><option value="suspend">Suspend sender</option></select></label>
                <Submit>Apply action</Submit>
              </Form></ModerationCase>)}
        <h2 className="subheading">Recent audit log</h2>
        {!audit.data.length && (
          <p className="panel">No moderator actions yet.</p>
        )}
        {audit.data.map((a) => (
          <article className="panel audit" key={a.id}>
            <strong>
              {a.action} · {a.target_type}
            </strong>
            <p>Target {a.target_id}</p>
            <p>Moderator {a.actor_id}</p>
            <DateLabel value={a.created_at} />
          </article>
        ))}
      </section>
    </PageContent>
  );
}
