/* =====================================================
   ADMIN ABSENSI KARYAWAN
   - CRUD karyawan
   - Upload foto wajah & ekstraksi descriptor 128-dim
   - Rekap absensi + lihat foto bukti + export CSV
   - Pengaturan 1 lokasi kantor & jam kerja
===================================================== */

let adminEmployees = [];
let adminRecapRows = [];
let pendingFaceDescriptor = null;
let pendingFaceBlob = null;
let savingAdminEmployee = false;
let savingAdminFace = false;

function showAbsensiAdminAlert(message, type = "danger") {
    const el = document.getElementById("absensiAdminAlert");
    if (!el) return;
    if (!message) {
        el.className = "alert alert-danger d-none";
        el.textContent = "";
        return;
    }
    el.className = `alert alert-${type}`;
    el.textContent = message;
}

function formatAdminTimeWib(isoString) {
    if (!isoString) return "-";
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return "-";
    return d.toLocaleTimeString("id-ID", {
        timeZone: "Asia/Jakarta",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
    });
}

async function initAbsensiAdmin() {
    showAbsensiAdminAlert("");

    const today = formatLocalDateISO();
    const fromEl = document.getElementById("recapDateFrom");
    const toEl = document.getElementById("recapDateTo");
    if (fromEl) fromEl.value = today;
    if (toEl) toEl.value = today;

    bindAbsensiAdminEvents();

    await Promise.all([
        loadAdminEmployees(),
        loadAttendanceSettings()
    ]);
    await loadAttendanceRecap();
}

function bindAbsensiAdminEvents() {
    document.getElementById("btnAddEmployee")?.addEventListener("click", () => openEmployeeModal(null));
    document.getElementById("employeeForm")?.addEventListener("submit", saveAdminEmployee);
    document.getElementById("facePhotoFile")?.addEventListener("change", handleFacePhotoSelected);
    document.getElementById("btnSaveFace")?.addEventListener("click", saveAdminFace);
    document.getElementById("btnResetFace")?.addEventListener("click", resetAdminFace);
    document.getElementById("btnFilterRecap")?.addEventListener("click", loadAttendanceRecap);
    document.getElementById("btnExportRecapCsv")?.addEventListener("click", exportRecapCsv);
    document.getElementById("btnExportSummaryCsv")?.addEventListener("click", exportSummaryCsv);
    document.getElementById("btnSendRecapWa")?.addEventListener("click", sendRecapToWa);
    document.getElementById("btnThisMonthRecap")?.addEventListener("click", setRecapThisMonth);
    document.getElementById("btnOpenManualAttendance")?.addEventListener("click", () => openManualAttendanceModal(null));
    document.getElementById("manualAttendanceForm")?.addEventListener("submit", saveManualAttendance);
    document.getElementById("btnDeleteManualAtt")?.addEventListener("click", deleteManualAttendance);
    document.getElementById("attendanceSettingsForm")?.addEventListener("submit", saveAttendanceSettings);
    document.getElementById("btnUseCurrentLocation")?.addEventListener("click", fillCurrentGpsToSettings);
}

/* =====================================================
   TAB 1: DATA KARYAWAN & UPLOAD FOTO WAJAH
===================================================== */

