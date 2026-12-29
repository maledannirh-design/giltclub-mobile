import { auth, db } from "./firebase.js";
import {
  collection,
  query,
  where,
  getDocs,
  getDoc,
  increment,
  doc,
  updateDoc,
  serverTimestamp,
  setDoc,
  deleteField,
  deleteDoc,
  writeBatch,
  runTransaction
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { sendAdminBroadcast } from "./broadcast.js";
import { applyMutation } from "./services/mutationService.js";


/* =====================================================
   RENDER ADMIN PANEL (OPTIMIZED - NO QUOTA SPAM)
===================================================== */
export async function renderAdmin() {

  const content = document.getElementById("content");
  const user = auth.currentUser;
  
  if (!user) return;

  // 🔹 VALIDASI ROLE (1x read aman)
  const userSnap = await getDoc(doc(db, "users", user.uid));
  if (!userSnap.exists()) {
    content.innerHTML = "User tidak ditemukan";
    return;
  }

  const userData = userSnap.data();

  if (userData.role !== "ADMIN" && userData.role !== "SUPERCOACH") {
    content.innerHTML =
      `<div style="padding:20px;">Akses ditolak.</div>`;
    return;
  }

  // 🔹 AMBIL TOPUP PENDING (1x query)
  const snap = await getDocs(
    query(
      collection(db, "walletTransactions"),
      where("status", "==", "PENDING")
    )
  );

  let html = `
    <div class="admin-container">
      <h2>Pending Top Up</h2>
  `;

  if (snap.empty) {

    html += `
      <div style="opacity:.6;margin-bottom:20px;">
        Tidak ada top up pending
      </div>
    `;

  } else {

    for (const docSnap of snap.docs) {

      const d = docSnap.data();

      // 🔥 NO QUERY USER (ANTI QUOTA)
      const username = d.userName || "User";

      html += `
        <div class="admin-trx" id="trx-${docSnap.id}">
          <div>
            <div>${username}</div>
            <div>
              Rp ${Number(d.amount || 0)
                .toLocaleString("id-ID")}
            </div>
          </div>
          <div>
            <button onclick="approveTopup('${docSnap.id}','${d.userId}')">
              Approve
            </button>
            <button onclick="rejectTopup('${docSnap.id}')">
              Reject
            </button>
          </div>
        </div>
      `;
    }
  }

  html += `
  <div class="admin-card">
    <h3>Admin Broadcast</h3>

    <select id="broadcastMode" style="
      width:100%;
      padding:10px;
      border-radius:10px;
      margin-top:10px;
    ">
      <option value="all">All Members</option>
      <option value="manual">Select Members</option>
    </select>

    <div id="memberSelectList" style="
      margin-top:10px;
      max-height:180px;
      overflow-y:auto;
      display:none;
      border:1px solid var(--color-border);
      border-radius:10px;
      padding:8px;
    "></div>

    <textarea 
      id="broadcastMessage" 
      placeholder="Type broadcast message..."
      style="
        width:100%;
        min-height:80px;
        padding:12px;
        border-radius:12px;
        border:1px solid var(--color-border);
        margin-top:12px;
        resize:none;
      "
    ></textarea>

    <button 
      id="sendBroadcastBtn"
      style="
        margin-top:12px;
        width:100%;
        padding:12px;
        border:none;
        border-radius:12px;
        font-weight:600;
        background:var(--color-primary);
        cursor:pointer;
      "
    >
      Send Broadcast
    </button>
  </div>

  <hr style="margin:30px 0;">

  <button id="openFlashAdmin" class="admin-btn">Flash Drop</button>
  <button id="openRewardAdmin" class="admin-btn">Reward GP</button>
  <button id="openProductAdmin" class="admin-btn">Store Products</button>
  <button id="setAllDashboardPublicBtn" class="admin-btn" type="button" style="margin-top:10px;width:100%;">Set All Dashboard Visibility to Public</button>
  <div id="setAllDashboardPublicStatus" style="font-size:12px;line-height:1.5;margin-top:8px;"></div>

  <hr style="margin:30px 0;">

  <div class="admin-card" id="massiveUploadCard">
    <h3>Massive Upload</h3>
    <p style="font-size:13px;opacity:.75;line-height:1.5;">Kelola impor massal dari satu tempat. Pilih template, download CSV, upload file yang sudah diisi, periksa validasi, lalu jalankan impor ke Firestore.</p>

    <button id="downloadTemplateMasterBtn" class="admin-btn" type="button" style="margin-top:10px;">DOWNLOAD TEMPLATE MASTER ▾</button>
    <div id="templateMasterOptions" style="display:none;margin-top:8px;">
      <label for="templateMasterSelect" style="display:block;font-size:13px;margin-bottom:6px;">Pilih template</label>
      <select id="templateMasterSelect" style="width:100%;padding:10px;border-radius:10px;border:1px solid var(--color-border);color:var(--color-text);background:var(--color-card, var(--color-bg));color-scheme:light dark;">
        <option value="massive-schedule" style="color:#173b2a;background:#ffffff;">Upload Massive Schedule</option>
      </select>
      <button id="downloadSelectedTemplateBtn" class="admin-btn" type="button" style="margin-top:8px;">Download Template Terpilih</button>
    </div>

    <hr style="margin:18px 0;">
    <label style="display:block;font-size:13px;margin-bottom:6px;">Upload template yang sudah diisi</label>
    <button id="uploadMassiveTemplateBtn" class="admin-btn" type="button">UPLOAD TEMPLATE</button>
    <input id="massiveTemplateFile" type="file" accept=".csv,text/csv" style="display:none;">
    <div id="massiveTemplateFileName" style="display:none;margin-top:8px;padding:10px;border:1px solid var(--color-border);border-radius:10px;color:var(--color-text);background:var(--color-card, transparent);overflow-wrap:anywhere;font-size:13px;"></div>
    <div id="massiveTemplatePreview" style="font-size:13px;line-height:1.5;margin-top:12px;white-space:pre-wrap;color:var(--color-text);">Belum ada file dipilih.</div>
    <button id="runMassiveTemplateBtn" class="admin-btn" type="button" disabled style="margin-top:12px;opacity:.55;">RUN TEMPLATE</button>
    <div id="massiveTemplateRunStatus" style="font-size:12px;line-height:1.5;margin-top:10px;"></div>
  </div>

  <hr style="margin:30px 0;">

  <div class="admin-card" id="vvipEligibilityManagerCard">
    <h3>VVIP Eligibility Manager</h3>
    <p style="font-size:13px;opacity:.75;line-height:1.5;">Upload Excel dengan tiga kolom: UID, username, vvip_eligibility. Sistem memeriksa UID dan username sebelum perubahan disimpan.</p>
    <input id="vvipEligibilityFile" type="file" accept=".xlsx,.xls,.csv" style="display:none;">
    <button id="vvipEligibilityChooseBtn" class="admin-btn" type="button">UPLOAD EXCEL</button>
    <div id="vvipEligibilityFileName" style="font-size:13px;margin-top:8px;overflow-wrap:anywhere;"></div>
    <div id="vvipEligibilityPreview" style="font-size:13px;line-height:1.6;margin-top:12px;white-space:pre-wrap;">Belum ada file dipilih.</div>
    <button id="vvipEligibilityRunBtn" class="admin-btn" type="button" disabled style="margin-top:12px;opacity:.55;">UPDATE VVIP ELIGIBILITY</button>
    <div id="vvipEligibilityStatus" style="font-size:12px;line-height:1.5;margin-top:10px;"></div>
  </div>

  <hr style="margin:30px 0;">

  <div class="admin-card">
    <h3>Export & Audit Tools</h3>

    <button onclick="exportOnlineLogs()" class="admin-btn" style="margin-top:10px;">
      Export Online Logs
    </button>

    <button onclick="exportMascotNameSubmissions()" class="admin-btn" style="margin-top:10px;">
      Export Sayembara Nama Maskot (Excel)
    </button>

    <button onclick="exportMembersToXLSX()" class="admin-btn" style="margin-top:10px;">
      Export Members (XLSX)
    </button>

    <button onclick="exportFullMutation()" class="admin-btn" style="margin-top:10px;">
      Export Full Wallet Mutations
    </button>

  </div>

  <hr style="margin:30px 0;">
  <div class="admin-card"><h3>Statistics Control</h3><p style="font-size:13px;opacity:.7;line-height:1.5;">Perbarui ringkasan aktivitas publik yang tampil di Teras dan website. Proses hanya berjalan saat tombol ditekan.</p><button id="refreshActivitySummaryBtn" class="admin-btn" style="margin-top:12px;">Refresh Statistic</button><div id="activitySummaryRefreshStatus" style="font-size:12px;margin-top:10px;"></div></div>
  <hr style="margin:30px 0;">
  <div id="adminBalanceAdjustment"></div>
  `;

  content.innerHTML = html;

  // 🔹 EVENT BINDING (AMAN)
  const flashBtn = document.getElementById("openFlashAdmin");
  if (flashBtn) flashBtn.onclick = openFlashAdmin;

  const rewardBtn = document.getElementById("openRewardAdmin");
  if (rewardBtn) rewardBtn.onclick = openRewardAdmin;

  const productBtn = document.getElementById("openProductAdmin");
  if(productBtn) productBtn.onclick = openProductAdmin;

  const setAllDashboardPublicBtn = document.getElementById("setAllDashboardPublicBtn");
  if (setAllDashboardPublicBtn) setAllDashboardPublicBtn.onclick = setAllDashboardVisibilityPublic;

  const refreshActivitySummaryBtn = document.getElementById("refreshActivitySummaryBtn");
  if (refreshActivitySummaryBtn) refreshActivitySummaryBtn.onclick = refreshActivitySummary;

  const downloadTemplateMasterBtn = document.getElementById("downloadTemplateMasterBtn");
  if (downloadTemplateMasterBtn) downloadTemplateMasterBtn.onclick = () => {
    const options = document.getElementById("templateMasterOptions");
    if (!options) return;
    const isOpen = options.style.display !== "none";
    options.style.display = isOpen ? "none" : "block";
    downloadTemplateMasterBtn.textContent = isOpen ? "DOWNLOAD TEMPLATE MASTER ▾" : "DOWNLOAD TEMPLATE MASTER ▴";
  };

  const downloadSelectedTemplateBtn = document.getElementById("downloadSelectedTemplateBtn");
  if (downloadSelectedTemplateBtn) downloadSelectedTemplateBtn.onclick = downloadMassiveTemplate;

  const massiveTemplateFile = document.getElementById("massiveTemplateFile");
  const uploadMassiveTemplateBtn = document.getElementById("uploadMassiveTemplateBtn");
  if (uploadMassiveTemplateBtn && massiveTemplateFile) uploadMassiveTemplateBtn.onclick = () => massiveTemplateFile.click();
  if (massiveTemplateFile) massiveTemplateFile.onchange = handleMassiveTemplateFile;

  const runMassiveTemplateBtn = document.getElementById("runMassiveTemplateBtn");
  if (runMassiveTemplateBtn) runMassiveTemplateBtn.onclick = runMassiveTemplate;
  const vvipFileInput = document.getElementById("vvipEligibilityFile");
  const vvipChooseBtn = document.getElementById("vvipEligibilityChooseBtn");
  const vvipRunBtn = document.getElementById("vvipEligibilityRunBtn");
  if (vvipChooseBtn && vvipFileInput) vvipChooseBtn.onclick = () => vvipFileInput.click();
  if (vvipFileInput) vvipFileInput.onchange = handleVvipEligibilityFile;
  if (vvipRunBtn) vvipRunBtn.onclick = runVvipEligibilityUpdate;


  document.getElementById("adminBalanceAdjustment").innerHTML = `
  <div class="admin-card">
    <h3>Manual Adjustment</h3>

    <button id="loadUsersBtn" class="admin-btn">
      Load Users
    </button>

    <div id="adjustForm" style="display:none;"></div>
  </div>
`;

document.getElementById("loadUsersBtn").onclick = async () => {
  await renderBalanceAdjustmentPanel();
  document.getElementById("adjustForm").style.display = "block";
};

  document.getElementById("adminBalanceAdjustment").insertAdjacentHTML("beforebegin", `
    <section class="admin-card gmtc-membership-grant-admin" id="adminMembershipGrantCard">
      <h3>Membership Management</h3>
      <p>Berikan membership Regular atau VVIP secara manual kepada member. Masa berlaku ditetapkan sampai 31 December 2027.</p>
      <button type="button" class="admin-btn" id="loadGrantMembersBtn">LOAD MEMBERS</button>
      <div class="gmtc-membership-grant-form">
        <label>Assign To
          <select id="grantMembershipMember">
            <option value="">Load members terlebih dahulu</option>
          </select>
        </label>
        <label>Membership Type
          <select id="grantMembershipType">
            <option value="VVIP">VVIP</option>
            <option value="MEMBER">Regular</option>
          </select>
        </label>
        <label>Card Name
          <input id="grantMembershipCardName" maxlength="28" placeholder="Nama pada kartu">
        </label>
        <div class="gmtc-membership-grant-expiry">Valid until: <strong>31 December 2027</strong></div>
        <button type="button" class="admin-btn" id="grantMembershipBtn" disabled>GRANT MEMBERSHIP</button>
        <div id="grantMembershipStatus" role="status"></div>
      </div>
    </section>
    <section class="admin-card gmtc-invoice-admin">
      <h3>Invoice Management</h3>
      <div class="gmtc-invoice-tabs">
        <button type="button" id="invoiceCreateTab" class="admin-btn">Create Invoice</button>
        <button type="button" id="invoiceStatusTab" class="admin-btn">Invoice Status</button>
      </div>
      <div id="invoiceAdminWorkspace">
        <div class="gmtc-invoice-grid">
          <label>Invoice Number <input id="invoiceNumberInput" maxlength="80" placeholder="GTX-PC-2027-B0301"></label>
          <label>Assign To <select id="invoiceMemberSelect"><option value="">Pilih satu member</option></select></label>
          <label class="gmtc-invoice-wide">Short Description <input id="invoiceShortDescription" maxlength="140" placeholder="Private Tennis Class — Batch 03"></label>
          <label class="gmtc-invoice-wide">Class Description <textarea id="invoiceClassDescription" rows="4" placeholder="Private Tennis Class&#10;Paket: 8x Meets&#10;Program: Upper Beginner to Intermediate&#10;Outdoor"></textarea></label>
          <label>Subtotal (Rp) <input id="invoiceSubtotal" type="number" min="0" step="1" value="0"></label>
        </div>
        <div class="gmtc-invoice-items-head"><strong>Additional Items</strong><button type="button" id="invoiceAddItem">+ Add Item</button></div>
        <div id="invoiceItemsList"></div>
        <div class="gmtc-invoice-total" id="invoiceTotalPreview">Total: Rp 0</div>
        <div class="gmtc-invoice-actions">
          <button type="button" id="invoicePreviewBtn" class="admin-btn">Preview Invoice</button>
          <button type="button" id="invoiceSaveBtn" class="admin-btn" disabled>Save &amp; Send</button>
        </div>
        <div id="invoicePreviewArea"></div>
      </div>
    </section>
  `);
  initInvoiceAdmin();
  initAdminMembershipGrant();

  await initBroadcastUI();
}


async function setAllDashboardVisibilityPublic() {
  const btn = document.getElementById("setAllDashboardPublicBtn");
  const status = document.getElementById("setAllDashboardPublicStatus");
  if (!btn || !status) return;
  if (!confirm("Ubah Dashboard Visibility semua user menjadi Public? Pengaturan privacy.dashboardVisibility seluruh user akan ditimpa.")) return;
  btn.disabled = true;
  status.textContent = "Memuat daftar user...";
  let updated = 0;
  try {
    const usersSnap = await getDocs(collection(db, "users"));
    const docs = usersSnap.docs;
    for (let i = 0; i < docs.length; i += 450) {
      const batch = writeBatch(db);
      docs.slice(i, i + 450).forEach(userDoc => {
        batch.update(userDoc.ref, { "privacy.dashboardVisibility": "public" });
      });
      await batch.commit();
      updated += docs.slice(i, i + 450).length;
      status.textContent = "Berhasil memperbarui " + updated + " dari " + docs.length + " user...";
    }
    status.textContent = "Selesai. Dashboard Visibility disetel Public untuk " + updated + " user.";
  } catch (error) {
    console.error("Gagal mengatur Dashboard Visibility massal:", error);
    status.textContent = "Gagal setelah " + updated + " user. Periksa izin Firestore Rules. " + (error.message || "");
    alert("Perubahan belum tentu selesai untuk semua user. " + updated + " user berhasil diproses sebelum error.");
  } finally {
    btn.disabled = false;
  }
}


let parsedVvipEligibilityRows = [];

// Spreadsheet header vvip_eligibility maps to the existing Firestore field
// "vvip eligibility", which is the field checked by membership.js.
async function handleVvipEligibilityFile(event) {
  const file = event.target.files?.[0];
  const preview = document.getElementById("vvipEligibilityPreview");
  const fileName = document.getElementById("vvipEligibilityFileName");
  const runBtn = document.getElementById("vvipEligibilityRunBtn");
  const status = document.getElementById("vvipEligibilityStatus");
  parsedVvipEligibilityRows = [];
  if (runBtn) { runBtn.disabled = true; runBtn.style.opacity = ".55"; }
  if (status) status.textContent = "";
  if (fileName) fileName.textContent = file ? "File dipilih: " + file.name : "";
  if (!file) { if (preview) preview.textContent = "Belum ada file dipilih."; return; }
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
    if (preview) preview.textContent = "Format tidak didukung. Gunakan XLSX, XLS, atau CSV.";
    return;
  }
  if (preview) preview.textContent = "Membaca file dan memeriksa data user...";
  try {
    const XLSX = await import("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm");
    let workbook;
    if (/\.csv$/i.test(file.name)) workbook = XLSX.read(await file.text(), { type: "string" });
    else workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) throw new Error("Sheet pertama tidak ditemukan.");
    const records = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });
    if (!records.length) throw new Error("File tidak memiliki baris data.");
    const norm = value => String(value ?? "").trim().toLowerCase();
    const headers = Object.keys(records[0]).map(norm);
    const required = ["uid", "username", "vvip_eligibility"];
    const missing = required.filter(header => !headers.includes(header));
    if (missing.length) throw new Error("Kolom wajib tidak ditemukan: " + missing.join(", "));
    const seen = new Set();
    const errors = [];
    const rows = records.map((record, index) => {
      const values = {};
      Object.entries(record).forEach(([key, value]) => values[norm(key)] = String(value ?? "").trim());
      const row = { rowNumber: index + 2, uid: values.uid || "", username: values.username || "", eligibility: norm(values.vvip_eligibility), userRef: null, valid: true };
      if (!row.uid || !row.username) { errors.push("Baris " + row.rowNumber + ": UID dan username wajib diisi."); row.valid = false; }
      if (!["yes", "no"].includes(row.eligibility)) { errors.push("Baris " + row.rowNumber + ": vvip_eligibility hanya boleh yes atau no."); row.valid = false; }
      if (row.uid && seen.has(row.uid)) { errors.push("Baris " + row.rowNumber + ": UID duplikat."); row.valid = false; }
      if (row.uid) seen.add(row.uid);
      return row;
    }).filter(row => row.uid || row.username || row.eligibility);

    for (const row of rows) {
      if (!row.valid) continue;
      try {
        const userRef = doc(db, "users", row.uid);
        const userSnap = await getDoc(userRef);
        if (!userSnap.exists()) {
          errors.push("Baris " + row.rowNumber + ": UID tidak ditemukan di Firestore.");
          row.valid = false;
          continue;
        }
        const actualUsername = norm(userSnap.data()?.username);
        if (!actualUsername || actualUsername !== norm(row.username)) {
          errors.push("Baris " + row.rowNumber + ": username tidak cocok dengan UID.");
          row.valid = false;
          continue;
        }
        row.userRef = userRef;
      } catch (error) {
        errors.push("Baris " + row.rowNumber + ": gagal memeriksa UID - " + (error.message || "Firestore error"));
        row.valid = false;
      }
    }
    const validRows = rows.filter(row => row.valid && row.userRef);
    parsedVvipEligibilityRows = errors.length ? [] : validRows;
    if (preview) preview.textContent = "Total baris: " + rows.length + "\nLolos validasi: " + validRows.length + "\nTidak valid: " + (rows.length - validRows.length) +
      (errors.length ? "\n\nPerbaiki file sebelum update:\n• " + errors.slice(0, 15).join("\n• ") + (errors.length > 15 ? "\n• ...dan " + (errors.length - 15) + " kesalahan lainnya." : "") : "\n\nSemua data valid. Belum ada perubahan yang disimpan.");
    if (runBtn && validRows.length && errors.length === 0) { runBtn.disabled = false; runBtn.style.opacity = "1"; }
  } catch (error) {
    parsedVvipEligibilityRows = [];
    if (preview) preview.textContent = error.message || "Gagal membaca file Excel.";
  }
}

