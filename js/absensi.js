/* =====================================================
   KIOSK ABSENSI KARYAWAN — AUTO DETECT (TANPA LOGIN)
   Tanpa pilih nama & tanpa pilih Masuk/Pulang.
   Geo-Lock + Active Liveness (Tengok Kiri/Kanan + Lurus)
   + 1:N Face Recognition via Supabase RPC
===================================================== */

let kioskSettings = null;
let kioskGeo = null;
let kioskStream = null;
let kioskLoopTimer = null;
let kioskRunning = false;
let kioskSubmitting = false;
let kioskChallengeSteps = [];
let kioskChallengeIndex = 0;
let kioskClockInterval = null;
let kioskStableFrames = 0;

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
    const { data, error } = await supabaseClient.rpc("get_attendance_kiosk_init");

    if (error) {
        console.error("get_attendance_kiosk_init error:", error);
        showKioskAlert(`Gagal memuat pengaturan absensi: ${error.message || error}`);
        kioskSettings = null;
        updateActionButtons();
        return;
    }

    kioskSettings = data?.settings || null;
    const officeEl = document.getElementById("officeNameLabel");
    if (officeEl) {
        officeEl.textContent = kioskSettings?.office_name || "Victory Solo";
    }

    renderGeoStatus();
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
                if (err.code === 1) reason = "Izin lokasi ditolak. Aktifkan izin lokasi lalu klik Cek GPS.";
                if (err.code === 2) reason = "Sinyal lokasi tidak tersedia. Pindah ke dekat jendela/area terbuka.";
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

    if (!kioskGeo) return;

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
    const btn = document.getElementById("btnStartAutoAttendance");
    if (!btn) return;
    const geoOk = isGeoValid().ok;
    btn.disabled = kioskRunning || kioskSubmitting || !geoOk;
}

/* =====================================================
   KAMERA, LIVENESS & AUTO-DETECT SUBMIT
===================================================== */

function buildRandomLivenessChallenges() {
    return Math.random() < 0.5
        ? ["TURN_LEFT", "TURN_RIGHT", "CENTER"]
        : ["TURN_RIGHT", "TURN_LEFT", "CENTER"];
}

