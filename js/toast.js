/* =====================================================
   TOAST NOTIFICATION (PENGANGANTI alert() BAWAAN)
   Non-blocking, ramah layar kasir & HP, tampil di atas modal.
===================================================== */

(function () {
    const CONTAINER_ID = "svToastContainer";

    function ensureToastContainer() {
        let container = document.getElementById(CONTAINER_ID);
        if (container) return container;

        container = document.createElement("div");
        container.id = CONTAINER_ID;
        container.className = "toast-container position-fixed top-0 end-0 p-3";
        container.style.zIndex = "1090";
        container.style.maxWidth = "min(380px, calc(100vw - 16px))";
        container.setAttribute("aria-live", "polite");
        container.setAttribute("aria-atomic", "true");
        document.body.appendChild(container);
        return container;
    }

    function detectToastType(message) {
        const text = String(message || "").toLowerCase();

        if (
            /gagal|error|salah|tidak ditemukan|tidak valid|tidak aktif|tidak cukup|ditolak|sudah ada|sudah digunakan|duplikat|blocked|diblokir/.test(text)
        ) {
            return "danger";
        }

        if (
            /berhasil|sukses|disimpan|tersimpan|diperbarui|dihapus|dibatalkan|selesai|ditambahkan/.test(text)
        ) {
            return "success";
        }

        if (
            /wajib|belum|harap|silakan|pilih |isi |melebihi|lebih dari|tidak boleh|minimal|maksimal|peringatan|kosong/.test(text)
        ) {
            return "warning";
        }

        return "info";
    }

    function getToastStyle(type) {
        switch (type) {
            case "success":
                return { bg: "text-bg-success", icon: "bi-check-circle-fill" };
            case "danger":
                return { bg: "text-bg-danger", icon: "bi-x-circle-fill" };
            case "warning":
                return { bg: "text-bg-warning", icon: "bi-exclamation-triangle-fill" };
            default:
                return { bg: "text-bg-primary", icon: "bi-info-circle-fill" };
        }
    }

    function escapeToastText(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;")
            .replace(/\n/g, "<br>");
    }

    function showToast(message, type, delayMs) {
        const text = String(message ?? "").trim();
        if (!text) return;

        if (!document.body) {
            document.addEventListener("DOMContentLoaded", () => showToast(text, type, delayMs), { once: true });
            return;
        }

        const resolvedType = type || detectToastType(text);
        const style = getToastStyle(resolvedType);
        const duration = typeof delayMs === "number"
            ? delayMs
            : (resolvedType === "danger" ? 5000 : resolvedType === "warning" ? 4200 : 3200);

        const container = ensureToastContainer();
        const toastEl = document.createElement("div");
        toastEl.className = `toast align-items-center ${style.bg} border-0 shadow mb-2`;
        toastEl.setAttribute("role", resolvedType === "danger" ? "alert" : "status");
        toastEl.setAttribute("aria-live", resolvedType === "danger" ? "assertive" : "polite");
        toastEl.setAttribute("aria-atomic", "true");

        const closeBtnClass = resolvedType === "warning" ? "btn-close" : "btn-close btn-close-white";

        toastEl.innerHTML = `
            <div class="d-flex">
                <div class="toast-body d-flex align-items-start gap-2">
                    <i class="bi ${style.icon} mt-1 flex-shrink-0"></i>
                    <div class="small fw-medium">${escapeToastText(text)}</div>
                </div>
                <button type="button" class="${closeBtnClass} me-2 m-auto" data-bs-dismiss="toast" aria-label="Tutup"></button>
            </div>
        `;

        container.appendChild(toastEl);

        if (typeof bootstrap !== "undefined" && bootstrap.Toast) {
            const bsToast = new bootstrap.Toast(toastEl, {
                autohide: true,
                delay: duration
            });
            toastEl.addEventListener("hidden.bs.toast", () => toastEl.remove(), { once: true });
            bsToast.show();
        } else {
            // Fallback jika Bootstrap JS belum termuat
            toastEl.classList.add("show");
            const closeBtn = toastEl.querySelector("[data-bs-dismiss='toast']");
            const dismiss = () => toastEl.remove();
            if (closeBtn) closeBtn.addEventListener("click", dismiss, { once: true });
            setTimeout(dismiss, duration);
        }
    }

    window.showToast = showToast;

    // Jaring pengaman: jika masih ada panggilan alert() baru/tersisa,
    // otomatis dialihkan ke Toast agar tidak memblokir layar kasir/HP.
    window.nativeAlert = window.alert ? window.alert.bind(window) : null;
    window.alert = function (message) {
        showToast(message);
    };
})();
