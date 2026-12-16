const MENU_COPY = {
  id: {
    welcome: "SELAMAT DATANG DI GMTC · MENU UTAMA",
    launcherTag: "Menu Hybrid",
    menuAria: "Menu Utama GMTC",
    schedule: "Jadwal",
    scheduleDesc: "Reservasi Kelas / Mabar",
    scheduleChoicesTitle: "Pilih Tampilan Jadwal",
    scheduleChoicesSubtitle: "Akses jadwal tenis Anda dengan lebih mudah.",
    mySchedule: "Jadwal Saya", myScheduleDesc: "Seluruh booking aktif Anda.",
    weeklyView: "Tampilan Mingguan", weeklyViewDesc: "Lihat jadwal dalam carousel 7 hari.",
    calendarView: "Tampilan Calendar", calendarViewDesc: "Buka kalender bulanan GMTC.",
    membership: "Membership",
    membershipDesc: "Status member, keuntungan, daftar.",
    learning: "Pembelajaran",
    learningDesc: "Kurikulum, Video Lab., materi.",
    information: "Informasi",
    informationDesc: "Panduan, aturan, tentang GMTC, FAQ.",
    sportstainment: "Sportstainment", sportstainmentDesc: "Permainan, hiburan, bioskop.",
    marketplace: "Marketplace", marketplaceDesc: "GMTC Store, buka tokomu sendiri, berjualan antar-member.",
    profile: "Profile Akun", profileDesc: "Foto, biodata, atur privasi, daftar anggota, dan Skill Dashboard.",
    financial: "Financial", financialDesc: "Keuangan, saldo, mutasi, deposit, dan voucher."
  },
  en: {
    welcome: "WELCOME TO GMTC · MAIN MENU",
    launcherTag: "Hybrid launcher",
    menuAria: "GMTC Main Menu",
    schedule: "Schedule",
    scheduleDesc: "Class / Gameplay reservation",
    scheduleChoicesTitle: "Choose Schedule View",
    scheduleChoicesSubtitle: "Access your tennis schedule more easily.",
    mySchedule: "My Schedule", myScheduleDesc: "All your active bookings.",
    weeklyView: "Weekly View", weeklyViewDesc: "Browse the 7-day schedule carousel.",
    calendarView: "Calendar View", calendarViewDesc: "Open the GMTC monthly calendar.",
    membership: "Membership",
    membershipDesc: "Status, benefit, register.",
    learning: "Learning",
    learningDesc: "Curriculum, Video Lab., Drill Subjects.",
    information: "Information",
    informationDesc: "Tutorial, Governance, About GMTC, FAQ.",
    sportstainment: "Sportstainment", sportstainmentDesc: "Games, entertainment, and cinema.",
    marketplace: "Marketplace", marketplaceDesc: "GMTC Store, open your own store, sell among members.",
    profile: "Account Profile", profileDesc: "Photo, personal details, privacy settings, member list, and Skill Dashboard.",
    financial: "Financial", financialDesc: "Finance, balance, transactions, deposits, and vouchers."
  }
};

function getMenuLanguage(){
  try {
    const saved = localStorage.getItem("gmtc-language");
    return saved === "en" ? "en" : "id";
  } catch (_) {
    return "id";
  }
}

function setMenuLanguage(language){
  const selected = language === "en" ? "en" : "id";
  try { localStorage.setItem("gmtc-language", selected); } catch (_) {}
  renderMainMenu(selected);
  const learningCard = content.querySelector('[data-menu-card="learning"]');
  if(learningCard){
    learningCard.setAttribute("role", "button");
    learningCard.setAttribute("tabindex", "0");
    const openLearning = () => window.navigate?.("videolab");
    learningCard.addEventListener("click", openLearning);
    learningCard.addEventListener("keydown", event => {
      if(event.key === "Enter" || event.key === " "){
        event.preventDefault();
        openLearning();
      }
    });
  }

  const sportstainmentCard = content.querySelector('[data-menu-card="sportstainment"]');
  if(sportstainmentCard){
    sportstainmentCard.setAttribute("role", "button");
    sportstainmentCard.setAttribute("tabindex", "0");
    const openSportstainment = () => showSportstainmentChoices(content, lang);
    sportstainmentCard.addEventListener("click", openSportstainment);
    sportstainmentCard.addEventListener("keydown", event => {
      if(event.key === "Enter" || event.key === " "){
        event.preventDefault();
        openSportstainment();
      }
    });
  }

  const menuDestinations = {
    marketplace: "store",
    profile: "account",
    financial: "wallet"
  };
  Object.entries(menuDestinations).forEach(([cardName, destination]) => {
    const card = content.querySelector(`[data-menu-card="${cardName}"]`);
    if(!card) return;
    card.setAttribute("role", "button");
    card.setAttribute("tabindex", "0");
    card.addEventListener("click", () => window.navigate?.(destination));
    card.addEventListener("keydown", event => {
      if(event.key === "Enter" || event.key === " "){
        event.preventDefault();
        window.navigate?.(destination);
      }
    });
  });

  const scheduleLabel = document.querySelector('[data-page="weeklySchedule"] span');
  if(scheduleLabel) scheduleLabel.textContent = selected === "en" ? "SCHEDULE" : "JADWAL";
}

