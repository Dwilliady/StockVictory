# StockVictory — Architecture

Written against the **working tree** (branch `main`), not the last commit: `js/session.js`,
`js/auth.js`, `js/app.js`, `supabase/login-username.sql` and the three HTML entry points are
modified or untracked. Diff those first if you are reading this later. Line numbers refer to the
files as they are on disk now.

## 1. What this app is

StockVictory is the stock-and-sales system for **Victory Solo**, which sells items that come in
numbered colours. Two kinds of people use it: an `admin` in the office and a `kasir` at the
counter. The loop it supports:

1. Master data is set up once: `items`, `colors` per item, and a dated price per item in
   `price_history` (so old sales keep their old price).
2. Stock arrives → **Inventory** → *Tambah Stock* → `inventory.stock` rises and a
   `stock_movements` row records why.
3. A sale happens in **Transaksi Baru**: pick customer and date, add rows of item + colour + qty,
   prices are looked up, the total adds up.
4. *Simpan Transaksi* writes the sale and its lines and decrements stock in one database call.
5. The invoice prints from `print-sale.html` (A4, own tab).
6. The sale is reviewed, edited or cancelled in **Riwayat Penjualan**; numbers are summarised in
   **Dashboard** and **Laporan**.

It is a static site: no server code of ours runs, everything but the page fragments comes from a
CDN, and all data lives in Supabase (Postgres + Auth + RLS).

## 2. Runtime shape

```
index.html ──login──► app.html?page=<id>
                        ├─ shell: #sidebar, #sidebarMenu, .topbar, #pageContent
                        ├─ 15 <script> tags (every module, loaded up front)
                        └─ loadPage(id) → fetch pages/<id>.html (no-store)
                                        → #pageContent.innerHTML = fragment
                                        → initializePage(id) → initX()

print-sale.html ── independent page, own script set, ?id=<sale id>
```

`app.html` is a real page load; `pages/*.html` are fragments (no `<html>`, `<head>` or scripts).
Navigation is `loadPage()` — `fetch` + `innerHTML` + `history.pushState` — so the document, its
script tags and all module state survive it. Only a genuine refresh reloads everything.

What follows from that:

- **Every page module loads on every app load.** `app.html:121-131` pulls dashboard, inventory,
  sales, sales-history, items, colors, prices, customers, reports — nine files, ~230 KB
  unminified — though exactly one `initX()` runs per navigation.
- **One global namespace.** No imports, no bundler, no IIFE. Everything shares `window`, and the
  collisions are already there: `escapeHtml` declared 11 times, `formatCurrency` and
  `formatStock` 5 times each, `formatInputDate` twice (`js/reports.js:1124`,
  `js/sales-history.js:214`), `loadSalesHistory` twice *inside one file* (`js/sales-history.js:51`
  and `:123`). Declarations hoist and the **last file loaded wins**, so the effective
  `escapeHtml` is `js/app.js:1027` and the effective `formatCurrency`/`formatStock` are the
  copies in `js/reports.js`. It works by luck: the `escapeHtml` copies agree except
  `js/items.js:599`, which does `String(value)` with no null guard, and `formatStock` already has
  two behaviours (`js/inventory.js:376` lacks the `|| 0` the other four have). Reordering the
  script tags changes output.
- **Not all DOM comes from fragments.** The scan bar (USB / Kamera) is built and inserted by
  `setupSaleBarcodeScanner()` (`js/sales.js:217`); dashboard charts are Chart.js canvases.
- **History is managed, not left to the browser.** `loadPage()` uses `replaceState` for the first
  page and `pushState` for sidebar clicks (`js/app.js:609-641`); `popstate` reloads from
  `event.state.page` or `?page=` (`js/app.js:806`). The page id lives in the URL, so refresh
  keeps you where you were.

## 3. Startup and auth sequence

### 3.1 Login (`index.html`)

Script order (`index.html:135-138`): supabase-js v2 (CDN) → `js/api.js` → `js/session.js` →
`js/auth.js`.

