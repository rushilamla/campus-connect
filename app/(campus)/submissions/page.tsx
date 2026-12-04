import { member } from "@/lib/db";
import { PageContent, PageTitle } from "@/components/Community";
import { SubmissionList } from "@/components/SubmissionList";

export default async function Submissions({ searchParams }: {searchParams:Promise<{page?:string; from?:string}>}) {
  const { profile } = await member();
  const q = await searchParams;
  const page = Math.max(0,parseInt(q.page ?? "",10)||0);
  const from = typeof q.from === "string" && /^(?:\/|\/post\/[a-f\d-]{36})(?:\?[^#]*)?$/i.test(q.from) ? q.from : "/";
  return <PageContent profile={profile}><section className="column">
    <PageTitle back backHref={from}>My submissions</PageTitle><SubmissionList page={page} from={from} />
  </section></PageContent>;
}
