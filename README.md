# StockVictory

Inventory and point-of-sale web app for **Victory Solo**, built as a plain static site on top of Supabase.

**Live:** https://dwilliady.github.io/StockVictory/

No build step, no bundler, no npm dependencies at runtime — just HTML, CSS and JavaScript modules loaded by the browser, plus Bootstrap 5 from a CDN. Anything you can serve as static files will run it.

---

## What it does

- **Login** with a username or email, two roles: `admin` and `kasir`.
- **Inventory** (`Inventory`) — stock per item and colour, add stock, low-stock view.
- **Sales** (`Transaksi Baru`) — build a cart, pick a customer, print an A4 invoice.
- **Sales history** (`Riwayat Penjualan`) — browse, edit and cancel past sales.
- **Master data** — items, colours, prices (with price history), customers.
- **Dashboard & reports** (`Laporan`) — turnover, stock movement, per-item and per-day figures.

UI copy is Indonesian, so are most code comments.

---

## Repository layout

```
index.html            login page
app.html              application shell (sidebar, topbar, page container)
print-sale.html       standalone A4 invoice, opened in a new tab

pages/                page fragments injected into app.html#pageContent
  dashboard.html  inventory.html  sales.html  sales-history.html
  items.html      colors.html     prices.html customers.html  reports.html

js/
  api.js              Supabase client (URL + publishable key)
  utils.js            local-date helpers (WIB-correct "today")
  session.js          1-day session timeout, shared by every entry point
  auth.js             login / logout  (index.html)
  app.js              router, sidebar, role permissions  (app.html)
  dashboard.js inventory.js sales.js sales-history.js items.js
  colors.js prices.js customers.js reports.js print-sale.js

css/style.css         app shell + page styles
css/login.css         login page styles
images/logo.png

supabase/
  README.md                    what lives in the DB and how to version it
  login-username.sql           DB function for username → email login (run once)
  rls-hardening.sql            RLS helper functions + audit queries (review first)
docs/ARCHITECTURE.md          how the app fits together, data flow per screen
docs/BUG-REPORT.md            known issues and risks, prioritised
```

---

## Prerequisites

- A Supabase project (Auth + Postgres).
- Any static host. GitHub Pages is what this repo uses.
- Python, Node, or any other one-line static file server for local work.

---

## Setup

### 1. Get the code

```bash
git clone https://github.com/Dwilliady/StockVictory.git
cd StockVictory
```

### 2. Point it at your Supabase project

Edit `js/api.js`:

```js
const SUPABASE_URL = "https://<project-ref>.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_...";
```

> Use the **publishable / anon** key, never the secret or `service_role` key. The anon key is visible to every visitor by design; your data is protected by Row Level Security, not by hiding the key. Keeping RLS enabled on every table is what makes this safe.

### 3. Database objects the app expects

The schema lives in the Supabase project, not in this repo (see the risk note in [docs/BUG-REPORT.md](docs/BUG-REPORT.md)). The app queries these tables:

| Table | Purpose |
|---|---|
| `profiles` | one row per auth user: `username`, `full_name`, `role`, `is_active` |
| `items` | item master |
| `colors` | colour master |
| `inventory` | stock per item/colour |
| `customers` | customer master |
| `sales` / `sales_detail` | sale header and lines |
| `price_history` | price change log |
| `stock_movements` | stock in/out audit trail |

and these Postgres functions (called through `supabase.rpc(...)`):

| Function | Called from |
|---|---|
| `create_sale`, `edit_sale`, `cancel_sale` | checkout and sales history |
| `add_stock`, `set_item_price`, `create_customer` | inventory, prices, customers |
| `get_my_role` | sales history |
| `get_login_email` | login — **added by this repo**, see step 5 |

Keep RLS enabled on all of the above. The JS role check in `js/app.js` is a UI convenience only; the database is the real boundary.

### 4. Create users

For each person:

1. **Authentication → Users → Add user** — email + password, and confirm the email (or disable email confirmation for internal use).
2. Insert a matching row in `profiles` **with the same `id`** as the auth user:

```sql
insert into public.profiles (id, username, full_name, role, is_active)
values ('<auth-user-uuid>', 'kasir2', 'Kasir Dua', 'kasir', true);
```

`role` must be `admin` or `kasir`; anything else is rejected at login. `is_active = false` blocks the account.

### 5. Enable username login (one time)

Supabase Auth signs in with an **email**, but staff log in with a **username**. One SQL function bridges that, and it replaces the two hardcoded accounts this app used to ship with:

```bash
# Supabase Dashboard → SQL Editor → New query → paste → Run
cat supabase/login-username.sql
```

After this, adding a user is only step 4 — no code change. Nobody needs to edit JavaScript again to add an account.

### 6. Harden access in Postgres (recommended)

