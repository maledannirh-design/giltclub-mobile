import { auth, db } from "./firebase.js";
import { 
  collection, 
  addDoc, 
  serverTimestamp,
  getDocs,
  query,
  doc,
  getDoc,
  setDoc,        // ✅ TAMBAHKAN INI
  where,
  orderBy,
  Timestamp,
  writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { resolveMemberCard, renderMemberCard } from "./utils.js";

import { requestTransactionPin, validateTransactionPin } from "./pinTrx.js";


/* =========================================
   MEMBER CARD FLIP INTERACTION
========================================= */
function bindMemberCardFlip(root){
  const card = root?.querySelector("[data-card-flip]");
  if(!card || card.dataset.flipBound === "true") return;
  card.dataset.flipBound = "true";

  let startX = 0;
  let startY = 0;
  let pointerMoved = false;
  let suppressClick = false;

  const toggle = () => card.classList.toggle("is-flipped");

  card.addEventListener("pointerdown", event => {
    startX = event.clientX;
    startY = event.clientY;
    pointerMoved = false;
  });

  card.addEventListener("pointerup", event => {
    const deltaX = event.clientX - startX;
    const deltaY = event.clientY - startY;
    if(Math.abs(deltaX) > 38 && Math.abs(deltaX) > Math.abs(deltaY) * 1.15){
      pointerMoved = true;
      suppressClick = true;
      toggle();
    }
  });

  card.addEventListener("click", event => {
    if(suppressClick){
      suppressClick = false;
      event.preventDefault();
      return;
    }
    if(!pointerMoved) toggle();
    pointerMoved = false;
  });

  card.setAttribute("role","button");
  card.setAttribute("tabindex","0");
  card.setAttribute("aria-label","Balik kartu member untuk melihat QR Daily Check-In");
  card.addEventListener("keydown", event => {
    if(event.key === "Enter" || event.key === " "){
      event.preventDefault();
      toggle();
    }
  });
}

export async function renderWallet(skipPin = false){

  const content = document.getElementById("content");
  const user = auth.currentUser;
  if(!content) return;
  if(!user){
    content.innerHTML = `
      <div class="wallet-page guest-wallet-page">
        <div class="wallet-card-pink guest-wallet-protected">
          <div class="wallet-card-header">
            <div class="wallet-title">G-WALLET</div>
            <div class="wallet-saldo-toggle"><span>G-Saldo</span><span class="eye-btn">${eyeOpenSVG()}</span></div>
          </div>
          <div class="wallet-amount">Rp 0</div>
          <div class="wallet-big-card" id="guestWalletBigCard">${renderMemberCard({fullName:"GUEST",memberCode:"-",membership:"MEMBER",genre:"female"})}</div>
        </div>
        <div class="wallet-action-row guest-wallet-protected">
          <div class="wallet-action-card topup-card" role="button" tabindex="0" onclick="openWalletGuestAccess()"><div class="action-icon">➕</div><div class="action-title">Top Up</div></div>
          <div class="wallet-action-card withdraw-card" role="button" tabindex="0" onclick="openWalletGuestAccess()"><div class="action-icon">➖</div><div class="action-title">Tarik Saldo</div></div>
        </div>
        <div class="wallet-action-card ledger-card guest-wallet-protected" role="button" tabindex="0" onclick="openWalletGuestAccess()"><div class="action-icon">📄</div><div class="action-title">Mutasi</div></div>
      </div>
      <div id="walletGuestAccessOverlay" class="member-access-overlay" onclick="if(event.target===this)closeWalletGuestAccess()">
        <div class="member-access-card" role="dialog" aria-modal="true" aria-labelledby="walletGuestAccessTitle">
          <button class="member-access-close" type="button" aria-label="Tutup" onclick="closeWalletGuestAccess()">×</button>
          <div class="member-access-icon">🔒</div><h2 class="member-access-title" id="walletGuestAccessTitle">Akses Khusus Member</h2>
          <div class="member-access-actions">
            <div class="member-access-option"><button type="button" class="member-access-register" onclick="closeWalletGuestAccess();window.navigate('account');setTimeout(()=>document.getElementById('registerBtn')?.click(),150)">Daftar</button><p>Belum jadi anggota? Klik daftar</p></div>
            <div class="member-access-option"><button type="button" class="member-access-login" onclick="closeWalletGuestAccess();window.navigate('account');setTimeout(()=>document.getElementById('loginBtn')?.click(),150)">Masuk</button><p>Sudah punya akun? Klik masuk</p></div>
          </div>
        </div>
      </div>`;
    bindMemberCardFlip(document.getElementById("guestWalletBigCard"));
    window.openWalletGuestAccess=()=>document.getElementById("walletGuestAccessOverlay")?.classList.add("show");
    window.closeWalletGuestAccess=()=>document.getElementById("walletGuestAccessOverlay")?.classList.remove("show");
    document.querySelectorAll(".guest-wallet-protected").forEach(el=>el.addEventListener("click",()=>window.openWalletGuestAccess()));
    document.getElementById("walletGuestAccessOverlay")?.classList.add("show");
    return;
  }
/* =========================================
   🔐 PIN GATE BEFORE OPEN WALLET
========================================= */

if (!skipPin) {
  const pin = await requestTransactionPin();

  if (!pin) {
    navigate("home");
    return;
  }

  const pinCheck = await validateTransactionPin(user.uid, pin);

  if (!pinCheck.valid) {
    alert(pinCheck.reason || "PIN transaksi salah");
    navigate("home");
    return;
  }
}
  try{

    const userSnap = await getDoc(doc(db,"users",user.uid));
    const userData = userSnap.exists() ? userSnap.data() : {};

    const balance = userData.walletBalance || 0;
    const hasPaidMembership = userData["2027_card_payment"] === true || Boolean(userData.membershipPaidAt);
    const membershipLimit = userData.membership === "VVIP" ? 350000 : userData.membership === "MEMBER" ? 200000 : 0;
    const paylaterLimit = hasPaidMembership
      ? Number(userData.paylaterLimit ?? membershipLimit)
      : 0;

    // =============================
    // RENDER WALLET UI
    // =============================
    content.innerHTML = `
      <div class="wallet-page">

        <div class="wallet-card-pink">

          <div class="wallet-card-header">
            <div class="wallet-title">G-WALLET</div>
            <div class="wallet-saldo-toggle">
              <span>G-Saldo</span>
              <span id="toggleSaldoBtn" class="eye-btn">
                ${eyeOpenSVG()}
              </span>
            </div>
          </div>

          <div id="walletAmount" class="wallet-amount">
            Rp ******
          </div>

          <div class="wallet-paylater-limit">
            <span>PayLater Limit</span>
            <strong>Rp ${paylaterLimit.toLocaleString("id-ID")}</strong>
          </div>

          <div class="wallet-big-card" id="walletBigCard"></div>

        </div>

        <div class="wallet-action-row">

          <div class="wallet-action-card topup-card">
            <div class="action-icon">➕</div>
            <div class="action-title">Top Up</div>
          </div>

          <div class="wallet-action-card withdraw-card">
            <div class="action-icon">➖</div>
            <div class="action-title">Tarik Saldo</div>
          </div>

        </div>

        <div class="wallet-action-row wallet-action-row-secondary">
          <div class="wallet-action-card ledger-card" role="button" tabindex="0">
            <div class="action-icon">📄</div>
            <div class="action-title">Mutasi</div>
          </div>
          <div class="wallet-action-card wallet-inbox-card" role="button" tabindex="0">
            <div class="action-icon">📥</div>
            <div class="action-title">Inbox</div>
          </div>
        </div>

        <div class="wallet-action-row wallet-action-row-activation">
          <div class="wallet-action-card activate-paylater-card" role="button" tabindex="0">
            <div class="action-icon">🔓</div>
            <div class="action-title">Aktivasi Limit PayLater</div>
          </div>
        </div>

      </div>
    `;

    // =============================
    // INSERT MEMBER CARD
    // =============================
    const walletBigCard = document.getElementById("walletBigCard");
    walletBigCard.innerHTML = renderMemberCard(userData);
    bindMemberCardFlip(walletBigCard);

    // =============================
    // TOGGLE SALDO
    // =============================
    const toggleBtn = document.getElementById("toggleSaldoBtn");
    const walletAmountEl = document.getElementById("walletAmount");

    let saldoVisible = false;

    if(toggleBtn){
      toggleBtn.onclick = ()=>{
        saldoVisible = !saldoVisible;
        walletAmountEl.innerText =
          saldoVisible
            ? `Rp ${balance.toLocaleString("id-ID")}`
            : "Rp ******";

        toggleBtn.innerHTML =
          saldoVisible ? eyeCloseSVG() : eyeOpenSVG();
      };
    }

    // =============================
    // ACTION BUTTONS
    // =============================
    document.querySelector(".topup-card").onclick = ()=>{
      renderTopUpSheet();
    };

    document.querySelector(".withdraw-card").onclick = ()=>{
      alert("Sementara penarikan saldo langsung menghubungi admin club.");
    };

    // Mutasi tetap aktif; tombol Cetak Mutasi diganti Inbox G-Wallet.
    const ledgerButton = document.querySelector(".ledger-card");
    if(ledgerButton){
      ledgerButton.onclick = ()=>renderLedger("ALL");
      ledgerButton.onkeydown = event=>{
        if(event.key === "Enter" || event.key === " "){
          event.preventDefault();
          renderLedger("ALL");
        }
      };
    }

    const inboxButton=document.querySelector(".wallet-inbox-card");
    if(inboxButton){
      inboxButton.onclick=()=>renderWalletInvoiceInbox();
      inboxButton.onkeydown=event=>{
        if(event.key==="Enter"||event.key===" "){
          event.preventDefault();
          renderWalletInvoiceInbox();
        }
      };
    }

    document.querySelector(".activate-paylater-card").onclick = ()=>{
      if(!hasPaidMembership){
        alert("Silahkan pilih membership/ keanggotaan terlebih dahulu");
        return;
      }
      openPaylaterActivationCamera();
    };

  }catch(error){

    console.error("Wallet error:", error);

    content.innerHTML = `
      <div style="padding:20px;color:red;">
        Failed to load wallet.
      </div>
    `;
  }
}

/* =========================================
   PAYLATER QR ACTIVATION - CAMERA PREVIEW ONLY
========================================= */
async function openPaylaterActivationCamera(){
  const accepted=window.confirm("Silahkan scan QR code di bagian depan kartu fisik anda. Tekan OK untuk membuka kamera belakang.");
  if(!accepted) return;

  const overlay=document.createElement("div");
  overlay.className="paylater-camera-overlay";
  overlay.innerHTML=`
    <div class="paylater-camera-dialog" role="dialog" aria-modal="true" aria-label="Aktivasi Limit PayLater">
      <h3>Aktivasi Limit PayLater</h3>
      <p>Arahkan kamera ke QR code pada bagian depan kartu fisik Anda.</p>
      <video class="paylater-camera-video" autoplay playsinline muted></video>
      <div class="paylater-camera-status">Mengaktifkan kamera...</div>
      <button type="button" class="paylater-camera-close">Tutup Kamera</button>
    </div>`;
  document.body.appendChild(overlay);

  const video=overlay.querySelector("video");
  const status=overlay.querySelector(".paylater-camera-status");
  const close=()=>{
    if(video.srcObject) video.srcObject.getTracks().forEach(track=>track.stop());
    overlay.remove();
  };
  overlay.querySelector(".paylater-camera-close").onclick=close;

  try{
    if(!navigator.mediaDevices?.getUserMedia) throw new Error("Kamera tidak didukung browser ini.");
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});
    if(!overlay.isConnected){stream.getTracks().forEach(track=>track.stop());return;}
    video.srcObject=stream;
    await video.play();
    status.textContent="Kamera aktif. Pemindaian QR akan diaktifkan pada tahap berikutnya.";
  }catch(error){
    console.error("PayLater camera error:",error);
    status.textContent=error.name==="NotAllowedError"
      ? "Izin kamera ditolak. Izinkan akses kamera melalui pengaturan browser."
      : (error.message||"Kamera tidak dapat dibuka pada perangkat ini.");
  }
}

