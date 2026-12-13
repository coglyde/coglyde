# Talaba site traffic in Coglyde
1. Confirm the Talaba client's existing Clerk private metadata has `contentRepo: "coglyde/talaba-racing"`. No other account is mapped by default. Admin preview additionally requires a verified admin email.
2. Confirm Web Analytics is enabled for the standalone Talaba Racing Vercel project. In Coglyde's server-only environment set `TALABA_VERCEL_PROJECT_ID`, `TALABA_VERCEL_TEAM` (team ID or slug) and `TALABA_VERCEL_ANALYTICS_TOKEN` with the least privilege available for these read queries. Do not put the token in a public env variable, Slack, or Git.
3. Open `/account?section=analytics` as the Talaba client, verify these figures against Vercel for the same completed Vancouver windows, and verify that a different client cannot see them. Confirm the blocked/error state with a missing or denied analytics source. Existing untagged proposal links cannot be attributed; sponsorship totals represent all visitors to that page.
4. Separately, use a dedicated proposal landing path or campaign link for future proposals if attribution is needed. Do not present old visits as proposal clicks.

Test: `node --experimental-strip-types --test scripts/site-analytics.test.mjs` (Node 22.18+).
