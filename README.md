# Pension Tracker

A Vercel-ready pension dashboard that reads a live OneDrive Excel workbook through a server-side API route and turns it into charts, summary cards and a recent-entry table.

## What it does

- Pulls your live Excel workbook from OneDrive from the server, not the browser.
- Parses the first worksheet using SheetJS.
- Detects date/month, pension value/balance, contribution and growth/return columns.
- Calculates estimated growth when contribution data exists but a growth column does not.
- Shows a pension value trend, contribution vs growth chart, summary cards and latest rows.
- Refreshes the browser every 5 minutes and disables server-side caching.

## Expected spreadsheet layout

The app is deliberately flexible, but the first sheet should ideally include columns like:

| Date / Month | Pension Value / Balance | Contributions | Growth |
|---|---:|---:|---:|
| Jan 2026 | 22500 | 16700 | 5800 |

It will also try to understand headers such as `Pot`, `Current Value`, `Fund Value`, `Total Contributions`, `Employee`, `Employer`, `Investment Return`, `Gain` and `Growth`.

## Local setup

```bash
npm install
cp .env.local.example .env.local
npm run dev
```

Then open `http://localhost:3000`.

## Vercel setup

1. Push this folder to a GitHub repository.
2. Import the repository into Vercel.
3. Add an Environment Variable called `PENSION_SOURCE_URL`.
4. Paste your OneDrive Excel sharing link as the value.
5. Deploy.

## Important OneDrive note

For personal OneDrive sharing links, the app tries three download patterns:

1. The URL as provided.
2. The same URL with `download=1`.
3. The OneDrive shared-content API pattern.

For work/SharePoint OneDrive files, anonymous download may be blocked. In that case, either create a public download link, publish the data as CSV, or extend the API route to use Microsoft Graph authentication.

## Files to edit first

- `app/page.jsx` controls the dashboard layout.
- `app/api/pension/route.js` controls source fetching and column detection.
- `app/globals.css` controls styling.