1. `js/api.js:4` creates the one client, `supabaseClient` — a global const every module uses.
2. `DOMContentLoaded` (`js/auth.js:421`) binds the form's `submit` to `login()` (so Enter works)
   and focuses `#username`.
3. `login()` (`js/auth.js:236`): re-entrancy guard `loginInProgress` (`:238`); reads `#username`
   (label Username, placeholder "Username atau email") and `#password`; clears any old error;
   shows an inline error for empty input; then `setLoginLoading(true)` (`:70`) disables the
   button and both inputs, swaps the icon for a spinner and the label to *Memproses...*.
4. `resolveLoginEmail(identifier)` (`js/auth.js:178`): contains `@` → returned lowercased, no
   network call. Otherwise `rpc("get_login_email", { p_username })` (`:188`) → the email of the
   matching active profile, or `null` → *Username "…" tidak terdaftar atau sudah tidak aktif.*
   If the function does not exist (`PGRST202` / `42883` / "could not find the function") it throws
   `LoginNotConfigured`, telling the operator to run `supabase/login-username.sql` (`:199-219`).
5. `auth.signInWithPassword({ email, password })` (`:303`), then a `profiles` select of
   `id, username, full_name, role, is_active` by `data.user.id` (`:326-337`); `is_active` false →
   `signOut()` + inline error.
6. `sessionStorage.inventory_user = JSON.stringify(profile)` (`:375`), `startSession()`
   (`:382` → `js/session.js:31`) writing `Date.now()` to `localStorage`, then
   `location.href = "app.html"` (`:385`). The `finally` at `:397` restores the button so any early
   return leaves a usable form; failures are mapped to Indonesian by `describeAuthError()`
   (`:130`): bad credentials, unconfirmed email, rate limit, network failure.

### 3.2 Entering the app (`app.html`)

`app.html` loads `js/api.js`, `js/session.js`, `js/auth.js`, the nine page modules (with Chart.js,
qrcodejs and html5-qrcode from CDNs), then `js/app.js` last.

`DOMContentLoaded` in `js/app.js:131` runs, in order:

1. `getSession()` (`:139`) — no session → login page.
2. `ensureValidSession()` (`:157` → `js/session.js:192`) — expired → sign out, clear, redirect to
   `index.html?reason=expired`. **No data is fetched before this check.**
3. `startSessionWatcher()` (`:164` → `js/session.js:241`): 60-second interval, plus
   `visibilitychange` and `window.focus`, plus an `onAuthStateChange` listener that treats
   `SIGNED_OUT` (e.g. a rejected refresh token) as expiry.
4. `profiles` select for `session.user.id` (`:171`); failure → sign out → login.
5. `user.role` normalised to trimmed lower-case (`:206`), must exist in `permissions` (`:215`), and
   `is_active` must be true (`:236`) — otherwise sign out and bounce.
6. Profile written to `sessionStorage.inventory_user` (`:252`); `#currentUsername` and
   `#currentRole` filled (`:262-285`).
7. `buildSidebar(user.role)` (`:292` → `:395`): walks `menuConfig`, keeps ids in
   `permissions[role]`, renders headings and links into `#sidebarMenu`. `#logoutButton` →
   `endSession("logout")` (`:299`, `js/auth.js:410`); `initSidebarToggle()` (`:316`) toggles
   `.show` below 991.98px and `.collapsed` above.
8. Reads `?page=` → `loadPage(page, "replace")`; with no `?page=`, `getDefaultPage(role)`
   (`admin` → `dashboard`, `kasir` → `inventory`).

`loadPage()` (`js/app.js:540`): reads `inventory_user` (missing → login page); re-checks the id
against `permissions` and falls back to the role's default page **silently** — there is no 403
screen; bumps `pageRequestToken`, aborts the previous `AbortController` and makes a new one
(`:648-661`); shows *Memuat halaman...* (`showPageLoading()`, `:775`); then
`fetch("pages/<page>.html", { cache: "no-store", signal })` (`:673`). If the token is still
current: `innerHTML` → `updateActiveMenu(page)` → `initializePage(page)`, which is a `switch` on
the page id calling `initDashboard()`, `initInventory()`, `initSales()`, `initSalesHistory()`,
`initItems()`, `initColors()`, `initPrices()`, `initCustomers()`, `initReports()`, each guarded by
`typeof … === "function"` (`:863`).

