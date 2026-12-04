import Link from "next/link";
export default function Missing() {
  return (
    <main className="panel narrow">
      <h1>Page unavailable</h1>
      <p>This content is unavailable to your account.</p>
      <Link href="/">Return to campus</Link>
    </main>
  );
}
