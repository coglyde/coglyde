import { clerkClient, currentUser } from "@clerk/nextjs/server";
import { handleAccountContact } from "@/lib/account-contact";
import { sendAccountEmail } from "@/lib/account-email";
import { getSubscriptionSummary } from "@/lib/stripe-customer";

export const runtime = "nodejs";

export function POST(req: Request) {
  return handleAccountContact(req, {
    currentUser,
    getClient: async (id) => (await clerkClient()).users.getUser(id),
    getSubscriptionSummary,
    sendAccountEmail,
  });
}
