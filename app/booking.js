import { db, auth } from "./firebase.js";
import { getOfficialPhotoUrl } from "./profilePhoto.js";
import { createBooking, cancelBooking } from "./services/bookingService.js";
import { showToast, showConfirm } from "./ui.js";
import { 
  collection,
  query,
  where,
  getDoc,
  doc,
  getDocs,
  updateDoc,
  deleteDoc,
  onSnapshot,
  addDoc,
  runTransaction,   // ✅ TAMBAHKAN INI
  serverTimestamp,
  documentId
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { requestTransactionPin, validateTransactionPin } from "./pinTrx.js";


/* ===============================
   STATE
================================= */

let unsubscribeSchedules = null;
let unsubscribeBookings = null;
let bookingsListenerUserId = null;
let bookingRenderGeneration = 0;
let upcomingScheduleRefreshGeneration = 0;
let bookingLock = false;
let allSchedules = [];
let calendarSchedules = [];
let upcomingBookedSchedules = [];
let userBookings = [];
let currentMonth = new Date();
let selectedSport = "all";
let selectedSessionDate = null;
let calendarFocusDate = null;
let slideDirection = "next";
let players = [];
let matches = [];
let editedMatches = {};
let playerMap = {};
let currentScheduleId = null;
let globalPlayerMap = null;


// Reusable member-access modal for actions outside the Account page.
function showMemberAccessPopup(){
  let overlay = document.getElementById("bookingMemberAccessOverlay");
  if(!overlay){
    overlay = document.createElement("div");
    overlay.id = "bookingMemberAccessOverlay";
    overlay.className = "member-access-overlay";
    overlay.innerHTML = `
      <div class="member-access-card" role="dialog" aria-modal="true" aria-labelledby="bookingMemberAccessTitle">
        <button type="button" class="member-access-close" aria-label="Tutup">×</button>
        <div class="member-access-icon">🔒</div>
        <h2 class="member-access-title" id="bookingMemberAccessTitle">Akses Khusus Member</h2>
        <div class="member-access-actions">
          <div class="member-access-option">
            <button type="button" class="member-access-register">Daftar</button>
            <p>Belum jadi anggota? Klik daftar</p>
          </div>
          <div class="member-access-option">
            <button type="button" class="member-access-login">Masuk</button>
            <p>Sudah punya akun? Klik masuk</p>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const close = () => overlay.classList.remove("show");
    overlay.addEventListener("click", event => { if(event.target === overlay) close(); });
    overlay.querySelector(".member-access-close").addEventListener("click", close);
    overlay.querySelector(".member-access-register").addEventListener("click", async () => {
      close();
      const nav = await import("./navigation.js");
      await nav.navigate("account");
      document.getElementById("registerBtn")?.click();
    });
    overlay.querySelector(".member-access-login").addEventListener("click", async () => {
      close();
      const nav = await import("./navigation.js");
      await nav.navigate("account");
      document.getElementById("loginBtn")?.click();
    });
  }
  overlay.classList.add("show");
}

/* ===============================
   RENDER BOOKING PAGE
================================= */

export async function renderBooking() {

  const renderGeneration = ++bookingRenderGeneration;
  const content = document.getElementById("content");
  if (!content) return;

  // Unsubscribe jadwal lama SEBELUM await apa pun agar listener tidak bertumpuk.
  if (unsubscribeSchedules) {
    unsubscribeSchedules();
    unsubscribeSchedules = null;
  }

  content.innerHTML = `<div style="padding:20px;text-align:center;opacity:.6;">Loading...</div>`;

  // Booking pengguna dipantau terpisah. Perubahan jadwal tidak lagi memuat ulang
  // seluruh booking pengguna.
  const userId = auth.currentUser?.uid || null;
  if (bookingsListenerUserId !== userId) {
    if (unsubscribeBookings) {
      unsubscribeBookings();
      unsubscribeBookings = null;
    }

    bookingsListenerUserId = userId;
    userBookings = [];
    upcomingBookedSchedules = [];
    mergeScheduleLists();

    if (userId) {
      const userBookingsQuery = query(
        collection(db, "bookings"),
        where("userId", "==", userId),
        where("status", "==", "active")
      );

      unsubscribeBookings = onSnapshot(
        userBookingsQuery,
        (snapshot) => {
          userBookings = snapshot.docs.map(d => ({
            id: d.id,
            ...d.data()
          }));
          refreshUpcomingBookedSchedules().catch(error => {
            console.error("Upcoming booked schedules load failed:", error);
          });
          renderFullUI();
        },
        (error) => {
          console.error("User bookings listener failed:", error);
        }
      );
    }
  }

  if (renderGeneration !== bookingRenderGeneration) return;

  // Dengarkan jadwal hanya untuk rentang bulan yang sedang dilihat.
  // Jadwal booking mendatang di luar rentang dimuat terpisah berdasarkan ID booking.
  const monthStart = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1);
  const monthEnd = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0);
  const startDate = formatDate(monthStart);
  const endDate = formatDate(monthEnd);

  unsubscribeSchedules = onSnapshot(
    query(
      collection(db, "schedules"),
      where("date", ">=", startDate),
      where("date", "<=", endDate)
    ),
    (snapshot) => {
      calendarSchedules = snapshot.docs.map(d => ({
        id: d.id,
        ...d.data()
      }));
      mergeScheduleLists();

      // Keep the session popup open when a slot is locked/unlocked.
      // Refresh the popup contents for the selected date instead of replacing it with the calendar.
      const popup = document.getElementById("popupContainer");
      const openDate = popup?.dataset?.date;
      if (popup && popup.innerHTML.trim() && openDate) {
        openSessionPopup(openDate);
      } else {
        renderFullUI();
      }
    },
    (error) => {
      console.error("Monthly schedules listener failed:", error);
    }
  );
}

export function setWeeklySelectedDate(dateStr){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ""))) return false;
  const [year, month] = dateStr.split("-").map(Number);
  currentMonth = new Date(year, month - 1, 1);

  // Treat the handoff exactly like tapping this date in the monthly Calendar:
  // renderFullUI() will open that date's session list after schedule data loads.
  calendarFocusDate = null;
  selectedSessionDate = dateStr;
  return true;
}

// Stop Firestore listeners when leaving the Booking page.
export function cleanupBookingListeners(){
  selectedSessionDate = null;
  bookingRenderGeneration++;
  upcomingScheduleRefreshGeneration++;

  if (unsubscribeSchedules) {
    unsubscribeSchedules();
    unsubscribeSchedules = null;
  }

  if (unsubscribeBookings) {
    unsubscribeBookings();
    unsubscribeBookings = null;
  }

  bookingsListenerUserId = null;
  userBookings = [];
  calendarSchedules = [];
  upcomingBookedSchedules = [];
  allSchedules = [];
}

/* ===============================
   FULL UI
================================= */
function renderFullUI() {

  // Keep selected session in module state; popup DOM may be replaced by async listeners.
  const openDate = selectedSessionDate;
  const content = document.getElementById("content");
  if (!content) return;

  content.innerHTML = `
    ${renderMyUpcomingHero()}
    ${renderCalendarMonth()}
    ${renderCreateSessionCard()}
    <div id="popupContainer"></div>
  `;

  attachGlobalEvents();
  if (openDate) openSessionPopup(openDate);
}

// Gabungkan jadwal bulan aktif dengan jadwal di luar bulan yang dibooking pengguna.
function mergeScheduleLists() {
  const byId = new Map();
  for (const schedule of calendarSchedules) byId.set(schedule.id, schedule);
  for (const schedule of upcomingBookedSchedules) {
    if (!byId.has(schedule.id)) byId.set(schedule.id, schedule);
  }
  allSchedules = [...byId.values()];
}

async function refreshUpcomingBookedSchedules() {
  const refreshGeneration = ++upcomingScheduleRefreshGeneration;
  const userId = auth.currentUser?.uid || null;
  // Jadwal yang sudah masuk snapshot bulan aktif tidak perlu dibaca lagi
  // melalui getDocs(documentId in ...), agar tidak menggandakan pembacaan.
  const visibleScheduleIds = new Set(calendarSchedules.map(schedule => schedule.id));
  const ids = [...new Set(
    userBookings
      .map(booking => booking.scheduleId)
      .filter(id => id && !visibleScheduleIds.has(id))
  )];

  if (!ids.length) {
    upcomingBookedSchedules = [];
    mergeScheduleLists();
    if (refreshGeneration === upcomingScheduleRefreshGeneration) renderFullUI();
    return;
  }

  const chunks = [];
  for (let i = 0; i < ids.length; i += 30) {
    chunks.push(ids.slice(i, i + 30));
  }

  const snapshots = await Promise.all(chunks.map(chunk =>
    getDocs(query(
      collection(db, "schedules"),
      where(documentId(), "in", chunk)
    ))
  ));

  // Abaikan hasil lama jika booking berubah lagi saat query masih berjalan.
  if (
    refreshGeneration !== upcomingScheduleRefreshGeneration ||
    (auth.currentUser?.uid || null) !== userId
  ) return;

  upcomingBookedSchedules = snapshots.flatMap(snapshot =>
    snapshot.docs.map(d => ({ id: d.id, ...d.data() }))
  );
  mergeScheduleLists();
  renderFullUI();
}

/* ===============================
   UPCOMING HERO JADWAL TERDEKAT
================================= */
function renderMyUpcomingHero(){

  if(!Array.isArray(userBookings) || !Array.isArray(allSchedules)){
    return "";
  }

  const now = new Date();

  const upcoming = userBookings
    .map(b => allSchedules.find(s => s.id === b.scheduleId))
    .filter(Boolean)
    .filter(s => {
      if(!s.date || !s.startTime) return false;
      return new Date(s.date + "T" + s.startTime) >= now;
    })
    .sort((a,b)=>{
      const dateA = new Date(a.date + "T" + (a.startTime || "00:00"));
      const dateB = new Date(b.date + "T" + (b.startTime || "00:00"));
      return dateA - dateB;
    })
    .slice(0,5);

  let contentHtml = "";

  if(!upcoming.length){

    contentHtml = `
      <div class="mini-session-empty">
        Belum ada jadwal main
      </div>
    `;

  } else {

    upcoming.forEach(s=>{
      contentHtml += `
        <div class="mini-session-card">
          <div class="mini-tier">
            ${s.tier || "Session"}
          </div>
          <div class="mini-time">
            ${formatDisplayDate(s.date)} • 
            ${s.startTime || ""} - ${s.endTime || ""}
          </div>
        </div>
      `;
    });

  }

  return `
    <div class="my-upcoming-wrapper">
      <div class="my-upcoming-glass">
        <div class="my-upcoming-title">
          Jadwal Main Saya Terdekat
        </div>
        <div class="my-upcoming-scroll">
          ${contentHtml}
        </div>
      </div>
    </div>
  `;
}

/* ===============================
   CALENDAR TAMPILAN (FINAL FIX)
================================= */
function renderCalendarMonth() {

  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  let startDay = firstDay.getDay();
  startDay = startDay === 0 ? 6 : startDay - 1;

  const totalDays = lastDay.getDate();

  // Gunakan tanggal WITA agar penanda hari ini konsisten untuk GMTC.
  const todayWita = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Makassar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());

  const monthName = currentMonth.toLocaleDateString("id-ID", {
    month: "long",
    year: "numeric"
  });

  let html = `
    <div class="month-wrapper slide-${slideDirection}">

      <!-- 🔥 CABOR FILTER BAR -->
      <div class="sport-filter-bar">

        <div class="sport-item ${selectedSport==="all"?"active":""}" data-sport="all">All</div>

        <div class="sport-item ${selectedSport==="tennis"?"active":""}" data-sport="tennis">🎾 Tennis</div>
        <div class="sport-item ${selectedSport==="pound"?"active":""}" data-sport="pound">🥁 Pound</div>
        <div class="sport-item ${selectedSport==="dance"?"active":""}" data-sport="dance">💃 Tari</div>
        <div class="sport-item ${selectedSport==="golf"?"active":""}" data-sport="golf">⛳ Golf</div>
        <div class="sport-item ${selectedSport==="padel"?"active":""}" data-sport="padel">🏓 Padel</div>
        <div class="sport-item ${selectedSport==="run"?"active":""}" data-sport="run">🏃 Lari</div>
        <div class="sport-item ${selectedSport==="badminton"?"active":""}" data-sport="badminton">🏸 Badminton</div>
        <div class="sport-item ${selectedSport==="coffee"?"active":""}" data-sport="coffee">☕ Coffee</div>
        <div class="sport-item ${selectedSport==="science"?"active":""}" data-sport="science">🧠 Science</div>
        <div class="sport-item ${selectedSport==="counselling"?"active":""}" data-sport="counselling">🫂 Counselling</div>
        <div class="sport-item ${selectedSport==="swim"?"active":""}" data-sport="swim">🏊 Renang</div>

        <div class="sport-scroll-hint">⇄</div>

      </div>

      <div class="month-header-row">
        <button id="prevMonth">‹</button>
        <div class="month-header">${monthName}</div>
        <button id="nextMonth">›</button>
      </div>

      <div class="week-labels">
        <div>Sen</div>
        <div>Sel</div>
        <div>Rab</div>
        <div>Kam</div>
        <div>Jum</div>
        <div class="weekend">Sab</div>
        <div class="weekend">Min</div>
      </div>

      <div class="month-grid">
  `;

  for (let i = 0; i < startDay; i++) {
    html += `<div class="month-day empty"></div>`;
  }

  for (let d = 1; d <= totalDays; d++) {

    const dateObj = new Date(year, month, d);
    const dateStr = formatDate(dateObj);
    const isToday = dateStr === todayWita;
    const isPastDay = dateStr < todayWita;

    // 🔥 AMBIL SEMUA SESSION DI HARI INI
    const sessionsToday = allSchedules.filter(s => {

      if (s.date !== dateStr) return false;

      const sport = s.sportType || "tennis";

      if (selectedSport !== "all" && sport !== selectedSport) return false;

      return true;

    });

    // 🔥 UNIQUE SPORT
    const sportSet = new Set(
      sessionsToday.map(s => s.sportType || "tennis")
    );

    const sportsToday = Array.from(sportSet);

    const hasSession = sportsToday.length > 0;

    const dayOfWeek = dateObj.getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

    // 🔥 COLOR MAP DOT
    const sportColorMap = {
      tennis: "dot-tennis",
      coffee: "dot-coffee",
      golf: "dot-golf",
      swim: "dot-swim",
      pound: "dot-pound",
      dance: "dot-dance",
      counselling: "dot-counselling",
      science: "dot-science",
      run: "dot-run",
      badminton: "dot-badminton"
    };

    html += `
      <div class="month-day ${hasSession ? "has-session" : ""} ${isWeekend ? "weekend":""}"
           data-date="${dateStr}">

        <div class="day-number ${hasSession ? "active-day" : ""} ${isPastDay && hasSession ? "past-day" : ""} ${isToday ? "today-day" : ""}">${d}</div>

        ${
          hasSession
            ? `
            <div class="day-dots">
              ${
                sportsToday.slice(0,3).map(sport=>{
                  const cls = sportColorMap[sport] || "dot-default";
                  return `<span class="day-dot ${cls}"></span>`;
                }).join("")
              }
              ${
                sportsToday.length > 3
                  ? `<span class="dot-more">+${sportsToday.length - 3}</span>`
                  : ""
              }
            </div>
            `
            : ""
        }

      </div>
    `;
  }

  html += `</div></div>`;
  return html;
}

/* ===============================
   CALENDAR POPUP COMPLETE VERSION
================================= */
async function openSessionPopup(dateStr) {

  // Set synchronously before any await, so concurrent snapshot renders retain the selected date.
  selectedSessionDate = dateStr;
  const popup = document.getElementById("popupContainer");
  if (!popup) return;

  const currentUser = auth.currentUser;
  let currentUserRole = "MEMBER";

  if (currentUser) {
    try {
      const userRef = doc(db, "users", currentUser.uid);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        currentUserRole = (userSnap.data().role || "MEMBER").toUpperCase();
      }
    } catch (e) {
      console.error("Failed to fetch role", e);
    }
  }

  popup.dataset.date = dateStr;

  const sessions = allSchedules
    .filter(s => s.date === dateStr)
    .sort((a,b)=> (a.startTime || "").localeCompare(b.startTime || ""));

  // Ambil booking aktif untuk semua sesi pada tanggal ini dalam batch query.
  // Sebelumnya satu getDocs dijalankan berurutan untuk setiap sesi (N+1 reads/query).
  const bookingsBySchedule = new Map();

  if (sessions.length) {
    const scheduleIds = sessions.map(s => s.id);
    const chunks = [];
    for (let i = 0; i < scheduleIds.length; i += 30) {
      chunks.push(scheduleIds.slice(i, i + 30));
    }

    const bookingSnapshots = await Promise.all(chunks.map(ids =>
      getDocs(query(
        collection(db, "bookings"),
        where("scheduleId", "in", ids),
        where("status", "==", "active")
      ))
    ));

    for (const bookingSnap of bookingSnapshots) {
      for (const bookingDoc of bookingSnap.docs) {
        const bookingData = bookingDoc.data();
        const scheduleId = bookingData.scheduleId;
        if (!bookingsBySchedule.has(scheduleId)) {
          bookingsBySchedule.set(scheduleId, []);
        }
        bookingsBySchedule.get(scheduleId).push({
          id: bookingDoc.id,
          data: bookingData
        });
      }
    }
  }

  // Ambil profil tiap pemilik booking satu kali; privacy selalu mengikuti data user terbaru.
  const bookingUserIds = [...new Set(
    [...bookingsBySchedule.values()]
      .flat()
      .map(item => item.data.userId)
      .filter(Boolean)
  )];
  const memberProfiles = new Map();
  const memberProfileResults = await Promise.all(
    bookingUserIds.map(async uid => {
      try {
        const snap = await getDoc(doc(db, "users", uid));
        return [uid, snap.exists() ? snap.data() : null];
      } catch (error) {
        console.error("Failed to load booking member privacy:", uid, error);
        return [uid, null];
      }
    })
  );
  memberProfileResults.forEach(([uid, data]) => memberProfiles.set(uid, data));

  let html = `
    <div class="popup-overlay">
      <div class="popup-card premium-popup">
        <h3>${formatDisplayDate(dateStr)}</h3>
  `;

  if (!sessions.length) {

    html += `<div class="empty-session">Tidak ada sesi pada hari ini</div>`;

  } else {

    for (const s of sessions) {

      const activeBookings = bookingsBySchedule.get(s.id) || [];

      const maxPlayers = s.maxPlayers || 0;
      const lockedSlots = s.lockedSlots || [];
      const members = [];

      for (const bookingItem of activeBookings) {

        const bookingData = bookingItem.data;
        const memberProfile = memberProfiles.get(bookingData.userId) || {};

        const isPrivilegedViewer =
          ["ADMIN","SUPERCOACH"].includes(currentUserRole) ||
          bookingData.userId === currentUser?.uid;
        const shouldHideName =
          !isPrivilegedViewer &&
          memberProfile.privacy?.showNameInBooking === false;

        const resolvedName = shouldHideName
          ? "Anonymous"
          : memberProfile.usernameID ||
            memberProfile.username ||
            memberProfile.fullName ||
            bookingData.displayName ||
            bookingData.usernameID ||
            bookingData.fullName ||
            bookingData.username ||
            "Member";

        const officialPhotoUrl = shouldHideName || !bookingData.userId
          ? ""
          : await getOfficialPhotoUrl(bookingData.userId);

        members.push({
          bookingId: bookingItem.id,
          userId: bookingData.userId,
          waitlisted: bookingData.waitlisted === true,
          slotIndex: Number.isInteger(bookingData.slotIndex) ? bookingData.slotIndex : null,
          username: resolvedName,
          avatarInitial: resolvedName.charAt(0).toUpperCase(),
          photoURL: shouldHideName
            ? null
            : officialPhotoUrl || memberProfile.photoURL || bookingData.photoURL || null,
        });

      }

      const alreadyJoined = currentUser
        ? members.some(m => m.userId === currentUser.uid)
        : false;

      const isPrivileged =
        ["ADMIN","SUPERCOACH"].includes(currentUserRole) ||
        s.hostId === currentUser?.uid;

      const now = new Date();
      const sessionStart = new Date(s.date + "T" + (s.startTime || "00:00"));
      const sessionEnd = new Date(s.date + "T" + (s.endTime || "00:00"));

      const isRunning = now >= sessionStart && now <= sessionEnd;
      const isFinished = now > sessionEnd;
      const isCancelled = s.status === "cancelled";
      const isClosed = s.status === "closed" || isCancelled;

      const sisaSlot = s.slots ?? 0;
      const isFull = sisaSlot <= 0;
      const mainMembers = members.filter(member => !member.waitlisted);
      const waitlistedMembers = members.filter(member => member.waitlisted);
      
 /* ===============================
   🔥 SPLIT RENDER NON TENNIS
================================= */

if((s.sportType || "tennis") !== "tennis"){

  html += `
    <div class="popup-session-card ${isClosed ? "session-closed" : ""}">

      ${isClosed ? `<div class="session-closed-label">SESSION CLOSED</div>` : ""}

      <div class="session-title">
        ${getSportIcon(s.sportType)} ${s.court || "Session"}
      </div>

      <div><strong>Jam:</strong> ${s.startTime || "-"}</div>
      <div><strong>Kapasitas:</strong> ${maxPlayers}</div>
      <div><strong>Sisa Slot:</strong> ${sisaSlot}</div>

      <div class="session-members">
  ${
    Array.from({length: maxPlayers}, (_,i)=>{

      const manualName = Array.isArray(s.manualSlotNames) ? String(s.manualSlotNames[i] || "").trim() : "";
      if(i < (maxPlayers - sisaSlot)){
        const displayName = manualName || "Member";
        return `
          <div class="member-wrapper slot filled-slot">
            <div class="member-avatar">
              <div class="avatar-initial">${displayName.charAt(0).toUpperCase()}</div>
            </div>
            <div class="member-name">${displayName}</div>
          </div>
        `;
      }

      return `
        <div class="member-wrapper slot empty-slot ${manualName ? "manual-named-slot" : ""}">
          <div class="member-avatar">
            <div class="avatar-initial">${manualName ? manualName.charAt(0).toUpperCase() : "+"}</div>
          </div>
          <div class="member-name">${manualName || "Kosong"}</div>
        </div>
      `;
    }).join("")
  }
</div>

      ${
        s.notes
          ? `
          <div class="session-notes">
            ${s.notes.replace(/\n/g, "<br>")}
          </div>
          `
          : ""
      }

      ${
        currentUser
          ? `
          <button class="join-btn"
            data-id="${s.id}"
            ${isClosed || isFinished || (isFull && !alreadyJoined) ? "disabled" : ""}>
            ${
              isClosed
                ? "Session Closed"
                : isFinished
                  ? "Sesi Selesai"
                  : isFull && !alreadyJoined
                    ? "Slot Penuh"
                    : alreadyJoined
                      ? "Cancel Join"
                      : "Gabung Sesi Ini"
            }
          </button>
          `
          : ""
      }

      ${
        isPrivileged
          ? `
            ${["ADMIN", "SUPERCOACH"].includes(currentUserRole) ? `
            <div class="session-status-actions" style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0;">
              <button type="button" class="session-status-btn" data-id="${s.id}" data-status="open" ${s.status === "open" ? "disabled" : ""}>Open</button>
              <button type="button" class="session-status-btn" data-id="${s.id}" data-status="closed" ${s.status === "closed" ? "disabled" : ""}>Close</button>
              <button type="button" class="session-status-btn" data-id="${s.id}" data-status="cancelled" ${s.status === "cancelled" ? "disabled" : ""}>Cancelled</button>
            </div>` : ""}
          <div class="session-admin-actions">
            <button class="edit-session-btn" data-id="${s.id}">
              ✏️ Edit Session
            </button>
            <button class="delete-session-btn" data-id="${s.id}">
              🗑 Hapus
            </button>
          </div>
          `
          : ""
      }

    </div>
  `;

  continue;
}

      /* SLOT RENDER */
      let slotHtml = "";
      const assignedMembers = new Map();
      const legacyMembers = [];

      // Keep explicitly selected slots stable; older bookings without slotIndex fill remaining slots in order.
      for (const member of mainMembers) {
        if (Number.isInteger(member.slotIndex) && member.slotIndex >= 0 && member.slotIndex < maxPlayers) {
          assignedMembers.set(member.slotIndex, member);
        } else {
          legacyMembers.push(member);
        }
      }

      let legacyPointer = 0;
      for (let i = 0; i < maxPlayers; i++) {

        const locked = lockedSlots.find(l => l.index === i);

        if (locked) {
          slotHtml += `
  <div class="member-wrapper slot locked-slot"
       data-schedule="${s.id}"
       data-index="${i}">
    <div class="member-avatar locked-avatar">
      <svg class="locked-avatar-silhouette" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <circle cx="24" cy="16" r="9" fill="currentColor"></circle>
        <path d="M7 41c1.8-9.2 8.2-14 17-14s15.2 4.8 17 14" fill="currentColor"></path>
      </svg>
    </div>
    <div class="member-name">${locked.label || "Locked"}</div>
  </div>
`;
          continue;
        }

        const member = assignedMembers.get(i) || legacyMembers[legacyPointer];

        if (member) {
          slotHtml += `
            <div class="member-wrapper slot filled-slot"
     data-schedule="${s.id}"
     data-index="${i}">
              <div class="member-avatar">
                ${
                  member.photoURL
                    ? `<img src="${member.photoURL}" data-profile-zoom="true" alt="Foto profil ${member.username}">`
                    : `<div class="avatar-initial">${member.avatarInitial}</div>`
                }
              </div>
              <div class="member-name">${member.username}</div>
            </div>
          `;
          if (!assignedMembers.has(i)) legacyPointer++;
          continue;
        }

        const manualName = Array.isArray(s.manualSlotNames) ? String(s.manualSlotNames[i] || "").trim() : "";
        slotHtml += `
  <div class="member-wrapper slot empty-slot ${manualName ? "manual-named-slot" : ""}"
       data-schedule="${s.id}"
       data-index="${i}">
    <div class="member-avatar">
      <div class="avatar-initial">${manualName ? manualName.charAt(0).toUpperCase() : "+"}</div>
    </div>
    <div class="member-name">${manualName || "Kosong"}</div>
  </div>
`;
      }

      // 🔥 WA PARSER
      const phone = extractWhatsAppNumber(s.notes);

      html += `
        <div class="popup-session-card ${isClosed ? "session-closed" : ""}">

          ${isClosed ? `<div class="session-closed-label">SESSION CLOSED</div>` : ""}

          <div class="session-meta">
            <div><strong>Tier:</strong> ${s.tier || "-"}</div>
            <div><strong>Jenis:</strong> ${s.sessionType || "-"}</div>
            <div><strong>Tipe:</strong> ${s.mode || "-"}</div>
          </div>

          <div><strong>Jam:</strong> ${s.startTime || "-"} - ${s.endTime || "-"}</div>
          <div><strong>Lapangan:</strong> ${s.court || "-"}</div>
          <div><strong>Maks Pemain:</strong> ${maxPlayers}</div>
          <div><strong>Sisa Slot:</strong> ${sisaSlot}</div>
          <div><strong>Rate / Jam:</strong> Rp ${(s.pricePerHour || 0).toLocaleString("id-ID")}</div>

          ${
            (s.cashbackMember || s.cashbackVerified || s.cashbackVVIP)
            ? `
            <div class="session-cashback-info">
              <strong>Cashback Check-In:</strong>
              <div class="cashback-list">
                ${s.cashbackMember ? `<div>Member: Rp ${(s.cashbackMember).toLocaleString("id-ID")}</div>` : ""}
                ${s.cashbackVerified ? `<div>Verified: Rp ${(s.cashbackVerified).toLocaleString("id-ID")}</div>` : ""}
                ${s.cashbackVVIP ? `<div>VVIP: Rp ${(s.cashbackVVIP).toLocaleString("id-ID")}</div>` : ""}
              </div>
            </div>
            `
            : ""
          }

          ${
            s.notes
              ? `
              <div class="session-notes">
                <strong>Catatan:</strong>
                <div class="notes-content">
                  ${s.notes.replace(/\n/g, "<br>")}
                </div>

                ${
                  phone
                  ? `<button class="wa-contact-btn" data-phone="${phone}">📞 Hubungi</button>`
                  : ""
                }
              </div>
              `
              : ""
          }

          ${
            s.racketStock && s.racketStock > 0
              ? `
              <div class="racket-availability">
                Raket Sewaan Tersedia: ${s.racketStock} unit
                <br>
                Rp ${(s.racketPrice || 0).toLocaleString("id-ID")} / sesi
              </div>
              `
              : ""
          }

          ${
            currentUser
              ? `
              <button class="join-btn"
                data-id="${s.id}"
                ${isClosed || isFinished || (isFull && !alreadyJoined) ? "disabled" : ""}>
                ${
                  isClosed
                    ? "Session Closed"
                    : isFinished
                      ? "Sesi Selesai"
                      : isFull && !alreadyJoined
                        ? "Slot Penuh"
                        : alreadyJoined
                          ? "Cancel Join"
                          : "Gabung Sesi Ini"
                }
              </button>
              `
              : ""
          }

          ${
            isPrivileged
              ? `
            ${["ADMIN", "SUPERCOACH"].includes(currentUserRole) ? `
            <div class="session-status-actions" style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0;">
              <button type="button" class="session-status-btn" data-id="${s.id}" data-status="open" ${s.status === "open" ? "disabled" : ""}>Open</button>
              <button type="button" class="session-status-btn" data-id="${s.id}" data-status="closed" ${s.status === "closed" ? "disabled" : ""}>Close</button>
              <button type="button" class="session-status-btn" data-id="${s.id}" data-status="cancelled" ${s.status === "cancelled" ? "disabled" : ""}>Cancelled</button>
            </div>` : ""}
              <div class="session-admin-actions">
                <button class="edit-participants-btn" data-id="${s.id}" style="padding:10px 13px;border:1px solid #cfe2d3;border-radius:12px;background:#edf6ef;color:#246b40;font-size:13px;font-weight:700;cursor:pointer;box-shadow:0 2px 5px rgba(25,80,45,.07);">✎ Edit Peserta</button>
                <button class="edit-session-btn" data-id="${s.id}">
                  ✏️ Edit Session
                </button>
                <button class="delete-session-btn" data-id="${s.id}">
  🗑 Hapus
</button>
              </div>
              `
              : ""
          }

          ${
            isPrivileged && isRunning && !isClosed
              ? `<button class="checkin-btn" data-id="${s.id}">Check In</button>`
              : ""
          }
          <div class="session-members">
            ${slotHtml}
          </div>
          ${waitlistedMembers.length ? `
            <div class="waitlist-card" style="margin-top:12px;padding:12px;border-radius:12px;background:#f3f0e8;border:1px solid #e7dcc5;">
              <div style="font-weight:700;margin-bottom:10px;">Daftar Tunggu (${waitlistedMembers.length})</div>
              <div class="session-members">
                ${waitlistedMembers.map(member => `
                  <div class="member-wrapper">
                    <div class="member-avatar">
                      ${member.photoURL ? `<img src="${member.photoURL}" data-profile-zoom="true" alt="Foto profil ${member.username}">` : `<div class="avatar-initial">${member.avatarInitial}</div>`}
                    </div>
                    <div class="member-name">${member.username}</div>
                  </div>
                `).join("")}
              </div>
            </div>
          ` : ""}
<div class="matches-entry" data-id="${s.id}">
  <div>
    <div style="font-weight:600;">Pertandingan</div>
    <div class="matches-text">Lihat hasil & ranking</div>
  </div>
  <div class="matches-arrow">›</div>
</div>
          

        </div>
      `;
    }
  }
html += `
  <button id="closePopup" class="close-popup-btn">Tutup</button>
  </div>
</div>
`;

popup.innerHTML = html;

// Profile photo zoom: stop propagation so tapping an avatar never triggers slot assignment.
popup.addEventListener("click", event => {
  const photo = event.target.closest("img[data-profile-zoom='true']");
  if (photo) {
    event.stopPropagation();
    event.preventDefault();

    const overlay = document.createElement("div");
    overlay.className = "member-photo-zoom";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Foto profil member");

    const enlarged = document.createElement("img");
    enlarged.src = photo.currentSrc || photo.src;
    enlarged.alt = photo.alt || "Foto profil member";

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "member-photo-zoom-close";
    closeButton.setAttribute("aria-label", "Tutup foto");
    closeButton.textContent = "×";

    const closeZoom = () => {
      overlay.remove();
      document.removeEventListener("keydown", handleZoomKey);
    };
    const handleZoomKey = keyEvent => {
      if (keyEvent.key === "Escape") closeZoom();
    };

    // Any tap on the enlarged photo or its backdrop closes the zoom in one action.
    overlay.addEventListener("click", zoomEvent => {
      zoomEvent.preventDefault();
      zoomEvent.stopPropagation();
      closeZoom();
    });
    overlay.append(enlarged, closeButton);
    document.body.appendChild(overlay);
    document.addEventListener("keydown", handleZoomKey);
    closeButton.focus();
    return;
  }
});

// Manual session status controls: admin-only UI, no additional listeners/queries.
if (["ADMIN", "SUPERCOACH"].includes(currentUserRole)) {
  popup.querySelectorAll(".session-status-btn").forEach(button => {
    button.onclick = async () => {
      const scheduleId = button.dataset.id;
      const nextStatus = button.dataset.status;
      if (!scheduleId || !["open", "closed", "cancelled"].includes(nextStatus)) return;
      const labels = { open: "membuka", closed: "menutup", cancelled: "membatalkan" };
      if (!confirm(`Yakin ${labels[nextStatus]} sesi ini?`)) return;
      button.disabled = true;
      try {
        await updateDoc(doc(db, "schedules", scheduleId), { status: nextStatus });
        showToast(nextStatus === "open" ? "Sesi dibuka" : nextStatus === "closed" ? "Sesi ditutup" : "Sesi dibatalkan", "success");
        // Existing schedule onSnapshot refreshes the popup.
      } catch (error) {
        console.error("Manual session status update failed:", error);
        showToast(error.message || "Gagal mengubah status sesi", "error");
        button.disabled = false;
      }
    };
  });
}

// ===============================
// MATCHES CLICK (SAFE ATTACH)
// ===============================
document.querySelectorAll(".matches-entry").forEach(el=>{
  el.onclick = ()=>{
    const id = el.dataset.id;
    if(!id) return;

    // Visitors must sign in before loading booking/member match data.
    if(!auth.currentUser){
      showMemberAccessPopup();
      return;
    }

    openMatchesPage(id);
  };
});

// ===============================
// CLOSE BUTTON (WAJIB)
// ===============================
const closeBtn = document.getElementById("closePopup");
if(closeBtn){
  closeBtn.onclick = ()=>{
    popup.innerHTML = "";
  };
}

// ===============================
// SLOT INTERACTION
// ===============================
attachSlotInteraction(currentUserRole);
  /* ===============================
     WA BUTTON HANDLER (SAFE)
  =============================== */
  document.querySelectorAll(".wa-contact-btn").forEach(btn => {

    btn.onclick = null;

    btn.addEventListener("click", () => {

      let phone = btn.dataset.phone;

      if(!phone){
        showToast("Nomor tidak tersedia","error");
        return;
      }

      phone = phone.replace(/\D/g, "");

      if(phone.length < 9){
        showToast("Nomor tidak valid","error");
        return;
      }

      const message = encodeURIComponent("Halo, saya tertarik dengan sesi ini");

      window.open(`https://wa.me/${phone}?text=${message}`, "_blank");

    });

  });

  /* ===============================
     DELETE SESSION HANDLER
  =============================== */
  document.querySelectorAll(".delete-session-btn").forEach(btn => {

    btn.onclick = async () => {

      const scheduleId = btn.dataset.id;

      const confirmed = await showConfirm({
        title: "Hapus Sesi?",
        message: "Sesi akan dihapus permanen.",
        confirmText: "Ya, Hapus",
        cancelText: "Batal"
      });

      if (!confirmed) return;

      try {

        await deleteDoc(doc(db, "schedules", scheduleId));

        showToast("Sesi berhasil dihapus","success");

        const popup = document.getElementById("popupContainer");
        if(popup) popup.innerHTML = "";

      } catch (err) {
        console.error(err);
        showToast("Gagal menghapus sesi","error");
      }

    };

  });

  /* ===============================
     EDIT PARTICIPANTS / WAITLIST
  =============================== */

  document.querySelectorAll(".edit-participants-btn").forEach(btn => {
    btn.onclick = async () => {
      const session = sessions.find(item => item.id === btn.dataset.id);
      if (!session) return;
      const sessionItems = bookingsBySchedule.get(session.id) || [];
      const participantOptions = sessionItems.map(item => {
        const profile = memberProfiles.get(item.data.userId) || {};
        const name = profile.usernameID || profile.username || profile.fullName || item.data.displayName || "Member";
        return {
          bookingId: item.id,
          userId: item.data.userId,
          name,
          waitlisted: item.data.waitlisted === true
        };
      });
      const mainParticipants = participantOptions.filter(item => !item.waitlisted);
      const waitingParticipants = participantOptions.filter(item => item.waitlisted);
      if (!participantOptions.length) {
        showToast("Belum ada peserta untuk diedit.", "warning");
        return;
      }

      const overlay = document.createElement("div");
      overlay.style.cssText = "position:fixed;inset:0;z-index:10050;background:rgba(15,23,42,.58);display:flex;align-items:center;justify-content:center;padding:18px;backdrop-filter:blur(3px);";
      const card = document.createElement("div");
      card.style.cssText = "width:min(100%,420px);background:#fff;border:1px solid #e5eadf;border-radius:20px;padding:22px;color:#18352a;box-shadow:0 22px 65px rgba(15,23,42,.25);";
      const title = document.createElement("h3");
      title.textContent = "Edit Peserta";
      title.style.cssText = "margin:0 0 7px;font-size:19px;font-weight:750;letter-spacing:-.2px;";
      const hint = document.createElement("p");
      hint.textContent = "Pilih peserta, lalu tentukan posisi peserta pada sesi ini.";
      hint.style.cssText = "margin:0 0 16px;font-size:13px;color:#64748b;line-height:1.5;";
      const label = document.createElement("label");
      label.textContent = "PESERTA";
      label.style.cssText = "display:block;margin-bottom:7px;font-size:11px;font-weight:750;letter-spacing:.7px;color:#607568;";
      const select = document.createElement("select");
      select.style.cssText = "box-sizing:border-box;width:100%;padding:13px 14px;border:1px solid #d9e4da;border-radius:12px;background:#fbfdfb;color:#18352a;font-size:14px;outline:none;";
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = "Pilih peserta...";
      select.appendChild(placeholder);
      if (mainParticipants.length) {
        const group = document.createElement("optgroup");
        group.label = "Peserta slot utama";
        mainParticipants.forEach(member => {
          const option = document.createElement("option");
          option.value = member.bookingId;
          option.textContent = member.name;
          group.appendChild(option);
        });
        select.appendChild(group);
      }
      if (waitingParticipants.length) {
        const group = document.createElement("optgroup");
        group.label = "Daftar tunggu";
        waitingParticipants.forEach(member => {
          const option = document.createElement("option");
          option.value = member.bookingId;
          option.textContent = member.name;
          group.appendChild(option);
        });
        select.appendChild(group);
      }

      const actionHint = document.createElement("div");
      actionHint.textContent = "Pilih salah satu tindakan:";
      actionHint.style.cssText = "margin:17px 0 9px;font-size:12px;font-weight:650;color:#64748b;";
      const actions = document.createElement("div");
      actions.style.cssText = "display:grid;grid-template-columns:1fr;gap:9px;";
      const waitButton = document.createElement("button");
      waitButton.type = "button";
      waitButton.textContent = "↓  Put in Waitlisted";
      waitButton.style.cssText = "width:100%;padding:12px 14px;border:0;border-radius:12px;background:#f3ead8;color:#795522;font-size:14px;font-weight:700;cursor:pointer;";
      const mainButton = document.createElement("button");
      mainButton.type = "button";
      mainButton.textContent = "↑  Taroh di Slot Utama";
      mainButton.style.cssText = "width:100%;padding:12px 14px;border:0;border-radius:12px;background:#287b49;color:#fff;font-size:14px;font-weight:700;cursor:pointer;";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.textContent = "Batal";
      cancel.style.cssText = "width:100%;margin-top:3px;padding:11px 14px;border:1px solid #dce6dd;border-radius:12px;background:#fff;color:#52665a;font-size:14px;font-weight:650;cursor:pointer;";
      actions.append(waitButton, mainButton, cancel);
      card.append(title, hint, label, select, actionHint, actions);
      overlay.appendChild(card);
      document.body.appendChild(overlay);
      const close = () => overlay.remove();
      cancel.onclick = close;
      overlay.addEventListener("click", event => { if (event.target === overlay) close(); });

      const setBusy = (button, text) => {
        waitButton.disabled = true;
        mainButton.disabled = true;
        cancel.disabled = true;
        button.textContent = text;
        button.style.opacity = ".7";
      };
      const resetBusy = (button, text) => {
        waitButton.disabled = false;
        mainButton.disabled = false;
        cancel.disabled = false;
        button.textContent = text;
        button.style.opacity = "1";
      };

      waitButton.onclick = async () => {
        const selected = participantOptions.find(member => member.bookingId === select.value);
        if (!selected) return showToast("Pilih peserta terlebih dahulu.", "warning");
        if (selected.waitlisted) return showToast("Peserta sudah berada di daftar tunggu.", "warning");
        setBusy(waitButton, "Memindahkan...");
        try {
          const bookingRef = doc(db, "bookings", selected.bookingId);
          const scheduleRef = doc(db, "schedules", session.id);
          const guardRef = doc(db, "bookingGuards", session.id + "_" + selected.userId);
          await runTransaction(db, async transaction => {
            const bookingSnap = await transaction.get(bookingRef);
            const scheduleSnap = await transaction.get(scheduleRef);
            const guardSnap = await transaction.get(guardRef);
            if (!bookingSnap.exists() || bookingSnap.data().status !== "active") throw new Error("Booking peserta tidak lagi aktif.");
            if (bookingSnap.data().waitlisted === true) throw new Error("Peserta sudah berada di daftar tunggu.");
            if (!scheduleSnap.exists()) throw new Error("Sesi tidak ditemukan.");
            const schedule = scheduleSnap.data();
            const currentSlots = Number(schedule.slots ?? 0);
            const maxPlayers = Number(schedule.maxPlayers ?? 0);
            if (currentSlots >= maxPlayers) throw new Error("Jumlah slot sudah mencapai kapasitas maksimum.");
            transaction.update(bookingRef, { waitlisted: true, waitlistedAt: serverTimestamp(), slotIndex: null });
            transaction.update(scheduleRef, { slots: currentSlots + 1 });
            if (guardSnap.exists()) transaction.update(guardRef, { status: "waitlisted", updatedAt: serverTimestamp() });
          });
          showToast("Peserta dipindahkan ke daftar tunggu.", "success");
          close();
        } catch (error) {
          console.error("Waitlist assignment failed:", error);
          showToast(error.message || "Gagal memindahkan peserta.", "error");
          resetBusy(waitButton, "↓  Put in Waitlisted");
        }
      };

      mainButton.onclick = async () => {
        const selected = participantOptions.find(member => member.bookingId === select.value);
        if (!selected) return showToast("Pilih peserta terlebih dahulu.", "warning");
        if (!selected.waitlisted) return showToast("Peserta sudah berada di slot utama.", "warning");
        setBusy(mainButton, "Memindahkan...");
        try {
          const bookingRef = doc(db, "bookings", selected.bookingId);
          const scheduleRef = doc(db, "schedules", session.id);
          const guardRef = doc(db, "bookingGuards", session.id + "_" + selected.userId);
          const mainBookingItems = sessionItems.filter(item => item.data.waitlisted !== true && item.id !== selected.bookingId);
          const lockedSlots = session.lockedSlots || [];
          const occupied = new Set(lockedSlots.map(item => Number(item.index)));
          let legacyCount = 0;
          mainBookingItems.forEach(item => {
            const idx = item.data.slotIndex;
            if (Number.isInteger(idx) && idx >= 0) occupied.add(idx);
            else legacyCount++;
          });
          for (let i = 0; i < legacyCount; i++) {
            let idx = 0;
            while (occupied.has(idx)) idx++;
            occupied.add(idx);
          }
          let targetSlot = 0;
          while (occupied.has(targetSlot)) targetSlot++;
          try {
            await runTransaction(db, async transaction => {
              const bookingSnap = await transaction.get(bookingRef);
              const scheduleSnap = await transaction.get(scheduleRef);
              const guardSnap = await transaction.get(guardRef);
              if (!bookingSnap.exists() || bookingSnap.data().status !== "active") throw new Error("Booking peserta tidak lagi aktif.");
              if (bookingSnap.data().waitlisted !== true) throw new Error("Peserta sudah berada di slot utama.");
              if (!scheduleSnap.exists()) throw new Error("Sesi tidak ditemukan.");
              const schedule = scheduleSnap.data();
              const currentSlots = Number(schedule.slots ?? 0);
              const maxPlayers = Number(schedule.maxPlayers ?? 0);
              if (currentSlots <= 0) throw new Error("Tidak ada slot utama yang tersedia.");
              if (targetSlot >= maxPlayers) throw new Error("Tidak ditemukan nomor slot utama yang kosong.");
              transaction.update(bookingRef, { waitlisted: false, slotIndex: targetSlot, waitlistedAt: null, promotedAt: serverTimestamp() });
              transaction.update(scheduleRef, { slots: currentSlots - 1 });
              if (guardSnap.exists()) transaction.update(guardRef, { status: "active", updatedAt: serverTimestamp() });
            });
            showToast("Peserta dikembalikan ke slot utama.", "success");
            close();
          } catch (error) {
            throw error;
          }
        } catch (error) {
          console.error("Waitlist promotion failed:", error);
          showToast(error.message || "Gagal mengembalikan peserta ke slot utama.", "error");
          resetBusy(mainButton, "↑  Taroh di Slot Utama");
        }
      };
    };
  });

  /* ===============================
     EDIT BUTTON
  =============================== */
  document.querySelectorAll(".edit-session-btn").forEach(btn=>{
    btn.onclick = ()=>{
      // Tutup popup detail sesi terlebih dahulu agar sheet edit tidak menumpuk di belakang overlay.
      const popup = document.getElementById("popupContainer");
      if (popup) popup.innerHTML = "";
      openEditSessionSheet(btn.dataset.id);
    };
  });

  /* ===============================
   CHECK IN BUTTON
=============================== */
document.querySelectorAll(".checkin-btn").forEach(btn=>{
  btn.onclick = ()=>{
    sessionStorage.setItem("checkinScheduleId", btn.dataset.id);
    window.location.href = "scan-checkin.html";
  };
});

