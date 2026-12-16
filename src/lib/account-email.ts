import type { User } from "@clerk/nextjs/server";
import { Resend } from "resend";
import { CONTACT_FROM, CONTACT_TO } from "./email";
import { attachmentError, fileType, MAX_MESSAGE, MAX_SUBJECT } from "./account-message";
import { clientIdentity } from "./client-directory";
import { getClientSite } from "./client-site";
import { getClientRepo } from "./client-repo";

function matchesFileType(bytes: Buffer, type: string) {
  const header = bytes.toString("latin1", 0, 12);
  switch (type) {
    case "application/pdf": return header.startsWith("%PDF-");
    case "image/jpeg": return header.startsWith("\xff\xd8\xff");
    case "image/png": return header.startsWith("\x89PNG\r\n\x1a\n");
    case "image/webp": return /^RIFF[\s\S]{4}WEBP/.test(header);
    case "image/avif": return /^ftyp(avi[fs]|mif1)/.test(header.slice(4));
    case "image/heic":
    case "image/heif": return /^ftyp(hei[cfmsx]|hev[cx]|mif1|msf1)/.test(header.slice(4));
    default: return false;
  }
}

function line(value: string) {
  return value.replace(/[\r\n\t]+/g, " ").trim();
}

export function verifiedEmail(user: User) {
  return user.emailAddresses.find((address) =>
    address.id === user.primaryEmailAddressId && address.verification?.status === "verified",
  )?.emailAddress;
}

export type AccountMessage = {
  kind: "update" | "support";
  subject: string;
  message: string;
  files: File[];
  requestId: string;
};

type PreparedEmail = {
  key: string;
  mail: {
    subject: string;
    replyTo: string;
    text: string;
    attachments: { filename: string; contentType: string; content: Buffer }[];
  };
};

export async function prepareAccountEmail(
  sender: User, client: User, input: AccountMessage,
): Promise<PreparedEmail | { error: string }> {
  const replyTo = verifiedEmail(sender);
  if (!replyTo) return { error: "Verify your primary email address before sending." };
  const { kind, subject, message, files, requestId } = input;
  if (!message || message.length > MAX_MESSAGE) return { error: "Enter a message of up to 8,000 characters." };
  if (kind === "support" && (!subject || subject.length > MAX_SUBJECT || /[\r\n]/.test(subject))) {
    return { error: "Enter a short subject." };
  }
  const error = attachmentError(files);
  if (error) return { error };
  const attachments = [];
  for (const file of files) {
    const contentType = fileType(file.name);
    const content = Buffer.from(await file.arrayBuffer());
    if (!contentType || !matchesFileType(content, contentType)) {
      return { error: "A file doesn’t match its format. Check it and try again." };
    }
    const filename = file.name.replace(/[^\p{L}\p{N} ._()-]/gu, "_").slice(-150);
    attachments.push({ filename, contentType, content });
  }
  const site = getClientSite(client);
  const repo = getClientRepo(client);
  const siteLabel = site.url || client.privateMetadata.siteName ? site.name : repo;
  const title = kind === "update" ? `[Website update] ${line(siteLabel || "Website")}` : `[Support] ${subject}`;
  const account = clientIdentity(client);
  const text = [
    kind === "update" ? "Website update request" : "Support request",
    `Submitted by: ${line(clientIdentity(sender).name)} <${replyTo}>`,
    ...(sender.id !== client.id ? [`Submitted by a Coglyde admin on behalf of: ${line(account.name || account.email)}`] : []),
    ...(siteLabel ? [`Site: ${line(siteLabel)}`] : []),
    ...(site.url ? [`Website: ${line(site.url)}`] : []),
    ...(kind === "update" && repo ? [`Repository: ${line(repo)}`] : []),
    `Reference: ${requestId}`,
    "",
    "Message from the dashboard",
    message,
  ].join("\n");
  return {
    mail: { subject: title + " · " + requestId.slice(0, 8), replyTo, text, attachments },
    key: `account/${kind}/${sender.id}/${client.id}/${requestId}`,
  };
}

export async function sendAccountEmail(prepared: PreparedEmail) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("Missing email configuration");
  const { data, error } = await new Resend(apiKey).emails.send({
    from: CONTACT_FROM,
    to: [CONTACT_TO],
    ...prepared.mail,
  }, { idempotencyKey: prepared.key });
  if (error || !data?.id) {
    console.error("Account email rejected", error?.name ?? "Missing provider receipt");
    throw new Error("Email submission failed");
  }
}
