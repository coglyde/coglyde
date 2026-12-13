import "server-only";
import { getVercelOidcToken } from "@vercel/oidc";
import { IdentityPoolClient } from "google-auth-library";
import { unstable_cache } from "next/cache";
import { findAnalyticsSite, readSiteTraffic, reportWindows, type ReportDays } from "./site-analytics";

function reportingIdentity() {
  const provider = process.env.COGLYDE_GA4_WIF_PROVIDER?.trim();
  const email = process.env.COGLYDE_GA4_SERVICE_ACCOUNT_EMAIL?.trim();
  if (!provider || !email || process.env.VERCEL_ENV !== "production") return null;
  if (!/^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(provider) ||
      !/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(email)) {
    throw new Error("Invalid reporting identity");
  }
  return { provider, email };
}

export async function getSiteTraffic(repo: string | null, days: ReportDays) {
  if (!repo) return null;
  const site = findAnalyticsSite(repo, process.env.COGLYDE_GA4_SITES);
  const identity = reportingIdentity();
  if (!site || !identity) return null;
  const windows = reportWindows(days, site.timeZone);
  // Obtain request identity outside the cache; never persist the OIDC token.
  const assertion = await getVercelOidcToken({ audience: `https://iam.googleapis.com/${identity.provider}` });
  return unstable_cache(async () => {
    const auth = new IdentityPoolClient({
      audience: `//iam.googleapis.com/${identity.provider}`,
      subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
      token_url: "https://sts.googleapis.com/v1/token",
      service_account_impersonation_url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${identity.email}:generateAccessToken`,
      subject_token_supplier: { getSubjectToken: async () => assertion },
      scopes: ["https://www.googleapis.com/auth/analytics.readonly"],
    });
    const { token } = await auth.getAccessToken();
    if (!token) throw new Error("Reporting credentials unavailable");
    return readSiteTraffic(site, windows, async (requests) => {
      const response = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${site.propertyId}:batchRunReports`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ requests }),
        signal: AbortSignal.timeout(7000),
        redirect: "error",
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`GA4 reporting request failed (${response.status})`);
      return (await response.json()).reports;
    });
  }, ["coglyde-site-analytics-v2", repo, site.propertyId, site.host, site.label, site.timeZone, site.trackingStartedOn ?? "", identity.provider, identity.email, windows.current.startDate, windows.current.endDate], {
    revalidate: 900,
  })();
}
