let inventoryData = [];
let inventoryItemData = [];

async function initInventory() {

    try {

        await Promise.all([
            loadInventory(),
            loadInventoryItems()
        ]);

        renderInventory(inventoryData);

    } catch (error) {

        console.error("Inventory error:", error);

        showToast(
            "Gagal mengambil data inventory: " +
            error.message
        );

    }

}


/* =====================================================
   LOAD INVENTORY
===================================================== */

async function loadInventory() {

    const {
        data,
        error
    } = await supabaseClient
        .from("inventory")
        .select(`
            id,
            item_id,
            color_id,
            stock,
            items (
                id,
                code,
                name,
                status
            ),
            colors (
                id,
                color_no,
                color_name,
                status
            )
        `)
        .eq("items.status", true)
        .eq("colors.status", true)
        .order("item_id")
        .order("color_id");

    if (error) {
        throw error;
    }

    inventoryData = data || [];

}

/* =====================================================
   LOAD INVENTORY ITEMS
===================================================== */

async function loadInventoryItems() {

    const {
        data,
        error
    } = await supabaseClient
        .from("items")
        .select(`
            id,
            code,
            name,
            status
        `)
        .eq("status", true)
        .order("name");

    if (error) {
        throw error;
    }

    inventoryItemData = data || [];

}


/* =====================================================
   RENDER INVENTORY
===================================================== */

function renderInventory(data) {

    const inventoryGrid =
        document.getElementById("inventoryGrid");

    inventoryGrid.innerHTML = "";

    if (!inventoryItemData.length) {

        inventoryGrid.innerHTML = `
            <div class="col-12">
                <div class="alert alert-secondary mb-0">
                    Belum ada Item aktif.
                </div>
            </div>
        `;

        return;
    }


    inventoryItemData.forEach(function (item) {

        const itemInventory =
            data.filter(function (row) {

                return Number(row.item_id) ===
                    Number(item.id);

            });


        let totalStock = 0;


        itemInventory.forEach(function (row) {

            totalStock +=
                Number(row.stock || 0);

        });


        const column =
            document.createElement("div");

        column.className =
            "col-12 col-xl-6";


        column.innerHTML = `

            <div class="card dashboard-card h-100">

                <div class="card-header bg-white py-3">

                    <div class="d-flex
                                justify-content-between
                                align-items-center">

                        <div>

                            <h5 class="fw-bold mb-1">
                                <i class="bi bi-palette me-2"></i>
                                ${escapeHtml(item.name)}
                            </h5>

                            <small class="text-muted">
                            Daftar Stock Warna  ${escapeHtml(item.name)} (${escapeHtml(item.code)})
                            </small>

                        </div>

                        <span class="badge bg-primary">
                            Total:
                            ${formatStock(totalStock)}
                        </span>

                    </div>

                </div>


                <div class="card-body p-0">

                    <div class="table-responsive">

                        <table class="table
                                      table-hover
                                      mb-0">

                            <thead class="table-light">

                                <tr>

                                    <th class="ps-3">
                                        No. Warna
                                    </th>

                                    <th>
                                        Nama Warna
                                    </th>

                                    <th class="text-end">
                                        Stock
                                    </th>

                                    <th class="text-center">
                                        Status
                                    </th>

                                </tr>

                            </thead>

                            <tbody id="inventoryRows_${item.id}">

                            </tbody>

                        </table>

                    </div>

                </div>


                <div class="card-footer bg-white">

                    <div class="d-flex
                                justify-content-between">

                        <span class="text-muted">
                            Total Stock
                        </span>

                        <strong>
                            ${formatStock(totalStock)}
                        </strong>

                    </div>

                </div>

            </div>

        `;


        inventoryGrid.appendChild(column);


        const tbody =
            document.getElementById(
                `inventoryRows_${item.id}`
            );


        renderInventoryRows(
            tbody,
            itemInventory
        );

    });

}

/* =====================================================
   RENDER INVENTORY ROWS
===================================================== */

function renderInventoryRows(tbody, data) {

    tbody.innerHTML = "";


    if (!data.length) {

        tbody.innerHTML = `

            <tr>

                <td colspan="4"
                    class="text-center text-muted py-4">

                    Belum ada stock

                </td>

            </tr>

        `;

        return;
    }


    data.forEach(function (row) {

        const colorNo =
            row.colors?.color_no || "";

        const colorName =
            row.colors?.color_name || "";

        const stock =
            Number(row.stock || 0);




        const tr =
            document.createElement("tr");


        tr.innerHTML = `

            <td class="ps-3">
                ${escapeHtml(colorNo)}
            </td>

            <td>
                ${escapeHtml(colorName)}
            </td>

            <td class="text-end fw-semibold">
                ${formatStock(stock)}
            </td>

            <td class="text-center">

               ${
                    stock === 0

                    ?

                    `<span class="badge bg-secondary">
                        Habis
                    </span>`

                    :

                    stock < 50

                    ?

                    `<span class="badge bg-warning text-dark">
                        Low Stock
                    </span>`

                    :

                    `<span class="badge bg-success">
                        Tersedia
                    </span>`
                }
            </td>

        `;


        tbody.appendChild(tr);

    });

}

