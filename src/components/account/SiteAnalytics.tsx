"use client";

import { useEffect, useState } from "react";
import { BarChart3, Eye, HeartHandshake, UsersRound } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import type { SiteTraffic } from "@/lib/site-analytics";

type View =
  | { status: "loading" | "not_connected" | "unavailable" }
  | { status: "ready"; report: SiteTraffic };

const format = new Intl.NumberFormat("en-CA");

export function SiteAnalytics({ clientId }: { clientId?: string }) {
  const [loaded, setLoaded] = useState<{ clientId?: string; view: View }>({ view: { status: "loading" } });
  const [retry, setRetry] = useState(0);
  const view: View = loaded.clientId === clientId ? loaded.view : { status: "loading" };

  useEffect(() => {
    const controller = new AbortController();
    const query = clientId ? "?" + new URLSearchParams({ viewAs: clientId }) : "";
    void (async () => {
      try {
        const response = await fetch("/api/account/analytics" + query, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Could not load traffic");
        const data = await response.json() as View;
        if (!controller.signal.aborted) setLoaded({ clientId, view: data });
      } catch {
        if (!controller.signal.aborted) setLoaded({ clientId, view: { status: "unavailable" } });
      }
    })();
    return () => controller.abort();
  }, [clientId, retry]);

  if (view.status !== "ready") {
    const content = {
      loading: ["Loading site traffic", "Getting the latest completed days."],
      not_connected: ["Analytics isn’t connected yet", "Once connected, visitor counts and page views will appear here."],
      unavailable: ["Analytics couldn’t load", "The traffic source is temporarily unavailable. Try again in a moment."],
    }[view.status];
    return (
      <Card className="border-transparent">
        <CardContent className="flex flex-col items-center justify-center gap-3 py-16 text-center" aria-live="polite">
          <BarChart3 className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
          <h2 className="font-medium text-foreground">{content[0]}</h2>
          <p className="text-sm text-muted-foreground">{content[1]}</p>
          {view.status === "unavailable" && (
            <button type="button" className="rounded-md border border-white/15 px-3 py-2 text-sm hover:bg-white/10"
              onClick={() => { setLoaded({ clientId, view: { status: "loading" } }); setRetry((n) => n + 1); }}>
              Try again
            </button>
          )}
        </CardContent>
      </Card>
    );
  }

  const { current, previous } = view.report;
  const metrics = [
    { label: "Site visitors", now: current.site.visitors, before: previous.site.visitors, Icon: UsersRound },
    { label: "Site page views", now: current.site.pageviews, before: previous.site.pageviews, Icon: Eye },
    { label: "Sponsorship page views", now: current.sponsorships.pageviews, before: previous.sponsorships.pageviews, Icon: HeartHandshake },
  ];

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">Website performance</p>
        <h2 className="text-2xl font-semibold text-foreground">Site traffic</h2>
        <p className="text-sm text-muted-foreground">
          {current.window.label} vs. {previous.window.label} · Vancouver time
        </p>
      </header>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {metrics.map(({ label, now, before, Icon }) => {
          const change = now - before;
          return (
            <Card className="border-white/10" key={label}>
              <CardContent className="space-y-2 p-5">
                <h3 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /> {label}
                </h3>
                <p className="text-3xl font-semibold tabular-nums text-foreground">{format.format(now)}</p>
                <p className="text-sm text-muted-foreground">
                  Previously {format.format(before)} · {change === 0 ? "No change" : `${change > 0 ? "+" : "−"}${format.format(Math.abs(change))}`}
                </p>
              </CardContent>
            </Card>
          );
        })}
      </div>
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm">
        <h3 className="font-medium text-foreground">Sponsorship interest</h3>
        <p className="mt-1 text-muted-foreground">
          {format.format(current.sponsorships.visitors)} {current.sponsorships.visitors === 1 ? "visitor" : "visitors"} to the sponsorship page in the latest period.
          These are all visits to that page. They don’t identify who clicked a link in a proposal.
        </p>
      </div>
    </div>
  );
}
