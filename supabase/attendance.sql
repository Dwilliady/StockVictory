-- =====================================================================
-- StockVictory — Modul Absensi (Geo-Lock + Liveness + Face Recognition)
-- Jalankan sekali di: Supabase Dashboard -> SQL Editor -> New query
-- =====================================================================

-- 1. PENGATURAN LOKASI KANTOR & JAM KERJA (1 lokasi)
create table if not exists public.attendance_settings (
    id integer primary key default 1 check (id = 1),
    office_name text not null default 'Victory Solo',
    office_lat double precision,
    office_lng double precision,
    radius_meters integer not null default 100 check (radius_meters > 0),
    max_accuracy_meters integer not null default 150 check (max_accuracy_meters > 0),
    work_start_time time not null default '08:30:00',
    late_tolerance_minutes integer not null default 15 check (late_tolerance_minutes >= 0),
    work_end_time time not null default '17:00:00',
    face_match_threshold double precision not null default 0.42
        check (face_match_threshold > 0.2 and face_match_threshold < 1.2),
    updated_at timestamptz not null default now()
);

insert into public.attendance_settings (id)
values (1)
on conflict (id) do nothing;


-- 2. DATA KARYAWAN (tanpa akun login terpisah)
create table if not exists public.employees (
    id bigserial primary key,
    employee_code text not null unique,
    full_name text not null,
    position text,
    is_active boolean not null default true,
    face_descriptor double precision[],
    face_photo_path text,
    face_updated_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);


-- 3. LOG ABSENSI HARIAN
create table if not exists public.attendances (
    id bigserial primary key,
    employee_id bigint not null references public.employees(id) on delete cascade,
    attendance_date date not null,

    clock_in_at timestamptz,
    clock_in_lat double precision,
    clock_in_lng double precision,
    clock_in_accuracy double precision,
    clock_in_distance_m double precision,
    clock_in_face_distance double precision,
    clock_in_liveness_passed boolean not null default false,
    clock_in_photo_path text,

    clock_out_at timestamptz,
    clock_out_lat double precision,
    clock_out_lng double precision,
    clock_out_accuracy double precision,
    clock_out_distance_m double precision,
    clock_out_face_distance double precision,
    clock_out_liveness_passed boolean not null default false,
    clock_out_photo_path text,

    status text not null default 'HADIR'
        check (status in ('HADIR', 'TELAT', 'IZIN', 'ALPHA')),
    notes text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),

    unique (employee_id, attendance_date)
);

create index if not exists idx_attendances_date
    on public.attendances (attendance_date desc);


-- 4. HELPER FUNCTIONS
create or replace function public.is_attendance_admin()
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
          and lower(p.role) = 'admin'
    );
$$;

create or replace function public.haversine_distance_meters(
    lat1 double precision,
    lng1 double precision,
    lat2 double precision,
    lng2 double precision
)
returns double precision
language sql
immutable
as $$
    select 2 * 6371000 * asin(
        sqrt(
            least(
                1.0,
                power(sin(radians(lat2 - lat1) / 2), 2)
                + cos(radians(lat1)) * cos(radians(lat2))
                * power(sin(radians(lng2 - lng1) / 2), 2)
            )
        )
    );
$$;

create or replace function public.face_euclidean_distance(
    a double precision[],
    b double precision[]
)
returns double precision
language plpgsql
immutable
as $$
declare
    v_sum double precision := 0;
    v_len integer;
    i integer;
begin
    if a is null or b is null then
        return null;
    end if;

    v_len := array_length(a, 1);
    if v_len is null or v_len <> 128 or array_length(b, 1) <> 128 then
        return null;
    end if;

    for i in 1..v_len loop
        v_sum := v_sum + power(a[i] - b[i], 2);
    end loop;

    return sqrt(v_sum);
end;
$$;


-- 5. ROW LEVEL SECURITY (RLS)
alter table public.attendance_settings enable row level security;
alter table public.employees enable row level security;
alter table public.attendances enable row level security;