export function renderMainMenu(language = getMenuLanguage()){
  const content = document.getElementById("content");
  if(!content) return;

  const lang = language === "en" ? "en" : "id";
  const t = MENU_COPY[lang];

  content.innerHTML = `
    <section class="gmtc-launcher" aria-label="${t.menuAria}">
      <header class="gmtc-launcher-header">
        <div class="gmtc-launcher-brand">GMTC COMMUNITY</div>
        <div class="gmtc-launcher-tools">
          <span class="gmtc-launcher-tag">${t.launcherTag}</span>
          <div class="gmtc-language-switch" role="group" aria-label="Language">
            <button type="button" data-language="en" class="${lang === "en" ? "active" : ""}" aria-pressed="${lang === "en"}">EN</button>
            <span aria-hidden="true">|</span>
            <button type="button" data-language="id" class="${lang === "id" ? "active" : ""}" aria-pressed="${lang === "id"}">ID</button>
          </div>
        </div>
      </header>

      <p class="gmtc-launcher-welcome">${t.welcome}</p>

      <div class="gmtc-launcher-grid">
        <article class="gmtc-launcher-card" data-menu-card="schedule">
          <span class="gmtc-launcher-icon" aria-hidden="true"><i class="fa-regular fa-calendar-days"></i></span>
          <h2>${t.schedule}</h2>
          <p>${t.scheduleDesc}</p>
        </article>

        <article class="gmtc-launcher-card" data-menu-card="membership">
          <span class="gmtc-launcher-icon" aria-hidden="true"><i class="fa-solid fa-crown"></i></span>
          <h2>${t.membership}</h2>
          <p>${t.membershipDesc}</p>
        </article>

        <article class="gmtc-launcher-card" data-menu-card="learning">
          <span class="gmtc-launcher-icon" aria-hidden="true"><i class="fa-solid fa-graduation-cap"></i></span>
          <h2>${t.learning}</h2>
          <p>${t.learningDesc}</p>
        </article>

        <article class="gmtc-launcher-card" data-menu-card="information">
          <span class="gmtc-launcher-icon" aria-hidden="true"><i class="fa-regular fa-circle-question"></i></span>
          <h2>${t.information}</h2>
          <p>${t.informationDesc}</p>
        </article>

        <article class="gmtc-launcher-card" data-menu-card="sportstainment">
          <span class="gmtc-launcher-icon" aria-hidden="true"><i class="fa-solid fa-gamepad"></i></span>
          <h2>${t.sportstainment}</h2>
          <p>${t.sportstainmentDesc}</p>
        </article>

        <article class="gmtc-launcher-card" data-menu-card="marketplace">
          <span class="gmtc-launcher-icon" aria-hidden="true"><i class="fa-solid fa-store"></i></span>
          <h2>${t.marketplace}</h2>
          <p>${t.marketplaceDesc}</p>
        </article>

        <article class="gmtc-launcher-card" data-menu-card="profile">
          <span class="gmtc-launcher-icon" aria-hidden="true"><i class="fa-solid fa-id-card"></i></span>
          <h2>${t.profile}</h2>
          <p>${t.profileDesc}</p>
        </article>

        <article class="gmtc-launcher-card" data-menu-card="financial">
          <span class="gmtc-launcher-icon" aria-hidden="true"><i class="fa-solid fa-wallet"></i></span>
          <h2>${t.financial}</h2>
          <p>${t.financialDesc}</p>
        </article>
      </div>
    </section>
  `;

  content.querySelectorAll("[data-language]").forEach(button => {
    button.addEventListener("click", () => setMenuLanguage(button.dataset.language));
  });

  const membershipCard = content.querySelector('[data-menu-card="membership"]');
  if(membershipCard){
    membershipCard.setAttribute("role", "button");
    membershipCard.setAttribute("tabindex", "0");
    membershipCard.addEventListener("click", () => window.navigate?.("membership"));
    membershipCard.addEventListener("keydown", event => {
      if(event.key === "Enter" || event.key === " "){
        event.preventDefault();
        window.navigate?.("membership");
      }
    });
  }

  const sportstainmentCard = content.querySelector('[data-menu-card="sportstainment"]');
  if(sportstainmentCard){
    sportstainmentCard.setAttribute("role", "button");
    sportstainmentCard.setAttribute("tabindex", "0");
    const openSportstainment = () => window.navigate?.("sportstainment");
    sportstainmentCard.addEventListener("click", openSportstainment);
    sportstainmentCard.addEventListener("keydown", event => {
      if(event.key === "Enter" || event.key === " "){
        event.preventDefault();
        openSportstainment();
      }
    });
  }

  const scheduleCard = content.querySelector('[data-menu-card="schedule"]');
  if(scheduleCard){
    scheduleCard.setAttribute("role", "button");
    scheduleCard.setAttribute("tabindex", "0");
    const openScheduleChoices = () => showScheduleChoices(content, t);
    scheduleCard.addEventListener("click", openScheduleChoices);
    scheduleCard.addEventListener("keydown", event => {
      if(event.key === "Enter" || event.key === " "){
        event.preventDefault();
        openScheduleChoices();
      }
    });
  }

  const scheduleLabel = document.querySelector('[data-page="weeklySchedule"] span');
  if(scheduleLabel) scheduleLabel.textContent = lang === "en" ? "SCHEDULE" : "JADWAL";

  window.setGmtcMenuLanguage = setMenuLanguage;
}