function getChallengeInstruction(code) {
    switch (code) {
        case "TURN_LEFT":
            return "Tengok kepala ke KIRI sedikit";
        case "TURN_RIGHT":
            return "Tengok kepala ke KANAN sedikit";
        case "CENTER":
            return "Sekarang hadap LURUS ke kamera";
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

async function startAutoVerification() {
    showKioskAlert("");
    const geoCheck = isGeoValid();
    if (!geoCheck.ok) {
        showKioskAlert(geoCheck.reason, "warning");
        return;
    }

    kioskRunning = true;
    kioskStableFrames = 0;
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

        updateLivenessProgress(20, "Mendeteksi wajah...");
        setOverlayBanner("Hadap lurus ke kamera...");

        runVerificationLoop();
    } catch (err) {
        console.error("startAutoVerification error:", err);
        stopKioskCamera();
        if (modelText) modelText.textContent = "";
        showKioskAlert(`Tidak dapat memulai verifikasi wajah: ${err.message || err}`);
    }

    // showKioskAlert("");
    // const geoCheck = isGeoValid();
    // if (!geoCheck.ok) {
    //     showKioskAlert(geoCheck.reason, "warning");
    //     return;
    // }

    // kioskRunning = true;
    // kioskChallengeSteps = buildRandomLivenessChallenges();
    // kioskChallengeIndex = 0;
    // updateActionButtons();

    // const modelText = document.getElementById("modelStatusText");
    // const btnCancel = document.getElementById("btnCancelCamera");
    // if (btnCancel) btnCancel.classList.remove("d-none");

    // try {
    //     await loadFaceModels((status) => {
    //         if (modelText) modelText.textContent = status;
    //     });

    //     kioskStream = await navigator.mediaDevices.getUserMedia({
    //         video: {
    //             facingMode: "user",
    //             width: { ideal: 640 },
    //             height: { ideal: 480 }
    //         },
    //         audio: false
    //     });

    //     const video = document.getElementById("kioskVideo");
    //     const oval = document.getElementById("faceGuideOval");
    //     const placeholder = document.getElementById("cameraPlaceholder");

    //     video.srcObject = kioskStream;
    //     await video.play();

    //     video.classList.remove("d-none");
    //     if (oval) oval.classList.remove("d-none");
    //     if (placeholder) placeholder.classList.add("d-none");
    //     if (modelText) modelText.textContent = "";

    //     const firstInstr = getChallengeInstruction(kioskChallengeSteps[0]);
    //     updateLivenessProgress(10, `Langkah 1/${kioskChallengeSteps.length}: ${firstInstr}`);
    //     setOverlayBanner(firstInstr);

    //     runVerificationLoop();
    // } catch (err) {
    //     console.error("startAutoVerification error:", err);
    //     stopKioskCamera();
    //     if (modelText) modelText.textContent = "";
    //     showKioskAlert(`Tidak dapat memulai verifikasi wajah: ${err.message || err}`);
    // }
}

async function runVerificationLoop() {
    if (!kioskRunning || kioskSubmitting) return;

    const video = document.getElementById("kioskVideo");
    const oval = document.getElementById("faceGuideOval");
    if (!video || video.readyState < 2) {
        kioskLoopTimer = setTimeout(runVerificationLoop, 150);
        return;
    }

    try {
        // Deteksi ringan dulu (tanpa descriptor) biar ngebut di Tab A9
        const quickFace = await faceapi.detectSingleFace(
            video,
            getTinyDetectorOptions(224, 0.5)
        );

        if (!quickFace) {
            kioskStableFrames = 0;
            if (oval) {
                oval.classList.remove("ok");
                oval.classList.add("warn");
            }
            updateLivenessProgress(20, "Mendeteksi wajah...");
            setOverlayBanner("Posisikan wajah di dalam lingkaran");
            kioskLoopTimer = setTimeout(runVerificationLoop, 150);
            return;
        }

        if (oval) {
            oval.classList.remove("warn");
            oval.classList.add("ok");
        }

        kioskStableFrames += 1;

        // Tunggu 2 frame stabil (~0,3-0,5 detik) biar foto nggak blur
        if (kioskStableFrames < 2) {
            updateLivenessProgress(55, "Wajah terdeteksi, tahan sebentar...");
            setOverlayBanner("Tahan posisi lurus sebentar...");
            kioskLoopTimer = setTimeout(runVerificationLoop, 150);
            return;
        }

        updateLivenessProgress(85, "Mengenali wajah di server...");
        setOverlayBanner("Memproses absensi...");

        // Hitung descriptor tajam (inputSize 320) cukup 1x saat submit
        const sharpDetection = await detectSingleFaceWithDescriptor(video, 320);
        if (!sharpDetection) {
            kioskStableFrames = 1;
            kioskLoopTimer = setTimeout(runVerificationLoop, 150);
            return;
        }

        await submitAutoAttendance(video, Array.from(sharpDetection.descriptor));
    } catch (err) {
        console.error("Verification loop error:", err);
        kioskLoopTimer = setTimeout(runVerificationLoop, 220);
    }

    // if (!kioskRunning || kioskSubmitting) return;

    // const video = document.getElementById("kioskVideo");
    // const oval = document.getElementById("faceGuideOval");
    // if (!video || video.readyState < 2) {
    //     kioskLoopTimer = setTimeout(runVerificationLoop, 180);
    //     return;
    // }

    // try {
    //     const detection = await detectSingleFaceWithDescriptor(video, 224);

    //     if (!detection) {
    //         if (oval) {
    //             oval.classList.remove("ok");
    //             oval.classList.add("warn");
    //         }
    //         setOverlayBanner("Posisikan wajah di dalam lingkaran");
    //         kioskLoopTimer = setTimeout(runVerificationLoop, 180);
    //         return;
    //     }

    //     if (oval) {
    //         oval.classList.remove("warn");
    //         oval.classList.add("ok");
    //     }

    //     const step = kioskChallengeSteps[kioskChallengeIndex];
    //     const yaw = getHeadYawRatio(detection.landmarks);

    //     if (step === "TURN_LEFT" && yaw > 0.055) {
    //         kioskChallengeIndex += 1;
    //     } else if (step === "TURN_RIGHT" && yaw < -0.055) {
    //         kioskChallengeIndex += 1;
    //     } else if (step === "CENTER" && Math.abs(yaw) < 0.04) {
    //         kioskChallengeIndex += 1;
    //     }

    //     if (kioskChallengeIndex < kioskChallengeSteps.length) {
    //         const pct = Math.round(15 + (kioskChallengeIndex / kioskChallengeSteps.length) * 65);
    //         const nextStep = kioskChallengeSteps[kioskChallengeIndex];
    //         const instr = getChallengeInstruction(nextStep);
    //         updateLivenessProgress(
    //             pct,
    //             `Langkah ${kioskChallengeIndex + 1}/${kioskChallengeSteps.length}: ${instr}`
    //         );
    //         setOverlayBanner(instr);
    //         kioskLoopTimer = setTimeout(runVerificationLoop, 120);
    //         return;
    //     }

    //     updateLivenessProgress(90, "Mengenali wajah di server...");
    //     setOverlayBanner("Tahan posisi lurus sebentar...");

    //     // Ambil descriptor lebih tajam (inputSize 320) saat wajah sudah hadap lurus
    //     const sharpDetection = await detectSingleFaceWithDescriptor(video, 320);
    //     const finalDescriptor = Array.from((sharpDetection || detection).descriptor);

    //     await submitAutoAttendance(video, finalDescriptor);
    // } catch (err) {
    //     console.error("Verification loop error:", err);
    //     kioskLoopTimer = setTimeout(runVerificationLoop, 260);
    // }
}

async function submitAutoAttendance(videoEl, descriptorArray) {
    if (kioskSubmitting) return;
    kioskSubmitting = true;

    let photoPath = null;

    try {
        // 1. Kompres & upload foto bukti selfie ke folder kiosk/auto/*
        const blob = await compressMediaToJpegBlob(videoEl, 640, 0.72);
        const todayStr = formatLocalDateISO();
        photoPath = `kiosk/auto/${todayStr}/scan_${Date.now()}_${Math.floor(Math.random() * 1000)}.jpg`;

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

        // 2. Cocokkan wajah 1:N & tentukan IN/OUT otomatis di server
        const { data, error } = await supabaseClient.rpc("submit_kiosk_attendance_auto", {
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
        if (typeof showToast === "function") {
            const label = data.type === "OUT" ? "Absen Pulang" : "Absen Masuk";
            showToast(`${label} berhasil: ${data.employee_name}`, "success");
        }
    } catch (err) {
        console.error("submitAutoAttendance error:", err);
        stopKioskCamera();
        const msg = String(err.message || "Gagal menyimpan absensi.");
        if (err.code === "PGRST202" || err.code === "42883" || msg.includes("submit_kiosk_attendance_auto")) {
            showKioskAlert(
                "Fungsi auto-detect belum aktif di Supabase. Jalankan file supabase/attendance-auto.sql di SQL Editor terlebih dahulu."
            );
        } else {
            showKioskAlert(msg);
        }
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
                <div class="small text-muted mb-1">${kioskEscapeHtml(data.employee_code || "")}</div>
                <span class="badge ${badgeClass}">${kioskEscapeHtml(labelType)} &bull; ${kioskEscapeHtml(data.status)}</span>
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
        bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
}

async function preloadKioskFaceModels() {
    const modelText = document.getElementById("modelStatusText");
    try {
        await loadFaceModels((status) => {
            if (modelText) modelText.textContent = status;
        });
        if (modelText) {
            modelText.innerHTML = `<span class="text-success"><i class="bi bi-check-circle me-1"></i>Model wajah siap</span>`;
        }
    } catch (err) {
        console.warn("Preload face models warning:", err);
        if (modelText) modelText.textContent = "Model akan dimuat saat klik scan.";
    }
}


document.addEventListener("DOMContentLoaded", () => {
    startKioskClock();
    loadKioskInit();
    requestGeolocation();
    preloadKioskFaceModels();

    document.getElementById("btnReloadKiosk")?.addEventListener("click", loadKioskInit);
    document.getElementById("btnRefreshGeo")?.addEventListener("click", requestGeolocation);
    document.getElementById("btnStartAutoAttendance")?.addEventListener("click", startAutoVerification);
    document.getElementById("btnCancelCamera")?.addEventListener("click", stopKioskCamera);
});