/* ===============================
   JOIN BUTTON (FINAL PRO VERSION)
================================= */
document.querySelectorAll(".join-btn").forEach(btn => {

  btn.onclick = async () => {

    if (btn.disabled) return;

    if (!currentUser) {
      showToast("Login terlebih dahulu","warning");
      return;
    }

    if (bookingLock) return;
    bookingLock = true;

    try {

      const scheduleId = btn.dataset.id;
      const s = sessions.find(x => x.id === scheduleId);

      if (!s) {
        showToast("Sesi tidak ditemukan","error");
        bookingLock = false;
        return;
      }

      /* ===============================
         CANCEL JOIN
      =============================== */
      if (btn.innerText.includes("Cancel")) {

        const q = query(
          collection(db, "bookings"),
          where("userId", "==", currentUser.uid),
          where("scheduleId", "==", scheduleId),
          where("status", "==", "active")
        );

        const snap = await getDocs(q);

        if (snap.empty) {
          showToast("Booking tidak ditemukan","error");
          bookingLock = false;
          return;
        }

        const bookingDoc = snap.docs[0];
        const bookingData = bookingDoc.data();
        const bookingId = bookingDoc.id;

        const originalPrice = bookingData.price || 0;

        const sessionStart = new Date(
          s.date + "T" + s.startTime
        );

        const now = new Date();
        const diffHours =
          (sessionStart - now) / (1000 * 60 * 60);

        let penaltyAmount = 0;

        if (diffHours > 48) {
          penaltyAmount = originalPrice * 0.10;
        } else if (diffHours > 36) {
          penaltyAmount = originalPrice * 0.50;
        } else {
          penaltyAmount = originalPrice;
        }

        penaltyAmount = Math.floor(penaltyAmount);
        const refundAmount =
          Math.floor(originalPrice - penaltyAmount);

        const confirmed = await showConfirm({
          title: "Batalkan Sesi?",
          message: `
            Total penalty:
            <br><strong>Rp ${penaltyAmount.toLocaleString("id-ID")}</strong>
            <br><br>
            Total pengembalian dana:
            <br><strong>Rp ${refundAmount.toLocaleString("id-ID")}</strong>
          `,
          confirmText: "Ya, Batalkan",
          cancelText: "Tidak"
        });

        if (!confirmed) {
          bookingLock = false;
          return;
        }

        const pin = await requestTransactionPin();
        if (!pin) {
          bookingLock = false;
          return;
        }

        await cancelBooking({
          bookingId,
          pin
        });

        showToast("Booking dibatalkan","success");
        bookingLock = false;
        return;
      }

      /* JOIN FLOW: shared price/racket/confirmation flow */
      await runMemberBookingFlow({ scheduleId, schedule: s });

    } catch (err) {

      console.error(err);
      showToast(err.message || "Gagal","error");

    }

    bookingLock = false;

  };

});
}