### 3.3 Hard refresh

`app.html?page=<id>` reloads and the whole of §3.2 runs again. Survives: the Supabase session,
`sessionStorage.inventory_user` (same tab) and the login timestamp. Lost: every module-level
array (`saleCustomerData`, `inventoryData`, …) and any half-filled form — an in-progress sale is
not recoverable, because the cart exists only as DOM rows.

### 3.4 The 1-day expiry

`SESSION_DURATION_MS = 24 * 60 * 60 * 1000` (`js/session.js:7`), counted **from login**, not
from the last interaction — an absolute window, not an idle timeout. A missing timestamp counts
as expired (`isSessionExpired()`, `js/session.js:107`), which is what retires pre-feature
sessions.

| Trigger | Function |
|---|---|
| Page load | `ensureValidSession()` — `js/app.js:157`, `js/print-sale.js:20` |
| Every 60 s while open | `checkSessionWhileActive()` — `js/session.js:216` |
| Tab focus / visibilitychange | same, via `startSessionWatcher()` |
| Supabase emits `SIGNED_OUT` | `onAuthStateChange` handler — `js/session.js:285` |

`endSession()` (`js/session.js:147`) is idempotent via `sessionEnding`: `signOut()`, clear both
keys, `location.replace("index.html?reason=expired")`. `js/session.js:316` then un-hides
`#sessionNotice` (`index.html:93-104`): *Sesi login Anda sudah berakhir (batas 1 hari). Silakan
login kembali.*

## 4. Data flow for one sale

All of this is `js/sales.js` acting on the `pages/sales.html` fragment.

### 4.1 Building the cart

1. `initSales()` (`:22`) loads three lists in parallel, sets `#saleDate` to today (`:32`), adds one
   empty row, then arms the scanner after 100 ms: `loadSaleCustomers()` (`:74`, `customers` where
   `status = true`), `loadSaleItems()` (`:145`, `items` where `status = true`) and
   `loadSaleInventory()` (`:176`, every `inventory` row with nested `items`/`colors` — this one
   array feeds both the colour dropdowns and the stock figures, joined client-side).
2. `addSaleRow()` (`:1149`) appends `<tr id="saleRow_<n>">` built by template string, with inline
   handlers (`onchange="changeSaleItem(3)"`, `oninput="calculateSaleRow(3)"`).
3. `changeSaleItem(rowId)` (`:1312`): resets the row's colour/stock/price cells, filters that item's
   active colours out of `saleInventoryData`, then `getSalePrice(itemId, saleDate)` (`:1829`) — the
   `price_history` row with `effective_from <= saleDate` and (`effective_to` null or `> saleDate`),
   newest first, `limit(1)`. `changeSaleColor(rowId)` (`:1512`) writes that item+colour's stock into
   `#saleStock_<id>`; `reloadSalePrices()` (`:1579`) is the date input's `onchange` and re-runs
   `changeSaleItem()` for every filled row, because price depends on date.
4. Totals live in the DOM. `calculateSaleRow()` (`:1668`) computes `qty * price` into
   `#saleSubtotal_<id>.dataset.value`; `calculateSaleTotal()` (`:1767`) sums every
   `[id^="saleSubtotal_"]` into `#saleTotal`. There is no JS cart model.
5. Scanning: `processSaleBarcode()` (`:657`) matches the scan against `saleInventoryData` as
   `ITEMCODE-COLORNO` (`:732`), exactly what the QR label encodes (`js/colors.js:579`). A hit fills
   or increments a row; a miss alerts and clears the input.

