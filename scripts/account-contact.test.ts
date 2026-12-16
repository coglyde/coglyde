import assert from "node:assert/strict";
import test from "node:test";
import type { User } from "@clerk/nextjs/server";
import type { PlanSummary } from "../src/lib/stripe-customer";
import { handleAccountContact } from "../src/lib/account-contact";
import { getCapabilities } from "../src/lib/capabilities";
import { MAX_FILE_BYTES } from "../src/lib/account-message";

function user(id: string, metadata: Record<string, unknown> = {}, email = id + "@example.com", verified = true) {
  return {
    id, firstName: id, privateMetadata: metadata, primaryEmailAddressId: "primary",
    emailAddresses: [
      { id: "secondary", emailAddress: "other@example.com" },
      { id: "primary", emailAddress: email, verification: { status: verified ? "verified" : "unverified" } },
    ],
  } as unknown as User;
}

const admin = user("team", {}, process.env.COGLYDE_ADMIN_EMAILS?.split(",")[0].trim() || "info@coglyde.com");
const client = user("client", {
  siteName: "Example Racing", siteUrl: "https://racing.example.com",
  contentRepo: "example/racing", editableContent: ["stats"],
});
const unknown = user("unknown");
const url = "https://example.com/api/contact";
const requestId = crypto.randomUUID();
const pdf = new File(["%PDF-1.7\nsample"], "update.pdf");
function form(fields: Record<string, string> = {}, files: File[] = []) {
  const body = new FormData();
  for (const [key, value] of Object.entries({ requestId, kind: "update", message: "Change the date", ...fields })) {
    body.set(key, value);
  }
  for (const file of files) body.append("files", file);
  return new Request(url, { method: "POST", body });
}

type Services = Parameters<typeof handleAccountContact>[1];
function setup(sender: User | null, subscriptions: PlanSummary[] = []) {
  const sent: Parameters<Services["sendAccountEmail"]>[0][] = [];
  const lookups: string[] = [];
  const services: Services = {
    currentUser: async () => sender,
    getClient: async (id) => { lookups.push(id); return client; },
    getSubscriptionSummary: async () => ({ subscriptions }),
    sendAccountEmail: async (email) => { sent.push(email); },
  };
  return { post: (request: Request) => handleAccountContact(request, services), sent, lookups, services };
}

test("website update uses server identity, original file bytes and a stable retry key", async () => {
  const { post, sent } = setup(client);
  const input = { replyTo: "fake@example.org", siteUrl: "wrong.example", repo: "other/site" };
  assert.equal((await post(form(input, [pdf]))).status, 200);
  assert.equal((await post(form(input, [pdf]))).status, 200);
  const { mail, key } = sent[0];
  assert.equal(key, sent[1].key);
  assert.equal(mail.replyTo, "client@example.com");
  assert.match(mail.subject, /^\[Website update\] Example Racing/);
  assert.match(mail.text, /https:\/\/racing.example.com/);
  assert.match(mail.text, /example\/racing/);
  assert.doesNotMatch(mail.text, /fake|wrong|other\/site/);
  assert.equal(mail.attachments[0].content.toString(), await pdf.text());
});

test("only verified admins can request updates for a different account", async () => {
  for (const viewer of [null, user("pending", {}, "user@example.com", false), unknown, client]) {
    const { post, sent, lookups } = setup(viewer);
    assert.equal((await post(form({ clientId: "client" }))).status, viewer ? 403 : 401);
    assert.deepEqual([sent, lookups], [[], []]);
  }
  const { post, sent } = setup(admin);
  assert.equal((await post(form({ clientId: "client" }))).status, 200);
  assert.equal(sent[0].mail.replyTo, admin.emailAddresses[1].emailAddress);
  assert.match(sent[0].mail.text, /admin on behalf of: client/);
  assert.equal((await post(form({ kind: "support", clientId: "client" }))).status, 403);
});

test("website-only maintenance clients and explicit overrides can request changes", async () => {
  const site = { siteUrl: "https://shop.example.com" };
  const shop = user("shop", site);
  const plan = { planKey: "hosting-maintenance", status: "active" } as PlanSummary;
  assert.equal((await setup(shop, [plan]).post(form())).status, 200);
  assert.equal((await setup(shop, [{ ...plan, status: "canceled" }]).post(form())).status, 403);
  assert.equal(getCapabilities(unknown, [plan]).siteUpdates, false);
  assert.equal(getCapabilities(user("enabled", { ...site, features: { siteUpdates: true } }), []).siteUpdates, true);
  assert.equal((await setup(unknown).post(form())).status, 403);
});

test("support works independently of website access and fails closed on delivery errors", async () => {
  const { post, sent, services } = setup(unknown);
  const support = { kind: "support", subject: "Account question", message: "Can you help?" };
  assert.equal((await post(form(support))).status, 200);
  assert.equal((await post(new Request(url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(support),
  }))).status, 200);
  assert.equal(sent.length, 2);
  assert.match(sent[0].mail.subject, /^\[Support\] Account question/);
  services.sendAccountEmail = async () => { throw Error("private provider details"); };
  const result = await post(form(support));
  assert.equal(result.status, 502);
  assert.doesNotMatch(await result.text(), /private provider details/);
});

test("invalid fields and invalid or oversized attachments never send mail", async () => {
  const { post, sent } = setup(client);
  for (const req of [
    form({ message: " " }), form({ kind: "unknown" }), form({ requestId: "broken" }),
    form({ kind: "support", subject: "a\nb" }), form({}, Array(6).fill(pdf)),
    form({}, [new File(["plain text"], "invalid.png")]), form({}, [new File(["test"], "test.exe")]),
    form({}, [new File([new Uint8Array(MAX_FILE_BYTES)], "big.jpg"), pdf]),
  ]) assert.equal((await post(req)).status, 400);
  assert.equal(sent.length, 0);
});
