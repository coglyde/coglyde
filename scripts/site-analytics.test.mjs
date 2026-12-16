import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { findAnalyticsSite, parseReportDays, readSiteTraffic, reportWindows } from "../src/lib/site-analytics.ts";

const talaba = { label: "Talaba Racing", host: "www.talabaracing.com", propertyId: "123456789", timeZone: "America/Vancouver" };
const music = { label: "No Point Music", host: "www.nopointmusic.com", propertyId: "123456790", timeZone: "America/Vancouver" };
const barber = { label: "Majidian Barbers", host: "www.majidianbarbers.com", propertyId: "123456791", timeZone: "America/Vancouver" };
const sites = {
  "coglyde/talaba-racing": talaba,
  "coglyde/nopointmusic": music,
  "coglyde/majidian-barbers": barber,
};
const config = JSON.stringify(sites);

test("all three sites use one registry without fallbacks and reject property reuse", () => {
  for (const [repo, site] of Object.entries(sites)) assert.deepEqual(findAnalyticsSite(repo, config), site);
  for (const repo of [null, "coglyde/other", "prefix/talaba-racing", "__proto__", "constructor"]) {
    assert.equal(findAnalyticsSite(repo, config), null);
  }
  assert.equal(findAnalyticsSite("coglyde/talaba-racing", undefined), null);
  assert.throws(() => findAnalyticsSite("coglyde/talaba-racing", JSON.stringify({
    ...sites, "coglyde/majidian-barbers": { ...barber, propertyId: music.propertyId },
  })), /dedicated analytics property/);
  assert.throws(() => findAnalyticsSite("coglyde/talaba-racing", JSON.stringify({
    "coglyde/talaba-racing": { ...talaba, propertyId: "../123456" },
  })));
});

test("reports bounded, equal-length, completed calendar periods in the property timezone", () => {
  assert.deepEqual([null, "7", "28", "90", "0007", "12", "1000"].map(parseReportDays), [28, 7, 28, 90, null, null, null]);
  const windows = reportWindows(7, "America/New_York", new Date("2026-03-09T03:59:59Z"));
  assert.deepEqual(windows, {
    current: { startDate: "2026-03-01", endDate: "2026-03-07" },
    previous: { startDate: "2026-02-22", endDate: "2026-02-28" },
  });
  assert.equal(reportWindows(7, "America/New_York", new Date("2026-03-09T04:00:00Z")).current.endDate, "2026-03-08");
});

const windows = reportWindows(7, "America/Vancouver", new Date("2026-12-13T17:00:00Z"));
const gaRow = (values, value) => ({
  metricValues: values.map((n) => ({ value: String(n) })),
  ...(value ? { dimensionValues: [{ value }] } : {}),
});
const meta = { metadata: { timeZone: "America/Vancouver" } };
test("returns GA totals directly, uses generic breakdowns, and fills missing calendar days", async () => {
  const calls = [];
  const report = await readSiteTraffic(talaba, windows, async (requests) => {
    calls.push(requests);
    return requests.map((r) => {
      const dim = r.dimensions?.[0].name;
      if (dim === "date") return { ...meta, rows: [gaRow([6, 8, 15], windows.current.startDate.replaceAll("-", "")), gaRow([7, 9, 15], windows.current.endDate.replaceAll("-", ""))] };
      if (dim) return { ...meta, rows: [gaRow([9], "Fixture label")] };
      return { ...meta, rows: [gaRow([r.dateRanges[0] === windows.current ? 10 : 5, 4, 17, 30, 0.45, 1020])] };
    });
  });
  assert.deepEqual(calls.map((batch) => batch.length), [5, 4]);
  const ordinaryBreakdowns = calls.flat().flatMap((r) => r.dimensions?.map((d) => d.name) ?? []);
  assert.deepEqual(ordinaryBreakdowns, ["date", "pagePath", "landingPage", "sessionDefaultChannelGroup", "sessionSourceMedium", "country", "deviceCategory"]);
  assert.ok(!JSON.stringify(calls).includes("sponsorship"));
  assert.equal(report.current.visitors, 10);
  assert.equal(report.previous.visitors, 5);
  assert.equal(report.current.engagementPerSession, 60);
  assert.equal(report.daily.length, 7);
  assert.equal(report.daily[1].views, 0);
  assert.equal(report.daily.at(-1).visitors, 7);
  assert.deepEqual(report.breakdowns.pages, [{ label: "Fixture label", count: 9 }]);
  assert.ok(!("propertyId" in report.site));
});