function showScheduleChoices(content, t){
  content.querySelector("#gmtc-schedule-choice-overlay")?.remove();
  const overlay = document.createElement("div");
  overlay.id = "gmtc-schedule-choice-overlay";
  overlay.className = "gmtc-schedule-choice-overlay";
  overlay.innerHTML = `
    <style>
      .gmtc-schedule-choice-overlay{position:fixed;inset:0;z-index:1200;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(5,12,24,.68);backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px)}
      .gmtc-schedule-choice-panel{width:min(100%,440px);max-height:calc(100dvh - 36px);overflow:auto;background:var(--card-bg, #111827);color:var(--text-color, #f8fafc);border:1px solid rgba(148,163,184,.22);border-radius:22px;padding:20px;box-shadow:0 24px 80px rgba(0,0,0,.38)}
      .gmtc-schedule-choice-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:17px}
      .gmtc-schedule-choice-head h2{margin:0 0 5px;font-size:21px;font-weight:800}
      .gmtc-schedule-choice-head p{margin:0;color:var(--muted-color,#94a3b8);font-size:12px;line-height:1.5}
      .gmtc-schedule-choice-close{width:34px;height:34px;flex:0 0 34px;border:0;border-radius:50%;background:rgba(148,163,184,.14);color:inherit;font-size:23px;line-height:1;cursor:pointer}
      .gmtc-schedule-choice-list{display:grid;gap:11px}
      .gmtc-schedule-choice-item{width:100%;display:flex;align-items:center;gap:14px;text-align:left;padding:15px;border:1px solid rgba(148,163,184,.2);border-radius:15px;background:rgba(148,163,184,.07);color:inherit;cursor:pointer;transition:transform .16s ease,border-color .16s ease,background .16s ease}
      .gmtc-schedule-choice-item:active{transform:scale(.985)}
      .gmtc-schedule-choice-item:hover{border-color:rgba(59,130,246,.6);background:rgba(59,130,246,.09)}
      .gmtc-schedule-choice-icon{width:46px;height:46px;flex:0 0 46px;display:grid;place-items:center;border-radius:12px;background:rgba(59,130,246,.13);color:#60a5fa;font-size:20px}
      .gmtc-schedule-choice-copy{min-width:0;flex:1}
      .gmtc-schedule-choice-copy strong{display:block;font-size:14px;font-weight:800;margin-bottom:4px}
      .gmtc-schedule-choice-copy span{display:block;font-size:11px;line-height:1.45;color:var(--muted-color,#94a3b8)}
      .gmtc-schedule-choice-arrow{font-size:22px;color:var(--muted-color,#94a3b8)}
      @media(min-width:600px){.gmtc-schedule-choice-panel{padding:24px}.gmtc-schedule-choice-item{padding:17px}}
    </style>
    <section class="gmtc-schedule-choice-panel" role="dialog" aria-modal="true" aria-labelledby="gmtc-schedule-choice-title">
      <header class="gmtc-schedule-choice-head">
        <div><h2 id="gmtc-schedule-choice-title">${t.scheduleChoicesTitle}</h2><p>${t.scheduleChoicesSubtitle}</p></div>
        <button type="button" class="gmtc-schedule-choice-close" aria-label="Close">×</button>
      </header>
      <div class="gmtc-schedule-choice-list">
        <button type="button" class="gmtc-schedule-choice-item" data-schedule-destination="mySchedule">
          <span class="gmtc-schedule-choice-icon"><i class="fa-regular fa-calendar-check"></i></span>
          <span class="gmtc-schedule-choice-copy"><strong>01. ${t.mySchedule}</strong><span>${t.myScheduleDesc}</span></span>
          <span class="gmtc-schedule-choice-arrow">›</span>
        </button>
        <button type="button" class="gmtc-schedule-choice-item" data-schedule-destination="weeklySchedule">
          <span class="gmtc-schedule-choice-icon"><i class="fa-solid fa-calendar-week"></i></span>
          <span class="gmtc-schedule-choice-copy"><strong>02. ${t.weeklyView}</strong><span>${t.weeklyViewDesc}</span></span>
          <span class="gmtc-schedule-choice-arrow">›</span>
        </button>
        <button type="button" class="gmtc-schedule-choice-item" data-schedule-destination="booking">
          <span class="gmtc-schedule-choice-icon"><i class="fa-regular fa-calendar-days"></i></span>
          <span class="gmtc-schedule-choice-copy"><strong>03. ${t.calendarView}</strong><span>${t.calendarViewDesc}</span></span>
          <span class="gmtc-schedule-choice-arrow">›</span>
        </button>
      </div>
    </section>
  `;
  content.appendChild(overlay);
  const close = () => overlay.remove();
  overlay.querySelector(".gmtc-schedule-choice-close")?.addEventListener("click", close);
  overlay.addEventListener("click", event => { if(event.target === overlay) close(); });
  overlay.querySelectorAll("[data-schedule-destination]").forEach(button => {
    button.addEventListener("click", async () => {
      const destination = button.dataset.scheduleDestination;
      close();
      await window.navigate?.(destination);
    });
  });
}