/* =========================================
   SVG ICON
========================================= */

function eyeOpenSVG(){
  return `
    <svg xmlns="http://www.w3.org/2000/svg"
         width="18" height="18"
         viewBox="0 0 24 24"
         fill="none"
         stroke="currentColor"
         stroke-width="1.6"
         stroke-linecap="round"
         stroke-linejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z"/>
      <circle cx="12" cy="12" r="3"/>
    </svg>
  `;
}
function eyeCloseSVG(){
  return `
    <svg xmlns="http://www.w3.org/2000/svg"
         width="18" height="18"
         viewBox="0 0 24 24"
         fill="none"
         stroke="currentColor"
         stroke-width="1.6"
         stroke-linecap="round"
         stroke-linejoin="round">
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20C5 20 1 12 1 12a21.77 21.77 0 0 1 5.06-7.94"/>
      <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 11 8 11 8a21.77 21.77 0 0 1-2.06 3.19"/>
      <path d="M1 1l22 22"/>
    </svg>
  `;
}

/* =========================================
   MUTASI (NEW ENGINE - walletMutations)
========================================= */

function ledgerDateString(date){
  const y=date.getFullYear(),m=String(date.getMonth()+1).padStart(2,"0"),d=String(date.getDate()).padStart(2,"0");
  return y+"-"+m+"-"+d;
}
function ledgerWeekRange(reference=new Date()){
  const start=new Date(reference.getFullYear(),reference.getMonth(),reference.getDate());
  const day=(start.getDay()+6)%7;
  start.setDate(start.getDate()-day);
  const end=new Date(start);end.setDate(end.getDate()+6);
  return {start:ledgerDateString(start),end:ledgerDateString(end)};
}
async function renderLedger(filterAsset = "ALL", startDate = "", endDate = ""){
  const user=auth.currentUser,content=document.getElementById("content");
  if(!user||!content)return;
  const fallback=ledgerWeekRange();
  startDate=startDate||fallback.start;endDate=endDate||fallback.end;
  const start=new Date(startDate+"T00:00:00"),end=new Date(endDate+"T00:00:00");
  const days=Math.round((end-start)/86400000);
  if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||days<0||days>6){
    alert("Rentang tanggal maksimal 7 hari. Silakan pilih tanggal yang valid.");
    return;
  }
  const endExclusive=new Date(end);endExclusive.setDate(endExclusive.getDate()+1);
  content.innerHTML='<div class="ledger-container" style="padding:20px;text-align:center;">Memuat mutasi...</div>';
  try{
    const mutationSnap=await getDocs(query(
      collection(db,"walletMutations"),
      where("userId","==",user.uid),
      where("createdAt",">=",Timestamp.fromDate(start)),
      where("createdAt","<",Timestamp.fromDate(endExclusive)),
      orderBy("createdAt","desc")
    ));
    const mutations=[];
    mutationSnap.forEach(docSnap=>{
      const data=docSnap.data();
      if(filterAsset==="ALL"||data.asset===filterAsset)mutations.push(data);
    });
    const labelMap={
      BOOKING_PAYMENT:"Pembayaran Booking",TOURNAMENT_PAYMENT:"Pendaftaran Tournament",
      BOOKING_REFUND:"Refund Booking",BOOKING_PENALTY:"Denda Pembatalan",
      SESSION_CASHBACK:"Cashback Session",TOPUP:"Top Up Saldo",TOPUP_BONUS:"Bonus Top Up",
      PURCHASE_PAYMENT:"Pembelian Produk",PURCHASE_REFUND:"Refund Produk",
      REDEEM_GPOINT:"Redeem Poin",REDEEM_GPOINT_REFUND:"Refund Redeem",
      ADMIN_ADJUSTMENT:"Penyesuaian Sistem",CHECKIN_REWARD:"Bonus Check-In"
    };
    const button=(label,asset)=>'<button type="button" style="padding:9px 15px;border-radius:10px;border:1px solid '+(filterAsset===asset?"#0f766e":"#d7cbb1")+';background:'+(filterAsset===asset?"#0f766e":"#fffaf0")+';color:'+(filterAsset===asset?"#fff":"#245b46")+';font-weight:600;" onclick="renderLedger(\''+asset+'\',document.getElementById(\'ledgerStartDate\').value,document.getElementById(\'ledgerEndDate\').value)">'+label+'</button>';
    let html=`
      <div class="ledger-container">
        <button type="button" style="display:inline-flex;align-items:center;gap:8px;padding:9px 14px;margin:0 0 12px;border:1px solid var(--color-border,#d7cbb1);border-radius:12px;background:var(--color-card,#fffaf0);color:var(--color-text,#245b46);font-weight:600;cursor:pointer;" onclick="renderWallet(true)">← Kembali ke Saldo</button>
        <h3>Mutasi Rekening</h3>
        <div style="padding:13px;border:1px solid #e4e8dc;border-radius:13px;background:#f8fbf2;margin:12px 0;">
          <strong style="display:block;margin-bottom:9px;">Rentang tanggal (maksimal 7 hari)</strong>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:9px;">
            <label style="font-size:12px;">Dari tanggal<input id="ledgerStartDate" type="date" value="${startDate}" style="display:block;width:100%;margin-top:5px;padding:9px;border:1px solid #d7cbb1;border-radius:9px;background:#fff;"></label>
            <label style="font-size:12px;">Sampai tanggal<input id="ledgerEndDate" type="date" value="${endDate}" style="display:block;width:100%;margin-top:5px;padding:9px;border:1px solid #d7cbb1;border-radius:9px;background:#fff;"></label>
          </div>
          <button type="button" style="margin-top:10px;padding:9px 15px;border:0;border-radius:9px;background:#a3e635;font-weight:700;" onclick="renderLedger('${filterAsset}',document.getElementById('ledgerStartDate').value,document.getElementById('ledgerEndDate').value)">Tampilkan Mutasi</button>
          <div style="font-size:11px;opacity:.65;margin-top:7px;">Periode: ${startDate} s.d. ${endDate}</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:14px 0 18px;">${button("Semua","ALL")}${button("Saldo","RUPIAH")}${button("GPoint","GPOINT")}</div>
    `;
    if(!mutations.length)html+='<div style="opacity:.6;margin-top:20px;">Tidak ada transaksi pada rentang tanggal ini.</div>';
    for(const d of mutations){
      const amount=Number(d.amount||0),label=labelMap[d.mutationType]||d.mutationType||"-";
      const isPoint=d.asset==="GPOINT";
      const amountText='<span style="color:'+(amount>=0?"#16a34a":"#dc2626")+';">'+(amount>=0?"+":"")+(isPoint?amount+" ⭐":"Rp "+Math.abs(amount).toLocaleString("id-ID"))+'</span>';
      const balanceText=isPoint?'Total: '+(d.balanceAfter??"-")+' ⭐':'Saldo: Rp '+(d.balanceAfter?.toLocaleString("id-ID")||"-");
      html+=`
        <div class="ledger-item">
          <div><div class="ledger-type">${label}</div><div class="ledger-date">${d.createdAt?.toDate?.().toLocaleString("id-ID")||"-"}</div>${d.description?'<div style="opacity:.6;font-size:12px;">'+d.description+'</div>':""}</div>
          <div style="text-align:right;"><div class="ledger-amount">${amountText}</div><div class="ledger-balance">${balanceText}</div></div>
        </div>`;
    }
    content.innerHTML=html;
  }catch(error){
    console.error("Wallet ledger query failed:",error);
    content.innerHTML='<div class="ledger-container"><p>Mutasi gagal dimuat. Periksa koneksi atau indeks Firestore.</p><button type="button" onclick="renderWallet(true)">Kembali ke Saldo</button></div>';
  }
}


