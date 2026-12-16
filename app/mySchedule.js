import { db, auth } from "./firebase.js";
import {
  collection,
  query,
  where,
  getDocs,
  documentId
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

let requestToken = 0;

const COPY = {
  id: {
    title: "Jadwal Saya",
    subtitle: "Seluruh sesi yang sudah Anda booking dan masih aktif.",
    active: "BOOKING AKTIF",
    booked: "Booked",
    notes: "Catatan Sesi",
    noNotes: "Belum ada catatan untuk sesi ini.",
    emptyTitle: "Belum Ada Jadwal Aktif",
    emptyText: "Booking aktif Anda akan muncul di sini setelah melakukan reservasi.",
    loginTitle: "Masuk untuk Melihat Jadwal",
    loginText: "Silakan masuk ke akun GMTC untuk melihat seluruh booking aktif Anda.",
    login: "Masuk",
    loading: "Memuat jadwal Anda...",
    error: "Jadwal belum dapat dimuat. Silakan coba kembali.",
    location: "Lokasi",
    dateLabel: "Tanggal",
    timeLabel: "Waktu",
    refresh: "Muat Ulang"
  },
  en: {
    title: "My Schedule",
    subtitle: "All sessions you have booked that are still active.",
    active: "ACTIVE BOOKINGS",
    booked: "Booked",
    notes: "Session Notes",
    noNotes: "No notes have been added to this session.",
    emptyTitle: "No Active Schedule Yet",
    emptyText: "Your active bookings will appear here after you make a reservation.",
    loginTitle: "Sign In to View Your Schedule",
    loginText: "Please sign in to your GMTC account to see all your active bookings.",
    login: "Sign In",
    loading: "Loading your schedule...",
    error: "Your schedule could not be loaded. Please try again.",
    location: "Location",
    dateLabel: "Date",
    timeLabel: "Time",
    refresh: "Refresh"
  }
};

function language(){
  try { return localStorage.getItem("gmtc-language") === "en" ? "en" : "id"; }
  catch (_) { return "id"; }
}
function t(key){ return COPY[language()][key] || COPY.id[key] || key; }

function escapeHtml(value){
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[char]));
}

