# StockVictory — Bug & Risk Report

**Verdict (after the 2026-10-21 fix pass):** the three defects that made the numbers untrustworthy — cancelled sales counted as revenue, the dead oversell guard on the sales screen, and UTC date bounds in a WIB shop — are fixed, together with the zero-price, double-submit and save-button issues around them. 16 of the 23 findings are fully fixed, one is partly fixed (F-15), one is accepted as a documented trade-off (F-23), and five remain open: F-06 (needs the RLS policies applied in Supabase), F-07 (the RPC bodies are not in this repo), and F-16/F-17/F-18, which need a product or UX decision rather than a patch. There was never a P0.

## Top 5 (all fixed — kept as the explanation of what was wrong)

1. **F-03 — Cancelled sales counted as revenue.** `reports.js` never filtered `status`, so "Laporan" totals, per-item sales, and the dashboard YTD/MTD charts all included `CANCELLED` transactions, while the "Penjualan Hari Ini" card next to them correctly excluded them. → status filter added to all three queries.
2. **F-01 / F-02 — Neither stock guard on the sales screen worked.** The quantity guard in `calculateSaleRow` read an attribute nobody set (so it never fired) and would have thrown a `TypeError` if it had. The barcode path incremented the quantity *before* checking it, then returned without recalculating — the total on screen and the qty sent to the server disagreed. → the number is now published to the cell, clamped through the input, and checked before incrementing.
3. **F-04 — The stock-card date filter was shifted 7 hours.** `reports.js` filtered `stock_movements.created_at` with `'…T00:00:00'` (no offset) while the sales query in the *same report* filtered a date column — the two halves of one report covered different windows. → both bounds now carry the browser's UTC offset.
4. **F-05 — "Today" was computed in UTC.** Before 07:00 WIB, `new Date().toISOString().split("T")[0]` yielded *yesterday*: the default sale date was wrong, and a price saved early in the morning became effective from the previous day. → `formatLocalDateISO()` in `js/utils.js`.
5. **F-06 — `is_active` and the admin/kasir split exist only in the browser.** A deactivated user with a live JWT, or a kasir calling the REST API directly, is stopped by nothing in the client. Only RLS can stop them — and we could not read the policies (see *Could not verify*). → **still open**: `supabase/rls-hardening.sql` has the helpers and audit, but applying policies is your call.


## Status (updated 2026-10-21)

Every finding below was re-checked against the code after the fix pass. Three still need something from you; the rest are closed in the working tree.

