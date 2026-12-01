# StockFlow MVP release validation

## Scope and environment

The December 1, 2026 run exercised the local production builds of the React frontend and Nest backend against the PostgreSQL test database, `stockflow_test`. Coverage includes authentication, categories, products, inventory transactions, sales, dashboards and CSV reports. The browser run used headless Chrome and test accounts for all three roles. Test records use unique identifiers and remain in the test database.

## Business acceptance evidence

Both production builds and both lint checks passed. The backend passed 116 unit tests and 97 HTTP end-to-end tests. The Chrome workflow passed. The recovery drill restored a 90,628-byte archive and matched all 12 public table and sequence entries.

| Workflow | Expected result checked |
| --- | --- |
| Receive and sell | Create an initially empty product at ₱100 with a reorder level of 3. Receive 10 through Inventory. Sell 7 as Staff. The receipt totals ₱700 and the ledger balance is 3. |
| Block insufficient stock | Request another 4. The UI disables checkout and explains the shortage. An independent API test submits the request and verifies rejection, two ledger entries, and exactly one additional completed sale worth ₱700. |
| Reconcile reports | The product appears on the low-stock list at the threshold. The Staff CSV filtered to its SKU contains the purchase and the sale with balances 10 and 3. |
| Suspend sales | Admin deactivates the product with 3 units remaining. Physical stock is preserved and further sales are rejected. |
| Retire catalog entries | Stock and category assignment checks protect archive operations. After stock is adjusted out and the product is archived, restoration returns it to inactive. Reactivation requires an active category. |
| Competing checkouts and invalid input | Simultaneous attempts to buy the last unit yield one sale. Coverage also exercises multi-item checkout rollback, invalid quantities, duplicate SKUs and direct quantity edits. |

## Role expectations

| Action | Admin | Manager | Staff |
| --- | --- | --- | --- |
| Read catalog, record sales, view stock history, export movements | Yes | Yes | Yes |
| Create and edit products and categories, record manual stock transactions | Yes | Yes | Denied |
| Change product or category lifecycle status | Yes | Denied | Denied |
| View cost valuation, full dashboard and inventory CSV | Yes | Yes | Denied |

Staff have a low-stock dashboard. The API suite checks permissions on the server, including cost fields in product and sale responses.

## Repeat the checks

Use the local test environment with the schema and the three test accounts provisioned. Check that the effective backend database URL points to `stockflow_test` before running the write tests. Use an idle database for the aggregate sales assertions and the recovery drill.

1. In `frontend`, run `npm run lint` and `npm run build`.
2. In `backend`, run `npm run lint`, `npm run build`, and `npm test`.
3. In `backend`, run `npm run test:e2e -- --no-file-parallelism`. The suites exercise the HTTP API with real database writes. To rerun only the receipt-to-report regression, append `-t "reconciles checkout"`.
4. For browser acceptance, sign in as Admin and create a unique SKU using the values in the first row above. Record a purchase of 10. Sign in as Staff, sell 7, attempt another 4, then apply the product filter in Reports and inspect the downloaded CSV. As Manager, check the low-stock row and valuation access. As Admin, deactivate the product and confirm its remaining quantity.
5. From the repository root in PowerShell, run `& ./backend/test/restore-drill.ps1` with Docker running. The drill uses a PostgreSQL custom-format dump, copies it to the host, copies it back, and restores it in a single transaction to a unique empty database. It compares row counts and content digests for every public table, plus sequence values and usage flags. It removes the temporary database and both temporary archive copies after verification.

## Release handoff

### Participant UAT session

On December 1, a fresh automated Chrome run used Manager, Staff and Admin accounts with SKU `UI-d8d7d871`. The Manager received 10 units and the ledger showed a user ID and balance of 10. Staff sold 7 for ₱700 and saw the insufficient-stock message when requesting 4 more. The Manager found 3 on hand against a reorder level of 3 and downloaded a two-movement CSV ending at 3. After Admin deactivation, product details still showed 3 units and a Staff search in Sales returned no match.

The participant tested a separate A4 paper ream, SKU `UAT-PAPER-74D298`, initially empty and priced at ₱100.