async function loadAdminEmployees() {
    const tbody = document.getElementById("employeeTableBody");
    const { data, error } = await supabaseClient
        .from("employees")
        .select("id, employee_code, full_name, position, is_active, face_descriptor, face_photo_path, face_updated_at")
        .order("full_name", { ascending: true });

    if (error) {
        console.error("loadAdminEmployees error:", error);
        const msg = String(error.message || "");
        if (error.code === "42P01" || msg.includes("employees")) {
            showAbsensiAdminAlert(
                "Tabel absensi belum dibuat di Supabase. Jalankan file supabase/attendance.sql di SQL Editor terlebih dahulu."
            );
        } else {
            showAbsensiAdminAlert(`Gagal memuat data karyawan: ${msg}`);
        }
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="6" class="text-center text-danger py-4">Gagal memuat data.</td></tr>`;
        }
        return;
    }

    adminEmployees = data || [];
    renderAdminEmployees();
    populateRecapEmployeeFilter();
}

function renderAdminEmployees() {
    const tbody = document.getElementById("employeeTableBody");
    if (!tbody) return;

    if (adminEmployees.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">Belum ada karyawan. Klik <strong>Tambah Karyawan</strong> untuk mulai.</td></tr>`;
        return;
    }

    tbody.innerHTML = adminEmployees
        .map((emp) => {
            const hasFace = Array.isArray(emp.face_descriptor) && emp.face_descriptor.length === 128;
            const faceBadge = hasFace
                ? `<span class="badge bg-success-subtle text-success"><i class="bi bi-check-circle me-1"></i>Terdaftar</span>`
                : `<span class="badge bg-warning-subtle text-warning-emphasis"><i class="bi bi-exclamation-circle me-1"></i>Belum Ada</span>`;

            const statusBadge = emp.is_active
                ? `<span class="badge bg-primary-subtle text-primary">Aktif</span>`
                : `<span class="badge bg-secondary-subtle text-secondary">Nonaktif</span>`;

            return `
                <tr>
                    <td class="fw-semibold">${escapeHtml(emp.employee_code)}</td>
                    <td>${escapeHtml(emp.full_name)}</td>
                    <td>${escapeHtml(emp.position || "-")}</td>
                    <td>${faceBadge}</td>
                    <td>${statusBadge}</td>
                    <td class="text-end">
                        <div class="btn-group btn-group-sm">
                            <button type="button" class="btn btn-outline-primary" onclick="openFaceUploadModal(${emp.id})">
                                <i class="bi bi-person-bounding-box me-1"></i>${hasFace ? "Ganti Wajah" : "Upload Wajah"}
                            </button>
                            <button type="button" class="btn btn-outline-secondary" onclick="openEmployeeModal(${emp.id})" title="Edit">
                                <i class="bi bi-pencil"></i>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        })
        .join("");
}

function openEmployeeModal(empId) {
    const title = document.getElementById("employeeModalTitle");
    const idEl = document.getElementById("empId");
    const codeEl = document.getElementById("empCode");
    const nameEl = document.getElementById("empFullName");
    const posEl = document.getElementById("empPosition");
    const activeEl = document.getElementById("empIsActive");

    if (empId) {
        const emp = adminEmployees.find((e) => e.id === empId);
        if (!emp) return;
        if (title) title.textContent = "Edit Karyawan";
        idEl.value = emp.id;
        codeEl.value = emp.employee_code || "";
        nameEl.value = emp.full_name || "";
        posEl.value = emp.position || "";
        activeEl.checked = Boolean(emp.is_active);
    } else {
        if (title) title.textContent = "Tambah Karyawan";
        idEl.value = "";
        codeEl.value = "";
        nameEl.value = "";
        posEl.value = "";
        activeEl.checked = true;
    }

    const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById("employeeModal"));
    modal.show();
}

async function saveAdminEmployee(event) {
    event.preventDefault();
    if (savingAdminEmployee) return;

    const btn = document.getElementById("btnSaveEmployee");
    const empId = document.getElementById("empId").value.trim();
    const payload = {
        employee_code: document.getElementById("empCode").value.trim().toUpperCase(),
        full_name: document.getElementById("empFullName").value.trim(),
        position: document.getElementById("empPosition").value.trim() || null,
        is_active: document.getElementById("empIsActive").checked,
        updated_at: new Date().toISOString()
    };

    if (!payload.employee_code || !payload.full_name) {
        showToast("Kode dan nama karyawan wajib diisi.");
        return;
    }

    savingAdminEmployee = true;
    if (btn) btn.disabled = true;

    try {
        let error = null;
        if (empId) {
            const res = await supabaseClient
                .from("employees")
                .update(payload)
                .eq("id", Number(empId));
            error = res.error;
        } else {
            const res = await supabaseClient
                .from("employees")
                .insert(payload);
            error = res.error;
        }

        if (error) {
            if (error.code === "23505") {
                showToast(`Kode karyawan ${payload.employee_code} sudah digunakan.`);
            } else {
                showToast(`Gagal menyimpan karyawan: ${error.message}`);
            }
            return;
        }

        bootstrap.Modal.getInstance(document.getElementById("employeeModal"))?.hide();
        await loadAdminEmployees();
    } finally {
        savingAdminEmployee = false;
        if (btn) btn.disabled = false;
    }
}

async function openFaceUploadModal(empId) {
    const emp = adminEmployees.find((e) => e.id === empId);
    if (!emp) return;

    pendingFaceDescriptor = null;
    pendingFaceBlob = null;

    document.getElementById("faceEmpId").value = emp.id;
    document.getElementById("faceEmpNameLabel").textContent = `${emp.employee_code} - ${emp.full_name}`;
    document.getElementById("facePhotoFile").value = "";
    document.getElementById("btnSaveFace").disabled = true;

    const previewImg = document.getElementById("facePreviewImg");
    const emptyEl = document.getElementById("facePreviewEmpty");
    const statusEl = document.getElementById("faceDetectStatus");
    const resetBtn = document.getElementById("btnResetFace");

    statusEl.className = "alert alert-secondary py-2 small mb-0 d-none";
    statusEl.textContent = "";

    const hasFace = Array.isArray(emp.face_descriptor) && emp.face_descriptor.length === 128;
    resetBtn.classList.toggle("d-none", !hasFace);

    if (emp.face_photo_path) {
        const { data } = await supabaseClient.storage
            .from("attendance-photos")
            .createSignedUrl(emp.face_photo_path, 300);

        if (data?.signedUrl) {
            previewImg.src = data.signedUrl;
            previewImg.classList.remove("d-none");
            emptyEl.classList.add("d-none");
        } else {
            previewImg.classList.add("d-none");
            emptyEl.classList.remove("d-none");
        }
    } else {
        previewImg.classList.add("d-none");
        emptyEl.classList.remove("d-none");
    }

    bootstrap.Modal.getOrCreateInstance(document.getElementById("faceUploadModal")).show();
}

async function handleFacePhotoSelected(event) {
    const file = event.target.files?.[0];
    const previewImg = document.getElementById("facePreviewImg");
    const emptyEl = document.getElementById("facePreviewEmpty");
    const statusEl = document.getElementById("faceDetectStatus");
    const saveBtn = document.getElementById("btnSaveFace");

    pendingFaceDescriptor = null;
    pendingFaceBlob = null;
    saveBtn.disabled = true;

    if (!file) return;

    const objectUrl = URL.createObjectURL(file);
    previewImg.src = objectUrl;
    previewImg.classList.remove("d-none");
    emptyEl.classList.add("d-none");

    statusEl.className = "alert alert-info py-2 small mb-0";
    statusEl.textContent = "Memuat model pengenalan wajah...";

    try {
        await new Promise((resolve, reject) => {
            if (previewImg.complete && previewImg.naturalWidth > 0) return resolve();
            previewImg.onload = resolve;
            previewImg.onerror = () => reject(new Error("Gagal membaca file gambar."));
        });

        await loadFaceModels((msg) => {
            statusEl.textContent = msg;
        });

        statusEl.textContent = "Mendeteksi wajah pada foto...";
        const detections = await detectAllFacesInImage(previewImg, 416);

        if (detections.length === 0) {
            statusEl.className = "alert alert-danger py-2 small mb-0";
            statusEl.textContent = "Tidak ada wajah terdeteksi. Gunakan foto yang lebih terang dan menghadap kamera.";
            return;
        }

        if (detections.length > 1) {
            statusEl.className = "alert alert-warning py-2 small mb-0";
            statusEl.textContent = `Terdeteksi ${detections.length} wajah di foto. Harap upload foto dengan 1 wajah saja.`;
            return;
        }

        pendingFaceDescriptor = Array.from(detections[0].descriptor);
        pendingFaceBlob = await compressMediaToJpegBlob(previewImg, 640, 0.8);

        statusEl.className = "alert alert-success py-2 small mb-0";
        statusEl.innerHTML = `<i class="bi bi-check-circle me-1"></i>1 wajah terdeteksi jelas! Klik <strong>Simpan Wajah</strong>.`;
        saveBtn.disabled = false;
    } catch (err) {
        console.error("handleFacePhotoSelected error:", err);
        statusEl.className = "alert alert-danger py-2 small mb-0";
        statusEl.textContent = `Gagal memproses foto: ${err.message || err}`;
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

async function saveAdminFace() {
    if (savingAdminFace || !pendingFaceDescriptor || !pendingFaceBlob) return;

    const empId = Number(document.getElementById("faceEmpId").value);
    const btn = document.getElementById("btnSaveFace");
    const statusEl = document.getElementById("faceDetectStatus");

    savingAdminFace = true;
    btn.disabled = true;

    try {
        const photoPath = `references/emp_${empId}_${Date.now()}.jpg`;
        const { error: uploadErr } = await supabaseClient.storage
            .from("attendance-photos")
            .upload(photoPath, pendingFaceBlob, {
                contentType: "image/jpeg",
                upsert: true
            });

        if (uploadErr) {
            throw uploadErr;
        }

        const { error: updateErr } = await supabaseClient
            .from("employees")
            .update({
                face_descriptor: pendingFaceDescriptor,
                face_photo_path: photoPath,
                face_updated_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
            })
            .eq("id", empId);

        if (updateErr) {
            throw updateErr;
        }

        bootstrap.Modal.getInstance(document.getElementById("faceUploadModal"))?.hide();
        await loadAdminEmployees();
    } catch (err) {
        console.error("saveAdminFace error:", err);
        statusEl.className = "alert alert-danger py-2 small mb-0";
        statusEl.textContent = `Gagal menyimpan wajah: ${err.message || err}`;
    } finally {
        savingAdminFace = false;
        btn.disabled = !pendingFaceDescriptor;
    }
}

async function resetAdminFace() {
    const empId = Number(document.getElementById("faceEmpId").value);
    if (!confirm("Hapus data wajah karyawan ini?")) return;

    const { error } = await supabaseClient
        .from("employees")
        .update({
            face_descriptor: null,
            face_photo_path: null,
            face_updated_at: null,
            updated_at: new Date().toISOString()
        })
        .eq("id", empId);

    if (error) {
        showToast(`Gagal menghapus data wajah: ${error.message}`);
        return;
    }

    bootstrap.Modal.getInstance(document.getElementById("faceUploadModal"))?.hide();
    await loadAdminEmployees();
}

/* =====================================================
   TAB 2: REKAP ABSENSI
===================================================== */

function populateRecapEmployeeFilter() {
    const sel = document.getElementById("recapEmployeeFilter");
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = `<option value="">Semua Karyawan</option>` +
        adminEmployees
            .map(
                (emp) =>
                    `<option value="${emp.id}">${escapeHtml(emp.employee_code)} - ${escapeHtml(emp.full_name)}</option>`
            )
            .join("");
    if (prev) sel.value = prev;
}

async function loadAttendanceRecap() {
    const dateFrom = document.getElementById("recapDateFrom")?.value || formatLocalDateISO();
    const dateTo = document.getElementById("recapDateTo")?.value || formatLocalDateISO();
    const empId = document.getElementById("recapEmployeeFilter")?.value || "";
    const tbody = document.getElementById("recapTableBody");

    let query = supabaseClient
        .from("attendances")
        .select(`
            id,
            employee_id,
            attendance_date,
            clock_in_at,
            clock_in_distance_m,
            clock_in_face_distance,
            clock_in_photo_path,
            clock_out_at,
            clock_out_distance_m,
            clock_out_face_distance,
            clock_out_photo_path,
            status,
            notes,
            employees (
                employee_code,
                full_name
            )
        `)
        .gte("attendance_date", dateFrom)
        .lte("attendance_date", dateTo)
        .order("attendance_date", { ascending: false })
        .order("clock_in_at", { ascending: false });

    if (empId) {
        query = query.eq("employee_id", Number(empId));
    }

    const { data, error } = await query;

    if (error) {
        console.error("loadAttendanceRecap error:", error);
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="7" class="text-center text-danger py-4">Gagal memuat rekap: ${escapeHtml(error.message)}</td></tr>`;
        }
        return;
    }

    adminRecapRows = data || [];
    renderAttendanceRecap();
}