/* =========================================
   TOP UP SHEET (FIXED - WITH USERNAME)
========================================= */

export async function renderTopUpSheet(){

  const content = document.getElementById("content");

  const QRIS_URL =
    "https://raw.githubusercontent.com/maledannirh-design/giltclub-mobile/main/app/image/qris_deposit.webp";

  content.innerHTML = `
    <div class="topup-sheet">

      <h3>Ajukan Top Up</h3>

      <!-- COUNTDOWN -->
      <div class="countdown-box">
        Selesaikan pembayaran dalam
        <div id="countdownTimer">15:00</div>
      </div>

      <!-- QRIS IMAGE -->
      <div class="qris-container">
        <img src="${QRIS_URL}" class="qris-image"/>
      </div>

      <!-- CARA PEMBAYARAN -->
      <div class="payment-guide">
        <h4>Cara Pembayaran</h4>
        <ol>
          <li>Buka aplikasi mBanking / eWallet</li>
          <li>Pilih menu QRIS / Scan QR</li>
          <li>Scan kode QR di atas</li>
          <li>Masukkan nominal sesuai top up</li>
          <li>Selesaikan pembayaran</li>
          <li>Kirim bukti transfer ke admin club</li>
        </ol>
      </div>

      <!-- INPUT NOMINAL -->
      <input 
        type="number" 
        id="topupAmount" 
        placeholder="Masukkan nominal (min 10.000)"
        class="topup-input"
      />

      <button id="submitTopup" class="btn-primary">
        Ajukan Top Up
      </button>

      <button id="cancelTopup" class="btn-danger">
        Batal
      </button>

    </div>
  `;

  startCountdown(15 * 60);

  document.getElementById("cancelTopup").onclick = ()=>{
    renderWallet();
  };

  document.getElementById("submitTopup").onclick = async ()=>{

    const amount = parseInt(
      document.getElementById("topupAmount").value
    );

    if(!amount || amount < 10000){
      alert("Minimal top up Rp 10.000");
      return;
    }

    try{

      // 🔥 AMBIL DATA USER SEKALI (AMAN)
      const userSnap = await getDoc(doc(db,"users",auth.currentUser.uid));
      const userData = userSnap.exists() ? userSnap.data() : {};

      await addDoc(collection(db,"walletTransactions"),{
        userId: auth.currentUser.uid,
        userName: userData.username || userData.fullName || "User", // ✅ FIX UTAMA
        type: "TOPUP",
        amount: amount,
        status: "PENDING",
        createdAt: serverTimestamp()
      });

      alert("Top Up diajukan. Silakan kirim bukti transfer ke admin.");
      renderWallet();

    }catch(err){
      console.error(err);
      alert("Gagal ajukan top up");
    }
  };
}

