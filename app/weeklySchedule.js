import { db, auth } from "./firebase.js";
import {
  collection,
  onSnapshot,
  query,
  where
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

let unsubscribeWeeklySchedules = null;
let selectedDate = null;
let weekStart = null;
let weeklySchedules = [];
let isWeeklyLoading = false;
let renderToken = 0;

const COPY = {
  id: {
    title: "Jadwal Tenis", subtitle: "Pilih tanggal untuk melihat sesi yang tersedia.",
    today: "Hari ini", previous: "Minggu sebelumnya", next: "Minggu berikutnya",
    sessions: "sesi", participants: "Partisipan", rate: "Rate / Jam",
    noSessions: "Belum ada jadwal tenis pada tanggal ini.", loading: "Memuat jadwal...",
    loadError: "Jadwal belum dapat dimuat. Silakan coba kembali.",
    open: "Open", closed: "Closed", finished: "Selesai", cancelled: "Dibatalkan",
    cashbackMember: "Cashback Member", cashbackVVIP: "Cashback VVIP", book: "Reservasi Kelas", signIn: "Masuk untuk Reservasi", full: "Slot Penuh"
  },
  en: {
    title: "Tennis Schedule", subtitle: "Select a date to view available sessions.",
    today: "Today", previous: "Previous week", next: "Next week",
    sessions: "sessions", participants: "Participants", rate: "Rate / Hour",
    noSessions: "No tennis sessions scheduled for this date.", loading: "Loading schedule...",
    loadError: "Schedule could not be loaded. Please try again.",
    open: "Open", closed: "Closed", finished: "Finished", cancelled: "Cancelled",
    cashbackMember: "Member Cashback", cashbackVVIP: "VVIP Cashback", book: "Reserve Class", signIn: "Sign in to reserve", full: "Fully Booked"
  }
};

function getLanguage(){
  try { return localStorage.getItem("gmtc-language") === "en" ? "en" : "id"; }
  catch (_) { return "id"; }
}

function t(key){
  return COPY[getLanguage()][key] || COPY.id[key] || key;
}

function getWitaDateString(date = new Date()){
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Makassar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const value = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

function parseDate(value){
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12, 0, 0);
}

function dateString(date){
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getMonday(date){
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  const offset = (monday.getDay() + 6) % 7;
  monday.setDate(monday.getDate() - offset);
  return monday;
}

function shiftDate(date, days){
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function changeWeek(days){
  const today = getWitaDateString();
  const todayDate = parseDate(today);
  const minimumWeekStart = getMonday(todayDate);
  const selectedOffset = selectedDate && weekStart
    ? Math.max(0, Math.min(6, Math.round((parseDate(selectedDate) - weekStart) / 86400000)))
    : 0;

  const requestedWeek = shiftDate(weekStart, days);
  // Previous-week navigation remains available from future weeks, but clamps
  // at the current week so dates before today can never be displayed.
  weekStart = requestedWeek < minimumWeekStart ? minimumWeekStart : requestedWeek;

  let nextSelected = shiftDate(weekStart, selectedOffset);
  if(dateString(nextSelected) < today) nextSelected = todayDate;
  selectedDate = dateString(nextSelected);
  subscribeToWeek();
}

function formatMoney(value){
  const amount = Number(value);
  if(!Number.isFinite(amount) || amount <= 0) return "";
  return "Rp " + amount.toLocaleString("id-ID");
}

function escapeHtml(value){
  const entities = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  };
  return String(value ?? "").replace(/[&<>"']/g, char => entities[char]);
}

function getSessionStatus(schedule){
  const status = String(schedule.status || "open").toLowerCase();
  if(status === "cancelled" || status === "canceled"){
    return {label:t("cancelled"), className:"cancelled"};
  }
  if(status === "closed"){
    return {label:t("closed"), className:"closed"};
  }

  const endTime = schedule.endTime || "23:59";
  const endAt = Date.parse(`${schedule.date}T${endTime}:00+08:00`);
  if(Number.isFinite(endAt) && Date.now() > endAt){
    return {label:t("finished"), className:"finished"};
  }
  return {label:t("open"), className:"open"};
}

function getSessionTitle(schedule){
  const titleCase = value => String(value).trim().split(/([ -]+)/).map(part =>
    /^[ -]+$/.test(part) ? part : part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()
  ).join("");
  const kind = titleCase(schedule.sessionType || schedule.tier || (getLanguage() === "en" ? "Session" : "Sesi"));
  const mode = schedule.mode ? titleCase(schedule.mode) : "";
  return escapeHtml([kind, mode].filter(Boolean).join(" "));
}

function renderDateCarousel(){
  const today = getWitaDateString();
  const todayDate = parseDate(today);
  const days = Array.from({length:7}, (_, index) => shiftDate(weekStart, index));
  const locale = getLanguage() === "en" ? "en-US" : "id-ID";
  const selected = selectedDate || today;
  const weekLabelStart = days.find(day => dateString(day) >= today) || days[0];
  const previousDisabled = dateString(weekStart) <= dateString(getMonday(todayDate));

  return `
    <section class="gws-week-section">
      <div class="gws-week-heading">
        <button type="button" class="gws-week-arrow" data-week-shift="-7" aria-label="${t("previous")}" ${previousDisabled ? "disabled" : ""}>‹</button>
        <div class="gws-week-label">${weekLabelStart.toLocaleDateString(locale,{day:"numeric",month:"short"})} – ${days[6].toLocaleDateString(locale,{day:"numeric",month:"short",year:"numeric"})}</div>
        <button type="button" class="gws-week-arrow" data-week-shift="7" aria-label="${t("next")}">›</button>
      </div>
      <div class="gws-date-carousel" aria-label="${getLanguage() === "en" ? "Select a date, swipe to change week" : "Pilih tanggal, geser untuk pindah minggu"}">
        ${days.map(day => {
          const value = dateString(day);
          if(value < today) return '<span class="gws-date-item gws-date-empty" aria-hidden="true"></span>';
          const weekday = new Intl.DateTimeFormat(locale,{weekday:"short"}).format(day);
          const isToday = value === today;
          return `
            <button type="button" class="gws-date-item ${value === selected ? "selected" : ""} ${isToday ? "today" : ""}" data-select-date="${value}" aria-pressed="${value === selected}">
              <span class="gws-date-day">${escapeHtml(weekday)}</span>
              <strong>${day.getDate()}</strong>
              ${isToday ? `<small>${t("today")}</small>` : '<small>&nbsp;</small>'}
            </button>
          `;
        }).join("")}
      </div>
    </section>
  `;
}

function renderSessionCard(schedule){
  const status = getSessionStatus(schedule);
  const maxPlayers = Math.max(0, Number(schedule.maxPlayers) || 0);
  const availableSlots = Math.max(0, Number(schedule.slots ?? maxPlayers) || 0);
  const occupied = Math.min(maxPlayers, Math.max(0, maxPlayers - availableSlots));
  const memberCashback = Number(schedule.cashbackMember) || 0;
  const vvipCashback = Number(schedule.cashbackVVIP) || 0;
  const cashbackRows = [
    memberCashback > 0 ? `<div class="gws-cashback-row"><span>${t("cashbackMember")}</span><strong>${formatMoney(memberCashback)}</strong></div>` : "",
    vvipCashback > 0 ? `<div class="gws-cashback-row"><span>${t("cashbackVVIP")}</span><strong>${formatMoney(vvipCashback)}</strong></div>` : ""
  ].filter(Boolean).join("");

  return `
    <article class="gws-session-card">
      <div class="gws-session-top">
        <h3>${getSessionTitle(schedule)}</h3>
        <span class="gws-status ${status.className}">${status.label}</span>
      </div>
      <div class="gws-session-time">
        <i class="fa-regular fa-clock" aria-hidden="true"></i>
        ${escapeHtml(schedule.startTime || "--:--")} – ${escapeHtml(schedule.endTime || "--:--")}
      </div>
      <div class="gws-session-info">
        <div><span>${t("participants")}</span><strong>${occupied} / ${maxPlayers}</strong></div>
        <div><span>${t("rate")}</span><strong>${formatMoney(schedule.pricePerHour) || "—"}</strong></div>
      </div>
      ${cashbackRows ? `<div class="gws-cashback-list">${cashbackRows}</div>` : ""}
      ${status.className === "open" ? `
        <button type="button" class="gws-book-button" data-book-schedule="${escapeHtml(schedule.id)}" ${availableSlots <= 0 ? "disabled" : ""}>
          ${availableSlots <= 0 ? t("full") : (auth.currentUser ? t("book") : t("signIn"))}
        </button>
      ` : ""}
    </article>
  `;
}

function renderSelectedDay(){
  const target = document.getElementById("gws-session-list");
  if(!target) return;
  const date = selectedDate;
  if(isWeeklyLoading){
    target.innerHTML = `<div class="gws-loading">${t("loading")}</div>`;
    return;
  }
  const sessions = weeklySchedules
    .filter(schedule => schedule.date === date && (schedule.sportType || "tennis") === "tennis")
    .sort((a,b) => String(a.startTime || "").localeCompare(String(b.startTime || "")));

  const day = parseDate(date);
  const dayLabel = day.toLocaleDateString(getLanguage() === "en" ? "en-US" : "id-ID", {
    weekday:"long", day:"numeric", month:"long"
  });

  target.innerHTML = `
    <div class="gws-selected-heading">
      <h2>${escapeHtml(dayLabel)}</h2>
      <span>${sessions.length} ${t("sessions")}</span>
    </div>
    ${sessions.length
      ? sessions.map(renderSessionCard).join("")
      : `<div class="gws-empty">${t("noSessions")}</div>`}
  `;
}

function renderPage(){
  const content = document.getElementById("content");
  if(!content) return;
  const token = ++renderToken;

  content.innerHTML = `
    <section class="gws-page">
      <header class="gws-page-header">
        <div>
          <h1>${t("title")}</h1>
          <p>${t("subtitle")}</p>
        </div>
      </header>
      ${renderDateCarousel()}
      <div id="gws-session-list" class="gws-session-list">
        <div class="gws-loading">${t("loading")}</div>
      </div>
    </section>
  `;

  content.querySelectorAll("[data-select-date]").forEach(button => {
    button.addEventListener("click", () => {
      selectedDate = button.dataset.selectDate;
      content.querySelectorAll("[data-select-date]").forEach(item => {
        const active = item.dataset.selectDate === selectedDate;
        item.classList.toggle("selected", active);
        item.setAttribute("aria-pressed", String(active));
      });
      renderSelectedDay();
    });
  });

  content.querySelectorAll("[data-week-shift]").forEach(button => {
    button.addEventListener("click", () => {
      changeWeek(Number(button.dataset.weekShift));
    });
  });

  const carousel = content.querySelector(".gws-date-carousel");
  let touchStartX = null;
  carousel?.addEventListener("touchstart", event => {
    touchStartX = event.changedTouches[0]?.clientX ?? null;
  }, {passive:true});
  carousel?.addEventListener("touchend", event => {
    if(touchStartX === null) return;
    const delta = (event.changedTouches[0]?.clientX ?? touchStartX) - touchStartX;
    touchStartX = null;
    if(Math.abs(delta) < 45) return;
    changeWeek(delta < 0 ? 7 : -7);
  }, {passive:true});

  content.querySelectorAll("[data-book-schedule]").forEach(button => {
    button.addEventListener("click", async () => {
      const scheduleId = button.dataset.bookSchedule;
      if(!scheduleId || button.disabled) return;
      const schedule = weeklySchedules.find(item => item.id === scheduleId);
      if(!schedule?.date) return;
      if(!auth.currentUser){
        await window.navigate?.("account");
        return;
      }
      button.disabled = true;
      try {
        const bookingModule = await import("./booking.js");
        if(!bookingModule.setWeeklySelectedDate(schedule.date)) return;
        const navigationModule = await import("./navigation.js");
        await navigationModule.navigate("booking");
      } catch(error) {
        console.error("Open class reservation details failed:", error);
      } finally {
        if(button.isConnected) button.disabled = false;
      }
    });
  });

  renderSelectedDay();
  if(token !== renderToken) return;
}

function subscribeToWeek(){
  if(unsubscribeWeeklySchedules){
    unsubscribeWeeklySchedules();
    unsubscribeWeeklySchedules = null;
  }
  isWeeklyLoading = true;
  const today = getWitaDateString();
  const weekFirstDate = dateString(weekStart);
  // Query only today onward; do not read historical schedule documents.
  const startDate = weekFirstDate < today ? today : weekFirstDate;
  const endDate = dateString(shiftDate(weekStart, 6));
  const list = document.getElementById("gws-session-list");
  if(list) list.innerHTML = `<div class="gws-loading">${t("loading")}</div>`;

  const weekQuery = query(
    collection(db, "schedules"),
    where("date", ">=", startDate),
    where("date", "<=", endDate)
  );

  unsubscribeWeeklySchedules = onSnapshot(weekQuery, snapshot => {
    weeklySchedules = snapshot.docs.map(item => ({id:item.id, ...item.data()}));
    isWeeklyLoading = false;
    renderPage();
  }, error => {
    isWeeklyLoading = false;
    console.error("Weekly schedule listener failed:", error);
    const target = document.getElementById("gws-session-list");
    if(target) target.innerHTML = `<div class="gws-empty gws-error">${t("loadError")}</div>`;
  });
}

export function renderWeeklySchedule(){
  const today = getWitaDateString();
  selectedDate = today;
  weekStart = getMonday(parseDate(today));
  isWeeklyLoading = true;
  renderPage();
  subscribeToWeek();
}

export function cleanupWeeklySchedule(){
  if(unsubscribeWeeklySchedules){
    unsubscribeWeeklySchedules();
    unsubscribeWeeklySchedules = null;
  }
  weeklySchedules = [];
  isWeeklyLoading = false;
}

// Safe rebuild trigger: no runtime behavior change.