/* =====================================================
   FORMAT STOCK
===================================================== */

function formatStock(value) {

    return Number(value).toLocaleString(
        "id-ID",
        {
            minimumFractionDigits: 0,
            maximumFractionDigits: 2
        }
    );

}


/* =====================================================
   OPEN ADD STOCK MODAL
===================================================== */

async function openAddStockModal() {

    document.getElementById(
        "stockItem"
    ).value = "";

    document.getElementById(
        "stockColor"
    ).innerHTML = `
        <option value="">
            -- Pilih Warna --
        </option>
    `;

    document.getElementById(
        "stockQty"
    ).value = "";

    document.getElementById(
        "stockNotes"
    ).value = "";


    await loadStockItems();


    const modalElement =
        document.getElementById("addStockModal");

    const modal =
        bootstrap.Modal.getOrCreateInstance(
            modalElement
        );

    modal.show();

}


/* =====================================================
   LOAD ITEM KE MODAL
===================================================== */

async function loadStockItems() {

    const select =
        document.getElementById("stockItem");

    select.innerHTML = `
        <option value="">
            -- Pilih Item --
        </option>
    `;


    const {
        data,
        error
    } = await supabaseClient
        .from("items")
        .select("id, code, name")
        .eq("status", true)
        .order("name");


    if (error) {
        throw error;
    }


    data.forEach(function (item) {

        const option =
            document.createElement("option");

        /*
            value = ID database
        */

        option.value = item.id;

        option.textContent =
            `${item.code} - ${item.name}`;

        select.appendChild(option);

    });

}


/* =====================================================
   LOAD COLOR BERDASARKAN ITEM
===================================================== */

async function loadStockColors() {

    const itemId =
        document.getElementById(
            "stockItem"
        ).value;

    const colorSelect =
        document.getElementById(
            "stockColor"
        );


    colorSelect.innerHTML = `
        <option value="">
            -- Pilih Warna --
        </option>
    `;


    if (!itemId) {
        return;
    }


    const {
        data,
        error
    } = await supabaseClient
        .from("colors")
        .select(`
            id,
            color_no,
            color_name
        `)
        .eq("item_id", itemId)
        .eq("status", true)
        .order("color_no");


    if (error) {
        console.error(
            "Load color error:",
            error
        );

        showToast(
            "Gagal mengambil data warna: " +
            error.message
        );

        return;
    }


    data.forEach(function (color) {

        const option =
            document.createElement("option");

        /*
            value = ID color
        */

        option.value = color.id;

        option.textContent =
            `${color.color_no} - ${color.color_name}`;

        colorSelect.appendChild(option);

    });

}


/* =====================================================
   SAVE ADD STOCK
===================================================== */

/* Penjaga klik ganda: add_stock menambah stock,
   jadi dua klik berarti stock bertambah dua kali */

let addStockSaving = false;


async function saveAddStock() {

    if (addStockSaving) {
        return;
    }


    const itemId =
        document.getElementById(
            "stockItem"
        ).value;

    const colorId =
        document.getElementById(
            "stockColor"
        ).value;

    const qty =
        document.getElementById(
            "stockQty"
        ).value;

    const notes =
        document.getElementById(
            "stockNotes"
        ).value.trim();


    /* VALIDATION */

    if (!itemId) {

        showToast("Silakan pilih Item.");

        return;

    }


    if (!colorId) {

        showToast("Silakan pilih Warna.");

        return;

    }


    if (!qty || Number(qty) <= 0) {

        showToast(
            "Jumlah stock harus lebih dari 0."
        );

        return;

    }


    try {

        setAddStockLoading(true);


        const {
            error
        } = await supabaseClient.rpc(
            "add_stock",
            {
                p_item_id: Number(itemId),
                p_color_id: Number(colorId),
                p_qty: Number(qty),
                p_notes: notes || null
            }
        );


        if (error) {

            console.error(
                "Add stock error:",
                error
            );

            showToast(
                "Gagal menambahkan stock: " +
                error.message
            );

            return;

        }


        /* Tutup modal */

        const modalElement =
            document.getElementById(
                "addStockModal"
            );

        const modal =
            bootstrap.Modal.getInstance(
                modalElement
            );

        if (modal) {
            modal.hide();
        }


        /* Refresh inventory */

        await loadInventory();


        showToast(
            "Stock berhasil ditambahkan."
        );

        window.location.href =
        "app.html?page=inventory";


    } catch (error) {

        console.error(error);

        showToast(
            "Terjadi kesalahan: " +
            error.message
        );

        window.location.href =
        "app.html?page=inventory";

    } finally {

        setAddStockLoading(false);

    }

}


/* Kunci tombol selama RPC berjalan */