> **Defect to know about.** The over-stock guard in `calculateSaleRow()` cannot work: `qty` is
> `const` at `:1672` and assigned at `:1710`, and `:1713` writes to an undefined `qtyInput`.
> Typing qty above stock raises *Qty melebihi dari Stock* and then throws, so the subtotal is
> never written. The UI does not cap qty; only the server can.

### 4.2 Checkout

`saveSale()` (`:1881`):

1. Reads `#saleCustomer`, `#saleDate` and every `#saleDetailBody tr`, then validates: customer,
   date, at least one row, item and colour per row, `qty > 0` (`:1903-2000`).
2. Builds `details` as **`{ item_id, color_id, qty }` only** (`:2003-2014`) — no price, no
   subtotal. `validateSaleDuplicateItems()` (`:1629`) rejects the same item+colour twice.
3. Disables `#btnSaveSale` with the label *Menyimpan...* (`:2042-2051`) and makes one call:

```js
const result = await supabaseClient.rpc("create_sale", {
    p_customer_id: customerId,
    p_sale_date:   saleDate,
    p_details:     details
});
```

4. `showSaleSuccessModal(result.data)` (`:2122`) reads `sale_id`, `invoice_no` and `total` from
   the RPC response, keeps `savedSaleId`, opens *Transaksi Berhasil*.
5. *Print Invoice* → `printSavedSale()` (`:2161`) → `window.open("print-sale.html?id=<id>")`;
   *Selesai* → `finishSavedSale()` (`:2182`) → `app.html?page=sales-history`.
6. On error: alert plus a restored button (`:2086-2117`).

### 4.3 What actually gets written

**The client writes nothing directly.** `js/sales.js` contains no `insert` into `sales`,
`sales_detail`, `inventory` or `price_history` — only reads and the `create_sale` RPC.
`js/inventory.js` likewise only calls `add_stock`. So the five effects — sale header, lines,
inventory decrement, price snapshot, stock movement — all happen inside `create_sale`, a Postgres
function **whose definition is not in this repo** (only `supabase/login-username.sql` is). Its
write order, locking and whether it copies a `price_history` row per line cannot be verified
here.

What can be said from the client side:

- One RPC call, so the normal path is atomic — there is no multi-request write to half-fail.
- Because no prices are sent, the stored `price`/`total` are whatever the function resolves at
  save time. If the price changed after the row was rendered, the recorded total can differ from
  the number on screen; the modal is the first place the truth appears, since it prints the RPC's
  returned totals.
- The real partial-failure risk sits at the boundary: if the RPC commits but the response is lost
  (dropped connection, tab closed), the UI shows an error while the sale exists. Retrying creates
  a **duplicate sale** — there is no idempotency key and no "did my last sale save?" check.

### 4.4 Editing and cancelling

Both are RPCs and both are admin-only in the UI: `salesHistoryIsAdmin` (`js/sales-history.js:97`,
from `get_my_role`) is checked at `:1051`, `:2434`, `:2731`, and buttons are hidden at `:439`,
`:780`, `:793`.

- `edit_sale` (`:2628`) — `{ p_sale_id, p_customer_id, p_sale_date, p_details }`, same
  `{item_id, color_id, qty}` shape as creation; then reloads the list and the open detail modal.
- `cancel_sale` (`:2817`) — `{ p_sale_id, p_reason }`; reason required (trimmed, non-empty), only
  `COMPLETED` sales are cancellable (`:2764`).

### 4.5 Printing

`print-sale.html` loads supabase-js, `js/api.js`, `js/session.js`, `js/print-sale.js`.
`initPrintSale()` (`:15`) calls `ensureValidSession()` first, reads `?id=`, then `loadInvoice()`
does two queries — `sales` with nested `customers`/`profiles` (`:97`) and `sales_detail` with
nested `items`/`colors` (`:144`) — and `renderInvoice()` (`:189`) writes the A4 document into
`#invoiceContent`. Company name, address and phone are **hardcoded** (`js/print-sale.js:310-326`);
the logo is `images/logo.png`. Printing is `window.print()` with `@page A4` and `.no-print` hiding
the toolbar (`print-sale.html:73-95`). Opened from a completed sale (`js/sales.js:2174`) and from
Riwayat Penjualan (`js/sales-history.js:903`).

