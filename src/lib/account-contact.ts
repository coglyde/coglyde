import { isAdmin } from "./admin";
import { getCapabilities } from "./capabilities";
import type { PlanSummary } from "./stripe-customer";
import type { User } from "@clerk/nextjs/server";
import { prepareAccountEmail, type sendAccountEmail, verifiedEmail } from "./account-email";
import { SIZE_ERROR } from "./account-message";

type ContactServices = {
  currentUser: () => Promise<User | null>;
  getClient: (id: string) => Promise<User>;
  getSubscriptionSummary: (user: User) => Promise<{ subscriptions: PlanSummary[] }>;
  sendAccountEmail: typeof sendAccountEmail;
};

function failure(error: string, status: number) {
  return Response.json({ error }, { status });
}

const trimmed = (value: unknown) => typeof value === "string" ? value.trim() : "";

async function readForm(req: Request) {
  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.startsWith("multipart/form-data")) return req.formData();
  // Support open tabs with the previous JSON support form.
  if (contentType.startsWith("application/json")) {
    const { subject, message } = await req.json();
    const form = new FormData();
    form.set("kind", "support");
    form.set("subject", trimmed(subject));
    form.set("message", trimmed(message));
    form.set("requestId", crypto.randomUUID());
    return form;
  }
  return null;
}

export async function handleAccountContact(req: Request, services: ContactServices) {
  try {
    const sender = await services.currentUser();
    if (!sender) return failure("Please sign in again.", 401);
    if (!verifiedEmail(sender)) return failure("Verify your primary email address before sending.", 403);
    if (req.headers.get("sec-fetch-site") === "cross-site") return failure("Forbidden", 403);
    if (Number(req.headers.get("content-length")) > 4_400_000) return failure(SIZE_ERROR, 413);
    const form = await readForm(req).catch(() => null);
    if (!form) return failure("Invalid submission.", 400);
    const kind = form.get("kind");
    const requestId = trimmed(form.get("requestId"));
    if ((kind !== "support" && kind !== "update") || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId)) {
      return failure("Invalid submission.", 400);
    }

    const clientId = trimmed(form.get("clientId"));
    if (clientId && (kind !== "update" || !isAdmin(sender))) return failure("Forbidden", 403);
    const client = clientId ? await services.getClient(clientId) : sender;
    // Legacy editor access and explicit overrides don't need a Stripe lookup.
    if (kind === "update" && !getCapabilities(client, []).siteUpdates) {
      const { subscriptions } = await services.getSubscriptionSummary(client);
      if (!getCapabilities(client, subscriptions).siteUpdates) {
        return failure("Website updates aren’t enabled for this account.", 403);
      }
    }

    const prepared = await prepareAccountEmail(sender, client, {
      kind, requestId,
      message: trimmed(form.get("message")),
      subject: trimmed(form.get("subject")),
      files: form.getAll("files").filter((part): part is File => typeof part !== "string"),
    });
    if ("error" in prepared) return failure(prepared.error, 400);
    await services.sendAccountEmail(prepared);
    return Response.json({ success: true });
  } catch {
    return failure("We couldn’t send your message. Try again or email info@coglyde.com.", 502);
  }
}