function setAddStockLoading(isLoading) {

    addStockSaving = isLoading;


    const button =
        document.getElementById("btnAddStock");


    if (!button) {
        return;
    }


    button.disabled = isLoading;


    button.innerHTML =
        isLoading

            ? '<span class="spinner-border spinner-border-sm me-1"></span>Menyimpan...'

            : '<i class="bi bi-plus-lg me-1"></i>Tambah Stock';

}

function escapeHtml(value) {

    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");

}

/* =====================================================
   WA STOK MENIPIS (wa.me, GRATIS)
===================================================== */

function invNormalizeWaPhone(raw) {
    let digits = String(raw || "").replace(/\D/g, "");
    if (!digits) return "";
    if (digits.startsWith("0")) digits = "62" + digits.slice(1);
    return digits;
}

function getLowStockRows(threshold) {
    return (inventoryData || [])
        .filter((row) => row.items && row.colors && Number(row.stock || 0) <= threshold)
        .sort((a, b) => Number(a.stock || 0) - Number(b.stock || 0));
}

function buildLowStockWaMessage(threshold) {
    const rows = getLowStockRows(threshold);
    const today = typeof formatLocalDateISO === "function" ? formatLocalDateISO() : "";

    const lines = [
        "*PERINGATAN STOK MENIPIS - VICTORY SOLO*",
        `Tanggal: ${today} (batas <= ${threshold})`,
        ""
    ];

    if (rows.length === 0) {
        lines.push("Semua stok saat ini di atas batas menipis.");
    } else {
        rows.forEach((r) => {
            const stock = Number(r.stock || 0);
            const tag = stock <= 0 ? "HABIS" : `sisa ${stock}`;
            lines.push(`- ${r.items.code} ${r.items.name} | Warna ${r.colors.color_no} (${r.colors.color_name}) : *${tag}*`);
        });
        lines.push("");
        lines.push(`Total perlu restock: ${rows.length} item/warna.`);
    }

    return { rows, message: lines.join("\n") };
}

function openLowStockWaModal() {
    const thEl = document.getElementById("lowStockThreshold");
    const phoneEl = document.getElementById("waTargetPhone");

    const savedThreshold = localStorage.getItem("sv_low_stock_threshold");
    if (thEl) thEl.value = savedThreshold !== null ? savedThreshold : "5";

    if (phoneEl) phoneEl.value = localStorage.getItem("sv_wa_target_phone") || "";

    refreshLowStockWaPreview();

    const modalEl = document.getElementById("lowStockWaModal");
    if (modalEl && typeof bootstrap !== "undefined") {
        bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
}

function refreshLowStockWaPreview() {
    const thEl = document.getElementById("lowStockThreshold");
    const phoneEl = document.getElementById("waTargetPhone");
    const previewEl = document.getElementById("lowStockWaPreview");
    const badgeEl = document.getElementById("lowStockWaCountBadge");
    const sendBtn = document.getElementById("btnSendLowStockWa");

    const threshold = Math.max(0, Number(thEl?.value || 0));
    localStorage.setItem("sv_low_stock_threshold", String(threshold));

    if (phoneEl) {
        localStorage.setItem("sv_wa_target_phone", phoneEl.value.trim());
    }

    const { rows, message } = buildLowStockWaMessage(threshold);
    if (previewEl) previewEl.value = message;

    if (badgeEl) {
        badgeEl.textContent = `${rows.length} item`;
        badgeEl.className = rows.length > 0 ? "badge bg-warning text-dark" : "badge bg-success";
    }

    if (sendBtn) {
        sendBtn.disabled = rows.length === 0;
    }
}

async function copyLowStockWaText() {
    const text = document.getElementById("lowStockWaPreview")?.value || "";
    if (!text) return;
    try {
        await navigator.clipboard.writeText(text);
        showToast("Teks stok menipis berhasil disalin.", "success");
    } catch (e) {
        showToast("Gagal menyalin teks. Silakan salin manual dari kotak preview.", "warning");
    }
}

function sendLowStockToWa() {
    const thEl = document.getElementById("lowStockThreshold");
    const phoneEl = document.getElementById("waTargetPhone");
    const threshold = Math.max(0, Number(thEl?.value || 0));
    const { rows, message } = buildLowStockWaMessage(threshold);

    if (rows.length === 0) {
        showToast("Tidak ada stok menipis untuk dikirim.", "info");
        return;
    }

    const phone = invNormalizeWaPhone(phoneEl?.value || "");
    const baseUrl = phone ? `https://wa.me/${phone}` : "https://wa.me/";
    const waUrl = `${baseUrl}?text=${encodeURIComponent(message)}`;

    const win = window.open(waUrl, "_blank", "noopener");
    if (!win) {
        showToast("Popup WhatsApp diblokir browser. Izinkan popup lalu coba lagi.", "warning");
    } else {
        showToast("Membuka WhatsApp dengan daftar stok menipis...", "success");
    }
}
