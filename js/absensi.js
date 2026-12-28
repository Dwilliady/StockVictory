/* =====================================================
   KIOSK ABSENSI KARYAWAN (TANPA LOGIN)
   Geo-Lock + Active Liveness (Kedip & Tengok) +
   Face Recognition via Supabase RPC
===================================================== */

let kioskSettings = null;
let kioskEmployees = [];
let kioskGeo = null;
let kioskStream = null;
let kioskLoopTimer = null;
let kioskRunning = false;
let kioskSubmitting = false;
let kioskActionType = null; // "IN" | "OUT"
let kioskChallengeSteps = [];
let kioskChallengeIndex = 0;
let kioskBlinkState = "open"; // "open" -> "closed" -> "open"
let kioskEarSamples = [];
let kioskBaselineEar = null;
let kioskClockInterval = null;

function kioskEscapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function showKioskAlert(message, type = "danger") {
    const el = document.getElementById("kioskAlert");
    if (!el) return;
    if (!message) {
        el.className = "alert alert-danger d-none";
        el.textContent = "";
        return;
    }
    el.className = `alert alert-${type}`;
    el.textContent = message;
}

function formatWibTime(isoString) {
    if (!isoString) return "-";
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return "-";
    return d.toLocaleTimeString("id-ID", {
        timeZone: "Asia/Jakarta",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false
    });
}

function startKioskClock() {
    if (kioskClockInterval) clearInterval(kioskClockInterval);

    const update = () => {
        const now = new Date();
        const clockEl = document.getElementById("liveClockWib");
        const dateEl = document.getElementById("liveDateWib");
        if (clockEl) {
            clockEl.textContent = now.toLocaleTimeString("id-ID", {
                timeZone: "Asia/Jakarta",
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
                hour12: false
            });
        }
        if (dateEl) {
            dateEl.textContent =
                now.toLocaleDateString("id-ID", {
                    timeZone: "Asia/Jakarta",
                    weekday: "long",
                    day: "2-digit",
                    month: "short",
                    year: "numeric"
                }) + " WIB";
        }
    };

    update();
    kioskClockInterval = setInterval(update, 1000);
}

async function loadKioskInit() {
    showKioskAlert("");
    const select = document.getElementById("employeeSelect");
    if (select) {
        select.innerHTML = `<option value="">-- Memuat daftar karyawan --</option>`;
    }

    const { data, error } = await supabaseClient.rpc("get_attendance_kiosk_init");

    if (error) {
        console.error("get_attendance_kiosk_init error:", error);
        const msg = String(error.message || "");
        if (error.code === "PGRST202" || error.code === "42883" || msg.includes("get_attendance_kiosk_init")) {
            showKioskAlert(
                "Fungsi absensi belum aktif di Supabase. Jalankan file supabase/attendance.sql di SQL Editor terlebih dahulu."
            );
        } else {
            showKioskAlert(`Gagal memuat data absensi: ${msg}`);
        }
        kioskSettings = null;
        kioskEmployees = [];
        updateActionButtons();
        return;
    }

    kioskSettings = data?.settings || null;
    kioskEmployees = Array.isArray(data?.employees) ? data.employees : [];

    const officeEl = document.getElementById("officeNameLabel");
    if (officeEl) {
        officeEl.textContent = kioskSettings?.office_name || "Victory Solo";
    }

    renderEmployeeOptions();
    renderGeoStatus();
    updateActionButtons();
}

function renderEmployeeOptions() {
    const select = document.getElementById("employeeSelect");
    if (!select) return;

    const prevValue = select.value;

    if (kioskEmployees.length === 0) {
        select.innerHTML = `<option value="">-- Belum ada karyawan aktif --</option>`;
        return;
    }

    const options = [`<option value="">-- Pilih nama karyawan --</option>`];

    kioskEmployees.forEach((emp) => {
        let tag = "";
        if (!emp.has_face) {
            tag = " [Wajah belum terdaftar]";
        } else if (emp.clock_in_at && emp.clock_out_at) {
            tag = " [Selesai]";
        } else if (emp.clock_in_at) {
            tag = " [Sudah Masuk]";
        }

        options.push(
            `<option value="${kioskEscapeHtml(emp.id)}">${kioskEscapeHtml(emp.employee_code)} - ${kioskEscapeHtml(emp.full_name)}${tag}</option>`
        );
    });

    select.innerHTML = options.join("");
    if (prevValue && kioskEmployees.some((e) => String(e.id) === String(prevValue))) {
        select.value = prevValue;
    }
    onEmployeeChange();
}

