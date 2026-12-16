import assert from "node:assert/strict";
import test from "node:test";
import type { User } from "@clerk/nextjs/server";
import { isAdmin } from "../src/lib/admin";
import { adminReportLink, listClients } from "../src/lib/client-directory";

function user(id: string, metadata: Record<string, unknown> = {}, email = id + "@example.com", status = "verified") {
  return {
    id, firstName: id, lastName: null, privateMetadata: metadata,
    primaryEmailAddressId: "primary",
    emailAddresses: [
      { id: "old", emailAddress: "old@example.com" },
      { id: "primary", emailAddress: email, verification: { status } },
    ],
  } as unknown as User;
}

const admin = user("admin", {}, process.env.COGLYDE_ADMIN_EMAILS?.split(",")[0].trim() || "info@coglyde.com");
const site = user("editor", {
  siteUrl: "https://www.talabaracing.com", siteName: "Talaba Racing",
  contentRepo: "example/racing", editableContent: ["stats"],
});

test("directory includes every client across pages and excludes admin and private billing fields", async () => {
  const users = [
    admin, site, user("business", { siteUrl: "https://shop.example.com", stripeCustomerId: "private" }),
    user("repo", { contentRepo: "example/site" }), user("unlinked"),
  ];
  const offsets: number[] = [];
  const clients = await listClients(async ({ offset }) => {
    offsets.push(offset);
    return { data: users.slice(offset, offset + 2), totalCount: users.length };
  });
  assert.deepEqual(offsets, [0, 2, 4]);
  assert.deepEqual(clients.map((c) => c.siteName), [
    "example/site", "shop.example.com", "Talaba Racing", null,
  ]);
  assert.equal(clients.find((c) => c.id === "editor")?.email, "editor@example.com");
  assert.doesNotMatch(JSON.stringify(clients), /stripeCustomerId|editableContent|old@example/);
});

test("a report shortcut needs both a verified admin and the mapped site", () => {
  assert.match(adminReportLink(admin, site) ?? "", /^https:\/\/analytics\.google\.com\//);
  assert.equal(adminReportLink(site, site), undefined);
  assert.equal(adminReportLink(null, site), undefined);
  assert.equal(adminReportLink(admin, user("another", { contentRepo: "example/racing" })), undefined);
  const unverified = user("unverified", {}, admin.emailAddresses[1].emailAddress, "unverified");
  assert.equal(isAdmin(unverified), false);
  assert.equal(adminReportLink(unverified, site), undefined);
});
