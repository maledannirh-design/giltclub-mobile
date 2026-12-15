import { auth, db } from "./firebase.js";
import { collection, doc, getDoc, runTransaction, serverTimestamp } from "./firestore.js";

const MEMBERSHIP = {
  id: {
    title: "Membership GMTC",
    subtitle: "Pilih keanggotaan yang sesuai untuk Anda.",
    vvip: "VVIP",
    regular: "Regular",
    yearly: "per tahun",
    vvipBenefits: ["Status keanggotaan VVIP", "Benefit dan fasilitas VVIP", "Kartu digital VVIP GMTC"],
    paylater: "Limit PayLater",
    paylaterNote: "Limit terpisah dari saldo G-Wallet. Aktif setelah kartu fisik diterima dan diaktivasi melalui QR kartu. Tagihan dibayar setiap akhir bulan.",
    paylaterTerms: "Tidak dapat diuangkan dan tidak dapat digunakan untuk membayar membership.",
    regularBenefits: ["Status keanggotaan Regular", "Akses fasilitas member", "Kartu digital Regular GMTC"],
    pay: "BAYAR DENGAN G-WALLET",
    guest: "Silakan masuk atau daftar untuk membeli membership.",
    login: "MASUK / DAFTAR",
    insufficient: "Saldo G-Wallet Anda tidak mencukupi. Silakan isi saldo terlebih dahulu.",
    success: "Pembayaran berhasil. Membership Anda telah diperbarui.",
    failed: "Pembayaran gagal. Saldo Anda tidak dipotong.",
    balance: "Saldo G-Wallet",
    flip: "Geser atau sentuh kartu untuk membalik",
    front: "Depan",
    back: "Belakang",
    processing: "Memproses pembayaran..."
  },
  en: {
    title: "GMTC Membership",
    subtitle: "Choose the membership that suits you.",
    vvip: "VVIP",
    regular: "Regular",
    yearly: "per year",
    vvipBenefits: ["VVIP membership status", "VVIP benefits and facilities", "GMTC VVIP digital card"],
    regularBenefits: ["Regular membership status", "Member facility access", "GMTC Regular digital card"],
    pay: "PAY WITH G-WALLET",
    guest: "Please log in or register to purchase a membership.",
    login: "LOG IN / REGISTER",
    insufficient: "Your G-Wallet balance is insufficient. Please top up first.",
    success: "Payment successful. Your membership has been updated.",
    failed: "Payment failed. Your balance has not been deducted.",
    balance: "G-Wallet balance",
    flip: "Swipe or tap the card to flip",
    front: "Front",
    back: "Back",
    processing: "Processing payment..."
  }
};

const PLANS = [
  {
    id: "VVIP",
    price: 75000,
    paylaterLimit: 350000,
    front: "./image/card/vvip_card.webp",
    back: "./image/card/vvip_card_back.png"
  },
  {
    id: "MEMBER",
    price: 50000,
    paylaterLimit: 200000,
    front: "./image/card/member_card.webp",
    back: "./image/card/member_card_back.png"
  }
];

function language(){
  try { return localStorage.getItem("gmtc-language") === "en" ? "en" : "id"; }
  catch (_) { return "id"; }
}

function rupiah(value){
  return new Intl.NumberFormat("id-ID", {style:"currency",currency:"IDR",maximumFractionDigits:0}).format(value);
}

function bindFlip(card){
  if(!card || card.dataset.bound === "true") return;
  card.dataset.bound = "true";
  let startX = 0, startY = 0, suppressClick = false;
  const flip = () => card.classList.toggle("is-flipped");
  card.addEventListener("pointerdown", event => { startX=event.clientX; startY=event.clientY; });
  card.addEventListener("pointerup", event => {
    const dx=event.clientX-startX, dy=event.clientY-startY;
    if(Math.abs(dx)>35 && Math.abs(dx)>Math.abs(dy)*1.2){
      suppressClick=true;
      flip();
    }
  });
  card.addEventListener("click", event => {
    if(suppressClick){ suppressClick=false; event.preventDefault(); return; }
    flip();
  });
  card.addEventListener("keydown", event => {
    if(event.key==="Enter" || event.key===" "){ event.preventDefault(); flip(); }
  });
}