-- Hanya admin yang bisa baca/tulis tabel mentah secara langsung.
-- Pengunjung anon (kiosk absensi tanpa login) WAJIB lewat RPC di bawah,
-- sehingga face_descriptor dan data riwayat karyawan lain tidak pernah bocor.
drop policy if exists attendance_settings_admin_all on public.attendance_settings;
create policy attendance_settings_admin_all
    on public.attendance_settings
    for all
    to authenticated
    using (public.is_attendance_admin())
    with check (public.is_attendance_admin());

drop policy if exists employees_admin_all on public.employees;
create policy employees_admin_all
    on public.employees
    for all
    to authenticated
    using (public.is_attendance_admin())
    with check (public.is_attendance_admin());

drop policy if exists attendances_admin_all on public.attendances;
create policy attendances_admin_all
    on public.attendances
    for all
    to authenticated
    using (public.is_attendance_admin())
    with check (public.is_attendance_admin());


-- 6. RPC KIOSK: INISIALISASI (tanpa login, tidak mengirim face_descriptor)
create or replace function public.get_attendance_kiosk_init()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_today date := (now() at time zone 'Asia/Jakarta')::date;
    v_settings jsonb;
    v_employees jsonb;
begin
    select jsonb_build_object(
        'office_name', s.office_name,
        'office_lat', s.office_lat,
        'office_lng', s.office_lng,
        'radius_meters', s.radius_meters,
        'max_accuracy_meters', s.max_accuracy_meters,
        'work_start_time', to_char(s.work_start_time, 'HH24:MI'),
        'late_tolerance_minutes', s.late_tolerance_minutes,
        'work_end_time', to_char(s.work_end_time, 'HH24:MI')
    )
    into v_settings
    from public.attendance_settings s
    where s.id = 1;

    select coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', e.id,
                'employee_code', e.employee_code,
                'full_name', e.full_name,
                'position', e.position,
                'has_face', (e.face_descriptor is not null and array_length(e.face_descriptor, 1) = 128),
                'clock_in_at', a.clock_in_at,
                'clock_out_at', a.clock_out_at,
                'status', a.status
            )
            order by e.full_name asc
        ),
        '[]'::jsonb
    )
    into v_employees
    from public.employees e
    left join public.attendances a
        on a.employee_id = e.id
       and a.attendance_date = v_today
    where e.is_active = true;

    return jsonb_build_object(
        'server_time', now(),
        'today_wib', v_today,
        'settings', v_settings,
        'employees', v_employees
    );
end;
$$;

revoke all on function public.get_attendance_kiosk_init() from public;
grant execute on function public.get_attendance_kiosk_init() to anon, authenticated;