function showSportstainmentChoices(content, lang){
  content.querySelector("#gmtc-sportstainment-overlay")?.remove();
  const isEnglish = lang === "en";
  const copy = isEnglish ? {
    title:"Sportstainment", subtitle:"Choose your entertainment experience.",
    games:"Games & Olympus", gamesDesc:"Explore GMTC games and Zeus — Olympus.",
    cinema:"Cinema & Karaoke", cinemaDesc:"Enjoy the GMTC entertainment room.",
    close:"Close"
  } : {
    title:"Sportstainment", subtitle:"Pilih pengalaman hiburan GMTC.",
    games:"Games & Olympus", gamesDesc:"Jelajahi permainan GMTC dan Zeus — Olympus.",
    cinema:"Bioskop & Karaoke", cinemaDesc:"Nikmati ruang hiburan GMTC.",
    close:"Tutup"
  };
  const overlay=document.createElement("div");
  overlay.id="gmtc-sportstainment-overlay";
  overlay.className="gmtc-schedule-choice-overlay";
  overlay.innerHTML=`
    <section class="gmtc-schedule-choice-panel" role="dialog" aria-modal="true" aria-labelledby="gmtc-sportstainment-title">
      <header class="gmtc-schedule-choice-head">
        <div><h2 id="gmtc-sportstainment-title">${copy.title}</h2><p>${copy.subtitle}</p></div>
        <button type="button" class="gmtc-schedule-choice-close" aria-label="${copy.close}">×</button>
      </header>
      <div class="gmtc-schedule-choice-list">
        <button type="button" class="gmtc-schedule-choice-item" data-sportstainment-destination="games">
          <span class="gmtc-schedule-choice-icon"><i class="fa-solid fa-gamepad"></i></span>
          <span class="gmtc-schedule-choice-copy"><strong>01. ${copy.games}</strong><span>${copy.gamesDesc}</span></span>
          <span class="gmtc-schedule-choice-arrow">›</span>
        </button>
        <button type="button" class="gmtc-schedule-choice-item" data-sportstainment-destination="cinema">
          <span class="gmtc-schedule-choice-icon"><i class="fa-solid fa-film"></i></span>
          <span class="gmtc-schedule-choice-copy"><strong>02. ${copy.cinema}</strong><span>${copy.cinemaDesc}</span></span>
          <span class="gmtc-schedule-choice-arrow">›</span>
        </button>
      </div>
    </section>`;
  content.appendChild(overlay);
  const close=()=>overlay.remove();
  overlay.querySelector(".gmtc-schedule-choice-close")?.addEventListener("click",close);
  overlay.addEventListener("click",event=>{if(event.target===overlay)close();});
  overlay.querySelectorAll("[data-sportstainment-destination]").forEach(button=>{
    button.addEventListener("click",async()=>{
      const destination=button.dataset.sportstainmentDestination;
      close();
      if(destination==="games"){
        window.location.href=new URL("./zeus/",import.meta.url).href;
      }else{
        await window.navigate?.("cinema");
      }
    });
  });
}