async function runVvipEligibilityUpdate() {
  const runBtn = document.getElementById("vvipEligibilityRunBtn");
  const status = document.getElementById("vvipEligibilityStatus");
  if (!runBtn || !status || !parsedVvipEligibilityRows.length) return;
  const rows = [...parsedVvipEligibilityRows];
  if (!confirm("Konfirmasi update " + rows.length + " user? Hanya field Firestore 'vvip eligibility' yang akan diubah.")) return;
  runBtn.disabled = true;
  runBtn.textContent = "Memproses...";
  status.textContent = "Menyimpan perubahan ke Firestore...";
  let updated = 0;
  try {
    for (let i = 0; i < rows.length; i += 450) {
      const chunk = rows.slice(i, i + 450);
      const batch = writeBatch(db);
      chunk.forEach(row => batch.update(row.userRef, { "vvip eligibility": row.eligibility }));
      await batch.commit();
      updated += chunk.length;
    }
    status.textContent = "Selesai. " + updated + " user berhasil diperbarui. Field lain tidak diubah.";
    parsedVvipEligibilityRows = [];
    const preview = document.getElementById("vvipEligibilityPreview");
    if (preview) preview.textContent += "\n\nUPDATE BERHASIL: " + updated + " user.";
    alert("VVIP eligibility berhasil diperbarui untuk " + updated + " user.");
  } catch (error) {
    console.error("VVIP eligibility import failed:", error);
    status.textContent = "Update gagal setelah " + updated + " user diproses. " + (error.message || "Periksa koneksi dan Firestore Rules.");
    alert(status.textContent);
  } finally {
    runBtn.disabled = true;
    runBtn.style.opacity = ".55";
    runBtn.textContent = "UPDATE VVIP ELIGIBILITY";
  }
}

