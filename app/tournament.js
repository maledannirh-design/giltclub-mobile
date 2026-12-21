/**
 * GMTC Tournament module — Phase 1 foundation.
 * Public tournament discovery + team registration + admin event/participant controls.
 * Tournament engine mutations are isolated here; security must also be enforced by Firestore Rules.
 */
import { auth, db } from "./firebase.js";
import {
  collection, doc, getDoc, getDocs, addDoc, setDoc, updateDoc,
  query, where, orderBy, serverTimestamp, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const CATEGORIES = [
  { id: "mixed_doubles", label: "Ganda Putra-Putri" },
  { id: "women_doubles", label: "Ganda Putri" }
];
const FORMATS = [
  { id: "round_robin", label: "Round Robin" },
  { id: "groups_playoffs", label: "Group Stage + Playoffs" }
];
const $ = (root, selector) => root.querySelector(selector);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[c]));

async function getCurrentUserProfile(){
  const user = auth.currentUser;
  if(!user) return null;
  const snap = await getDoc(doc(db, "users", user.uid));
  return snap.exists() ? { uid:user.uid, ...snap.data() } : null;
}
const isTournamentAdmin = profile =>
  ["ADMIN","SUPERCOACH"].includes(String(profile?.role || "").toUpperCase());

export async function renderTournament(){
  const root = document.getElementById("content");
  if(!root) return;
  root.innerHTML = '<section class="tournament-shell"><div class="tournament-loading">Memuat tournament GMTC…</div></section>';
  try {
    const profile = await getCurrentUserProfile();
    const snap = await getDocs(collection(db, "tournaments"));
    const events = snap.docs.map(d => ({ id:d.id, ...d.data() }))
      .sort((a,b) => (b.startDate || "").localeCompare(a.startDate || ""));
    root.innerHTML = `
      <section class="tournament-shell">
        <header class="tournament-hero">
          <span class="tournament-kicker">GMTC COMMUNITY</span>
          <h1>INTERNAL TOURNAMENT</h1>
          <p>Compete together. Grow together.</p>
          <div class="tournament-hero-meta">26–27 DESEMBER 2026 · GMTC</div>
        </header>
        <div class="tournament-heading-row"><div><span class="tournament-kicker">COMPETITION</span><h2>Tournament GMTC</h2></div>
          ${isTournamentAdmin(profile) ? '<button class="tournament-primary" id="tournamentCreateToggle">+ Buat Tournament</button>' : ''}
        </div>
        <div id="tournamentCreatePanel" class="tournament-panel" hidden>
          <h3>Buat Tournament</h3>
          <form id="tournamentCreateForm" class="tournament-form">
            <label>Nama event<input name="name" required value="Internal Tournament GMTC" maxlength="100"></label>
            <div class="tournament-form-grid">
              <label>Tanggal mulai<input name="startDate" type="date" required value="2026-12-26"></label>
              <label>Tanggal selesai<input name="endDate" type="date" required value="2026-12-27"></label>
            </div>
            <label>Format awal
              <select name="format"><option value="round_robin">Round Robin</option><option value="groups_playoffs">Group Stage + Playoffs</option></select>
            </label>
            <label>Pengaturan skor
              <select name="scoringMode"><option value="admin">Ditentukan admin per pertandingan</option></select>
            </label>
            <label>Deskripsi<textarea name="description" rows="3" placeholder="Informasi dan ketentuan tournament"></textarea></label>
            <button class="tournament-primary" type="submit">Simpan Tournament</button>
            <p class="tournament-feedback" id="tournamentCreateFeedback" aria-live="polite"></p>
          </form>
        </div>
        <div class="tournament-event-list">
          ${events.length ? events.map(event => `
            <article class="tournament-event-card">
              <div><span class="tournament-status">${esc(event.status || "DRAFT")}</span>
              <h3>${esc(event.name || "GMTC Tournament")}</h3>
              <p>${esc(event.startDate || "-")} — ${esc(event.endDate || "-")}</p>
              <p class="tournament-muted">${esc(event.description || "Internal tennis tournament GMTC")}</p></div>
              <button class="tournament-secondary" data-open-event="${esc(event.id)}">Buka Tournament →</button>
            </article>`).join("") : '<div class="tournament-empty">Belum ada tournament. Admin dapat membuat event pertama.</div>'}
        </div>
        <div id="tournamentDetail"></div>
      </section>`;
    $("#tournamentCreateToggle",root)?.addEventListener("click",()=>$("#tournamentCreatePanel",root).hidden = !$("#tournamentCreatePanel",root).hidden);
    $("#tournamentCreateForm",root)?.addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = Object.fromEntries(new FormData(form));
      const feedback = $("#tournamentCreateFeedback",root);
      if(data.endDate < data.startDate){ feedback.textContent = "Tanggal selesai tidak boleh sebelum tanggal mulai."; return; }
      try {
        const created = await addDoc(collection(db,"tournaments"), {
          name:data.name.trim(), description:data.description.trim(),
          startDate:data.startDate, endDate:data.endDate,
          format:data.format, scoringMode:"admin",
          categories:CATEGORIES.map(c=>c.id),
          registrationMode:"both", qualificationPerGroup:2,
          drawingMode:"manual", grandFinalMode:"single",
          status:"REGISTRATION_OPEN", registrationOpen:true,
          createdBy:auth.currentUser.uid, createdAt:serverTimestamp(), updatedAt:serverTimestamp()
        });
        feedback.textContent = "Tournament berhasil dibuat.";
        await openTournament(created.id, profile, root);
      } catch(error){ console.error(error); feedback.textContent = "Gagal menyimpan. Periksa izin Firestore."; }
    });
    root.querySelectorAll("[data-open-event]").forEach(button => button.addEventListener("click",()=>openTournament(button.dataset.openEvent,profile,root)));
  } catch(error){
    console.error("Tournament load failed:",error);
    root.innerHTML = '<section class="tournament-shell"><div class="tournament-empty">Tournament belum dapat dimuat. Silakan coba lagi.</div></section>';
  }
}

