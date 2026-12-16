const SPORTSTAINMENT_COPY = {
  id: { title: "Sportstainment", subtitle: "Permainan, hiburan, dan bioskop GMTC.", cinema: "Bioskop & Karaoke", cinemaDesc: "Nikmati ruang hiburan dan karaoke bersama komunitas." },
  en: { title: "Sportstainment", subtitle: "GMTC games, entertainment, and cinema.", cinema: "Cinema & Karaoke", cinemaDesc: "Enjoy the community entertainment and karaoke room." }
};

function getLanguage(){
  try { return localStorage.getItem("gmtc-language") === "en" ? "en" : "id"; }
  catch (_) { return "id"; }
}

export function renderSportstainment(){
  const content = document.getElementById("content");
  if(!content) return;
  const copy = SPORTSTAINMENT_COPY[getLanguage()];
  content.innerHTML = `
    <section class="gmtc-sportstainment-page" style="max-width:760px;margin:0 auto;padding:18px 14px 30px;">
      <header style="margin:0 0 18px;">
        <h1 style="font-size:25px;font-weight:850;margin:0 0 6px;color:var(--text-color,inherit);">${copy.title}</h1>
        <p style="font-size:12px;line-height:1.55;color:var(--muted-color,#8b95a7);margin:0;">${copy.subtitle}</p>
      </header>
      <button type="button" class="videolab-btn cinema-room-btn gmtc-sportstainment-cinema" style="width:100%;min-height:118px;display:flex;align-items:center;justify-content:center;gap:12px;margin:0 0 17px;padding:18px;border:1px solid rgba(255,255,255,.5);border-radius:18px;cursor:pointer;background-image:linear-gradient(90deg,rgba(24,13,43,.48),rgba(24,13,43,.2)),url('./assets/cinema-karaoke-banner.webp');background-size:cover;background-position:center 48%;color:#fff;font-size:16px;font-weight:850;text-shadow:0 2px 8px rgba(0,0,0,.85);box-shadow:0 8px 20px rgba(44,22,75,.2);">
        <i class="fa-solid fa-microphone" style="font-size:24px;"></i><span>${copy.cinema}</span>
      </button>
      <p style="font-size:10px;color:var(--muted-color,#8b95a7);margin:-8px 2px 17px;">${copy.cinemaDesc}</p>
      <!-- GMTC GALAXY GAME ENTRY -->
    <div class="home-galaxy-card" aria-label="GMTC Galaxy Game">
      <div class="home-galaxy-icon" aria-hidden="true">
        <svg viewBox="0 0 72 72">
          <defs><linearGradient id="galaxyShipMetal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".48" stop-color="#8cecff"/><stop offset="1" stop-color="#3974b9"/></linearGradient></defs>
          <path d="M36 5 C43 12 48 22 49 32 L64 45 L60 54 L45 48 L41 62 L36 67 L31 62 L27 48 L12 54 L8 45 L23 32 C24 22 29 12 36 5Z" fill="url(#galaxyShipMetal)" stroke="#d8faff" stroke-width="2"/>
          <path d="M36 15 C40 24 40 36 36 48 C32 36 32 24 36 15Z" fill="#173b68"/>
          <path d="M36 18 C39 25 39 31 36 36 C33 31 33 25 36 18Z" fill="#bafaff"/>
          <path d="M16 47 L28 42 L25 49 L13 52Z M56 47 L44 42 L47 49 L59 52Z" fill="#f6d36b"/>
          <path d="M31 61 L36 70 L41 61" fill="none" stroke="#ffb45d" stroke-width="3" stroke-linecap="round"/>
          <text x="36" y="45" text-anchor="middle" font-size="6.5" font-weight="900" fill="#fff2b5">GMTC</text>
        </svg>
      </div>
      <div class="home-galaxy-copy">
        <strong>GMTC GALAXY</strong>
        <span>Play. Survive. Become a Legend.</span>
        <small>Get Free GP and swap with Real Reward</small>
      </div>
      <div class="home-galaxy-actions">
        <a class="home-galaxy-play" href="./galaxy/">PLAY&nbsp; ›</a>
        <button class="home-galaxy-leaderboard" type="button"><i class="fa-solid fa-crown"></i> LEADERBOARD</button>
      </div>
    </div>

    <!-- GMTC ZEUS OLYMPUS GAME ENTRY -->
    <a class="home-zeus-card" href="./zeus/" aria-label="Play GMTC Zeus Olympus">
      <span class="home-zeus-lightning home-zeus-lightning-one" aria-hidden="true">ϟ</span>
      <span class="home-zeus-lightning home-zeus-lightning-two" aria-hidden="true">ϟ</span>
      <span class="home-zeus-content">
        <strong>ZEUS <em>OLYMPUS</em></strong>
        <span>THE POWER OF OLYMPUS</span>
        <small>Spin. Trigger the storm. Claim your treasure.</small>
      </span>
      <span class="home-zeus-play">PLAY&nbsp; ›</span>
      <span class="home-zeus-flash" aria-hidden="true"></span>
    </a>

    <!-- GMTC GAME WORLD — PROMOTIONAL ARTWORK -->
    <a class="home-game-world-banner" href="#" aria-label="GMTC Game World — Coming Soon">
      <img src="./assets/gmtc-game-world-banner.png" alt="GMTC Game World — Desa Petani dan Kota Pemilik Usaha. Coming Soon. Bangun dengan Gold and Silver Coin." loading="lazy">
    </a>
    </section>
  `;
  content.querySelector(".gmtc-sportstainment-cinema")?.addEventListener("click", () => {
    window.location.href = new URL("./cinema/", import.meta.url).href;
  });
  content.querySelector(".home-galaxy-leaderboard")?.addEventListener("click", () => {
    window.location.href = new URL("./galaxy/?leaderboard=1", import.meta.url).href;
  });
}