| ID | Sev | Status | What changed |
|---|---|---|---|
| F-01 | P1 | **Fixed** | `changeSaleColor` now publishes the stock number to `dataset.value`; `calculateSaleRow` clamps with `let qty` through the input element. Unknown stock no longer reads as `0` (so items without an inventory row stay sellable), and `0` stock really does block. |
| F-02 | P1 | **Fixed** | Stock is checked *before* the quantity is incremented, and scanning an item with 0 stock is rejected up front. |
| F-03 | P1 | **Fixed** | `.eq("status","COMPLETED")` added to the Laporan sales query, the dashboard YTD chart and the MTD chart. |
| F-04 | P1 | **Fixed** | `localDayStartISO()` builds both bounds with the browser's UTC offset (`+07:00`), so the stock card covers local days. |
| F-05 | P1 | **Fixed** | `formatLocalDateISO()` in `js/utils.js` replaces `toISOString()` for the default sale date and the price `effective_from`. |
| F-06 | P1 | **Needs a DB step** | `supabase/rls-hardening.sql` ships `is_active_staff()` / `is_admin()`, audit queries for `pg_policies` and tables with RLS off, plus commented example policies. It cannot be applied from this repo — run it and review the audit first. |
| F-07 | P1 | **Cannot fix here** | The RPC bodies exist only in your Supabase project. `supabase/README.md` now documents how to dump and commit the schema and every function definition. |
| F-08 | P1 | **Fixed** | Every row must have `price > 0` before submit; a "Belum ada harga" line now stops the sale with a clear message. |
| F-09 | P1 | **Fixed** | `saveAddStock` has an in-flight guard and the "Tambah Stock" button disables with a spinner until the RPC returns. |
| F-10 | P2 | **Fixed** | After a successful sale the cart is reset and the inventory snapshot is re-fetched, so the next row sees real stock. |
| F-11 | P2 | **Fixed** | Button state restored in `finally`; the post-sale reset also prevents a second submit of the same cart. |
| F-12 | P2 | **Fixed** | `printSavedSale` checks the `window.open` return value and alerts when the popup was blocked. |
| F-13 | P2 | **Fixed** | A failed dashboard now shows an inline alert instead of an empty-looking shop; the unused `items` count query is gone. |
| F-14 | P2 | **Fixed** | `.sidebar.collapsed` rule added for `min-width: 992px` — the desktop hamburger now actually collapses the sidebar. |
| F-15 | P2 | **Partly fixed** | The dead first `loadSalesHistory` definition is deleted. The 11 copies of `escapeHtml` remain (byte-identical, so no behaviour change) — consolidating them is a refactor, not a bug fix. |
| F-16 | P2 | Open | Pagination needs a product decision (history is meant to be browsable in full); left alone rather than silently truncating reports. |
| F-17 | P2 | Open | Fragment caching + lazy-loading the scanner libraries needs a build step or a cache-busting scheme. |
| F-18 | P2 | Open | 92 `alert()` calls; replacing them with a toast component is a UX pass across every module. |
| F-19 | P2 | **Fixed** | 9 debug `console.log` calls removed; `console.error` and operational `console.warn` kept. |
| F-20 | P2 | **Fixed** | All 31 labels now have `for=` pointing at a control that exists in the same file. |
| F-21 | P2 | **Fixed** | `initializePage()` returns the init promise and `runPageInitializer()` catches both synchronous throws and async rejections. |
| F-22 | P2 | **Fixed** | The edit form's quantity cap is now `remaining stock + the row's own qty`. |
| F-23 | P2 | Accepted | Documented trade-off; unchanged. |

### Fixed in the earlier pass (not in the table above)

| Fixed | Where |
|---|---|
| `logout()` cleared the wrong key (`user` instead of `inventory_user`) | `js/session.js` |
| No session timeout at all → 1-day absolute expiry | `js/session.js`, `js/auth.js` |
| Page navigation: stale cache, out-of-order responses, no back/forward | `js/app.js` (AbortController + `no-store` + `popstate`) |
| Hardcoded username→email map → RPC `get_login_email` | `js/auth.js`, `supabase/login-username.sql` |
| Login used `alert()` instead of `#loginError`, no loading/Enter/error mapping | `js/auth.js`, `index.html` |

### How this was verified

Logic was exercised in Node against stubbed DOM and Supabase objects (41 checks): session timing and expiry, the login flow's error mapping, the router's race/cache/back-button behaviour, and the new oversell clamp (unknown stock vs `0` vs "within stock", negative quantity). The date helpers were additionally run under `TZ=Asia/Jakarta` and confirmed to produce `2026-10-21` for a 00:30 local timestamp and local midnight for day boundaries. `node --check` passes on all 15 JS files, all HTML files are tag-balanced, and all 31 label targets resolve to real ids.

**Not** verified: anything requiring a live browser or a live Supabase project — RLS policies, the RPC bodies, whether `sales.status` uses exactly `COMPLETED`, and real print/popup behaviour. Chromium cannot run in this sandbox, so treat the browser-side changes as reviewed, not exercised.

## Findings