The role and `is_active` checks in `js/app.js` run in the browser, so they stop nothing if someone calls the API directly with the (public) anon key. The real boundary is RLS:

```bash
# 1. run the audit queries and read the output FIRST
cat supabase/rls-hardening.sql
# 2. only then enable the example policies at the bottom of that file
```

The file adds two helper functions (`is_active_staff()`, `is_admin()`) plus queries that list your current policies and any table with RLS switched off. Read them before changing anything — a wrong policy makes pages load empty, with no error message.

To actually cut off a departing employee, use **Authentication → Users → Ban**; flipping `profiles.is_active` alone does not revoke an existing token.

### 7. Run it locally

```bash
python -m http.server 8000
# or: npx serve .
```

Open http://localhost:8000 — **not** `file:///.../index.html`. The app fetches `pages/*.html` at runtime, which browsers block on `file://`, and Supabase Auth needs a real origin.

---

## Deploy

### GitHub Pages (current setup)

1. Push to `main`.
2. **Settings → Pages → Source: Deploy from a branch → `main` / `/ (root)`**.
3. Wait for the Pages build, then open `https://<user>.github.io/StockVictory/`.

There is no build step, so the upload is the repo as-is. `.gitattributes` only normalises line endings.

### Any other host

Upload the repo root to Netlify, Vercel, Cloudflare Pages, or an S3 bucket. No environment variables, no build command, publish directory = repo root.

If you later add a custom domain, keep the site at the domain root or update the relative paths accordingly — all paths in this app are relative, so a subdirectory deploy (like the current `/StockVictory/`) works without changes.

---

## Roles

Defined in `js/app.js` (`permissions`):

| Page | `admin` | `kasir` |
|---|---|---|
| Dashboard | ✅ | — |
| Inventory | ✅ | ✅ |
| Transaksi Baru | ✅ | ✅ |
| Riwayat Penjualan | ✅ | — |
| Master: Item / Warna / Harga / Customer | ✅ | — |
| Laporan | ✅ | — |

A `kasir` who requests a forbidden page in the URL is redirected to their default page (Inventory). This is cosmetic protection only — see the note about RLS above.

---

## Session behaviour

A login is valid for **24 hours from sign-in** (not "24 hours idle"). After that the user is signed out and sent back to the login page with a notice.

| File | What it does |
|---|---|
| `js/session.js` | `SESSION_DURATION_MS`, `startSession()`, `ensureValidSession()`, `startSessionWatcher()`, `endSession()` |
| `js/auth.js` | calls `startSession()` on successful login |
| `js/app.js` | calls `ensureValidSession()` before loading any data, then starts the watcher |
| `print-sale.html` | also guarded, since it opens in its own tab |

The deadline is checked on page load, every 60 seconds, and whenever the tab regains focus, so a tab left open overnight cannot stay logged in. To change the window, edit one line:

```js
const SESSION_DURATION_MS = 24 * 60 * 60 * 1000;   // js/session.js
```

Note this is client-side enforcement. For a hard server-side limit, also shorten the JWT expiry / refresh-token lifetime in the Supabase dashboard.

---

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| *"Login dengan username belum aktif…"* | `supabase/login-username.sql` has not been run in this project. Run it, or log in by typing the full email. |
| *"Username … tidak terdaftar atau sudah tidak aktif"* | No `profiles` row with that `username`, or `is_active = false`. |
| Login succeeds then bounces back to the login page | The `profiles` row is missing for that auth user id, or `role` is not `admin`/`kasir`. Check the browser console. |
| *"Gagal membuka halaman"* | The `pages/<name>.html` fragment is missing or the filename does not match the menu id. |
| Blank page after an update | Hard refresh (`Ctrl+F5`). Page fragments are fetched with `no-store`, but the JS files themselves are cached by the browser. |
| Pages 404 on GitHub Pages | Pages source branch/folder is wrong, or the repo is private on a free plan. |
| Data reads return empty arrays with no error | RLS is blocking the query. Policies live in Supabase, not in this repo. |

Browser console + the Supabase **Logs** panel answer most questions faster than reading the code.

---

## Conventions

- **No build, no dependencies to install.** Add a `<script>` tag and a file in `js/`.
- **Globals are shared.** Every module sits in the same global scope, so name functions clearly (`initSales`, not `init`) and avoid redeclaring.
- **One init function per page**, dispatched by `initializePage()` in `js/app.js`. A new page needs: `pages/<id>.html`, `js/<id>.js` with `init<Name>()`, a script tag in `app.html`, an entry in `menuConfig`, and the id in `permissions`.
- **Indonesian for user-facing text**, English or Indonesian in comments — match the file you are editing.
- **Escape before `innerHTML`.** `escapeHtml()` lives in `js/app.js`; use it for anything that came from the database or the URL.

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces fit together, [docs/BUG-REPORT.md](docs/BUG-REPORT.md) for known issues and priorities.
