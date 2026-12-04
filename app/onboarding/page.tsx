import { claim, logout } from "@/app/actions";
import { Form, Submit } from "@/components/Form";
import { Brand } from "@/components/Brand";
import { member } from "@/lib/db";
import { redirect } from "next/navigation";
export default async function Page() {
  const { profile } = await member(false);
  if (profile.handle) redirect("/");
  return (
    <main className="wrap">
      <header>
        <Brand />
        <form action={logout}>
          <button className="quiet">Sign out</button>
        </form>
      </header>
      <section className="panel narrow">
        <h1>Choose your handle</h1>
        <p>This permanent name appears beside your posts and comments.</p>
        <Form action={claim} className="stack">
          <label>
            Public handle
            <input
              name="handle"
              minLength={3}
              maxLength={20}
              pattern="[A-Za-z0-9_]{3,20}"
              required
              autoComplete="off"
            />
          </label>
          <small>3–20 letters, numbers, or underscores.</small>
          <Submit>Join campus</Submit>
        </Form>
      </section>
    </main>
  );
}
