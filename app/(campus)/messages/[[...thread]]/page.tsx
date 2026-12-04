import { notFound } from "next/navigation";
import { isMessagesPath } from "@/lib/campus-navigation";

export default async function MessagesPage({ params }: { params: Promise<{ thread?: string[] }> }) {
  const { thread } = await params;
  if (!isMessagesPath("/messages" + (thread ? "/" + thread.join("/") : ""))) notFound();
  return null;
}
