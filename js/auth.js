/* =====================================================
   AUTENTIKASI

   Login bisa memakai USERNAME atau EMAIL.
   Username diubah menjadi email lewat fungsi RPC
   get_login_email() di Supabase
   (lihat supabase/login-username.sql).

   Tidak ada lagi daftar akun yang ditulis di kode,
   jadi menambah user cukup lewat Supabase Auth + profiles.
===================================================== */


let loginInProgress = false;


/* =====================================================
   PESAN ERROR LOGIN
===================================================== */

function showLoginError(message) {

    const box =
        document.getElementById("loginError");

    const notice =
        document.getElementById("sessionNotice");


    // Pesan "sesi berakhir" tidak relevan saat login gagal
    if (notice) {
        notice.classList.add("d-none");
    }


    if (!box) {

        showToast(message);

        return;
    }


    box.textContent = message;

    box.classList.remove("d-none");
}


function hideLoginError() {

    const box =
        document.getElementById("loginError");

    if (!box) {
        return;
    }


    box.textContent = "";

    box.classList.add("d-none");
}


/* =====================================================
   STATUS LOADING TOMBOL LOGIN
===================================================== */

function setLoginLoading(isLoading) {

    const button =
        document.getElementById("loginButton");

    const spinner =
        document.getElementById("loginButtonSpinner");

    const icon =
        document.getElementById("loginButtonIcon");

    const label =
        document.getElementById("loginButtonLabel");

    const username =
        document.getElementById("username");

    const password =
        document.getElementById("password");


    if (button) {
        button.disabled = isLoading;
    }

    if (username) {
        username.disabled = isLoading;
    }

    if (password) {
        password.disabled = isLoading;
    }

    if (spinner) {
        spinner.classList.toggle(
            "d-none",
            !isLoading
        );
    }

    if (icon) {
        icon.classList.toggle(
            "d-none",
            isLoading
        );
    }

    if (label) {
        label.textContent =
            isLoading
                ? "Memproses..."
                : "Login";
    }
}


/* =====================================================
   TERJEMAHKAN ERROR SUPABASE
===================================================== */

function describeAuthError(error) {

    const message =
        String(error?.message || "");


    if (/invalid login credentials/i.test(message)) {

        return "Username atau password salah.";

    }

    if (/email not confirmed/i.test(message)) {

        return "Email akun belum dikonfirmasi. Hubungi admin.";

    }

    if (/too many requests|rate limit/i.test(message)) {

        return "Terlalu banyak percobaan login. Coba lagi beberapa saat lagi.";

    }

    if (/failed to fetch|network ?error|load failed/i.test(message)) {

        return "Tidak dapat terhubung ke server. Periksa koneksi internet Anda.";

    }

    if (/user not found/i.test(message)) {

        return "Akun tidak ditemukan.";

    }


    return message
        ? "Login gagal: " + message
        : "Login gagal. Silakan coba lagi.";

}


/* =====================================================
   CARI EMAIL DARI USERNAME
===================================================== */

async function resolveLoginEmail(identifier) {

    // Input berupa email → pakai langsung
    if (identifier.includes("@")) {

        return identifier.toLowerCase();

    }


    const { data, error } =
        await supabaseClient.rpc(
            "get_login_email",
            {
                p_username: identifier
            }
        );


    if (error) {

        const notDeployed =
            error.code === "PGRST202" ||
            error.code === "42883" ||
            /could not find the function|does not exist/i.test(
                String(error.message || "")
            );


        if (notDeployed) {

            const configError =
                new Error(
                    "Login dengan username belum aktif. " +
                    "Jalankan file supabase/login-username.sql di Supabase, " +
                    "atau login memakai email."
                );

            configError.name = "LoginNotConfigured";

            throw configError;
        }


        throw error;
    }


    return data
        ? String(data).trim()
        : null;
}


/* =====================================================
   LOGIN
===================================================== */

async function login() {

    if (loginInProgress) {
        return;
    }


    const usernameInput =
        document.getElementById("username");

    const passwordInput =
        document.getElementById("password");


    const identifier =
        usernameInput
            ? usernameInput.value.trim()
            : "";

    const password =
        passwordInput
            ? passwordInput.value
            : "";


    hideLoginError();


    if (!identifier || !password) {

        showLoginError(
            "Username dan password wajib diisi."
        );

        return;
    }


    loginInProgress = true;

    setLoginLoading(true);


    try {

        // =========================================
        // USERNAME / EMAIL → EMAIL
        // =========================================

        const email =
            await resolveLoginEmail(identifier);


        if (!email) {

            showLoginError(
                `Username "${identifier}" tidak terdaftar atau sudah tidak aktif.`
            );

            return;
        }


        // =========================================
        // LOGIN SUPABASE AUTH
        // =========================================

        const { data, error } =
            await supabaseClient.auth.signInWithPassword({
                email: email,
                password: password
            });


        if (error) {

            console.error("Login error:", error);

            showLoginError(
                describeAuthError(error)
            );

            return;
        }


        // =========================================
        // AMBIL PROFILE
        // =========================================

        const { data: profile, error: profileError } =
            await supabaseClient
                .from("profiles")
                .select(`
                    id,
                    username,
                    full_name,
                    role,
                    is_active
                `)
                .eq("id", data.user.id)
                .single();


        if (profileError || !profile) {

            console.error(
                "Profile error:",
                profileError
            );

            await supabaseClient.auth.signOut();

            showLoginError(
                "Profil user tidak ditemukan. Hubungi admin."
            );

            return;
        }


        // =========================================
        // CEK USER AKTIF
        // =========================================

        if (!profile.is_active) {

            await supabaseClient.auth.signOut();

            showLoginError("User tidak aktif. Hubungi admin.");

            return;
        }


        // =========================================
        // SIMPAN SESI
        // =========================================

        sessionStorage.setItem(
            "inventory_user",
            JSON.stringify(profile)
        );


        // Mulai masa berlaku sesi (1 hari)
        startSession();


        window.location.href = "app.html";

    } catch (error) {

        console.error("Login gagal:", error);

        showLoginError(
            error.name === "LoginNotConfigured"
                ? error.message
                : describeAuthError(error)
        );

    } finally {

        loginInProgress = false;

        setLoginLoading(false);
    }
}


/* =====================================================
   LOGOUT
===================================================== */

async function logout() {

    await endSession("logout");

}


/* =====================================================
   INIT HALAMAN LOGIN
===================================================== */

document.addEventListener(
    "DOMContentLoaded",
    function () {

        const form =
            document.getElementById("loginForm");

        if (!form) {
            return;
        }


        // Enter di input ikut submit form
        form.addEventListener(
            "submit",
            function (event) {

                event.preventDefault();

                login();

            }
        );


        const username =
            document.getElementById("username");

        if (username) {
            username.focus();
        }

    }
);
