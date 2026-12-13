import { currentUser, clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin";
import { getClientRepo } from "@/lib/client-repo";
import { hasSiteTraffic, readSiteTraffic } from "@/lib/site-analytics";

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
    const viewAs = new URL(request.url).searchParams.get("viewAs");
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

    // Never accept a project, scope or filter from the browser.
    if (!hasSiteTraffic(getClientRepo(subject))) return reply({ status: "not_connected" });

    const token = process.env.TALABA_VERCEL_ANALYTICS_TOKEN?.trim();
    const projectId = process.env.TALABA_VERCEL_PROJECT_ID?.trim();
    const scope = process.env.TALABA_VERCEL_TEAM?.trim();
    if (!token || !projectId || !scope) return reply({ status: "not_connected" });

    const report = await readSiteTraffic({ token, projectId, scope });
    return reply({ status: "ready", report });
  } catch {
    return reply({ status: "unavailable" }, 503);
  }
}
