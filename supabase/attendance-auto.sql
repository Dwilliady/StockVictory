-- =====================================================================
-- StockVictory — Auto-Detect Absensi (Tanpa Pilih Nama & Tanpa Pilih IN/OUT)
-- Jalankan sekali di: Supabase Dashboard -> SQL Editor -> New query
-- =====================================================================

create or replace function public.submit_kiosk_attendance_auto(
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
    v_now timestamptz := now();
    v_local_ts timestamp := v_now at time zone 'Asia/Jakarta';
    v_today date := v_local_ts::date;
    v_local_time time := v_local_ts::time;
    v_settings public.attendance_settings%rowtype;
    v_distance_m double precision;
    v_best_id bigint;
    v_best_code text;
    v_best_name text;
    v_best_dist double precision;
    v_second_dist double precision;
    v_existing public.attendances%rowtype;
    v_type text;
    v_status text;
    v_late_cutoff time;
begin
    if not coalesce(p_liveness_passed, false) then
        raise exception 'Verifikasi liveness wajah belum lulus.';
    end if;

    if p_lat is null or p_lng is null then
        raise exception 'Koordinat GPS tidak ditemukan.';
    end if;

    if p_descriptor is null or array_length(p_descriptor, 1) <> 128 then
        raise exception 'Data wajah tidak valid.';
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

    -- Cari 2 karyawan aktif dengan jarak wajah paling dekat (1:N di server)
    with ranked as (
        select
            e.id,
            e.employee_code,
            e.full_name,
            public.face_euclidean_distance(p_descriptor, e.face_descriptor) as dist
        from public.employees e
        where e.is_active = true
          and e.face_descriptor is not null
          and array_length(e.face_descriptor, 1) = 128
        order by dist asc
        limit 2
    )
    select
        max(case when rn = 1 then id end),
        max(case when rn = 1 then employee_code end),
        max(case when rn = 1 then full_name end),
        max(case when rn = 1 then dist end),
        max(case when rn = 2 then dist end)
    into v_best_id, v_best_code, v_best_name, v_best_dist, v_second_dist
    from (
        select *, row_number() over (order by dist asc) as rn
        from ranked
    ) t;

    if v_best_id is null or v_best_dist is null then
        raise exception 'Belum ada karyawan aktif dengan foto wajah terdaftar.';
    end if;

    if v_best_dist > v_settings.face_match_threshold then
        raise exception 'Wajah tidak dikenali (jarak terdekat %, batas %). Pastikan pencahayaan cukup.',
            round(v_best_dist::numeric, 3),
            round(v_settings.face_match_threshold::numeric, 3);
    end if;

    -- Cegah salah orang jika dua wajah sama-sama dekat di bawah batas
    if v_second_dist is not null
       and v_second_dist <= v_settings.face_match_threshold
       and (v_second_dist - v_best_dist) < 0.04 then
        raise exception 'Wajah terlalu mirip dengan lebih dari satu karyawan. Hadap lurus dengan cahaya lebih terang lalu coba lagi.';
    end if;

    -- Tentukan otomatis IN vs OUT dari absensi hari ini
    select * into v_existing
    from public.attendances
    where employee_id = v_best_id
      and attendance_date = v_today
    for update;

    if not found or v_existing.clock_in_at is null then
        v_type := 'IN';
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
            v_best_id,
            v_today,
            v_now,
            p_lat,
            p_lng,
            p_accuracy,
            v_distance_m,
            v_best_dist,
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
    elsif v_existing.clock_out_at is null then
        -- Jeda minimal 5 menit agar tidak tidak sengaja langsung absen pulang
        if v_now < v_existing.clock_in_at + interval '5 minutes' then
            raise exception '% baru saja absen masuk pada % WIB. Tunggu minimal 5 menit untuk absen pulang.',
                v_best_name,
                to_char(v_existing.clock_in_at at time zone 'Asia/Jakarta', 'HH24:MI');
        end if;

        v_type := 'OUT';
        v_status := v_existing.status;

        update public.attendances set
            clock_out_at = v_now,
            clock_out_lat = p_lat,
            clock_out_lng = p_lng,
            clock_out_accuracy = p_accuracy,
            clock_out_distance_m = v_distance_m,
            clock_out_face_distance = v_best_dist,
            clock_out_liveness_passed = true,
            clock_out_photo_path = nullif(btrim(coalesce(p_photo_path, '')), ''),
            updated_at = v_now
        where id = v_existing.id;
    else
        raise exception '% sudah absen masuk dan pulang hari ini.', v_best_name;
    end if;

    return jsonb_build_object(
        'ok', true,
        'type', v_type,
        'employee_id', v_best_id,
        'employee_code', v_best_code,
        'employee_name', v_best_name,
        'attendance_date', v_today,
        'time_wib', to_char(v_local_ts, 'HH24:MI:SS'),
        'status', v_status,
        'distance_m', round(v_distance_m::numeric, 1),
        'face_distance', round(v_best_dist::numeric, 3)
    );
end;
$$;

revoke all on function public.submit_kiosk_attendance_auto(
    double precision, double precision, double precision,
    double precision[], boolean, text
) from public;
grant execute on function public.submit_kiosk_attendance_auto(
    double precision, double precision, double precision,
    double precision[], boolean, text
) to anon, authenticated;
