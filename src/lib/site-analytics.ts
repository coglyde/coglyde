export type Traffic = { visitors: number; pageviews: number };

const PROJECT_REPO = "coglyde/talaba-racing";
const DAY = 86_400_000;
// Vancouver stays on UTC−07 year-round. Align reports to completed local days.
const OFFSET = 7 * 3_600_000;
const SPONSORSHIPS_FILTER = "requestPath eq '/sponsorships'";

export type ReportWindow = { since: string; until: string; label: string };
export type SiteTraffic = {
  current: { window: ReportWindow; site: Traffic; sponsorships: Traffic };
  previous: { window: ReportWindow; site: Traffic; sponsorships: Traffic };
};

export function hasSiteTraffic(repo: string | null) {
  return repo === PROJECT_REPO;
}

export function reportWindows(now = new Date()) {
  const today = Math.floor((now.getTime() - OFFSET) / DAY) * DAY + OFFSET;
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Etc/GMT+7",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  function window(start: number, end: number): ReportWindow {
    // The Vercel end point is inclusive.
    const before = new Date(end - 1);
    const since = new Date(start);
    return { since: since.toISOString(), until: before.toISOString(), label: format.formatRange(since, before) };
  }
  return {
    current: window(today - 7 * DAY, today),
    previous: window(today - 14 * DAY, today - 7 * DAY),
  };
}

type VercelSource = { token: string; projectId: string; scope: string };
export async function readSiteTraffic(
  source: VercelSource,
  now = new Date(),
  request: typeof fetch = fetch,
): Promise<SiteTraffic> {
  const windows = reportWindows(now);
  async function count(window: ReportWindow, filter?: string): Promise<Traffic> {
    const url = new URL("https://api.vercel.com/v1/query/web-analytics/visits/count");
    url.search = new URLSearchParams({
      projectId: source.projectId,
      ...(/^[Tt]eam_/.test(source.scope) ? { teamId: source.scope } : { slug: source.scope }),
      since: window.since,
      until: window.until,
      ...(filter ? { filter } : {}),
    }).toString();
    const response = await request(url, {
      headers: { Authorization: `Bearer ${source.token}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error("Analytics query failed");
    const body = await response.json() as { data?: { visitors?: unknown; pageviews?: unknown } };
    const visitors = body?.data?.visitors;
    const pageviews = body?.data?.pageviews;
    if (typeof visitors !== "number" || typeof pageviews !== "number" ||
        !Number.isSafeInteger(visitors) || !Number.isSafeInteger(pageviews) ||
        visitors < 0 || pageviews < 0) {
      throw new Error("Invalid analytics response");
    }
    return { visitors, pageviews };
  }
  const [site, sponsorships, prevSite, prevSponsorships] = await Promise.all([
    count(windows.current),
    count(windows.current, SPONSORSHIPS_FILTER),
    count(windows.previous),
    count(windows.previous, SPONSORSHIPS_FILTER),
  ]);
  return {
    current: { window: windows.current, site, sponsorships },
    previous: { window: windows.previous, site: prevSite, sponsorships: prevSponsorships },
  };
}
