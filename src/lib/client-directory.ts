import type { User } from "@clerk/nextjs/server";
import { isAdmin } from "./admin";
import { getClientRepo } from "./client-repo";
import { getClientSite } from "./client-site";

export function clientIdentity(user: User) {
  const primary = user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId);
  const email = primary?.emailAddress ?? user.emailAddresses[0]?.emailAddress ?? "";
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ");
  return { id: user.id, name, email };
}

function directoryEntry(user: User) {
  const site = getClientSite(user);
  const repo = getClientRepo(user);
  return {
    ...clientIdentity(user),
    siteName: site.url || user.privateMetadata.siteName ? site.name : repo,
    siteUrl: site.url,
    repo,
  };
}

export type DirectoryEntry = ReturnType<typeof directoryEntry>;

// A site and edit access are both optional. Even a newly registered client
// needs to be reachable before either has been set up.
export async function listClients(
  fetchPage: (params: { offset: number; limit: number; orderBy: "-created_at" }) =>
    Promise<{ data: User[]; totalCount: number }>,
) {
  const clients: DirectoryEntry[] = [];
  let offset = 0;
  while (true) {
    const { data, totalCount } = await fetchPage({ offset, limit: 100, orderBy: "-created_at" });
    for (const user of data) {
      if (!isAdmin(user)) clients.push(directoryEntry(user));
    }
    offset += data.length;
    if (!data.length || offset >= totalCount) break;
  }
  return clients.sort((a, b) =>
    (a.siteName || a.name || a.email).localeCompare(b.siteName || b.name || b.email),
  );
}

// A shortcut for the team only. Google still authenticates the viewer and
// enforces property access. Never derive reporting rights from edit access.
export function adminReportLink(viewer: User | null, subject: User | null) {
  if (!isAdmin(viewer)) return undefined;
  switch (getClientSite(subject).url?.replace(/\/$/, "")) {
    case "https://www.talabaracing.com":
      return "https://analytics.google.com/analytics/web/#/p569447777/reports/intelligenthome";
    default:
      return undefined;
  }
}
