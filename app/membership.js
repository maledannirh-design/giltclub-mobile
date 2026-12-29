import { auth, db } from "./firebase.js";
import { collection, doc, getDoc, runTransaction, serverTimestamp } from "./firestore.js";
import { requestTransactionPin, validateTransactionPin } from "./pinTrx.js";

const MEMBERSHIP = {
  id: {
    title: "Membership GMTC",
    subtitle: "Pilih keanggotaan yang sesuai untuk Anda.",
    vvip: "VVIP",
    regular: "Regular",
    yearly: "per tahun",
    vvipBenefits: ["Status keanggotaan VVIP", "Benefit dan fasilitas VVIP", "Kartu digital VVIP GMTC"],
    regularBenefits: ["Status keanggotaan Regular", "Akses fasilitas member", "Kartu digital Regular GMTC"],
    paylater: "Limit PayLater",
    paylaterNote: "Limit terpisah dari saldo G-Wallet. Aktif setelah kartu fisik diterima dan diaktivasi melalui QR kartu. Tagihan dibayar setiap akhir bulan.",
    paylaterTerms: "Tidak dapat diuangkan dan tidak dapat digunakan untuk membayar membership.",
    pay: "BAYAR DENGAN G-WALLET",
    guest: "Silakan masuk atau daftar untuk membeli membership.",
    login: "MASUK / DAFTAR",
    insufficient: "Saldo G-Wallet Anda tidak mencukupi. Silakan isi saldo terlebih dahulu.",
    success: "Pembayaran sukses! Membership Anda telah aktif selama 1 tahun.",
    failed: "Pembayaran gagal. Saldo Anda tidak dipotong.",
    balance: "Saldo G-Wallet",
    flip: "Geser atau sentuh kartu untuk membalik",
    processing: "Memproses pembayaran...",
    enterNameTitle: "Isi nama kartu Anda",
    enterNameHint: "Nama ini akan ditampilkan pada kartu membership dan kartu G-Wallet.",
    namePlaceholder: "Nama pada kartu",
    confirm: "CONFIRM",
    cancel: "BATAL",
    confirmTitle: "Konfirmasi pembayaran",
    cardName: "Nama kartu",
    membership: "Membership",
    annualFee: "Biaya tahunan",
    continue: "LANJUTKAN PEMBAYARAN",
    paid: "PEMBAYARAN SUKSES",
    granted: "MEMBERSHIP DIAKTIFKAN",
    grantedNote: "Membership diberikan oleh Administrasi GMTC.",
    activeStatus: "Status Membership Anda",
    expires: "Berlaku sampai",
    locked: "Pilihan membership sudah dikunci untuk periode ini.",
    upgrade: "UPGRADE TO VVIP",
    upgradeNote: "Pengajuan upgrade akan diteruskan ke Concierge GMTC.",
    pinCancel: "Pembayaran dibatalkan. Saldo Anda tidak dipotong.",
    pinInvalid: "PIN transaksi salah atau tidak dapat diverifikasi.",
    nameRequired: "Nama kartu wajib diisi.",
    vvipIneligible: "Anda belum bisa mendaftar VVIP. Silakan ikuti salah satu syarat berikut:\n\n1. Deposit Rp1.000.000 dan tidak ditarik selama 6 bulan; atau\n2. Mengikuti 2 kali sesi private.\n\nSilakan upgrade ke VVIP Membership setelah Anda memenuhi salah satu syarat tersebut."
  },
  en: {
    title: "GMTC Membership",
    subtitle: "Choose the membership that suits you.",
    vvip: "VVIP",
    regular: "Regular",
    yearly: "per year",
    vvipBenefits: ["VVIP membership status", "VVIP benefits and facilities", "GMTC VVIP digital card"],
    regularBenefits: ["Regular membership status", "Member facility access", "GMTC Regular digital card"],
    paylater: "PayLater Limit",
    paylaterNote: "Separate from G-Wallet balance. Activated after receiving the physical card and scanning its QR code. Bills are due at month-end.",
    paylaterTerms: "Cannot be withdrawn as cash or used to pay membership fees.",
    pay: "PAY WITH G-WALLET",
    guest: "Please log in or register to purchase a membership.",
    login: "LOG IN / REGISTER",
    insufficient: "Your G-Wallet balance is insufficient. Please top up first.",
    success: "Payment successful! Your membership is active for one year.",
    failed: "Payment failed. Your balance has not been deducted.",
    balance: "G-Wallet balance",
    flip: "Swipe or tap the card to flip",
    processing: "Processing payment...",
    enterNameTitle: "Enter your card name",
    enterNameHint: "This name will appear on your membership card and G-Wallet card.",
    namePlaceholder: "Name on card",
    confirm: "CONFIRM",
    cancel: "CANCEL",
    confirmTitle: "Payment confirmation",
    cardName: "Card name",
    membership: "Membership",
    annualFee: "Annual fee",
    continue: "CONTINUE TO PAYMENT",
    paid: "PAYMENT SUCCESSFUL",
    granted: "MEMBERSHIP ACTIVATED",
    grantedNote: "Membership granted by GMTC Administration.",
    activeStatus: "Your Membership Status",
    expires: "Valid until",
    locked: "Membership selection is locked for this period.",
    upgrade: "UPGRADE TO VVIP",
    upgradeNote: "Your upgrade request will be sent to GMTC Concierge.",
    pinCancel: "Payment cancelled. Your balance has not been deducted.",
    pinInvalid: "Transaction PIN is incorrect or could not be verified.",
    nameRequired: "Card name is required.",
    vvipIneligible: "You are not yet eligible for VVIP Membership. Please complete one of these requirements:\n\n1. Maintain a deposit of Rp1,000,000 without withdrawal for 6 months; or\n2. Attend 2 private sessions.\n\nYou may upgrade to VVIP Membership after meeting either requirement."
  }
};