## 5. The Supabase layer

### 5.1 Client

`js/api.js` is ten lines: two constants and `createClient`. The key is a **publishable/anon** key
(`sb_publishable_…`) — public by design, shipped to every visitor, so it cannot be the security
boundary. No service-role key exists here and there is no environment config: pointing at another
project means editing this file. All access goes through the one `supabaseClient` with the
signed-in user's JWT, so Postgres sees `authenticated` — or `anon` before login, for the one login
RPC.

### 5.2 Tables

Columns are only those visible in this repo's queries; real types, constraints and triggers live
in Supabase.

| Table | Read by | Written by | Key columns seen |
|---|---|---|---|
| `profiles` | `auth.js`, `app.js`, joins in `sales-history.js`/`print-sale.js` | nothing in this repo | `id` (= auth user id), `username`, `full_name`, `role`, `is_active` |
| `items` | `dashboard.js`, `inventory.js`, `sales.js`, `sales-history.js`, `items.js`, `colors.js`, `prices.js`, joins in `reports.js`/`print-sale.js` | `items.js` — `insert`/`update` at `:379`, `:401`, `:521` | `id`, `code`, `name`, `status`, `created_at`, `updated_at` |
| `colors` | `colors.js`, `inventory.js`, `sales.js`, `sales-history.js`, `print-sale.js`, `reports.js` | `colors.js` — `:1459`, `:1481`, `:1591` | `id`, `item_id`, `color_no`, `color_name`, `status`, timestamps |
| `inventory` | `inventory.js`, `sales.js`, `dashboard.js` (sum), `sales-history.js` | `add_stock` RPC only | `id`, `item_id`, `color_id`, `stock` |
| `customers` | `customers.js`, `sales.js`, `sales-history.js`, `reports.js`, `print-sale.js` | `customers.js` — `:499`, `:653`; `create_customer` RPC | `id`, `customer_code`, `company_name`, `npwp`, `address`, `city`, `phone`, `email`, `status`, timestamps |
| `price_history` | `prices.js`, `sales.js`, `sales-history.js` | `set_item_price` RPC only | `id`, `item_id`, `price`, `effective_from`, `effective_to` |
| `sales` | `dashboard.js`, `sales-history.js`, `reports.js`, `print-sale.js` | `create_sale` / `edit_sale` / `cancel_sale` RPCs | `id`, `invoice_no`, `customer_id`, `sale_date`, `total`, `created_by`, `status`, `updated_at`, `cancelled_by`, `cancelled_at`, `cancel_reason` |
| `sales_detail` | `sales-history.js`, `reports.js`, `print-sale.js` | RPCs only | `id`, `sale_id`, `item_id`, `color_id`, `qty`, `price`, `subtotal` |
| `stock_movements` | `reports.js` only (`:186`) | RPCs only | `id`, `item_id`, `color_id`, `movement_type`, `qty`, `reference_id`, `reference_type`, `notes`, `created_at` |

### 5.3 Postgres functions called via `rpc()`

| Function | Called from | Source |
|---|---|---|
| `get_login_email` | `js/auth.js:188` | **In repo** — `supabase/login-username.sql` |
| `get_my_role` | `js/sales-history.js:102` | External |
| `create_sale` | `js/sales.js:2054` | External |
| `edit_sale` | `js/sales-history.js:2628` | External |
| `cancel_sale` | `js/sales-history.js:2817` | External |
| `add_stock` | `js/inventory.js:626` | External |
| `set_item_price` | `js/prices.js:591` | External |
| `create_customer` | `js/customers.js:543` | External |

The only one readable here is `get_login_email`: `security definer`, `stable`,
`search_path = public`, joins `profiles` to `auth.users` on `id`, matches
`lower(username) = lower(btrim(p_username))` with `is_active = true`, granted to `anon` and
`authenticated`. Its own comment warns that an anonymous caller can therefore enumerate active
usernames and learn their email addresses.

