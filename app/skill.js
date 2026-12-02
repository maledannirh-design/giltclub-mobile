import { auth, db } from "./firebase.js";
import { doc, getDoc, setDoc, updateDoc } from "./firestore.js";

window.userCache = {};
window.skillCache = {};
window.skillEditMode = false;
window.tempSkillData = {};
window.currentViewedUserId = null;
window.currentSkillData = {};
window.playingLevelEditMode = false;
window.tempPlayingLevel = "";
window.playingLevelSaving = false;

const PLAYING_LEVEL_OPTIONS = [
  "New Player (NTRP 1.0)",
  "Beginner – Basic Strokes (NTRP 1.5)",
  "Beginner – Limited Rally (NTRP 2.0)",
  "Advanced Beginner (NTRP 2.5)",
  "Lower Intermediate (NTRP 3.0)",
  "Intermediate (NTRP 3.5)",
  "Advanced Intermediate (NTRP 4.0)",
  "Advanced (NTRP 4.5)",
  "Expert / Tournament Player (NTRP 5.0)",
  "Elite Amateur (NTRP 5.5)",
  "National Level Player (NTRP 6.0)",
  "Touring Professional (NTRP 7.0)"
];


/* ======================================================
   SKILL ORDER & CATEGORY
====================================================== */

const skillCategories = {

  "Newbie":[
    "hitTiming",
    "stance",
    "griphand",
    "basicServe",
    "basicReturnServe",
    "returnVolley",
    "overhead",
    "forehandBasic",
    "backhandBasic"
  ],

  "Beginner":[
    "backhandVolley",
    "forehandVolley",
    "baselineVolley",
    "forehandSpin",
    "backhandSpin"
  ],

  "Upper Beginner":[
    "footwork",
    "forehandSlice",
    "backhandSlice",
    "dribblingShot",
    "baselineRally"
  ],

  "Intermediate":[
    "lowGroundVolley",
    "highForehand",
    "highBackhand",
    "highSlice",
    "flatServe",
    "secondSliceServe",
    "dribblingBaseline",
    "dropShot"
  ]

};


/* ======================================================
   SKILL LABELS
====================================================== */

const skillLabels = {

  hitTiming:"Hit Timing",
  stance:"Stance",
  griphand:"Griphand",
  basicServe:"Basic Serve",
  basicReturnServe:"Basic Return Serve",
  returnVolley:"Return Volley",
  overhead:"Overhead",
  forehandBasic:"Forehand Basic",
  backhandBasic:"Backhand Basic",

  backhandVolley:"Backhand Volley",
  forehandVolley:"Forehand Volley",
  baselineVolley:"Baseline Volley",
  forehandSpin:"Forehand Spin",
  backhandSpin:"Backhand Spin",

  footwork:"Footwork",
  forehandSlice:"Forehand Slice",
  backhandSlice:"Backhand Slice",
  dribblingShot:"Dribbling Shot",
  baselineRally:"Baseline Rally",

  lowGroundVolley:"Low Ground Volley",
  highForehand:"High Forehand",
  highBackhand:"High Backhand",
  highSlice:"High Slice",
  flatServe:"Flat Serve",
  secondSliceServe:"Second Slice Serve",
  dribblingBaseline:"Dribbling Baseline",
  dropShot:"Drop Shot"

};


/* ======================================================
   STAR EXPLOSION EFFECT
====================================================== */

function starExplosion(){

  const wrapper = document.querySelector(".skill-wrapper");
  if(!wrapper) return;

  for(let i=0;i<35;i++){

    const star=document.createElement("div");

    star.className="explosion-star";
    star.innerText="⭐";

    const x=(Math.random()*220)-110;
    const y=(Math.random()*220)-110;

    star.style.setProperty("--x",x+"px");
    star.style.setProperty("--y",y+"px");

    star.style.left="50%";
    star.style.top="120px";

    wrapper.appendChild(star);

    setTimeout(()=>{
      star.remove();
    },1800);

  }

}


/* ======================================================
   RENDER SKILL PAGE
====================================================== */