| ID | Sev | Area | Location | Problem | Impact | Fix | Effort |
|---|---|---|---|---|---|---|---|
| F-01 | P1 | Transactions | `js/sales.js:1672`, `1697-1715`, `1233-1241` | Oversell guard reads `dataset.value` on the stock cell, which is never set; if it ever were, `qty = stockElement` assigns to a `const` and `qtyInput` is undefined | Client can never block qty > stock; saving a bigger qty is allowed | Set `dataset.value` in `changeSaleColor`; clamp via the input element, not a const | S |
| F-02 | P1 | Transactions | `js/sales.js:816-833` | Scanner writes `qtyInput.value = currentQty + 1` *before* `if (currentQty >= stock)`, then returns without `calculateSaleRow` | Input holds stock+1 while the row total still shows stock; the saved qty is the higher one | Check first, increment only on success | S |
| F-03 | P1 | Reports | `js/reports.js:155-169`; `js/dashboard.js:590-596`, `652-658` | No `status` filter (reports.js contains no occurrence of "status" at all); only `dashboard.js:121` filters `COMPLETED` | Revenue, per-item totals and both chart series include cancelled sales; cards disagree with charts | Filter `status = 'COMPLETED'` (or subtract cancelled explicitly) everywhere revenue is summed | S |
| F-04 | P1 | Date/time | `js/reports.js:212-220` | `created_at` compared to `'YYYY-MM-DDT00:00:00'` with no offset — Postgres reads it in the session zone (UTC) | Stock card covers 07:00–07:00 WIB, not local days; today's 00:00–07:00 movements land on the previous day | Build bounds with an explicit `+07:00` offset, or filter a `date` column | S |
| F-05 | P1 | Date/time | `js/sales.js:32-33`; `js/prices.js:440-442` | `new Date().toISOString().split("T")[0]` is the UTC date | 00:00–07:00 WIB: sale defaults to yesterday's date; new price becomes effective yesterday (retroactive) | Reuse the local formatter already in `reports.js:1124` | S |
| F-06 | P1 | Authz | `js/app.js:218-238`; `js/auth.js:361-368`; `js/api.js:1-2` | `is_active` and role are checked in JS only; the anon key is public by design, so RLS is the only real boundary | A deactivated (or kasir) user can write to any table their JWT's policies allow, via `curl` — the UI guard means nothing | Add `is_active_staff()` / `is_admin()` to RLS policies; ban the Auth user, not just the row | M |
| F-07 | P1 | Transactions | `js/sales.js:2054`; `js/sales-history.js:2628`, `2817`; `js/inventory.js:626`; `js/prices.js:591`; `js/customers.js:543` | Every write that matters is an RPC (`create_sale`, `edit_sale`, `cancel_sale`, `add_stock`, `set_item_price`, `create_customer`, `get_my_role`) whose body is **not in the repo** — only `login-username.sql` exists | Checkout atomicity, stock locking, negative-stock prevention and price snapshots cannot be reviewed, tested, or restored | Commit the DDL/functions under `supabase/`; add a `CHECK (stock >= 0)` | M |
| F-08 | P1 | Money | `js/sales.js:1970-2016`, `1460-1475` | `saveSale` validates item/color/qty but never the price; a row showing "Belum ada harga" is submitted with no price | A sale can be recorded at Rp0 (if the RPC accepts it); the cashier gets no warning | Require `price > 0` on every row before submit | S |
| F-09 | P1 | Inventory | `js/inventory.js:568-651`; `pages/inventory.html:153` | No `disabled`/in-flight guard on "Tambah Stock"; the RPC is awaited while the button stays live | A double-click adds the stock twice — the only additive write with no idempotency | Disable the button, re-enable in `finally`, and pass a request id | S |
| F-10 | P2 | Inventory | `js/sales.js:28`, `176-210` | Inventory snapshot loaded once at page open; not refreshed after a successful sale | In a long-lived tab the "Stock" column is stale, hiding oversells from the operator | Reload inventory after each save, or show a stale-at timestamp | S |
| F-11 | P2 | UX | `js/sales.js:2036-2051`, `2081`; `pages/sales.html:272` | Button is disabled with a spinner on save but only re-enabled in `catch`; the modal's X dismisses without resetting | Dismissing via X leaves "Menyimpan…" disabled forever until reload | Re-enable in `finally`; reset the form on modal hide | S |
| F-12 | P2 | Robustness | `js/sales.js:2174-2177` | `window.open` result ignored (contrast `js/colors.js:680`, which alerts when blocked) | If the popup is blocked nothing happens and the cashier assumes it printed | Check the return value, alert on null | S |
| F-13 | P2 | Robustness | `js/dashboard.js:11-13`, `29-47` | Init catch only `console.error`s; the `items` count query is executed and never rendered (no `totalItem` element exists) | A failed dashboard looks like a shop with zero sales; one wasted round-trip per load | Show an inline error; delete the dead query | S |
| F-14 | P2 | UX | `js/app.js:381` | Toggles `.collapsed`; no such CSS rule exists in `css/style.css` or `css/login.css` | The desktop hamburger appears broken | Add the rule or drop the branch | S |
| F-15 | P2 | Hygiene | `js/sales-history.js:51` vs `123`; 11× `escapeHtml` | `loadSalesHistory` is defined twice (the first is dead); `escapeHtml` is copied in 11 files and the last-loaded copy wins (`js/app.js:1027`, since `app.html:134` loads it last) | Editing the "obvious" copy silently changes nothing | One shared helper file; delete the dead definition | M |
| F-16 | P2 | Performance | `js/sales-history.js:56-95`; `js/reports.js:113-169` | No `.limit()`/`.range()`: the whole `sales` table with nested `customers`+`profiles` is downloaded per visit; reports fetch a period with `sales_detail`→`items`/`colors` embedded | Slower every month; eventually heavy on mobile data/cashier phones | Server-side date filter + pagination in history | M |
| F-17 | P2 | Performance | `js/app.js:673-679`; `app.html:115-134` | Every click re-downloads the fragment (`cache: "no-store"`) although fragments change with deploys only; 13 local JS files + 5 CDNs load before first paint | ~270 KB JS parsed on every visit, incl. both scanner libs on pages that never scan | Cache with a build hash; lazy-load scanner libs on the sales page | M |
| F-18 | P2 | UX | 92 `alert()` calls across 10 files | Inconsistent feedback; blocks the UI thread; mixed with Bootstrap modals | Clunky, and unusable on some Android WebViews | Toast/alert component | M |
| F-19 | P2 | Hygiene | 17 `console.log`/`warn`, e.g. `js/inventory.js:69` | Full inventory dump and role logged every load | Noise; leaks data to any screen-shared session | Strip in production | S |
| F-20 | P2 | Accessibility | `pages/*.html` | 29 of 31 `<label>`s have no `for=` (only `pages/reports.html:22`, `38` do) | Screen readers announce unlabeled fields; clicking a label doesn't focus | Add `for`/`id` pairs | S |
| F-21 | P2 | Robustness | `js/app.js:722` | `initializePage(page)` is called without await/catch; page inits are async | Navigating mid-load yields unhandled rejections and writes into a replaced DOM | Await or catch the init promise | S |
| F-22 | P2 | UX | `js/sales-history.js:2076-2077` | Edit form sets `qtyInput.max = stock` (remaining stock), but the edited sale's own qty is already deducted | Editing an existing sale of 10 with 0 left displays max=0 while value=10 | Use `stock + originalQty` for the cap | S |
| F-23 | P2 | Security | `supabase/login-username.sql:19-43` | `get_login_email` is `security definer`, granted to `anon` | Anyone with the anon key can confirm which usernames exist and read active users' emails | Accepted trade-off (documented in-file); add rate limiting/captcha if users grow | S |