function getSelectedEmployee() {
    const select = document.getElementById("employeeSelect");
    const id = select ? select.value : "";
    if (!id) return null;
    return kioskEmployees.find((e) => String(e.id) === String(id)) || null;
}

function onEmployeeChange() {
    const info = document.getElementById("employeeTodayInfo");
    const emp = getSelectedEmployee();

    if (!info) return;

    if (!emp) {
        info.classList.add("d-none");
        info.innerHTML = "";
        updateActionButtons();
        return;
    }

    const parts = [];
    if (emp.position) {
        parts.push(`<span><strong>Jabatan:</strong> ${kioskEscapeHtml(emp.position)}</span>`);
    }

    if (!emp.has_face) {
        parts.push(`<span class="text-danger"><i class="bi bi-exclamation-triangle me-1"></i>Wajah belum didaftarkan oleh admin.</span>`);
    } else if (emp.clock_in_at && emp.clock_out_at) {
        parts.push(
            `<span class="text-success"><i class="bi bi-check2-all me-1"></i>Masuk ${formatWibTime(emp.clock_in_at)} | Pulang ${formatWibTime(emp.clock_out_at)} (${kioskEscapeHtml(emp.status || "HADIR")})</span>`
        );
    } else if (emp.clock_in_at) {
        parts.push(
            `<span class="text-primary"><i class="bi bi-clock me-1"></i>Sudah masuk jam ${formatWibTime(emp.clock_in_at)} (${kioskEscapeHtml(emp.status || "HADIR")})</span>`
        );
    } else {
        parts.push(`<span class="text-muted">Belum absen masuk hari ini.</span>`);
    }

    info.innerHTML = parts.join(" &bull; ");
    info.classList.remove("d-none");
    updateActionButtons();
}

/* =====================================================
   GEO-LOCK
===================================================== */

function requestGeolocation() {
    const badge = document.getElementById("geoStatusBadge");
    const detail = document.getElementById("geoDetailText");

    if (!navigator.geolocation) {
        kioskGeo = null;
        if (badge) {
            badge.className = "geo-status-pill bg-danger-subtle text-danger mb-1";
            badge.innerHTML = `<i class="bi bi-x-circle"></i> Browser tidak mendukung GPS`;
        }
        updateActionButtons();
        return;
    }

    if (badge) {
        badge.className = "geo-status-pill bg-secondary-subtle text-secondary mb-1";
        badge.innerHTML = `<i class="bi bi-hourglass-split"></i> Mengambil lokasi GPS...`;
    }
    if (detail) {
        detail.textContent = "Mohon tunggu, sedang mengunci koordinat akurat...";
    }

    navigator.geolocation.getCurrentPosition(
        (pos) => {
            kioskGeo = {
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
                accuracy: pos.coords.accuracy
            };
            renderGeoStatus();
            updateActionButtons();
        },
        (err) => {
            console.warn("Geolocation error:", err);
            kioskGeo = null;
            if (badge) {
                badge.className = "geo-status-pill bg-danger-subtle text-danger mb-1";
                badge.innerHTML = `<i class="bi bi-geo-alt-fill"></i> Gagal membaca lokasi GPS`;
            }
            if (detail) {
                let reason = "Pastikan izin lokasi diaktifkan di browser.";
                if (err.code === 1) reason = "Izin lokasi ditolak. Aktifkan izin lokasi untuk situs ini lalu klik Cek GPS.";
                if (err.code === 2) reason = "Sinyal lokasi tidak tersedia. Coba pindah ke dekat jendela/area terbuka.";
                if (err.code === 3) reason = "Waktu tunggu GPS habis. Klik Cek GPS untuk mencoba lagi.";
                detail.textContent = reason;
            }
            updateActionButtons();
        },
        {
            enableHighAccuracy: true,
            timeout: 15000,
            maximumAge: 0
        }
    );
}

