import { notFound } from "next/navigation";
import { PageContent } from "@/components/Community";
import { CampusProfile } from "@/components/CampusProfile";
import { member } from "@/lib/db";
import { findPerson, readActivity, validActivity, type Tab } from "@/lib/profile";

export default async function ProfilePage({ params, searchParams }: PageProps<"/profile/[handle]">) {
  const [{ handle }, q, { profile }] = await Promise.all([params, searchParams, member()]);
  const person = await findPerson(handle);
  const tab = q.tab ?? "posts";
  const cursor = q.cursor;
  if (!person || typeof tab !== "string" || (cursor !== undefined && typeof cursor !== "string")
    || !validActivity(person, profile.id, tab, cursor)) notFound();
  if (q.edit === "1" && (person.id !== profile.id || profile.status !== "active")) notFound();

  const initial = readActivity(person, tab, cursor).catch(() => null);
  const tabs: Tab[] = ["posts", "replies", "media"];
  if (profile.id === person.id) tabs.push("likes");
  // Stream the other first pages independently. Only the requested panel
  // needs to finish before the server renders the profile.
  const preload = tabs.filter(t => t !== tab || cursor).map(t => ({
    tab: t, data: readActivity(person, t).catch(() => null),
  }));
  return (
    <PageContent profile={profile}>
      <CampusProfile
        key={profile.id + person.id}
        viewer={profile}
        initialPerson={person}
        initial={await initial}
        preload={preload}
        initialTab={tab}
        initialCursor={cursor}
        initialEdit={q.edit === "1"}
      />
    </PageContent>
  );
}
