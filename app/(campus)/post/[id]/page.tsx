import { notFound } from "next/navigation";
import { member } from "@/lib/db";
import { readThread } from "@/lib/thread";
import { PageContent } from "@/components/Community";
import { ThreadContent } from "@/components/ThreadContent";
export default async function Thread({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { db, profile } = await member();
  const thread = await readThread(db, profile.id, (await params).id);
  if (!thread) notFound();
  return (
    <PageContent profile={profile}>
      <ThreadContent
        profile={profile}
        p={thread.post}
        comments={thread.replies}
      />
    </PageContent>
  );
}