test("real empty periods are distinct from wrong timezone, masked totals, or provider errors", async () => {
  const report = await readSiteTraffic(talaba, windows, async (batch) => batch.map(() => meta));
  assert.equal(report.current.visitors, 0);
  assert.deepEqual(report.breakdowns.sources, []);
  await assert.rejects(() => readSiteTraffic(talaba, windows, async (batch) => batch.map(() => ({
    metadata: { timeZone: "Europe/London" },
  }))), /timezone/);
  await assert.rejects(() => readSiteTraffic(talaba, windows, async (batch) => batch.map(() => ({
    metadata: { subjectToThresholding: true },
  }))), /Totals are not available/);
  await assert.rejects(() => readSiteTraffic(talaba, windows, async () => []), /Incomplete/);
});

test("the actual route only selects server-owned mappings, including verified admin view-as", async () => {
  const source = (path) => stripTypeScriptTypes(readFileSync(new URL(path, import.meta.url), "utf8")
    .replace(/^import .*;\r?$/gm, "").replace(/^export /gm, ""));
  const isAdmin = Function("process", source("../src/lib/admin.ts") + "\nreturn isAdmin;")({ env: {} });
  const getClientRepo = Function(source("../src/lib/client-repo.ts") + "\nreturn getClientRepo;")();
  const make = Function("currentUser", "clerkClient", "NextResponse", "isAdmin", "getClientRepo", "parseReportDays", "getSiteTraffic",
    source("../src/app/api/account/analytics/route.ts") + "\nreturn GET;");
  const user = (id, repo) => ({ id, privateMetadata: { contentRepo: repo, features: { analytics: true } }, emailAddresses: [] });
  const racer = user("a", "coglyde/talaba-racing");
  const concert = { ...user("b", "coglyde/nopointmusic"), publicMetadata: racer.privateMetadata };
  const barberOwner = user("c", "coglyde/majidian-barbers");
  const unrelated = user("d", "coglyde/unrelated");
  const administrator = (status) => ({ ...unrelated, emailAddresses: [{ emailAddress: "info@coglyde.com", verification: { status } }] });
  let lookups = 0;
  const reads = [];
  function handler(viewer, broken = false) {
    return make(async () => viewer, async () => ({ users: { getUser: async (id) => {
      lookups++;
      const client = [racer, concert, barberOwner].find((u) => u.id === id);
      if (!client) throw Error("not found");
      return client;
    } } }), Response, isAdmin, getClientRepo, parseReportDays, async (repo, days) => {
      reads.push([repo, days]);
      if (broken) throw Error("not available");
      return findAnalyticsSite(repo, config)?.label ?? null;
    });
  }
  const req = (query = "") => new Request("https://coglyde.com/api/account/analytics" + query);
  assert.equal((await handler(null)(req())).status, 401);
  assert.equal((await handler(concert)(req("?viewAs=a"))).status, 403);
  assert.equal((await handler(administrator("unverified"))(req("?viewAs=a"))).status, 403);
  assert.equal((await handler(racer)(req("?days=999"))).status, 400);
  const editor = { ...racer, privateMetadata: { contentRepo: "coglyde/talaba-racing" },
    publicMetadata: { features: { analytics: true } } };
  assert.deepEqual(await (await handler(editor)(req())).json(), { status: "not_connected" });
  assert.equal(reads.length, 0);
  assert.equal(lookups, 0);
  const own = await handler(concert)(req("?days=7&propertyId=123456789&repo=coglyde/talaba-racing"));
  assert.match(own.headers.get("cache-control"), /private, no-store/);
  assert.deepEqual(await own.json(), { status: "ready", report: music.label });
  assert.deepEqual(reads[0], ["coglyde/nopointmusic", 7]);
  assert.deepEqual(await (await handler(administrator("verified"))(req("?viewAs=c"))).json(), { status: "ready", report: barber.label });
  assert.equal((await handler(administrator("verified"))(req("?viewAs=missing"))).status, 404);
  assert.deepEqual(await (await handler(unrelated)(req())).json(), { status: "not_connected" });
  assert.equal((await handler(racer, true)(req())).status, 503);
});