## P1 details

### F-01 — The oversell guard is dead code, and broken if revived

`calculateSaleRow` decides whether to warn by reading a `data-value` attribute on the stock cell:

```js
// js/sales.js:1697-1715
const stockElement =
    Number(
        document.getElementById(
            `saleStock_${rowId}`
        ).dataset.value || 0
    );

if (stockElement !== 0 && qty > stockElement) {
    alert('Qty melebihi dari Stock yang ada');

    qty = stockElement;        // 1710: qty is const (line 1672)
    qtyInput.value = stockElement;   // 1713: qtyInput is not in this scope
}
```

Three independent defects:

1. The cell is created **without** the attribute — `js/sales.js:1235-1241` is `<td class="text-end" id="saleStock_${rowId}">-</td>`, while the price and subtotal cells do get `data-value="0"` (`1265`, `1277`). So `stockElement` is always `0`, `stockElement !== 0` is always false, and the branch never runs.
2. `changeSaleColor` writes the stock with `stockElement.textContent = formatStock(stock)` (`js/sales.js:1564-1565`) — text only, never the dataset the guard reads.
3. If anyone "fixed" #1, the branch would throw: `qty` is a `const` (`1672`), and `qtyInput` is not in this function's scope — the only declarations are locals inside `processSaleBarcode` (`js/sales.js:805`, `937`), so line 1713 is a `ReferenceError` in this scope.