const MASSIVE_SCHEDULE_HEADERS = [
  "sportType", "date", "startTime", "endTime", "tier", "sessionType", "mode",
  "maxPlayers", "court", "pricePerHour", "racketStock", "racketPrice", "notes",
  "cashbackMember", "cashbackVerified", "cashbackVVIP",
  ...Array.from({ length: 30 }, (_, index) => `playerName${index + 1}`),
  "status"
];

let parsedMassiveScheduleRows = [];

function downloadMassiveTemplate() {
  const selected = document.getElementById("templateMasterSelect")?.value;
  if (selected !== "massive-schedule") {
    alert("Template belum tersedia.");
    return;
  }
  const csv = MASSIVE_SCHEDULE_HEADERS.join(",") + "\r\n";
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "GMTC_Massive_Schedule_Template.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function parseCSV(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field.length === 0) quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some(value => value.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some(value => value.trim() !== "")) rows.push(row);
  if (quoted) throw new Error("Ada tanda kutip CSV yang belum ditutup.");
  return rows;
}

function handleMassiveTemplateFile(event) {
  const file = event.target.files?.[0];
  const preview = document.getElementById("massiveTemplatePreview");
  const fileNameDisplay = document.getElementById("massiveTemplateFileName");
  const runBtn = document.getElementById("runMassiveTemplateBtn");
  const status = document.getElementById("massiveTemplateRunStatus");
  parsedMassiveScheduleRows = [];
  if (runBtn) { runBtn.disabled = true; runBtn.style.opacity = ".55"; }
  if (status) status.textContent = "";
  if (fileNameDisplay) {
    fileNameDisplay.style.display = file ? "block" : "none";
    fileNameDisplay.textContent = file ? "File dipilih: " + file.name : "";
  }
  if (!file) {
    if (preview) preview.textContent = "Belum ada file dipilih.";
    return;
  }
  if (!file.name.toLowerCase().endsWith(".csv")) {
    if (preview) preview.textContent = "Format belum didukung. Gunakan file CSV hasil download template.";
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const rows = parseCSV(String(reader.result || ""));
      if (rows.length < 2) throw new Error("File hanya berisi header. Isi minimal satu baris jadwal.");
      const headers = rows[0].map(value => value.trim());
      const missing = MASSIVE_SCHEDULE_HEADERS.filter(header => !headers.includes(header));
      if (missing.length) throw new Error("Header wajib tidak ditemukan: " + missing.join(", "));
      const dataRows = rows.slice(1);
      const errors = [];
      parsedMassiveScheduleRows = dataRows.map((values, index) => {
        const item = Object.fromEntries(headers.map((header, column) => [header, (values[column] || "").trim()]));
        const rowNumber = index + 2;
        const dateOK = /^\d{4}-\d{2}-\d{2}$/.test(item.date) && !Number.isNaN(Date.parse(item.date + "T00:00:00"));
        const timeOK = value => /^([01]?\d|2[0-3]):[0-5]\d$/.test(value);
        const max = Number(item.maxPlayers);
        if (!dateOK) errors.push("Baris " + rowNumber + ": date harus YYYY-MM-DD.");
        if (!timeOK(item.startTime) || !timeOK(item.endTime) || item.endTime <= item.startTime) errors.push("Baris " + rowNumber + ": jam harus HH:MM dan jam selesai setelah jam mulai.");
        if (!Number.isInteger(max) || max <= 0) errors.push("Baris " + rowNumber + ": maxPlayers harus bilangan bulat di atas 0.");
        if (!item.tier || !item.sessionType || !item.mode || !item.court) errors.push("Baris " + rowNumber + ": tier, sessionType, mode, dan court wajib diisi.");
        if (!["Mabar", "Drill", "Drill + Mabar"].includes(item.sessionType)) errors.push("Baris " + rowNumber + ": sessionType harus Mabar, Drill, atau Drill + Mabar.");
        if (!["reguler", "semi-private", "private"].includes(item.mode.toLowerCase())) errors.push("Baris " + rowNumber + ": mode harus reguler, semi-private, atau private.");
        if (item.status && !["open", "closed", "cancelled"].includes(item.status.toLowerCase())) errors.push("Baris " + rowNumber + ": status harus open, closed, atau cancelled.");
        for (const field of ["pricePerHour", "racketStock", "racketPrice", "cashbackMember", "cashbackVerified", "cashbackVVIP"]) {
          if (item[field] !== "" && (!Number.isFinite(Number(item[field])) || Number(item[field]) < 0)) errors.push("Baris " + rowNumber + ": " + field + " harus angka nol atau lebih.");
        }
        return { rowNumber, item, valid: dateOK && timeOK(item.startTime) && timeOK(item.endTime) && item.endTime > item.startTime && Number.isInteger(max) && max > 0 && !!item.tier && !!item.sessionType && !!item.mode && !!item.court };
      }).filter(row => Object.values(row.item).some(value => value !== ""));
      const validRows = parsedMassiveScheduleRows.filter(row => row.valid);
      if (preview) {
        preview.textContent = "File: " + file.name + "\nBaris data: " + parsedMassiveScheduleRows.length + "\nBaris lolos pemeriksaan dasar: " + validRows.length + "\n" +
          (errors.length ? "\nPerlu diperbaiki sebelum Run Template:\n• " + errors.slice(0, 12).join("\n• ") + (errors.length > 12 ? "\n• ...dan " + (errors.length - 12) + " kesalahan lain." : "") : "Semua baris lolos pemeriksaan dasar.");
      }
      if (runBtn && parsedMassiveScheduleRows.length && errors.length === 0) {
        runBtn.disabled = false;
        runBtn.style.opacity = "1";
      }
      if (errors.length) parsedMassiveScheduleRows = [];
    } catch (error) {
      parsedMassiveScheduleRows = [];
      if (preview) preview.textContent = error.message || "Gagal membaca CSV.";
    }
  };
  reader.onerror = () => {
    parsedMassiveScheduleRows = [];
    if (preview) preview.textContent = "File tidak dapat dibaca.";
  };
  reader.readAsText(file, "UTF-8");
}