function calcWorkMinutes(row) {
    if (!row.clock_in_at || !row.clock_out_at) return 0;
    const start = new Date(row.clock_in_at).getTime();
    const end = new Date(row.clock_out_at).getTime();
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 0;
    return Math.round((end - start) / 60000);
}

function formatDurationMinutes(minutes) {
    if (!minutes || minutes <= 0) return "-";
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${h}j ${m}m`;
}

function isRowAutoCheckout(row) {
    return Boolean(row.notes && row.notes.toLowerCase().includes("auto checkout"));
}

function buildEmployeeSummaryRows() {
    const map = new Map();
    adminRecapRows.forEach((row) => {
        const key = row.employee_id;
        if (!map.has(key)) {
            map.set(key, {
                employee_code: row.employees?.employee_code || "-",
                full_name: row.employees?.full_name || "-",
                hadir: 0,
                telat: 0,
                izin: 0,
                alpha: 0,
                auto_out: 0,
                total_minutes: 0
            });
        }
        const agg = map.get(key);
        if (row.status === "HADIR") agg.hadir += 1;
        else if (row.status === "TELAT") agg.telat += 1;
        else if (row.status === "IZIN") agg.izin += 1;
        else if (row.status === "ALPHA") agg.alpha += 1;
        if (isRowAutoCheckout(row)) agg.auto_out += 1;
        agg.total_minutes += calcWorkMinutes(row);
    });
    return Array.from(map.values()).sort((a, b) => a.full_name.localeCompare(b.full_name));
}

function renderRecapSummaryTable() {
    const tbody = document.getElementById("recapSummaryTableBody");
    if (!tbody) return;

    const summary = buildEmployeeSummaryRows();
    if (summary.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-3">Belum ada data pada rentang tanggal ini.</td></tr>`;
        return;
    }

    tbody.innerHTML = summary
        .map((s) => `
            <tr>
                <td>
                    <span class="fw-semibold">${escapeHtml(s.employee_code)}</span> - ${escapeHtml(s.full_name)}
                </td>
                <td class="text-center text-success fw-semibold">${s.hadir}</td>
                <td class="text-center text-warning fw-semibold">${s.telat}</td>
                <td class="text-center text-secondary">${s.izin}</td>
                <td class="text-center text-danger">${s.alpha}</td>
                <td class="text-center text-info">${s.auto_out}</td>
                <td class="text-end fw-semibold">${formatDurationMinutes(s.total_minutes)}</td>
            </tr>
        `)
        .join("");
}