test("reporting identity is production-only and uses a scoped token that never becomes a cache key", async () => {
  const source = stripTypeScriptTypes(readFileSync(new URL("../src/lib/site-analytics-server.ts", import.meta.url), "utf8")
    .replace(/^import .*;\r?$/gm, "").replace(/^export /gm, ""));
  const make = Function("process", "getVercelOidcToken", "IdentityPoolClient", "unstable_cache", "findAnalyticsSite", "reportWindows", "readSiteTraffic", "fetch",
    source + "\nreturn getSiteTraffic;");
  const provider = "projects/1234567/locations/global/workloadIdentityPools/fixtures/providers/vercel";
  const serviceAccount = "reporter@synthetic-project.iam.gserviceaccount.com";
  const env = { COGLYDE_GA4_SITES: config, COGLYDE_GA4_WIF_PROVIDER: provider, COGLYDE_GA4_SERVICE_ACCOUNT_EMAIL: serviceAccount, VERCEL_ENV: "production" };
  let attestations = 0;
  const reads = [];
  const keys = [];
  const makeReader = (overrides) => make(
    { env: { ...env, ...overrides } },
    async ({audience}) => { attestations++; assert.equal(audience, `https://iam.googleapis.com/${provider}`); return "synthetic-oidc"; },
    class {
      constructor(options) {
        assert.deepEqual(options.scopes, ["https://www.googleapis.com/auth/analytics.readonly"]);
        assert.equal(options.audience, `//iam.googleapis.com/${provider}`);
        assert.match(options.service_account_impersonation_url, /\/reporter@synthetic-project\.iam\.gserviceaccount\.com:generateAccessToken$/);
        this.getAccessToken = async () => {
          assert.equal(await options.subject_token_supplier.getSubjectToken(), "synthetic-oidc");
          return { token: "synthetic-google-token" };
        };
      }
    },
    (fn, key) => { keys.push(key); return fn; },
    findAnalyticsSite, reportWindows, readSiteTraffic,
    async (url, request) => {
      reads.push(url);
      assert.equal(new URL(url).origin, "https://analyticsdata.googleapis.com");
      assert.equal(request.headers.Authorization, "Bearer synthetic-google-token");
      assert.equal(request.cache, "no-store");
      assert.equal(request.redirect, "error");
      return Response.json({ reports: JSON.parse(request.body).requests.map(() => meta) });
    },
  );
  assert.equal(await makeReader({VERCEL_ENV:"preview"})("coglyde/talaba-racing",7), null);
  assert.equal(await makeReader({})("coglyde/unrelated",7), null);
  assert.equal(attestations, 0);
  assert.equal((await makeReader({})("coglyde/talaba-racing",7)).site.label, "Talaba Racing");
  assert.equal((await makeReader({})("coglyde/nopointmusic",7)).site.label, "No Point Music");
  assert.equal(attestations, 2);
  assert.deepEqual(reads.map((url) => new URL(url).pathname), [talaba, talaba, music, music].map(({propertyId}) => `/v1beta/properties/${propertyId}:batchRunReports`));
  assert.notDeepEqual(keys[0], keys[1]);
  assert.ok(!JSON.stringify(keys).includes("synthetic-oidc"));
  assert.ok(!JSON.stringify(keys).includes("synthetic-google-token"));
});

test("pre-tracking dates are unmeasured and comparisons require a complete prior period", async () => {
  const recent = { ...talaba, trackingStartedOn: "2026-12-12" };
  let calls = [];
  const report = await readSiteTraffic(recent, windows, async (requests) => {
    calls.push(...requests);
    return requests.map((r) => r.dimensions?.[0].name === "date"
      ? { ...meta, rows: [gaRow([8, 9, 10], "20261212")] }
      : r.dimensions ? meta : { ...meta, rows: [gaRow([8, 8, 9, 10, 0.5, 90])] });
  });
  assert.equal(calls.length, 8);
  assert.ok(calls.every((r) => r.dateRanges[0].startDate === recent.trackingStartedOn));
  assert.equal(report.previous, null);
  assert.equal(report.current.visitors, 8);
  assert.deepEqual(report.daily.map((point) => point.visitors), [null, null, null, null, null, null, 8]);
  const empty = await readSiteTraffic({ ...recent, trackingStartedOn: "2026-12-13" }, windows,
    async () => assert.fail("a period entirely before launch must not query GA4"));
  assert.equal(empty.current, null);
  assert.equal(empty.previous, null);
  assert.ok(empty.daily.every((point) => point.visitors === null));
  const covered = await readSiteTraffic({ ...recent, trackingStartedOn: "2026-11-27" }, windows,
    async (batch) => batch.map(() => meta));
  assert.equal(covered.previous.visitors, 0);
  assert.equal(covered.daily[0].visitors, 0);
});
