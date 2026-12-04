import { EmailClient } from "@azure/communication-email";
import { member } from "@/lib/db";
import { imageFormat } from "@/lib/image-format";

const recipients = ["2023a6r061@mietjammu.in", "2023a6r032@mietjammu.in"];
const invalid = (error: string) => Response.json({ error }, { status: 400 });

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== request.headers.get("host"))
    return Response.json({ error: "Open the form in Campus Connect." }, { status: 403 });
  const { profile } = await member();
  const form = await request.formData().catch(() => null);
  if (!form) return invalid("Submit the bug report form again.");
  const title = form.get("title"), description = form.get("description"), priority = form.get("priority");
  if (typeof title !== "string" || !title.trim() || title.length > 120 || /[\r\n]/.test(title))
    return invalid("Enter a title of up to 120 characters.");
  if (typeof description !== "string" || !description.trim() || description.length > 4000)
    return invalid("Enter a description of up to 4,000 characters.");
  if (typeof priority !== "string" || !["low", "medium", "high"].includes(priority))
    return invalid("Choose low, medium or high priority.");

  const attachments = [];
  const image = form.get("image");
  if (image instanceof File && image.size) {
    if (image.size > 3 * 1024 * 1024) return invalid("Choose an image under 3 MB.");
    const bytes = Buffer.from(await image.arrayBuffer());
    const format = imageFormat(bytes);
    if (!format) return invalid("Choose a PNG, JPEG or WebP screenshot.");
    attachments.push({ name: "screenshot." + format[1], contentType: format[0], contentInBase64: bytes.toString("base64") });
  }

  const connection = process.env.BUG_EMAIL_CONNECTION_STRING;
  const senderAddress = process.env.BUG_EMAIL_SENDER;
  const unavailable = () => Response.json({ error: "Email is unavailable. Your draft is here. Please try again later." }, { status: 503 });
  if (!connection || !senderAddress) return unavailable();
  try {
    const client = new EmailClient(connection);
    await client.beginSend({
      senderAddress,
      recipients: { to: recipients.map(address => ({ address })) },
      content: {
        subject: `[Campus Connect] [${priority}] ${title.trim()}`,
        plainText: `Reported by @${profile.handle}\nPriority: ${priority}\n\n${title.trim()}\n\n${description.trim()}`,
      },
      attachments,
    });
    return Response.json({ message: "Your bug report was queued for email to both developers." });
  } catch {
    return unavailable();
  }
}