### 5.4 RLS

Policies are **not in this repo**, so this cannot be verified from source — but everything
depends on them. The anon key is public and the app is client-side, so every UI rule (roles,
admin-only edit/cancel) is advisory unless RLS and the `security definer` RPCs enforce it. Any
table with RLS off is world-readable and world-writable with that key. The RPCs are the only
write paths, so their internal checks (and whether they are callable by `anon`) decide what a
cashier can really do. Silent empty arrays with no error mean RLS is refusing the query.

## 6. Roles and navigation

```js
// js/app.js:1
const permissions = {
    admin: ["dashboard","inventory","sales","sales-history","items","colors","prices","customers","reports"],
    kasir: ["inventory","sales"]
};
```

`menuConfig` (`js/app.js:23`) is the ordered list of section headings (*MENU UTAMA*,
*PENJUALAN*, *MASTER*, *LAPORAN*) and entries (`id`, `title`, `icon`). `buildSidebar()` renders an
entry only if its id is in `permissions[role]`, so the sidebar is derived from the same array that
guards page loading. Default page: `admin` → `dashboard`, `kasir` → `inventory`
(`getDefaultPage()`, `:109`).

| Page id | Label | admin | kasir |
|---|---|---|---|
| `dashboard` | Dashboard | ✅ | — |
| `inventory` | Inventory | ✅ | ✅ |
| `sales` | Transaksi Baru | ✅ | ✅ |
| `sales-history` | Riwayat Penjualan | ✅ | — |
| `items` | Master Item | ✅ | — |
| `colors` | Master Warna | ✅ | — |
| `prices` | Master Harga | ✅ | — |
| `customers` | Master Customer | ✅ | — |
| `reports` | Laporan | ✅ | — |

Authorization is client-side only, in three trusting layers: `buildSidebar()` hides,
`loadPage()` redirects a forbidden id to the default page (no error page), and
`salesHistoryIsAdmin` hides and short-circuits Edit/Batalkan.

Where that can be bypassed:

- Editing `permissions` in DevTools, or calling `loadPage("reports")` from the console, renders
  the fragment — which is a static file, readable directly at `pages/reports.html`.
- More importantly the *data* is reachable without the UI: `create_sale`, `add_stock`,
  `set_item_price`, `cancel_sale` can be called with the public key from a console or `curl`.
  Whether a `kasir` can do those things is decided by RLS and the RPC bodies, not by
  `js/app.js`.
- A failing `get_my_role` throws and leaves the whole Riwayat Penjualan list unloaded with an
  alert (`js/sales-history.js:30-42`).

## 7. State and storage

| Where | Key | Contents | Scope | Cleared by |
|---|---|---|---|---|
| `sessionStorage` | `inventory_user` | `{ id, username, full_name, role, is_active }` | this tab | `clearClientSession()`, tab close |
| `localStorage` | `inventory_session_started_at` | login timestamp (ms) | all tabs, same origin | `clearClientSession()` |
| `localStorage` | supabase-js internal | access + refresh token | all tabs | `signOut()` |
| JS globals | e.g. `saleCustomerData`, `inventoryData`, `priceData` | loaded rows | current document | page reload |
| DOM | `#saleDetailBody` rows | the in-progress cart | current document | reload, *Batal* |

- **Per-tab vs shared.** Tabs share the Supabase session, the login timestamp and the data, but
  each has its own `inventory_user`. Logging out clears the shared timestamp and session, so other
  tabs follow within a minute via their watcher. Logging in again in any tab calls `startSession()`
  and extends the deadline for all of them.
- `inventory_user` is a display/router cache, not a credential — but `loadPage()` trusts its
  `role`, which is why editing it in DevTools changes what the UI opens.
- Nothing is cached for offline use; each page view refetches its fragment and its data.

## 8. Build, deploy and runtime dependencies