/* =========================================
   COUNTDOWN
========================================= */

function startCountdown(duration){

  let timer = duration;
  const el = document.getElementById("countdownTimer");

  const interval = setInterval(()=>{

    if(!el){
      clearInterval(interval);
      return;
    }

    const minutes = Math.floor(timer / 60);
    const seconds = timer % 60;

    el.innerText =
      `${minutes}:${seconds < 10 ? "0" : ""}${seconds}`;

    if(--timer < 0){
      clearInterval(interval);
      el.innerText = "Waktu habis";
    }

  },1000);
}


window.renderLedger = renderLedger;


// Expose wallet renderer for inline navigation buttons in the wallet/ledger UI.
window.renderWallet = renderWallet;


/* =====================================================
   G-WALLET INBOX — MANUAL INVOICE DELIVERY
===================================================== */
function invoiceMoney(value){return "Rp "+Number(value||0).toLocaleString("id-ID");}
function invoiceEscape(value){return String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));}
async function renderWalletInvoiceInbox(){
  const user=auth.currentUser,content=document.getElementById("content");if(!user||!content)return;
  content.innerHTML='<div class="wallet-invoice-page"><button class="wallet-invoice-back" id="walletInvoiceBack">← Kembali ke Saldo</button><h2>Inbox G-Wallet</h2><p>Invoice dan tagihan yang dikirim langsung kepada Anda.</p><div>Memuat invoice...</div></div>';
  document.getElementById("walletInvoiceBack").onclick=()=>renderWallet(true);
  try{
    const snap=await getDocs(query(collection(db,"invoices"),where("userId","==",user.uid)));
    const invoices=snap.docs.map(s=>({id:s.id,...s.data()})).sort((a,b)=>(b.createdAt?.toMillis?.()||0)-(a.createdAt?.toMillis?.()||0));
    const page=content.querySelector(".wallet-invoice-page");
    page.innerHTML='<button class="wallet-invoice-back" id="walletInvoiceBack">← Kembali ke Saldo</button><h2>Inbox G-Wallet</h2><p>Invoice dan tagihan yang dikirim langsung kepada Anda.</p>'+(invoices.length?'<div class="wallet-invoice-list">'+invoices.map(d=>'<button type="button" class="wallet-invoice-list-item" data-invoice-id="'+invoiceEscape(d.id)+'"><span><b>'+invoiceEscape(d.invoiceNumber||d.id)+'</b><small>'+invoiceEscape(d.shortDescription||"Invoice GMTC")+'</small></span><span><strong>'+invoiceMoney(d.totalAmount)+'</strong><small>'+invoiceEscape(d.status||"UNPAID")+'</small></span></button>').join("")+'</div>':'<div class="wallet-invoice-empty">Belum ada invoice masuk.</div>');
    page.querySelector("#walletInvoiceBack").onclick=()=>renderWallet(true);
    page.querySelectorAll("[data-invoice-id]").forEach(btn=>btn.onclick=()=>renderWalletInvoiceDetail(invoices.find(d=>d.id===btn.dataset.invoiceId)));
  }catch(error){console.error(error);content.innerHTML='<div class="wallet-invoice-page"><button class="wallet-invoice-back" onclick="renderWallet(true)">← Kembali</button><p>Gagal memuat Inbox: '+invoiceEscape(error.message)+'</p></div>';}
}
let invoiceStatusRefreshHandler=null;
function renderWalletInvoiceDetail(d){
  const content=document.getElementById("content");if(!d||!content)return;
  if(invoiceStatusRefreshHandler){
    document.removeEventListener("visibilitychange",invoiceStatusRefreshHandler);
    window.removeEventListener("focus",invoiceStatusRefreshHandler);
  }
  invoiceStatusRefreshHandler=async()=>{
    if(document.visibilityState&&document.visibilityState!=="visible")return;
    try{
      const latest=await getDoc(doc(db,"invoices",d.id));
      if(!latest.exists())return;
      const latestStatus=latest.data().status||"UNPAID";
      if(latestStatus!==d.status){
        d={...d,...latest.data()};
        renderWalletInvoiceDetail(d);
      }
    }catch(error){console.warn("Invoice status refresh skipped:",error);}
  };
  document.addEventListener("visibilitychange",invoiceStatusRefreshHandler);
  window.addEventListener("focus",invoiceStatusRefreshHandler);
  const itemRows=(d.items||[]).map(item=>'<div class="wallet-invoice-line"><span>'+invoiceEscape(item.description)+'</span><b>'+invoiceMoney(item.amount)+'</b></div>').join("");
  const isPaid=d.status==="PAID";
  const paymentHtml='<section class="wallet-invoice-payment"><h3>Metode Pembayaran</h3><div class="wallet-invoice-payment-methods"><button type="button" data-payment="dana"><img src="./image/payment/dana.png" alt="DANA"><span>DANA / QRIS</span></button><button type="button" data-payment="mandiri"><img src="./image/payment/mandiri.png" alt="Mandiri"><span>Mandiri</span></button><button type="button" data-payment="bca"><img src="./image/payment/bca.png" alt="BCA"><span>BCA</span></button></div><div id="walletPaymentInfo"></div></section>';
  content.innerHTML='<div class="wallet-invoice-page"><button class="wallet-invoice-back" id="walletInvoiceListBack">← Inbox</button><article class="wallet-invoice-paper"><div class="wallet-invoice-brand">GMTC <small>INVOICE</small></div><div class="wallet-invoice-meta"><b>'+invoiceEscape(d.invoiceNumber||d.id)+'</b><span>'+invoiceEscape(d.customerName||"Member GMTC")+'</span></div><h3>'+invoiceEscape(d.shortDescription||"")+'</h3><pre>'+invoiceEscape(d.classDescription||"")+'</pre><div class="wallet-invoice-line"><span>Subtotal</span><b>'+invoiceMoney(d.subtotal)+'</b></div>'+itemRows+'<div class="wallet-invoice-grand"><span>TOTAL</span><b>'+invoiceMoney(d.totalAmount)+'</b></div><div class="wallet-invoice-status">STATUS: '+(isPaid?"LUNAS":invoiceEscape(d.status||"UNPAID"))+'</div></article>'+(isPaid?'<div class="wallet-invoice-confirmed wallet-invoice-paid-confirmed">Invoice sudah LUNAS. Terima kasih.</div>':paymentHtml)+(isPaid?'<button type="button" id="walletInvoicePaidBtn" class="wallet-invoice-paid-btn" disabled>LUNAS</button>':'<button type="button" id="walletInvoicePaidBtn" class="wallet-invoice-paid-btn">Saya Sudah Bayar</button>')+'</div>';
  document.getElementById("walletInvoiceListBack").onclick=renderWalletInvoiceInbox;
  content.querySelectorAll("[data-payment]").forEach(btn=>btn.onclick=()=>{
    const info=document.getElementById("walletPaymentInfo"),method=btn.dataset.payment;
    const details={
      dana:'<h4>DANA / QRIS</h4><p>Scan QRIS untuk melakukan pembayaran. Pastikan nama merchant dan nominal sesuai sebelum transfer.</p><img class="wallet-qris-image" src="./image/qris_deposit.webp" alt="QRIS GMTC">',
      mandiri:'<h4>Bank Mandiri</h4><p>Nama: Yayang Lely Mualifah</p><b>1340018460344</b><button type="button" data-copy-account="1340018460344">Salin Nomor Rekening</button>',
      bca:'<h4>Bank BCA</h4><p>Nama: Yayang Lely Mualifah</p><b>7825442693</b><button type="button" data-copy-account="7825442693">Salin Nomor Rekening</button>'
    };
    info.innerHTML=details[method];
    info.querySelector("[data-copy-account]")?.addEventListener("click",()=>navigator.clipboard?.writeText(info.querySelector("[data-copy-account]").dataset.copyAccount).then(()=>alert("Nomor rekening disalin.")));
  });
  const paidBtn=document.getElementById("walletInvoicePaidBtn");
  if(paidBtn&&!isPaid)paidBtn.onclick=async()=>{
    if(!confirm("Pastikan Anda sudah melakukan transfer. WhatsApp Admin GMTC akan dibuka untuk konfirmasi pembayaran."))return;
    const invoiceNumber=d.invoiceNumber||d.id;
    const amount=invoiceMoney(d.totalAmount);
    const message="halo admin gmtc,\nsaya sudah melakukan pembayaran untuk invoice "+invoiceNumber+", senilai "+amount+"\nmohon cek konfirmasi pembayaran";
    const waUrl="https://wa.me/6282253704720?text="+encodeURIComponent(message);
    // Open WhatsApp directly in the click gesture to avoid popup blocking.
    window.open(waUrl,"_blank","noopener,noreferrer");

    if(d.status==="UNPAID"){
      paidBtn.disabled=true;paidBtn.textContent="Mengirim...";
      try{
        const invoiceRef=doc(db,"invoices",d.id),eventRef=doc(collection(db,"invoiceEvents")),batch=writeBatch(db);
        batch.update(invoiceRef,{status:"WAITING_CONFIRMATION",memberMarkedPaidAt:serverTimestamp(),updatedAt:serverTimestamp()});
        batch.set(eventRef,{invoiceId:d.id,userId:auth.currentUser.uid,fromStatus:"UNPAID",toStatus:"WAITING_CONFIRMATION",actorId:auth.currentUser.uid,createdAt:serverTimestamp(),note:"Member opened WhatsApp payment confirmation"});
        await batch.commit();
        d.status="WAITING_CONFIRMATION";
        renderWalletInvoiceDetail(d);
      }catch(error){
        console.error(error);
        alert("WhatsApp sudah dibuka, tetapi status invoice belum berhasil diperbarui: "+(error.message||"Unknown error"));
        paidBtn.disabled=false;paidBtn.textContent="Saya Sudah Bayar";
      }
    }
  };
}