async function runMassiveTemplate() {
  const runBtn = document.getElementById("runMassiveTemplateBtn");
  const status = document.getElementById("massiveTemplateRunStatus");
  if (!runBtn || !status || !parsedMassiveScheduleRows.length) return;
  const rows = [...parsedMassiveScheduleRows];
  const valid = rows.every(row => row.valid);
  if (!valid) {
    alert("Template memiliki baris yang tidak valid. Perbaiki file dan upload ulang.");
    return;
  }
  if (!confirm("Buat " + rows.length + " jadwal baru ke Firestore? Proses ini tidak mengedit atau menghapus jadwal yang sudah ada.")) return;

  runBtn.disabled = true;
  runBtn.textContent = "Memproses...";
  status.style.color = "#64748b";
  let created = 0;
  try {
    const batches = [];
    for (let i = 0; i < rows.length; i += 450) batches.push(rows.slice(i, i + 450));
    for (const batchRows of batches) {
      const batch = writeBatch(db);
      for (const row of batchRows) {
        const s = row.item;
        const maxPlayers = Number(s.maxPlayers);
        const ref = doc(collection(db, "schedules"));
        batch.set(ref, {
          sportType: s.sportType || "tennis",
          date: s.date,
          startTime: s.startTime,
          endTime: s.endTime,
          tier: s.tier,
          sessionType: s.sessionType,
          mode: s.mode,
          maxPlayers,
          slots: maxPlayers,
          court: s.court,
          hostId: auth.currentUser.uid,
          coaches: [],
          pricePerHour: Number(s.pricePerHour || 0),
          racketStock: Number(s.racketStock || 0),
          racketPrice: Number(s.racketPrice || 0),
          notes: s.notes || "",
          status: (s.status || "open").trim().toLowerCase(),
          createdAt: serverTimestamp(),
          cashbackMember: Number(s.cashbackMember || 0),
          cashbackVerified: Number(s.cashbackVerified || 0),
          cashbackVVIP: Number(s.cashbackVVIP || 0),
          manualSlotNames: Array.from({ length: 30 }, (_, index) => String(s[`playerName${index + 1}`] || "").trim()).slice(0, maxPlayers),
          importSource: "massive-schedule"
        });
      }
      await batch.commit();
      created += batchRows.length;
      status.textContent = "Berhasil membuat " + created + " dari " + rows.length + " jadwal...";
    }
    status.style.color = "#16803d";
    status.textContent = "Import selesai. Success: " + created + " row. Gagal: " + (rows.length - created) + " row.";
    const preview = document.getElementById("massiveTemplatePreview");
    if (preview) preview.textContent += "\n\nImpor selesai: " + created + " jadwal dibuat.";
    parsedMassiveScheduleRows = [];
    const fileInput = document.getElementById("massiveTemplateFile");
    if (fileInput) fileInput.value = "";
  } catch (error) {
    console.error("Massive schedule upload failed:", error);
    status.style.color = "#dc2626";
    status.textContent = "Import berhenti. Success: " + created + " row. Gagal: " + (rows.length - created) + " row belum berhasil diimport. " + (created ? "Sebagian data sudah masuk; jangan langsung menjalankan ulang seluruh file agar tidak membuat duplikat. " : "") + "Detail: " + (error.message || "gagal menyimpan.");
  } finally {
    runBtn.disabled = true;
    runBtn.textContent = "RUN TEMPLATE";
    runBtn.style.opacity = ".55";
  }
}

async function refreshActivitySummary(){
  const btn=document.getElementById("refreshActivitySummaryBtn"), status=document.getElementById("activitySummaryRefreshStatus");
  if(!btn||!status||!confirm("Hitung ulang Activity Summary dari koleksi schedules sekarang?")) return;
  btn.disabled=true; btn.textContent="Refreshing..."; status.style.color="#64748b"; status.textContent="Membaca data jadwal...";
  try{
    const snap=await getDocs(collection(db,"schedules"));
    const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Makassar",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
    const v=Object.fromEntries(parts.map(p=>[p.type,p.value])), todayWita=`${v.year}-${v.month}-${v.day}`;
    const mins=(startTime,endTime)=>{
      const parse=x=>{if(typeof x!=="string")return NaN;const m=x.match(/^(\d{1,2}):(\d{2})/);return m?Number(m[1])*60+Number(m[2]):NaN;};
      const duration=parse(endTime)-parse(startTime);return Number.isFinite(duration)&&duration>0&&duration<=1440?duration:0;
    };
    let sessionsHosted=0,playerAttendances=0,courtMinutesPlayed=0;
    snap.forEach(item=>{
      const s=item.data(); if(typeof s.date!=="string"||!s.date||s.date>todayWita)return;
      const max=Number(s.maxPlayers),remaining=Number(s.slots);if(!Number.isFinite(max)||!Number.isFinite(remaining))return;
      const filled=Math.max(0,Math.min(max,max-remaining));if(filled<=0)return;
      sessionsHosted++;playerAttendances+=filled;courtMinutesPlayed+=mins(s.startTime,s.endTime);
    });
    const courtHoursPlayed=Math.round(courtMinutesPlayed/60*10)/10;
    await setDoc(doc(db,"websiteStats","ActivitySummary"),{
      sessionsHosted,playerAttendances,courtHoursPlayed,source:"schedules",
      attendanceDefinition:"sum(maxPlayers - slots) for past sessions with at least one filled slot",
      generatedAt:serverTimestamp(),generatedDateWita:todayWita,
      scheduleDocumentsScanned:snap.size,refreshedBy:auth.currentUser?.uid||null
    });
    status.style.color="#16803d";status.textContent=`Berhasil: ${sessionsHosted} sesi, ${playerAttendances} player attendances, ${courtHoursPlayed} jam lapangan. Teras publik dan website akan membaca ringkasan ini.`;
  }catch(error){
    console.error("Refresh Activity Summary failed:",error);status.style.color="#dc2626";status.textContent="Gagal refresh. Periksa kuota Firestore dan izin akses, lalu coba lagi.";
  }finally{btn.disabled=false;btn.textContent="Refresh Statistic";}
}

/* =====================================================
   BALANCE ADJUSTMENT (NEW ENGINE)
===================================================== */
async function renderBalanceAdjustmentPanel() {

  const container =
    document.getElementById("adminBalanceAdjustment");
  if (!container) return;

  const usersSnap = await getDocs(collection(db, "users"));

  let options = "";

  usersSnap.forEach(docSnap => {
    const u = docSnap.data();
    options += `
      <option value="${docSnap.id}">
        ${u.username || u.fullName || docSnap.id}
      </option>
    `;
  });

  container.innerHTML = `
    <div class="admin-card">
      <h3>Manual Adjustment</h3>

      <label>User</label>
      <select id="adjustUser">${options}</select>

      <label>Asset</label>
      <select id="adjustAsset">
        <option value="RUPIAH">Saldo (Rupiah)</option>
        <option value="GPOINT">GPoint</option>
      </select>

      <label>Adjustment (+ / -)</label>
      <input type="number" id="adjustAmount"
             placeholder="50000 atau -2000">

      <label>Reason</label>
      <input type="text" id="adjustReason"
             placeholder="Detail alasan">

      <button id="saveAdjustment"
              class="admin-btn">
        Simpan Adjustment
      </button>
    </div>
  `;

  document
    .getElementById("saveAdjustment")
    .onclick = handleBalanceAdjustment;
}