export function renderGuestSkillDashboard(){
  const content = document.getElementById("content");
  if(!content) return;
  const skills = Object.fromEntries(Object.keys(skillLabels).map(key => [key, 1]));
  const totalStars = Object.values(skills).reduce((sum, value) => sum + Number(value || 0), 0);
  let html = `<div class="skill-wrapper"><div class="skill-header">Dashboard Skill</div><div class="skill-topcard"><div class="skill-title">Guest</div><div class="skill-level">Newbie</div><div class="skill-total">⭐ ${totalStars}</div></div>`;
  Object.entries(skillCategories).forEach(([category,list])=>{
    html += `<div class="skill-category">${category}</div>`;
    list.forEach(skillKey=>{
      html += `<div class="skill-row"><div class="skill-name">${skillLabels[skillKey]}</div><div class="skill-stars">${renderStars(1, skillKey, false)}</div></div>`;
    });
  });
  html += `<p class="skill-preview-note">Profil Guest untuk melihat contoh dashboard. Skor ini bukan penilaian pemain sungguhan.</p></div>`;
  content.innerHTML = html;
}

export async function renderSkill(){

  const content = document.getElementById("content");
  if(!content) return;

  const user = auth.currentUser;
  if(!user) return;

  const uid = user.uid;

  /* -------------------------
     GET USER PROFILE
  ------------------------- */

  const userSnap = await getDoc(doc(db,"users",uid));

  let username="Member";
  let playingLevel="Newbie";

  if(userSnap.exists()){

    const u=userSnap.data();

    username = u.username || u.name || "Member";
    playingLevel = u.playingLevel || "Newbie";

  }

  /* -------------------------
   GET USER SKILLS
------------------------- */

const skillSnap = await getDoc(doc(db,"userSkills",uid));

let skills = {};

if(skillSnap.exists()){
  skills = skillSnap.data();
}

/* -------------------------
   CALCULATE TOTAL STARS
------------------------- */

let totalStars = 0;

Object.values(skills).forEach(v=>{
  totalStars += Number(v || 0);
});

/* -------------------------
   BUILD HTML
------------------------- */

// 🔥 dashboard sendiri = tidak bisa edit
const editable = false;

let html = `

<div class="skill-wrapper">

  <div class="skill-header">
    Dashboard Skill
  </div>

  <div class="skill-topcard">

    <div class="skill-title">
      ${username}
    </div>

    <div class="skill-level">
      ${playingLevel}
    </div>

    <div class="skill-total">
      ⭐ ${totalStars}
    </div>

  </div>
`;


  /* -------------------------
     RENDER SKILL LIST
  ------------------------- */

  Object.entries(skillCategories).forEach(([category,list])=>{

    html+=`
      <div class="skill-category">
        ${category}
      </div>
    `;

    list.forEach(skillKey=>{

      const val = skills[skillKey] || 0;

      html+=`

        <div class="skill-row">

          <div class="skill-name">
            ${skillLabels[skillKey]}
          </div>

          <div class="skill-stars">
            ${renderStars(val, skillKey, false)}
          </div>

        </div>

      `;

    });

  });

  html+=`</div>`;

  content.innerHTML=html;

  /* trigger star explosion */

  setTimeout(()=>{
    starExplosion();
  },250);

}

export async function renderSkillByUserId(userId){

  if(window.currentViewedUserId && window.currentViewedUserId !== userId){
    window.playingLevelEditMode = false;
    window.tempPlayingLevel = "";
    window.skillEditMode = false;
  }

  const content = document.getElementById("skillContent");
  if(!content) return;

  content.innerHTML = "Loading...";

  try{

    let userData;
    let skills;

    // 🔥 USER CACHE
    if(userCache[userId]){
      userData = userCache[userId];
    }else{
      const userSnap = await getDoc(doc(db,"users",userId));
      userData = userSnap.exists() ? userSnap.data() : {};
      userCache[userId] = userData;
    }

    // Load current viewer profile for role-based controls; reuse existing cache.
    const viewerUid = auth.currentUser?.uid;
    if(viewerUid && !userCache[viewerUid]){
      const viewerSnap = await getDoc(doc(db,"users",viewerUid));
      userCache[viewerUid] = viewerSnap.exists() ? viewerSnap.data() : {};
    }

    // 🔥 SKILL CACHE
    if(skillCache[userId]){
      skills = skillCache[userId];
    }else{
      const skillSnap = await getDoc(doc(db,"userSkills",userId));
      skills = skillSnap.exists() ? skillSnap.data() : {};
      skillCache[userId] = skills;
    }

     // 🔥 TAMBAHKAN DI SINI
window.currentViewedUserId = userId;
window.currentSkillData = skills;

    // 🔥 BUILD UI
    const html = buildSkillHTML(userData, skills, userId);

    content.innerHTML = html;
const editBtn = document.getElementById("editSkillBtn");

if(editBtn){
  editBtn.type = "button";
  editBtn.addEventListener("click", window.enableSkillEdit);
}
const editLevelBtn = document.getElementById("editPlayingLevelBtn");
if(editLevelBtn){
  editLevelBtn.type = "button";
  editLevelBtn.addEventListener("click", window.enablePlayingLevelEdit);
}
  }catch(err){
    console.error(err);
    content.innerHTML = "Error load";
  }
}