**Consequence:** the new-sale screen accepts any quantity. `saveSale` sends only `{item_id, color_id, qty}` (`js/sales.js:2003-2014`), so whether an oversell is refused depends entirely on `create_sale`, whose body is not in the repo (F-07).

**Fix:** store the number where the guard looks, and clamp through the input:

```js
// changeSaleColor — publish the number the guard reads
const stockCell = document.getElementById(`saleStock_${rowId}`);
stockCell.dataset.value = stock;
stockCell.textContent = formatStock(stock);

// calculateSaleRow — clamp through the input, not a const
const qtyInput = document.getElementById(`saleQty_${rowId}`);
const maxStock = Number(document.getElementById(`saleStock_${rowId}`).dataset.value || 0);
let qty = Number(qtyInput.value || 0);
if (maxStock >= 0 && qty > maxStock) {
    alert(`Qty melebihi stock (${maxStock}).`);
    qty = maxStock;
    qtyInput.value = maxStock;
}
```

### F-02 — Scanner increments before it validates

```js
// js/sales.js:811-841
const currentQty = Number(qtyInput.value || 0);
const stock = Number(inventory.stock || 0);

qtyInput.value = currentQty + 1;          // 820 — written first

if (currentQty >= stock) {                // 823 — checked after
    alert(`Qty ${inventory.items.code} - ${inventory.colors.color_no} tidak boleh lebih dari stock ${stock}.`);
    scannerInput.value = "";
    scannerInput.focus();
    return false;                         // 832 — no calculateSaleRow()
}

calculateSaleRow(rowId);                  // 835 — skipped on the rejected scan
```

Scanning the unit *after* the last one in stock leaves `qty = stock + 1` in the input, shows the "not allowed" alert, and leaves the subtotal/total at the old value. `saveSale` then reads `Number(qtyInput.value || 0)` (`js/sales.js:1962-1967`), so the server receives `stock + 1` while the cashier's screen shows `stock` — the displayed total and the invoiced total disagree. The first scan of an item has no stock check at all (`js/sales.js:872-954`), so an item with `stock = 0` can be added.

**Fix:** move the write after the check, and skip the increment on rejection (same shape as the `stock > 0 &&` guard the first-add path is missing at `js/sales.js:872-954`).

### F-03 — Cancelled sales are counted as revenue

`cancel_sale` is called from `js/sales-history.js:2817` and the row keeps its status, so cancelled sales stay in the `sales` table. The list screen renders that status correctly (`js/sales-history.js:403-410`), and the dashboard's daily card filters it:

```js
// js/dashboard.js:109-131 — the daily card filters status…
.from("sales").select(`id, total`)
.eq("status", "COMPLETED")
.gte("sale_date", today)
.lt("sale_date", tomorrow);
```

But the report query — the basis for **Laporan** — has no such filter:

```js
// js/reports.js:155-169
.gte("sale_date", dateFrom)
.lte("sale_date", dateTo)
.order("sale_date", { ascending: false })
```