/* =====================================================
   HANDLE ADJUSTMENT (FINAL LEDGER ENGINE)
===================================================== */
async function handleBalanceAdjustment() {

  try {

    const userId =
      document.getElementById("adjustUser").value;

    const asset =
      document.getElementById("adjustAsset").value;

    const amount =
      Number(document.getElementById("adjustAmount").value || 0);

    const reason =
      document.getElementById("adjustReason").value;

    if (!amount)
      return alert("Masukkan nominal adjustment.");

    await applyMutation({
      userId,
      asset,
      mutationType: "ADMIN_ADJUSTMENT",
      amount,
      description: reason || "Manual Adjustment",
      createdBy: auth.currentUser.uid
    });

    alert("Adjustment berhasil");
    renderAdmin();
    

  } catch(error){
    alert(error.message || "Gagal adjustment");
  }
}

async function initBroadcastUI(){

  const modeSelect = document.getElementById("broadcastMode");
  const memberListDiv = document.getElementById("memberSelectList");
  const btn = document.getElementById("sendBroadcastBtn");
  const textarea = document.getElementById("broadcastMessage");

  // 🔥 CACHE (manual only)
  let usersSnap = null;
  let usersLoaded = false;

  // =========================
  // MODE CHANGE
  // =========================
  modeSelect.onchange = async ()=>{

    // =========================
    // 🔹 MANUAL MODE
    // =========================
    if(modeSelect.value === "manual"){

      memberListDiv.style.display = "block";

      // 🔥 LOAD SEKALI SAJA (manual only)
      if(!usersLoaded){

        memberListDiv.innerHTML = "Loading members...";

        try{

          usersSnap = await getDocs(collection(db,"users"));

          let memberHTML = "";

          usersSnap.forEach(docSnap=>{
            const data = docSnap.data();
            const uid = docSnap.id;

            memberHTML += `
              <div style="margin-bottom:6px;">
                <label style="cursor:pointer;">
                  <input type="checkbox" value="${uid}" class="broadcast-user-checkbox" />
                  ${data.fullName || data.username || "User"}
                </label>
              </div>
            `;
          });

          memberListDiv.innerHTML = memberHTML;
          usersLoaded = true;

        }catch(err){
          console.error(err);
          memberListDiv.innerHTML = "Gagal load users";
        }
      }

    } 
    
    // =========================
    // 🔹 ALL MODE
    // =========================
    else {
      memberListDiv.style.display = "none";
    }
  };

  // =========================
  // SEND BUTTON
  // =========================
  btn.onclick = async ()=>{

    const message = textarea.value.trim();

    if(!message){
      alert("Message tidak boleh kosong");
      return;
    }

    if(btn.disabled) return;

    btn.disabled = true;
    btn.textContent = "Sending...";

    let targetUids = null; // 🔥 default = ALL

    try{

      console.log("MODE:", modeSelect.value);

      // =========================
      // 🔹 MANUAL MODE
      // =========================
      if(modeSelect.value === "manual"){

        targetUids = [];

        document
          .querySelectorAll(".broadcast-user-checkbox:checked")
          .forEach(cb=>{
            targetUids.push(cb.value);
          });

        if(targetUids.length === 0){
          throw new Error("Pilih minimal 1 member");
        }
      }

      // =========================
      // 🔹 ALL MODE
      // =========================
      else{
        // 🔥 tidak load users lagi
        targetUids = null;
      }

      console.log("TARGET:", targetUids ? targetUids.length : "ALL");

      // =========================
      // 🔥 TIMEOUT GUARD
      // =========================
      const timeout = new Promise((_, reject)=>
        setTimeout(()=>reject(new Error("Timeout kirim broadcast")), 15000)
      );

      await Promise.race([
        sendAdminBroadcast(message, targetUids),
        timeout
      ]);

      // =========================
      // SUCCESS
      // =========================
      textarea.value = "";
      btn.textContent = "Sent ✔";

      console.log("Broadcast success");

      setTimeout(()=>{
        btn.textContent = "Send Broadcast";
      },1500);

    }catch(err){

      console.error("Broadcast error:", err);

      alert(err.message || "Gagal kirim broadcast");

      btn.textContent = "Error";

      setTimeout(()=>{
        btn.textContent = "Send Broadcast";
      },2000);
    }

    btn.disabled = false;
  };

  // 🔥 AUTO TRIGGER FIRST STATE
  modeSelect.dispatchEvent(new Event("change"));
}

/* =====================================================
   EXPORT FUNCTIONS (RAPI & AMAN)
===================================================== */

function downloadCSV(filename, rows) {

  const csvContent = rows
    .map(row =>
      row
        .map(val => `"${String(val ?? "").replace(/"/g,'""')}"`)
        .join(",")
    )
    .join("\n");

  const blob = new Blob(
    [csvContent],
    { type: "text/csv;charset=utf-8;" }
  );

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;

  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}


/* =====================================================
   EXPORT MASCOT NAMING CONTEST SUBMISSIONS
===================================================== */
window.exportMascotNameSubmissions = async function(){
  try{
    const btn = document.querySelector('button[onclick="exportMascotNameSubmissions()"]');
    if(btn){
      btn.disabled = true;
      btn.textContent = "Mengambil data sayembara...";
    }

    const snap = await getDocs(collection(db, "mascotNameSubmissions"));
    if(snap.empty){
      alert("Belum ada usulan nama maskot yang tersimpan.");
      return;
    }

    const rows = [[
      "Submission ID",
      "Nama Usulan",
      "Alasan Memilih Nama",
      "Pilihan Hadiah",
      "Status",
      "User ID",
      "Tanggal Submit"
    ]];

    snap.forEach(docSnap => {
      const d = docSnap.data();
      const createdAt = d.createdAt?.toDate
        ? d.createdAt.toDate().toISOString()
        : (d.createdAt instanceof Date ? d.createdAt.toISOString() : (d.createdAt || ""));
      rows.push([
        docSnap.id,
        d.name || "",
        d.reason || "",
        d.prize || "",
        d.status || "pending",
        d.userId || "",
        createdAt
      ]);
    });

    // UTF-8 BOM helps Excel display Indonesian characters correctly.
    downloadCSV("sayembara_nama_maskot_gmtc.csv", [["\uFEFF" + rows[0][0], ...rows[0].slice(1)], ...rows.slice(1)]);
    alert("Berhasil mengekspor " + snap.size + " usulan nama maskot.");
  }catch(error){
    console.error("Export mascot submissions failed:", error);
    alert("Gagal mengekspor sayembara nama maskot. Periksa koneksi dan izin akses Admin.");
  }finally{
    const btn = document.querySelector('button[onclick="exportMascotNameSubmissions()"]');
    if(btn){
      btn.disabled = false;
      btn.textContent = "Export Sayembara Nama Maskot (Excel)";
    }
  }
};

/* =====================================================
   EXPORT BOOKING HISTORY
===================================================== */

window.exportBookingHistory = async function(){

  const snap =
    await getDocs(collection(db,"bookings"));

  let rows = [[
    "BookingID",
    "UID",
    "SessionPrice",
    "RacketTotal",
    "TotalPrice",
    "Status",
    "Attendance"
  ]];

  snap.forEach(docSnap => {

    const d = docSnap.data();

    rows.push([
      docSnap.id,
      d.userId || "",
      d.sessionPrice || 0,
      d.racketTotal || 0,
      d.price || 0,
      d.status || "",
      d.attendance === true ? "YES" : "NO"
    ]);
  });

  downloadCSV("booking_history.csv", rows);
};