No build step, no `package.json`, no bundler, no tests, no lint config: the repo is the artifact.
`.gitattributes` only normalises line endings. Deploy = push to `main`, GitHub Pages serves the
root at `https://dwilliady.github.io/StockVictory/`. All internal paths are relative, which is why
the `/StockVictory/` subdirectory works and a domain root would too.

| Library | Source | Used for | Loaded in |
|---|---|---|---|
| Bootstrap CSS | 5.3.3, jsDelivr | layout and components | all three pages |
| Bootstrap Icons | 1.11.3, jsDelivr | `bi-*` icons | all three pages |
| Bootstrap JS bundle | 5.3.3, jsDelivr | `bootstrap.Modal` and friends | `app.html` |
| supabase-js | v2, jsDelivr | Auth, PostgREST, `rpc()` | all three pages |
| Chart.js | unversioned, jsDelivr | Dashboard YTD/MTD line charts | `app.html` |
| qrcodejs | 1.0.0, jsDelivr | QR labels in Master Warna | `app.html` |
| html5-qrcode | unversioned, unpkg | camera scanning (`Html5Qrcode`) | `app.html` |

Degradation: offline → nothing works, since Supabase is remote and `describeAuthError()` reports
*Tidak dapat terhubung ke server…*. Bootstrap CSS blocked → unstyled but functional (the app's own
CSS is local), while Bootstrap **JS** blocked → `app.html` throws at the first `bootstrap.Modal`
call, so every modal (add stock, item, colour, customer, price, success, detail) stops working.
Chart.js blocked → `new Chart(…)` throws inside `renderSalesCharts`, caught and logged
(`js/dashboard.js:694`), summary cards still fill in; qrcodejs blocked → *Print Label* in Master
Warna finds no canvas; html5-qrcode blocked → USB scanning still works, camera mode is inert
(`js/sales.js:2290` guards on `typeof Html5Qrcode`). No Subresource Integrity on any tag, and two
libraries are unversioned, so an upstream breaking change reaches production unannounced.

## 9. Where to change what

**A field on an existing form** (say a customer note): `pages/customers.html` (input with an id) →
`js/customers.js` (`openCustomerModal()` prefills, `saveCustomer()` includes it in the `update`
object at `:499` or the `create_customer` params at `:543`) → the column in Supabase →
`loadCustomers()`'s `select` at `:44` and `renderCustomers()` if it should be listed. RPC-backed
forms need the RPC signature changed in the database too.

**A new page** — five places: `pages/<id>.html` (fragment only, no scripts); `js/<id>.js` with one
`init<Name>()`; a `<script>` tag in `app.html` (order matters, §2) after any CDN it needs; an entry
in `menuConfig` (`js/app.js:23`) and a `case` in `initializePage()` (`:863`); the id in
`permissions` (`:1`) for each role allowed to see it.

**A new table**: create it with RLS and policies (none of that lives here — consider starting
`supabase/schema.sql`), then query it from the owning module. Route writes for anything touching
more than one row through an RPC, matching the existing pattern; there are no client-side
transactions. Keep joins as nested `select`s (`items (...)`, `colors (...)`) like the rest.

**A new role** (e.g. `gudang`): `permissions` (`js/app.js:1`), `getDefaultPage()` (`:109`), a
decision in the `sales-history.js` admin check (`:112` compares against `"admin"`), the server-side
rule (RLS and the role check inside the RPCs — not in this repo), and `profiles.role` for the
users. An unknown role is rejected when the app loads (`js/app.js:215`). **The session window** is
`SESSION_DURATION_MS` at `js/session.js:7`; a hard limit also needs the JWT / refresh-token
lifetime shortened in Supabase Auth. **A different Supabase project** is `js/api.js:1-2`, and
**invoice company details** are `js/print-sale.js:310-326` plus `images/logo.png`.

## 10. What this document could not verify

- **SQL schema** — column types, defaults, constraints, indexes, triggers, `on delete` behaviour:
  in the Supabase project, not the repo. Only columns named in queries are known.