const PLANS = [
  { id: "VVIP", price: 75000, paylaterLimit: 350000, front: "./image/card/vvip_card.webp", back: "./image/card/vvip_card_back.png" },
  { id: "MEMBER", price: 50000, paylaterLimit: 200000, front: "./image/card/member_card.webp", back: "./image/card/member_card_back.png" }
];

const CONCIERGE_PHONE = "6282253704720";
const PAYMENT_FIELD = "2027_card_payment";

function language(){
  try { return localStorage.getItem("gmtc-language") === "en" ? "en" : "id"; }
  catch (_) { return "id"; }
}
function rupiah(value){
  return new Intl.NumberFormat("id-ID", {style:"currency",currency:"IDR",maximumFractionDigits:0}).format(value);
}
function escapeHtml(value){
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  })[char]);
}
function formatDate(value){
  const date = value?.toDate ? value.toDate() : new Date(value);
  if(Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("id-ID",{day:"numeric",month:"long",year:"numeric"});
}

function hasVvipEligibility(userData){
  return String(userData?.["vvip eligibility"] ?? "").trim().toLowerCase() === "yes";
}

function hasActiveMembershipPayment(userData){
  const expiry = userData.membershipExpiresAt?.toDate
    ? userData.membershipExpiresAt.toDate()
    : (userData.membershipExpiresAt ? new Date(userData.membershipExpiresAt) : null);
  const expiryActive = Boolean(expiry && expiry > new Date());
  if(userData.membershipGrantSource === "ADMIN_GRANTED" && expiryActive) return true;
  // Preserve the existing purchased-membership flag behavior.
  if(userData[PAYMENT_FIELD] === true) return true;
  return Boolean(userData.membershipPaidAt && expiryActive);
}
function bindFlip(card){
  if(!card || card.dataset.bound === "true") return;
  card.dataset.bound = "true";
  let startX=0,startY=0,suppressClick=false;
  const flip=()=>card.classList.toggle("is-flipped");
  card.addEventListener("pointerdown",event=>{startX=event.clientX;startY=event.clientY;});
  card.addEventListener("pointerup",event=>{
    const dx=event.clientX-startX,dy=event.clientY-startY;
    if(Math.abs(dx)>35&&Math.abs(dx)>Math.abs(dy)*1.2){suppressClick=true;flip();}
  });
  card.addEventListener("click",event=>{
    if(suppressClick){suppressClick=false;event.preventDefault();return;}
    flip();
  });
  card.addEventListener("keydown",event=>{
    if(event.key==="Enter"||event.key===" "){event.preventDefault();flip();}
  });
}

function openNameDialog(t){
  return new Promise(resolve=>{
    const overlay=document.createElement("div");
    overlay.className="membership-dialog-overlay";
    overlay.innerHTML=`
      <div class="membership-dialog" role="dialog" aria-modal="true">
        <h3>${t.enterNameTitle}</h3>
        <p>${t.enterNameHint}</p>
        <input class="membership-name-input" type="text" maxlength="28" autocomplete="name" placeholder="${t.namePlaceholder}">
        <div class="membership-dialog-actions">
          <button type="button" data-dialog-cancel class="membership-dialog-secondary">${t.cancel}</button>
          <button type="button" data-dialog-confirm class="membership-dialog-primary">${t.confirm}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const input=overlay.querySelector("input");
    const finish=value=>{overlay.remove();resolve(value);};
    overlay.querySelector("[data-dialog-cancel]").onclick=()=>finish(null);
    overlay.querySelector("[data-dialog-confirm]").onclick=()=>{
      const name=input.value.trim().replace(/\s+/g," ");
      if(!name){input.setCustomValidity(t.nameRequired);input.reportValidity();return;}
      finish(name);
    };
    overlay.addEventListener("click",event=>{if(event.target===overlay)finish(null);});
    input.focus();
  });
}

function openPaymentConfirm(t,plan,name){
  return new Promise(resolve=>{
    const overlay=document.createElement("div");
    overlay.className="membership-dialog-overlay";
    overlay.innerHTML=`
      <div class="membership-dialog" role="dialog" aria-modal="true">
        <h3>${t.confirmTitle}</h3>
        <div class="membership-confirm-row"><span>${t.cardName}</span><strong>${escapeHtml(name)}</strong></div>
        <div class="membership-confirm-row"><span>${t.membership}</span><strong>${plan.id==="VVIP"?"VVIP":"Regular"}</strong></div>
        <div class="membership-confirm-row membership-confirm-total"><span>${t.annualFee}</span><strong>${rupiah(plan.price)}</strong></div>
        <div class="membership-dialog-actions">
          <button type="button" data-dialog-cancel class="membership-dialog-secondary">${t.cancel}</button>
          <button type="button" data-dialog-confirm class="membership-dialog-primary">${t.continue}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const finish=value=>{overlay.remove();resolve(value);};
    overlay.querySelector("[data-dialog-cancel]").onclick=()=>finish(false);
    overlay.querySelector("[data-dialog-confirm]").onclick=()=>finish(true);
    overlay.addEventListener("click",event=>{if(event.target===overlay)finish(false);});
  });
}

function upgradeUrl(){
  const message="Halo Admin, saya member Regular GMTC dan ingin mengajukan upgrade membership ke VVIP. Apakah saya berkesempatan untuk melakukan upgrade tersebut?";
  return "https://wa.me/"+CONCIERGE_PHONE+"?text="+encodeURIComponent(message);
}

function planMarkup(plan,t,userData,isPaid){
  const isVvip=plan.id==="VVIP";
  const title=isVvip?t.vvip:t.regular;
  const benefits=isVvip?t.vvipBenefits:t.regularBenefits;
  const selected=isPaid && userData.membership===plan.id;
  const isAdminGranted=selected && userData.membershipGrantSource==="ADMIN_GRANTED";
  const locked=isPaid && !selected;
  const cardName=userData.nama_kartu || userData.fullName || "-";
  const expires=userData.membershipExpiresAt;
  return `
    <section class="membership-plan membership-plan-${plan.id.toLowerCase()} ${locked?"membership-plan-locked":""} ${selected?"membership-plan-selected":""}">
      <div class="membership-plan-heading"><h2>${title}</h2><span class="membership-period">${t.yearly}</span></div>
      <div class="membership-flip-card" data-membership-flip tabindex="0" role="button" aria-label="${t.flip}">
        <div class="membership-flip-inner">
          <div class="gmtc-membership-face gmtc-membership-front"><img src="${plan.front}" alt="${title} membership card front" loading="lazy"></div>
          <div class="gmtc-membership-face gmtc-membership-back"><img src="${plan.back}" alt="${title} membership card back" loading="lazy"></div>
        </div>
      </div>
      <p class="membership-flip-hint">${t.flip}</p>
      <div class="membership-paylater-limit"><span>${t.paylater}</span><strong>${rupiah(plan.paylaterLimit)}</strong></div>
      <p class="membership-paylater-note">${t.paylaterNote}</p>
      <p class="membership-paylater-terms">${t.paylaterTerms}</p>
      <div class="membership-price-row"><strong>${rupiah(plan.price)}</strong><span>/ ${t.yearly}</span></div>
      <ul class="membership-benefits">${benefits.map(item=>`<li>${item}</li>`).join("")}</ul>
      ${selected ? `
        <div class="membership-payment-success ${isAdminGranted?"membership-admin-granted":""}">
          <strong><span>✓</span> ${isAdminGranted?t.granted:t.paid}</strong>
          <p>${t.activeStatus}: <b>${title}</b></p>
          <p>${t.cardName}: <b>${escapeHtml(cardName)}</b></p>
          <p>${t.expires}: <b>${formatDate(expires)}</b></p>
          ${isAdminGranted?'<p class="membership-grant-note">'+t.grantedNote+'</p>':""}
        </div>
      ` : locked ? `
        <div class="membership-locked-status"><span>🔒</span> ${t.locked}</div>
      ` : auth.currentUser ? `
        <button class="membership-pay-button" data-pay-membership="${plan.id}">${t.pay}</button>
      ` : `
        <button class="membership-pay-button" data-membership-login>${t.login}</button><p class="membership-guest-note">${t.guest}</p>
      `}
    </section>
  `;
}

export async function renderMembershipPage(){
  const content=document.getElementById("content");
  if(!content)return;
  const lang=language(),t=MEMBERSHIP[lang];
  let userData={};
  if(auth.currentUser){
    try{
      const snap=await getDoc(doc(db,"users",auth.currentUser.uid));
      if(snap.exists())userData=snap.data();
    }catch(error){console.warn("Could not read membership data",error);}
  }
  const balance=Number(userData.walletBalance||0);
  const isPaid=hasActiveMembershipPayment(userData);
  const paidPlan=isPaid?userData.membership:null;

  content.innerHTML=`
    <main class="membership-page">
      <header class="membership-page-header">
        <div><h1>${t.title}</h1><p>${t.subtitle}</p></div>
        <div class="membership-language-switch">
          <button type="button" data-membership-lang="en" class="${lang==="en"?"active":""}">EN</button><span>|</span>
          <button type="button" data-membership-lang="id" class="${lang==="id"?"active":""}">ID</button>
        </div>
      </header>
      ${auth.currentUser?`<div class="membership-balance">${t.balance}: <strong>${rupiah(balance)}</strong></div>`:""}
      ${PLANS.map(plan=>planMarkup(plan,t,userData,isPaid)).join("")}
      ${isPaid&&paidPlan==="MEMBER"?`
        <section class="membership-upgrade-panel">
          <h3>Regular Member</h3>
          <p>${t.upgradeNote}</p>
          <a class="membership-upgrade-button" href="${upgradeUrl()}" target="_blank" rel="noopener noreferrer">${t.upgrade}</a>
        </section>`:""}
    </main>`;

  content.querySelectorAll("[data-membership-flip]").forEach(bindFlip);
  content.querySelectorAll("[data-membership-lang]").forEach(button=>{
    button.addEventListener("click",()=>{
      try{localStorage.setItem("gmtc-language",button.dataset.membershipLang);}catch(_){}
      renderMembershipPage();
    });
  });
  content.querySelectorAll("[data-membership-login]").forEach(button=>button.addEventListener("click",()=>window.navigate?.("account")));
  content.querySelectorAll("[data-pay-membership]").forEach(button=>button.addEventListener("click",()=>{
    const type=button.dataset.payMembership;
    // Eligibility is checked before opening card-name, confirmation or payment dialogs.
    if(type==="VVIP" && !hasVvipEligibility(userData)){
      alert(t.vvipIneligible);
      return;
    }
    purchaseMembership(type,button);
  }));
}

async function purchaseMembership(type,button){
  const user=auth.currentUser,plan=PLANS.find(item=>item.id===type),t=MEMBERSHIP[language()];
  if(!user||!plan||button.disabled)return;
  button.disabled=true;
  button.textContent=t.processing;
  try{
    const name=await openNameDialog(t);
    if(name===null){button.disabled=false;button.textContent=t.pay;return;}
    const confirmed=await openPaymentConfirm(t,plan,name);
    if(!confirmed){button.disabled=false;button.textContent=t.pay;return;}

    const pin=await requestTransactionPin();
    if(!pin){alert(t.pinCancel);button.disabled=false;button.textContent=t.pay;return;}
    const pinCheck=await validateTransactionPin(user.uid,pin);
    if(!pinCheck.valid){
      alert(pinCheck.reason||t.pinInvalid);
      button.disabled=false;button.textContent=t.pay;return;
    }

    const userRef=doc(db,"users",user.uid);
    const mutationRef=doc(collection(db,"walletMutations"));
    await runTransaction(db,async transaction=>{
      const userSnap=await transaction.get(userRef);
      if(!userSnap.exists())throw new Error("USER_NOT_FOUND");
      const userData=userSnap.data();
      // Re-check inside the transaction to prevent stale UI or eligibility changes
      // from allowing an ineligible VVIP purchase.
      if(type==="VVIP" && !hasVvipEligibility(userData))throw new Error("VVIP_NOT_ELIGIBLE");
      if(hasActiveMembershipPayment(userData))throw new Error("ALREADY_PAID");
      const balance=Number(userData.walletBalance||0);
      if(balance<plan.price)throw new Error("INSUFFICIENT_BALANCE");

      const now=new Date();
      const expiresAt=new Date(now.getTime()+365*24*60*60*1000);
      const newBalance=balance-plan.price;
      transaction.update(userRef,{
        walletBalance:newBalance,
        membership:type,
        membershipPaidAt:serverTimestamp(),
        membershipExpiresAt:expiresAt,
        [PAYMENT_FIELD]:true,
        membershipGrantSource:"PURCHASED",
        membershipGrantedAt:null,
        membershipGrantedBy:null,
        membershipGrantReason:null,
        nama_kartu:name,
        paylaterLimit:Number(plan.paylaterLimit)||0
      });
      transaction.set(mutationRef,{
        userId:user.uid,
        asset:"RUPIAH",
        mutationType:"MEMBERSHIP_PAYMENT",
        amount:-plan.price,
        balanceAfter:newBalance,
        referenceId:mutationRef.id,
        description:"Pembayaran Membership "+type+" 2027",
        createdAt:serverTimestamp(),
        createdBy:user.uid,
        status:"success"
      });
    });

    // Refresh from the committed user document before showing the success alert.
    await renderMembershipPage();
    alert(t.success);
  }catch(error){
    console.error("Membership payment failed:",error);
    const messages={
      INSUFFICIENT_BALANCE:t.insufficient,
      ALREADY_PAID:t.locked,
      VVIP_NOT_ELIGIBLE:t.vvipIneligible,
      USER_NOT_FOUND:"Data akun tidak ditemukan."
    };
    alert(messages[error.message]||t.failed);
    button.disabled=false;button.textContent=t.pay;
  }
}
