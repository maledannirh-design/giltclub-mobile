const MENU_COPY = {
  id: {
    welcome: "SELAMAT DATANG DI GMTC · MENU UTAMA",
    launcherTag: "Menu Hybrid",
    menuAria: "Menu Utama GMTC",
    schedule: "Jadwal",
    scheduleDesc: "Reservasi Kelas / Mabar",
    membership: "Membership",
    membershipDesc: "Status member, keuntungan, daftar.",
    learning: "Pembelajaran",
    learningDesc: "Kurikulum, Video Lab., materi.",
    information: "Informasi",
    informationDesc: "Panduan, aturan, tentang GMTC, FAQ."
  },
  en: {
    welcome: "WELCOME TO GMTC · MAIN MENU",
    launcherTag: "Hybrid launcher",
    menuAria: "GMTC Main Menu",
    schedule: "Schedule",
    scheduleDesc: "Class / Gameplay reservation",
    membership: "Membership",
    membershipDesc: "Status, benefit, register.",
    learning: "Learning",
    learningDesc: "Curriculum, Video Lab., Drill Subjects.",
    information: "Information",
    informationDesc: "Tutorial, Governance, About GMTC, FAQ."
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

  const scheduleCard = content.querySelector('[data-menu-card="schedule"]');
  if(scheduleCard){
    scheduleCard.setAttribute("role", "button");
    scheduleCard.setAttribute("tabindex", "0");
    scheduleCard.addEventListener("click", () => window.navigate?.("weeklySchedule"));
    scheduleCard.addEventListener("keydown", event => {
      if(event.key === "Enter" || event.key === " "){
        event.preventDefault();
        window.navigate?.("weeklySchedule");
      }
    });
  }

  const scheduleLabel = document.querySelector('[data-page="weeklySchedule"] span');
  if(scheduleLabel) scheduleLabel.textContent = lang === "en" ? "SCHEDULE" : "JADWAL";

  window.setGmtcMenuLanguage = setMenuLanguage;
}
