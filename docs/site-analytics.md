# Client website analytics

Coglyde's authenticated `/account?section=analytics` view reads a website's dedicated Google Analytics 4 property. It shows 7, 28, or 90 completed calendar days, compares the preceding period, and reports totals, daily trends, top pages and landing pages, channels, sources, countries, and devices. No per-client UI, Vercel analytics token, database, or scheduled export is needed.

## Initial setup (once per Coglyde deployment)

1. In a Coglyde-owned Google Cloud project, enable Google Analytics Data, Security Token Service, IAM, and IAM Service Account Credentials APIs where required.
2. Follow [Vercel's Google Cloud federation guide](https://vercel.com/docs/oidc/gcp). Use a team issuer and the **default provider audience**. Restrict the provider and the service-account impersonation binding to the exact Coglyde Vercel project and the **production** environment. Grant that principal only workload-identity impersonation on a dedicated reporting service account. Don't grant a project-wide role or create a key file. Grant the reporting service account **Viewer on individual GA4 properties only**.
3. Set server-only Vercel production variables: `COGLYDE_GA4_WIF_PROVIDER` (the provider resource name beginning `projects/`, without any URL prefix), `COGLYDE_GA4_SERVICE_ACCOUNT_EMAIL`, and `COGLYDE_GA4_SITES`. The app uses short-lived credentials; there is no password or key file to rotate and no preview access to live analytics.
4. The site map keys are **exact verified** Clerk `privateMetadata.contentRepo` values. Use the numeric GA4 property ID (not the `G-…` measurement ID) and the precise property reporting time zone. One dedicated property and canonical hostname per entry. Example for the first rollout:

   ```json
   {
     "coglyde/talaba-racing": {
       "label": "Talaba Racing",
       "host": "www.talabaracing.com",
       "propertyId": "569447777",
       "trackingStartedOn": "2026-12-12",
       "timeZone": "America/Vancouver"
     }
   }
   ```

## Add another client

- Find the property's existing Google tag first; don't add a duplicate tag. If no dedicated property is collecting, provision and install one through the site's own approved release/consent process. Confirm a tagged test visit in GA4 Realtime.
- Confirm the owner's intended Coglyde account and its Clerk **private** repo mapping. Keep it unique to that client's site. Grant the reporting account Viewer on that new property and add one registry entry. No UI code change is required. Table rows with a pending setup must not be configured with synthetic metrics or placeholder IDs.
- Repository access can belong to an editor. Only enable `privateMetadata.features.analytics: true` on the verified client account after checking the property and the intended recipient. Without that flag only verified Coglyde admins can retrieve a mapped report in client view.
- Redeploy Coglyde after updating environment settings. Confirm the account sees only its own report and that another client cannot select it. Compare the totals against the same completed dates in GA4. Verify 7/28/90 day controls, a phone layout, and a fresh/empty site.
- No Point Music's known repo is `coglyde/nopointmusic`, live at `www.nopointmusic.com`. Verify its existing GA4 property or install a new tag before adding it.
- Majidian Barbers's known repo is `coglyde/majidian-barbers`, live at `www.majidianbarbers.com`. The repo includes Vercel Web Analytics, not a GA4 tag in its root layout. Verify its GA4 property and the owner's Coglyde account mapping before adding it. Tests use synthetic property IDs and users.

## Reporting notes

- Totals come from dedicated GA4 queries; daily visitor counts are not added up to calculate period visitors. Rows without a query string are used for page and landing-page breakdowns. No demographic segments, user IDs, or raw events are exposed by the dashboard.
- The authenticated response is private and non-cacheable by the browser or CDN. Server-side aggregate caching refreshes in 15 minutes, keyed by client repo, property, and exact dates. After moving or revoking a property, remove the site mapping immediately rather than waiting out the aggregate cache.
- Set optional `trackingStartedOn` to the first verified collection date in the property timezone. Earlier dates are unmeasured, and comparisons only appear for full tracked periods. Leave it unset if the start date cannot be verified.
- Recent Google data can still be incomplete, and Google may apply thresholds, sampling or grouping. An unconnected or temporarily unavailable source is not reported as zero.
- Search Console results, booking/sale conversions, and client-specific campaign dashboards aren't part of this report.

Run the report and account-isolation tests with `node --test scripts/site-analytics.test.mjs` (Node 22.18+).