function canEditSkill(userData){
  const role = (userData?.role || "").trim().toUpperCase();
  return ["COACH","ADMIN","SUPERCOACH"].includes(role);
}

function canEditPlayingLevel(userData){
  const role = (userData?.role || "").trim().toUpperCase();
  return ["ADMIN","SUPERCOACH"].includes(role);
}


function renderStars(value, skillKey){

  let html = "";

  for(let i=1; i<=5; i++){

    const isActive = i <= value ? "active" : "";
    const clickAttr = window.skillEditMode
      ? `onclick="onClickStar('${skillKey}', ${i})"`
      : "";

    html += `
      <span 
        class="star ${isActive}"
        ${clickAttr}
      >
        ★
      </span>
    `;
  }

  return html;
}

function buildSkillHTML(user, skills, userId){

  const currentUser = window.userCache?.[auth.currentUser?.uid];

const editable = canEditSkill(currentUser);
  const canEditLevel = canEditPlayingLevel(currentUser);

  const displayedSkills = window.skillEditMode ? (window.tempSkillData || skills || {}) : (skills || {});
  const totalStars = Object.values(displayedSkills).reduce((sum, value) => sum + Number(value || 0), 0);

  let html = `
    <div class="skill-wrapper">

      <div class="skill-header">

        <div>Dashboard Skill</div>

        ${
          editable
          ? `
            <div class="skill-actions">
              ${
                window.skillEditMode
                ? `
                  <button onclick="saveSkillEdit()">💾 Save</button>
                  <button onclick="cancelSkillEdit()">✖ Cancel</button>
                `
                : `
                  <button id="editSkillBtn">✏ Edit Stars</button>
                  ${canEditLevel ? '<button id="editPlayingLevelBtn">✏ Edit Playing Level</button>' : ''}
                `
              }
            </div>
          `
          : ""
        }

      </div>

      <div class="skill-topcard">
        <div class="skill-title">${user.username || "Member"}</div>
        <div class="skill-level">${user.playingLevel || "Newbie"}</div>
        <div class="skill-total">⭐ ${totalStars}</div>
      </div>
      ${canEditLevel && window.playingLevelEditMode ? `
        <div class="skill-playing-level-editor">
          <label for="skillPlayingLevelSelect">Playing Level Member</label>
          <select id="skillPlayingLevelSelect">
            ${PLAYING_LEVEL_OPTIONS.map(level => `<option value="${level}" ${level === (window.tempPlayingLevel || user.playingLevel) ? "selected" : ""}>${level}</option>`).join("")}
          </select>
          <div class="skill-playing-level-actions">
            <button type="button" onclick="savePlayingLevelEdit()">💾 Save Level</button>
            <button type="button" onclick="cancelPlayingLevelEdit()">✖ Cancel</button>
          </div>
        </div>
      ` : ""}
  `;

  Object.entries(skillCategories).forEach(([category,list])=>{

    html += `<div class="skill-category">${category}</div>`;

    list.forEach(skillKey=>{

      const source = window.skillEditMode
        ? (window.tempSkillData || skills || {})
        : (skills || {});

      const val = source[skillKey] || 0;

      html += `
        <div class="skill-row">
          <div class="skill-name">${skillLabels[skillKey]}</div>
          <div class="skill-stars">
            ${renderStars(val, skillKey)}
          </div>
        </div>
      `;
    });

  });

  html += `</div>`;

  return html;
}