and `js/reports.js` contains the string `status` exactly zero times. The chart queries are equally unfiltered (`js/dashboard.js:590-596` for YTD, `652-658` for MTD).

**Consequence:** cancel an invoice and the stock returns, but the revenue, the "Total Transaksi" count, the per-item ranking and both charts keep it. The "Penjualan Hari Ini" card can then show less than the same day's bar in the MTD chart. This is the most damaging number in the app — it is what the owner reads.

**Fix:** add `.eq("status", "COMPLETED")` to `js/reports.js:155` and to both chart queries; if the shop wants to see cancelled volume, show it as a separate, clearly labelled figure.

### F-04 — The stock card is filtered on a different clock than the sales it accompanies

```js
// js/reports.js:212-220
.gte("created_at", `${dateFrom}T00:00:00`)
.lt("created_at", `${getNextDate(dateTo)}T00:00:00`)
```

`created_at` is a timestamp (the UI prints it with hour and minute via `js/reports.js:597-606`), and the literal has no offset, so Postgres interprets it in the connection's time zone — UTC on Supabase. `'2026-10-21T00:00:00'` therefore means **07:00 WIB on 21 October**.

**Consequence:** asking for 21 October returns movements from 07:00 WIB on the 21st to 07:00 WIB on the 22nd. Everything a shop does between opening (say 08:00) and closing is inside the window, which is why it looks fine — but the day boundary is wrong for early-morning stock work, and it is *guaranteed* inconsistent with the sales figures rendered above it in the same report, which filter a plain date column (`js/reports.js:155-163`). Two tables in one report cover different 24-hour windows.

**Fix:**

```js
// explicit offset, or build from a local Date
const fromIso = new Date(`${dateFrom}T00:00:00+07:00`).toISOString();
const toIso   = new Date(`${getNextDate(dateTo)}T00:00:00+07:00`).toISOString();

.gte("created_at", fromIso)
.lt("created_at", toIso)
```

### F-05 — "Today" and "effective from" are UTC dates

```js
// js/sales.js:32-33
document.getElementById("saleDate").value = new Date().toISOString().split("T")[0];
// js/prices.js:440-442
document.getElementById("priceEffectiveFrom").value = new Date().toISOString().split("T")[0];
```

`toISOString()` is UTC. In WIB (UTC+7) the result is the previous day from 00:00 to 06:59 local.

**Consequence:** a cashier starting at 06:00 records today's sales under yesterday's date, which lands in the wrong day in Laporan, the wrong month at month boundaries, and the wrong price period. For prices it is worse: `getSalePrice` picks the newest `price_history` row where `effective_from <= <sale date> 23:59:59` (`js/sales.js:1848-1854`), so a price entered at 06:30 becomes effective from the previous day and applies retroactively to anything recorded then.

**Fix:** the project already has the correct local formatter in `js/reports.js:1124` (`getFullYear`/`getMonth`/`getDate`). Use it here instead of `toISOString()`.

### F-06 — `is_active` and the role split are browser-only

```js
// js/app.js:218-238
if (!user.is_active) {
    await supabaseClient.auth.signOut();
    alert("User tidak aktif.");
    window.location.href = "index.html";
    return;
}
```

Both the role gate (`js/app.js:197-211`) and the activation gate run **after** `signInWithPassword` has already minted a valid JWT, and only in the page's JavaScript. The publishable key in `js/api.js:1-2` is public by design, so anyone can take that JWT and call `https://tnywarkzzfzilveaubiq.supabase.co/rest/v1/<table>` directly. Whether they succeed depends entirely on policies we could not read:

- if `items`, `colors`, `prices` or `customers` grant writes broadly to `authenticated`, a **kasir** (or a deactivated user) can rewrite master data that the UI never shows them;
- a deactivated user's `is_active` is invisible to RLS as written, so nothing server-side reflects the decision.

