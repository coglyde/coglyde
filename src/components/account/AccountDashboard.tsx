"use client";

import { useState } from "react";
import {
  LayoutDashboard,
  Globe,
  SquarePen,
  BarChart3,
  CreditCard,
  Wallet,
  Settings as SettingsIcon,
  LifeBuoy,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { OverviewSection } from "./OverviewSection";
import { AdminSites } from "./AdminSites";
import { AccountMessageForm } from "./AccountMessageForm";
import { AnalyticsPlaceholder } from "./AnalyticsPlaceholder";
import { SubscriptionSection } from "./SubscriptionSection";
import { AiCredits } from "./AiCredits";
import { AccountSettings } from "./AccountSettings";
import type { PlanSummary } from "@/lib/stripe-customer";
import type { Capabilities } from "@/lib/capabilities";
import type { ClientSite } from "@/lib/client-site";

export type SectionId =
  | "overview"
  | "sites"
  | "updates"
  | "analytics"
  | "ai"
  | "billing"
  | "settings"
  | "support";
type NavItem = { id: SectionId; label: string; icon: LucideIcon };

type Props = {
  subscriptions: PlanSummary[];
  hasSubscriptions: boolean;
  capabilities: Capabilities;
  userName: string;
  senderEmail: string;
  site: ClientSite;
  isAdmin: boolean;
  openCredits?: boolean;
  openAnalytics?: boolean;
  adminReportUrl?: string;
  checkoutReturned?: boolean;
  impersonating?: { id: string; name: string } | null;
};

export function AccountDashboard({
  subscriptions,
  hasSubscriptions,
  capabilities,
  userName,
  senderEmail,
  site,
  isAdmin,
  openCredits,
  openAnalytics,
  adminReportUrl,
  checkoutReturned,
  impersonating,
}: Props) {
  const clientId = impersonating?.id;
  const allItems: NavItem[] = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "sites", label: "Clients", icon: Globe },
    { id: "updates", label: "Website updates", icon: SquarePen },
    { id: "analytics", label: "Analytics", icon: BarChart3 },
    { id: "ai", label: "AI credits", icon: Wallet },
    { id: "billing", label: "Billing", icon: CreditCard },
    { id: "settings", label: "Settings", icon: SettingsIcon },
    { id: "support", label: "Support", icon: LifeBuoy },
  ];
  const items = allItems.filter((item) => {
    if (item.id === "ai" || item.id === "settings" || item.id === "support") return !impersonating;
    if (item.id === "sites") return isAdmin;
    if (item.id === "updates") return capabilities.siteUpdates;
    return true;
  });
  const [active, setActive] = useState<SectionId>(
    () => {
      if (openAnalytics) return "analytics";
      if (impersonating) return "overview";
      if (openCredits) return "ai";
      if (isAdmin) return "sites";
      return "overview";
    },
  );

  return (
    <div>
      {impersonating && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/10 px-4 py-3">
          <p className="min-w-0 text-sm text-white [overflow-wrap:anywhere]">
            <span className="text-white/60">Viewing as</span>{" "}
            <span className="font-semibold">{impersonating.name}</span>{" "}
            {site.url && site.name !== impersonating.name && <span className="text-white/70">· {site.name}</span>}
          </p>
          <a
            href="/account"
            className="rounded-md border border-white/15 px-3 py-1.5 text-sm text-white/80 transition-colors hover:border-white/30 hover:text-white"
          >
            Back to clients
          </a>
        </div>
      )}

      <div className="flex flex-col gap-8 md:flex-row md:gap-10">
        {/* Side nav: horizontal scroll on mobile, a column on desktop. */}
        <aside className="shrink-0 md:w-52 lg:w-56">
        <nav className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1 md:mx-0 md:flex-col md:overflow-visible md:px-0">
          {items.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? "page" : undefined}
                onClick={() => setActive(item.id)}
                className={cn(
                  "flex items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-white/10 text-white"
                    : "text-white/55 hover:bg-white/[0.06] hover:text-white",
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </nav>
      </aside>

      <section className="min-w-0 flex-1">
        {active === "overview" && (
          <OverviewSection
            userName={userName}
            site={site}
            capabilities={capabilities}
            hasSubscriptions={hasSubscriptions}
            clientView={!!impersonating}
            onNavigate={setActive}
          />
        )}
        {active === "sites" && <AdminSites />}
        {active === "updates" && capabilities.siteUpdates && (
          <AccountMessageForm kind="update" site={site} clientId={clientId} senderEmail={senderEmail} />
        )}
        {active === "analytics" && <AnalyticsPlaceholder adminReportUrl={adminReportUrl} />}
        {active === "ai" && !impersonating && <AiCredits checkoutReturned={checkoutReturned} />}
        {active === "billing" && (
          <SubscriptionSection readOnly={!!impersonating} subscriptions={subscriptions} hasSubscriptions={hasSubscriptions} />
        )}
        {active === "settings" && <AccountSettings />}
        {active === "support" && !impersonating && (
          <AccountMessageForm kind="support" site={site} senderEmail={senderEmail} />
        )}
        </section>
      </div>
    </div>
  );
}