window.exportMembersToXLSX = async function(){

  const btn = document.querySelector('button[onclick="exportMembersToXLSX()"]');

  try{
    if(btn){
      btn.disabled = true;
      btn.textContent = "Mengambil data members...";
    }

    const snap = await getDocs(collection(db, "users"));

    if(snap.empty){
      alert("Tidak ada data user");
      return;
    }

    // Kumpulkan semua field level teratas dari seluruh dokumen users.
    // Dengan demikian header baru otomatis ikut tanpa perlu daftar manual.
    const fieldSet = new Set();

    snap.forEach(docSnap => {
      Object.keys(docSnap.data() || {}).forEach(key => fieldSet.add(key));
    });

    // Keep the VVIP eligibility column visible even before it has been
    // populated on any user document. All other fields remain fully dynamic.
    fieldSet.add("vvip eligibility");

    const fields = Array.from(fieldSet).sort();
    const headers = ["UID", ...fields];
    const phoneColumnIndexes = headers
      .map((header, index) => ({ header, index }))
      .filter(item => /phone|mobile|whatsapp|telephone|telp|nomor.?hp|no.?hp|^wa$/i.test(item.header))
      .map(item => item.index);

    const rows = [headers];

    snap.forEach(docSnap => {
      const data = docSnap.data() || {};
      const row = [String(docSnap.id)];

      fields.forEach(field => {
        let value = data[field];

        // Legacy user documents without this field are exported as "no".
        if(field === "vvip eligibility" && (value === undefined || value === null || value === "")){
          value = "no";
        }

        if(value && typeof value.toDate === "function"){
          value = value.toDate().toLocaleString("id-ID");
        }else if(value instanceof Date){
          value = value.toLocaleString("id-ID");
        }else if(typeof value === "object" && value !== null){
          value = JSON.stringify(value);
        }else if(value === true){
          value = "YES";
        }else if(value === false){
          value = "NO";
        }

        row.push(value ?? "");
      });

      // Nomor telepon dipaksa menjadi string sebelum masuk ke workbook.
      phoneColumnIndexes.forEach(index => {
        const value = row[index];
        if(value !== "" && value !== null && value !== undefined){
          row[index] = String(value);
        }
      });

      rows.push(row);
    });

    // Load SheetJS only when this export is requested; tidak menambah beban awal aplikasi.
    const XLSX = await import("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm");
    const worksheet = XLSX.utils.aoa_to_sheet(rows);

    // Kunci kolom UID dan nomor HP sebagai teks agar Excel tidak mengubahnya
    // menjadi scientific notation atau membuang nol di depan.
    const textColumnIndexes = [0, ...phoneColumnIndexes];
    for(let rowIndex = 1; rowIndex < rows.length; rowIndex++){
      textColumnIndexes.forEach(columnIndex => {
        const address = XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex });
        const cell = worksheet[address];
        if(cell && cell.v !== undefined && cell.v !== null && cell.v !== ""){
          cell.t = "s";
          cell.v = String(cell.v);
          cell.z = "@";
        }
      });
    }

    worksheet["!cols"] = headers.map((header, index) => ({
      wch: Math.min(
        Math.max(
          String(header).length + 3,
          ...rows.slice(1, Math.min(rows.length, 101)).map(row => String(row[index] ?? "").length + 2)
        ),
        40
      )
    }));

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "MEMBERS");

    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    XLSX.writeFile(workbook, `gmtc_members_master_${dateStamp}.xlsx`);

    alert("Berhasil mengekspor " + snap.size + " member dengan " + fields.length + " field.");
  }
  catch(err){
    console.error("Export members XLSX failed:", err);
    alert("Gagal export members ke XLSX. Periksa koneksi internet dan izin akses Admin.");
  }
  finally{
    if(btn){
      btn.disabled = false;
      btn.textContent = "Export Members (XLSX)";
    }
  }

};

/* =====================================================
   EXPORT FULL MUTATION
===================================================== */

window.exportFullMutation = async function(){

  const snap = await getDocs(collection(db,"walletMutations"));

  let rows = [[
    "CreatedAt",
    "UserId",
    "MutationType",
    "Asset",
    "Amount",
    "BalanceAfter",
    "ReferenceId",
    "Description",
    "CreatedBy"
  ]];

  snap.forEach(docSnap => {

    const d = docSnap.data();

    rows.push([
      d.createdAt?.toDate?.().toLocaleString("id-ID") || "",
      d.userId || "",
      d.mutationType || "",
      d.asset || "",
      d.amount || 0,
      d.balanceAfter ?? "",
      d.referenceId || "",
      d.description || "",
      d.createdBy || ""
    ]);

  });

  downloadCSV("wallet_mutations_full.csv", rows);

};

/* =====================================================
   EXPORT ONLINE LOGS
===================================================== */

window.exportOnlineLogs = async function(){

  const snap =
    await getDocs(collection(db,"onlineLogs"));

  let rows = [[
    "Timestamp",
    "UID",
    "Username",
    "Device",
    "Page"
  ]];

  snap.forEach(docSnap => {

    const d = docSnap.data();

    rows.push([
      d.timestamp?.toDate?.()
        ?.toLocaleString("id-ID") || "",
      d.uid || "",
      d.username || "",
      d.device || "",
      d.page || ""
    ]);

  });

  downloadCSV("online_logs.csv", rows);

};


window.openProductAdmin = async function(){

  const { renderProductAdmin } =
    await import("./store/product-admin.js");

  renderProductAdmin();

};



window.openFlashAdmin = async function(){
  const { renderFlashAdmin } =
    await import("./store/flash-admin.js");

  renderFlashAdmin();
};

window.openRewardAdmin = async function(){
  const { renderRewardAdmin } =
    await import("./store/reward-admin.js");

  renderRewardAdmin();
};
/* =====================================================
   APPROVE TOPUP (OPTIMIZED - NO QUOTA SPAM)
===================================================== */
window.approveTopup = async function(trxId, userId){

  try {

    const trxRef = doc(db,"walletTransactions", trxId);
    const trxSnap = await getDoc(trxRef);

    if(!trxSnap.exists())
      throw new Error("Transaksi tidak ditemukan");

    const trxData = trxSnap.data();

    if(trxData.status !== "PENDING")
      throw new Error("Sudah diproses");

    const amount = trxData.amount;

    /* =========================================
       APPLY MUTATION
    ========================================= */
    await applyMutation({
      userId,
      asset: "RUPIAH",
      mutationType: "TOPUP",
      amount: amount,
      referenceId: trxId,
      description: "Top Up Approved",
      createdBy: auth.currentUser.uid
    });

    /* =========================================
       UPDATE STATUS
    ========================================= */
    await updateDoc(trxRef,{
      status: "SUCCESS",
      processedAt: serverTimestamp(),
      processedBy: auth.currentUser.uid
    });

    /* =========================================
       UPDATE USER (NO READ - USE INCREMENT)
    ========================================= */
    const userRef = doc(db,"users", userId);

// 🔥 1. update totalTopup dulu
await updateDoc(userRef,{
  totalTopup: increment(amount)
});

// 🔥 2. ambil data terbaru
const updatedSnap = await getDoc(userRef);
const updatedData = updatedSnap.data();

// 🔥 3. hitung EXP dari TOTAL
const newExp = Math.floor((updatedData.totalTopup || 0) / 500) * 10;

// 🔥 4. simpan EXP
await updateDoc(userRef,{
  exp: newExp
});

    alert("Top up berhasil di-approve");

    /* =========================================
       ⚠️ JANGAN RELOAD SEMUA
       UPDATE UI SAJA
    ========================================= */

    // contoh: hapus row langsung
    const row = document.getElementById("trx-"+trxId);
    if(row) row.remove();

  } catch(error){
    alert(error.message || "Gagal approve");
  }
};

/* =====================================================
   REJECT TOPUP (OPTIMIZED)
===================================================== */
window.rejectTopup = async function(trxId){

  try {

    const trxRef = doc(db,"walletTransactions",trxId);
    const trxSnap = await getDoc(trxRef);

    if(!trxSnap.exists() ||
       trxSnap.data().status !== "PENDING"){
      alert("Sudah diproses");
      return;
    }

    await updateDoc(trxRef,{
      status: "REJECTED",
      rejectedAt: serverTimestamp()
    });

    alert("Top up ditolak");

    // hapus row langsung (NO renderAdmin)
    const row = document.getElementById("trx-"+trxId);
    if(row) row.remove();

  } catch(err){
    alert("Gagal reject");
  }
};


