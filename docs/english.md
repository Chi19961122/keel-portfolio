# Keel · A futures trading journal

A profitable week can hide a string of poor decisions. Keel lets you start with the weekly result, find the session that changed it and read the notes behind individual trades.

**[Open the demo](https://keel-portfolio.pingchi-f.chatgpt.site/)** · [繁體中文](../README.md) · [Security](../SECURITY.md) · [Deployment](deployment.md)

![Monthly overview with the trading dial and the selected session](screenshots/dashboard.png)

## A two-minute walkthrough

1. Choose **Open demo**. The one shared account uses `demo@keel.example` and `KeelDemo2026!`. All trades, accounts and notes are fictional. No personal information is needed.
2. On the dashboard, move the date dial. Compare the daily result and the individual trades. In **Calendar**, open a session to see its details.
3. In **Journal**, search for `回測` (retest) or `追價` (chasing a price). The interface is bilingual and the example notes are written in Traditional Chinese.
4. Open **Reports** and compare Atlas and Orbit. In **Trade Log**, try a different position size in the calculator. The estimate stays in the browser.

<p>
  <img src="screenshots/phone-dashboard.png" alt="Monthly overview" width="30%">
  <img src="screenshots/phone-trades.png" alt="Trades and the calculator" width="30%">
  <img src="screenshots/phone-reports.png" alt="Weekly report" width="30%">
</p>

## How the two editions work

The static edition reads a snapshot of the fictional dataset in the browser. It has no login service, trading API, database or server-side writes. Opening it sets a tab-local display preference. The same React views and P&amp;L calculations run in both editions.

The full-stack edition runs locally with `docker compose up --build` at [localhost:3000](http://localhost:3000/). The image serves the React and TypeScript front end alongside ASP.NET Core 10. PostgreSQL 17 is initialized inside the container. The web process connects over a Unix socket as a restricted, read-only database role. Only the demo login, session renewal and ten read operations are registered. The isolated test host keeps the original write paths, including ledger and import behavior, out of the deployment image.

The [Fly.io configuration](../fly.toml) targets one 512 MB shared CPU Machine in Tokyo. It stops when idle. Rate limits, concurrency limits and transfer budgets reduce resource use. A distributed attack can still degrade availability or increase the bill.

## Development history

The public repository begins with a sanitized edition of an earlier private project. The dates below describe engineering milestones from that project. The links point to the current implementation and regression tests. [Full timeline in Chinese](history.md).

| When | What changed | Evidence |
| --- | --- | --- |
| July 2026 | A note written on the third day of a month could overwrite one from another month. The storage key now includes the full calendar date. | [Migration](../backend/src/Chi.TradeLog.Repositories/Migrations/Migration0010_JournalEntryDate.cs) |
| July 2026 | Trade P&amp;L and the cash a trader actually received answer different questions. The ledger now calculates net cash flow in integer cents. | [Ledger tests](../frontend/src/lib/funding.test.ts) |
| October 2026 | Two trades in the same instrument on the same day can have opposite motivations. Notes now belong to individual trades. Ambiguous legacy notes are assigned once and unmatched ones are retained. | [Backfill](../backend/src/Chi.TradeLog.Repositories/Journal/TradeJournalBackfill.cs) · [Database tests](../backend/tests/Chi.TradeLog.Tests/Integration/TradeJournalBackfillTests.cs) |
| November 2026 | A failed save used to close the editor and discard the input. The form now waits for success and preserves the draft on failure. | [Form tests](../frontend/src/pages/tradeLog/AddEditTradeModal.test.tsx) |
| December 2026 | A response can be lost after the transaction commits. Retrying the same request returns the recorded result without booking it twice. | [Write receipts](../backend/src/Chi.TradeLog.Repositories/Data/LedgerWrite.cs) · [Concurrent requests](../backend/tests/Chi.TradeLog.Tests/Integration/DatabaseBackedLedgerTests.Writes.cs) |
| December 2026 | Dragging the dial previews a date. Releasing it commits the selection, so a draft stays with the intended day. | [Interaction tests](../frontend/e2e/sol.spec.ts) |
| December 2026 | A proposed AI edit can be stale by the time the user confirms it. The write service rechecks the target, previous text and proposed change. | [Confirmation tests](../backend/tests/Chi.TradeLog.Tests/Mcp/AiWriteServiceTests.cs) |
| December 2026 | Public access required a new data boundary. The application exposes selected operations, and the database grants only the reads needed by the demo. | [Routes](../backend/src/Chi.TradeLog.Api/Portfolio/PortfolioActions.cs) · [Grants](../deploy/roles.sql) · [Tests](../backend/tests/Chi.TradeLog.Tests/Portfolio/PortfolioEndpointTests.cs) |

The project owner chose the scope, the shared fictional account and the security and cost requirements. AI agents helped adapt the application, generate sample records, review dependencies and privacy, and write and run tests. The public Git history records the work on this edition. It does not recreate the earlier private commits.

## Reproduce the checks

Use Node.js 24, .NET 10, Docker Compose v2 and Bash. The [verification instructions](deployment.md) cover setup. The [backend script](../scripts/test-backend.sh) starts a separate PostgreSQL test database. The [container smoke test](../scripts/check-demo.mjs) and [browser pass](../frontend/scripts/check-portfolio.mjs) exercise the real service. Tests for writable operations run only on isolated fixtures or the reference host.