window.enableSkillEdit = function(event){
  if(event){event.preventDefault();event.stopPropagation();}
  if(window.skillEditMode) return;
  window.skillEditMode = true;

  const existing = window.currentSkillData || {};
  window.tempSkillData = Object.fromEntries(Object.keys(skillLabels).map(key => [key, Number(existing[key] || 0)]));

  renderSkillByUserId(window.currentViewedUserId);
};

window.cancelSkillEdit = function(event){
  if(event){event.preventDefault();event.stopPropagation();}
  window.skillEditMode = false;

  renderSkillByUserId(window.currentViewedUserId);
};

window.onClickStar = function(skillKey, value){

  if(!window.skillEditMode) return;

  const current = window.tempSkillData[skillKey] || 0;

  if(current === value){
    window.tempSkillData[skillKey] = 0;
  }else{
    window.tempSkillData[skillKey] = value;
  }

  renderSkillByUserId(window.currentViewedUserId);
};

window.saveSkillEdit = async function(event){
  if(event){event.preventDefault();event.stopPropagation();}
  if(window.skillSaving) return;
  window.skillSaving = true;
  try {

    const uid = window.currentViewedUserId;

    if (!uid) {
      alert("User tidak valid");
      return;
    }

    if (!window.tempSkillData || Object.keys(window.tempSkillData).length === 0) {
      alert("Tidak ada perubahan");
      return;
    }

    console.log("SAVE DATA:", window.tempSkillData);
    console.log("UID:", uid);

    await setDoc(
      doc(db, "userSkills", uid),
      window.tempSkillData,
      { merge: true }
    );

    // 🔥 keluar dari edit mode
    window.skillEditMode = false;

    // 🔥 refresh UI
    await renderSkillByUserId(uid);

    alert("Berhasil disimpan ✔");

  } catch (err) {

    console.error("SAVE ERROR:", err);

    alert("Gagal save");

  } finally {
    window.skillSaving = false;
  }

};


window.enablePlayingLevelEdit = function(event){
  if(event){event.preventDefault();event.stopPropagation();}
  const viewer = window.userCache?.[auth.currentUser?.uid];
  if(!canEditPlayingLevel(viewer)){
    alert("Hanya Admin dan SUPERCOACH yang dapat mengubah Playing Level.");
    return;
  }
  const target = window.userCache?.[window.currentViewedUserId] || {};
  window.tempPlayingLevel = target.playingLevel || PLAYING_LEVEL_OPTIONS[0];
  window.playingLevelEditMode = true;
  renderSkillByUserId(window.currentViewedUserId);
};

window.cancelPlayingLevelEdit = function(event){
  if(event){event.preventDefault();event.stopPropagation();}
  window.playingLevelEditMode = false;
  window.tempPlayingLevel = "";
  renderSkillByUserId(window.currentViewedUserId);
};

window.savePlayingLevelEdit = async function(event){
  if(event){event.preventDefault();event.stopPropagation();}
  if(window.playingLevelSaving) return;

  const viewerUid = auth.currentUser?.uid;
  if(!viewerUid){
    alert("Sesi login tidak ditemukan.");
    return;
  }
  const viewerSnap = await getDoc(doc(db,"users",viewerUid));
  const viewerData = viewerSnap.exists() ? viewerSnap.data() : {};
  window.userCache[viewerUid] = viewerData;
  if(!canEditPlayingLevel(viewerData)){
    alert("Akses ditolak. Hanya Admin dan SUPERCOACH.");
    return;
  }

  const uid = window.currentViewedUserId;
  const select = document.getElementById("skillPlayingLevelSelect");
  const playingLevel = select?.value;

  if(!uid || !PLAYING_LEVEL_OPTIONS.includes(playingLevel)){
    alert("Playing Level tidak valid.");
    return;
  }

  window.playingLevelSaving = true;
  try{
    await updateDoc(doc(db,"users",uid), { playingLevel });

    window.userCache[uid] = {
      ...(window.userCache[uid] || {}),
      playingLevel
    };

    window.playingLevelEditMode = false;
    window.tempPlayingLevel = "";
    await renderSkillByUserId(uid);
    alert("Playing Level berhasil diperbarui.");
  }catch(err){
    console.error("SAVE PLAYING LEVEL ERROR:",err);
    alert("Gagal memperbarui Playing Level.");
  }finally{
    window.playingLevelSaving = false;
  }
};