**Fix:** make the profile row part of the decision, and put it in the policies (run in SQL editor, then verify):

```sql
create or replace function public.is_active_staff()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active = true
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active = true
      and lower(p.role) = 'admin'
  );
$$;

-- master data: read for active staff, write for admins only
drop policy if exists items_write on public.items;
create policy items_write on public.items
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
```

Apply the `is_active_staff()` read gate to every table, restate the same predicate in every `for all`/`insert`/`update` policy, and also ban the Auth user (`auth.users.banned_until`) so the token cannot be refreshed. Audit what is live now with:

```sql
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies where schemaname = 'public' order by tablename, policyname;
```

### F-07 — The write logic that matters is not in version control

Every multi-row operation is a database function, and the repo contains no definition for any of them:

| Called from | RPC | What it must do atomically |
|---|---|---|
| `js/sales.js:2055` | `create_sale` | insert `sales` + `sales_detail`, decrement `inventory`, snapshot price, write `stock_movements` |
| `js/sales-history.js:2628` | `edit_sale` | replace details, adjust stock both ways |
| `js/sales-history.js:2817` | `cancel_sale` | flip status, restore stock, write movements |
| `js/inventory.js:626` | `add_stock` | increment `inventory`, write `stock_movements` |
| `js/prices.js:591` | `set_item_price` | close previous `price_history` row, open the new one |
| `js/customers.js:543` | `create_customer` | generate `customer_code` |

SQL functions are atomic per invocation, so *if* each of these does all its writes in one function body, a half-recorded sale is impossible — the "third insert fails" half-write scenario does not arise. We cannot confirm that from here: a body may call further functions, or commit intermediate state, and `sale_date` is editable afterwards, so a stale `sales.total` remains possible.

Equally unverifiable: whether stock is checked **inside** the transaction. Two cashiers submitting the same last unit is a textbook race; the client-side guard is F-01, i.e. absent. A correct `create_sale` must lock the row:

```sql
-- inside create_sale, per line
select stock into v_stock
from public.inventory
where item_id = v_item_id and color_id = v_color_id
for update;

if v_stock is null then
  raise exception 'Inventory untuk item % warna % tidak ditemukan', v_item_id, v_color_id;
end if;

if v_stock < v_qty then
  raise exception 'Stock tidak cukup: tersedia %, diminta %', v_stock, v_qty;
end if;

update public.inventory set stock = stock - v_qty
where item_id = v_item_id and color_id = v_color_id;
```

and the table should carry the invariant as a backstop:

```sql
alter table public.inventory
  add constraint inventory_stock_non_negative check (stock >= 0);
```

**Action:** commit `supabase/schema.sql` and `supabase/functions/*.sql`, dump the live definitions with `select pg_get_functiondef(oid) from pg_proc where pronamespace = 'public'::regnamespace;`, and add the CHECK above.

### F-08 — A line with no price saves as Rp0

`getSalePrice` returning nothing is a normal state for a newly created item, and the UI says so:

```js
// js/sales.js:1473-1481
} else {
    priceElement.textContent = "Belum ada harga";
    priceElement.dataset.value = 0;
}
```

`saveSale` then validates item, colour and quantity only (`js/sales.js:1970-2000`) and pushes `{item_id, color_id, qty}` (`2003-2014`) — the price is not part of the payload, because the server recomputes it. So the client neither blocks the row nor warns; the subtotal is Rp0 and the invoice goes out at Rp0 unless `create_sale` refuses it. Whether it refuses is unknown (F-07).

**Fix:** before pushing a detail row, require a positive price and name the offending item:

```js
if (!(Number(priceElement.dataset.value) > 0)) {
    alert(`Harga item ${item.code} belum diatur. Isi di Master Harga.`);
    return;
}
```

### F-09 — "Tambah Stock" can be submitted twice

```js
// js/inventory.js:622-651
const { error } = await supabaseClient.rpc("add_stock", {
    p_item_id: Number(itemId),
    p_color_id: Number(colorId),
    p_qty: Number(qty),
    p_notes: notes || null
});
if (error) { … return; }
```

