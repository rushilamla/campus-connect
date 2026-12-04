import { CampusShell } from "@/components/CampusShell";
import { member } from "@/lib/db";

export default async function CampusLayout({ children }: { children: React.ReactNode }) {
  const { profile } = await member();
  return <CampusShell key={profile.id} profile={profile}>{children}</CampusShell>;
}
