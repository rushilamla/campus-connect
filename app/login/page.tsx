import { Login } from "@/components/Login";
import { Brand } from "@/components/Brand";
import { configured } from "@/lib/config";
import { database } from "@/lib/db";
import { redirect } from "next/navigation";
export const dynamic = "force-dynamic";
export default async function Page() {
  if (configured) {
    const db = await database();
    const {
      data: { user },
    } = await db.auth.getUser();
    if (user) redirect("/");
  }
  return (
    <main className="auth-page">
      <header>
        <Brand />
      </header>
      <div className="auth-grid">
        <div className="auth-art" aria-hidden="true" />
        <section className="auth-form">
          <Login />
        </section>
      </div>
    </main>
  );
}
