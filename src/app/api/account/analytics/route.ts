import { currentUser, clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin";
import { getClientRepo } from "@/lib/client-repo";
import { parseReportDays } from "@/lib/site-analytics";
import { getSiteTraffic } from "@/lib/site-analytics-server";

export const dynamic = "force-dynamic";

function reply(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0" },
  });
}

export async function GET(request: Request) {
  try {
    const viewer = await currentUser();
    if (!viewer) return reply({ status: "unavailable" }, 401);

    let subject = viewer;
    const params = new URL(request.url).searchParams;
    const viewAs = params.get("viewAs");
    if (viewAs && viewAs !== viewer.id) {
      if (!isAdmin(viewer)) {
        return reply({ status: "unavailable" }, 403);
      }
      try {
        subject = await (await clerkClient()).users.getUser(viewAs);
      } catch {
        return reply({ status: "unavailable" }, 404);
      }
    }

    const days = parseReportDays(params.get("days"));
    if (!days) return reply({ status: "unavailable" }, 400);
    // A repository can belong to an editor rather than the client. Reporting
    // requires an explicit private grant in addition to the property mapping.
    const features = subject.privateMetadata?.features as { analytics?: boolean } | undefined;
    if (!isAdmin(viewer) && features?.analytics !== true) {
      return reply({ status: "not_connected" });
    }
    const report = await getSiteTraffic(getClientRepo(subject), days);
    return report ? reply({ status: "ready", report }) : reply({ status: "not_connected" });
  } catch {
    return reply({ status: "unavailable" }, 503);
  }
}