function isGeoValid() {
    if (!kioskSettings || kioskSettings.office_lat === null || kioskSettings.office_lng === null) {
        return { ok: false, reason: "Lokasi kantor belum diatur oleh admin." };
    }
    if (!kioskGeo) {
        return { ok: false, reason: "Lokasi GPS belum didapat." };
    }

    const maxAcc = Number(kioskSettings.max_accuracy_meters || 150);
    const radius = Number(kioskSettings.radius_meters || 100);
    const distance = haversineMeters(
        kioskGeo.lat,
        kioskGeo.lng,
        Number(kioskSettings.office_lat),
        Number(kioskSettings.office_lng)
    );

    if (kioskGeo.accuracy > maxAcc) {
        return {
            ok: false,
            distance,
            reason: `Akurasi GPS terlalu rendah (±${Math.round(kioskGeo.accuracy)} m, maks ${maxAcc} m).`
        };
    }

    if (distance > radius) {
        return {
            ok: false,
            distance,
            reason: `Di luar area kantor (${Math.round(distance)} m dari kantor, maks ${radius} m).`
        };
    }

    return { ok: true, distance };
}

function renderGeoStatus() {
    const badge = document.getElementById("geoStatusBadge");
    const detail = document.getElementById("geoDetailText");
    if (!badge || !detail) return;

    if (!kioskSettings || kioskSettings.office_lat === null || kioskSettings.office_lng === null) {
        badge.className = "geo-status-pill bg-warning-subtle text-warning-emphasis mb-1";
        badge.innerHTML = `<i class="bi bi-exclamation-triangle"></i> Lokasi kantor belum diatur`;
        detail.textContent = "Minta admin mengatur koordinat kantor di menu Absensi Karyawan.";
        return;
    }

    if (!kioskGeo) {
        return;
    }

    const check = isGeoValid();
    if (check.ok) {
        badge.className = "geo-status-pill bg-success-subtle text-success mb-1";
        badge.innerHTML = `<i class="bi bi-check-circle-fill"></i> Di Dalam Area Kantor (${Math.round(check.distance)} m)`;
        detail.textContent =
            `Radius izin: ${kioskSettings.radius_meters} m • Akurasi GPS: ±${Math.round(kioskGeo.accuracy)} m`;
    } else {
        badge.className = "geo-status-pill bg-danger-subtle text-danger mb-1";
        badge.innerHTML = `<i class="bi bi-x-circle-fill"></i> Tidak Memenuhi Geo-Lock`;
        detail.textContent = `${check.reason} (Akurasi GPS: ±${Math.round(kioskGeo.accuracy)} m)`;
    }
}

function updateActionButtons() {
    const btnIn = document.getElementById("btnStartClockIn");
    const btnOut = document.getElementById("btnStartClockOut");
    if (!btnIn || !btnOut) return;

    const emp = getSelectedEmployee();
    const geoOk = isGeoValid().ok;
    const busy = kioskRunning || kioskSubmitting;

    btnIn.disabled = busy || !geoOk || !emp || !emp.has_face || Boolean(emp.clock_in_at);
    btnOut.disabled =
        busy || !geoOk || !emp || !emp.has_face || !emp.clock_in_at || Boolean(emp.clock_out_at);
}

/* =====================================================
   KAMERA, LIVENESS & SUBMIT
===================================================== */

function buildRandomLivenessChallenges() {
    return Math.random() < 0.5
        ? ["TURN_LEFT", "TURN_RIGHT"]
        : ["TURN_RIGHT", "TURN_LEFT"];
}

function getChallengeInstruction(code) {
    switch (code) {
        case "BLINK":
            return "Kedipkan mata Anda 1 kali";
        case "TURN_LEFT":
            return "Tengok kepala ke KIRI sedikit";
        case "TURN_RIGHT":
            return "Tengok kepala ke KANAN sedikit";
        default:
            return "Hadap lurus ke kamera";
    }
}