function planMarkup(plan, t, lang, balance){
  const isVvip = plan.id === "VVIP";
  const title = isVvip ? t.vvip : t.regular;
  const benefits = isVvip ? t.vvipBenefits : t.regularBenefits;
  return `
    <section class="membership-plan membership-plan-${plan.id.toLowerCase()}">
      <div class="membership-plan-heading">
        <h2>${title}</h2>
        <span class="membership-period">${t.yearly}</span>
      </div>
      <div class="membership-flip-card" data-membership-flip tabindex="0" role="button" aria-label="${t.flip}">
        <div class="membership-flip-inner">
          <div class="gmtc-membership-face gmtc-membership-front">
            <img src="${plan.front}" alt="${title} membership card front" loading="lazy">
          </div>
          <div class="gmtc-membership-face gmtc-membership-back">
            <img src="${plan.back}" alt="${title} membership card back" loading="lazy">
          </div>
        </div>
      </div>
      <p class="membership-flip-hint">${t.flip}</p>
      <div class="membership-paylater-limit"><span>${t.paylater}</span><strong>${rupiah(plan.paylaterLimit)}</strong></div>
      <p class="membership-paylater-note">${t.paylaterNote}</p>
      <p class="membership-paylater-terms">${t.paylaterTerms}</p>
      <div class="membership-price-row">
        <strong>${rupiah(plan.price)}</strong>
        <span>/ ${t.yearly}</span>
      </div>
      <ul class="membership-benefits">${benefits.map(item=>`<li>${item}</li>`).join("")}</ul>
      ${auth.currentUser
        ? `<button class="membership-pay-button" data-pay-membership="${plan.id}">${t.pay}</button>`
        : `<button class="membership-pay-button" data-membership-login>${t.login}</button><p class="membership-guest-note">${t.guest}</p>`
      }
    </section>
  `;
}

export async function renderMembershipPage(){
  const content = document.getElementById("content");
  if(!content) return;
  const lang = language();
  const t = MEMBERSHIP[lang];
  let balance = null;
  if(auth.currentUser){
    try {
      const snap = await getDoc(doc(db,"users",auth.currentUser.uid));
      if(snap.exists()) balance = Number(snap.data().walletBalance || 0);
    } catch(error) {
      console.warn("Could not read membership wallet balance", error);
    }
  }

  content.innerHTML = `
    <main class="membership-page">
      <header class="membership-page-header">
        <div><h1>${t.title}</h1><p>${t.subtitle}</p></div>
        <div class="membership-language-switch">
          <button type="button" data-membership-lang="en" class="${lang==="en"?"active":""}">EN</button>
          <span>|</span>
          <button type="button" data-membership-lang="id" class="${lang==="id"?"active":""}">ID</button>
        </div>
      </header>
      ${balance !== null ? `<div class="membership-balance">${t.balance}: <strong>${rupiah(balance)}</strong></div>` : ""}
      ${PLANS.map(plan=>planMarkup(plan,t,lang,balance)).join("")}
    </main>
  `;

  content.querySelectorAll("[data-membership-flip]").forEach(bindFlip);
  content.querySelectorAll("[data-membership-lang]").forEach(button=>{
    button.addEventListener("click",()=>{
      try { localStorage.setItem("gmtc-language",button.dataset.membershipLang); } catch (_) {}
      renderMembershipPage();
    });
  });
  content.querySelectorAll("[data-membership-login]").forEach(button=>{
    button.addEventListener("click",()=>window.navigate?.("account"));
  });
  content.querySelectorAll("[data-pay-membership]").forEach(button=>{
    button.addEventListener("click",()=>purchaseMembership(button.dataset.payMembership,button));
  });
}

async function purchaseMembership(type, button){
  const user=auth.currentUser;
  const plan=PLANS.find(item=>item.id===type);
  const t=MEMBERSHIP[language()];
  if(!user || !plan) return;
  if(button.disabled) return;
  button.disabled=true;
  button.textContent=t.processing;

  try{
    const userRef=doc(db,"users",user.uid);
    const ledgerRef=doc(collection(db,"wallet_transactions"));
    await runTransaction(db,async transaction=>{
      const userSnap=await transaction.get(userRef);
      if(!userSnap.exists()) throw new Error("USER_NOT_FOUND");
      const userData=userSnap.data();
      const balance=Number(userData.walletBalance||0);
      if(balance<plan.price) throw new Error("INSUFFICIENT_BALANCE");

      const now=new Date();
      const currentExpiry=userData.membershipExpiresAt?.toDate
        ? userData.membershipExpiresAt.toDate()
        : (userData.membershipExpiresAt instanceof Date ? userData.membershipExpiresAt : null);
      const periodStart=currentExpiry && currentExpiry>now ? currentExpiry : now;
      const periodEnd=new Date(periodStart.getTime()+365*24*60*60*1000);
      const newBalance=balance-plan.price;

      transaction.update(userRef,{
        walletBalance:newBalance,
        membership:type,
        membershipPaidAt:serverTimestamp(),
        membershipExpiresAt:periodEnd
      });
      transaction.set(ledgerRef,{
        userId:user.uid,
        type:"MEMBERSHIP_PAYMENT",
        amount:-plan.price,
        balanceAfter:newBalance,
        referenceId:ledgerRef.id,
        membershipType:type,
        periodStart,
        periodEnd,
        createdAt:serverTimestamp()
      });
    });

    alert(t.success);
    await renderMembershipPage();
  }catch(error){
    console.error("Membership payment failed:",error);
    if(error.message==="INSUFFICIENT_BALANCE") alert(t.insufficient);
    else if(error.message==="USER_NOT_FOUND") alert("Data akun tidak ditemukan.");
    else alert(t.failed);
    button.disabled=false;
    button.textContent=t.pay;
  }
}
