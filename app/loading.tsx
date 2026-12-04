import Image from "next/image";

export default function Loading() {
  return (
    <main className="campus-splash" role="status">
      <Image src="/icon.svg" width={64} height={64} alt="" unoptimized />
      <span className="splash-track" aria-hidden="true" />
      <span className="sr-only">Loading Campus Connect…</span>
    </main>
  );
}
