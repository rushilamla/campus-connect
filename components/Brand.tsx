import Image from "next/image";
import Link from "next/link";
export function Brand() {
  return (
    <Link href="/" className="brand" aria-label="Campus Connect">
      <Image src="/icon.svg" width={32} height={32} unoptimized alt="" />
      <span>Campus Connect</span>
    </Link>
  );
}
