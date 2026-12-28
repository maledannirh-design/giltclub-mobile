import { auth, db } from "./firebase.js";
import { requestTransactionPin, validateTransactionPin } from "./pinTrx.js";
import {
  collection, doc, getDoc, getDocs, addDoc, query, where, setDoc, updateDoc, deleteDoc,
  serverTimestamp, runTransaction
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";


const CATEGORIES = [
  { id:"men_doubles", label:"Ganda Putra" },
  { id:"women_doubles", label:"Ganda Putri" },
  { id:"mixed_doubles", label:"Ganda Campuran" }
];
const $ = (selector, root=document) => root.querySelector(selector);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[c]));
const money = value => "Rp " + Number(value || 0).toLocaleString("id-ID");
const isAdmin = profile => ["ADMIN","SUPERCOACH"].includes(String(profile?.role || "").toUpperCase());
const categoryLabel = id => CATEGORIES.find(c=>c.id===id)?.label || id || "-";
const validBannerFile = value => {
  const file=String(value||"").trim();
  return !file || /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.(webp|png|jpe?g|avif)$/i.test(file) ? file : null;
};
const bannerPath = value => {
  const file=validBannerFile(value);
  return file ? "./assets/tournament/"+encodeURIComponent(file) : "";
};
function buildRoundRobin(teams){
  const list=[...teams];
  if(list.length<2)return [];
  if(list.length%2)list.push(null);
  const rounds=[],n=list.length;
  let rotation=[...list];
  for(let round=0;round<n-1;round++){
    const matches=[];
    for(let i=0;i<n/2;i++){
      const a=rotation[i],b=rotation[n-1-i];
      if(a&&b)matches.push([a,b]);
    }
    rounds.push(matches);
    rotation=[rotation[0],rotation[n-1],...rotation.slice(1,n-1)];
  }
  return rounds;
}
function calculateStandings(teams,matches){
  const table=teams.map(team=>({teamId:team.id,teamName:team.teamName||team.player1Name+" / "+team.player2Name,played:0,wins:0,losses:0,points:0,scoreFor:0,scoreAgainst:0,scoreDiff:0}));
  matches.filter(m=>m.status==="COMPLETED"&&m.winnerId).forEach(m=>{
    const a=table.find(t=>t.teamId===m.teamAId),b=table.find(t=>t.teamId===m.teamBId);
    if(!a||!b)return;
    a.played++;b.played++;
    const scorePairs=[...String(m.score||"").matchAll(/(\d+)\s*[-:]\s*(\d+)/g)];
    if(scorePairs.length){
      const scoreA=scorePairs.reduce((sum,pair)=>sum+Number(pair[1]),0);
      const scoreB=scorePairs.reduce((sum,pair)=>sum+Number(pair[2]),0);
      a.scoreFor+=scoreA;a.scoreAgainst+=scoreB;b.scoreFor+=scoreB;b.scoreAgainst+=scoreA;
    }
    if(m.winnerId===a.teamId){a.wins++;a.points+=3;b.losses++;}
    else if(m.winnerId===b.teamId){b.wins++;b.points+=3;a.losses++;}
  });
  table.forEach(row=>row.scoreDiff=row.scoreFor-row.scoreAgainst);
  return table.sort((a,b)=>b.points-a.points||b.wins-a.wins||b.scoreDiff-a.scoreDiff||b.scoreFor-a.scoreFor||a.teamName.localeCompare(b.teamName));
}
function getSingleSetScoreWinner(score,teamAId,teamBId){
  const match=String(score||"").trim().match(/^(\\d{1,2})\\s*[-:]\\s*(\\d{1,2})$/);
  if(!match)return null;
  const a=Number(match[1]),b=Number(match[2]);
  if(a===b)return null;
  return a>b?teamAId:teamBId;
}
const getEventStatus = event => { const today=new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Makassar"}); if(event.endDate && today>event.endDate)return {label:"Event Selesai",className:"is-finished",canRegister:false}; if(event.startDate && today>=event.startDate)return {label:"Sedang Berlangsung",className:"is-live",canRegister:false}; if(event.registrationOpen===false || event.status==="CLOSED")return {label:"Registration Closed",className:"is-closed",canRegister:false}; return {label:"Registration Open",className:"is-open",canRegister:true}; };
const tournamentReadCache = new Map();
const tournamentReadPending = new Map();
const TOURNAMENT_CACHE_TTL = 30000;
function cachedTournamentRead(key, loader) {
  const cached = tournamentReadCache.get(key);
  if (cached && Date.now() - cached.time < TOURNAMENT_CACHE_TTL) return Promise.resolve(cached.value);
  if (tournamentReadPending.has(key)) return tournamentReadPending.get(key);
  const request = loader().then(value => {
    tournamentReadCache.set(key, { value, time: Date.now() });
    return value;
  }).finally(() => tournamentReadPending.delete(key));
  tournamentReadPending.set(key, request);
  return request;
}
function invalidateTournamentCache(...keys) {
  keys.forEach(key => tournamentReadCache.delete(key));
}
const formatDate = value => {
  if(!value) return "-";
  const d=new Date(value+"T00:00:00");
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString("id-ID",{day:"numeric",month:"short",year:"numeric"});
};

async function getProfile(){
  if(!auth.currentUser) return null;
  const snap=await cachedTournamentRead("profile:"+auth.currentUser.uid,()=>getDoc(doc(db,"users",auth.currentUser.uid)));
  return snap.exists()?{uid:auth.currentUser.uid,...snap.data()}:null;
}

export async function renderTournament(){
  if(!document.querySelector('link[data-tournament-styles]')){
    const styleLink=document.createElement("link");
    styleLink.rel="stylesheet";
    styleLink.href="/app/tournament.css?v=bracket-layout-20261225";
    styleLink.dataset.tournamentStyles="true";
    document.head.appendChild(styleLink);
  }
  const root=document.getElementById("content");
  if(!root) return;
  root.innerHTML='<section class="tournament-shell"><div class="tournament-loading">Memuat tournament GMTC…</div></section>';
  try{
    const profile=await getProfile();
    const [snap,settingsSnap]=await Promise.all([cachedTournamentRead("list",()=>getDocs(collection(db,"tournaments"))),cachedTournamentRead("appearance",()=>getDoc(doc(db,"tournamentSettings","appearance")))]);
    const settings=settingsSnap.exists()?settingsSnap.data():{};
    const seriesBanner=bannerPath(settings.seriesBannerFile)||"";
    const events=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(a.startDate||"").localeCompare(b.startDate||""));
    root.innerHTML=`
      <section class="tournament-shell">
        <header class="tournament-hero ${seriesBanner?"has-image":""}">
          ${seriesBanner?'<img class="tournament-series-image" src="'+esc(seriesBanner)+'" alt="GMTC Tournament Series">':'<div class="tournament-hero-fallback"><span class="tournament-kicker">GMTC COMMUNITY</span><h1>TOURNAMENT SERIES</h1><p>EXCLUSIVE · COMMUNITY · COMPETITIVE</p></div>'}
        </header>
        ${isAdmin(profile)?'<section class="tournament-banner-settings"><button type="button" class="tournament-banner-settings-toggle" id="tournamentBannerSettingsToggle" aria-expanded="false">⚙ Ganti Banner</button><form id="tournamentBannerSettingsForm" class="tournament-form" hidden><label>Nama file banner universal<input name="seriesBannerFile" type="text" placeholder="series-banner.webp" value="'+esc(settings.seriesBannerFile||'')+'"></label><div class="tournament-banner-preview" id="tournamentSeriesPreview">'+(seriesBanner?'<img src="'+esc(seriesBanner)+'" alt="Preview banner">':'Preview banner akan tampil di sini.')+'</div><div class="tournament-banner-actions"><button type="submit" class="tournament-primary">Simpan Banner</button><button type="button" class="tournament-secondary" id="tournamentClearSeriesBanner">Hapus Banner</button></div><p class="tournament-feedback" id="tournamentBannerFeedback"></p></form></section>':''}
        <div class="tournament-heading-row">
          <div><span class="tournament-kicker">COMPETITION</span><h2>Upcoming Tournaments</h2></div>
          ${isAdmin(profile)?'<button class="tournament-primary" id="tournamentCreateToggle">+ Buat Tournament</button>':''}
        </div>
        <div id="tournamentCreatePanel" class="tournament-panel" hidden>
          <h3>Buat Tournament</h3>
          <form id="tournamentCreateForm" class="tournament-form">
            <label>Nama event<input name="name" required value="Internal Tournament GMTC" maxlength="100"></label>
            <div class="tournament-form-grid">
              <label>Tanggal mulai<input name="startDate" type="date" required value="2026-12-26"></label>
              <label>Tanggal selesai<input name="endDate" type="date" required value="2026-12-27"></label>
            </div>
            <label>Banner event (nama file di app/assets/tournament/)<input name="bannerFile" type="text" placeholder="event-december.webp (opsional)"></label><div class="tournament-banner-preview" id="tournamentEventPreview">Preview banner event akan tampil di sini.</div><label>Biaya pendaftaran per tim (2 pemain)<input name="registrationFee" type="number" min="0" step="1000" placeholder="Contoh: 100000" required></label>
            <div class="tournament-fee-note">Biaya ini akan dipotong satu kali dari G-WALLET per tim.</div>
            <label>Format awal<select name="format"><option value="round_robin">Round Robin</option><option value="groups_playoffs">Group Stage + Playoffs</option></select></label>
            <div class="tournament-form-grid">
              <label id="rrTeamCountWrap">Jumlah tim peserta<input name="plannedTeamCount" type="number" min="2" max="64" value="5"></label>
              <label id="groupCountWrap" hidden>Jumlah grup<input name="groupCount" type="number" min="2" max="8" value="2"></label>
              <label id="teamsPerGroupWrap" hidden>Tim per grup<input name="teamsPerGroup" type="number" min="2" max="16" value="3"></label>
            </div>
            <p class="tournament-muted" id="formatStructureHint">League Standing akan disiapkan untuk 5 tim.</p>
            <label>Deskripsi singkat<textarea name="description" rows="2" placeholder="Ringkasan tournament"></textarea></label><label>Notes / Informasi tambahan<textarea name="notes" rows="4" placeholder="Ketentuan, sistem pertandingan, perlengkapan, dan informasi penting lainnya."></textarea></label>
            <button class="tournament-primary" type="submit">Simpan Tournament</button>
            <p class="tournament-feedback" id="tournamentCreateFeedback" aria-live="polite"></p>
          </form>
        </div>
        <div class="tournament-event-list">
          ${events.length?events.map(event=>`
            <button type="button" class="tournament-event-card tournament-event-open" data-open-event="${esc(event.id)}">
              ${bannerPath(event.bannerFile)?'<img class="tournament-event-banner" src="'+esc(bannerPath(event.bannerFile))+'" alt="Tournament banner">':''}
              <div class="tournament-event-copy">
                <span class="tournament-status ${getEventStatus(event).className}">${esc(getEventStatus(event).label)}</span>
                <h3>${esc(event.name||"GMTC Tournament")}</h3>
                <p>🗓 ${esc(formatDate(event.startDate))} — ${esc(formatDate(event.endDate))}</p>
                ${event.description?`<p class="tournament-muted">${esc(event.description)}</p>`:""}
                <div class="tournament-card-meta"><span><small>FORMAT PLAY</small><strong>${esc(event.format==="groups_playoffs"?"Group Stage + Playoffs":"Round Robin")}</strong></span><span><small>BIAYA / TIM</small><strong>${money(event.registrationFee||0)}</strong></span></div>
                <div class="tournament-event-categories">${(event.categories||CATEGORIES.map(c=>c.id)).map(id=>'<span>'+esc(categoryLabel(id))+'</span>').join("")}</div>
              </div>
              <span class="tournament-event-arrow">Lihat Detail&nbsp; →</span>
            </button>`).join(""):'<div class="tournament-empty"><strong>Belum ada tournament.</strong><span>Tournament GMTC berikutnya akan ditampilkan di sini.</span></div>'}
        </div>
        <div id="tournamentDetail"></div>
      </section>`;
    $("#tournamentCreateToggle",root)?.addEventListener("click",()=>$("#tournamentCreatePanel",root).hidden=!$("#tournamentCreatePanel",root).hidden);
     const createForm=$("#tournamentCreateForm",root),formatInput=$('select[name="format"]',root);
     const rrWrap=$("#rrTeamCountWrap",root),gcWrap=$("#groupCountWrap",root),tpgWrap=$("#teamsPerGroupWrap",root),hint=$("#formatStructureHint",root);
     const refreshFormatFields=()=>{
       const grouped=formatInput.value==="groups_playoffs";
       rrWrap.hidden=grouped;gcWrap.hidden=!grouped;tpgWrap.hidden=!grouped;
       if(grouped){const total=(Number(createForm.elements.groupCount.value)||2)*(Number(createForm.elements.teamsPerGroup.value)||3);hint.textContent="Akan dibuat "+createForm.elements.groupCount.value+" grup × "+createForm.elements.teamsPerGroup.value+" tim = "+total+" slot peserta.";}
       else hint.textContent="League Standing akan disiapkan untuk "+createForm.elements.plannedTeamCount.value+" tim.";
     };
     formatInput.addEventListener("change",refreshFormatFields);
     ["plannedTeamCount","groupCount","teamsPerGroup"].forEach(n=>createForm.elements[n]?.addEventListener("input",refreshFormatFields));
     refreshFormatFields();
    const bannerSettingsForm=$("#tournamentBannerSettingsForm",root);
    $("#tournamentBannerSettingsToggle",root)?.addEventListener("click",e=>{bannerSettingsForm.hidden=!bannerSettingsForm.hidden;e.currentTarget.setAttribute("aria-expanded",String(!bannerSettingsForm.hidden));e.currentTarget.textContent=bannerSettingsForm.hidden?"⚙ Ganti Banner":"✕ Tutup Pengaturan Banner";});
    const preview=(input,target)=>{const url=bannerPath(input.value);target.innerHTML=url?'<img src="'+esc(url)+'" alt="Preview banner">':(input.value.trim()?"Nama file gambar tidak valid.":"Preview banner akan tampil di sini.");};
    const seriesInput=$('input[name="seriesBannerFile"]',root),seriesPreview=$("#tournamentSeriesPreview",root);
    seriesInput?.addEventListener("input",()=>preview(seriesInput,seriesPreview));
    bannerSettingsForm?.addEventListener("submit",async e=>{
      e.preventDefault();const value=seriesInput.value.trim(),feedback=$("#tournamentBannerFeedback",root);
      if(value&&!validBannerFile(value)){feedback.textContent="Gunakan nama file gambar yang valid (.webp, .png, .jpg).";return;}
      try{await setDoc(doc(db,"tournamentSettings","appearance"),{seriesBannerFile:value,updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid},{merge:true});invalidateTournamentCache("appearance");feedback.textContent="Banner Tournament Series berhasil disimpan.";setTimeout(()=>renderTournament(),400);}
      catch(error){console.error(error);feedback.textContent="Gagal menyimpan banner. Periksa izin Firestore.";}
    });
    $("#tournamentClearSeriesBanner",root)?.addEventListener("click",async()=>{
      try{await setDoc(doc(db,"tournamentSettings","appearance"),{seriesBannerFile:"",updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid},{merge:true});invalidateTournamentCache("appearance");await renderTournament();}
      catch(error){console.error(error);$("#tournamentBannerFeedback",root).textContent="Gagal menghapus banner.";}
    });
    const eventBannerInput=$('input[name="bannerFile"]',root),eventPreview=$("#tournamentEventPreview",root);
    eventBannerInput?.addEventListener("input",()=>preview(eventBannerInput,eventPreview));

    $("#tournamentCreateForm",root)?.addEventListener("submit",async e=>{
      e.preventDefault();
      const form=e.currentTarget,data=Object.fromEntries(new FormData(form)),feedback=$("#tournamentCreateFeedback",root);
      const fee=Number(data.registrationFee);
      if(data.endDate<data.startDate){feedback.textContent="Tanggal selesai tidak boleh sebelum tanggal mulai.";return;}
      if(!Number.isFinite(fee)||fee<0){feedback.textContent="Biaya pendaftaran tidak valid.";return;}
      if(data.bannerFile.trim()&&!validBannerFile(data.bannerFile)){feedback.textContent="Nama file banner tidak valid (.webp, .png, .jpg).";return;}
      try{
        const created=await addDoc(collection(db,"tournaments"),{
          name:data.name.trim(),description:data.description.trim(),notes:(data.notes||"").trim(),startDate:data.startDate,endDate:data.endDate,bannerFile:validBannerFile(data.bannerFile)||"",
          format:data.format,scoringMode:"admin",registrationFee:fee,
           plannedTeamCount:data.format==="groups_playoffs"?(Number(data.groupCount)||2)*(Number(data.teamsPerGroup)||3):(Number(data.plannedTeamCount)||5),
           groupCount:data.format==="groups_playoffs"?(Number(data.groupCount)||2):0,
           teamsPerGroup:data.format==="groups_playoffs"?(Number(data.teamsPerGroup)||3):(Number(data.plannedTeamCount)||5),
          categories:CATEGORIES.map(c=>c.id),registrationMode:"both",qualificationPerGroup:2,
          drawingMode:"manual",grandFinalMode:"single",status:"REGISTRATION_OPEN",registrationOpen:true,
          createdBy:auth.currentUser.uid,createdAt:serverTimestamp(),updatedAt:serverTimestamp()
        });
        invalidateTournamentCache("list");
        await renderTournament();
        const freshRoot=document.getElementById("content");
        await openTournament(created.id,profile,freshRoot);
      }catch(error){console.error(error);feedback.textContent="Gagal menyimpan tournament. Periksa izin Firestore.";}
    });
    root.querySelectorAll("[data-open-event]").forEach(button=>button.addEventListener("click",()=>openTournament(button.dataset.openEvent,profile,root)));
  }catch(error){
    console.error("Tournament load failed:",error);
    root.innerHTML='<section class="tournament-shell"><div class="tournament-empty">Tournament belum dapat dimuat. Silakan coba lagi.</div></section>';
  }
}

