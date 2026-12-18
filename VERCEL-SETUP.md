# PMX Vercel setup

Import this repository into Vercel as a private GitHub repository. Vercel can read the private repository; the deployed URL is separate from repository visibility, so keep PMX owner MFA enabled and use Vercel project protection if the deployment itself must be private.

The unified PMX command center is the root `index.html` generated from `pmx.html`. Other HTML pages remain available as files and existing route aliases, including `analysis.html`, `consumer-traffic.html`, `sites.html`, `dashboard.html`, `analysis-workspace.html`, `analysis-status.html`, and `realtime-analysis.html`.

Add these Vercel Environment Variables for the Production environment:

- `DATABASE_URL`
- `OWNER_EMAIL`
- `GMAIL_USER`
- `GMAIL_APP_PASSWORD`
- `PMX_MFA_SECRET`
- `VISITOR_HASH_SECRET`

Deploy from Vercel. Do not use GitHub Pages for this package because it cannot execute `api/index.js`, MySQL access, or Gmail MFA.
