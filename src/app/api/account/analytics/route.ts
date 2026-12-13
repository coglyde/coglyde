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
      if (!isAdmin(viewer, { verifiedOnly: true })) {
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
    // Only the authenticated client's private mapping can select a GA4 property.
    const report = await getSiteTraffic(getClientRepo(subject), days);
    return report ? reply({ status: "ready", report }) : reply({ status: "not_connected" });
  } catch {
    return reply({ status: "unavailable" }, 503);
  }
}