function renderAttendanceRecap() {
    const tbody = document.getElementById("recapTableBody");
    const countHadir = adminRecapRows.filter((r) => r.status === "HADIR").length;
    const countTelat = adminRecapRows.filter((r) => r.status === "TELAT").length;
    const countIzinAlpha = adminRecapRows.filter((r) => r.status === "IZIN" || r.status === "ALPHA").length;
    const countAuto = adminRecapRows.filter((r) => isRowAutoCheckout(r)).length;

    document.getElementById("recapCountHadir").textContent = countHadir;
    document.getElementById("recapCountTelat").textContent = countTelat;
    const izinAlphaEl = document.getElementById("recapCountIzinAlpha");
    if (izinAlphaEl) izinAlphaEl.textContent = countIzinAlpha;
    const autoEl = document.getElementById("recapCountAuto");
    if (autoEl) autoEl.textContent = countAuto;
    document.getElementById("recapCountTotal").textContent = adminRecapRows.length;

    renderRecapSummaryTable();

    if (!tbody) return;
    if (adminRecapRows.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">Tidak ada data absensi pada rentang tanggal ini.</td></tr>`;
        return;
    }

    tbody.innerHTML = adminRecapRows
        .map((row) => {
            const empLabel = row.employees
                ? `${escapeHtml(row.employees.employee_code)} - ${escapeHtml(row.employees.full_name)}`
                : "-";

            const inInfo = row.clock_in_at
                ? `<div class="fw-semibold">${formatAdminTimeWib(row.clock_in_at)}</div>
                   <small class="text-muted">${Math.round(row.clock_in_distance_m || 0)} m</small>`
                : "-";

            const isAutoOut = isRowAutoCheckout(row);
            const outInfo = row.clock_out_at
                ? `<div class="fw-semibold">${formatAdminTimeWib(row.clock_out_at)}</div>
                   ${isAutoOut
                       ? `<span class="badge bg-info-subtle text-info-emphasis" title="${escapeHtml(row.notes)}">Auto</span>`
                       : `<small class="text-muted">${Math.round(row.clock_out_distance_m || 0)} m</small>`}`
                : `<span class="text-muted">-</span>`;

            const durationText = formatDurationMinutes(calcWorkMinutes(row));

            const badgeClass = row.status === "TELAT"
                ? "bg-warning text-dark"
                : row.status === "HADIR"
                    ? "bg-success"
                    : row.status === "ALPHA"
                        ? "bg-danger"
                        : "bg-secondary";

            const notesHint = row.notes && !isAutoOut
                ? `<div class="small text-muted">${escapeHtml(row.notes)}</div>`
                : "";

            const hasPhoto = Boolean(row.clock_in_photo_path || row.clock_out_photo_path);

            return `
                <tr>
                    <td>${escapeHtml(row.attendance_date)}</td>
                    <td>${empLabel}${notesHint}</td>
                    <td>${inInfo}</td>
                    <td>${outInfo}</td>
                    <td class="text-nowrap">${durationText}</td>
                    <td><span class="badge ${badgeClass}">${escapeHtml(row.status)}</span></td>
                    <td class="text-end">
                        <div class="btn-group btn-group-sm">
                            <button
                                type="button"
                                class="btn btn-outline-primary"
                                onclick="viewAttendancePhotos(${row.id})"
                                title="Lihat Foto"
                                ${hasPhoto ? "" : "disabled"}>
                                <i class="bi bi-image"></i>
                            </button>
                            <button
                                type="button"
                                class="btn btn-outline-secondary"
                                onclick="openManualAttendanceModal(${row.id})"
                                title="Edit Status / Catatan">
                                <i class="bi bi-pencil"></i>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        })
        .join("");
}

function setRecapThisMonth() {
    const now = new Date();
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    document.getElementById("recapDateFrom").value = formatLocalDateISO(firstDay);
    document.getElementById("recapDateTo").value = formatLocalDateISO(now);
    loadAttendanceRecap();
}

function openManualAttendanceModal(rowId) {
    const sel = document.getElementById("manualAttEmployee");
    if (sel) {
        sel.innerHTML = `<option value="">-- Pilih Karyawan --</option>` +
            adminEmployees
                .map((e) => `<option value="${e.id}">${escapeHtml(e.employee_code)} - ${escapeHtml(e.full_name)}</option>`)
                .join("");
    }

    const title = document.getElementById("manualAttendanceModalTitle");
    const idEl = document.getElementById("manualAttId");
    const dateEl = document.getElementById("manualAttDate");
    const statusEl = document.getElementById("manualAttStatus");
    const notesEl = document.getElementById("manualAttNotes");
    const delBtn = document.getElementById("btnDeleteManualAtt");

    if (rowId) {
        const row = adminRecapRows.find((r) => r.id === rowId);
        if (!row) return;
        title.textContent = "Edit Status / Catatan Absensi";
        idEl.value = row.id;
        sel.value = row.employee_id;
        sel.disabled = true;
        dateEl.value = row.attendance_date;
        dateEl.disabled = true;
        statusEl.value = row.status;
        notesEl.value = row.notes || "";
        delBtn.classList.remove("d-none");
    } else {
        title.textContent = "Input Izin / Absensi Manual";
        idEl.value = "";
        sel.disabled = false;
        dateEl.disabled = false;
        dateEl.value = formatLocalDateISO();
        statusEl.value = "IZIN";
        notesEl.value = "";
        delBtn.classList.add("d-none");
    }

    bootstrap.Modal.getOrCreateInstance(document.getElementById("manualAttendanceModal")).show();
}

async function saveManualAttendance(event) {
    event.preventDefault();
    const btn = document.getElementById("btnSaveManualAtt");
    btn.disabled = true;

    try {
        const existingId = document.getElementById("manualAttId").value.trim();
        const status = document.getElementById("manualAttStatus").value;
        const notes = document.getElementById("manualAttNotes").value.trim() || null;

        if (existingId) {
            const { error } = await supabaseClient
                .from("attendances")
                .update({
                    status,
                    notes,
                    updated_at: new Date().toISOString()
                })
                .eq("id", Number(existingId));
            if (error) throw error;
        } else {
            const employeeId = Number(document.getElementById("manualAttEmployee").value);
            const attendanceDate = document.getElementById("manualAttDate").value;
            if (!employeeId || !attendanceDate) {
                showToast("Pilih karyawan dan tanggal terlebih dahulu.");
                return;
            }
            const { error } = await supabaseClient
                .from("attendances")
                .upsert(
                    {
                        employee_id: employeeId,
                        attendance_date: attendanceDate,
                        status,
                        notes,
                        updated_at: new Date().toISOString()
                    },
                    { onConflict: "employee_id,attendance_date" }
                );
            if (error) throw error;
        }

        bootstrap.Modal.getInstance(document.getElementById("manualAttendanceModal"))?.hide();
        showAbsensiAdminAlert("Data absensi berhasil disimpan.", "success");
        await loadAttendanceRecap();
    } catch (err) {
        console.error("saveManualAttendance error:", err);
        showToast(`Gagal menyimpan data: ${err.message || err}`);
    } finally {
        btn.disabled = false;
    }
}

async function deleteManualAttendance() {
    const existingId = document.getElementById("manualAttId").value.trim();
    if (!existingId) return;
    if (!confirm("Hapus catatan absensi ini?")) return;

    const { error } = await supabaseClient
        .from("attendances")
        .delete()
        .eq("id", Number(existingId));

    if (error) {
        showToast(`Gagal menghapus data: ${error.message}`);
        return;
    }

    bootstrap.Modal.getInstance(document.getElementById("manualAttendanceModal"))?.hide();
    showAbsensiAdminAlert("Data absensi berhasil dihapus.", "success");
    await loadAttendanceRecap();
}

function exportSummaryCsv() {
    const summary = buildEmployeeSummaryRows();
    if (summary.length === 0) {
        showToast("Tidak ada data ringkasan untuk diexport.");
        return;
    }
    const header = ["Kode", "Nama", "Hadir", "Telat", "Izin", "Alpha", "Auto Checkout", "Total Jam Kerja"];
    const csvEscape = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
        header.join(","),
        ...summary.map((s) => [
            s.employee_code,
            s.full_name,
            s.hadir,
            s.telat,
            s.izin,
            s.alpha,
            s.auto_out,
            formatDurationMinutes(s.total_minutes)
        ].map(csvEscape).join(","))
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ringkasan-absensi-${formatLocalDateISO()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
}

async function viewAttendancePhotos(rowId) {
    const row = adminRecapRows.find((r) => r.id === rowId);
    if (!row) return;

    const title = document.getElementById("attendancePhotoModalTitle");
    const body = document.getElementById("attendancePhotoModalBody");
    title.textContent = `Bukti Foto — ${row.employees?.full_name || ""} (${row.attendance_date})`;
    body.innerHTML = `<div class="text-center py-4 text-muted">Memuat foto...</div>`;

    bootstrap.Modal.getOrCreateInstance(document.getElementById("attendancePhotoModal")).show();

    const makeCard = async (label, path, timeIso, distanceM, faceScore) => {
        if (!path) {
            return `<div class="col-md-6"><div class="border rounded p-3 text-center text-muted">Foto ${label} tidak tersedia</div></div>`;
        }
        const { data } = await supabaseClient.storage
            .from("attendance-photos")
            .createSignedUrl(path, 300);

        const imgHtml = data?.signedUrl
            ? `<img src="${data.signedUrl}" alt="${label}" class="img-fluid rounded mb-2" style="max-height:320px;">`
            : `<div class="text-danger small mb-2">Gagal memuat foto.</div>`;

        return `
            <div class="col-md-6">
                <div class="border rounded p-2 text-center">
                    <div class="fw-semibold mb-2">${label}</div>
                    ${imgHtml}
                    <div class="small text-muted">
                        Jam ${formatAdminTimeWib(timeIso)} WIB &bull; Jarak ${Math.round(distanceM || 0)} m &bull; Skor Wajah ${faceScore ?? "-"}
                    </div>
                </div>
            </div>
        `;
    };

    const [inCard, outCard] = await Promise.all([
        makeCard("Absen Masuk", row.clock_in_photo_path, row.clock_in_at, row.clock_in_distance_m, row.clock_in_face_distance),
        makeCard("Absen Pulang", row.clock_out_photo_path, row.clock_out_at, row.clock_out_distance_m, row.clock_out_face_distance)
    ]);

    body.innerHTML = `<div class="row g-3">${inCard}${outCard}</div>`;
}

function exportRecapCsv() {
    if (adminRecapRows.length === 0) {
        showToast("Tidak ada data untuk diexport.");
        return;
    }

    const header = ["Tanggal", "Kode", "Nama", "Jam Masuk WIB", "Jarak Masuk (m)", "Jam Pulang WIB", "Jarak Pulang (m)", "Durasi", "Status", "Keterangan"];
    const csvEscape = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

    const lines = [
        header.join(","),
        ...adminRecapRows.map((r) => [
            r.attendance_date,
            r.employees?.employee_code || "",
            r.employees?.full_name || "",
            formatAdminTimeWib(r.clock_in_at),
            r.clock_in_distance_m != null ? Math.round(r.clock_in_distance_m) : "",
            formatAdminTimeWib(r.clock_out_at),
            r.clock_out_distance_m != null ? Math.round(r.clock_out_distance_m) : "",
            formatDurationMinutes(calcWorkMinutes(r)),
            r.status,
            r.notes || ""
        ].map(csvEscape).join(","))
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rekap-absensi-${formatLocalDateISO()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
}

/* =====================================================
   TAB 3: PENGATURAN LOKASI KANTOR (1 LOKASI)
===================================================== */

async function loadAttendanceSettings() {
    const { data, error } = await supabaseClient
        .from("attendance_settings")
        .select("*")
        .eq("id", 1)
        .single();

    if (error || !data) {
        console.warn("loadAttendanceSettings:", error);
        return;
    }

    document.getElementById("setOfficeName").value = data.office_name || "Victory Solo";
    document.getElementById("setOfficeLat").value = data.office_lat ?? "";
    document.getElementById("setOfficeLng").value = data.office_lng ?? "";
    document.getElementById("setRadiusMeters").value = data.radius_meters ?? 100;
    document.getElementById("setMaxAccuracy").value = data.max_accuracy_meters ?? 150;
    document.getElementById("setWorkStart").value = String(data.work_start_time || "08:30:00").slice(0, 5);
    document.getElementById("setLateTolerance").value = data.late_tolerance_minutes ?? 15;
    document.getElementById("setWorkEnd").value = String(data.work_end_time || "17:00:00").slice(0, 5);
    document.getElementById("setFaceThreshold").value = data.face_match_threshold ?? 0.55;
}

function fillCurrentGpsToSettings() {
    if (!navigator.geolocation) {
        showToast("Browser tidak mendukung GPS.");
        return;
    }

    const btn = document.getElementById("btnUseCurrentLocation");
    btn.disabled = true;

    navigator.geolocation.getCurrentPosition(
        (pos) => {
            document.getElementById("setOfficeLat").value = pos.coords.latitude.toFixed(6);
            document.getElementById("setOfficeLng").value = pos.coords.longitude.toFixed(6);
            btn.disabled = false;
            showToast(`Koordinat berhasil diambil (akurasi ±${Math.round(pos.coords.accuracy)} m). Jangan lupa klik Simpan Pengaturan.`);
        },
        (err) => {
            btn.disabled = false;
            showToast(`Gagal membaca lokasi GPS: ${err.message}`);
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
}

async function saveAttendanceSettings(event) {
    event.preventDefault();
    const btn = document.getElementById("btnSaveSettings");
    btn.disabled = true;

    try {
        const payload = {
            id: 1,
            office_name: document.getElementById("setOfficeName").value.trim(),
            office_lat: Number(document.getElementById("setOfficeLat").value),
            office_lng: Number(document.getElementById("setOfficeLng").value),
            radius_meters: Number(document.getElementById("setRadiusMeters").value),
            max_accuracy_meters: Number(document.getElementById("setMaxAccuracy").value),
            work_start_time: document.getElementById("setWorkStart").value,
            late_tolerance_minutes: Number(document.getElementById("setLateTolerance").value),
            work_end_time: document.getElementById("setWorkEnd").value,
            face_match_threshold: Number(document.getElementById("setFaceThreshold").value),
            updated_at: new Date().toISOString()
        };

        const { error } = await supabaseClient
            .from("attendance_settings")
            .upsert(payload, { onConflict: "id" });

        if (error) {
            throw error;
        }

        showAbsensiAdminAlert("Pengaturan kantor berhasil disimpan.", "success");
    } catch (err) {
        console.error("saveAttendanceSettings error:", err);
        showAbsensiAdminAlert(`Gagal menyimpan pengaturan: ${err.message || err}`);
    } finally {
        btn.disabled = false;
    }
}

/* =====================================================
   KIRIM REKAP ABSENSI KE WHATSAPP (wa.me, GRATIS)
===================================================== */

function normalizeWaPhone(raw) {
    let digits = String(raw || "").replace(/\D/g, "");
    if (!digits) return "";
    if (digits.startsWith("0")) digits = "62" + digits.slice(1);
    return digits;
}

function sendRecapToWa() {
    const dateFrom = document.getElementById("recapDateFrom")?.value || formatLocalDateISO();
    const dateTo = document.getElementById("recapDateTo")?.value || formatLocalDateISO();
    const isSingleDay = dateFrom === dateTo;
    const periode = isSingleDay ? dateFrom : `${dateFrom} s/d ${dateTo}`;

    const hadir = adminRecapRows.filter((r) => r.status === "HADIR");
    const telat = adminRecapRows.filter((r) => r.status === "TELAT");
    const izinAlpha = adminRecapRows.filter((r) => r.status === "IZIN" || r.status === "ALPHA");

    const lines = [
        "*REKAP ABSENSI VICTORY SOLO*",
        `Periode: ${periode}`,
        ""
    ];

    lines.push(`*Hadir Tepat (${hadir.length}):*`);
    if (hadir.length) {
        hadir.forEach((r) => {
            const name = r.employees?.full_name || "-";
            const t = r.clock_in_at ? formatAdminTimeWib(r.clock_in_at) + " WIB" : "-";
            const autoTag = isRowAutoCheckout(r) ? " [Auto Out]" : "";
            lines.push(`- ${name} (${t})${autoTag}`);
        });
    } else {
        lines.push("- Tidak ada");
    }

    lines.push("");
    lines.push(`*Telat (${telat.length}):*`);
    if (telat.length) {
        telat.forEach((r) => {
            const name = r.employees?.full_name || "-";
            const t = r.clock_in_at ? formatAdminTimeWib(r.clock_in_at) + " WIB" : "-";
            lines.push(`- ${name} (${t})`);
        });
    } else {
        lines.push("- Tidak ada");
    }

    if (izinAlpha.length) {
        lines.push("");
        lines.push(`*Izin / Alpha (${izinAlpha.length}):*`);
        izinAlpha.forEach((r) => {
            const name = r.employees?.full_name || "-";
            const note = r.notes ? ` - ${r.notes}` : "";
            lines.push(`- ${name} [${r.status}]${note}`);
        });
    }

    // Jika filter 1 hari, tampilkan karyawan aktif yang belum absen
    if (isSingleDay && adminEmployees.length > 0) {
        const presentIds = new Set(adminRecapRows.map((r) => r.employee_id));
        const absent = adminEmployees.filter((e) => e.is_active && !presentIds.has(e.id));
        lines.push("");
        lines.push(`*Belum Absen (${absent.length}):*`);
        if (absent.length) {
            absent.forEach((e) => lines.push(`- ${e.full_name}`));
        } else {
            lines.push("- Semua karyawan aktif sudah tercatat");
        }
    }

    const message = lines.join("\n");
    const savedPhone = normalizeWaPhone(localStorage.getItem("sv_wa_target_phone") || "");
    const baseUrl = savedPhone ? `https://wa.me/${savedPhone}` : "https://wa.me/";
    const waUrl = `${baseUrl}?text=${encodeURIComponent(message)}`;

    const win = window.open(waUrl, "_blank", "noopener");
    if (!win) {
        showToast("Popup WhatsApp diblokir browser. Izinkan popup lalu coba lagi.", "warning");
    } else {
        showToast("Membuka WhatsApp dengan rekap absensi...", "success");
    }
}