/* Shared member booking flow for Join button and empty-slot entry. */
async function runMemberBookingFlow({ scheduleId, schedule, slotIndex = null }) {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    showToast("Login terlebih dahulu", "warning");
    return;
  }

  // Refresh authoritative session data before presenting price/stock choices.
  const scheduleSnap = await getDoc(doc(db, "schedules", scheduleId));
  if (!scheduleSnap.exists()) throw new Error("Sesi tidak ditemukan");
  const s = { id: scheduleSnap.id, ...scheduleSnap.data() };

  const existing = await getDocs(query(
    collection(db, "bookings"),
    where("userId", "==", currentUser.uid),
    where("scheduleId", "==", scheduleId),
    where("status", "==", "active")
  ));
  if (!existing.empty) throw new Error("Kamu sudah terdaftar di sesi ini.");

  if ((s.slots ?? s.maxPlayers ?? 0) <= 0) throw new Error("Slot penuh");
  if (s.status === "closed" || s.status === "cancelled") throw new Error(s.status === "cancelled" ? "Sesi dibatalkan" : "Sesi sudah ditutup");

  let racketQty = 0;
  let racketTotal = 0;
  if ((s.racketStock || 0) > 0) {
    const selectedQty = await window.openRacketSelector(s);
    if (selectedQty === null) return;
    racketQty = selectedQty;
    racketTotal = racketQty * (s.racketPrice || 0);
  }

  const [startH, startM] = (s.startTime || "00:00").split(":").map(Number);
  const [endH, endM] = (s.endTime || "00:00").split(":").map(Number);
  const durationMinutes = (endH * 60 + endM) - (startH * 60 + startM);
  if (durationMinutes <= 0) throw new Error("Durasi sesi tidak valid");
  const sessionTotal = Math.ceil(durationMinutes / 60) * (s.pricePerHour || 0);
  const totalPayment = sessionTotal + racketTotal;

  const confirmed = await showConfirm({
    title: "Konfirmasi Join Sesi",
    message: `
      Total sesi:
      <br><strong>Rp ${sessionTotal.toLocaleString("id-ID")}</strong>
      <br><br>
      Total raket:
      <br><strong>Rp ${racketTotal.toLocaleString("id-ID")}</strong>
      <br><br>
      Total pembayaran:
      <br><strong>Rp ${totalPayment.toLocaleString("id-ID")}</strong>
    `,
    confirmText: "Ya, Bayar",
    cancelText: "Tidak"
  });
  if (!confirmed) return;

  const pin = await requestTransactionPin();
  if (!pin) return;

  await createBooking({
    userId: currentUser.uid,
    scheduleId,
    racketQty,
    slotIndex,
    pin
  });
  showToast("Berhasil join sesi", "success");
  // Do not call renderBooking(): the existing snapshot updates the open session modal.
}

