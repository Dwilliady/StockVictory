/* =====================================================
   SESSION TIMEOUT
   Sesi login berlaku 1 hari (24 jam) sejak login berhasil.
   Setelah 1 hari user wajib login ulang.
===================================================== */

const SESSION_DURATION_MS =
    24 * 60 * 60 * 1000;          // 1 hari


const SESSION_STARTED_KEY =
    "inventory_session_started_at";


const SESSION_CHECK_INTERVAL_MS =
    60 * 1000;                    // cek setiap 1 menit


let sessionRedirecting = false;

// Sedang keluar sendiri (logout/kedaluwarsa),
// supaya listener auth tidak redirect dua kali
let sessionEnding = false;


/* =====================================================
   MULAI SESI
   Dipanggil setelah login berhasil.
===================================================== */

function startSession() {

    localStorage.setItem(
        SESSION_STARTED_KEY,
        String(Date.now())
    );

}


/* =====================================================
   WAKTU SESI DIMULAI
===================================================== */

function getSessionStartedAt() {

    const value =
        Number.parseInt(
            localStorage.getItem(
                SESSION_STARTED_KEY
            ),
            10
        );

    return Number.isFinite(value)
        ? value
        : null;

}


/* =====================================================
   WAKTU SESI BERAKHIR
===================================================== */

function getSessionExpiresAt() {

    const startedAt =
        getSessionStartedAt();

    if (startedAt === null) {
        return null;
    }

    return startedAt + SESSION_DURATION_MS;

}


/* =====================================================
   SISA WAKTU SESI (millisecond)
===================================================== */

function getSessionRemainingMs() {

    const expiresAt =
        getSessionExpiresAt();

    if (expiresAt === null) {
        return 0;
    }

    return Math.max(
        0,
        expiresAt - Date.now()
    );

}


/* =====================================================
   CEK SESI KEDALUWARSA
   Belum ada catatan login = dianggap kedaluwarsa,
   supaya sesi lama (tanpa batas) ikut dihentikan.
===================================================== */

function isSessionExpired() {

    const expiresAt =
        getSessionExpiresAt();

    if (expiresAt === null) {
        return true;
    }

    return Date.now() >= expiresAt;

}


/* =====================================================
   BERSIHKAN SESI DI BROWSER
===================================================== */

function clearClientSession() {

    localStorage.removeItem(
        SESSION_STARTED_KEY
    );

    sessionStorage.removeItem(
        "inventory_user"
    );

    // Key lama (tidak terpakai), dibersihkan juga
    sessionStorage.removeItem(
        "user"
    );

}


/* =====================================================
   AKHIRI SESI LALU KEMBALI KE HALAMAN LOGIN
===================================================== */

async function endSession(reason) {

    if (sessionEnding) {
        return;
    }


    sessionEnding = true;

    sessionRedirecting = true;


    try {

        await supabaseClient.auth.signOut();

    } catch (error) {

        console.error(
            "Sign out error:",
            error
        );

    }


    clearClientSession();


    const target =
        reason === "expired"
            ? "index.html?reason=expired"
            : "index.html";


    window.location.replace(target);

}


/* =====================================================
   PASTIKAN SESI MASIH BERLAKU
   Return false = user sudah dialihkan ke login.
===================================================== */

async function ensureValidSession() {

    if (!isSessionExpired()) {
        return true;
    }


    console.warn(
        "Sesi login sudah berakhir (batas 1 hari)."
    );


    await endSession("expired");


    return false;

}


/* =====================================================
   CEK SAAT APLIKASI SEDANG DIPAKAI
===================================================== */

async function checkSessionWhileActive() {

    if (sessionRedirecting) {
        return;
    }


    if (!isSessionExpired()) {
        return;
    }


    sessionRedirecting = true;


    await endSession("expired");

}


/* =====================================================
   PANTAU SESI
   Interval + saat tab kembali aktif.
===================================================== */

function startSessionWatcher() {

    if (window.__sessionWatcherStarted) {
        return;
    }

    window.__sessionWatcherStarted = true;


    setInterval(
        checkSessionWhileActive,
        SESSION_CHECK_INTERVAL_MS
    );


    document.addEventListener(
        "visibilitychange",
        function () {

            if (!document.hidden) {

                checkSessionWhileActive();

            }

        }
    );


    window.addEventListener(
        "focus",
        checkSessionWhileActive
    );


    // =========================================
    // SESI DICABUT / REFRESH TOKEN DITOLAK
    // =========================================

    if (
        supabaseClient.auth &&
        typeof supabaseClient.auth.onAuthStateChange === "function"
    ) {

        supabaseClient.auth.onAuthStateChange(
            function (event) {

                if (event !== "SIGNED_OUT") {
                    return;
                }

                if (sessionEnding || sessionRedirecting) {
                    return;
                }

                sessionRedirecting = true;

                clearClientSession();

                window.location.replace(
                    "index.html?reason=expired"
                );

            }
        );

    }

}


/* =====================================================
   TAMPILKAN PESAN SESI BERAKHIR DI HALAMAN LOGIN
===================================================== */

document.addEventListener(
    "DOMContentLoaded",
    function () {

        const params =
            new URLSearchParams(
                window.location.search
            );


        if (params.get("reason") !== "expired") {
            return;
        }


        const notice =
            document.getElementById(
                "sessionNotice"
            );


        if (!notice) {
            return;
        }


        notice.classList.remove("d-none");

    }
);
