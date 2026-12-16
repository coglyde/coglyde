"use client";

import { useEffect, useState } from "react";
import { BarChart3, Clock3, Eye, Globe, MousePointer2, UserPlus, UsersRound } from "lucide-react";
import { AnalyticsPlaceholder } from "./AnalyticsPlaceholder";
import { Card, CardContent } from "@/components/ui/card";
import type { ReportDays, SiteTraffic } from "@/lib/site-analytics";

const ranges = [7, 28, 90] satisfies ReportDays[];

type View =
  | { status: "loading" | "not_connected" | "unavailable" }
  | { status: "ready"; report: SiteTraffic };

const format = new Intl.NumberFormat("en-CA");
const shortDate = new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });
const date = (value: string) => new Date(value + "T00:00:00Z");
const dateRange = (start: string, end: string) => shortDate.formatRange(date(start), date(end));
const duration = (seconds: number) => {
  const value = Math.round(seconds);
  return value < 60 ? `${value}s` : `${Math.floor(value / 60)}m ${value % 60}s`;
};
type Trend = "visitors" | "sessions" | "views";
const trendNames = { visitors: "Visitors", sessions: "Sessions", views: "Page views" };

export function SiteAnalytics({ clientId, adminReportUrl }: { clientId?: string; adminReportUrl?: string }) {
  const [days, setDays] = useState<ReportDays>(28);
  const [trend, setTrend] = useState<Trend>("visitors");
  const [loaded, setLoaded] = useState<{ clientId?: string; days?: ReportDays; view: View }>({ view: { status: "loading" } });
  const [retry, setRetry] = useState(0);
  const view: View = loaded.clientId === clientId && loaded.days === days ? loaded.view : { status: "loading" };

  useEffect(() => {
    const controller = new AbortController();
    const query = "?" + new URLSearchParams({ days: String(days), ...(clientId ? { viewAs: clientId } : {}) });
    void (async () => {
      try {
        const response = await fetch("/api/account/analytics" + query, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Could not load traffic");
        const data = await response.json() as View;
        if (!controller.signal.aborted) setLoaded({ clientId, days, view: data });
      } catch {
        if (!controller.signal.aborted) setLoaded({ clientId, days, view: { status: "unavailable" } });
      }
    })();
    return () => controller.abort();
  }, [clientId, days, retry]);

  if (adminReportUrl && view.status === "not_connected") {
    return <AnalyticsPlaceholder adminReportUrl={adminReportUrl} />;
  }

  const report = view.status === "ready" ? view.report : null;
  return (
    <section className="min-w-0 space-y-6" aria-label="Website analytics">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">Website performance</p>
          <h2 className="text-2xl font-semibold text-foreground">{report?.site.label ?? "Site traffic"}</h2>
          {report && <p className="break-words text-sm text-muted-foreground">{report.site.host}</p>}
        </div>
        {(report || view.status === "loading") && (
          <div role="group" aria-label="Report period" className="flex rounded-lg border border-white/10 p-1">
            {ranges.map((range) => (
              <button key={range} type="button" aria-pressed={days === range} onClick={() => setDays(range)}
                className={`rounded-md px-3 py-2 text-xs font-medium sm:text-sm ${days === range ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-white/5"}`}>
                {range} days
              </button>
            ))}
          </div>
        )}
      </header>
      {report ? <TrafficReport report={report} trend={trend} setTrend={setTrend} /> : (
        <Card className="border-white/10 py-0">
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center" aria-live="polite">
            <BarChart3 className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
            <h3 className="font-medium text-foreground">
              {view.status === "loading" ? "Loading site traffic" : view.status === "not_connected" ? "Analytics isn’t connected yet" : "Analytics couldn’t load"}
            </h3>
            <p className="max-w-sm text-sm text-muted-foreground">
              {view.status === "loading" ? "Getting the latest completed days." : view.status === "not_connected"
                ? "Traffic will appear here once this site is connected to Google Analytics."
                : "The traffic source is temporarily unavailable."}
            </p>
            {view.status === "unavailable" && (
              <button type="button" className="rounded-md border border-white/15 px-3 py-2 text-sm hover:bg-white/10"
                onClick={() => { setLoaded({ clientId, days, view: { status: "loading" } }); setRetry((n) => n + 1); }}>
                Try again
              </button>
            )}
          </CardContent>
        </Card>
      )}
    </section>
  );
}

function TrafficReport({ report, trend, setTrend }: {
  report: SiteTraffic; trend: Trend; setTrend: (metric: Trend) => void;
}) {
  const { current, previous, windows, daily, breakdowns } = report;
  const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
  const metrics = [
    { label: "Visitors", key: "visitors", Icon: UsersRound, display: format.format },
    { label: "New visitors", key: "newVisitors", Icon: UserPlus, display: format.format },
    { label: "Sessions", key: "sessions", Icon: MousePointer2, display: format.format },
    { label: "Page views", key: "views", Icon: Eye, display: format.format },
    { label: "Engagement rate", key: "engagementRate", Icon: Globe, display: percent },
    { label: "Avg. engagement / session", key: "engagementPerSession", Icon: Clock3, display: duration },
  ] as const;
  const max = Math.max(1, ...daily.map((point) => point[trend] ?? 0));
  const periodLabel = (period: typeof windows.current) => dateRange(period.startDate, period.endDate);
  return (
    <>
      <p className="text-sm text-muted-foreground">{periodLabel(windows.current)}{previous && ` vs. ${periodLabel(windows.previous)}`} · {report.site.timeZone.replaceAll("_", " ")}</p>
      {report.site.trackingStartedOn && <p className="rounded-lg border border-white/10 p-3 text-sm text-muted-foreground">
        Tracking started {new Intl.DateTimeFormat("en-CA", { dateStyle: "long", timeZone: "UTC" }).format(date(report.site.trackingStartedOn))}.
        {" "}Earlier dates weren’t measured.{!previous && " A full prior-period comparison isn’t available yet."}
      </p>}
      {!current && <p className="text-sm text-muted-foreground">No completed tracking days in this period yet.</p>}
      {report.limited && <p className="rounded-lg border border-white/10 p-3 text-sm text-muted-foreground">
        Google Analytics may hide, group, or sample some results for this period.
      </p>}
      {current?.sessions === 0 && current.views === 0 && (
        <p className="rounded-lg border border-white/10 p-3 text-sm text-muted-foreground">
          No traffic is reported for these completed days. New activity can take time to appear in Google Analytics.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        {metrics.map(({ label, key, Icon, display }) => (
          <Card className="border-white/10 py-0" key={key}>
            <CardContent className="space-y-2 p-3 sm:p-5">
              <h3 className="flex min-h-9 items-center gap-2 text-xs font-medium text-muted-foreground sm:text-sm">
                <Icon className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" />{label}
              </h3>
              <p className="text-2xl font-semibold tabular-nums sm:text-3xl">{current ? display(current[key]) : "—"}</p>
              <p className="text-xs text-muted-foreground">{previous ? `Prior period: ${display(previous[key])}` : "Prior period unavailable"}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card className="border-white/10 py-0">
        <CardContent className="space-y-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">Daily traffic</h3>
            <select aria-label="Daily traffic metric" value={trend} onChange={(event) => setTrend(event.target.value as Trend)}
              className="rounded-md border border-white/15 bg-background px-2 py-1.5 text-sm">
              {Object.entries(trendNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div aria-hidden="true" className="flex gap-2">
            <div className="flex flex-col justify-between text-xs tabular-nums text-muted-foreground"><span>{format.format(max)}</span><span>0</span></div>
            <svg viewBox={`0 0 ${daily.length * 8} 100`} preserveAspectRatio="none" className="h-36 min-w-0 flex-1 overflow-visible border-b border-white/10 text-primary">
              {daily.map((point, index) => {
                const value = point[trend];
                if (value === null) return <rect key={point.date} x={index * 8 + 1} y={94} width={6} height={6} fill="currentColor" opacity={0.25}>
                  <title>{shortDate.format(date(point.date))}: Not measured or unavailable</title>
                </rect>;
                const height = value / max * 100;
                return <rect key={point.date} x={index * 8 + 1} y={100 - height} width={6} height={height} fill="currentColor" opacity={0.78}>
                  <title>{shortDate.format(date(point.date))}: {format.format(value)} {trendNames[trend].toLowerCase()}</title>
                </rect>;
              })}
            </svg>
          </div>
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{shortDate.format(date(windows.current.startDate))}</span><span>{shortDate.format(date(windows.current.endDate))}</span>
          </div>
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">View daily numbers</summary>
            <table className="mt-2 w-full text-left">
              <thead><tr><th scope="col">Date</th><th scope="col" className="text-right">{trendNames[trend]}</th></tr></thead>
              <tbody>{daily.map((point) => <tr key={point.date} className="border-t border-white/10">
                <td className="py-1.5">{shortDate.format(date(point.date))}</td><td className="text-right tabular-nums">{point[trend] === null ? "Not available" : format.format(point[trend])}</td>
              </tr>)}</tbody>
            </table>
          </details>
        </CardContent>
      </Card>
      <div className="grid gap-3 lg:grid-cols-2">
        <Breakdown title="Most viewed pages" metric="Page views" rows={breakdowns.pages} />
        <Breakdown title="Top landing pages" metric="Sessions" rows={breakdowns.landingPages} />
        <Breakdown title="Traffic channels" metric="Sessions" rows={breakdowns.channels} />
        <Breakdown title="Traffic sources" metric="Sessions" rows={breakdowns.sources} />
        <Breakdown title="Countries" metric="Sessions" rows={breakdowns.countries} />
        <Breakdown title="Devices" metric="Sessions" rows={breakdowns.devices} />
      </div>
      <p className="text-xs text-muted-foreground">Source: Google Analytics. Visitor totals count distinct users across the selected period; daily visitors don’t add up to that total.</p>
    </>
  );
}

function Breakdown({ title, metric, rows }: {
  title: string; metric: string; rows: SiteTraffic["breakdowns"]["pages"];
}) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  return <Card className="min-w-0 border-white/10 py-0">
    <CardContent className="space-y-4 p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold">{title}</h3><span className="shrink-0 text-xs text-muted-foreground">{metric}</span>
      </div>
      {rows.length > 0 ? (
        <ul className="space-y-2">{rows.map(({ label, count }) => (
          <li key={label} className="relative isolate grid grid-cols-[minmax(0,1fr)_auto] gap-3 overflow-hidden rounded px-2.5 py-1.5 text-sm">
            <div className="absolute inset-y-0 left-0 -z-10 rounded bg-primary/10" aria-hidden="true" style={{ width: `${count / max * 100}%` }} />
            <span className="break-words">{label === "(not set)" || !label ? "Not available" : label}</span>
            <span className="tabular-nums">{format.format(count)}</span>
          </li>
        ))}</ul>
      ) : <p className="text-sm text-muted-foreground">No data for this period.</p>}
    </CardContent>
  </Card>;
}
