import assert from "node:assert/strict";
import test from "node:test";
import { hasSiteTraffic, readSiteTraffic, reportWindows } from "../src/lib/site-analytics.ts";

const options = { token: "synthetic", projectId: "prj_fixture", scope: "team_fixture" };
const time = new Date("2026-12-13T06:59:59.999Z");

test("only the Talaba client repo maps to this report", () => {
  assert.equal(hasSiteTraffic("coglyde/talaba-racing"), true);
  for (const repo of [null, "coglyde/coglyde", "other/talaba-racing", "coglyde/talaba-racing/"]) {
    assert.equal(hasSiteTraffic(repo), false);
  }
});

test("uses completed Vancouver days and nonoverlapping inclusive weeks", () => {
  const { current, previous } = reportWindows(time);
  assert.equal(current.since, "2026-12-05T07:00:00.000Z");
  assert.equal(current.until, "2026-12-12T06:59:59.999Z");
  assert.equal(previous.since, "2026-11-28T07:00:00.000Z");
  assert.equal(Date.parse(previous.until) + 1, Date.parse(current.since));
  assert.equal(reportWindows(new Date(time.getTime() + 1)).current.since, "2026-12-06T07:00:00.000Z");
});

test("uses separate count queries and never sums daily visitors", async () => {
  const calls = [];
  const report = await readSiteTraffic(options, time, async (url, init) => {
    calls.push(url);
    assert.equal(url.origin, "https://api.vercel.com");
    assert.equal(url.pathname, "/v1/query/web-analytics/visits/count");
    assert.equal(url.searchParams.get("teamId"), "team_fixture");
    assert.equal(url.searchParams.get("projectId"), "prj_fixture");
    assert.equal(init.cache, "no-store");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.Authorization, "Bearer synthetic");
    const filter = url.searchParams.get("filter");
    if (filter) assert.equal(filter, "requestPath eq '/sponsorships'");
    return Response.json({ data: filter ? { visitors: 3, pageviews: 4 } : { visitors: 15, pageviews: 24 } });
  });
  assert.equal(calls.length, 4);
  assert.equal(new Set(calls.map(String)).size, 4);
  assert.deepEqual(report.current.site, { visitors: 15, pageviews: 24 });
  assert.deepEqual(report.previous.sponsorships, { visitors: 3, pageviews: 4 });
});

test("reports real zero counts, but never substitutes zero on errors", async () => {
  const report = await readSiteTraffic({ ...options, scope: "coglyde" }, time, async (url) => {
    assert.equal(url.searchParams.get("slug"), "coglyde");
    assert.equal(url.searchParams.has("teamId"), false);
    return Response.json({ data: { visitors: 0, pageviews: 0 } });
  });
  assert.equal(report.current.site.visitors, 0);
  await assert.rejects(() => readSiteTraffic(options, time, async () => new Response(null, { status: 403 })), /query failed/);
  await assert.rejects(() => readSiteTraffic(options, time, async () => Response.json({ data: {} })), /Invalid analytics response/);
});

test("the real route denies cross-client requests and fetches only the mapped client's report", async () => {
  const { readFileSync } = await import("node:fs");
  const { stripTypeScriptTypes } = await import("node:module");
  const source = (path) => stripTypeScriptTypes(readFileSync(new URL(path, import.meta.url), "utf8")
    .replace(/^import .*;\r?$/gm, "").replace(/^export /gm, ""));
  const verify = Function("process", source("../src/lib/admin.ts") + "\nreturn isAdmin;")({ env: {} });
  const getClientRepo = Function(source("../src/lib/client-repo.ts") + "\nreturn getClientRepo;")();
  const make = Function(
    "currentUser", "clerkClient", "NextResponse", "isAdmin", "getClientRepo",
    "hasSiteTraffic", "readSiteTraffic", "process",
    source("../src/app/api/account/analytics/route.ts") + "\nreturn GET;",
  );
  const talaba = { id: "client-a", privateMetadata: { contentRepo: "coglyde/talaba-racing" }, emailAddresses: [] };
  const other = { id: "client-b", privateMetadata: { contentRepo: "coglyde/coglyde" }, emailAddresses: [] };
  const input = { env: { TALABA_VERCEL_ANALYTICS_TOKEN: "synthetic", TALABA_VERCEL_PROJECT_ID: "prj_fixture", TALABA_VERCEL_TEAM: "team_fixture" } };
  let reports = 0;
  let lookups = 0;
  function handler(viewer, config = input, broken = false) {
    return make(
      async () => viewer,
      async () => ({ users: { getUser: async () => { lookups++; return talaba; } } }),
      Response, verify, getClientRepo, hasSiteTraffic,
      async (credentials) => { reports++; assert.deepEqual(credentials, options); if (broken) throw Error("denied"); return { synthetic: true }; },
      config,
    );
  }
  const req = (query = "") => new Request("https://coglyde.com/api/account/analytics" + query);
  assert.equal((await handler(null)(req())).status, 401);
  assert.equal((await handler(other)(req("?viewAs=client-a"))).status, 403);
  const admin = (status) => ({ ...other, emailAddresses: [{ emailAddress: "info@coglyde.com", verification: { status } }] });
  assert.equal((await handler(admin("unverified"))(req("?viewAs=client-a"))).status, 403);
  assert.deepEqual(await (await handler(other)(req("?projectId=prj_fixture"))).json(), { status: "not_connected" });
  assert.deepEqual(await (await handler(talaba, { env: {} })(req())).json(), { status: "not_connected" });
  assert.equal(reports, 0);
  assert.equal(lookups, 0);
  const own = await handler(talaba)(req("?projectId=prj_other&filter=unexpected"));
  assert.match(own.headers.get("cache-control"), /private, no-store/);
  assert.deepEqual(await own.json(), { status: "ready", report: { synthetic: true } });
  assert.equal((await handler(admin("verified"))(req("?viewAs=client-a"))).status, 200);
  assert.equal(reports, 2);
  assert.equal(lookups, 1);
  assert.equal((await handler(talaba, input, true)(req())).status, 503);
});