function setOverlayBanner(text) {
    const banner = document.getElementById("cameraOverlayBanner");
    if (!banner) return;
    if (!text) {
        banner.classList.add("d-none");
        return;
    }
    banner.textContent = text;
    banner.classList.remove("d-none");
}

function updateLivenessProgress(percent, label) {
    const wrap = document.getElementById("livenessProgressWrap");
    const bar = document.getElementById("livenessProgressBar");
    const lbl = document.getElementById("livenessStepLabel");
    const pct = document.getElementById("livenessPercentLabel");
    if (wrap) wrap.classList.remove("d-none");
    if (bar) bar.style.width = `${percent}%`;
    if (lbl && label) lbl.textContent = label;
    if (pct) pct.textContent = `${percent}%`;
}

function stopKioskCamera() {
    kioskRunning = false;
    if (kioskLoopTimer) {
        clearTimeout(kioskLoopTimer);
        kioskLoopTimer = null;
    }
    if (kioskStream) {
        kioskStream.getTracks().forEach((t) => t.stop());
        kioskStream = null;
    }

    const video = document.getElementById("kioskVideo");
    const oval = document.getElementById("faceGuideOval");
    const placeholder = document.getElementById("cameraPlaceholder");
    const btnCancel = document.getElementById("btnCancelCamera");
    const wrap = document.getElementById("livenessProgressWrap");

    if (video) {
        video.srcObject = null;
        video.classList.add("d-none");
    }
    if (oval) {
        oval.classList.add("d-none");
        oval.classList.remove("ok", "warn");
    }
    if (placeholder) placeholder.classList.remove("d-none");
    if (btnCancel) btnCancel.classList.add("d-none");
    if (wrap) wrap.classList.add("d-none");
    setOverlayBanner("");
    updateActionButtons();
}

async function startVerification(type) {
    showKioskAlert("");
    const emp = getSelectedEmployee();
    if (!emp) {
        showKioskAlert("Pilih nama karyawan terlebih dahulu.", "warning");
        return;
    }
    if (!emp.has_face) {
        showKioskAlert("Wajah karyawan belum didaftarkan oleh admin.", "warning");
        return;
    }
    const geoCheck = isGeoValid();
    if (!geoCheck.ok) {
        showKioskAlert(geoCheck.reason, "warning");
        return;
    }

    kioskActionType = type;
    kioskRunning = true;
    kioskChallengeSteps = buildRandomLivenessChallenges();
    kioskChallengeIndex = 0;
    kioskBlinkState = "open";
    kioskEarSamples = [];
kioskBaselineEar = null;
    updateActionButtons();

    const modelText = document.getElementById("modelStatusText");
    const btnCancel = document.getElementById("btnCancelCamera");
    if (btnCancel) btnCancel.classList.remove("d-none");

    try {
        await loadFaceModels((status) => {
            if (modelText) modelText.textContent = status;
        });

        kioskStream = await navigator.mediaDevices.getUserMedia({
            video: {
                facingMode: "user",
                width: { ideal: 640 },
                height: { ideal: 480 }
            },
            audio: false
        });

        const video = document.getElementById("kioskVideo");
        const oval = document.getElementById("faceGuideOval");
        const placeholder = document.getElementById("cameraPlaceholder");

        video.srcObject = kioskStream;
        await video.play();

        video.classList.remove("d-none");
        if (oval) oval.classList.remove("d-none");
        if (placeholder) placeholder.classList.add("d-none");
        if (modelText) modelText.textContent = "";

        updateLivenessProgress(
            10,
            `Langkah 1/${kioskChallengeSteps.length}: ${getChallengeInstruction(kioskChallengeSteps[0])}`
        );
        setOverlayBanner(getChallengeInstruction(kioskChallengeSteps[0]));

        runVerificationLoop();
    } catch (err) {
        console.error("startVerification error:", err);
        stopKioskCamera();
        if (modelText) modelText.textContent = "";
        showKioskAlert(`Tidak dapat memulai verifikasi wajah: ${err.message || err}`);
    }
}

