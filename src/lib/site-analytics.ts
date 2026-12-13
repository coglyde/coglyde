import { z } from "zod";

export const ranges = [7, 28, 90] as const;
export type ReportDays = (typeof ranges)[number];
export function parseReportDays(value: string | null): ReportDays | null {
  if (value === null) return 28;
  if (value === "7" || value === "28" || value === "90") return Number(value) as ReportDays;
  return null;
}

const siteSchema = z.object({
  label: z.string().min(1).max(100),
  host: z.string().regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)+$/),
  propertyId: z.string().regex(/^\d{5,20}$/),
  trackingStartedOn: z.iso.date().optional(),
  timeZone: z.string().refine((value) => {
    try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; }
  }),
}).strict();
type AnalyticsSite = z.infer<typeof siteSchema>;
export function findAnalyticsSite(repo: string | null, config: string | undefined): AnalyticsSite | null {
  if (!repo || !config) return null;
  const sites = z.record(z.string().regex(/^[\w.-]+\/[\w.-]+$/), siteSchema).parse(JSON.parse(config));
  const values = Object.values(sites);
  if (new Set(values.map((site) => site.propertyId)).size !== values.length ||
      new Set(values.map((site) => site.host)).size !== values.length) {
    throw new Error("Each client site must use a dedicated analytics property and hostname");
  }
  return Object.hasOwn(sites, repo) ? sites[repo] : null;
}

const dayMs = 86_400_000;
function isoDate(date: number) { return new Date(date).toISOString().slice(0, 10); }
export function reportWindows(days: ReportDays, timeZone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const today = Date.UTC(read("year"), read("month") - 1, read("day"));
  return {
    current: { startDate: isoDate(today - days * dayMs), endDate: isoDate(today - dayMs) },
    previous: { startDate: isoDate(today - 2 * days * dayMs), endDate: isoDate(today - (days + 1) * dayMs) },
  };
}

type Windows = ReturnType<typeof reportWindows>;
const metricNames = ["totalUsers", "newUsers", "sessions", "screenPageViews", "engagementRate", "userEngagementDuration"] as const;
type Totals = {
  visitors: number; newVisitors: number; sessions: number; views: number; engagementRate: number; engagementPerSession: number;
};
type Point = { date: string; visitors: number | null; sessions: number | null; views: number | null };
type Breakdown = { label: string; count: number };
type BreakdownKey = "pages" | "landingPages" | "channels" | "sources" | "countries" | "devices";
export type SiteTraffic = {
  site: Pick<AnalyticsSite, "label" | "host" | "timeZone" | "trackingStartedOn">;
  windows: Windows;
  current: Totals | null;
  previous: Totals | null;
  daily: Point[];
  breakdowns: Record<BreakdownKey, Breakdown[]>;
  limited: boolean;
};

type ReportRequest = {
  dateRanges: [Windows["current"]];
  dimensions?: { name: string }[];
  metrics: { name: string }[];
  orderBys?: { metric: { metricName: string }; desc: true }[];
  limit?: number;
};
type Row = { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] };
type GaReport = { rows?: Row[]; metadata?: { timeZone?: string; subjectToThresholding?: boolean; dataLossFromOtherRow?: boolean; samplingMetadatas?: unknown[] } };

function number(row: Row, index: number) {
  const raw = row.metricValues?.[index]?.value;
  const value = Number(raw);
  if (!raw?.trim() || !Number.isFinite(value) || value < 0) throw new Error("Invalid analytics metric");
  return value;
}
function dimension(row: Row) {
  const value = row.dimensionValues?.[0]?.value;
  if (typeof value !== "string") throw new Error("Invalid analytics dimension");
  return value;
}
function totals(rows: Row[] = []): Totals {
  const [visitors, newVisitors, sessions, views, engagementRate, duration] =
    rows[0] ? metricNames.map((_, i) => number(rows[0], i)) : [0, 0, 0, 0, 0, 0];
  return { visitors, newVisitors, sessions, views, engagementRate, engagementPerSession: sessions ? duration / sessions : 0 };
}

