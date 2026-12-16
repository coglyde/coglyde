import type { User } from "@clerk/nextjs/server";
import { getClientRepo } from "./client-repo";
import { getClientSite } from "./client-site";
import type { PlanSummary } from "./stripe-customer";

export type Capabilities = {
  siteUpdates: boolean;
  analytics: boolean;
};

export function getCapabilities(user: User | null, subscriptions: PlanSummary[]): Capabilities {
  const meta = user?.privateMetadata as {
    features?: { siteUpdates?: boolean; analytics?: boolean };
    editableContent?: unknown;
  } | undefined;
  const repo = getClientRepo(user);
  // Existing editors can still request changes. Email also works for maintenance
  // clients whose only site identifier is a URL. Neither path grants write access.
  const editor = !!repo && Array.isArray(meta?.editableContent) &&
    meta.editableContent.some((key) => typeof key === "string" && key.trim());
  const maintenance = subscriptions.some((sub) =>
    sub.planKey === "hosting-maintenance" && ["active", "trialing"].includes(sub.status),
  );
  return {
    siteUpdates: editor || (!!(repo || getClientSite(user).url) &&
      (meta?.features?.siteUpdates === true || maintenance)),
    analytics: meta?.features?.analytics === true,
  };
}