async function runVerificationLoop() {
    if (!kioskRunning || kioskSubmitting) return;

    const video = document.getElementById("kioskVideo");
    const oval = document.getElementById("faceGuideOval");
    if (!video || video.readyState < 2) {
        kioskLoopTimer = setTimeout(runVerificationLoop, 200);
        return;
    }

    try {
        const detection = await detectSingleFaceWithDescriptor(video, 224);

        if (!detection) {
            if (oval) {
                oval.classList.remove("ok");
                oval.classList.add("warn");
            }
            setOverlayBanner("Posisikan wajah di dalam lingkaran");
            kioskLoopTimer = setTimeout(runVerificationLoop, 220);
            return;
        }

        if (oval) {
            oval.classList.remove("warn");
            oval.classList.add("ok");
        }

        const step = kioskChallengeSteps[kioskChallengeIndex];

        if (step === "BLINK") {
            const ear = getAverageEAR(detection.landmarks);

            // Kumpulkan 5 frame awal untuk kalibrasi ukuran mata terbuka tiap orang
            if (kioskBaselineEar === null) {
                kioskEarSamples.push(ear);
                setOverlayBanner("Tahan sebentar, kalibrasi mata...");
                if (kioskEarSamples.length >= 5) {
                    const sum = kioskEarSamples.reduce((a, b) => a + b, 0);
                    kioskBaselineEar = sum / kioskEarSamples.length;
                }
                kioskLoopTimer = setTimeout(runVerificationLoop, 60);
                return;
            }

            const closeThreshold = Math.max(0.18, kioskBaselineEar * 0.80);
            const openThreshold = kioskBaselineEar * 0.90;

            if (kioskBlinkState === "open" && ear < closeThreshold) {
                kioskBlinkState = "closed";
            setOverlayBanner("Bagus! Sekarang buka mata Anda");
    } else if (kioskBlinkState === "closed" && ear > openThreshold) {
        kioskBlinkState = "open";
        kioskChallengeIndex += 1;
    } else if (kioskBlinkState === "open") {
        setOverlayBanner("Tutup mata ±1 detik lalu buka");
    }
        } else if (step === "TURN_LEFT" || step === "TURN_RIGHT") {
            const yaw = getHeadYawRatio(detection.landmarks);
            /* Video di-mirror CSS scaleX(-1):
               Saat user tengok kiri layar, noseTip bergerak ke kanan frame mentah (yaw > 0.08).
               Saat user tengok kanan layar, noseTip bergerak ke kiri frame mentah (yaw < -0.08). */
            if (step === "TURN_LEFT" && yaw > 0.060) {
                kioskChallengeIndex += 1;
            } else if (step === "TURN_RIGHT" && yaw < -0.060) {
                kioskChallengeIndex += 1;
            }
        }

        if (kioskChallengeIndex < kioskChallengeSteps.length) {
            const pct = Math.round(15 + (kioskChallengeIndex / kioskChallengeSteps.length) * 65);
            const nextStep = kioskChallengeSteps[kioskChallengeIndex];
            const instr = getChallengeInstruction(nextStep);
            updateLivenessProgress(
                pct,
                `Langkah ${kioskChallengeIndex + 1}/${kioskChallengeSteps.length}: ${instr}`
            );
            setOverlayBanner(instr);
            const delayMs = kioskChallengeSteps[kioskChallengeIndex] === "BLINK" ? 60 : 140;
            kioskLoopTimer = setTimeout(runVerificationLoop, delayMs);
            return;
        }

        // Liveness lulus! Ambil foto selfie & kirim descriptor ke server RPC
        updateLivenessProgress(90, "Liveness lulus! Memverifikasi wajah di server...");
        setOverlayBanner("Menyimpan absensi, tahan posisi sebentar...");

        await submitVerifiedAttendance(video, Array.from(detection.descriptor));
    } catch (err) {
        console.error("Verification loop error:", err);
        kioskLoopTimer = setTimeout(runVerificationLoop, 300);
    }
}

