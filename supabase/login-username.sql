-- =====================================================
-- StockVictory — Login berbasis username
--
-- Jalankan file ini SATU KALI di Supabase:
--   Dashboard → SQL Editor → New query → tempel → Run
--
-- Kenapa perlu?
--   Supabase Auth hanya bisa login memakai email.
--   Fungsi ini menerjemahkan username (kolom
--   profiles.username) menjadi email akun Auth-nya,
--   sehingga daftar akun tidak lagi ditulis di kode.
--
-- Menambah user baru = buat user di Authentication,
-- lalu isi baris di tabel profiles. Tidak perlu
-- menyentuh kode sama sekali.
-- =====================================================


create or replace function public.get_login_email(
    p_username text
)
returns text
language sql
stable
security definer
set search_path = public
as $$
    select u.email
    from public.profiles p
    join auth.users u
        on u.id = p.id
    where lower(p.username) = lower(btrim(p_username))
      and p.is_active = true
    limit 1;
$$;


-- Hanya boleh dipanggil, tidak boleh diubah
revoke all on function public.get_login_email(text) from public;

grant execute
    on function public.get_login_email(text)
    to anon, authenticated;


comment on function public.get_login_email(text) is
    'Menerjemahkan username dari profiles menjadi email Auth untuk halaman login StockVictory.';


-- =====================================================
-- CATATAN KEAMANAN
--
-- Fungsi ini bisa dipanggil tanpa login (anon), karena
-- dibutuhkan sebelum user punya sesi. Konsekuensinya:
-- siapa pun yang punya anon key bisa menebak username
-- yang ada dan melihat alamat email akun aktif.
--
-- Untuk aplikasi internal dengan username yang tidak
-- rahasia (admin, kasir), ini dapat diterima. Kalau
-- nanti user bertambah banyak, pertimbangkan:
--   1. login langsung memakai email (hapus RPC ini), atau
--   2. rate limit / CAPTCHA di depan halaman login.
-- =====================================================