-- 7. RPC KIOSK: SIMPAN ABSEN MASUK / PULANG (validasi geofence + wajah di server)
create or replace function public.submit_kiosk_attendance(
    p_employee_id bigint,
    p_type text,
    p_lat double precision,
    p_lng double precision,
    p_accuracy double precision,
    p_descriptor double precision[],
    p_liveness_passed boolean,
    p_photo_path text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_type text := upper(btrim(coalesce(p_type, '')));
    v_now timestamptz := now();
    v_local_ts timestamp := v_now at time zone 'Asia/Jakarta';
    v_today date := v_local_ts::date;
    v_local_time time := v_local_ts::time;
    v_settings public.attendance_settings%rowtype;
    v_emp public.employees%rowtype;
    v_existing public.attendances%rowtype;
    v_distance_m double precision;
    v_face_dist double precision;
    v_status text;
    v_late_cutoff time;
begin
    if v_type not in ('IN', 'OUT') then
        raise exception 'Tipe absensi tidak valid. Gunakan IN atau OUT.';
    end if;

    if not coalesce(p_liveness_passed, false) then
        raise exception 'Verifikasi liveness wajah belum lulus.';
    end if;

    if p_lat is null or p_lng is null then
        raise exception 'Koordinat GPS tidak ditemukan.';
    end if;

    select * into v_settings
    from public.attendance_settings
    where id = 1;

    if v_settings.office_lat is null or v_settings.office_lng is null then
        raise exception 'Lokasi kantor belum diatur oleh admin.';
    end if;

    if p_accuracy is not null and p_accuracy > v_settings.max_accuracy_meters then
        raise exception 'Akurasi GPS terlalu rendah (%.0f m, maks % m). Pindah ke area terbuka lalu coba lagi.',
            p_accuracy, v_settings.max_accuracy_meters;
    end if;

    v_distance_m := public.haversine_distance_meters(
        p_lat, p_lng,
        v_settings.office_lat, v_settings.office_lng
    );

    if v_distance_m > v_settings.radius_meters then
        raise exception 'Di luar radius kantor (jarak %.0f m, maksimal % m).',
            v_distance_m, v_settings.radius_meters;
    end if;

    select * into v_emp
    from public.employees
    where id = p_employee_id
      and is_active = true;

    if not found then
        raise exception 'Karyawan tidak ditemukan atau sudah tidak aktif.';
    end if;

    if v_emp.face_descriptor is null or array_length(v_emp.face_descriptor, 1) <> 128 then
        raise exception 'Wajah untuk % belum didaftarkan oleh admin.', v_emp.full_name;
    end if;

    v_face_dist := public.face_euclidean_distance(p_descriptor, v_emp.face_descriptor);
    if v_face_dist is null then
        raise exception 'Data wajah tidak valid.';
    end if;

    if v_face_dist > v_settings.face_match_threshold then
        raise exception 'Wajah tidak cocok dengan data % (skor jarak %, batas %).',
            v_emp.full_name,
            round(v_face_dist::numeric, 3),
            round(v_settings.face_match_threshold::numeric, 3);
    end if;

    select * into v_existing
    from public.attendances
    where employee_id = v_emp.id
      and attendance_date = v_today
    for update;

    if v_type = 'IN' then
        if found and v_existing.clock_in_at is not null then
            raise exception '% sudah melakukan absen masuk hari ini.', v_emp.full_name;
        end if;

        v_late_cutoff := v_settings.work_start_time
            + make_interval(mins => v_settings.late_tolerance_minutes);

        if v_local_time > v_late_cutoff then
            v_status := 'TELAT';
        else
            v_status := 'HADIR';
        end if;

        insert into public.attendances (
            employee_id,
            attendance_date,
            clock_in_at,
            clock_in_lat,
            clock_in_lng,
            clock_in_accuracy,
            clock_in_distance_m,
            clock_in_face_distance,
            clock_in_liveness_passed,
            clock_in_photo_path,
            status,
            updated_at
        )
        values (
            v_emp.id,
            v_today,
            v_now,
            p_lat,
            p_lng,
            p_accuracy,
            v_distance_m,
            v_face_dist,
            true,
            nullif(btrim(coalesce(p_photo_path, '')), ''),
            v_status,
            v_now
        )
        on conflict (employee_id, attendance_date) do update set
            clock_in_at = excluded.clock_in_at,
            clock_in_lat = excluded.clock_in_lat,
            clock_in_lng = excluded.clock_in_lng,
            clock_in_accuracy = excluded.clock_in_accuracy,
            clock_in_distance_m = excluded.clock_in_distance_m,
            clock_in_face_distance = excluded.clock_in_face_distance,
            clock_in_liveness_passed = true,
            clock_in_photo_path = excluded.clock_in_photo_path,
            status = excluded.status,
            updated_at = v_now;
    else
        if not found or v_existing.clock_in_at is null then
            raise exception '% belum melakukan absen masuk hari ini.', v_emp.full_name;
        end if;

        if v_existing.clock_out_at is not null then
            raise exception '% sudah melakukan absen pulang hari ini.', v_emp.full_name;
        end if;

        v_status := v_existing.status;

        update public.attendances set
            clock_out_at = v_now,
            clock_out_lat = p_lat,
            clock_out_lng = p_lng,
            clock_out_accuracy = p_accuracy,
            clock_out_distance_m = v_distance_m,
            clock_out_face_distance = v_face_dist,
            clock_out_liveness_passed = true,
            clock_out_photo_path = nullif(btrim(coalesce(p_photo_path, '')), ''),
            updated_at = v_now
        where id = v_existing.id;
    end if;

    return jsonb_build_object(
        'ok', true,
        'type', v_type,
        'employee_id', v_emp.id,
        'employee_name', v_emp.full_name,
        'attendance_date', v_today,
        'time_wib', to_char(v_local_ts, 'HH24:MI:SS'),
        'status', v_status,
        'distance_m', round(v_distance_m::numeric, 1),
        'face_distance', round(v_face_dist::numeric, 3)
    );
end;
$$;

revoke all on function public.submit_kiosk_attendance(
    bigint, text, double precision, double precision, double precision,
    double precision[], boolean, text
) from public;
grant execute on function public.submit_kiosk_attendance(
    bigint, text, double precision, double precision, double precision,
    double precision[], boolean, text
) to anon, authenticated;


-- 8. STORAGE BUCKET UNTUK FOTO WAJAH & SELFIE BUKTI ABSEN (PRIVATE)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'attendance-photos',
    'attendance-photos',
    false,
    2097152,
    array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

-- Kiosk tanpa login hanya boleh UPLOAD ke folder kiosk/*
drop policy if exists attendance_photos_kiosk_insert on storage.objects;
create policy attendance_photos_kiosk_insert
    on storage.objects
    for insert
    to anon, authenticated
    with check (
        bucket_id = 'attendance-photos'
        and (storage.foldername(name))[1] = 'kiosk'
    );

-- Hanya admin yang boleh melihat/mengubah/menghapus foto
drop policy if exists attendance_photos_admin_select on storage.objects;
create policy attendance_photos_admin_select
    on storage.objects
    for select
    to authenticated
    using (
        bucket_id = 'attendance-photos'
        and public.is_attendance_admin()
    );

drop policy if exists attendance_photos_admin_insert on storage.objects;
create policy attendance_photos_admin_insert
    on storage.objects
    for insert
    to authenticated
    with check (
        bucket_id = 'attendance-photos'
        and public.is_attendance_admin()
    );

drop policy if exists attendance_photos_admin_update on storage.objects;
create policy attendance_photos_admin_update
    on storage.objects
    for update
    to authenticated
    using (
        bucket_id = 'attendance-photos'
        and public.is_attendance_admin()
    )
    with check (
        bucket_id = 'attendance-photos'
        and public.is_attendance_admin()
    );

drop policy if exists attendance_photos_admin_delete on storage.objects;
create policy attendance_photos_admin_delete
    on storage.objects
    for delete
    to authenticated
    using (
        bucket_id = 'attendance-photos'
        and public.is_attendance_admin()
    );


-- 9. AUTO-CHECKOUT HARIAN OTOMATIS (23:55 WIB = 16:55 UTC)
create extension if not exists pg_cron;

create or replace function public.auto_checkout_forgotten()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
    v_today_wib date := (now() at time zone 'Asia/Jakarta')::date;
    v_work_end time;
    v_updated integer;
begin
    select work_end_time
    into v_work_end
    from public.attendance_settings
    where id = 1;

    if v_work_end is null then
        v_work_end := '17:00:00'::time;
    end if;

    update public.attendances a
    set
        clock_out_at = ((a.attendance_date + v_work_end) at time zone 'Asia/Jakarta'),
        notes = coalesce(nullif(btrim(a.notes), '') || ' | ', '') || 'Auto checkout (lupa absen pulang)',
        updated_at = now()
    where a.clock_in_at is not null
      and a.clock_out_at is null
      and a.attendance_date <= v_today_wib;

    get diagnostics v_updated = row_count;
    return v_updated;
end;
$$;

select cron.unschedule('auto-checkout-wib')
where exists (
    select 1 from cron.job where jobname = 'auto-checkout-wib'
);

select cron.schedule(
    'auto-checkout-wib',
    '55 16 * * *',
    $$select public.auto_checkout_forgotten();$$
);