async function submitVerifiedAttendance(videoEl, descriptorArray) {
    if (kioskSubmitting) return;
    kioskSubmitting = true;

    const emp = getSelectedEmployee();
    let photoPath = null;

    try {
        // 1. Kompres & upload foto bukti selfie ke bucket private folder kiosk/*
        const blob = await compressMediaToJpegBlob(videoEl, 640, 0.72);
        const todayStr = formatLocalDateISO();
        const fileName = `${todayStr}/emp_${emp.id}_${kioskActionType}_${Date.now()}.jpg`;
        photoPath = `kiosk/${fileName}`;

        const { error: uploadErr } = await supabaseClient.storage
            .from("attendance-photos")
            .upload(photoPath, blob, {
                contentType: "image/jpeg",
                upsert: false
            });

        if (uploadErr) {
            console.warn("Upload selfie warning:", uploadErr);
            photoPath = null;
        }

        // 2. Kirim ke RPC server untuk validasi geo-lock + kemiripan wajah + simpan
        const { data, error } = await supabaseClient.rpc("submit_kiosk_attendance", {
            p_employee_id: Number(emp.id),
            p_type: kioskActionType,
            p_lat: kioskGeo.lat,
            p_lng: kioskGeo.lng,
            p_accuracy: kioskGeo.accuracy,
            p_descriptor: descriptorArray,
            p_liveness_passed: true,
            p_photo_path: photoPath
        });

        if (error) {
            throw error;
        }

        updateLivenessProgress(100, "Selesai!");
        stopKioskCamera();
        showResultModal(data);
        await loadKioskInit();
    } catch (err) {
        console.error("submitVerifiedAttendance error:", err);
        stopKioskCamera();
        showKioskAlert(err.message || "Gagal menyimpan absensi.");
    } finally {
        kioskSubmitting = false;
        updateActionButtons();
    }
}

function showResultModal(data) {
    const body = document.getElementById("attendanceResultBody");
    if (body && data) {
        const labelType = data.type === "OUT" ? "Absen Pulang" : "Absen Masuk";
        const badgeClass = data.status === "TELAT" ? "bg-warning text-dark" : "bg-success";
        body.innerHTML = `
            <div class="text-center mb-3">
                <div class="fs-5 fw-bold">${kioskEscapeHtml(data.employee_name)}</div>
                <span class="badge ${badgeClass} mt-1">${kioskEscapeHtml(labelType)} &bull; ${kioskEscapeHtml(data.status)}</span>
            </div>
            <table class="table table-sm mb-0">
                <tr>
                    <th class="text-muted">Tanggal</th>
                    <td class="text-end">${kioskEscapeHtml(data.attendance_date)}</td>
                </tr>
                <tr>
                    <th class="text-muted">Waktu (WIB)</th>
                    <td class="text-end fw-semibold">${kioskEscapeHtml(data.time_wib)}</td>
                </tr>
                <tr>
                    <th class="text-muted">Jarak dari Kantor</th>
                    <td class="text-end">${kioskEscapeHtml(data.distance_m)} m</td>
                </tr>
                <tr>
                    <th class="text-muted">Skor Jarak Wajah</th>
                    <td class="text-end">${kioskEscapeHtml(data.face_distance)}</td>
                </tr>
            </table>
        `;
    }

    const modalEl = document.getElementById("attendanceResultModal");
    if (modalEl && typeof bootstrap !== "undefined") {
        const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
        modal.show();
    }
}

document.addEventListener("DOMContentLoaded", () => {
    startKioskClock();
    loadKioskInit();
    requestGeolocation();

    document.getElementById("btnReloadKiosk")?.addEventListener("click", loadKioskInit);
    document.getElementById("btnRefreshGeo")?.addEventListener("click", requestGeolocation);
    document.getElementById("employeeSelect")?.addEventListener("change", onEmployeeChange);
    document.getElementById("btnStartClockIn")?.addEventListener("click", () => startVerification("IN"));
    document.getElementById("btnStartClockOut")?.addEventListener("click", () => startVerification("OUT"));
    document.getElementById("btnCancelCamera")?.addEventListener("click", stopKioskCamera);
});