- **RLS policies** — not readable from source; §5.4 and §6 describe what the code *assumes*.
- **RPC bodies** — `create_sale`, `edit_sale`, `cancel_sale`, `add_stock`, `set_item_price`,
  `create_customer`, `get_my_role` are server-side and absent, so the write order in a sale, stock
  locking, and whether a price snapshot is stored per line are unknown.
- **Supabase Auth settings** — email confirmation, JWT lifetime, refresh-token rotation: dashboard
  settings, not visible here. **`sales.status`** — `COMPLETED`/`CANCELLED` are the only values the
  code branches on; enum, `CHECK` or free text is unknown.
- **Execution** — no headless browser was available while writing this, so everything above is read
  from source, not observed at runtime.
- **Inconsistencies seen but not explained**: the Dashboard summary filters `status = "COMPLETED"`
  (`js/dashboard.js:121`) while its YTD/MTD charts never filter status (`:592`, `:654`), and
  `Laporan` never filters it at all — so cancelled sales count in those two places but not in the
  today's-sales cards. `js/app.js:1001` defines `checkAuth()`, which nothing calls.

## 11. Amendments after the bug-fix pass (2026-10-21)

The sections above describe the system as it was when this document was written. Line numbers have
drifted and the following behaviour changed; everything else still holds. See `docs/BUG-REPORT.md`
for the finding-by-finding status.

**New shared module — `js/utils.js`.** Loaded in `app.html` right after `js/api.js`. It exports
`formatLocalDateISO()`, `getLocalOffsetString()` and `localDayStartISO()`. The rule now is: never use
`new Date().toISOString()` to build a date that reaches the database. Before 07:00 WIB it yields
*yesterday*, because the shop runs on UTC+7 and Supabase stores UTC. `sales.js` (default sale date)
and `prices.js` (`effective_from`) both go through `formatLocalDateISO()`; `reports.js` builds the
`stock_movements.created_at` bounds with `localDayStartISO()`, so the two halves of Laporan now cover
the same window.

**Revenue excludes cancellations.** `reports.js`, and the YTD/MTD charts in `dashboard.js`, now filter
`.eq("status", "COMPLETED")`, matching the "Penjualan Hari Ini" card. Before this, the summary cards
and the charts beside them disagreed about the same day.

**Checkout closes the loop.** `saveSale()` still sends one `rpc("create_sale", ...)`, but on success
it now calls `resetSaleRows()` (clears the grid, adds one empty row) and re-fetches the inventory
snapshot, then shows the success modal. `create_sale` decrements stock server-side, so the snapshot
taken at page open was stale for the next sale. The save button is re-enabled in `finally`, which is
what makes the reset necessary: without it a second click would re-send the same cart. Validation
before the RPC now also requires `price > 0` on every row, so a line showing "Belum ada harga" cannot
become a Rp0 invoice.

**The oversell guard actually runs.** `addSaleRow()` creates the stock cell without a `data-value`
attribute; `changeSaleColor()` now writes `dataset.value` there (and *removes* the attribute when item
or colour is unset, or when no inventory row exists — "unknown stock" must not read as `0`, or items
without an inventory row could never be sold). `calculateSaleRow()` treats a missing attribute as
`null` and clamps `qty` through the input element. The barcode path checks stock *before* incrementing
and rejects scans of items with 0 stock.

**Page init is awaited, not fire-and-forget.** `initializePage()` now returns the promise from
`init<Page>()`, and `loadPage()` calls `runPageInitializer(page)`, which catches both synchronous
throws and async rejections. Navigating away mid-load no longer produces unhandled rejections.
`initDashboard()` failure now renders an inline alert instead of an empty dashboard that looks like a
shop with no sales.

**Smaller changes.** `js/app.js` lost the unused `checkAuth()`; `dashboard.js` lost a `count` query
whose result was never rendered; `.sidebar.collapsed` finally has a CSS rule (desktop hamburger);
`add_stock` has an in-flight guard and a button spinner; the edit-sale quantity cap is
`remaining stock + the row's own qty`; every `<label>` in `pages/*.html` has a `for=`; debug
`console.log` calls are gone (`console.error` / operational `console.warn` remain).