| Participant task | Tester and date | Actual result and help needed | Decision |
| --- | --- | --- | --- |
| Manager receives a delivery of 10 reams and identifies the receiving operator and balance. | Manager, Dec 1 | Initial check showed no saved movement. On retest, after guidance to select the participant SKU and record the purchase, the participant confirmed a Purchase row with +10, Balance after 10, and User ID 2. | Passed on retest. Operator recorded by user ID. |
| Staff sells 7 reams, checks the receipt, then attempts a second sale of 4 and explains the outcome. | Staff | Participant confirmed the completed 7-ream sale showed ₱700.00 on the receipt. The second attempt showed Insufficient Stock with 3 available. | Passed. |
| Manager locates the low-stock item and reconciles the movement CSV with the dashboard. | Manager | Participant confirmed Purchase 10 and Sale 7 in the CSV and verified 3 on hand against a reorder level of 3 on the dashboard. | Passed. |
| Admin suspends sales for the SKU and accounts for the remaining units. Staff checks availability at checkout. | Admin and Staff | Participant confirmed both checks passed. The inactive product retained 3 units and was unavailable in Staff sales search. | Passed. |

The participant confirmed all four scenarios passed across Manager, Staff and Admin, including the receiving retest. UAT is complete for this MVP workflow.

### Production release preparation

**Candidate rehearsal, December 1, 2026.** The current working tree was built with Node 24.21.0. Its base commit was `cfcd3dd` and it included uncommitted UAT and dashboard changes. Record the final release commit after those changes are reviewed. The compiled API ran with `NODE_ENV=production` against `stockflow_test`. The static frontend was built with the candidate API URL and served locally. HTTP smoke checks passed for the Reports deep link, JavaScript asset, CORS preflight, anonymous access denial, and authenticated catalog and report access for all three roles.

**Recovery evidence.** A fresh local drill restored a 93,056-byte test archive into an empty database. All 12 public table and sequence entries matched.

**Free hosting recommendation for staging.** Use a Render Static Site for the frontend, a Render Free web service for the Nest API, and Neon Free PostgreSQL. Select Singapore for the API and database. Use the Render-issued HTTPS addresses and keep the Neon TLS connection string in the API environment. The API can take about a minute to wake after inactivity. Provisioning and a verified off-host backup remain pending.

| Component | Deployment configuration |
| --- | --- |
| Static frontend | In `frontend`, install locked dependencies with `npm ci`, set `VITE_API_BASE_URL` to the public HTTPS API base before `npm run build`, and publish `dist/`. Serve existing assets directly and route application paths such as `/reports` to `index.html`. |
| API | In `backend`, install locked dependencies with `npm ci` and run `npm run build`. Supply the deployment's `DATABASE_URL`, a generated `JWT_SECRET`, `NODE_ENV=production`, the assigned `PORT` and the exact frontend HTTPS origin in `CORS_ORIGIN`. Start with `node dist/main.js` behind the host's HTTPS endpoint. |
| Database | Provision PostgreSQL with the reviewed application migrations and deployment-specific accounts. Verify the schema and account provisioning in staging before switching traffic. |
| Backups | Choose the maximum acceptable data loss and downtime. Configure a backup schedule and retention window accordingly. Store copies outside the database host with restricted access. Restore an actual scheduled copy to an isolated instance, reconcile balances and receipts, and record the backup timestamp and elapsed recovery time. |

**Repeat the HTTP smoke checks.** From `backend`, run `node scripts/release-smoke.mjs` with `SMOKE_WEB_URL`, `SMOKE_API_URL`, and a dedicated account for each role. Supply `SMOKE_ADMIN_EMAIL` and `SMOKE_ADMIN_PASSWORD`, with equivalent `MANAGER` and `STAFF` variables through the environment. Use accounts belonging to the target environment. The script signs in and reads catalog and report endpoints. A nonzero exit identifies a failed check. On staging, also open the deployed frontend in a browser and sign in to verify the browser bundle points to the intended API.

Before a production release, record the deployed revision, target database schema, frontend API URL and allowed origin. Take a recoverable backup before deployment and retain the previous frontend and backend artifacts. Smoke-test sign-in, catalog reads and report permissions on the deployed build.

If deployment fails, pause writes and preserve evidence of transactions committed since the release. Redeploy the previous artifacts when compatible with the database schema. If database recovery is needed, restore the selected backup to a separate database, reconcile intervening transactions and verify balances and sales before switching connections and reopening writes.

The local recovery drill covers the application database. Production backup scheduling, retention, off-host storage, host-loss recovery, and recovery time objectives still require validation in the deployment environment.