const breakdowns = {
  pages: ["pagePath", "screenPageViews", 10],
  landingPages: ["landingPage", "sessions", 10],
  channels: ["sessionDefaultChannelGroup", "sessions", 10],
  sources: ["sessionSourceMedium", "sessions", 10],
  countries: ["country", "sessions", 10],
  devices: ["deviceCategory", "sessions", 6],
} as const;

function canonicalZone(zone: string) {
  return new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;
}

export async function readSiteTraffic(
  site: AnalyticsSite,
  windows: Windows,
  load: (requests: ReportRequest[]) => Promise<GaReport[]>,
): Promise<SiteTraffic> {
  const request = (date: Windows["current"], metrics: readonly string[], dimension?: string): ReportRequest => ({
    dateRanges: [date],
    metrics: metrics.map((name) => ({ name })),
    ...(dimension ? { dimensions: [{ name: dimension }] } : {}),
  });
  const entries = Object.entries(breakdowns) as [BreakdownKey, typeof breakdowns[BreakdownKey]][];
  const started = site.trackingStartedOn;
  const currentRange = started && started > windows.current.startDate
    ? { ...windows.current, startDate: started }
    : windows.current;
  // A tracking launch date can represent a partial day; compare only fully tracked periods.
  const compare = !started || started < windows.previous.startDate;
  const haveCurrent = currentRange.startDate <= currentRange.endDate;
  const reports = haveCurrent ? [
    request(currentRange, metricNames),
    request(currentRange, ["totalUsers", "sessions", "screenPageViews"], "date"),
    ...entries.map(([, [name, metric, limit]]) => ({
      ...request(currentRange, [metric], name), limit,
      orderBys: [{ metric: { metricName: metric }, desc: true as const }],
    })),
    ...(compare ? [request(windows.previous, metricNames)] : []),
  ] : [];
  async function batch(requests: ReportRequest[]) {
    const result = await load(requests);
    if (!Array.isArray(result) || result.length !== requests.length) throw new Error("Incomplete analytics reports");
    for (const item of result) {
      if (!item?.metadata || (item.rows !== undefined && !Array.isArray(item.rows))) {
        throw new Error("Invalid analytics reports");
      }
      if (item.metadata.timeZone && canonicalZone(item.metadata.timeZone) !== canonicalZone(site.timeZone)) {
        throw new Error("Reporting timezone does not match the site's configuration");
      }
    }
    return result;
  }
  const [first, second] = haveCurrent
    ? await Promise.all([batch(reports.slice(0, 5)), batch(reports.slice(5))])
    : [[], []];
  const data = [...first, ...second];
  const prior = compare ? data.at(2 + entries.length) : undefined;
  if ([data[0], prior].some((x) => x && !x.rows?.length && x.metadata?.subjectToThresholding)) {
    throw new Error("Totals are not available");
  }
  const byDate = new Map((data[1]?.rows ?? []).map((row) => {
    const day = dimension(row);
    return [day, [number(row, 0), number(row, 1), number(row, 2)]];
  }));
  const daily: Point[] = [];
  for (let t = Date.parse(windows.current.startDate); t <= Date.parse(windows.current.endDate); t += dayMs) {
    const date = isoDate(t);
    const values = started && date < started ? undefined : byDate.get(date.replaceAll("-", ""));
    const blank = (started && date < started) || data[1]?.metadata?.subjectToThresholding;
    const [visitors, sessions, views] = values ?? (blank ? [null, null, null] : [0, 0, 0]);
    daily.push({ date, visitors, sessions, views });
  }
  return {
    site: { label: site.label, host: site.host, timeZone: site.timeZone, trackingStartedOn: started },
    windows, current: haveCurrent ? totals(data[0]?.rows) : null, previous: prior ? totals(prior.rows) : null, daily,
    breakdowns: Object.fromEntries(entries.map(([key], i) => [key, (data[i + 2]?.rows ?? []).map((row) => ({
      label: dimension(row).slice(0, 300), count: number(row, 0),
    }))])) as SiteTraffic["breakdowns"],
    limited: data.some((x) => x.metadata?.subjectToThresholding || x.metadata?.dataLossFromOtherRow || x.metadata?.samplingMetadatas?.length),
  };
}
