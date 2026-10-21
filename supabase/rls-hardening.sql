-- =====================================================
-- StockVictory — Hardening akses (RLS)
--
-- LATAR BELAKANG
--   Halaman web memeriksa role dan is_active hanya di
--   browser. Siapa pun yang punya anon key (dan anon key
--   memang publik) bisa memanggil REST API langsung
--   dengan curl, melewati semua pemeriksaan itu.
--   Satu-satunya batas yang nyata adalah RLS di Postgres.
--
-- CARA PAKAI
--   1. Jalankan BAGIAN 1 dan BAGIAN 2 (aman, tidak
--      mengubah hak akses yang sudah ada).
--   2. Baca hasil audit BAGIAN 2.
--   3. Baru tentukan kebijakan di BAGIAN 3.
--      JANGAN jalankan BAGIAN 3 tanpa membaca hasil audit:
--      kebijakan yang salah bisa mengunci aplikasi.
--
-- File ini TIDAK dijalankan otomatis oleh aplikasi.
-- =====================================================


-- =====================================================
-- BAGIAN 1 — FUNGSI BANTU UNTUK KEBIJAKAN
--
-- security definer dipakai supaya fungsi bisa membaca
-- tabel profiles tanpa memicu RLS profiles itu sendiri
-- (kalau tidak, policy akan rekursi tanpa henti).
-- =====================================================

create or replace function public.is_active_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.profiles p
        where p.id = auth.uid()
          and p.is_active = true
    );
$$;


create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.profiles p
        where p.id = auth.uid()
          and p.is_active = true
          and lower(btrim(p.role)) = 'admin'
    );
$$;


revoke all on function public.is_active_staff() from public;
revoke all on function public.is_admin() from public;

grant execute on function public.is_active_staff() to authenticated;
grant execute on function public.is_admin() to authenticated;


comment on function public.is_active_staff() is
    'True bila user yang login punya baris profiles dengan is_active = true.';

comment on function public.is_admin() is
    'True bila user yang login aktif dan role-nya admin.';


-- =====================================================
-- BAGIAN 2 — AUDIT KEBIJAKAN YANG ADA SEKARANG
--
-- Jalankan query ini dan simpan hasilnya. Yang dicari:
--   1. policy dengan roles = {public} atau {anon}
--      → data bisa dibaca tanpa login;
--   2. policy INSERT/UPDATE/DELETE dengan roles
--      {authenticated} tanpa syarat role/is_active
--      → kasir bisa menulis ke tabel master.
-- =====================================================

select
    schemaname,
    tablename,
    policyname,
    roles,
    cmd,
    qual        as using_expression,
    with_check  as with_check_expression
from pg_policies
where schemaname = 'public'
order by tablename, cmd, policyname;


-- Tabel tanpa RLS sama sekali (paling berbahaya):
select
    c.relname as table_name,
    c.relrowsecurity as rls_enabled
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
order by c.relrowsecurity, c.relname;


-- =====================================================
-- BAGIAN 3 — CONTOH KEBIJAKAN (BACA DULU, BARU JALANKAN)
--
-- Pola yang dipakai: baca untuk semua staf aktif,
-- tulis hanya untuk admin aktif. Sesuaikan dengan
-- hasil audit di BAGIAN 2 dan dengan alur aplikasi:
--   - penjualan ditulis lewat RPC create_sale /
--     edit_sale / cancel_sale (security definer),
--     jadi tabel sales & sales_detail praktis tidak
--     perlu izin tulis langsung dari klien;
--   - inventory berubah lewat RPC add_stock.
--
-- Contoh untuk tabel master items. Ulangi untuk colors,
-- customers, price_history bila memang perlu.
-- =====================================================

-- -- 1) hapus kebijakan lama yang terlalu longgar
-- drop policy if exists "items_read"   on public.items;
-- drop policy if exists "items_write"  on public.items;
-- drop policy if exists "items_insert" on public.items;
-- drop policy if exists "items_update" on public.items;
-- drop policy if exists "items_delete" on public.items;

-- -- 2) baca: semua staf aktif (admin maupun kasir)
-- create policy "items_read"
--     on public.items
--     for select
--     to authenticated
--     using (public.is_active_staff());

-- -- 3) tulis: hanya admin aktif
-- create policy "items_insert"
--     on public.items
--     for insert
--     to authenticated
--     with check (public.is_admin());

-- create policy "items_update"
--     on public.items
--     for update
--     to authenticated
--     using (public.is_admin())
--     with check (public.is_admin());

-- create policy "items_delete"
--     on public.items
--     for delete
--     to authenticated
--     using (public.is_admin());


-- =====================================================
-- CATATAN PENTING
--
-- 1. Menonaktifkan user di tabel profiles TIDAK
--    membatalkan token yang sudah terbit. Untuk
--    benar-benar menghentikan akses:
--      Authentication → Users → user → Ban
--    lalu jalankan juga:
--      update public.profiles set is_active = false where id = '<uuid>';
--    Dengan policy di atas, user non-aktif langsung
--    kehilangan akses baca maupun tulis.
--
-- 2. Setelah mengubah policy, uji ulang aplikasi
--    sebagai admin DAN sebagai kasir. Kebijakan yang
--    terlalu ketat membuat halaman kosong tanpa pesan
--    error (RLS hanya mengembalikan array kosong).
--
-- 3. Cek juga apakah ada policy untuk role "anon".
--    Aplikasi ini tidak butuh baca anon sama sekali,
--    kecuali fungsi get_login_email (lihat
--    login-username.sql) yang memang dipanggil
--    sebelum login.
-- =====================================================