/* =====================================================
   GMTC INVOICE MANAGEMENT — ONE MEMBER / ONE NUMBER
===================================================== */
function formatInvoiceIDR(value){
  return "Rp " + Number(value || 0).toLocaleString("id-ID");
}
function escapeInvoiceHTML(value){
  return String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
}
function initInvoiceAdmin(){
  const memberSelect=document.getElementById("invoiceMemberSelect");
  const itemsList=document.getElementById("invoiceItemsList");
  const previewArea=document.getElementById("invoicePreviewArea");
  const saveBtn=document.getElementById("invoiceSaveBtn");
  let selectedPreview=null;

  const addItem=()=>{
    const row=document.createElement("div");
    row.className="gmtc-invoice-item-row";
    row.innerHTML='<input class="invoice-item-description" maxlength="120" placeholder="Description"><input class="invoice-item-amount" type="number" step="1" placeholder="Amount (+/-)"><button type="button" aria-label="Remove item">×</button>';
    row.querySelector("button").onclick=()=>{row.remove();refreshTotal();};
    row.querySelectorAll("input").forEach(input=>input.addEventListener("input",()=>{selectedPreview=null;saveBtn.disabled=true;refreshTotal();}));
    itemsList.appendChild(row);
    refreshTotal();
  };
  const readItems=()=>Array.from(itemsList.querySelectorAll(".gmtc-invoice-item-row")).map(row=>({
    description:row.querySelector(".invoice-item-description").value.trim(),
    amount:Number(row.querySelector(".invoice-item-amount").value||0)
  })).filter(item=>item.description && item.amount!==0);
  const total=()=>Number(document.getElementById("invoiceSubtotal").value||0)+readItems().reduce((sum,item)=>sum+item.amount,0);
  const refreshTotal=()=>{document.getElementById("invoiceTotalPreview").textContent="Total: "+formatInvoiceIDR(total());};
  const invalidate=()=>{selectedPreview=null;saveBtn.disabled=true;previewArea.innerHTML="";refreshTotal();};
  document.getElementById("invoiceAddItem").onclick=addItem;
  document.getElementById("invoiceSubtotal").addEventListener("input",()=>{invalidate();});
  ["invoiceNumberInput","invoiceMemberSelect","invoiceShortDescription","invoiceClassDescription"].forEach(id=>document.getElementById(id).addEventListener("input",invalidate));
  memberSelect.onfocus=async()=>{
    if(memberSelect.dataset.loaded==="1")return;
    memberSelect.disabled=true;
    try{
      const users=await getDocs(collection(db,"users"));
      users.forEach(userSnap=>{
        const u=userSnap.data();
        if(["ADMIN","SUPERCOACH"].includes(u.role))return;
        const option=document.createElement("option");
        option.value=userSnap.id;
        option.textContent=(u.fullName||u.username||"Member")+" — "+(u.username||userSnap.id);
        option.dataset.name=u.fullName||u.username||"Member";
        memberSelect.appendChild(option);
      });
      memberSelect.dataset.loaded="1";
    }catch(error){alert("Gagal memuat daftar member: "+(error.message||error));}
    finally{memberSelect.disabled=false;}
  };
  const collect=()=>{
    const invoiceNumber=document.getElementById("invoiceNumberInput").value.trim();
    const userId=memberSelect.value;
    const shortDescription=document.getElementById("invoiceShortDescription").value.trim();
    const classDescription=document.getElementById("invoiceClassDescription").value.trim();
    const subtotal=Number(document.getElementById("invoiceSubtotal").value||0);
    const items=readItems();
    const customerName=memberSelect.selectedOptions[0]?.dataset.name||memberSelect.selectedOptions[0]?.textContent.split(" — ")[0]||"";
    if(!invoiceNumber||invoiceNumber.includes("/"))throw new Error("Nomor invoice wajib diisi dan tidak boleh mengandung tanda /.");
    if(!userId)throw new Error("Pilih tepat satu member penerima invoice.");
    if(!shortDescription)throw new Error("Short Description wajib diisi.");
    if(!classDescription)throw new Error("Class Description wajib diisi.");
    if(!Number.isFinite(subtotal)||subtotal<0)throw new Error("Subtotal tidak valid.");
    if(itemsList.querySelectorAll(".gmtc-invoice-item-row").length!==items.length)throw new Error("Lengkapi deskripsi dan nominal setiap additional item, atau hapus baris kosong.");
    const totalAmount=subtotal+items.reduce((sum,item)=>sum+item.amount,0);
    if(totalAmount<0)throw new Error("Total invoice tidak boleh negatif.");
    return {invoiceNumber,userId,customerName,shortDescription,classDescription,subtotal,items,totalAmount,currency:"IDR"};
  };
  document.getElementById("invoicePreviewBtn").onclick=()=>{
    try{
      selectedPreview=collect();
      previewArea.innerHTML=renderAdminInvoicePreview(selectedPreview);
      saveBtn.disabled=false;
    }catch(error){alert(error.message);}
  };
  saveBtn.onclick=async()=>{
    if(!selectedPreview)return alert("Preview invoice terlebih dahulu.");
    saveBtn.disabled=true;saveBtn.textContent="Saving...";
    try{
      const data={...selectedPreview,status:"UNPAID",createdBy:auth.currentUser.uid,createdAt:serverTimestamp(),updatedAt:serverTimestamp()};
      const invoiceRef=doc(db,"invoices",data.invoiceNumber);
      const eventRef=doc(collection(db,"invoiceEvents"));
      await runTransaction(db,async transaction=>{
        const existing=await transaction.get(invoiceRef);
        if(existing.exists())throw new Error("Nomor invoice sudah digunakan. Masukkan nomor invoice yang berbeda.");
        transaction.set(invoiceRef,data);
        transaction.set(eventRef,{invoiceId:data.invoiceNumber,userId:data.userId,fromStatus:null,toStatus:"UNPAID",actorId:auth.currentUser.uid,createdAt:serverTimestamp(),note:"Invoice created"});
      });
      alert("Invoice berhasil disimpan dan dikirim ke Inbox G-Wallet member.");
      ["invoiceNumberInput","invoiceShortDescription","invoiceClassDescription"].forEach(id=>document.getElementById(id).value="");
      document.getElementById("invoiceSubtotal").value="0";
      memberSelect.value="";itemsList.innerHTML="";previewArea.innerHTML="";selectedPreview=null;refreshTotal();
    }catch(error){console.error("Invoice save failed:",error);alert(error.message||"Gagal menyimpan invoice.");}
    finally{saveBtn.textContent="Save & Send";saveBtn.disabled=!selectedPreview;}
  };
  document.getElementById("invoiceCreateTab").onclick=()=>renderAdmin();
  document.getElementById("invoiceStatusTab").onclick=loadAdminInvoiceStatus;
  addItem();
}
function renderAdminInvoicePreview(d){
  const rows=d.items.map(item=>'<div class="gmtc-invoice-line"><span>'+escapeInvoiceHTML(item.description)+'</span><strong>'+formatInvoiceIDR(item.amount)+'</strong></div>').join("");
  return '<article class="gmtc-invoice-paper"><div class="gmtc-invoice-brand">GMTC <small>INVOICE</small></div><div class="gmtc-invoice-meta"><b>'+escapeInvoiceHTML(d.invoiceNumber)+'</b><span>'+escapeInvoiceHTML(d.customerName)+'</span></div><h4>'+escapeInvoiceHTML(d.shortDescription)+'</h4><pre>'+escapeInvoiceHTML(d.classDescription)+'</pre><div class="gmtc-invoice-line"><span>Subtotal</span><strong>'+formatInvoiceIDR(d.subtotal)+'</strong></div>'+rows+'<div class="gmtc-invoice-grand"><span>TOTAL</span><strong>'+formatInvoiceIDR(d.totalAmount)+'</strong></div><small>Status: UNPAID</small></article>';
}
async function loadAdminInvoiceStatus(){
  const workspace=document.getElementById("invoiceAdminWorkspace");
  workspace.innerHTML='<p>Loading invoice status...</p>';
  try{
    const snap=await getDocs(collection(db,"invoices"));
    const invoices=snap.docs.map(s=>({id:s.id,...s.data()})).sort((a,b)=>(b.createdAt?.toMillis?.()||0)-(a.createdAt?.toMillis?.()||0));
    workspace.innerHTML=
      '<div class="gmtc-invoice-status-list">'+
      (invoices.length?invoices.map(d=>{
        const status=d.status||"UNPAID";
        return '<article class="gmtc-invoice-status-card">'+
          '<div><b>'+escapeInvoiceHTML(d.invoiceNumber||d.id)+'</b>'+
          '<span>'+escapeInvoiceHTML(d.customerName||"Member")+'</span>'+
          '<small>'+escapeInvoiceHTML(d.shortDescription||"")+' · '+formatInvoiceIDR(d.totalAmount)+'</small></div>'+
          '<strong class="status-'+String(status).toLowerCase()+'">'+escapeInvoiceHTML(status)+'</strong>'+
          '<button type="button" class="gmtc-invoice-open-btn" data-open-invoice="'+escapeInvoiceHTML(d.id)+'">OPEN / MANAGE INVOICE</button></article>';
      }).join(""):'<p>Belum ada invoice.</p>')+
      '</div><div id="invoiceAdminDetail"></div>'+
      '<button type="button" class="admin-btn" id="invoiceBackCreate">← Create Invoice</button>';

    workspace.querySelector("#invoiceBackCreate").onclick=()=>renderAdmin();

    const openInvoice=invoiceId=>{
      const invoice=invoices.find(item=>item.id===invoiceId);
      const detail=workspace.querySelector("#invoiceAdminDetail");
      if(!invoice||!detail)return;
      const status=invoice.status||"UNPAID";
      const items=Array.isArray(invoice.items)?invoice.items:[];
      const itemRows=items.map(item=>
        '<div class="gmtc-invoice-line"><span>'+escapeInvoiceHTML(item.description||"")+'</span><strong>'+formatInvoiceIDR(item.amount||0)+'</strong></div>'
      ).join("");
      const canMarkPaid=status!=="PAID"&&status!=="CANCELLED";
      detail.innerHTML=
        '<article class="gmtc-invoice-paper gmtc-invoice-admin-detail">'+
        '<div class="gmtc-invoice-brand">GMTC <small>INVOICE DETAIL</small></div>'+
        '<div class="gmtc-invoice-meta"><b>'+escapeInvoiceHTML(invoice.invoiceNumber||invoice.id)+'</b><span>'+escapeInvoiceHTML(invoice.customerName||"Member")+'</span></div>'+
        '<h4>'+escapeInvoiceHTML(invoice.shortDescription||"")+'</h4>'+
        '<pre>'+escapeInvoiceHTML(invoice.classDescription||"")+'</pre>'+
        '<div class="gmtc-invoice-line"><span>Subtotal</span><strong>'+formatInvoiceIDR(invoice.subtotal||0)+'</strong></div>'+
        itemRows+
        '<div class="gmtc-invoice-grand"><span>TOTAL</span><strong>'+formatInvoiceIDR(invoice.totalAmount||0)+'</strong></div>'+
        '<p><b>Status:</b> '+escapeInvoiceHTML(status)+'</p>'+
        (canMarkPaid?'<button type="button" class="admin-btn" id="adminConfirmInvoicePaid">MARK AS PAID</button>':
          '<p>'+ (status==="PAID"?"Pembayaran sudah ditandai PAID.":"Invoice dibatalkan; status tidak dapat diubah menjadi PAID.")+'</p>')+
        '<button type="button" class="admin-btn gmtc-invoice-delete-btn" id="adminDeleteInvoice">DELETE INVOICE</button>'+
        '</article>';
      const deleteButton=detail.querySelector("#adminDeleteInvoice");
      if(deleteButton)deleteButton.onclick=async()=>{
        const invoiceLabel=invoice.invoiceNumber||invoice.id;
        if(!confirm("HAPUS INVOICE "+invoiceLabel+"? Invoice ini juga akan hilang dari Inbox member dan riwayat event invoice akan dihapus. Tindakan ini tidak dapat dibatalkan."))return;
        deleteButton.disabled=true;
        deleteButton.textContent="Deleting...";
        try{
          const eventSnap=await getDocs(query(
            collection(db,"invoiceEvents"),
            where("invoiceId","==",invoice.id)
          ));
          if(eventSnap.size>499)throw new Error("Terlalu banyak riwayat event untuk dihapus sekaligus. Hubungi developer.");
          const batch=writeBatch(db);
          batch.delete(doc(db,"invoices",invoice.id));
          eventSnap.docs.forEach(eventDoc=>batch.delete(eventDoc.ref));
          await batch.commit();
          alert("Invoice berhasil dihapus dan tidak lagi tampil di Inbox member.");
          await loadAdminInvoiceStatus();
        }catch(error){
          console.error("Delete invoice failed:",error);
          alert(error.message||"Gagal menghapus invoice.");
          deleteButton.disabled=false;
          deleteButton.textContent="DELETE INVOICE";
        }
      };

      const markButton=detail.querySelector("#adminConfirmInvoicePaid");
      if(markButton)markButton.onclick=async()=>{
        if(!confirm("Pastikan dana invoice "+(invoice.invoiceNumber||invoice.id)+" sudah diterima. Ubah status menjadi PAID?"))return;
        markButton.disabled=true;
        markButton.textContent="Updating...";
        try{
          const batch=writeBatch(db);
          const eventRef=doc(collection(db,"invoiceEvents"));
          batch.update(doc(db,"invoices",invoice.id),{
            status:"PAID",
            paidAt:serverTimestamp(),
            paidBy:auth.currentUser.uid,
            updatedAt:serverTimestamp()
          });
          batch.set(eventRef,{
            invoiceId:invoice.id,
            userId:invoice.userId||"",
            fromStatus:status,
            toStatus:"PAID",
            actorId:auth.currentUser.uid,
            createdAt:serverTimestamp(),
            note:"Payment manually verified and marked PAID by Admin"
          });
          await batch.commit();
          alert("Status invoice berhasil diubah menjadi PAID.");
          await loadAdminInvoiceStatus();
        }catch(error){
          console.error("Update invoice status failed:",error);
          alert(error.message||"Gagal memperbarui status invoice.");
          markButton.disabled=false;
          markButton.textContent="MARK AS PAID";
        }
      };
    };

    workspace.querySelectorAll(".gmtc-invoice-open-btn[data-open-invoice]").forEach(button=>{
      button.onclick=()=>openInvoice(button.dataset.openInvoice);
    });
  }catch(error){
    console.error(error);
    workspace.innerHTML='<p>Gagal memuat invoice: '+escapeInvoiceHTML(error.message)+'</p>';
  }
}