async function openTournament(tournamentId, profile, root){
  const detail = $("#tournamentDetail",root);
  if(!detail) return;
  detail.innerHTML = '<div class="tournament-loading">Memuat detail…</div>';
  try {
    const eventSnap = await getDoc(doc(db,"tournaments",tournamentId));
    if(!eventSnap.exists()){ detail.innerHTML='<p>Event tidak ditemukan.</p>'; return; }
    const eventData = eventSnap.data();
    const teamSnap = await getDocs(query(collection(db,"tournamentTeams"),where("tournamentId","==",tournamentId)));
    const teams = teamSnap.docs.map(d=>({id:d.id,...d.data()}));
    const admin = isTournamentAdmin(profile);
    detail.innerHTML = `
      <section class="tournament-detail-card">
        <div class="tournament-heading-row"><div><span class="tournament-kicker">EVENT DETAIL</span><h2>${esc(eventData.name)}</h2></div><span class="tournament-status">${esc(eventData.status || "DRAFT")}</span></div>
        <p class="tournament-muted">${esc(eventData.startDate)} — ${esc(eventData.endDate)}</p>
        <div class="tournament-category-grid">${CATEGORIES.map(c=>'<div class="tournament-category"><strong>'+c.label+'</strong><span>'+teams.filter(t=>t.category===c.id).length+' tim terdaftar</span></div>').join("")}</div>
        <h3>Registrasi Tim</h3>
        <form id="tournamentRegisterForm" class="tournament-form">
          <label>Kategori<select name="category" required>${CATEGORIES.map(c=>'<option value="'+c.id+'">'+c.label+'</option>').join("")}</select></label>
          <label>Nama Tim<input name="teamName" required maxlength="60" placeholder="Nama tim"></label>
          <label>Pemain 1<input name="player1Name" required maxlength="80" placeholder="Nama pemain pertama"></label>
          <label>Pemain 2<input name="player2Name" required maxlength="80" placeholder="Nama pemain kedua"></label>
          <button class="tournament-primary" type="submit">Daftarkan Tim</button><p class="tournament-feedback" id="tournamentRegisterFeedback" aria-live="polite"></p>
        </form>
        <h3>Daftar Peserta <span class="tournament-count">${teams.length}</span></h3>
        <div class="tournament-team-list">${teams.length ? teams.map(t=>'<div class="tournament-team-row"><div><strong>'+esc(t.teamName)+'</strong><small>'+esc(t.player1Name)+' & '+esc(t.player2Name)+'</small></div><span>'+esc(CATEGORIES.find(c=>c.id===t.category)?.label || t.category)+' · '+esc(t.registrationStatus || "PENDING")+'</span></div>').join("") : '<p class="tournament-muted">Belum ada tim terdaftar.</p>'}</div>
        ${admin ? `<div class="tournament-admin-tools"><h3>Admin Control</h3><p class="tournament-muted">Drawing dan scoring engine akan aktif setelah peserta diverifikasi dan drawing dikunci.</p><button class="tournament-secondary" id="tournamentReloadTeams">Refresh peserta</button></div>` : ''}
      </section>`;
    $("#tournamentRegisterForm",detail)?.addEventListener("submit",async e=>{
      e.preventDefault();
      const form=e.currentTarget, data=Object.fromEntries(new FormData(form));
      const feedback=$("#tournamentRegisterFeedback",detail);
      if(!auth.currentUser){ feedback.textContent="Silakan login terlebih dahulu."; return; }
      if(data.player1Name.trim().toLowerCase()===data.player2Name.trim().toLowerCase()){ feedback.textContent="Pemain 1 dan pemain 2 harus berbeda."; return; }
      try {
        const duplicate=teams.some(t=>t.category===data.category && [t.player1Uid,t.player2Uid].includes(auth.currentUser.uid));
        if(duplicate){ feedback.textContent="Akun ini sudah terdaftar pada kategori tersebut."; return; }
        await addDoc(collection(db,"tournamentTeams"),{
          tournamentId,category:data.category,teamName:data.teamName.trim(),
          player1Name:data.player1Name.trim(),player2Name:data.player2Name.trim(),
          player1Uid:auth.currentUser.uid,player2Uid:null,
          registrationStatus:"PENDING",createdBy:auth.currentUser.uid,
          createdAt:serverTimestamp(),updatedAt:serverTimestamp()
        });
        feedback.textContent="Pendaftaran terkirim dan menunggu verifikasi admin.";
        form.reset();
        await openTournament(tournamentId,profile,root);
      } catch(error){ console.error(error); feedback.textContent="Pendaftaran gagal. Periksa koneksi atau izin Firestore."; }
    });
    $("#tournamentReloadTeams",detail)?.addEventListener("click",()=>openTournament(tournamentId,profile,root));
  } catch(error){ console.error(error); detail.innerHTML='<div class="tournament-empty">Gagal memuat detail tournament.</div>'; }
}
