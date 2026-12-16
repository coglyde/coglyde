import { currentUser, clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { listClients } from "@/lib/client-directory";
import { isAdmin } from "@/lib/admin";

export const runtime = "nodejs";

export async function GET() {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!isAdmin(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const { users } = await clerkClient();
    const clients = await listClients((params) => users.getUserList(params));
    return NextResponse.json({ clients }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("admin/clients GET error:", error);
    return NextResponse.json({ error: "Could not load clients." }, { status: 500 });
  }
}