/* =====================================================
   ADMIN-GRANTED MEMBERSHIP
===================================================== */
function escapeMembershipAdminHTML(value){
  return String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}

function initAdminMembershipGrant(){
  const loadBtn=document.getElementById("loadGrantMembersBtn");
  const memberSelect=document.getElementById("grantMembershipMember");
  const typeSelect=document.getElementById("grantMembershipType");
  const cardNameInput=document.getElementById("grantMembershipCardName");
  const grantBtn=document.getElementById("grantMembershipBtn");
  const status=document.getElementById("grantMembershipStatus");
  if(!loadBtn||!memberSelect||!grantBtn)return;

  loadBtn.onclick=async()=>{
    loadBtn.disabled=true;
    loadBtn.textContent="LOADING MEMBERS...";
    status.textContent="";
    try{
      const snap=await getDocs(collection(db,"users"));
      const members=snap.docs
        .map(userDoc=>({id:userDoc.id,...userDoc.data()}))
        .filter(member=>!["ADMIN","SUPERCOACH"].includes(String(member.role||"").toUpperCase()))
        .sort((a,b)=>String(a.fullName||a.username||"").localeCompare(String(b.fullName||b.username||"")));
      memberSelect.innerHTML='<option value="">Pilih member</option>'+members.map(member=>{
        const label=member.fullName||member.username||member.nama_kartu||member.id;
        return '<option value="'+escapeMembershipAdminHTML(member.id)+'" data-card-name="'+escapeMembershipAdminHTML(member.nama_kartu||member.fullName||member.username||"")+'">'+escapeMembershipAdminHTML(label)+(member.username&&member.fullName?" (@"+escapeMembershipAdminHTML(member.username)+")":"")+'</option>';
      }).join("");
      status.textContent=members.length+" member berhasil dimuat.";
    }catch(error){
      console.error("Load membership grant members failed:",error);
      status.textContent="Gagal memuat member: "+(error.message||"Unknown error");
    }finally{
      loadBtn.disabled=false;
      loadBtn.textContent="REFRESH MEMBER LIST";
    }
  };

  memberSelect.onchange=()=>{
    const option=memberSelect.selectedOptions[0];
    cardNameInput.value=option?.dataset.cardName||"";
    grantBtn.disabled=!memberSelect.value;
  };

  grantBtn.onclick=async()=>{
    const memberId=memberSelect.value;
    const type=typeSelect.value;
    if(!memberId){alert("Pilih member terlebih dahulu.");return;}
    const memberLabel=memberSelect.selectedOptions[0]?.textContent||memberId;
    const plan=type==="VVIP"?"VVIP":"Regular";
    if(!confirm("Berikan "+plan+" Membership kepada "+memberLabel+" sampai 31 December 2027?"))return;
    grantBtn.disabled=true;
    grantBtn.textContent="ACTIVATING...";
    status.textContent="Memproses aktivasi membership...";
    try{
      const adminSnap=await getDoc(doc(db,"users",auth.currentUser.uid));
      const adminRole=adminSnap.exists()?String(adminSnap.data().role||"").toUpperCase():"";
      if(!["ADMIN","SUPERCOACH"].includes(adminRole))throw new Error("Akses Admin/Supercoach diperlukan.");

      const memberRef=doc(db,"users",memberId);
      const memberSnap=await getDoc(memberRef);
      if(!memberSnap.exists())throw new Error("Data member tidak ditemukan.");
      const memberData=memberSnap.data()||{};
      const expiry=memberData.membershipExpiresAt?.toDate
        ? memberData.membershipExpiresAt.toDate()
        : (memberData.membershipExpiresAt?new Date(memberData.membershipExpiresAt):null);
      const currentlyActive=Boolean(expiry&&expiry>new Date()&&memberData.membership);
      if(currentlyActive)throw new Error("Member masih memiliki membership aktif sampai "+expiry.toLocaleDateString("id-ID")+". Tidak ada data yang diubah.");

      const cardName=String(cardNameInput.value||memberData.nama_kartu||memberData.fullName||memberData.username||"").trim().replace(/\\s+/g," ");
      if(!cardName)throw new Error("Nama kartu wajib diisi.");
      const expiresAt=new Date(2027,11,31,23,59,59,999);
      const paylaterLimit=type==="VVIP"?350000:200000;
      await updateDoc(memberRef,{
        membership:type,
        membershipExpiresAt:expiresAt,
        nama_kartu:cardName,
        paylaterLimit,
        membershipGrantSource:"ADMIN_GRANTED",
        membershipGrantedAt:serverTimestamp(),
        membershipGrantedBy:auth.currentUser.uid,
        membershipGrantReason:"CLASS_PACKAGE_BONUS"
      });
      status.textContent=plan+" membership berhasil diberikan kepada "+memberLabel+". Berlaku sampai 31 December 2027.";
      alert("Membership "+plan+" berhasil diaktifkan untuk "+memberLabel+".");
      memberSelect.value="";
      cardNameInput.value="";
      grantBtn.disabled=true;
    }catch(error){
      console.error("Grant membership failed:",error);
      status.textContent=error.message||"Gagal memberikan membership.";
      alert(error.message||"Gagal memberikan membership.");
    }finally{
      grantBtn.textContent="GRANT MEMBERSHIP";
      grantBtn.disabled=!memberSelect.value;
    }
  };
}

