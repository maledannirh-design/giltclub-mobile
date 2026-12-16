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
      <button type="button" class="videolab-btn cinema-room-btn gmtc-sportstainment-cinema" style="width:100%;min-height:118px;display:flex;align-items:center;justify-content:center;gap:12px;margin:0 0 17px;padding:18px;border:1px solid rgba(255,255,255,.5);border-radius:18px;cursor:pointer;background-image:linear-gradient(90deg,rgba(24,13,43,.48),rgba(24,13,43,.2)),url('data:image/webp;base64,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');background-size:cover;background-position:center 48%;color:#fff;font-size:16px;font-weight:850;text-shadow:0 2px 8px rgba(0,0,0,.85);box-shadow:0 8px 20px rgba(44,22,75,.2);">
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
