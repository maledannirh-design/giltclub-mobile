/* =========================================
   IMPORTS
========================================= */

import { navigate } from "./navigation.js";
import { auth, db } from "./firebase.js";
import { initTheme, toggleTheme } from "./theme.js";
import { showToast } from "./ui.js";
import { initChatUnreadGlobal } from "./services/chatUnreadGlobal.js";
import { runVerifiedCheck } from "./verifiedlist/verifiedService.js";
import { recordUserOnlineLog } from "./services/userService.js";
import { initPushForUser } from "./pushNotification.js";

// Consume the Video Lab deep link once so it opens Skill Dashboard on app entry.
let startupPage = new URLSearchParams(window.location.search).get("openSkillDashboard") === "1" ? "skill" : "menu";
if (startupPage === "skill") {
  window.history.replaceState(null, "", window.location.pathname);
}
function navigateStartupPage() {
  const page = startupPage;
  startupPage = "menu";
  navigate(page);
}

import {
  doc,
  getDoc,
   getDocs,
  collection,
  query,
  where,
  onSnapshot,
   
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import {
  getDatabase,
  ref,
  set,
  onDisconnect,
   onValue
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

import {
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

/* =========================================
   MAINTENANCE GUARD (PRO VERSION)
========================================= */

async function checkMaintenanceAndFreeze(user){

  const content = document.getElementById("content");
  if(!content) return false;

  try{

    const snap = await getDoc(doc(db,"system","maintenance"));
    if(!snap.exists()) return false;

    const data = snap.data();
    if(!data.enabled) return false;

    // ADMIN BYPASS
    if(user){
      const userSnap = await getDoc(doc(db,"users", user.uid));
      if(userSnap.exists()){
        const role = userSnap.data().role;
        if(role === "ADMIN" || role === "SUPERCOACH"){
          return false;
        }
      }
    }

    const endAt = data.endAt?.toMillis
      ? data.endAt.toMillis()
      : null;

    content.innerHTML = `
      <div class="maintenance-wrapper">

        <div class="police-line"></div>

        <div class="maintenance-card">

          <h1>🚧 Sistem Sedang Maintenance</h1>

          <div class="maintenance-message">
            <p>mutasi ledger sekarang lebih lengkap</p>
            <p>khet sesama member jadi lebih mudah dan asik</p>
            <p>Security dan keamanan sistem telah ditingkatkan</p>
            <p>Penyesuaian software engine untuk kamera</p>
            <p>memberlist hanya anggota dapat melihat</p>
            <p>Checkin sistem harian, cashback telah diaktifkan</p>
            <p>Perhitungan kehadiran dan reward hadiah kehadiran diaktifkan</p>
            <p>Dashboard skill tiap pemain kini dapat terlihat sesuai privasi member</p>
            <p>Kini all member dapat membuka toko sendiri</p>

            <div class="maintenance-estimate">
              <strong>Perkiraan waktu:</strong><br>
              2 – 9 Jam<br><br>
              Sebagai kompensasi, gameplay tadi malam mendapat
              <strong>double gPoint (2x lipat)</strong>,
              semua penalty yang pernah diterima, dihapuskan dan saldo penalty dikembalikan ke ewallet masing-masing.
              dan pembagian gpoint 1000 untuk seluruh member yang login di 1 jam tertentu
            </div>
          </div>

          <div id="maintenanceCountdown" class="maintenance-countdown">
            ${endAt ? "Menghitung waktu..." : ""}
          </div>

          <div class="reaction-game">
            <h3>🎮 Mini Game: Reaction Test</h3>
            <button id="reactionBtn" class="reaction-btn">
              Tunggu Warna Hijau...
            </button>
            <div id="reactionResult" class="reaction-result"></div>
          </div>

        </div>

        <div class="police-line"></div>
      </div>
    `;

    injectMaintenanceStyle();
    setTimeout(initReactionGame, 100);

    if(endAt){
      startMaintenanceCountdown(endAt);
    }

    return true;

  }catch(err){
    console.error("Maintenance check error:", err);
    return false;
  }
}


/* =========================================
   MAINTENANCE COUNTDOWN
========================================= */

function startMaintenanceCountdown(endAt){

  const el = document.getElementById("maintenanceCountdown");
  if(!el) return;

  function update(){

    const now = Date.now();
    const diff = endAt - now;

    if(diff <= 0){
      el.innerHTML = "Maintenance selesai. Silakan refresh.";
      return;
    }

    const h = Math.floor(diff / (1000*60*60));
    const m = Math.floor((diff % (1000*60*60)) / (1000*60));
    const s = Math.floor((diff % (1000*60)) / 1000);

    el.innerHTML =
      `⏳ Sisa waktu: <strong>${h}j ${m}m ${s}d</strong>`;
  }

  update();
  setInterval(update,1000);
}


/* =========================================
   MAINTENANCE STYLE INJECTOR
========================================= */

function injectMaintenanceStyle(){

  if(document.getElementById("maintenance-style")) return;

  const style = document.createElement("style");
  style.id = "maintenance-style";

  style.innerHTML = `
    .maintenance-wrapper{
      position:fixed;
      inset:0;
      background:#0f172a;
      color:#fff;
      display:flex;
      flex-direction:column;
      justify-content:center;
      align-items:center;
      z-index:999999;
      font-family:system-ui, sans-serif;
      padding:30px 20px;
    }

    .maintenance-card{
      width:100%;
      max-width:500px;
    }

    .maintenance-card h1{
      text-align:center;
      margin-bottom:20px;
    }

    .maintenance-message{
      text-align:left;
      line-height:1.6;
    }

    .maintenance-message p{
      opacity:.85;
      margin:6px 0;
      font-size:14px;
    }

    .maintenance-estimate{
      margin-top:20px;
      font-size:14px;
      opacity:.95;
      text-align:left;
    }

    .maintenance-countdown{
      margin-top:25px;
      font-size:16px;
      font-weight:bold;
      color:#facc15;
      text-align:center;
    }

    .police-line{
      width:100%;
      height:40px;
      background: repeating-linear-gradient(
        45deg,
        #facc15,
        #facc15 20px,
        #000 20px,
        #000 40px
      );
      animation: moveStripe 2s linear infinite;
    }

    @keyframes moveStripe{
      from{ background-position:0 0; }
      to{ background-position:100px 0; }
    }

    .reaction-game{
      margin-top:30px;
      text-align:center;
    }

    .reaction-btn{
      padding:12px 22px;
      border:none;
      border-radius:18px;
      font-weight:bold;
      background:#2563eb;
      color:white;
      cursor:pointer;
      transition:0.2s;
    }

    .reaction-result{
      margin-top:10px;
      font-size:14px;
      opacity:.9;
    }
  `;

  document.head.appendChild(style);
}


/* =========================================
   REACTION GAME
========================================= */

function initReactionGame(){

  const btn = document.getElementById("reactionBtn");
  const result = document.getElementById("reactionResult");

  if(!btn) return;

  let startTime = 0;

  btn.onclick = () => {

    if(btn.dataset.state === "ready"){
      const reaction = Date.now() - startTime;
      result.innerText = `⚡ Reaksi kamu: ${reaction} ms`;
      btn.innerText = "Main Lagi";
      btn.style.background = "#2563eb";
      btn.dataset.state = "idle";
      return;
    }

    btn.innerText = "Tunggu Hijau...";
    btn.style.background = "#ef4444";
    result.innerText = "";
    btn.dataset.state = "waiting";

    const delay = Math.random() * 3000 + 2000;

    setTimeout(()=>{
      btn.innerText = "KLIK SEKARANG!";
      btn.style.background = "#22c55e";
      startTime = Date.now();
      btn.dataset.state = "ready";
    }, delay);
  };
}


/* =========================================
   GLOBAL INIT
========================================= */

initTheme();

window.navigate = navigate;
window.toggleTheme = toggleTheme;

const rtdb = getDatabase();


/* =========================================
   SPLASH SCREEN CONTROL
========================================= */

window.addEventListener("load", () => {

  const splash = document.getElementById("splashScreen");
  if (!splash) return;

  setTimeout(() => splash.classList.add("fade-out"), 1200);
  setTimeout(() => splash.classList.add("hide"), 2000);

});


/* =========================================
   ATTENDANCE LISTENER
========================================= */

let unsubscribeAttendance = null;

function listenAttendanceNotification(uid){

  if(unsubscribeAttendance){
    unsubscribeAttendance();
    unsubscribeAttendance = null;
  }

  const q = query(
    collection(db,"bookings"),
    where("userId","==",uid),
    where("attendance","==",true)
  );

  unsubscribeAttendance = onSnapshot(q, snap=>{

    snap.docChanges().forEach(change=>{

      if(change.type !== "added" && change.type !== "modified") return;

      const data = change.doc.data();
      const attendedAt = data.attendedAt?.toDate?.();
      if(!attendedAt) return;

      const diff = Date.now() - attendedAt.getTime();
      if(diff > 60 * 60 * 1000) return;

      const bookingId = change.doc.id;

      const notified =
        JSON.parse(localStorage.getItem("notifiedBookings") || "[]");

      if(notified.includes(bookingId)) return;

      const cashback = data.rewardCashback || 0;
      const gpoint = data.rewardGPoint || 0;
      const date = data.rewardSessionDate || "-";

      let message = "✅ Check-in berhasil!\n";

      if(cashback > 0){
        message += `💰 Cashback Rp ${cashback.toLocaleString("id-ID")}\n`;
      }

      if(gpoint > 0){
        message += `⭐ GPoint +${gpoint}\n`;
      }

      message += `📅 ${date}`;

      showToast(message);

      notified.push(bookingId);
      localStorage.setItem(
        "notifiedBookings",
        JSON.stringify(notified)
      );

    });

  });
}

/* =========================================
   HEADER STATS
========================================= */

async function loadHeaderStats(){

  try{

    /* ONLINE MEMBERS */

    const statusRef = ref(rtdb,"status");

    onValue(statusRef,(snap)=>{

      let count = 0;

      snap.forEach(child=>{
        if(child.val()?.online === true) count++;
      });

      const el = document.getElementById("onlineMembers");
      if(el) el.innerText = count;

    });


    /* WEEKLY VISITS */

    const start = new Date();
    start.setDate(start.getDate() - 7);

    const q = query(
      collection(db,"onlineLogs"),
      where("timestamp",">=",start)
    );

    const snap = await getDocs(q);

    const visitEl = document.getElementById("weeklyVisits");
    if(visitEl) visitEl.innerText = snap.size;

  }catch(err){
    console.error("Header stats error:",err);
  }

}

/* =========================================
   SYNC VERIFIED EMAIL
========================================= */

export async function syncVerifiedEmail(){

  try{

    const user = auth.currentUser;

    if(!user) return;

    await user.reload();

    const authEmail = (user.email || "")
      .trim()
      .toLowerCase();

    const userRef = doc(db, "users", user.uid);

    const userSnap = await getDoc(userRef);

    if(!userSnap.exists()) return;

    const userData = userSnap.data();

    const pendingEmail = (
      userData.pendingEmail || ""
    )
    .trim()
    .toLowerCase();

    /* =========================
       EMAIL SUDAH VERIFIED
    ========================= */

    if(
      pendingEmail &&
      authEmail === pendingEmail
    ){

      await setDoc(doc(db, "users", user.uid), {

        email: authEmail,
        pendingEmail: deleteField(),
        emailVerified: true,
        emailLastUpdated: serverTimestamp()

      }, { merge: true });

    }

  }catch(err){

    console.error(
      "syncVerifiedEmail error:",
      err
    );

  }

}

/* =========================================
   AUTH STATE (FIXED - PRIORITY LOGOUT)
========================================= */

onAuthStateChanged(auth, async (user)=>{

  const label = document.getElementById("currentUserLabel");
  const adminButton = document.querySelector('[data-page="admin"]');

  // 🔥 PRIORITAS: LOGOUT HARUS INSTAN
  if(!user){

    if(window.stopAllListeners) window.stopAllListeners();
    if(window.stopHomeListeners) window.stopHomeListeners();
    if(window.stopStoreListeners) window.stopStoreListeners();

    if(unsubscribeAttendance){
      unsubscribeAttendance();
      unsubscribeAttendance = null;
    }

    navigateStartupPage();

    if(label) label.innerText = "Not logged in";
    if(adminButton) adminButton.style.display = "none";
    window.currentUserRole = null;
    document.body.classList.remove("admin-user");

    return; // ⛔ STOP di sini (jangan lanjut ke bawah)
  }

  // 🔥 BARU CHECK MAINTENANCE (HANYA UNTUK USER LOGIN)
  const frozen = await checkMaintenanceAndFreeze(user);
  if(frozen) return;
await syncVerifiedEmail();
  // ================= LOGIN FLOW =================

  navigateStartupPage();

  const statusRef = ref(rtdb, "status/" + user.uid);

  set(statusRef,{
    online: true,
    lastSeen: Date.now()
  });

  onDisconnect(statusRef).set({
    online: false,
    lastSeen: Date.now()
  });

  // LOG USER VISIT
  recordUserOnlineLog();

  try{

    const snap = await getDoc(doc(db, "users", user.uid));

    if(snap.exists()){

      const data = snap.data();

      // Register this device automatically after prior consent, or offer a one-time opt-in.
      initPushForUser(user);

      const chatRoomFromPush = new URLSearchParams(window.location.search).get("chatRoom");
      if (chatRoomFromPush) {
        localStorage.setItem("activeChatRoom", chatRoomFromPush);
        window.history.replaceState(null, "", window.location.pathname);
        navigate("chat");
      }

      // VERIFIED SYSTEM CHECK
      setTimeout(()=>{
        runVerifiedCheck(data);
      },500);

      window.currentUserRole = data.role || "MEMBER";

      if(label){
        label.innerText =
          `${data.username || "User"} (${data.role || "-"})`;
      }

      if(adminButton){
        const isAdmin = data.role === "ADMIN" || data.role === "SUPERCOACH";
        adminButton.style.display = isAdmin ? "flex" : "none";
        document.body.classList.toggle("admin-user", isAdmin);
      }

    }else{

      if(label) label.innerText = "User data missing";
      if(adminButton) adminButton.style.display = "none";
      window.currentUserRole = null;
      document.body.classList.remove("admin-user");

    }

  }catch(error){

    console.error("User load error:", error);
    if(label) label.innerText = "Error loading user";
    if(adminButton) adminButton.style.display = "none";
    window.currentUserRole = null;
    document.body.classList.remove("admin-user");

  }

  listenAttendanceNotification(user.uid);

});


/* =========================================
   GLOBAL SERVICES INIT (ONCE)
========================================= */

initChatUnreadGlobal();

loadHeaderStats();


/* =========================================
   PWA SERVICE WORKER + INSTALL PROMPT
========================================= */

if (!window.__giltPWAInitialized) {

  window.__giltPWAInitialized = true;

  let deferredPrompt = null;
  let installButtonShown = false;


  /* =========================================
     INSTALL PROMPT LISTENER
  ========================================= */

  window.addEventListener("beforeinstallprompt", (e) => {

    e.preventDefault();

    deferredPrompt = e;

    console.log("PWA install available");

    if (!installButtonShown) {

      showInstallButton();

      installButtonShown = true;

    }

  });


  /* =========================================
     INSTALL BUTTON UI (UPDATED UX)
  ========================================= */

  function showInstallButton() {

    if (document.getElementById("installAppBtn")) return;

    const btn = document.createElement("button");

    btn.id = "installAppBtn";
    btn.innerHTML = "📲 Tambah ke Layar Utama";

    btn.style.position = "fixed";
    btn.style.bottom = "90px";
    btn.style.left = "50%";
    btn.style.transform = "translateX(-50%)";
    btn.style.padding = "12px 20px";
    btn.style.borderRadius = "20px";
    btn.style.border = "none";
    btn.style.background = "#0f172a";
    btn.style.color = "#fff";
    btn.style.fontWeight = "600";
    btn.style.fontSize = "14px";
    btn.style.boxShadow = "0 6px 16px rgba(0,0,0,0.35)";
    btn.style.zIndex = "9999";
    btn.style.cursor = "pointer";

    // 🔥 smooth muncul
    btn.style.opacity = "0";
    btn.style.transition = "all 0.3s ease";

    setTimeout(()=>{
      btn.style.opacity = "1";
    }, 100);

    btn.onclick = installPWA;

    document.body.appendChild(btn);

  }


  /* =========================================
     INSTALL PROCESS
  ========================================= */

  async function installPWA() {

    if (!deferredPrompt) return;

    deferredPrompt.prompt();

    const result = await deferredPrompt.userChoice;

    console.log("Install result:", result.outcome);

    deferredPrompt = null;

    const btn = document.getElementById("installAppBtn");

    if (btn) btn.remove();

  }


  /* =========================================
     APP INSTALLED EVENT
  ========================================= */

  window.addEventListener("appinstalled", () => {

    console.log("🎉 GILT Club installed");

    const btn = document.getElementById("installAppBtn");

    if (btn) btn.remove();

  });

}