/* Entry point for weekly Jadwal; reuses the existing booking validation and payment flow. */
export async function bookScheduleFromWeekly(scheduleId){
  if(bookingLock) return;
  bookingLock = true;
  try {
    await runMemberBookingFlow({ scheduleId });
  } catch(error) {
    console.error("Weekly booking failed:", error);
    showToast(error.message || "Gagal melakukan reservasi", "error");
  } finally {
    bookingLock = false;
  }
}


/* Admin-assisted assignment: add a real booking record without charging wallet. */
async function openAdminMemberAssignment({ scheduleId, slotIndex }) {
  const usersSnap = await getDocs(collection(db, "users"));
  const members = usersSnap.docs
    .map(userDoc => {
      const data = userDoc.data() || {};
      return {
        uid: userDoc.id,
        name: data.fullName || data.usernameID || data.username || data.email || userDoc.id,
        username: data.usernameID || data.username || ""
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "id"));

  if (!members.length) throw new Error("Belum ada akun member.");

  return new Promise((resolve, reject) => {
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;z-index:10050;background:rgba(15,23,42,.58);display:flex;align-items:center;justify-content:center;padding:18px;";
    const card = document.createElement("div");
    card.style.cssText = "width:min(100%,420px);background:#fff;border-radius:18px;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.25);color:#18352a;";
    const title = document.createElement("h3");
    title.textContent = "Daftarkan Member";
    title.style.cssText = "margin:0 0 8px;font-size:18px;";
    const hint = document.createElement("p");
    hint.textContent = "Pilih akun yang akan dimasukkan ke sesi ini. Tidak ada saldo yang dipotong.";
    hint.style.cssText = "margin:0 0 14px;font-size:13px;color:#64748b;line-height:1.5;";
    const select = document.createElement("select");
    select.style.cssText = "width:100%;padding:12px;border:1px solid #d7e2da;border-radius:10px;background:#fff;font-size:15px;";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Pilih member...";
    select.appendChild(placeholder);
    members.forEach(member => {
      const option = document.createElement("option");
      option.value = member.uid;
      option.textContent = member.username ? member.name + " · @" + member.username : member.name;
      select.appendChild(option);
    });
    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:8px;justify-content:flex-end;margin-top:18px;";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Batal";
    cancel.style.cssText = "padding:10px 16px;border:1px solid #d7e2da;border-radius:10px;background:#f8faf9;";
    const save = document.createElement("button");
    save.type = "button";
    save.textContent = "Daftarkan";
    save.style.cssText = "padding:10px 16px;border:0;border-radius:10px;background:#287b49;color:#fff;font-weight:600;";
    actions.append(cancel, save);
    card.append(title, hint, select, actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    const close = value => {
      overlay.remove();
      resolve(value);
    };
    cancel.onclick = () => close(null);
    overlay.addEventListener("click", event => {
      if (event.target === overlay) close(null);
    });
    save.onclick = async () => {
      const userId = select.value;
      if (!userId) {
        showToast("Pilih member terlebih dahulu.", "warning");
        return;
      }
      save.disabled = true;
      save.textContent = "Mendaftarkan...";
      try {
        const existing = await getDocs(query(
          collection(db, "bookings"),
          where("userId", "==", userId),
          where("scheduleId", "==", scheduleId),
          where("status", "==", "active")
        ));
        if (!existing.empty) throw new Error("Member ini sudah terdaftar di sesi tersebut.");

        const scheduleRef = doc(db, "schedules", scheduleId);
        const userRef = doc(db, "users", userId);
        const guardRef = doc(db, "bookingGuards", `${scheduleId}_${userId}`);
        const bookingRef = doc(collection(db, "bookings"));
        await runTransaction(db, async transaction => {
          const scheduleSnap = await transaction.get(scheduleRef);
          const userSnap = await transaction.get(userRef);
          const guardSnap = await transaction.get(guardRef);
          if (!scheduleSnap.exists()) throw new Error("Sesi tidak ditemukan.");
          if (!userSnap.exists()) throw new Error("Akun member tidak ditemukan.");
          if (guardSnap.exists() && guardSnap.data().status === "active") {
            throw new Error("Member ini sudah terdaftar di sesi tersebut.");
          }
          const schedule = scheduleSnap.data();
          const availableSlots = schedule.slots ?? schedule.maxPlayers ?? 0;
          if (availableSlots <= 0) throw new Error("Slot sesi sudah penuh.");
          if (schedule.status === "closed" || schedule.status === "cancelled") {
            throw new Error("Sesi sudah ditutup atau dibatalkan.");
          }
          transaction.set(bookingRef, {
            userId,
            scheduleId,
            sessionPrice: 0,
            price: 0,
            racketQty: 0,
            racketUnitPrice: 0,
            racketTotal: 0,
            slotIndex,
            attendance: false,
            completed: false,
            status: "active",
            waitlisted: false,
            manualEntry: true,
            bookingSource: "ADMIN_MANUAL",
            createdAt: serverTimestamp(),
            createdBy: auth.currentUser?.uid || null
          });
          transaction.set(guardRef, {
            userId,
            scheduleId,
            bookingId: bookingRef.id,
            status: "active",
            updatedAt: serverTimestamp()
          });
          transaction.update(scheduleRef, { slots: availableSlots - 1 });
        });
        showToast("Member berhasil dimasukkan ke sesi tanpa potong saldo.", "success");
        close(userId);
      } catch (error) {
        save.disabled = false;
        save.textContent = "Daftarkan";
        reject(error);
        overlay.remove();
      }
    };
  });
}

function chooseAdminSlotType() {
  return new Promise(resolve => {
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;z-index:10040;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:18px;";
    const card = document.createElement("div");
    card.style.cssText = "width:min(100%,360px);background:#fff;border-radius:18px;padding:20px;color:#18352a;";
    const title = document.createElement("h3");
    title.textContent = "Isi Slot";
    title.style.margin = "0 0 14px";
    const buttons = document.createElement("div");
    buttons.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:10px;";
    [["member","Member"],["visitor","Visitor"]].forEach(([value,label]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.style.cssText = "padding:14px 10px;border:1px solid #d7e2da;border-radius:12px;background:#f8faf9;font-weight:600;";
      button.onclick = () => { overlay.remove(); resolve(value); };
      buttons.appendChild(button);
    });
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Batal";
    cancel.style.cssText = "width:100%;margin-top:10px;padding:10px;border:0;background:transparent;color:#64748b;";
    cancel.onclick = () => { overlay.remove(); resolve(null); };
    card.append(title, buttons, cancel);
    overlay.appendChild(card);
    overlay.addEventListener("click", event => {
      if (event.target === overlay) { overlay.remove(); resolve(null); }
    });
    document.body.appendChild(overlay);
  });
}

/* ===============================
   SLOT INTERACTION
================================= */

async function attachSlotInteraction(currentUserRole) {

  const currentUser = auth.currentUser;
  if (!currentUser) return;

  const slotElements = document.querySelectorAll(".slot");

  slotElements.forEach(slot => {

    slot.addEventListener("click", async () => {

      const scheduleId = slot.dataset.schedule;
      const index = Number(slot.dataset.index);

      if (!scheduleId || isNaN(index)) return;

      const scheduleRef = doc(db, "schedules", scheduleId);

      const scheduleSnap = await getDoc(scheduleRef);
      if (!scheduleSnap.exists()) return;

      const scheduleData = scheduleSnap.data();

      const isPrivileged =
        ["ADMIN","SUPERCOACH"].includes(currentUserRole) ||
        scheduleData.hostId === currentUser.uid;

      /* =================================================
         EMPTY SLOT
      ================================================= */
      if (slot.classList.contains("empty-slot")) {

      // MEMBER → use the same booking flow as the Join button, but preserve this slot index.
if (!isPrivileged) {
  if (bookingLock) return;
  bookingLock = true;
  try {
    await runMemberBookingFlow({ scheduleId, schedule: scheduleData, slotIndex: index });
  } catch (err) {
    console.error(err);
    showToast(err.message || "Gagal join", "error");
  } finally {
    bookingLock = false;
  }
  return;
}

        // PRIVILEGED → pilih Member atau Visitor.
        try {
          const assignmentType = await chooseAdminSlotType();
          if (!assignmentType) return;

          if (assignmentType === "member") {
            await openAdminMemberAssignment({ scheduleId, slotIndex: index });
            return;
          }

          // Visitor: pertahankan mekanisme label manual yang sudah berjalan.
          const label = prompt("Masukkan nama Visitor:");
          if (!label) return;

          await runTransaction(db, async transaction => {
            const snap = await transaction.get(scheduleRef);
            if (!snap.exists()) throw new Error("Session tidak ditemukan");
            const data = snap.data();
            const currentSlots = data.slots ?? 0;
            const lockedSlots = data.lockedSlots || [];
            if (currentSlots <= 0) throw new Error("Tidak ada slot tersisa");
            if (lockedSlots.some(item => item.index === index)) {
              throw new Error("Slot sudah terisi atau terkunci");
            }
            transaction.update(scheduleRef, {
              lockedSlots: [...lockedSlots, { index, label }],
              slots: currentSlots - 1
            });
          });
          showToast("Visitor berhasil dimasukkan ke sesi.", "success");
        } catch (err) {
          console.error("Admin slot assignment failed:", err);
          showToast(err.message || "Gagal mengisi slot", "error");
        }
        return;
      }

      /* =================================================
         LOCKED SLOT
      ================================================= */
      if (slot.classList.contains("locked-slot")) {

        if (!isPrivileged) return;

        const confirmUnlock = confirm("Unlock slot ini?");
        if (!confirmUnlock) return;

        try {

          await runTransaction(db, async (transaction) => {

            const snap = await transaction.get(scheduleRef);
            if (!snap.exists()) throw new Error("Session tidak ditemukan");

            const data = snap.data();
            const lockedSlots = data.lockedSlots || [];
            const currentSlots = data.slots ?? 0;

            const updated = lockedSlots.filter(
              l => l.index !== index
            );

            if (updated.length === lockedSlots.length) {
              throw new Error("Slot tidak ditemukan");
            }

            transaction.update(scheduleRef, {
              lockedSlots: updated,
              slots: currentSlots + 1
            });

          });

          showToast("Slot berhasil dibuka","success");
          // onSnapshot schedules akan memperbarui UI tanpa memasang ulang listener.

        } catch (err) {
          showToast(err.message || "Gagal unlock slot","error");
        }

        return;
      }

    });

  });

}

/* ===============================
   CREATE SESSION CARD
================================= */
function renderCreateSessionCard(){
  return `
    <div class="create-session-wrapper">
      <button class="premium-create-btn" id="openCreateSession">
        <span class="plus-icon">＋</span>
        Buat Sesi
      </button>
    </div>
  `;
}

/* ===============================
   CREATE SESSION SHEET
================================= */
export async function openCreateSessionSheet(){
 if(!auth.currentUser){
    showToast("Login terlebih dahulu","error");
    return;
  }

  const userSnap = await getDocs(
    query(collection(db,"users"), where("__name__","==",auth.currentUser.uid))
  );

  if(userSnap.empty){
    showToast("User tidak ditemukan","error");
    return;
  }

  const userData = userSnap.docs[0].data();

  if(!userData.verified){
    showToast("Akun harus verified untuk membuat sesi","warning");
    return;
  }
  window.selectedCoaches = [];
  window.selectedCoachRates = [];

  const sheet = document.getElementById("createSessionSheet");
  if(!sheet) return;

  sheet.classList.add("active");

  sheet.innerHTML = `
    <div id="createSessionOverlay"></div>

    <div class="premium-sheet">
      <div class="sheet-handle"></div>
      <h2>Buat Sesi</h2>

      <div class="sheet-section">
        <label>Tier Sesi</label>
        <select id="tier">
          <option>Newbie</option>
          <option>Beginner</option>
          <option>Upper Beginner</option>
          <option>Intermediate</option>
        </select>
      </div>

      <div class="sheet-section">
        <label>Jenis Sesi</label>
        <select id="sessionType">
          <option value="Mabar">Mabar</option>
          <option value="Drill">Drill</option>
          <option value="Drill + Mabar">Drill + Mabar</option>
        </select>
      </div>

      <div class="sheet-section">
        <label>Tipe Sesi</label>
        <select id="sessionMode">
          <option value="reguler">Reguler</option>
          <option value="semi-private">Semi Private</option>
          <option value="private">Private</option>
        </select>
      </div>

      <div class="sheet-section">
        <label>Maksimal Pemain</label>
        <input type="number" id="maxPlayers">
      </div>

      <div class="sheet-section">
        <label>Tanggal</label>
        <input type="date" id="sessionDate">
      </div>

      <div class="sheet-section">
        <div class="time-row">
          <div>
            <label>Jam Mulai</label>
            <input type="time" id="startTime">
          </div>
          <div>
            <label>Jam Selesai</label>
            <input type="time" id="endTime">
          </div>
        </div>
      </div>

      <div class="sheet-section">
        <label>Lapangan</label>
        <input type="text" id="court">
      </div>

      <div class="sheet-section">
  <label>Pilih Coach (maksimal 2)</label>

  <div class="coach-dropdown">

    <div class="coach-dropdown-trigger" id="coachDropdownTrigger">
      <span id="coachDropdownLabel">Tidak ada</span>
      <span class="coach-arrow">▾</span>
    </div>

    <div class="coach-dropdown-list" id="coachSelector"></div>

  </div>
</div>

      <div class="sheet-section">
        <label>Rate Coach / Jam</label>
        <div id="coachRateDisplay">-</div>
      </div>

      <div class="sheet-section">
        <label>Status Coach</label>
        <div id="coachStatusDisplay">none</div>
      </div>

      <div class="sheet-section">
        <label>Rate / Jam (Pemain)</label>
        <input type="number" id="ratePerHour" step="5000">
      </div>

      <div class="sheet-section">
        <label>Raket Sewaan</label>
        <input type="number" id="racketStock">
      </div>

      <div class="sheet-section">
        <label>Rate Raket / Sesi</label>
        <input type="number" id="racketRate" step="5000">
      </div>

      <div class="sheet-section">
        <label>Catatan</label>
        <textarea id="notes" rows="3"></textarea>
      </div>
      <div class="sheet-section">
  <label>Cashback Member</label>
  <input type="number" id="cashbackMember" step="1000">
</div>

<div class="sheet-section">
  <label>Cashback Verified</label>
  <input type="number" id="cashbackVerified" step="1000">
</div>

<div class="sheet-section">
  <label>Cashback VVIP</label>
  <input type="number" id="cashbackVVIP" step="1000">
</div>
      <button class="btn-create-session" id="submitCreateSession">
        Buat Sesi
      </button>
    </div>
  `;

  // 🔥 CLOSE VIA OVERLAY (DIRECT BIND)
  const overlay = document.getElementById("createSessionOverlay");

  overlay.addEventListener("click", () => {
    sheet.classList.remove("active");
    sheet.innerHTML = "";
  });

  setupCreateSessionSubmit();
  // Coach selector sengaja dinonaktifkan sementara:
  // form tetap terlihat, tetapi tidak menjalankan query Firestore atau memasang event listener.
}

/* ===============================
   EVENTS
================================= */
function attachGlobalEvents(){

  const content = document.getElementById("content");
  if(!content) return;

  content.onclick = async (e) => {

    // ===== SPORT FILTER =====
    const sportItem = e.target.closest(".sport-item");
    if (sportItem) {
      selectedSport = sportItem.dataset.sport;
      renderFullUI();
      return;
    }

    // ===== Klik tanggal kalender =====
    const monthDay = e.target.closest(".month-day");
    if (monthDay && !monthDay.classList.contains("empty")) {
      calendarFocusDate = monthDay.dataset.date;
      openSessionPopup(monthDay.dataset.date);
      return;
    }

    // ===== Tutup popup sesi =====
    if (e.target.id === "closePopup") {
      const popup = document.getElementById("popupContainer");
      if(popup) {
        popup.innerHTML = "";
        delete popup.dataset.date;
      }
      selectedSessionDate = null;
      return;
    }

    // ===== Prev Month =====
    if (e.target.id === "prevMonth") {
      slideDirection = "prev";
      currentMonth.setMonth(currentMonth.getMonth() - 1);
      renderBooking();
      return;
    }

    // ===== Next Month =====
    if (e.target.id === "nextMonth") {
      slideDirection = "next";
      currentMonth.setMonth(currentMonth.getMonth() + 1);
      renderBooking();
      return;
    }

    // ===== Open Create Session =====
    if (e.target.id === "openCreateSession"){
      openSportForm(selectedSport);
      return;
    }

  };

}

/* ===============================
   CREATE SESSION SUBMIT (FINAL CLEAN)
================================= */
export async function setupCreateSessionSubmit(){

  const btn = document.getElementById("submitCreateSession");
  if(!btn) return;

  btn.onclick = async ()=>{

    // Prevent rapid repeated clicks from creating duplicate schedule documents.
    if (btn.disabled) return;
    btn.disabled = true;
    const originalLabel = btn.textContent;
    btn.textContent = "Menyimpan...";

    try{

      const tier        = document.getElementById("tier").value;
      const sessionType = document.getElementById("sessionType").value;
      const mode        = document.getElementById("sessionMode").value;

      const date        = document.getElementById("sessionDate").value;
      const startTime   = document.getElementById("startTime").value;
      const endTime     = document.getElementById("endTime").value;

      const maxPlayers  = Number(document.getElementById("maxPlayers").value);
      const court       = document.getElementById("court").value.trim();

      const ratePerHour = Number(document.getElementById("ratePerHour").value);
      const racketStock = Number(document.getElementById("racketStock").value);
      const racketRate  = Number(document.getElementById("racketRate").value);

      const notes       = document.getElementById("notes").value.trim();
      const cashbackMember   = Number(document.getElementById("cashbackMember").value);
      const cashbackVerified = Number(document.getElementById("cashbackVerified").value);
      const cashbackVVIP     = Number(document.getElementById("cashbackVVIP").value);

      // 🔥 NEW (AMBIL SPORT TYPE DARI FORM / DEFAULT TENNIS)
      const sportType = document.getElementById("sportType")?.value || "tennis";

      if(!date || !startTime || !endTime){
        showToast("Lengkapi tanggal dan jam","error");
        return;
      }

      if(!maxPlayers || maxPlayers <= 0){
        showToast("Isi maksimal pemain","error");
        return;
      }

      await addDoc(collection(db,"schedules"),{

        // 🔥 CORE DATA
        sportType,

        date,
        startTime,
        endTime,

        tier,
        sessionType,
        mode,

        maxPlayers,
        slots: maxPlayers,   // 🔥 penting

        court,

        hostId: auth.currentUser.uid,

        coaches: (window.selectedCoaches || []).map(c => ({
          id: c.id,
          name: c.name,
          rate: c.rate,
          approval: "pending"
        })),

        pricePerHour: ratePerHour || 0,
        racketStock: racketStock || 0,
        racketPrice: racketRate || 0,

        notes: notes || "",
        status: "open",
        createdAt: serverTimestamp(),

        cashbackMember: cashbackMember || 0,
        cashbackVerified: cashbackVerified || 0,
        cashbackVVIP: cashbackVVIP || 0,
        
      });

      showToast("Sesi berhasil dibuat","success");

      const sheet = document.getElementById("createSessionSheet");
      if(sheet){
        sheet.classList.remove("active");
        sheet.innerHTML = "";
      }

      renderBooking();

    }catch(err){
      showToast(err.message || "Gagal membuat sesi","error");
    }finally{
      btn.disabled = false;
      btn.textContent = originalLabel || "Buat Sesi";
    }

  };

}

async function checkCoachConflict(date, startTime, endTime){

  if(!selectedCoaches || selectedCoaches.length === 0){
    return false;
  }

  const q = query(
    collection(db,"schedules"),
    where("date","==",date),
    where("status","==","open")
  );

  const snap = await getDocs(q);

  for(const docSnap of snap.docs){

    const data = docSnap.data();

    if(!data.coaches || !Array.isArray(data.coaches)) continue;

    const existingStart = data.startTime;
    const existingEnd   = data.endTime;

    if(!existingStart || !existingEnd) continue;

    const overlap =
      (startTime < existingEnd) &&
      (endTime > existingStart);

    if(!overlap) continue;

    const coachConflict = data.coaches.some(c =>
      selectedCoaches.includes(c.id)
    );

    if(coachConflict){
      return true;
    }

  }

  return false;
}

async function setupCoachSelector(){

  const container = document.getElementById("coachSelector");
  const dropdown = document.querySelector(".coach-dropdown");
  const trigger = document.getElementById("coachDropdownTrigger");

  if(!container || !dropdown || !trigger) return;

  // RESET GLOBAL STATE
  window.selectedCoaches = [];
  window.selectedCoachRates = [];

  // TOGGLE DROPDOWN
  trigger.onclick = ()=>{
    dropdown.classList.toggle("active");
  };

  // CLOSE IF CLICK OUTSIDE
  document.addEventListener("click",(e)=>{
    if(!dropdown.contains(e.target)){
      dropdown.classList.remove("active");
    }
  });

  const q = query(
    collection(db,"users"),
    where("role","in",["coach","supercoach","SUPERCOACH","COACH"])
  );

  const snap = await getDocs(q);

  if(snap.empty){
    container.innerHTML = `<div style="opacity:.6;">Tidak ada coach tersedia</div>`;
    return;
  }

  container.innerHTML = "";

  snap.docs.forEach(docSnap=>{

    const data = docSnap.data();
    const coachId = docSnap.id;
    const coachName = data.fullName || data.username || "Coach";

    const item = document.createElement("div");
    item.className = "coach-item";

    item.innerHTML = `
      <label>
        <input type="checkbox" value="${coachId}">
        <span>${coachName}</span>
      </label>
    `;

    const checkbox = item.querySelector("input");

    checkbox.addEventListener("change", ()=>{

      if(checkbox.checked){

        if(window.selectedCoaches.length >= 2){
          showToast("Maksimal 2 coach","error");
          checkbox.checked = false;
          return;
        }

        window.selectedCoaches.push({
          id: coachId,
          name: coachName,
          rate: data.coachRate || 0
        });

      }else{

        window.selectedCoaches =
          window.selectedCoaches.filter(c=>c.id !== coachId);

      }

      // Rebuild rate array (lebih aman daripada pop)
      window.selectedCoachRates =
        window.selectedCoaches.map(c=>c.rate);

      updateCoachDropdownLabel();
      updateCoachMetaDisplay();

    });

    container.appendChild(item);

  });

  updateCoachDropdownLabel();
}
  
function updateCoachDropdownLabel(){

  const label = document.getElementById("coachDropdownLabel");
  if(!label) return;

  if(!window.selectedCoaches.length){
    label.innerText = "Tidak ada";
    return;
  }

  label.innerText =
    window.selectedCoaches.map(c=>c.name).join(", ");
}

function updateCoachMetaDisplay(){

  const rateDisplay = document.getElementById("coachRateDisplay");
  const statusDisplay = document.getElementById("coachStatusDisplay");

  if(!rateDisplay || !statusDisplay) return;

  if(!window.selectedCoachRates.length){
    rateDisplay.innerText = "-";
    statusDisplay.innerText = "none";
    return;
  }

  const totalRate =
    window.selectedCoachRates.reduce((a,b)=>a+b,0);

  rateDisplay.innerText =
    "Rp " + totalRate.toLocaleString("id-ID");

  statusDisplay.innerText = "pending";
}

/* ===============================
   UTILITIES
================================= */
async function loadUserBookings(userId){
  const q = query(
    collection(db,"bookings"),
    where("userId","==",userId),
    where("status","==","active")
  );
  const snap = await getDocs(q);
  return snap.docs.map(d=>({id:d.id,...d.data()}));
}

function formatDate(d){
  const year = d.getFullYear();
  const month = String(d.getMonth()+1).padStart(2,"0");
  const day = String(d.getDate()).padStart(2,"0");
  return `${year}-${month}-${day}`;
}

function formatDisplayDate(d){
  return new Date(d).toLocaleDateString("id-ID",{weekday:"short",month:"short",day:"numeric"});
}

async function openEditSessionSheet(scheduleId){

  const scheduleRef = doc(db,"schedules",scheduleId);
  const snap = await getDoc(scheduleRef);

  if(!snap.exists()){
    showToast("Session tidak ditemukan","error");
    return;
  }

  const s = snap.data();

  // 🔥 AMBIL SPORT TYPE
  const sportType = s.sportType || "tennis";

  // 🔥 ROUTE KE FORM SESUAI CABOR
  if(sportType === "tennis"){
    await openCreateSessionSheet(); // tetap pakai default tennis
  }else{
    await openSportForm(sportType); // cabor lain
  }

  setTimeout(()=>{

    // =========================
    // SAFE FILL (ANTI ERROR)
    // =========================

    const setVal = (id,val)=>{
      const el = document.getElementById(id);
      if(el) el.value = val;
    };

    // 🔥 COMMON FIELD (SEMUA CABOR)
    setVal("date", s.date);
    setVal("sessionDate", s.date);

    setVal("startTime", s.startTime);
    setVal("endTime", s.endTime);

    setVal("maxPlayers", s.maxPlayers);
    setVal("notes", s.notes);

    setVal("court", s.court);

    // 🔥 TENNIS ONLY (AUTO SAFE)
    setVal("tier", s.tier || "Newbie");
    setVal("sessionType", s.sessionType || "Mabar");
    setVal("sessionMode", s.mode || "reguler");

    setVal("ratePerHour", s.pricePerHour || 0);
    setVal("racketStock", s.racketStock || 0);
    setVal("racketRate", s.racketPrice || 0);

    setVal("cashbackMember", s.cashbackMember || 0);
    setVal("cashbackVerified", s.cashbackVerified || 0);
    setVal("cashbackVVIP", s.cashbackVVIP || 0);

    // =========================
    // BUTTON DETECTION (MULTI FORM)
    // =========================

    const submitBtn =
      document.getElementById("submitCreateSession") ||
      document.getElementById("submitPound") ||
      document.getElementById("submitPadel");

    if(!submitBtn) return;

    submitBtn.innerText = "Update Session";

    submitBtn.onclick = async ()=>{

      try{

        const newMaxPlayers =
          Number(document.getElementById("maxPlayers")?.value) || 0;

        if(!newMaxPlayers || newMaxPlayers <= 0){
          showToast("Maksimal pemain tidak valid","error");
          return;
        }

        // 🔥 HITUNG BOOKING AKTIF
        const bookingSnap = await getDocs(
          query(
            collection(db,"bookings"),
            where("scheduleId","==",scheduleId),
            where("status","==","active")
          )
        );

        const activeBookings = bookingSnap.docs.filter(
          bookingDoc => bookingDoc.data().waitlisted !== true
        ).length;

        // 🔥 HITUNG LOCKED SLOT
        const currentSnap = await getDoc(scheduleRef);
        const currentData = currentSnap.data();
        const lockedCount = (currentData.lockedSlots || []).length;

        const totalUsed = activeBookings + lockedCount;

        if(newMaxPlayers < totalUsed){
          showToast(
            `Tidak bisa mengurangi maksimal pemain. Sudah terisi ${totalUsed} slot.`,
            "error"
          );
          return;
        }

        const newSlots = newMaxPlayers - totalUsed;

        await updateDoc(scheduleRef,{

          // 🔥 CORE
          date: document.getElementById("date")?.value ||
                document.getElementById("sessionDate")?.value ||
                s.date,

          startTime: document.getElementById("startTime")?.value || s.startTime,
          endTime: document.getElementById("endTime")?.value || s.endTime,

          maxPlayers: newMaxPlayers,
          slots: newSlots,

          court: document.getElementById("court")?.value || s.court,
          notes: document.getElementById("notes")?.value || "",

          // 🔥 OPTIONAL (AUTO SAFE)
          tier: document.getElementById("tier")?.value || s.tier,
          sessionType: document.getElementById("sessionType")?.value || s.sessionType,
          mode: document.getElementById("sessionMode")?.value || s.mode,

          pricePerHour: Number(document.getElementById("ratePerHour")?.value) || s.pricePerHour || 0,
          racketStock: Number(document.getElementById("racketStock")?.value) || s.racketStock || 0,
          racketPrice: Number(document.getElementById("racketRate")?.value) || s.racketPrice || 0,

          cashbackMember: Number(document.getElementById("cashbackMember")?.value) || 0,
          cashbackVerified: Number(document.getElementById("cashbackVerified")?.value) || 0,
          cashbackVVIP: Number(document.getElementById("cashbackVVIP")?.value) || 0,

        });

        showToast("Session berhasil diperbarui","success");

        const sheet = document.getElementById("createSessionSheet");
        sheet.classList.remove("active");
        sheet.innerHTML = "";

        renderBooking();

      }catch(err){
        console.error(err);
        showToast("Gagal update session","error");
      }

    };

  },250);
}

function openSportForm(sportType){

  const map = {
    tennis: () => import("./sports/tennisForm.js"),
    golf: () => import("./sports/golfForm.js"),
    run: () => import("./sports/runForm.js"),
    dance: () => import("./sports/danceForm.js"),
    pound: () => import("./sports/poundForm.js"),
    badminton: () => import("./sports/badmintonForm.js"),
    swim: () => import("./sports/swimForm.js"),
    coffee: () => import("./sports/coffeeForm.js"),
    science: () => import("./sports/scienceForm.js"),
    counselling: () => import("./sports/counsellingForm.js")
  };

  const loader = map[sportType];

  if(!loader){
    showToast("Pilih Cabor terlebih dahulu","warning");
    return;
  }

  loader()
    .then(module => {

      const fn = module[`open${capitalize(sportType)}Form`];

      if(typeof fn !== "function"){
        showToast("Form belum tersedia","error");
        return;
      }

      fn();

    })
    .catch(err => {
      console.error(err);
      showToast("Form belum dibuat","error");
    });
}

function capitalize(str){
  return str.charAt(0).toUpperCase() + str.slice(1);
}


function extractWhatsAppNumber(text){

  if(!text) return null;

  // ambil angka dari text
  const match = text.match(/(\+?\d{9,15})/);

  if(!match) return null;

  let number = match[1];

  // normalisasi: 08 → 628
  if(number.startsWith("0")){
    number = "62" + number.substring(1);
  }

  return number;
}
function renderUniversalSessionCard(s){

  return `
    <div class="popup-session-card">

      <div class="session-title">
        ${getSportIcon(s.sportType)} ${s.court || "Session"}
      </div>

      <div><strong>Jam:</strong> ${s.startTime || "-"} </div>
      <div><strong>Kapasitas:</strong> ${s.maxPlayers || 0}</div>
      <div><strong>Sisa Slot:</strong> ${s.slots ?? 0}</div>

      ${
        s.notes
        ? `
        <div class="session-notes">
          ${s.notes.replace(/\n/g,"<br>")}
        </div>
        `
        : ""
      }

      <button class="join-btn" data-id="${s.id}">
        Gabung Sesi
      </button>

    </div>
  `;
}

function getSportIcon(type){

  const map = {
    pound: "🥁",
    dance: "💃",
    golf: "⛳",
    run: "🏃",
    badminton: "🏸",
    swim: "🏊",
    coffee: "☕",
    science: "🧠",
    counselling: "🫂",
    padel: "🏓"
  };

  return map[type] || "🎯";
}

async function openMatchesPage(scheduleId){

  const popup = document.getElementById("popupContainer");
  if(!popup) return;
// ✅ WAJIB TARUH DI SINI
  currentScheduleId = scheduleId;
  // ===============================
  // GET ROLE
  // ===============================
  const currentUser = auth.currentUser;
  let currentUserRole = "MEMBER";

  if (currentUser) {
    try {
      const userSnap = await getDoc(doc(db,"users",currentUser.uid));
      if(userSnap.exists()){
        currentUserRole = (userSnap.data().role || "MEMBER").toUpperCase();
      }
    } catch(e){}
  }

  // ===============================
  // LOAD MEMBERS (BOOKINGS)
  // ===============================
  const snap = await getDocs(
    query(
      collection(db,"bookings"),
      where("scheduleId","==",scheduleId),
      where("status","==","active")
    )
  );

  players = [];

  // ===============================
  // MEMBER / HOST
  // ===============================
  if(!["ADMIN","SUPERCOACH"].includes(currentUserRole)){

    const bookedUserIds = [...new Set(
      snap.docs.map(d => d.data().userId).filter(Boolean)
    )];
    const bookedUserProfiles = new Map();
    const profileResults = await Promise.all(
      bookedUserIds.map(async uid => {
        try {
          const userSnap = await getDoc(doc(db, "users", uid));
          return [uid, userSnap.exists() ? userSnap.data() : null];
        } catch(e) {
          console.error("Failed to load match player privacy:", uid, e);
          return [uid, null];
        }
      })
    );
    profileResults.forEach(([uid, data]) => bookedUserProfiles.set(uid, data));

    players = snap.docs.map(d => {
      const data = d.data();
      const userId = data.userId;
      const profile = bookedUserProfiles.get(userId) || {};
      const shouldHideName =
        profile.privacy?.showNameInBooking === false;

      const name = shouldHideName
        ? "Anonymous"
        : profile.usernameID || profile.username || profile.fullName || "Member";

      return { id: userId, name };
    });

  }

  // ===============================
  // ADMIN / SUPERCOACH
  // ===============================
  else{

    const usersSnap = await getDocs(collection(db,"users"));
    const userPlayers = usersSnap.docs.map(docSnap=>{
      const u = docSnap.data();
      return {
        id: docSnap.id,
        name: u.usernameID || u.username || u.fullName || "User"
      };
    });

    const guestSnap = await getDocs(collection(db,"guestPlayers"));
    const guestPlayers = guestSnap.docs.map(docSnap=>{
      const g = docSnap.data();
      return {
        id: docSnap.id,
        name: g.name || "Guest"
      };
    });

    players = [...userPlayers, ...guestPlayers];
  }

  // ===============================
  // PLAYER MAP (FULL REGISTRY + CACHE)
  // ===============================
  playerMap = {};

  if(globalPlayerMap){
    playerMap = globalPlayerMap;
  }else{

    // USERS
    const usersSnap = await getDocs(collection(db,"users"));
    usersSnap.forEach(docSnap=>{
      const u = docSnap.data();
      playerMap[docSnap.id] =
        u.usernameID || u.username || u.fullName || "User";
    });

    // GUEST
    const guestSnap = await getDocs(collection(db,"guestPlayers"));
    guestSnap.forEach(docSnap=>{
      const g = docSnap.data();
      playerMap[docSnap.id] = g.name || "Guest";
    });

    globalPlayerMap = playerMap;
  }

  // ===============================
  // UI
  // ===============================
  popup.innerHTML = `
    <div class="popup-overlay">
      <div class="popup-card matches-popup">

        <h2 class="matches-title">Matches</h2>

        <div class="matches-tabs">
          <button class="tab-btn active" data-tab="ranking">Score Ranking</button>
          <button class="tab-btn" data-tab="matches">Pertandingan</button>
        </div>

        <div class="matches-body">

          <!-- RANKING -->
          <div class="matches-tab-content active" id="tab-ranking">
            <div id="rankingContainer"></div>
          </div>

          <!-- MATCHES -->
          <div class="matches-tab-content" id="tab-matches">
            <button id="addMatchBtn">+ Pertandingan</button>
            <div id="matchList"></div>
          </div>

        </div>

        <button id="closePopup" class="close-popup-btn">Tutup</button>

      </div>
    </div>
  `;

  await loadMatches();

  
  // ===============================
  // CLOSE
  // ===============================
  document.getElementById("closePopup").onclick = ()=>{
    popup.innerHTML = "";
  };

  // ===============================
  // TAB (FIXED)
  // ===============================
  document.querySelectorAll(".tab-btn").forEach(btn=>{
    btn.onclick = ()=>{
      document.querySelectorAll(".tab-btn").forEach(t=>t.classList.remove("active"));
      document.querySelectorAll(".matches-tab-content").forEach(c=>c.classList.remove("active"));

      btn.classList.add("active");

      const target = document.getElementById("tab-"+btn.dataset.tab);
      if(target) target.classList.add("active");
    };
  });

  // ===============================
  // ADD MATCH
  // ===============================
  document.getElementById("addMatchBtn").onclick = async ()=>{
    await addDoc(collection(db,"matches"),{
      scheduleId,
      a1:null,
      a2:null,
      b1:null,
      b2:null,
      scoreA:0,
      scoreB:0,
      createdAt: serverTimestamp()
    });
  };

}
// ===============================
// RENDER MATCH (FINAL FIXED)
// ===============================
function renderMatches(){

  const list = document.getElementById("matchList");

  if(!list){
    console.error("matchList not found");
    return;
  }

  if(!matches || matches.length === 0){
    list.innerHTML = "<div>Tidak ada pertandingan</div>";
    return;
  }

  list.innerHTML = matches.map((m,i)=>`

    <div class="match-card" id="match-${m.id}">

      <div class="match-header">
        <div class="match-title">Pertandingan ${i+1}</div>

        <div style="display:flex; gap:6px;">
          <button class="edit-btn" data-id="${m.id}">✏️</button>
          <button class="delete-match-btn" data-id="${m.id}">🗑</button>
        </div>
      </div>

      <div class="team-row">
        <div class="team-players">
          ${renderSelect(m.id,"a1",m.a1)}
${renderSelect(m.id,"a2",m.a2)}
        </div>

        <div class="score-box">
          ${m.scoreA || 0}
        </div>

        <input class="score-input"
          data-id="${m.id}" data-side="A"
          value="${m.scoreA || 0}">
      </div>

      <div class="vs">VS</div>

      <div class="team-row">
        <div class="team-players">
          ${renderSelect(m.id,"b1",m.b1)}
${renderSelect(m.id,"b2",m.b2)}
        </div>

        <div class="score-box">
          ${m.scoreB || 0}
        </div>

        <input class="score-input"
          data-id="${m.id}" data-side="B"
          value="${m.scoreB || 0}">
      </div>

      <div class="match-actions">
        <button class="save-btn" data-id="${m.id}">Save</button>
        <button class="cancel-btn" data-id="${m.id}">Cancel</button>
      </div>

    </div>

  `).join("");

  attachEvents();
}

  
// ===============================
// LOAD MATCHES (MANUAL - NO REALTIME)
// ===============================
async function loadMatches(){

  try{

    const qMatches = query(
      collection(db,"matches"),
      where("scheduleId","==",currentScheduleId)
    );

    const snap = await getDocs(qMatches);

    matches = snap.docs.map(d=>({
      id:d.id,
      ...d.data()
    }));

    renderMatches();
    renderRanking();

  }catch(err){
    console.error("Load matches error:", err);
  }
}


// ===============================
// SAVE SCORE
// ===============================
async function saveScore(matchId, newScore){

  try{

    await updateDoc(doc(db,"matches",matchId),{
      score: newScore,
      updatedAt: serverTimestamp()
    });

    // 🔥 reload manual (bukan realtime)
    await loadMatches();
    

  }catch(err){
    console.error(err);
    alert("Gagal save score");
  }
}
  
  // ===============================
  // SELECT PLAYER
  // ===============================
function renderSelect(id,key,value){

  return `
    <select data-id="${id}" data-key="${key}">
      <option value="">Pilih</option>

      ${players.map(p=>`
        <option value="${p.id}" ${p.id===value ? "selected" : ""}>
          ${p.name}
        </option>
      `).join("")}

      ${
        value && !players.some(p=>p.id === value)
        ? `<option value="${value}" selected>${playerMap[value] || "Unknown"}</option>`
        : ""
      }

    </select>
  `;
}

function attachEvents(){

  // =========================
  // INPUT PLAYER (FINAL HYBRID)
  // =========================
document.querySelectorAll("select").forEach(el=>{
  el.onchange = ()=>{

    const id = el.dataset.id;
    const key = el.dataset.key;

    if(!editedMatches[id]) editedMatches[id] = {};

    editedMatches[id][key] = el.value;

  };
});

  // =========================
  // SCORE INPUT (TETAP)
  // =========================
  document.querySelectorAll(".score-input").forEach(el=>{
    el.oninput = ()=>{
      const id = el.dataset.id;
      const side = el.dataset.side;

      if(!editedMatches[id]) editedMatches[id] = {};

      editedMatches[id][side === "A" ? "scoreA" : "scoreB"] = Number(el.value);
    };
  });

  // =========================
  // EDIT BUTTON
  // =========================
  document.querySelectorAll(".edit-btn").forEach(btn=>{
    btn.onclick = ()=>{
      const id = btn.dataset.id;
      const card = document.getElementById("match-" + id);

      if(!card) return;

      card.classList.add("editing");

      const input = card.querySelector(".score-input");
      if(input) input.focus();
    };
  });

  // =========================
  // SAVE BUTTON
  // =========================
  document.querySelectorAll(".save-btn").forEach(btn=>{
  btn.onclick = async ()=>{

    const id = btn.dataset.id;
    const data = editedMatches[id];

    if(!data){
      alert("Tidak ada perubahan");
      return;
    }

    await updateDoc(doc(db,"matches",id),{
      ...data,
      updatedAt: serverTimestamp(),
      updatedBy: auth.currentUser?.uid || null
    });

    delete editedMatches[id];

    await loadMatches();
  };
});
  // =========================
  // CANCEL BUTTON
  // =========================
 document.querySelectorAll(".cancel-btn").forEach(btn=>{
  btn.onclick = ()=>{
    const id = btn.dataset.id;
    delete editedMatches[id];
    loadMatches();
  };
});

  // =========================
  // DELETE MATCH
  // =========================
  document.querySelectorAll(".delete-match-btn").forEach(btn=>{
    btn.onclick = async ()=>{
      if(!confirm("Hapus pertandingan ini?")) return;

      try{
        await deleteDoc(doc(db,"matches",btn.dataset.id));
        await loadMatches();
      }catch(err){
        console.error(err);
        alert("Gagal hapus");
      }
    };
  });

}

// ===============================
// RANKING (FINAL FIX - SAFE & CLEAN)
// ===============================
async function renderRanking(){

  const container = document.getElementById("rankingContainer");
  if(!container){
    console.error("rankingContainer not found");
    return;
  }

  if(!matches || matches.length === 0){
    container.innerHTML = "<div style='padding:10px'>Belum ada pertandingan</div>";
    return;
  }

  const stats = {};

  // ===============================
  // BUILD STATS
  // ===============================
  matches.forEach(m=>{

    const teamA = [m.a1, m.a2].filter(Boolean);
    const teamB = [m.b1, m.b2].filter(Boolean);

    if(!teamA.length || !teamB.length) return;

    const scoreA = Number(m.scoreA || 0);
    const scoreB = Number(m.scoreB || 0);
    const diff = scoreA - scoreB;

    teamA.forEach(id=>{
      if(!stats[id]) stats[id] = {id, wins:0, diff:0};
      stats[id].diff += diff;
      if(diff > 0) stats[id].wins++;
    });

    teamB.forEach(id=>{
      if(!stats[id]) stats[id] = {id, wins:0, diff:0};
      stats[id].diff -= diff;
      if(diff < 0) stats[id].wins++;
    });

  });

  const rankingRaw = Object.values(stats);

  if(rankingRaw.length === 0){
    container.innerHTML = "<div style='padding:10px'>Belum ada hasil</div>";
    return;
  }

  // ===============================
  // SORT
  // ===============================
  rankingRaw.sort((a,b)=>{
    if(b.wins !== a.wins) return b.wins - a.wins;
    return b.diff - a.diff;
  });

  // ===============================
  // GROUP (TIE HANDLING)
  // ===============================
  const groups = [];
  let currentGroup = [];

  rankingRaw.forEach((p,i)=>{
    if(i === 0){
      currentGroup.push(p);
    }else{
      const prev = rankingRaw[i-1];

      if(p.wins === prev.wins && p.diff === prev.diff){
        currentGroup.push(p);
      }else{
        groups.push(currentGroup);
        currentGroup = [p];
      }
    }
  });

  if(currentGroup.length) groups.push(currentGroup);

  // ===============================
  // RANK ASSIGN
  // ===============================
  let currentRank = 1;

  const rankedGroups = groups.map((group, index)=>{

    if(index !== 0){
      const prev = groups[index - 1][0];
      const curr = group[0];

      if(curr.wins !== prev.wins || curr.diff !== prev.diff){
        currentRank++;
      }
    }

    return {
      rank: currentRank,
      players: group
    };
  });
// no fetch lagi, pakai playerMap saja

  // ===============================
  // RENDER
  // ===============================
  container.innerHTML = rankedGroups.map(g=>{

    const playersHTML = g.players.map(p=>{
      const name = playerMap[p.id] || "User";
      return `<div>${name}</div>`;
    }).join("");

    const wins = g.players[0].wins;
    const diff = g.players[0].diff;

    return `
      <div class="m-ranking-card m-rank-${g.rank}">

        ${g.rank === 1 ? `
          <div class="m-champion">👑 CHAMPION</div>
        ` : ""}

        <div class="m-rank-badge">#${g.rank}</div>

        <div class="m-rank-names">
          ${playersHTML}
        </div>

        <div class="m-rank-stats">

          <div class="m-stat">
            <div class="m-stat-value">${wins}</div>
            <div class="m-stat-label">Win</div>
          </div>

          <div class="m-stat">
            <div class="m-stat-value ${diff >= 0 ? "m-pos" : "m-neg"}">
              ${diff > 0 ? "+" + diff : diff}
            </div>
            <div class="m-stat-label">Diff</div>
          </div>

        </div>

      </div>
    `;

  }).join("");

}


/* ===============================
   OPEN SCAN FOR CHECK IN
================================= */
window.openScanForCheckIn = function(scheduleId) {

  const existing = document.getElementById("scanOverlay");
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.id = "scanOverlay";
  overlay.style.position = "fixed";
  overlay.style.top = "0";
  overlay.style.left = "0";
  overlay.style.width = "100vw";
  overlay.style.height = "100vh";
  overlay.style.background = "#000";
  overlay.style.zIndex = "9999";
  overlay.innerHTML = `
    <div style="position:absolute;top:20px;left:20px;z-index:10001;">
      <button id="closeScanBtn" style="
        background:#fff;
        border:none;
        padding:10px 15px;
        border-radius:8px;
        font-weight:bold;
      ">Tutup</button>
    </div>
    <div id="qr-reader" style="width:100%;height:100%;"></div>
  `;

  document.body.appendChild(overlay);

  const html5QrCode = new Html5Qrcode("qr-reader");

  const config = {
    fps: 10,
    qrbox: { width: 250, height: 250 }
  };

  html5QrCode.start(
    { facingMode: "environment" },
    config,
    async (decodedText) => {

      try {

        const url = new URL(decodedText);
        const memberCode = url.searchParams.get("c");
        const issue = url.searchParams.get("i");
        const signature = url.searchParams.get("s");

        const userSnap = await getDoc(doc(db, "users", auth.currentUser.uid));
        if (!userSnap.exists()) {
          showToast("User tidak ditemukan","error");
          return;
        }

        const currentUserData = {
          uid: auth.currentUser.uid,
          ...userSnap.data()
        };

        const result = await window.processCheckIn(
          memberCode,
          issue,
          signature,
          scheduleId,
          currentUserData
        );

        if (result.valid) {
          showToast("Check-in berhasil","success");
        } else {
          showToast(result.reason || "Check-in gagal","error");
        }

      } catch (err) {
        showToast("QR tidak valid","error");
      }

      await html5QrCode.stop();
      overlay.remove();
      renderBooking();

    },
    () => {}
  );

  document.getElementById("closeScanBtn").onclick = async () => {
    await html5QrCode.stop();
    overlay.remove();
  };
};

window.openRacketSelector = function(scheduleData){

  return new Promise((resolve)=>{

    const existing = document.getElementById("racketModalOverlay");
    if(existing) existing.remove();

    const overlay = document.createElement("div");
    overlay.id = "racketModalOverlay";
    overlay.className = "racket-modal-overlay";

    const maxStock = scheduleData.racketStock || 0;
    const racketPrice = scheduleData.racketPrice || 0;

    // 🔥 HITUNG DURASI SAMA PERSIS SEPERTI ENGINE
    let basePrice = 0;

    if(scheduleData.startTime && scheduleData.endTime){

      const [startH,startM] = scheduleData.startTime.split(":").map(Number);
      const [endH,endM] = scheduleData.endTime.split(":").map(Number);

      const startMinutes = startH * 60 + startM;
      const endMinutes = endH * 60 + endM;
      const totalMinutes = endMinutes - startMinutes;

      const billedHours = Math.ceil(totalMinutes / 60);
      basePrice = billedHours * (scheduleData.pricePerHour || 0);
    }

    overlay.innerHTML = `
      <div class="racket-modal">
        <h3>Jumlah Raket Disewa</h3>

        <select id="racketQtySelect" class="racket-select">
          ${Array.from({length:maxStock+1},(_,i)=>{
            return `<option value="${i}" ${i===0?"selected":""}>${i} Raket</option>`
          }).join("")}
        </select>

        <div id="racketTotalPreview" class="racket-total-preview">
          Total: Rp ${basePrice.toLocaleString("id-ID")}
        </div>

        <button class="racket-confirm-btn">Lanjutkan</button>
        <button class="racket-cancel-btn">Batal</button>
      </div>
    `;

    document.body.appendChild(overlay);

    const select = overlay.querySelector("#racketQtySelect");
    const preview = overlay.querySelector("#racketTotalPreview");

    function updateTotal(){
      const qty = parseInt(select.value,10) || 0;
      const total = basePrice + (qty * racketPrice);
      preview.innerText = `Total: Rp ${total.toLocaleString("id-ID")}`;
    }

    select.onchange = updateTotal;

    // 🔥 FORCE INITIAL ZERO
    select.value = "0";
    updateTotal();

    overlay.querySelector(".racket-confirm-btn").onclick = ()=>{
      const qty = parseInt(select.value,10) || 0;
      overlay.remove();
      resolve(qty);
    };

    overlay.querySelector(".racket-cancel-btn").onclick = ()=>{
      overlay.remove();
      resolve(null);
    };

  });

};