Nothing disables the button (`pages/inventory.html:150-158` has no id and no guard), and `add_stock` is additive, so two clicks inside the request window add the quantity twice. `saveSale` already shows the intended pattern (`js/sales.js:2042-2051`), and `saveSalesEdit` uses it too (`js/sales-history.js:2609-2620`) — this is the one destructive write that skipped it.

```js
let savingAddStock = false;

async function saveAddStock() {
    if (savingAddStock) return;
    const btn = document.querySelector("#addStockModal .btn-primary");
    savingAddStock = true;
    if (btn) btn.disabled = true;
    try { /* … await rpc … */ }
    finally {
        savingAddStock = false;
        if (btn) btn.disabled = false;
    }
}
```

The item/customer/price/colour saves have the same missing guard, but their inserts are protected by unique constraints (`23505` is already handled at `js/items.js:423`, `js/customers.js:569`), so a double-click there produces a confusing error rather than bad data. Fix them all the same way.

## How to verify

1. **F-03:** open Riwayat, cancel a COMPLETED sale dated today, then reload Laporan for today. `Total Transaksi` and `Total Sales` keep the cancelled invoice; the dashboard's "Penjualan Hari Ini" drops it. That single mismatch is the whole finding.
2. **F-01 / F-02:** open Transaksi Baru, pick an item whose stock is 3, set Qty to 99. No warning appears (unless `create_sale` rejects on submit). Then scan the same item four times with a USB scanner: the fourth shows the alert but leaves `4` in the Qty box while the Subtotal still reads `3 ×`.
3. **F-05:** set the OS clock to 06:00 WIB and open Transaksi Baru — the date field shows yesterday. Or from the console: `new Date().toISOString().split("T")[0]` vs `formatInputDate(new Date())` (the latter is correct).
4. **F-06:** sign in as kasir in the browser, copy the access token from `localStorage`, and `curl -X PATCH` a row in `items` with it. A 200/204 means policies are permissive; a 401/403 with an RLS message means they hold.
5. **F-04:** in Laporan pick a single day, and compare `reportStockIn/Out` against the sum of that day's `sales_detail.qty`, including a movement recorded between 00:00 and 07:00 WIB.
6. **F-14:** on a desktop-width window, click the hamburger — the sidebar does not move (`js/app.js:381` toggles a class with no CSS).

## Could not verify

| Item | Why | How to settle it |
|---|---|---|
| RLS policies on every table | Not in the repo; requires the dashboard | `select * from pg_policies where schemaname='public'` (query above) |
| Column types: `sale_date`, `created_at`, `effective_from`, `stock`, `qty` | Not in the repo. F-04's direction depends on them (`timestamptz` → 07:00 shift; `timestamp` → the opposite shift). F-03, F-05 are independent of this | `\d+ sales`, `\d+ stock_movements` or `information_schema.columns` |
| Bodies of `create_sale`, `edit_sale`, `cancel_sale`, `add_stock`, `set_item_price`, `create_customer`, `get_my_role` | Not in the repo (F-07) | `pg_get_functiondef` dump; commit it |
| Whether `create_sale` re-checks stock or rejects a zero price | Same (F-07, F-08) | Read the body, or: set stock to 1 and try to sell 5 through the UI |
| Unique constraints on `items.code`, `colors(item_id,color_no)`, `customers.customer_code` | Only inferable from `23505` handling at `js/items.js:423`, `js/customers.js:569` | `\d+ items` |
| Real row counts — whether F-16 already hurts | Needs production data | `select count(*) from sales;` |
| Whether GitHub Pages adds caching on top of `no-store` (F-17) | Deployment behaviour, not code | DevTools → Network headers on the live site |
| Browser popup/print behaviour on the shop's actual devices | Not testable here; Chromium could not run inside this sandbox | Try "Print Invoice" on a real cashier machine |
