import { BarChart3 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

// Gated Analytics section. Shown until a client's analytics collection is wired
// (the analytics phase replaces this with real charts).
export function AnalyticsPlaceholder({ adminReportUrl }: { adminReportUrl?: string }) {
  return (
    <Card className="border-transparent">
      <CardContent className="flex flex-col items-center justify-center gap-3 py-16 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
          <BarChart3 className="h-6 w-6 text-muted-foreground" />
        </div>
        {adminReportUrl ? (
          <>
            <h2 className="text-lg font-semibold">Website analytics</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              Reports are available in Google Analytics. Sign in with a Google account that has access to this site.
            </p>
            <a
              className="rounded-lg border border-white/20 px-4 py-3 text-sm font-medium hover:bg-white/10"
              href={adminReportUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open Google Analytics <span aria-hidden="true">↗</span>
            </a>
          </>
        ) : (
          <div className="space-y-1">
            <h2 className="font-medium text-foreground">Analytics isn’t connected to this dashboard</h2>
            <p className="mx-auto max-w-sm text-sm text-muted-foreground">
              Contact Coglyde for access to your site’s traffic reports.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
