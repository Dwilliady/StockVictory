# Supabase — skrip database

Folder ini berisi SQL yang harus dijalankan manual di **Supabase Dashboard → SQL Editor**. Aplikasi tidak menjalankannya otomatis.

| File | Kapan dijalankan | Mengubah apa |
|---|---|---|
| `login-username.sql` | sekali, saat memasang aplikasi | menambah fungsi `get_login_email()` supaya bisa login pakai username |
| `rls-hardening.sql` | sekali, lalu tinjau hasil auditnya | menambah fungsi bantu `is_active_staff()` / `is_admin()` + query audit kebijakan akses |

Urutannya: `login-username.sql` dulu (kalau belum), baru `rls-hardening.sql`.

## Yang belum ada di sini

Seluruh skema utama — tabel `items`, `inventory`, `sales`, `sales_detail`, `price_history`, `stock_movements`, `customers`, `colors`, `profiles` — dan fungsi RPC yang dipakai aplikasi:

```
create_sale, edit_sale, cancel_sale,
add_stock, set_item_price, create_customer,
get_my_role
```

berada **hanya di project Supabase**, tidak di repository ini. Itu berarti:

- tidak ada cara meninjau atau menguji logika checkout (apakah `create_sale` mengunci baris, mencegah stock minus, dan mencatat `price_history`) dari kode;
- kalau project Supabase hilang, logika penjualan hilang;
- environment baru (staging, project kedua) tidak bisa dibuat hanya dari repo ini.

## Cara menyimpan skema ke repo

**Pilihan A — Supabase CLI (paling lengkap):**

```bash
supabase link --project-ref <project-ref>
supabase db dump --schema public -f supabase/schema.sql
supabase db dump --schema public --data-only --table profiles -f supabase/seed.sql   # opsional
```

**Pilihan B — lewat SQL Editor** (kalau CLI tidak tersedia), jalankan lalu simpan hasilnya:

```sql
-- daftar tabel + kolom
select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
order by table_name, ordinal_position;

-- daftar fungsi beserta definisinya (inilah create_sale dan kawan-kawan)
select p.proname, pg_get_functiondef(p.oid) as definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
order by p.proname;

-- constraint, index, trigger
select conrelid::regclass as table_name, conname, pg_get_constraintdef(oid)
from pg_constraint
where connamespace = 'public'::regnamespace
order by 1, 2;
```

Simpan hasilnya sebagai `supabase/schema.sql` dan commit. Setelah itu, perubahan fungsi apa pun bisa di-review seperti perubahan kode biasa.

## Catatan keamanan

Jangan pernah menaruh **service_role / secret key** di repository ini atau di `js/api.js`. Klien hanya memakai publishable (anon) key, dan satu-satunya batas keamanan adalah RLS — lihat `rls-hardening.sql`.