async function openTournament(tournamentId,profile,root){
  const detail=$("#tournamentDetail",root);
  const eventList=$(".tournament-event-list",root);
  if(!detail)return;
  if(eventList) eventList.hidden=true;
  detail.innerHTML='<div class="tournament-loading">Memuat detail tournament…</div>';
  try{
    const [eventSnap,teamSnap,matchSnap]=await Promise.all([
      cachedTournamentRead("event:"+tournamentId,()=>getDoc(doc(db,"tournaments",tournamentId))),
      cachedTournamentRead("teams:"+tournamentId,()=>getDocs(query(collection(db,"tournamentTeams"),where("tournamentId","==",tournamentId)))),
      cachedTournamentRead("matches:"+tournamentId,()=>getDocs(query(collection(db,"tournamentMatches"),where("tournamentId","==",tournamentId))))
    ]);
    if(!eventSnap.exists()){detail.innerHTML='<div class="tournament-empty">Tournament tidak ditemukan.</div>';return;}
    const event=eventSnap.data(),teams=teamSnap.docs.map(d=>({id:d.id,...d.data()})),matches=matchSnap.docs.map(d=>({id:d.id,...d.data()}));
    const admin=isAdmin(profile),fee=Number(event.registrationFee||0),feeReady=Number.isFinite(fee)&&fee>0;
    const eventStatus=getEventStatus(event);
    const confirmed=teams.filter(t=>t.registrationStatus==="CONFIRMED"||t.paymentStatus==="PAID");
    const schedule=matches.sort((a,b)=>(a.scheduledAt||"").localeCompare(b.scheduledAt||""));
    detail.innerHTML=`
      <section class="tournament-detail-card" id="tournamentDetailCard">
        <button type="button" class="tournament-back" id="tournamentBack">← Semua Tournament</button>
        ${bannerPath(event.bannerFile)?'<img class="tournament-detail-banner" src="'+esc(bannerPath(event.bannerFile))+'" alt="Tournament banner">':''}
        <div class="tournament-detail-heading"><span class="tournament-status ${eventStatus.className}">${esc(eventStatus.label)}</span><h2>${esc(event.name||"GMTC Tournament")}</h2><p class="tournament-muted">🗓 ${esc(event.startDate||"-")} — ${esc(event.endDate||"-")}</p></div>
        <div class="tournament-info-grid">
          <div><span>KATEGORI</span><strong>${(event.categories||CATEGORIES.map(c=>c.id)).map(categoryLabel).join(" · ")}</strong></div>
          <div><span>FORMAT</span><strong>${event.format==="groups_playoffs"?"Group Stage + Playoffs":"Round Robin"}</strong></div>
          <div><span>PESERTA</span><strong>${confirmed.length} tim terkonfirmasi</strong></div>
          <div><span>BIAYA / TIM</span><strong>${feeReady?money(fee):"Belum ditentukan"}</strong></div>
        </div>
        <section class="tournament-structure-board">
          ${event.format==="round_robin" ? '<div class="tournament-standing-group"><div class="tournament-standing-heading"><span>ROUND ROBIN</span><h3>League Standing</h3></div><div class="tournament-standing-scroll"><table class="tournament-standing-table"><thead><tr><th>#</th><th>Tim</th><th>P</th><th>W</th><th>L</th><th>DIFF</th><th>PTS</th></tr></thead><tbody>'+calculateStandings(confirmed,schedule.filter(m=>m.stage==="ROUND_ROBIN"||!m.stage)).map((row,i)=>'<tr><td>'+(i+1)+'</td><td class="tournament-standing-team">'+esc(row.teamName)+'</td><td>'+row.played+'</td><td>'+row.wins+'</td><td>'+row.losses+'</td><td>'+(row.scoreDiff>0?"+":"")+row.scoreDiff+'</td><td><strong>'+row.points+'</strong></td></tr>').join('')+'</tbody></table></div></div>' : '<div class="tournament-structure-groups">'+Array.from({length:Number(event.groupCount)||2},(_,g)=>{const groupName="Group "+String.fromCharCode(65+g);const groupMatches=schedule.filter(m=>m.groupName===groupName);const groupTeams=confirmed.filter(t=>groupMatches.some(m=>m.teamAId===t.id||m.teamBId===t.id));const rows=calculateStandings(groupTeams,groupMatches);return '<section class="tournament-standing-group"><div class="tournament-standing-heading"><span>GROUP STAGE</span><h3>'+groupName+'</h3></div><div class="tournament-standing-scroll"><table class="tournament-standing-table"><thead><tr><th>#</th><th>Tim</th><th>P</th><th>W</th><th>L</th><th>DIFF</th><th>PTS</th></tr></thead><tbody>'+rows.map((row,index)=>'<tr class="'+(index===rows.length-1?'is-bottom':index===2?'is-third':index<2?'is-top':'')+'"><td>'+(index+1)+'</td><td class="tournament-standing-team">'+esc(row.teamName)+'</td><td>'+row.played+'</td><td>'+row.wins+'</td><td>'+row.losses+'</td><td>'+(row.scoreDiff>0?"+":"")+row.scoreDiff+'</td><td><strong>'+row.points+'</strong></td></tr>').join('')+'</tbody></table></div></section>';}).join('')+'</div><section class="tournament-bracket-panel tournament-bracket-layout"><div class="tournament-bracket-header"><span class="tournament-kicker">PLAYOFF PATH</span><h3>Tournament Bracket</h3><p>Upper dan Lower Bracket bertemu di Grand Final.</p></div><div class="tournament-bracket-map"><div class="tournament-bracket-column bracket-left"><section class="bracket-zone bracket-upper-zone"><h5>UPPER BRACKET</h5><article class="tournament-bracket-match"><span class="tournament-bracket-round">Semifinal 1</span><div class="tournament-bracket-side"><span>Juara Group A</span><b>TBD</b></div><div class="tournament-bracket-side"><span>Runner-up Group B</span><b>TBD</b></div></article><article class="tournament-bracket-match"><span class="tournament-bracket-round">Semifinal 2</span><div class="tournament-bracket-side"><span>Juara Group B</span><b>TBD</b></div><div class="tournament-bracket-side"><span>Runner-up Group A</span><b>TBD</b></div></article></section><section class="bracket-zone bracket-lower-zone"><h5>LOWER BRACKET</h5><article class="tournament-bracket-match"><span class="tournament-bracket-round">Lower Round 1</span><div class="tournament-bracket-side"><span>Kalah Semifinal 1</span><b>TBD</b></div><div class="tournament-bracket-side"><span>Kalah Semifinal 2</span><b>TBD</b></div></article><article class="tournament-bracket-match"><span class="tournament-bracket-round">Lower Round 2</span><div class="tournament-bracket-side"><span>Juara 3 Group A</span><b>TBD</b></div><div class="tournament-bracket-side"><span>Juara 3 Group B</span><b>TBD</b></div></article></section></div><div class="tournament-bracket-column bracket-middle"><section class="bracket-zone bracket-upper-zone"><h5>FINAL UPPER BRACKET</h5><article class="tournament-bracket-match bracket-upper-final"><span class="tournament-bracket-round">Upper Final</span><div class="tournament-bracket-side"><span>Winner Semifinal 1</span><b>TBD</b></div><div class="tournament-bracket-side"><span>Winner Semifinal 2</span><b>TBD</b></div></article></section><section class="bracket-zone bracket-lower-zone"><h5>FINAL LOWER BRACKET</h5><article class="tournament-bracket-match bracket-lower-final"><span class="tournament-bracket-round">Lower Bracket Final</span><div class="tournament-bracket-side"><span>Winner Lower Round 1</span><b>TBD</b></div><div class="tournament-bracket-side"><span>Winner Lower Round 2</span><b>TBD</b></div></article></section></div><div class="tournament-bracket-column bracket-right"><section class="bracket-zone bracket-grand-zone"><h5>GRAND FINAL</h5><article class="tournament-bracket-match bracket-grand-final"><span class="tournament-bracket-round">Grand Final</span><div class="tournament-bracket-side"><span>Champion Upper Bracket</span><b>TBD</b></div><div class="tournament-bracket-side"><span>Champion Lower Bracket</span><b>TBD</b></div></article><div class="bracket-champion">CHAMPION GMTC</div></section></div></div></section>'}
        </section><div class="tournament-detail-section"><h3>Informasi Tournament</h3><p class="tournament-notes">${esc(event.notes||event.description||"Informasi tambahan belum tersedia.")}</p></div><div class="tournament-detail-section"><h3>Jadwal & Pertandingan</h3>
          ${event.format==="groups_playoffs"&&schedule.some(m=>m.stage==="PLAYOFF") ? '<section class="tournament-bracket-panel"><div class="tournament-bracket-header"><span class="tournament-kicker">KNOCKOUT STAGE</span><h3>Tournament Bracket</h3><p>Upper Bracket, Lower Bracket, hingga Grand Final.</p></div>'+[...new Set(schedule.filter(m=>m.stage==="PLAYOFF").map(m=>m.category))].map(category=>{const list=schedule.filter(m=>m.stage==="PLAYOFF"&&m.category===category);const renderCard=(m)=>'<article class="tournament-bracket-match '+(m.status==="COMPLETED"?"is-completed":"")+'"><span class="tournament-bracket-round">'+esc(m.round||"Playoff")+'</span><div class="tournament-bracket-side '+(m.winnerId===m.teamAId?"is-winner":"")+'"><span>'+esc(m.teamAName||"TBD")+'</span><b>'+(m.winnerId===m.teamAId?"WIN":m.score&&m.status==="COMPLETED"?esc(m.score):"—")+'</b></div><div class="tournament-bracket-side '+(m.winnerId===m.teamBId?"is-winner":"")+'"><span>'+esc(m.teamBName||"TBD")+'</span><b>'+(m.winnerId===m.teamBId?"WIN":"—")+'</b></div></article>';return '<div class="tournament-bracket-category"><h4>'+esc(categoryLabel(category))+'</h4><div class="tournament-bracket-columns"><section class="tournament-bracket-lane upper"><h5>UPPER BRACKET</h5><div class="tournament-bracket-stack">'+list.filter(m=>m.bracketSide==="UPPER"||String(m.round).startsWith("Semifinal")||m.round==="Upper Final").map(renderCard).join("")+'</div></section><section class="tournament-bracket-lane lower"><h5>LOWER BRACKET</h5><div class="tournament-bracket-stack">'+list.filter(m=>m.bracketSide==="LOWER"||m.round==="Lower Bracket Final").map(renderCard).join("")+'</div></section><section class="tournament-bracket-lane grand"><h5>GRAND FINAL</h5><div class="tournament-bracket-stack">'+list.filter(m=>m.bracketSide==="GRAND_FINAL"||m.round==="Grand Final").map(renderCard).join("")+'</div></section></div></div>';}).join("")+'</section>' : ""}
          ${schedule.length?schedule.map(m=>'<div class="tournament-match-row"><div><strong>'+esc(m.round||m.stage||"Match")+'</strong><small>'+esc(m.scheduledDate||"Jadwal belum ditentukan")+(m.scheduledTime?" · "+esc(m.scheduledTime):"")+'</small></div><span>'+esc(m.teamAName||"TBD")+' <b>vs</b> '+esc(m.teamBName||"TBD")+'</span><small>'+esc(m.status==="COMPLETED"?"Selesai · "+(m.score||""):"Belum dimainkan")+'</small>'+(admin?'<details class="tournament-score-editor"><summary>✎ Edit Skor & Jadwal</summary><form class="tournament-score-form" data-match-id="'+esc(m.id)+'"><input name="score" aria-label="Skor pertandingan" placeholder="Skor, contoh 4-2" value="'+esc(m.score||"")+'" required><input name="scheduledDate" type="date" aria-label="Tanggal pertandingan" value="'+esc(m.scheduledDate||"")+'"><input name="scheduledTime" type="time" aria-label="Jam pertandingan" value="'+esc(m.scheduledTime||"")+'"><button class="tournament-secondary" type="submit">Simpan Skor</button></form></details>':'')+'</div>').join(""):'<p class="tournament-muted">Drawing dan jadwal belum dibuat admin.</p>'}
        </div>
        <div class="tournament-detail-section tournament-participant-summary"><div><h3>Regu Peserta</h3><p class="tournament-muted">${confirmed.length} tim terkonfirmasi</p></div><button type="button" class="tournament-secondary" id="tournamentOpenTeams">Lihat Semua Regu →</button></div>
        <section class="tournament-teams-page" id="tournamentTeamsPage" hidden>
          <header class="tournament-teams-page-header"><button type="button" class="tournament-back" id="tournamentTeamsBack">← Kembali ke Tournament</button><h2>Regu Peserta</h2><p>${confirmed.length} tim terkonfirmasi</p></header>
          <div class="tournament-teams-scroll" id="tournamentTeamsList">
            ${confirmed.length?confirmed.map((t,index)=>'<div class="tournament-team-row tournament-participant-row"><div class="tournament-participant-main"><strong>'+(index+1)+'. '+esc(t.teamName||t.player1Name+" / "+t.player2Name)+'</strong><small>'+esc(t.player1Name)+' & '+esc(t.player2Name)+'</small><small>'+esc(categoryLabel(t.category))+'</small></div>'+(admin?'<div class="tournament-participant-actions"><button type="button" class="tournament-secondary tournament-edit-team" data-team-id="'+esc(t.id)+'">Edit</button><button type="button" class="tournament-secondary tournament-delete-team" data-team-id="'+esc(t.id)+'">Hapus</button></div><form class="tournament-team-edit-form" data-team-id="'+esc(t.id)+'" hidden><label>Nama tim<input name="teamName" maxlength="60" required value="'+esc(t.teamName||"")+'"></label><label>Nama pemain 1<input name="player1Name" maxlength="80" required value="'+esc(t.player1Name||"")+'"></label><label>Nama pemain 2<input name="player2Name" maxlength="80" required value="'+esc(t.player2Name||"")+'"></label><div class="tournament-participant-actions"><button type="submit" class="tournament-primary">Simpan</button><button type="button" class="tournament-secondary tournament-cancel-team-edit">Batal</button></div><p class="tournament-feedback" aria-live="polite"></p></form>':'')+'</div>').join(""):'<p class="tournament-muted">Belum ada regu yang terkonfirmasi.</p>'}
          </div>
        </section>
        ${!admin&&confirmed.some(t=>t.userId===auth.currentUser?.uid||t.payerId===auth.currentUser?.uid)
          ? '<div class="tournament-register-cta tournament-already-registered"><div><strong>Anda sudah daftar event ini</strong><p>Tim kamu sudah tercatat sebagai peserta terkonfirmasi.</p></div></div>'
          : `<div class="tournament-register-cta">
              <div><strong>${admin?"Daftarkan Peserta":"Siap ikut pertandingan?"}</strong><p>${feeReady?(admin?"Admin dapat mendaftarkan beberapa tim. Pembayaran dipotong dari G-WALLET akun admin yang login.":"Daftarkan tim berisi dua pemain. Biaya akan dipotong dari G-WALLET."):"Biaya pendaftaran belum ditentukan admin."}</p></div>
              <button type="button" class="tournament-primary" id="tournamentShowRegister" ${(!eventStatus.canRegister||!feeReady)?"disabled":""}>${admin?"Daftarkan Tim":"Daftar Tournament"}</button>
            </div>
            <div id="tournamentRegistrationPanel" class="tournament-registration-panel" hidden>
          <h3>Registrasi Tim</h3>
          <form id="tournamentRegisterForm" class="tournament-form">
            <label>Kategori pertandingan<select name="category" required>${(event.categories||CATEGORIES.map(c=>c.id)).map(id=>'<option value="'+esc(id)+'">'+esc(categoryLabel(id))+'</option>').join("")}</select></label>
            <label>Nama tim<input name="teamName" required maxlength="60" placeholder="Contoh: GMTC Smash"></label>
            <label>Nama pemain 1<input name="player1Name" required maxlength="80" placeholder="Nama lengkap pemain pertama"></label>
            <label>Nama pemain 2<input name="player2Name" required maxlength="80" placeholder="Nama lengkap pasangan"></label>
            <div class="tournament-payment-summary"><span>Biaya pendaftaran satu tim</span><strong>${money(fee)}</strong><small>Satu kali pembayaran untuk dua pemain.</small></div>
            <button type="submit" class="tournament-primary" ${(!event.registrationOpen||!feeReady)?"disabled":""}>Daftar & Bayar dari G-WALLET</button>
            <p class="tournament-feedback" id="tournamentRegisterFeedback" aria-live="polite"></p>
          </form>
        </div>`}
        ${admin ? `
          <div class="tournament-admin-tools">
            <h3>Admin Control</h3>
            <button type="button" class="tournament-secondary" id="tournamentGenerateDraw">${schedule.length?"↻ Regenerate Drawing & Jadwal":"Generate Drawing & Jadwal"}</button>
            ${event.format==="groups_playoffs" ? '<button type="button" class="tournament-secondary" id="tournamentEditGroupsToggle">✎ Edit Susunan Tim di Grup</button><form id="tournamentEditGroupsForm" class="tournament-form tournament-edit-groups-form" hidden><p class="tournament-muted">Atur grup setiap tim secara manual. Susunan berlaku per kategori.</p>'+[...new Set(confirmed.map(t=>t.category))].map(category=>'<fieldset class="tournament-group-assignment"><legend>'+esc(categoryLabel(category))+'</legend>'+confirmed.filter(t=>t.category===category).map(t=>{const current=schedule.find(m=>m.stage==="GROUP"&&m.category===category&&(m.teamAId===t.id||m.teamBId===t.id))?.groupName||t.groupName||"Group A";return '<label class="tournament-group-assignment-row"><span><strong>'+esc(t.teamName||t.player1Name+" / "+t.player2Name)+'</strong><small>'+esc(t.player1Name)+' & '+esc(t.player2Name)+'</small></span><select name="group_'+esc(t.id)+'"><option value="Group A" '+(current==="Group A"?"selected":"")+'>Group A</option><option value="Group B" '+(current==="Group B"?"selected":"")+'>Group B</option></select></label>';}).join("")+'</fieldset>').join("")+'<div class="tournament-participant-actions"><button type="submit" class="tournament-primary">Simpan Susunan Grup</button><button type="button" class="tournament-secondary" id="tournamentEditGroupsCancel">Batal</button></div><p class="tournament-feedback" id="tournamentEditGroupsFeedback" aria-live="polite"></p></form><button type="button" class="tournament-secondary" id="tournamentGeneratePlayoffs">Generate Playoffs / Final</button>' : ""}
            <p class="tournament-feedback" id="tournamentDrawFeedback"></p>
            <button type="button" class="tournament-secondary" id="tournamentEditToggle">✎ Edit Tournament</button>
            <form id="tournamentEditForm" class="tournament-form" hidden>
              <label>Nama tournament<input name="editName" required maxlength="100" value="${esc(event.name||"")}"></label>
              <div class="tournament-form-grid">
                <label>Tanggal mulai<input name="editStartDate" type="date" required value="${esc(event.startDate||"")}"></label>
                <label>Tanggal selesai<input name="editEndDate" type="date" required value="${esc(event.endDate||"")}"></label>
              </div>
              <fieldset class="tournament-category-picker"><legend>Kategori pertandingan</legend>
                ${CATEGORIES.map(c=>'<label><input type="checkbox" name="editCategories" value="'+c.id+'" '+((event.categories||CATEGORIES.map(x=>x.id)).includes(c.id)?'checked':'')+'> '+c.label+'</label>').join("")}
              </fieldset>
              <label>Format pertandingan<select name="editFormat">
                <option value="round_robin" ${event.format==="round_robin"?"selected":""}>Round Robin</option>
                <option value="groups_playoffs" ${event.format==="groups_playoffs"?"selected":""}>Group Stage + Playoffs</option>
              </select></label>
              <label>Biaya pendaftaran per tim (Rp)<input name="editRegistrationFee" type="number" min="0" step="1000" required value="${fee}"></label><div class="tournament-form-grid" id="tournamentEditStructureFields">
                <label id="editRrTeamCountWrap">Jumlah tim peserta<input name="editPlannedTeamCount" type="number" min="2" max="64" value="${Number(event.plannedTeamCount)||5}"></label>
                <label id="editGroupCountWrap" hidden>Jumlah grup<input name="editGroupCount" type="number" min="2" max="8" value="${Number(event.groupCount)||2}"></label>
                <label id="editTeamsPerGroupWrap" hidden>Tim per grup<input name="editTeamsPerGroup" type="number" min="2" max="16" value="${Number(event.teamsPerGroup)||3}"></label>
              </div>
              <p class="tournament-muted">Perubahan jumlah slot setelah drawing dibuat memerlukan regenerate jadwal.</p>
              <label>Deskripsi singkat<textarea name="editDescription" rows="2">${esc(event.description||"")}</textarea></label>
              <label>Notes / Informasi tambahan<textarea name="editNotes" rows="4" placeholder="Ketentuan dan informasi untuk peserta">${esc(event.notes||"")}</textarea></label>
              <label>Banner event (nama file)<input name="editBannerFile" type="text" value="${esc(event.bannerFile||"")}" placeholder="event-banner.webp"></label>
              <div class="tournament-banner-preview" id="tournamentEditBannerPreview">${bannerPath(event.bannerFile)?'<img src="'+esc(bannerPath(event.bannerFile))+'" alt="Preview banner">':"Belum ada banner khusus event."}</div>
              <div class="tournament-banner-actions"><button type="submit" class="tournament-primary">Simpan Perubahan</button><button type="button" class="tournament-secondary" id="tournamentRemoveEventBanner">Hapus Banner</button></div>
              <p class="tournament-feedback" id="tournamentEditBannerFeedback"></p>
            </form>
          </div>` : ""}
      </section>`;
    $("#tournamentBack",detail)?.addEventListener("click",()=>{detail.innerHTML="";if(eventList)eventList.hidden=false;});
    $("#tournamentOpenTeams",detail)?.addEventListener("click",()=>{
      const card=$("#tournamentDetailCard",detail),page=$("#tournamentTeamsPage",detail);
      if(!card||!page)return;
      Array.from(card.children).forEach(child=>{if(child!==page)child.hidden=true;});
      page.hidden=false;
      page.scrollIntoView({behavior:"smooth",block:"start"});
    });
    $("#tournamentTeamsBack",detail)?.addEventListener("click",()=>{
      const card=$("#tournamentDetailCard",detail),page=$("#tournamentTeamsPage",detail);
      if(!card||!page)return;
      page.hidden=true;
      Array.from(card.children).forEach(child=>{if(child!==page)child.hidden=false;});
      card.scrollIntoView({behavior:"smooth",block:"start"});
    });
    detail.querySelectorAll(".tournament-edit-team").forEach(button=>button.addEventListener("click",()=>{
      const form=detail.querySelector('.tournament-team-edit-form[data-team-id="'+button.dataset.teamId+'"]');
      if(form)form.hidden=!form.hidden;
    }));
    detail.querySelectorAll(".tournament-cancel-team-edit").forEach(button=>button.addEventListener("click",()=>{
      const form=button.closest(".tournament-team-edit-form");
      if(form)form.hidden=true;
    }));
    detail.querySelectorAll(".tournament-team-edit-form").forEach(form=>form.addEventListener("submit",async e=>{
      e.preventDefault();
      const team=confirmed.find(t=>t.id===form.dataset.teamId);
      if(!team)return;
      const data=Object.fromEntries(new FormData(form));
      const teamName=String(data.teamName||"").trim();
      const player1Name=String(data.player1Name||"").trim();
      const player2Name=String(data.player2Name||"").trim();
      const feedback=form.querySelector(".tournament-feedback");
      const submit=form.querySelector('button[type="submit"]');
      if(!teamName||!player1Name||!player2Name){feedback.textContent="Nama tim dan kedua pemain wajib diisi.";return;}
      if(player1Name.toLowerCase()===player2Name.toLowerCase()){feedback.textContent="Nama kedua pemain tidak boleh sama.";return;}
      submit.disabled=true;
      try{
        await updateDoc(doc(db,"tournamentTeams",team.id),{teamName,player1Name,player2Name,updatedAt:serverTimestamp(),updatedBy:auth.currentUser?.uid||null});
        const relatedMatches=matches.filter(m=>m.teamAId===team.id||m.teamBId===team.id);
        for(const match of relatedMatches){
          const changes={};
          if(match.teamAId===team.id)changes.teamAName=teamName;
          if(match.teamBId===team.id)changes.teamBName=teamName;
          if(Object.keys(changes).length)await updateDoc(doc(db,"tournamentMatches",match.id),{...changes,updatedAt:serverTimestamp(),updatedBy:auth.currentUser?.uid||null});
        }
        invalidateTournamentCache("teams:"+tournamentId,"matches:"+tournamentId);
        await openTournament(tournamentId,profile,root);
      }catch(error){
        console.error("Update participant failed:",error);
        feedback.textContent="Gagal memperbarui peserta. Periksa Firestore Rules.";
        submit.disabled=false;
      }
    }));
    detail.querySelectorAll(".tournament-delete-team").forEach(button=>button.addEventListener("click",async()=>{
      const team=confirmed.find(t=>t.id===button.dataset.teamId);
      if(!team)return;
      const teamLabel=team.teamName||team.player1Name+" / "+team.player2Name;
      if(!confirm("Hapus tim "+teamLabel+" dari tournament? Biaya yang sudah dibayar tidak otomatis dikembalikan. Jadwal pertandingan tim ini juga akan dihapus."))return;
      button.disabled=true;
      try{
        const relatedMatches=matches.filter(m=>m.teamAId===team.id||m.teamBId===team.id);
        for(const match of relatedMatches)await deleteDoc(doc(db,"tournamentMatches",match.id));
        const guardId=team.payerId===team.userId?"admin_"+team.id:tournamentId+"_"+team.userId+"_"+team.category;
        await deleteDoc(doc(db,"tournamentRegistrationGuards",guardId));
        await deleteDoc(doc(db,"tournamentTeams",team.id));
        invalidateTournamentCache("teams:"+tournamentId,"matches:"+tournamentId);
        await openTournament(tournamentId,profile,root);
      }catch(error){console.error(error);alert("Gagal menghapus tim. Periksa Firestore Rules.");button.disabled=false;}
    }));
    $("#tournamentEditGroupsToggle",detail)?.addEventListener("click",()=>{
      const form=$("#tournamentEditGroupsForm",detail);
      if(form)form.hidden=!form.hidden;
    });
    $("#tournamentEditGroupsCancel",detail)?.addEventListener("click",()=>{
      const form=$("#tournamentEditGroupsForm",detail);
      if(form)form.hidden=true;
    });
    $("#tournamentEditGroupsForm",detail)?.addEventListener("submit",async e=>{
      e.preventDefault();
      const form=e.currentTarget,feedback=$("#tournamentEditGroupsFeedback",detail),submit=form.querySelector('button[type="submit"]');
      const assignments=new Map();
      confirmed.forEach(team=>{
        const group=form.elements["group_"+team.id]?.value||"Group A";
        if(!assignments.has(team.category))assignments.set(team.category,{"Group A":[],"Group B":[]});
        assignments.get(team.category)[group].push(team);
      });
      for(const [category,groups] of assignments){
        if(groups["Group A"].length<2||groups["Group B"].length<2){
          feedback.textContent=categoryLabel(category)+": setiap grup minimal harus berisi 2 tim.";
          return;
        }
      }
      if(!confirm("Menyimpan susunan grup akan membuat ulang jadwal Group Stage dan menghapus skor/jadwal pertandingan yang sudah ada, termasuk playoff. Lanjutkan?"))return;
      submit.disabled=true;feedback.textContent="Menyimpan susunan dan membuat ulang jadwal grup…";
      try{
        const oldMatches=matches.filter(m=>m.stage==="GROUP"||m.stage==="PLAYOFF");
        for(const match of oldMatches)await deleteDoc(doc(db,"tournamentMatches",match.id));
        const newMatches=[];
        for(const [category,groups] of assignments){
          for(const groupName of ["Group A","Group B"]){
            const group=groups[groupName];
            buildRoundRobin(group).forEach((pairs,ri)=>pairs.forEach((pair,mi)=>newMatches.push({
              tournamentId,category,stage:"GROUP",groupName,
              round:"Round "+(ri+1)+" · Match "+(mi+1),
              teamAId:pair[0].id,teamBId:pair[1].id,
              teamAName:pair[0].teamName||pair[0].player1Name+" / "+pair[0].player2Name,
              teamBName:pair[1].teamName||pair[1].player1Name+" / "+pair[1].player2Name,
              status:"SCHEDULED",score:"",winnerId:"",scheduledDate:"",scheduledTime:"",
              createdAt:serverTimestamp(),createdBy:auth.currentUser.uid
            })));
          }
        }
        await Promise.all(confirmed.map(team=>{
          const groupName=form.elements["group_"+team.id]?.value||"Group A";
          return updateDoc(doc(db,"tournamentTeams",team.id),{groupName,updatedAt:serverTimestamp(),updatedBy:auth.currentUser?.uid||null});
        }));
        for(const match of newMatches)await addDoc(collection(db,"tournamentMatches"),match);
        invalidateTournamentCache("teams:"+tournamentId,"matches:"+tournamentId);
        await openTournament(tournamentId,profile,root);
      }catch(error){
        console.error("Save group arrangement failed:",error);
        feedback.textContent="Gagal menyimpan susunan grup. Periksa Firestore Rules.";
        submit.disabled=false;
      }
    });
    $("#tournamentGenerateDraw",detail)?.addEventListener("click",async()=>{
      const feedback=$("#tournamentDrawFeedback",detail),button=$("#tournamentGenerateDraw",detail);
      if(!confirmed.length){feedback.textContent="Belum ada regu terkonfirmasi.";return;}
      if(schedule.length&&!confirm("Drawing baru akan menimpa jadwal dan skor yang sudah ada. Lanjutkan?"))return;
      button.disabled=true;feedback.textContent="Menyusun drawing…";
      try{
        const created=[];
        for(const category of (event.categories||CATEGORIES.map(c=>c.id))){
          const categoryTeams=confirmed.filter(t=>t.category===category);
          if(categoryTeams.length<2)continue;
          if(event.format==="groups_playoffs"&&categoryTeams.length<4)throw new Error(categoryLabel(category)+": minimal 4 tim untuk Group Stage + Playoffs.");
          let groups=[];
          if(event.format==="groups_playoffs"){
            groups=Array.from({length:Number(event.groupCount)||2},()=>[]);const shuffled=[...categoryTeams];for(let i=shuffled.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];}shuffled.forEach((team,index)=>groups[index%groups.length].push(team));
          }else groups=[categoryTeams];
          for(let gi=0;gi<groups.length;gi++){
            const group=groups[gi],rounds=buildRoundRobin(group);
            rounds.forEach((pairs,ri)=>pairs.forEach(([a,b],mi)=>created.push({
              tournamentId,category,stage:event.format==="groups_playoffs"?"GROUP":"ROUND_ROBIN",
              groupName:event.format==="groups_playoffs"?"Group "+String.fromCharCode(65+gi):"",
              round:"Round "+(ri+1)+" · Match "+(mi+1),teamAId:a.id,teamBId:b.id,
              teamAName:a.teamName||a.player1Name+" / "+a.player2Name,
              teamBName:b.teamName||b.player1Name+" / "+b.player2Name,
              status:"SCHEDULED",score:"",winnerId:"",scheduledDate:"",scheduledTime:"",
              createdAt:serverTimestamp(),createdBy:auth.currentUser.uid
            })));
          }
        }
        if(!created.length)throw new Error("Minimal dua tim terkonfirmasi dalam satu kategori diperlukan.");
        if(schedule.length){for(const existing of schedule)await deleteDoc(doc(db,"tournamentMatches",existing.id));}
        for(const match of created)await addDoc(collection(db,"tournamentMatches"),match);
        invalidateTournamentCache("matches:"+tournamentId);
        await updateDoc(doc(db,"tournaments",tournamentId),{drawGenerated:true,drawGeneratedAt:serverTimestamp(),drawGeneratedBy:auth.currentUser.uid});
        feedback.textContent=created.length+" pertandingan berhasil dibuat.";
        setTimeout(()=>openTournament(tournamentId,profile,root),500);
      }catch(error){console.error(error);feedback.textContent=error.message||"Gagal membuat drawing.";}
      finally{button.disabled=false;}
    });
    $("#tournamentGeneratePlayoffs",detail)?.addEventListener("click",async()=>{
      const feedback=$("#tournamentDrawFeedback",detail),button=$("#tournamentGeneratePlayoffs",detail);
      const groupMatches=schedule.filter(m=>m.stage==="GROUP");
      if(!groupMatches.length){feedback.textContent="Buat drawing Group Stage terlebih dahulu.";return;}
      if(groupMatches.some(m=>m.status!=="COMPLETED"||!m.winnerId)){feedback.textContent="Selesaikan seluruh pertandingan grup dan input pemenang terlebih dahulu.";return;}
      const existingPlayoffs=schedule.filter(m=>m.stage==="PLAYOFF");
      try{
        let next=[];
        if(!existingPlayoffs.length){
          const categories=[...new Set(groupMatches.map(m=>m.category))];
          for(const category of categories){
            const categoryGroups=[...new Set(groupMatches.filter(m=>m.category===category).map(m=>m.groupName))];
            if(categoryGroups.length!==2)throw new Error("Playoff membutuhkan tepat dua grup per kategori.");
            const topA=calculateStandings(confirmed.filter(t=>groupMatches.some(m=>m.category===category&&m.groupName===categoryGroups[0]&&(m.teamAId===t.id||m.teamBId===t.id))),groupMatches.filter(m=>m.category===category&&m.groupName===categoryGroups[0])).slice(0,2);
            const topB=calculateStandings(confirmed.filter(t=>groupMatches.some(m=>m.category===category&&m.groupName===categoryGroups[1]&&(m.teamAId===t.id||m.teamBId===t.id))),groupMatches.filter(m=>m.category===category&&m.groupName===categoryGroups[1])).slice(0,2);
            if(topA.length<2||topB.length<2)throw new Error("Setiap grup harus memiliki minimal dua tim.");
            [[topA[0],topB[1]],[topB[0],topA[1]]].forEach((pair,index)=>next.push({tournamentId,category,stage:"PLAYOFF",bracketSide:"UPPER",round:"Semifinal "+(index+1),teamAId:pair[0].teamId,teamBId:pair[1].teamId,teamAName:pair[0].teamName,teamBName:pair[1].teamName,status:"SCHEDULED",score:"",winnerId:"",scheduledDate:"",scheduledTime:"",createdAt:serverTimestamp(),createdBy:auth.currentUser.uid})); if(topA[2]&&topB[2])next.push({tournamentId,category,stage:"PLAYOFF",bracketSide:"LOWER",round:"Lower Bracket Final",teamAId:topA[2].teamId,teamBId:topB[2].teamId,teamAName:topA[2].teamName,teamBName:topB[2].teamName,status:"SCHEDULED",score:"",winnerId:"",scheduledDate:"",scheduledTime:"",createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});
          }
        }else{
          const categories=[...new Set(existingPlayoffs.map(m=>m.category))];
          categories.forEach(category=>{
            const list=existingPlayoffs.filter(m=>m.category===category);
            const semis=list.filter(m=>String(m.round).startsWith("Semifinal"));
            const lower=list.find(m=>m.bracketSide==="LOWER"||m.round==="Lower Bracket Final");
            const upperFinal=list.find(m=>m.bracketSide==="UPPER_FINAL"||m.round==="Upper Final");
            const grandFinal=list.find(m=>m.bracketSide==="GRAND_FINAL"||m.round==="Grand Final");
            if(!upperFinal){
              if(semis.length!==2||semis.some(m=>m.status!=="COMPLETED"||!m.winnerId)){feedback.textContent="Selesaikan dua semifinal Upper Bracket terlebih dahulu.";return;}
              const winners=semis.map(m=>({teamId:m.winnerId,teamName:m.winnerId===m.teamAId?m.teamAName:m.teamBName}));
              next.push({tournamentId,category,stage:"PLAYOFF",bracketSide:"UPPER_FINAL",round:"Upper Final",teamAId:winners[0].teamId,teamBId:winners[1].teamId,teamAName:winners[0].teamName,teamBName:winners[1].teamName,status:"SCHEDULED",score:"",winnerId:"",scheduledDate:"",scheduledTime:"",createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});
            }else if(!grandFinal){
              if(upperFinal.status!=="COMPLETED"||!upperFinal.winnerId||!lower||lower.status!=="COMPLETED"||!lower.winnerId){feedback.textContent="Selesaikan Upper Final dan Lower Bracket Final terlebih dahulu.";return;}
              const uw={teamId:upperFinal.winnerId,teamName:upperFinal.winnerId===upperFinal.teamAId?upperFinal.teamAName:upperFinal.teamBName};
              const lw={teamId:lower.winnerId,teamName:lower.winnerId===lower.teamAId?lower.teamAName:lower.teamBName};
              next.push({tournamentId,category,stage:"PLAYOFF",bracketSide:"GRAND_FINAL",round:"Grand Final",teamAId:uw.teamId,teamBId:lw.teamId,teamAName:uw.teamName,teamBName:lw.teamName,status:"SCHEDULED",score:"",winnerId:"",scheduledDate:"",scheduledTime:"",createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});
            }else{feedback.textContent="Grand Final sudah dibuat.";return;}
          });
        }
        if(!next.length)throw new Error("Tidak ada pertandingan playoff yang dapat dibuat.");
        for(const match of next)await addDoc(collection(db,"tournamentMatches"),match);
        invalidateTournamentCache("matches:"+tournamentId);
        feedback.textContent=next.length+" pertandingan playoff berhasil dibuat.";
        setTimeout(()=>openTournament(tournamentId,profile,root),500);
      }catch(error){console.error(error);feedback.textContent=error.message||"Gagal membuat playoff.";}
    });
    detail.querySelectorAll(".tournament-score-form").forEach(form=>form.addEventListener("submit",async e=>{
      e.preventDefault();const data=Object.fromEntries(new FormData(form));
      const score=String(data.score||"").trim();
      const parsed=score.match(/^(\\d{1,2})\\s*[-:]\\s*(\\d{1,2})$/);
      if(!parsed){alert("Masukkan satu set saja, contoh 6-4 atau 4-2. Jangan masukkan beberapa set.");return;}
      const scoreA=Number(parsed[1]),scoreB=Number(parsed[2]);
      if(scoreA===scoreB){alert("Skor satu set tidak boleh seri. Periksa hasil pertandingan.");return;}
      const winnerId=scoreA>scoreB?form.querySelector('input[name="score"]').dataset.teamAId:form.querySelector('input[name="score"]').dataset.teamBId;
      const matchId=form.dataset.matchId;
      const match=schedule.find(item=>item.id===matchId);
      if(!match?.teamAId||!match?.teamBId){alert("Data pasangan pertandingan belum lengkap.");return;}
      const resolvedWinnerId=scoreA>scoreB?match.teamAId:match.teamBId;
      const submit=form.querySelector("button");submit.disabled=true;
      try{await updateDoc(doc(db,"tournamentMatches",matchId),{score,winnerId:resolvedWinnerId,status:"COMPLETED",scheduledDate:data.scheduledDate||"",scheduledTime:data.scheduledTime||"",completedAt:serverTimestamp(),updatedBy:auth.currentUser.uid});invalidateTournamentCache("matches:"+tournamentId);await openTournament(tournamentId,profile,root);}
      catch(error){console.error(error);alert("Gagal menyimpan skor. Periksa Firestore Rules.");submit.disabled=false;}
    }));
    const editForm=$("#tournamentEditForm",detail),editInput=$('input[name="editBannerFile"]',detail),editPreview=$("#tournamentEditBannerPreview",detail),editFeedback=$("#tournamentEditBannerFeedback",detail);
    $("#tournamentEditToggle",detail)?.addEventListener("click",()=>{editForm.hidden=!editForm.hidden;});
    const editFormatInput=$('select[name="editFormat"]',detail);
    const editRrWrap=$("#editRrTeamCountWrap",detail),editGroupWrap=$("#editGroupCountWrap",detail),editPerGroupWrap=$("#editTeamsPerGroupWrap",detail);
    const refreshEditStructure=()=>{
      const grouped=editFormatInput?.value==="groups_playoffs";
      if(editRrWrap) editRrWrap.hidden=grouped;
      if(editGroupWrap) editGroupWrap.hidden=!grouped;
      if(editPerGroupWrap) editPerGroupWrap.hidden=!grouped;
    };
    editFormatInput?.addEventListener("change",refreshEditStructure);
    refreshEditStructure();
    editInput?.addEventListener("input",()=>{
      const url=bannerPath(editInput.value);
      if(editPreview) editPreview.innerHTML=url?'<img src="'+esc(url)+'" alt="Preview banner">':(editInput.value.trim()?"Nama file gambar tidak valid.":"Belum ada banner khusus event.");
    });
    editForm?.addEventListener("submit",async e=>{
      e.preventDefault();const data=Object.fromEntries(new FormData(editForm));
      const categories=Array.from(editForm.querySelectorAll('input[name="editCategories"]:checked')).map(input=>input.value);
      const value=String(data.editBannerFile||"").trim(),feeValue=Number(data.editRegistrationFee);
      if(!String(data.editName||"").trim()){editFeedback.textContent="Nama tournament wajib diisi.";return;}
      if(data.editEndDate<data.editStartDate){editFeedback.textContent="Tanggal selesai tidak boleh sebelum tanggal mulai.";return;}
      if(!categories.length){editFeedback.textContent="Pilih minimal satu kategori pertandingan.";return;}
      if(!Number.isFinite(feeValue)||feeValue<0){editFeedback.textContent="Biaya pendaftaran tidak valid.";return;}
      if(value&&!validBannerFile(value)){editFeedback.textContent="Gunakan nama file gambar yang valid (.webp, .png, .jpg).";return;}
      try{await updateDoc(doc(db,"tournaments",tournamentId),{name:String(data.editName).trim(),startDate:data.editStartDate,endDate:data.editEndDate,categories,format:data.editFormat==="groups_playoffs"?"groups_playoffs":"round_robin",plannedTeamCount:data.editFormat==="groups_playoffs"?(Number(data.editGroupCount)||2)*(Number(data.editTeamsPerGroup)||3):(Number(data.editPlannedTeamCount)||5),groupCount:data.editFormat==="groups_playoffs"?(Number(data.editGroupCount)||2):0,teamsPerGroup:data.editFormat==="groups_playoffs"?(Number(data.editTeamsPerGroup)||3):(Number(data.editPlannedTeamCount)||5),registrationFee:feeValue,description:String(data.editDescription||"").trim(),notes:String(data.editNotes||"").trim(),bannerFile:value,updatedAt:serverTimestamp(),updatedBy:auth.currentUser?.uid||null});invalidateTournamentCache("event:"+tournamentId,"list");editFeedback.textContent="Tournament berhasil diperbarui.";setTimeout(()=>openTournament(tournamentId,profile,root),450);}
      catch(error){console.error(error);editFeedback.textContent="Gagal menyimpan perubahan tournament. Periksa izin Firestore.";}
    });
    $("#tournamentRemoveEventBanner",detail)?.addEventListener("click",async()=>{try{await updateDoc(doc(db,"tournaments",tournamentId),{bannerFile:"",updatedAt:serverTimestamp()});invalidateTournamentCache("event:"+tournamentId,"list");editInput.value="";editPreview.textContent="Belum ada banner khusus event.";editFeedback.textContent="Banner event dihapus.";}catch(error){console.error(error);editFeedback.textContent="Gagal menghapus banner event.";}});

    $("#tournamentShowRegister",detail)?.addEventListener("click",()=>{
      if(!auth.currentUser){alert("Silakan login terlebih dahulu.");return;}
      const panel=$("#tournamentRegistrationPanel",detail);panel.hidden=!panel.hidden;
      if(!panel.hidden)panel.scrollIntoView({behavior:"smooth",block:"start"});
    });
    $("#tournamentRegisterForm",detail)?.addEventListener("submit",async e=>{
      e.preventDefault();
      const form=e.currentTarget,feedback=$("#tournamentRegisterFeedback",detail);
      const submit=form.querySelector('button[type="submit"]');
      if(!auth.currentUser){feedback.textContent="Silakan login terlebih dahulu.";return;}
      const data=Object.fromEntries(new FormData(form));
      const player1Name=String(data.player1Name||"").trim();
      const player2Name=String(data.player2Name||"").trim();
      const teamName=String(data.teamName||"").trim();
      if(!teamName||!player1Name||!player2Name){feedback.textContent="Lengkapi nama tim dan kedua pemain.";return;}
      if(player1Name.toLowerCase()===player2Name.toLowerCase()){feedback.textContent="Nama pemain 1 dan pemain 2 tidak boleh sama.";return;}
      submit.disabled=true;submit.textContent="Memproses pembayaran…";
      try{
        const pin=await requestTransactionPin();
        if(!pin){submit.disabled=false;submit.textContent="Daftar & Bayar dari G-WALLET";return;}
        const pinCheck=await validateTransactionPin(auth.currentUser.uid,pin);
        if(!pinCheck.valid)throw new Error(pinCheck.reason||"PIN transaksi tidak valid.");
        const userId=auth.currentUser.uid;
        const userRef=doc(db,"users",userId);
        const eventRef=doc(db,"tournaments",tournamentId);
        const teamRef=doc(collection(db,"tournamentTeams"));
        const guardRef=doc(db,"tournamentRegistrationGuards",admin?"admin_"+teamRef.id:tournamentId+"_"+userId+"_"+data.category);
        const mutationRef=doc(collection(db,"walletMutations"));
        await runTransaction(db,async transaction=>{
          const [userSnap,currentEventSnap,guardSnap]=await Promise.all([
            transaction.get(userRef),transaction.get(eventRef),transaction.get(guardRef)
          ]);
          if(!userSnap.exists())throw new Error("Data user tidak ditemukan.");
          if(!currentEventSnap.exists())throw new Error("Tournament tidak ditemukan.");
          const currentEvent=currentEventSnap.data();
          if(!getEventStatus(currentEvent).canRegister)throw new Error("Pendaftaran tournament sudah ditutup atau event sudah dimulai.");
          const allowedCategories=currentEvent.categories||CATEGORIES.map(c=>c.id);
          if(!allowedCategories.includes(data.category))throw new Error("Kategori pertandingan sudah tidak tersedia.");
          if(!admin&&guardSnap.exists())throw new Error("Kamu sudah mendaftarkan tim untuk kategori ini.");
          const currentFee=Number(currentEvent.registrationFee||0);
          if(!Number.isFinite(currentFee)||currentFee<=0)throw new Error("Biaya pendaftaran belum valid.");
          const userData=userSnap.data();
          const currentBalance=Number(userData.walletBalance||0);
          if(currentBalance<currentFee)throw new Error("Saldo G-WALLET tidak mencukupi. Silakan top up terlebih dahulu.");
          const newBalance=currentBalance-currentFee;
          transaction.update(userRef,{walletBalance:newBalance,totalPayment:Number(userData.totalPayment||0)+currentFee});
          transaction.set(guardRef,{userId,tournamentId,category:data.category,teamId:teamRef.id,status:"PAID",createdAt:serverTimestamp()});
          transaction.set(teamRef,{
            tournamentId,userId,payerId:userId,category:data.category,teamName,
            player1Name,player2Name,registrationStatus:"CONFIRMED",paymentStatus:"PAID",
            registrationFee:currentFee,createdAt:serverTimestamp(),updatedAt:serverTimestamp()
          });
          transaction.set(mutationRef,{
            userId,asset:"RUPIAH",mutationType:"TOURNAMENT_PAYMENT",amount:-currentFee,
            balanceAfter:newBalance,referenceId:teamRef.id,
            description:"Pembayaran pendaftaran tournament: "+String(currentEvent.name||"GMTC Tournament"),
            createdAt:serverTimestamp(),createdBy:userId,status:"success"
          });
        });
        invalidateTournamentCache("teams:"+tournamentId,"profile:"+userId);
        feedback.textContent="Registrasi berhasil. Biaya telah dipotong dari G-WALLET kamu.";
        setTimeout(()=>openTournament(tournamentId,profile,root),650);
      }catch(error){
        console.error("Tournament registration/payment failed:",error);
        feedback.textContent=error.message||"Registrasi gagal. Silakan coba lagi.";
        submit.disabled=false;submit.textContent="Daftar & Bayar dari G-WALLET";
      }
    });
  }catch(error){console.error("Tournament detail failed:",error);detail.innerHTML='<button type="button" class="tournament-back" id="tournamentDetailErrorBack">← Semua Tournament</button><div class="tournament-empty">Detail tournament gagal dimuat. Silakan coba lagi.</div>';$("#tournamentDetailErrorBack",detail)?.addEventListener("click",()=>{detail.innerHTML="";if(eventList)eventList.hidden=false;});}
}
