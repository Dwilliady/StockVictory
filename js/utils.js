/* =====================================================
   UTILITAS TANGGAL

   Supabase menyimpan timestamp dalam UTC, sedangkan
   toko memakai waktu lokal (WIB). Semua tanggal yang
   dikirim ke database HARUS memakai helper di sini,
   supaya "hari ini" berarti hari ini di toko, bukan
   di UTC.

   Jangan memakai new Date().toISOString() untuk
   tanggal transaksi: sebelum jam 07:00 WIB hasilnya
   masih tanggal kemarin.
===================================================== */


/* =====================================================
   TANGGAL LOKAL "YYYY-MM-DD"
   Dipakai untuk kolom date: sale_date, effective_from,
   input type="date".
===================================================== */

function formatLocalDateISO(value) {

    const date =
        value === undefined ||
        value === null ||
        value === ""
            ? new Date()
            : (value instanceof Date ? value : new Date(value));


    if (Number.isNaN(date.getTime())) {
        return "";
    }


    const year =
        date.getFullYear();


    const month =
        String(
            date.getMonth() + 1
        ).padStart(2, "0");


    const day =
        String(
            date.getDate()
        ).padStart(2, "0");


    return `${year}-${month}-${day}`;

}


/* =====================================================
   OFFSET ZONA WAKTU BROWSER, contoh "+07:00"
===================================================== */

function getLocalOffsetString(date) {

    const offsetMinutes =
        -(date || new Date()).getTimezoneOffset();


    const sign =
        offsetMinutes >= 0
            ? "+"
            : "-";


    const absolute =
        Math.abs(offsetMinutes);


    const hours =
        String(
            Math.floor(absolute / 60)
        ).padStart(2, "0");


    const minutes =
        String(
            absolute % 60
        ).padStart(2, "0");


    return `${sign}${hours}:${minutes}`;

}


/* =====================================================
   AWAL HARI LOKAL SEBAGAI TIMESTAMP LENGKAP
   2026-10-21  ->  2026-10-21T00:00:00+07:00

   Dipakai untuk kolom timestamptz seperti
   stock_movements.created_at.
===================================================== */

function localDayStartISO(dateString) {

    const date =
        new Date(`${dateString}T00:00:00`);


    if (Number.isNaN(date.getTime())) {
        return dateString;
    }


    return `${dateString}T00:00:00${getLocalOffsetString(date)}`;

}