function getWitaToday(){
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone:"Asia/Makassar", year:"numeric", month:"2-digit", day:"2-digit"
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function formatSessionDate(dateValue){
  const [year, month, day] = String(dateValue).split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  return date.toLocaleDateString(language() === "en" ? "en-US" : "id-ID", {
    weekday:"long", day:"numeric", month:"long", year:"numeric"
  });
}

function sessionTimestamp(schedule){
  const date = String(schedule.date || "");
  const time = String(schedule.startTime || "00:00");
  return Date.parse(date + "T" + time + ":00+08:00");
}

function sessionTitle(schedule){
  const raw = schedule.sessionType || schedule.tier || schedule.mode || "Tennis Session";
  return escapeHtml(String(raw).trim());
}

function renderSession(schedule){
  const notes = String(schedule.notes || "").trim();
  const time = escapeHtml(schedule.startTime || "--:--") + " – " + escapeHtml(schedule.endTime || "--:--");
  const location = schedule.court || schedule.location || "";
  const secondary = [schedule.mode, schedule.sportType && schedule.sportType !== "tennis" ? schedule.sportType : ""]
    .filter(Boolean).map(escapeHtml).join(" · ");
  return `
    <article class="gms-session-card">
      <div class="gms-session-accent"></div>
      <div class="gms-session-body">
        <div class="gms-session-topline">
          <span class="gms-session-date">${escapeHtml(formatSessionDate(schedule.date))}</span>
          <span class="gms-session-status">${t("booked")}</span>
        </div>
        <h2 class="gms-session-title">${sessionTitle(schedule)}</h2>
        ${secondary ? `<div class="gms-session-secondary">${secondary}</div>` : ""}
        <div class="gms-session-meta">
          <span><i class="fa-regular fa-clock"></i><span><small>${t("timeLabel")}</small><strong>${time}</strong></span></span>
          ${location ? `<span><i class="fa-solid fa-location-dot"></i><span><small>${t("location")}</small><strong>${escapeHtml(location)}</strong></span></span>` : ""}
        </div>
        <section class="gms-session-notes">
          <div class="gms-notes-heading"><i class="fa-regular fa-note-sticky"></i><strong>${t("notes")}</strong></div>
          <div class="gms-notes-content ${notes ? "" : "is-empty"}">${notes ? escapeHtml(notes).replace(/\\r?\\n/g, "<br>") : t("noNotes")}</div>
        </section>
      </div>
    </article>
  `;
}

function renderStyles(){
  return `
    <style>
      .gms-page{max-width:760px;margin:0 auto;padding:18px 14px 34px;color:var(--text-color,inherit)}
      .gms-header{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin:0 0 18px}
      .gms-header h1{font-size:25px;line-height:1.15;font-weight:850;margin:0 0 6px}
      .gms-header p{font-size:12px;line-height:1.55;color:var(--muted-color,#8b95a7);margin:0}
      .gms-count{flex:0 0 auto;border:1px solid rgba(34,197,94,.25);background:rgba(34,197,94,.1);color:#22c55e;border-radius:999px;padding:7px 10px;font-size:9px;font-weight:850;letter-spacing:.07em}
      .gms-session-list{display:grid;gap:13px}
      .gms-session-card{position:relative;overflow:hidden;display:flex;border:1px solid var(--border-color,rgba(148,163,184,.2));border-radius:17px;background:var(--card-bg,rgba(148,163,184,.055));box-shadow:0 7px 22px rgba(0,0,0,.07)}
      .gms-session-accent{width:4px;flex:0 0 4px;background:linear-gradient(180deg,#3b82f6,#22c55e)}
      .gms-session-body{min-width:0;flex:1;padding:15px}
      .gms-session-topline{display:flex;align-items:center;justify-content:space-between;gap:8px}
      .gms-session-date{font-size:11px;font-weight:800;letter-spacing:.025em;color:var(--muted-color,#94a3b8)}
      .gms-session-status{font-size:9px;font-weight:850;color:#22c55e;background:rgba(34,197,94,.1);padding:5px 8px;border-radius:999px;white-space:nowrap}
      .gms-session-title{font-size:18px;line-height:1.25;font-weight:850;margin:10px 0 3px}
      .gms-session-secondary{font-size:11px;color:var(--muted-color,#94a3b8);margin-bottom:9px}
      .gms-session-meta{display:flex;flex-wrap:wrap;gap:13px;margin-top:12px}
      .gms-session-meta>span{display:flex;align-items:center;gap:8px;min-width:0}
      .gms-session-meta>span>i{font-size:15px;color:#60a5fa}
      .gms-session-meta small,.gms-session-meta strong{display:block}
      .gms-session-meta small{font-size:9px;color:var(--muted-color,#94a3b8);margin-bottom:2px}
      .gms-session-meta strong{font-size:12px;font-weight:750}
      .gms-session-notes{margin-top:14px;padding:12px;border:1px solid rgba(59,130,246,.16);border-radius:12px;background:rgba(59,130,246,.055)}
      .gms-notes-heading{display:flex;align-items:center;gap:7px;font-size:11px;font-weight:850;margin-bottom:7px;color:#60a5fa}
      .gms-notes-content{font-size:12px;line-height:1.65;white-space:normal;overflow-wrap:anywhere}
      .gms-notes-content.is-empty{color:var(--muted-color,#94a3b8);font-style:italic}
      .gms-empty-state,.gms-loading-state,.gms-error-state{padding:34px 18px;text-align:center;border:1px dashed var(--border-color,rgba(148,163,184,.25));border-radius:16px;color:var(--muted-color,#94a3b8)}
      .gms-empty-state strong{display:block;color:var(--text-color,inherit);font-size:16px;margin-bottom:7px}
      .gms-empty-state p{font-size:12px;line-height:1.6;margin:0}
      .gms-refresh{border:1px solid var(--border-color,rgba(148,163,184,.25));background:transparent;color:inherit;border-radius:10px;padding:8px 11px;font-size:11px;font-weight:750;cursor:pointer}
      .gms-login-button{display:inline-block;margin-top:14px;padding:10px 17px;border:0;border-radius:10px;background:#2563eb;color:white;font-weight:800}
    </style>
  `;
}

function renderLoading(content){
  content.innerHTML = renderStyles() + `<section class="gms-page"><div class="gms-loading-state">${t("loading")}</div></section>`;
}

export async function renderMySchedule(){
  const token = ++requestToken;
  const content = document.getElementById("content");
  if(!content) return;
  const user = auth.currentUser;
  if(!user){
    content.innerHTML = renderStyles() + `
      <section class="gms-page">
        <header class="gms-header"><div><h1>${t("title")}</h1><p>${t("subtitle")}</p></div></header>
        <div class="gms-empty-state"><strong>${t("loginTitle")}</strong><p>${t("loginText")}</p><button type="button" class="gms-login-button">${t("login")}</button></div>
      </section>`;
    content.querySelector(".gms-login-button")?.addEventListener("click", async () => {
      const navigation = await import("./navigation.js");
      await navigation.navigate("account");
      document.getElementById("loginBtn")?.click();
    });
    return;
  }

  renderLoading(content);
  try{
    const bookingQuery = query(
      collection(db, "bookings"),
      where("userId", "==", user.uid),
      where("status", "==", "active")
    );
    const bookingSnapshot = await getDocs(bookingQuery);
    if(token !== requestToken || auth.currentUser?.uid !== user.uid) return;

    const bookings = bookingSnapshot.docs.map(item => ({id:item.id, ...item.data()}));
    const scheduleIds = [...new Set(bookings.map(item => item.scheduleId).filter(Boolean))];
    const schedules = [];
    for(let i=0;i<scheduleIds.length;i+=30){
      const chunk = scheduleIds.slice(i,i+30);
      const snapshot = await getDocs(query(
        collection(db, "schedules"),
        where(documentId(), "in", chunk)
      ));
      schedules.push(...snapshot.docs.map(item => ({id:item.id, ...item.data()})));
    }

    if(token !== requestToken || auth.currentUser?.uid !== user.uid) return;
    const today = getWitaToday();
    const now = Date.now();
    const activeSchedules = schedules
      .filter(schedule => {
        if(!schedule.date || schedule.date < today) return false;
        if(["cancelled","canceled"].includes(String(schedule.status || "").toLowerCase())) return false;
        const endTime = String(schedule.endTime || schedule.startTime || "23:59");
        const end = Date.parse(String(schedule.date) + "T" + endTime + ":00+08:00");
        return Number.isFinite(end) && end >= now;
      })
      .sort((a,b) => sessionTimestamp(a) - sessionTimestamp(b));

    const bookingScheduleIds = new Set(bookings.map(item => item.scheduleId));
    const visibleSchedules = activeSchedules.filter(schedule => bookingScheduleIds.has(schedule.id));
    content.innerHTML = renderStyles() + `
      <section class="gms-page">
        <header class="gms-header">
          <div><h1>${t("title")}</h1><p>${t("subtitle")}</p></div>
          <span class="gms-count">${visibleSchedules.length} ${t("active")}</span>
        </header>
        ${visibleSchedules.length
          ? `<div class="gms-session-list">${visibleSchedules.map(renderSession).join("")}</div>`
          : `<div class="gms-empty-state"><strong>${t("emptyTitle")}</strong><p>${t("emptyText")}</p></div>`}
      </section>`;
  }catch(error){
    console.error("My Schedule load failed:", error);
    if(token !== requestToken) return;
    content.innerHTML = renderStyles() + `
      <section class="gms-page">
        <header class="gms-header"><div><h1>${t("title")}</h1><p>${t("subtitle")}</p></div></header>
        <div class="gms-error-state">${t("error")}</div>
      </section>`;
  }
}
