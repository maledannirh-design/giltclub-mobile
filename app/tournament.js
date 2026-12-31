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
const categoryLabel = id => id==="social_doubles"?"Social-Doubles":(CATEGORIES.find(c=>c.id===id)?.label || id || "-");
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
function buildSocialRoundRobinSchedule(config){
  if(!config||Number(config.seedCount)!==2)throw new Error("Social Round Robin menggunakan dua seed: Seed A dan Seed B.");
  const seedA=config.seeds?.find(seed=>seed.name==="Seed A")?.players||[];
  const seedB=config.seeds?.find(seed=>seed.name==="Seed B")?.players||[];
  const n=Number(config.playerCount),matches=Number(config.matchCount),appearances=Number(config.appearances);
  const perSeed=n/2;
  if(!Number.isInteger(n)||n<10||n>40||n%2!==0||seedA.length!==perSeed||seedB.length!==perSeed||appearances!==4||matches!==n){
    throw new Error("Konfigurasi tidak valid. Gunakan jumlah pemain genap 10–40, 2 seed seimbang, 4 kali bermain per pemain, dan total pertandingan = jumlah pemain.");
  }
  if(perSeed<5)throw new Error("Minimal 5 pemain pada setiap seed diperlukan agar partner tidak berulang.");
  const allNames=[...seedA,...seedB].map(name=>String(name||"").trim());
  if(allNames.some(name=>!name)||new Set(allNames.map(name=>name.toLowerCase())).size!==n){
    throw new Error("Nama pemain harus terisi dan tidak boleh ada nama yang sama.");
  }

  // Build a simple 4-regular bipartite graph: every Seed A player partners
  // with four different Seed B players, and vice versa.
  const edges=[];
  for(let a=0;a<perSeed;a++){
    for(let offset=0;offset<4;offset++){
      edges.push({a,b:(a+offset)%perSeed});
    }
  }

  // Pack all mixed A+B pairs into matches. Each match contains two disjoint
  // edges, so the four players are always 2 from Seed A and 2 from Seed B.
  // Shuffle and retry to avoid leaving an unmatched edge at the end.
  const shuffle=items=>{
    const result=[...items];
    for(let i=result.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [result[i],result[j]]=[result[j],result[i]];
    }
    return result;
  };
  let packed=null;
  for(let attempt=0;attempt<500&&!packed;attempt++){
    const remaining=shuffle(edges),rounds=[];
    let failed=false;
    while(remaining.length){
      const first=remaining.shift();
      const partnerIndex=remaining.findIndex(edge=>edge.a!==first.a&&edge.b!==first.b);
      if(partnerIndex<0){failed=true;break;}
      const second=remaining.splice(partnerIndex,1)[0];
      rounds.push([first,second]);
    }
    if(!failed&&rounds.length===matches)packed=rounds;
  }
  if(!packed)throw new Error("Generator belum menemukan pembagian pasangan campuran yang valid. Silakan generate ulang.");

  const created=[],playCount=new Map(),partnerCount=new Set();
  for(let i=0;i<packed.length;i++){
    const [edgeA,edgeB]=packed[i];
    const pairA=[{seed:"A",name:seedA[edgeA.a]},{seed:"B",name:seedB[edgeA.b]}];
    const pairB=[{seed:"A",name:seedA[edgeB.a]},{seed:"B",name:seedB[edgeB.b]}];
    [...pairA,...pairB].forEach(player=>{
      const key=player.seed+"|"+player.name;
      playCount.set(key,(playCount.get(key)||0)+1);
    });
    for(const pair of [pairA,pairB]){
      const key=pair.map(player=>player.seed+"|"+player.name).sort().join("::");
      if(partnerCount.has(key))throw new Error("Validasi gagal: ditemukan pasangan partner berulang.");
      partnerCount.add(key);
    }
    created.push({
      tournamentId:null,stage:"SOCIAL_ROUND_ROBIN",round:"Match "+(i+1),matchNumber:i+1,
      teamAPlayers:pairA,teamBPlayers:pairB,
      teamAName:pairA.map(player=>player.name).join(" / "),
      teamBName:pairB.map(player=>player.name).join(" / "),
      status:"SCHEDULED",score:"",winnerSide:"",winnerId:"",scheduledDate:"",scheduledTime:""
    });
  }
  if([...playCount.values()].some(count=>count!==appearances)||playCount.size!==n)throw new Error("Validasi gagal: frekuensi bermain setiap pemain tidak tepat 4 kali.");
  if(created.some(match=>match.teamAPlayers.length!==2||match.teamBPlayers.length!==2||
    match.teamAPlayers.some(player=>player.seed!=="A"&&player.seed!=="B")||
    match.teamBPlayers.some(player=>player.seed!=="A"&&player.seed!=="B")||
    match.teamAPlayers[0].seed===match.teamAPlayers[1].seed||
    match.teamBPlayers[0].seed===match.teamBPlayers[1].seed)){
    throw new Error("Validasi gagal: setiap tim harus terdiri dari satu pemain Seed A dan satu pemain Seed B.");
  }
  return created;
}
function calculateSocialStandings(config,matches){
  const players=(config?.seeds||[]).flatMap(seed=>(seed.players||[]).map(name=>({name,seed:seed.name,played:0,wins:0,losses:0,points:0,scoreFor:0,scoreAgainst:0})));
  matches.filter(match=>match.stage==="SOCIAL_ROUND_ROBIN").forEach(match=>{
    const a=match.teamAPlayers||[],b=match.teamBPlayers||[];
    const score=String(match.score||"").match(/^(\d{1,2})\s*[-:]\s*(\d{1,2})$/);
    if(match.status==="COMPLETED")[...a,...b].forEach(player=>{const row=players.find(p=>p.name===player.name);if(row)row.played++;});
    if(!score||!match.winnerSide)return;
    const sa=Number(score[1]),sb=Number(score[2]),sideA=match.winnerSide==="A";
    [...a,...b].forEach(player=>{
      const row=players.find(p=>p.name===player.name);if(!row)return;
      const isA=a.some(x=>x.name===player.name);
      row.scoreFor+=isA?sa:sb;row.scoreAgainst+=isA?sb:sa;
      if(isA===sideA){row.wins++;row.points+=3;}else row.losses++;
    });
  });
  players.forEach(row=>{row.scoreDiff=row.scoreFor-row.scoreAgainst;});
  return players.sort((a,b)=>b.points-a.points||b.scoreDiff-a.scoreDiff||b.scoreFor-a.scoreFor||b.wins-a.wins||a.name.localeCompare(b.name));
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
  const match=String(score||"").trim().match(/^(\d{1,2})\s*[-:]\s*(\d{1,2})$/);
  if(!match)return null;
  const a=Number(match[1]),b=Number(match[2]);
  if(a===b)return null;
  return a>b?teamAId:teamBId;
}
function renderMainPlayoffBracket(category,schedule,admin,confirmed){
  const matches=schedule.filter(m=>m.stage==="PLAYOFF"&&m.category===category);
  const find=round=>matches.find(m=>m.round===round);
  const participantName=id=>{const t=confirmed.find(x=>x.id===id);return t?[t.player1Name,t.player2Name].filter(Boolean).join(" / "):"TBD";};
  const side=(m,index)=>m?participantName(index===0?m.teamAId:m.teamBId):"TBD";
  const scoreValue=(m,index)=>{const pair=String(m?.score||"").match(/^(\d{1,2})\s*[-:]\s*(\d{1,2})$/);return pair?pair[index+1]:"";};
  const card=(key,title,m,labels)=>{
    const aName=m?side(m,0):labels[0],bName=m?side(m,1):labels[1];
    const aWin=m?.winnerId===m?.teamAId,bWin=m?.winnerId===m?.teamBId;
    const editor=admin&&m?'<details class="bracket-score-editor"><summary class="tournament-secondary">✎ Update Score</summary><form class="bracket-score-form" data-match-id="'+esc(m.id)+'"><div class="bracket-score-fields"><label>'+esc(aName)+'<input class="bracket-score-input" type="number" min="0" max="99" step="1" name="scoreA" value="'+scoreValue(m,0)+'" required></label><label>'+esc(bName)+'<input class="bracket-score-input" type="number" min="0" max="99" step="1" name="scoreB" value="'+scoreValue(m,1)+'" required></label></div><button type="submit" class="tournament-primary">Simpan Skor</button></form></details>':'';
    return '<article data-bracket-node="'+key+'" class="tournament-bracket-match '+(m?.status==="COMPLETED"?"is-completed":"")+'"><div class="tournament-bracket-card-head"><span class="tournament-bracket-round">'+title+'</span>'+editor+'</div><div class="tournament-bracket-side '+(aWin?"is-winner":"")+'"><span>'+esc(aName)+'</span><b>'+(m?.status==="COMPLETED"?scoreValue(m,0):"—")+'</b></div><div class="tournament-bracket-side '+(bWin?"is-winner":"")+'"><span>'+esc(bName)+'</span><b>'+(m?.status==="COMPLETED"?scoreValue(m,1):"—")+'</b></div></article>';
  };
  const grand=find("Grand Final"),champion=grand?.winnerId?participantName(grand.winnerId):"CHAMPION GMTC";
  return '<section class="tournament-bracket-panel tournament-bracket-layout"><div class="tournament-bracket-header"><span class="tournament-kicker">PLAYOFF PATH</span><h3>Tournament Bracket</h3><p>'+esc(categoryLabel(category))+' · Upper dan Lower Bracket bertemu di Grand Final.</p></div><div class="bracket-swipe-hint" aria-label="Geser ke kanan untuk melihat seluruh bracket"><span>Geser ke kanan untuk melihat seluruh bracket</span><b aria-hidden="true">→</b></div><div class="tournament-bracket-map"><div class="tournament-bracket-column bracket-left"><section class="bracket-zone bracket-upper-zone"><h5>UPPER BRACKET</h5>'+card("semi1","Semifinal 1",find("Semifinal 1"),["Juara Group A","Runner-up Group B"])+card("semi2","Semifinal 2",find("Semifinal 2"),["Juara Group B","Runner-up Group A"])+'</section><section class="bracket-zone bracket-lower-zone"><h5>LOWER BRACKET</h5>'+card("lower1","Lower Round 1",find("Lower Round 1"),["Kalah Semifinal 1","Kalah Semifinal 2"])+card("lower2","Lower Round 2",find("Lower Round 2"),["Juara 3 Group A","Juara 3 Group B"])+'</section></div><div class="tournament-bracket-column bracket-middle"><section class="bracket-zone bracket-upper-zone"><h5>FINAL UPPER BRACKET</h5>'+card("upperFinal","Upper Final",find("Upper Final"),["Winner Semifinal 1","Winner Semifinal 2"])+'</section><section class="bracket-zone bracket-lower-zone"><h5>FINAL LOWER BRACKET</h5>'+card("lowerFinal","Lower Bracket Final",find("Lower Bracket Final"),["Winner Lower Round 1","Winner Lower Round 2"])+'</section></div><div class="tournament-bracket-column bracket-right"><section class="bracket-zone bracket-grand-zone"><h5>GRAND FINAL</h5>'+card("grandFinal","Grand Final",grand,["Champion Upper Bracket","Champion Lower Bracket"])+'<div class="bracket-champion"><span>CHAMPION GMTC</span><strong>'+esc(champion)+'</strong></div></section></div></div></section>';
}

function drawPlayoffConnectors(map,matches){
  if(!map)return;
  map.querySelector(".bracket-connector-layer")?.remove();
  const bounds=map.getBoundingClientRect();if(!bounds.width||!bounds.height)return;
  const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");
  svg.setAttribute("class","bracket-connector-layer");svg.setAttribute("viewBox","0 0 "+bounds.width+" "+bounds.height);
  svg.setAttribute("width",bounds.width);svg.setAttribute("height",bounds.height);svg.setAttribute("aria-hidden","true");
  svg.innerHTML='<defs><marker id="bracket-arrow-blue" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto"><path d="M0,0 L0,5 L5,2.5 z" fill="#1677f2"/></marker><marker id="bracket-arrow-red" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto"><path d="M0,0 L0,5 L5,2.5 z" fill="#dc2626"/></marker></defs>';
  const node=key=>map.querySelector('[data-bracket-node="'+key+'"]');
  const match=key=>matches.find(m=>m._bracketKey===key);
  const rowPoint=(key,id,edge)=>{
    const card=node(key),m=match(key);if(!card||!m)return null;
    const idx=m.teamAId===id?0:m.teamBId===id?1:-1;if(idx<0)return null;
    const row=card.querySelectorAll(".tournament-bracket-side")[idx];if(!row)return null;
    const r=row.getBoundingClientRect();
    return{x:(edge==="left"?r.left:r.right)-bounds.left,y:r.top-bounds.top+r.height/2};
  };
  const drawPath=(d,color,arrow=false)=>{
    const p=document.createElementNS(ns,"path");p.setAttribute("d",d);p.setAttribute("fill","none");
    p.setAttribute("stroke",color);p.setAttribute("stroke-width",color==="#dc2626"?"2.1":"2.6");
    p.setAttribute("stroke-linecap","round");p.setAttribute("stroke-linejoin","round");
    if(arrow)p.setAttribute("marker-end",color==="#1677f2"?"url(#bracket-arrow-blue)":"url(#bracket-arrow-red)");
    svg.appendChild(p);
  };
  // Multiple feeder matches share one trunk and ONE arrowhead at the destination.
  const mergeInto=(sources,targetKey,color,sourceEdge)=>{
    const target=node(targetKey);if(!target)return;
    const targetRect=target.getBoundingClientRect();
    const targetX=targetRect.left-bounds.left;
    const targetY=targetRect.top-bounds.top+targetRect.height/2;
    const feeders=sources.map(({key,id})=>({point:rowPoint(key,id,sourceEdge),key,id})).filter(x=>x.point);
    if(!feeders.length)return;
    const ys=feeders.map(x=>x.point.y);
    let trunkX;
    if(sourceEdge==="right"){
      const maxX=Math.max(...feeders.map(x=>x.point.x));
      trunkX=maxX+Math.max(14,(targetX-maxX)*.48);
    }else{
      const minX=Math.min(...feeders.map(x=>x.point.x));
      trunkX=Math.max(4,minX-12);
    }
    // Draw each branch only as far as the shared trunk.
    feeders.forEach(({point})=>drawPath("M "+point.x+" "+point.y+" H "+trunkX,color,false));
    // One continuous shared vertical pipe, then a single arrow into the next card.
    drawPath("M "+trunkX+" "+Math.min(...ys)+" V "+Math.max(...ys),color,false);
    drawPath("M "+trunkX+" "+targetY+" H "+targetX,color,true);
  };
  const completedWinner=key=>{
    const m=match(key);if(!m||m.status!=="COMPLETED"||!m.winnerId)return null;
    return {winner:m.winnerId,loser:m.winnerId===m.teamAId?m.teamBId:m.teamAId};
  };
  const semis=["semi1","semi2"].map(key=>({key,result:completedWinner(key)})).filter(x=>x.result);
  mergeInto(semis.map(x=>({key:x.key,id:x.result.winner})).filter(x=>["upperFinal"].some(k=>{const t=match(k);return t&&[t.teamAId,t.teamBId].includes(x.id)})),"upperFinal","#1677f2","right");
  // Each semifinal loser gets an independent orthogonal lane into its exact Lower Round 1 row.
  // Separate gutters prevent the red routes from stacking on top of one another.
  const lowerTarget=match("lower1");
  if(lowerTarget){
    const loserRoutes=semis.map(({key,result})=>({
      sourceKey:key,
      loserId:result.loser,
      source:rowPoint(key,result.loser,"left"),
      target:rowPoint("lower1",result.loser,"left")
    })).filter(route=>route.source&&route.target);
    // Give every loser an independent lane OUTSIDE the left edge of the cards.
    // Additional lanes move farther left (never toward/through the cards).
    loserRoutes.sort((a,b)=>a.source.y-b.source.y);
    loserRoutes.forEach((route,index)=>{
      const cardEdge=Math.min(route.source.x,route.target.x);
      const laneX=Math.max(2,cardEdge-18-(index*22));
      const arrowEnd=route.target.x;
      drawPath(
        "M "+route.source.x+" "+route.source.y+
        " H "+laneX+
        " V "+route.target.y+
        " H "+arrowEnd,
        "#dc2626",
        true
      );
    });
  }
  const lower1=completedWinner("lower1"),lower2=completedWinner("lower2");
  const lowerFeed=[];
  if(lower1&&match("lowerFinal")&&[match("lowerFinal").teamAId,match("lowerFinal").teamBId].includes(lower1.winner))lowerFeed.push({key:"lower1",id:lower1.winner});
  if(lower2&&match("lowerFinal")&&[match("lowerFinal").teamAId,match("lowerFinal").teamBId].includes(lower2.winner))lowerFeed.push({key:"lower2",id:lower2.winner});
  mergeInto(lowerFeed,"lowerFinal","#1677f2","right");
  const upper=completedWinner("upperFinal"),lower=completedWinner("lowerFinal");
  const grandFeed=[];
  if(upper&&match("grandFinal")&&[match("grandFinal").teamAId,match("grandFinal").teamBId].includes(upper.winner))grandFeed.push({key:"upperFinal",id:upper.winner});
  if(lower&&match("grandFinal")&&[match("grandFinal").teamAId,match("grandFinal").teamBId].includes(lower.winner))grandFeed.push({key:"lowerFinal",id:lower.winner});
  mergeInto(grandFeed,"grandFinal","#1677f2","right");
  map.insertBefore(svg,map.firstChild);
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
    styleLink.href="/app/tournament.css?v=social-round-robin-20261230";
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
    const events=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>{
      const aFinished=getEventStatus(a).className==="is-finished";
      const bFinished=getEventStatus(b).className==="is-finished";
      if(aFinished!==bFinished)return aFinished?1:-1;
      return (a.startDate||"").localeCompare(b.startDate||"");
    });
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
            <label>Banner event (nama file di app/assets/tournament/)<input name="bannerFile" type="text" placeholder="event-december.webp (opsional)"></label><div class="tournament-banner-preview" id="tournamentEventPreview">Preview banner event akan tampil di sini.</div><label id="tournamentRegistrationFeeLabel">Biaya pendaftaran per tim (2 pemain)<input name="registrationFee" type="number" min="0" step="1000" placeholder="Contoh: 100000" required></label>
            <div class="tournament-fee-note" id="tournamentRegistrationFeeNote">Biaya ini akan dipotong satu kali dari G-WALLET per tim.</div>
            <label>Format awal<select name="format"><option value="round_robin">Round Robin</option><option value="groups_playoffs">Group Stage + Playoffs</option><option value="social_round_robin">Social Round Robin</option></select></label>
            <div class="tournament-form-grid">
              <label id="rrTeamCountWrap">Jumlah tim peserta<input name="plannedTeamCount" type="number" min="2" max="64" value="5"></label>
              <label id="groupCountWrap" hidden>Jumlah grup<input name="groupCount" type="number" min="2" max="8" value="2"></label>
              <label id="teamsPerGroupWrap" hidden>Tim per grup<input name="teamsPerGroup" type="number" min="2" max="16" value="3"></label>
            </div>
            <section class="social-rr-config" id="socialRoundRobinConfig" hidden>
              <div class="social-rr-heading"><span class="tournament-kicker">ROTATING DOUBLES</span><h4>Social Round Robin Setup</h4><p>Atur jumlah pertandingan, jumlah pemain, frekuensi bermain, lalu masukkan nama pemain per seed.</p></div>
              <div class="tournament-form-grid">
                <label>Total pertandingan<input name="socialMatchCount" type="number" min="1" max="40" value="12" readonly></label>
                <label>Total pemain<input name="socialPlayerCount" type="number" min="4" max="40" value="12"></label>
                <label>Main per pemain<input name="socialAppearances" type="number" min="4" max="4" value="4" readonly></label>
                <label>Jumlah seed<input name="socialSeedCount" type="number" min="2" max="2" value="2"></label>
              </div>
              <p class="social-rr-validation" id="socialRoundRobinValidation">Default: 12 pemain · 12 pertandingan · 4 kali bermain per pemain.</p>
              <div class="social-rr-seeds" id="socialRoundRobinSeeds">
                <p class="tournament-muted">Nama pemain dan pilihan seed diisi saat registrasi. Coach/Admin akan memverifikasi seed sebelum peserta masuk drawing.</p>
              </div>
              </section>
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
                <div class="tournament-card-meta"><span><small>FORMAT PLAY</small><strong>${esc(event.format==="groups_playoffs"?"Group Stage + Playoffs":event.format==="social_round_robin"?"Social Round Robin":"Round Robin")}</strong></span><span><small>${event.format==="social_round_robin"?"BIAYA / PEMAIN":"BIAYA / TIM"}</small><strong>${money(event.registrationFee||0)}</strong></span></div>
                <div class="tournament-event-categories">${event.format==="social_round_robin"?"":(event.categories||CATEGORIES.map(c=>c.id)).map(id=>'<span>'+esc(categoryLabel(id))+'</span>').join("")}</div>
              </div>
              <span class="tournament-event-arrow">Lihat Detail&nbsp; →</span>
            </button>`).join(""):'<div class="tournament-empty"><strong>Belum ada tournament.</strong><span>Tournament GMTC berikutnya akan ditampilkan di sini.</span></div>'}
        </div>
        <div id="tournamentDetail"></div>
      </section>`;
    $("#tournamentCreateToggle",root)?.addEventListener("click",()=>$("#tournamentCreatePanel",root).hidden=!$("#tournamentCreatePanel",root).hidden);
     const createForm=$("#tournamentCreateForm",root),formatInput=$('select[name="format"]',root);
     const rrWrap=$("#rrTeamCountWrap",root),gcWrap=$("#groupCountWrap",root),tpgWrap=$("#teamsPerGroupWrap",root),hint=$("#formatStructureHint",root);
     const socialConfig=$("#socialRoundRobinConfig",root),socialValidation=$("#socialRoundRobinValidation",root);
     const feeLabel=$("#tournamentRegistrationFeeLabel",root),feeNote=$("#tournamentRegistrationFeeNote",root);
     const refreshRegistrationFeeCopy=()=>{
       const social=formatInput.value==="social_round_robin";
       if(feeLabel)feeLabel.firstChild.textContent=social?"Biaya pendaftaran per pemain":"Biaya pendaftaran per tim (2 pemain)";
       if(feeNote)feeNote.textContent=social?"Biaya ini akan dipotong satu kali dari G-WALLET per pemain.":"Biaya ini akan dipotong satu kali dari G-WALLET per tim.";
     };
     const refreshSocialSeeds=()=>{createForm.elements.socialSeedCount.value="2";};
     const refreshFormatFields=()=>{
       const grouped=formatInput.value==="groups_playoffs",social=formatInput.value==="social_round_robin";
       rrWrap.hidden=grouped||social;gcWrap.hidden=!grouped;tpgWrap.hidden=!grouped;
       socialConfig.hidden=!social;
       refreshRegistrationFeeCopy();
       if(grouped){const total=(Number(createForm.elements.groupCount.value)||2)*(Number(createForm.elements.teamsPerGroup.value)||3);hint.textContent="Akan dibuat "+createForm.elements.groupCount.value+" grup × "+createForm.elements.teamsPerGroup.value+" tim = "+total+" slot peserta.";}
       else if(social){hint.textContent="Social Round Robin menggunakan rotasi pasangan ganda berdasarkan seed.";refreshSocialSeeds();}
       else hint.textContent="League Standing akan disiapkan untuk "+createForm.elements.plannedTeamCount.value+" tim.";
     };
     const validateSocialSetup=()=>{
       const players=Number(createForm.elements.socialPlayerCount.value),appearances=Number(createForm.elements.socialAppearances.value),seedCount=Number(createForm.elements.socialSeedCount.value);
       const calculatedMatches=players*appearances/4;
       createForm.elements.socialMatchCount.value=Number.isInteger(calculatedMatches)?String(calculatedMatches):"";
       const valid=Number.isInteger(players)&&players>=10&&players<=40&&players%2===0&&Number.isInteger(calculatedMatches)&&appearances===4&&seedCount===2;
       if(socialValidation)socialValidation.textContent=valid?"Valid: "+players+" pemain · "+calculatedMatches+" pertandingan · "+(players/2)+" pemain per seed · setiap pemain bermain tepat 4 kali.":"Gunakan pemain genap 10–40, 2 seed seimbang, 4 kali bermain per pemain. Total pertandingan otomatis = jumlah pemain.";
       if(socialValidation)socialValidation.classList.toggle("is-invalid",!valid);
       return valid;
     };
     formatInput.addEventListener("change",refreshFormatFields);
     ["plannedTeamCount","groupCount","teamsPerGroup","socialPlayerCount","socialMatchCount","socialAppearances","socialSeedCount"].forEach(n=>createForm.elements[n]?.addEventListener("input",()=>{refreshFormatFields();validateSocialSetup();}));
     ["A","B","C","D"].forEach(seed=>createForm.elements["socialSeed"+seed]?.addEventListener("input",validateSocialSetup));
     refreshFormatFields();validateSocialSetup();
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
      let socialConfig=null;
      if(data.format==="social_round_robin"){
        const playerCount=Number(data.socialPlayerCount),matchCount=Number(data.socialMatchCount),appearances=Number(data.socialAppearances),seedCount=Number(data.socialSeedCount);
        if(!Number.isInteger(playerCount)||playerCount<10||playerCount>40||playerCount%2!==0||matchCount!==playerCount||appearances!==4||seedCount!==2){feedback.textContent="Gunakan jumlah pemain genap 10–40, 2 seed seimbang, 4 kali bermain per pemain, dan total pertandingan sama dengan jumlah pemain.";return;}
        socialConfig={matchCount,playerCount,appearances,seedCount,seeds:[{name:"Seed A",players:[]},{name:"Seed B",players:[]}],formatVersion:2,registrationMode:"individual_seed_verification"};
      }
      try{
        const created=await addDoc(collection(db,"tournaments"),{
          name:data.name.trim(),description:data.description.trim(),notes:(data.notes||"").trim(),startDate:data.startDate,endDate:data.endDate,bannerFile:validBannerFile(data.bannerFile)||"",
          format:data.format,scoringMode:"admin",registrationFee:fee,
           ...(socialConfig?{socialConfig}:{}),
           plannedTeamCount:data.format==="groups_playoffs"?(Number(data.groupCount)||2)*(Number(data.teamsPerGroup)||3):data.format==="social_round_robin"?socialConfig.playerCount:(Number(data.plannedTeamCount)||5),
           groupCount:data.format==="groups_playoffs"?(Number(data.groupCount)||2):0,
           teamsPerGroup:data.format==="groups_playoffs"?(Number(data.teamsPerGroup)||3):(Number(data.plannedTeamCount)||5),
          categories:data.format==="social_round_robin"?[]:CATEGORIES.map(c=>c.id),registrationMode:"both",qualificationPerGroup:2,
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
    const socialFormat=event.format==="social_round_robin";
    const socialParticipants=socialFormat?teams.filter(t=>t.socialIndividual):[];
    const confirmed=socialFormat?socialParticipants.filter(t=>t.seedStatus==="APPROVED"||t.registrationStatus==="CONFIRMED"):teams.filter(t=>t.registrationStatus==="CONFIRMED"||t.paymentStatus==="PAID");
    const seedVerifier=isAdmin(profile)||["COACH","SESSION_LEAD","SESSIONLEAD"].includes(String(profile?.role||"").toUpperCase());
    const normalizeSocialSeed=value=>{const seed=String(value||"").trim().toUpperCase().replace(/[^A-Z]/g,"");return seed==="A"||seed==="SEEDA"?"A":seed==="B"||seed==="SEEDB"?"B":"";};
    const approvedSocialConfig=socialFormat?{...(event.socialConfig||{}),seeds:["A","B"].map(seed=>({name:"Seed "+seed,players:confirmed.filter(t=>normalizeSocialSeed(t.seed)===seed).map(t=>String(t.player1Name||"").trim()).filter(Boolean)}))}:event.socialConfig;
    const schedule=matches.sort((a,b)=>a.stage==="SOCIAL_ROUND_ROBIN"&&b.stage==="SOCIAL_ROUND_ROBIN"?(Number(a.matchNumber)||0)-(Number(b.matchNumber)||0):(a.scheduledAt||"").localeCompare(b.scheduledAt||""));
    detail.innerHTML=`
      <section class="tournament-detail-card" id="tournamentDetailCard">
        <button type="button" class="tournament-back" id="tournamentBack">← Semua Tournament</button>
        ${bannerPath(event.bannerFile)?'<img class="tournament-detail-banner" src="'+esc(bannerPath(event.bannerFile))+'" alt="Tournament banner">':''}
        <div class="tournament-detail-heading"><span class="tournament-status ${eventStatus.className}">${esc(eventStatus.label)}</span><h2>${esc(event.name||"GMTC Tournament")}</h2><p class="tournament-muted">🗓 ${esc(event.startDate||"-")} — ${esc(event.endDate||"-")}</p></div>
        <div class="tournament-info-grid">
          <div><span>KATEGORI</span><strong>${(event.categories||CATEGORIES.map(c=>c.id)).map(categoryLabel).join(" · ")}</strong></div>
          <div><span>FORMAT</span><strong>${event.format==="groups_playoffs"?"Group Stage + Playoffs":event.format==="social_round_robin"?"Social Round Robin":"Round Robin"}</strong></div>
          <div><span>PESERTA</span><strong>${event.format==="social_round_robin"?socialParticipants.length+" pemain mendaftar · "+confirmed.length+" seed terverifikasi":confirmed.length+" tim terkonfirmasi"}</strong></div>
          <div><span>${event.format==="social_round_robin"?"BIAYA / PEMAIN":"BIAYA / TIM"}</span><strong>${feeReady?money(fee):"Belum ditentukan"}</strong></div>
        </div>
        <section class="tournament-structure-board">
          ${event.format==="social_round_robin" ? '<div class="tournament-standing-group social-rr-board"><div class="tournament-standing-heading"><span>SOCIAL ROUND ROBIN</span><h3>Player Scoreboard</h3></div><div class="tournament-standing-scroll"><table class="tournament-standing-table"><thead><tr><th>#</th><th>Pemain</th><th>Seed</th><th>MP</th><th>W</th><th>L</th><th>GF</th><th>GA</th><th>DIFF</th><th>PTS</th></tr></thead><tbody>'+calculateSocialStandings(approvedSocialConfig,schedule).map((row,i)=>{const hasResults=schedule.some(match=>match.stage==="SOCIAL_ROUND_ROBIN"&&match.status==="COMPLETED"&&/^\d{1,2}\s*[-:]\s*\d{1,2}$/.test(String(match.score||"")));const podiumClass=hasResults&&i<3?" social-rr-podium-"+(i+1):"";const crown="";return '<tr class="'+podiumClass.trim()+'"><td>'+(i+1)+'</td><td class="tournament-standing-team">'+esc(row.name)+crown+'</td><td class="social-rr-seed-cell '+(String(row.seed).toUpperCase().includes('A')?'social-rr-seed-a':'social-rr-seed-b')+'">'+esc(row.seed)+'</td><td>'+row.played+'</td><td>'+row.wins+'</td><td>'+row.losses+'</td><td>'+row.scoreFor+'</td><td>'+row.scoreAgainst+'</td><td>'+(row.scoreDiff>0?"+":"")+row.scoreDiff+'</td><td><strong>'+row.points+'</strong></td></tr>'}).join('')+'</tbody></table></div><div class="social-rr-score-legend"><strong>Keterangan statistik</strong><span><b>MP</b> = jumlah pertandingan selesai</span><span><b>W</b> = menang</span><span><b>L</b> = kalah</span><span><b>GF</b> = total game/skor yang diperoleh</span><span><b>GA</b> = total game/skor lawan</span><span><b>DIFF</b> = GF − GA</span><span><b>PTS</b> = poin klasemen (3 poin per menang)</span></div></div>' : event.format==="round_robin" ? '<div class="tournament-standing-group"><div class="tournament-standing-heading"><span>ROUND ROBIN</span><h3>League Standing</h3></div><div class="tournament-standing-scroll"><table class="tournament-standing-table"><thead><tr><th>#</th><th>Tim</th><th>P</th><th>W</th><th>L</th><th>DIFF</th><th>PTS</th></tr></thead><tbody>'+calculateStandings(confirmed,schedule.filter(m=>m.stage==="ROUND_ROBIN"||!m.stage)).map((row,i)=>'<tr><td>'+(i+1)+'</td><td class="tournament-standing-team">'+esc(row.teamName)+'</td><td>'+row.played+'</td><td>'+row.wins+'</td><td>'+row.losses+'</td><td>'+(row.scoreDiff>0?"+":"")+row.scoreDiff+'</td><td><strong>'+row.points+'</strong></td></tr>').join('')+'</tbody></table></div></div>' : '<div class="tournament-structure-groups">'+Array.from({length:Number(event.groupCount)||2},(_,g)=>{const groupName="Group "+String.fromCharCode(65+g);const groupMatches=schedule.filter(m=>m.groupName===groupName);const groupTeams=confirmed.filter(t=>groupMatches.some(m=>m.teamAId===t.id||m.teamBId===t.id));const rows=calculateStandings(groupTeams,groupMatches);return '<section class="tournament-standing-group"><div class="tournament-standing-heading"><span>GROUP STAGE</span><h3>'+groupName+'</h3></div><div class="tournament-standing-scroll"><table class="tournament-standing-table"><thead><tr><th>#</th><th>Tim</th><th>P</th><th>W</th><th>L</th><th>DIFF</th><th>PTS</th></tr></thead><tbody>'+rows.map((row,index)=>'<tr class="'+(index===rows.length-1?'is-bottom':index===2?'is-third':index<2?'is-top':'')+'"><td>'+(index+1)+'</td><td class="tournament-standing-team">'+esc(row.teamName)+'</td><td>'+row.played+'</td><td>'+row.wins+'</td><td>'+row.losses+'</td><td>'+(row.scoreDiff>0?"+":"")+row.scoreDiff+'</td><td><strong>'+row.points+'</strong></td></tr>').join('')+'</tbody></table></div></section>';}).join('')+'</div>'+[...new Set((event.categories||CATEGORIES.map(c=>c.id)))].map(category=>renderMainPlayoffBracket(category,schedule,admin,confirmed)).join("")}
        </section><div class="tournament-detail-section"><h3>Informasi Tournament</h3><p class="tournament-notes">${esc(event.notes||event.description||"Informasi tambahan belum tersedia.")}</p></div><div class="tournament-detail-section"><h3>Jadwal & Pertandingan</h3>
          ${""}
          ${schedule.length?schedule.map(m=>m.stage==="SOCIAL_ROUND_ROBIN" ? '<article class="social-rr-match-card"><header><strong>'+esc(m.round||("Match "+m.matchNumber))+'</strong><span class="social-rr-match-status '+(m.status==="COMPLETED"?"is-completed":"")+'">'+esc(m.status==="COMPLETED"?"SELESAI":"SCHEDULED")+'</span></header><div class="social-rr-match-sides"><div><small>TEAM A</small><strong>'+esc(m.teamAName||"")+'</strong></div><b>VS</b><div><small>TEAM B</small><strong>'+esc(m.teamBName||"")+'</strong></div></div><div class="social-rr-match-score">'+(m.score?'<strong>'+esc(m.score)+'</strong>':'<span>Skor belum diinput</span>')+'</div>'+(admin?'<details class="tournament-score-editor" '+(m.status==="COMPLETED"?"":"open")+'><summary>✎ Input / Update Score</summary><form class="social-rr-score-form" data-match-id="'+esc(m.id)+'"><input name="scoreA" type="number" min="0" max="99" required placeholder="Team A" value="'+(m.score?esc(m.score.split("-")[0]):"")+'"><span>–</span><input name="scoreB" type="number" min="0" max="99" required placeholder="Team B" value="'+(m.score?esc(m.score.split("-")[1]):"")+'"><button type="submit" class="tournament-primary">Simpan Score</button></form></details>':'')+'</article>' : '<div class="tournament-match-row"><div><strong>'+esc(m.round||m.stage||"Match")+'</strong><small>'+esc(m.scheduledDate||"Jadwal belum ditentukan")+(m.scheduledTime?" · "+esc(m.scheduledTime):"")+'</small></div><span>'+esc(m.teamAName||"TBD")+' <b>vs</b> '+esc(m.teamBName||"TBD")+'</span><small>'+esc(m.status==="COMPLETED"?"Selesai · "+(m.score||""):"Belum dimainkan")+'</small>'+(admin?'<details class="tournament-score-editor"><summary>✎ Edit Skor & Jadwal</summary><form class="tournament-score-form" data-match-id="'+esc(m.id)+'"><input name="score" aria-label="Skor pertandingan" placeholder="Skor, contoh 4-2" value="'+esc(m.score||"")+'" required><input name="scheduledDate" type="date" aria-label="Tanggal pertandingan" value="'+esc(m.scheduledDate||"")+'"><input name="scheduledTime" type="time" aria-label="Jam pertandingan" value="'+esc(m.scheduledTime||"")+'"><button class="tournament-secondary" type="submit">Simpan Skor</button></form></details>':'')+'</div>').join(""):'<p class="tournament-muted">Drawing dan jadwal belum dibuat admin.</p>'}
        </div>
        <div class="tournament-detail-section tournament-participant-summary"><div><h3>${event.format==="social_round_robin"?"Daftar Peserta & Verifikasi Seed":"Regu Peserta"}</h3><p class="tournament-muted">${event.format==="social_round_robin"?socialParticipants.length+" peserta · "+confirmed.length+" disetujui":confirmed.length+" tim terkonfirmasi"}</p></div><button type="button" class="tournament-secondary" id="tournamentOpenTeams">Lihat Semua ${event.format==="social_round_robin"?"Peserta":"Regu"} →</button></div>
        <section class="tournament-teams-page" id="tournamentTeamsPage" hidden>
          <header class="tournament-teams-page-header"><button type="button" class="tournament-back" id="tournamentTeamsBack">← Kembali ke Tournament</button><h2>${event.format==="social_round_robin"?"Daftar Peserta & Verifikasi Seed":"Regu Peserta"}</h2><p>${event.format==="social_round_robin"?socialParticipants.length+" peserta · "+confirmed.length+" disetujui":confirmed.length+" tim terkonfirmasi"}</p></header>
          <div class="tournament-teams-scroll" id="tournamentTeamsList">
            ${(event.format==="social_round_robin"?socialParticipants:confirmed).length?(event.format==="social_round_robin"?socialParticipants:confirmed).map((t,index)=>'<div class="tournament-team-row tournament-participant-row"><div class="tournament-participant-main"><strong>'+(index+1)+'. '+esc(t.player1Name||t.teamName||"Peserta")+'</strong><small>'+esc(t.seed||"Seed belum dipilih")+' · '+esc(t.seedStatus==="APPROVED"?"Seed disetujui":t.seedStatus==="PENDING"?"Menunggu verifikasi":"Peserta terkonfirmasi")+'</small></div>'+(seedVerifier?'<div class="tournament-participant-actions">'+(event.format==="social_round_robin"&&t.seedStatus!=="APPROVED"?'<button type="button" class="tournament-primary tournament-approve-seed" data-team-id="'+esc(t.id)+'">Setujui Seed</button>':'')+'<button type="button" class="tournament-secondary tournament-edit-team" data-team-id="'+esc(t.id)+'">Edit</button><button type="button" class="tournament-secondary tournament-delete-team" data-team-id="'+esc(t.id)+'">Hapus</button></div><form class="tournament-team-edit-form" data-team-id="'+esc(t.id)+'" hidden>'+(event.format==="social_round_robin"?'<label>Nama pemain<input name="player1Name" maxlength="80" required value="'+esc(t.player1Name||"")+'"></label><label>Seed<select name="seed"><option value="Seed A" '+(t.seed==="Seed A"?"selected":"")+'>Seed A</option><option value="Seed B" '+(t.seed==="Seed B"?"selected":"")+'>Seed B</option></select></label>':'<label>Nama tim<input name="teamName" maxlength="60" required value="'+esc(t.teamName||"")+'"></label><label>Nama pemain 1<input name="player1Name" maxlength="80" required value="'+esc(t.player1Name||"")+'"></label><label>Nama pemain 2<input name="player2Name" maxlength="80" required value="'+esc(t.player2Name||"")+'"></label>')+'<div class="tournament-participant-actions"><button type="submit" class="tournament-primary">Simpan</button><button type="button" class="tournament-secondary tournament-cancel-team-edit">Batal</button></div><p class="tournament-feedback" aria-live="polite"></p></form>':'')+'</div>').join(""):'<p class="tournament-muted">Belum ada peserta terdaftar.</p>'}
          </div>
        </section>
        ${!admin&&(event.format==="social_round_robin"?socialParticipants:confirmed).some(t=>t.userId===auth.currentUser?.uid||t.payerId===auth.currentUser?.uid)
          ? '<div class="tournament-register-cta tournament-already-registered"><div><strong>Anda sudah daftar event ini</strong><p>Pendaftaran kamu sudah tercatat. Status seed dapat dilihat pada daftar peserta.</p></div></div>'
          : `<div class="tournament-register-cta">
              <div><strong>${admin?(event.format==="social_round_robin"?"Daftarkan Pemain":"Daftarkan Peserta"):"Siap ikut pertandingan?"}</strong><p>${feeReady?(event.format==="social_round_robin"?"Daftar sebagai satu pemain. Biaya dipotong dari G-WALLET.":admin?"Admin dapat mendaftarkan beberapa tim. Pembayaran dipotong dari G-WALLET akun admin yang login.":"Daftarkan tim berisi dua pemain. Biaya akan dipotong dari G-WALLET."):"Biaya pendaftaran belum ditentukan admin."}</p></div>
              <button type="button" class="tournament-primary" id="tournamentShowRegister" ${(!eventStatus.canRegister||!feeReady)?"disabled":""}>${admin?(event.format==="social_round_robin"?"Daftarkan Pemain":"Daftarkan Tim"):"Daftar Tournament"}</button>
            </div>
            <div id="tournamentRegistrationPanel" class="tournament-registration-panel" hidden>
          <h3>${event.format==="social_round_robin"?"Registrasi Pemain":"Registrasi Tim"}</h3>
          <form id="tournamentRegisterForm" class="tournament-form">
            ${event.format==="social_round_robin"?"":'<label>Kategori pertandingan<select name="category" required>'+(event.categories||CATEGORIES.map(c=>c.id)).map(id=>'<option value="'+esc(id)+'">'+esc(categoryLabel(id))+'</option>').join("")+'</select></label>'}
            ${event.format==="social_round_robin"?`<label>Nama pemain<input name="playerName" required maxlength="80" value="${esc(profile?.fullName||"")}" placeholder="Nama lengkap pemain"></label><label>Seed yang diajukan<select name="seed" required><option value="">Pilih seed</option><option value="Seed A">Seed A</option><option value="Seed B">Seed B</option></select></label><p class="tournament-muted">Seed akan diverifikasi oleh Coach/Admin. Nama pemain boleh diisi bebas.</p><div class="tournament-payment-summary"><span>Biaya pendaftaran per pemain</span><strong>${money(fee)}</strong><small>Satu akun mendaftarkan satu pemain.</small></div>`:`<label>Nama tim<input name="teamName" required maxlength="60" placeholder="Contoh: GMTC Smash"></label><label>Nama pemain 1<input name="player1Name" required maxlength="80" placeholder="Nama lengkap pemain pertama"></label><label>Nama pemain 2<input name="player2Name" required maxlength="80" placeholder="Nama lengkap pasangan"></label><div class="tournament-payment-summary"><span>Biaya pendaftaran satu tim</span><strong>${money(fee)}</strong><small>Satu kali pembayaran untuk dua pemain.</small></div>`}
            <button type="submit" class="tournament-primary" ${(!event.registrationOpen||!feeReady)?"disabled":""}>Daftar & Bayar dari G-WALLET</button>
            <p class="tournament-feedback" id="tournamentRegisterFeedback" aria-live="polite"></p>
          </form>
        </div>`}
        ${admin ? `
          <div class="tournament-admin-tools">
            <h3>Admin Control</h3>
            <button type="button" class="tournament-secondary" id="tournamentDeleteEvent" style="border-color:#dc2626;color:#b91c1c">Hapus Tournament</button>
            <button type="button" class="tournament-secondary" id="tournamentGenerateDraw">${schedule.length?"↻ Regenerate Drawing & Jadwal":"Generate Drawing & Jadwal"}</button>
            ${event.format==="groups_playoffs" ? '<button type="button" class="tournament-secondary" id="tournamentEditGroupsToggle">✎ Edit Susunan Tim di Grup</button><form id="tournamentEditGroupsForm" class="tournament-form tournament-edit-groups-form" hidden><p class="tournament-muted">Atur grup setiap tim secara manual. Susunan berlaku per kategori.</p>'+[...new Set(confirmed.map(t=>t.category))].map(category=>'<fieldset class="tournament-group-assignment"><legend>'+esc(categoryLabel(category))+'</legend>'+confirmed.filter(t=>t.category===category).map(t=>{const current=schedule.find(m=>m.stage==="GROUP"&&m.category===category&&(m.teamAId===t.id||m.teamBId===t.id))?.groupName||t.groupName||"Group A";return '<label class="tournament-group-assignment-row"><span><strong>'+esc(t.teamName||t.player1Name+" / "+t.player2Name)+'</strong><small>'+esc(t.player1Name)+' & '+esc(t.player2Name)+'</small></span><select name="group_'+esc(t.id)+'"><option value="Group A" '+(current==="Group A"?"selected":"")+'>Group A</option><option value="Group B" '+(current==="Group B"?"selected":"")+'>Group B</option></select></label>';}).join("")+'</fieldset>').join("")+'<div class="tournament-participant-actions"><button type="submit" class="tournament-primary">Simpan Susunan Grup</button><button type="button" class="tournament-secondary" id="tournamentEditGroupsCancel">Batal</button></div><p class="tournament-feedback" id="tournamentEditGroupsFeedback" aria-live="polite"></p></form><div class="tournament-playoff-actions"><button type="button" class="tournament-secondary" id="tournamentGeneratePlayoffs">Generate Playoffs / Final</button><button type="button" class="tournament-danger" id="tournamentResetPlayoffs">↻ Reset Playoffs</button></div>' : ""}
            <p class="tournament-feedback" id="tournamentDrawFeedback"></p>
            <button type="button" class="tournament-secondary" id="tournamentEditToggle">✎ Edit Tournament</button>
            <form id="tournamentEditForm" class="tournament-form" hidden>
              <label>Nama tournament<input name="editName" required maxlength="100" value="${esc(event.name||"")}"></label>
              <div class="tournament-form-grid">
                <label>Tanggal mulai<input name="editStartDate" type="date" required value="${esc(event.startDate||"")}"></label>
                <label>Tanggal selesai<input name="editEndDate" type="date" required value="${esc(event.endDate||"")}"></label>
              </div>
              <fieldset class="tournament-category-picker" id="tournamentEditCategoryPicker"><legend>Kategori pertandingan</legend>
                ${CATEGORIES.map(c=>'<label><input type="checkbox" name="editCategories" value="'+c.id+'" '+((event.categories||CATEGORIES.map(x=>x.id)).includes(c.id)?'checked':'')+'> '+c.label+'</label>').join("")}
              </fieldset>
              <label>Format pertandingan<select name="editFormat">
                <option value="round_robin" ${event.format==="round_robin"?"selected":""}>Round Robin</option>
                <option value="groups_playoffs" ${event.format==="groups_playoffs"?"selected":""}>Group Stage + Playoffs</option><option value="social_round_robin" ${event.format==="social_round_robin"?"selected":""}>Social Round Robin</option>
              </select></label>
              <label>${event.format==="social_round_robin"?"Biaya pendaftaran per pemain (Rp)":"Biaya pendaftaran per tim (Rp)"}<input name="editRegistrationFee" type="number" min="0" step="1000" required value="${fee}"></label><div class="tournament-form-grid" id="tournamentEditStructureFields">
                <label id="editRrTeamCountWrap">Jumlah tim peserta<input name="editPlannedTeamCount" type="number" min="2" max="64" value="${Number(event.plannedTeamCount)||5}"></label>
                <label id="editGroupCountWrap" hidden>Jumlah grup<input name="editGroupCount" type="number" min="2" max="8" value="${Number(event.groupCount)||2}"></label>
                <label id="editTeamsPerGroupWrap" hidden>Tim per grup<input name="editTeamsPerGroup" type="number" min="2" max="16" value="${Number(event.teamsPerGroup)||3}"></label>
                <label id="editSocialPlayerCountWrap" hidden>Target jumlah pemain Social RR<input name="editSocialPlayerCount" type="number" min="10" max="40" step="2" value="${Number(event.socialConfig?.playerCount)||12}"></label>
                <label id="editSocialMatchCountWrap" hidden>Total pertandingan (otomatis)<input name="editSocialMatchCount" type="number" readonly value="${Number(event.socialConfig?.playerCount)||12}"></label>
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
    detail.querySelectorAll(".tournament-bracket-map").forEach(map=>{
      const panel=map.closest(".tournament-bracket-panel");
      const categoryText=panel?.querySelector(".tournament-bracket-header p")?.textContent||"";
      const category=(event.categories||CATEGORIES.map(c=>c.id)).find(id=>categoryText.startsWith(categoryLabel(id)));
      const keys={"Semifinal 1":"semi1","Semifinal 2":"semi2","Lower Round 1":"lower1","Lower Round 2":"lower2","Upper Final":"upperFinal","Lower Bracket Final":"lowerFinal","Grand Final":"grandFinal"};
      const matches=schedule.filter(m=>m.stage==="PLAYOFF"&&m.category===category).map(m=>({...m,_bracketKey:keys[m.round]}));
      const redraw=()=>drawPlayoffConnectors(map,matches);
      requestAnimationFrame(redraw);
      if(typeof ResizeObserver!=="undefined"){const observer=new ResizeObserver(redraw);observer.observe(map);}
    });

    $("#tournamentBack",detail)?.addEventListener("click",()=>{detail.innerHTML="";if(eventList)eventList.hidden=false;});
    $("#tournamentDeleteEvent",detail)?.addEventListener("click",async()=>{
      if(!admin)return;
      const first=confirm("Hapus tournament \""+String(event.name||"GMTC Tournament")+"\" beserta seluruh data peserta dan jadwal pertandingannya? Tindakan ini tidak dapat dibatalkan.");
      if(!first)return;
      const second=confirm("Konfirmasi terakhir: seluruh peserta, hasil skor, dan jadwal tournament ini akan dihapus. Lanjutkan?");
      if(!second)return;
      const button=$("#tournamentDeleteEvent",detail);if(button)button.disabled=true;
      try{
        const [teamDocs,matchDocs]=await Promise.all([
          getDocs(query(collection(db,"tournamentTeams"),where("tournamentId","==",tournamentId))),
          getDocs(query(collection(db,"tournamentMatches"),where("tournamentId","==",tournamentId)))
        ]);
        for(const item of teamDocs.docs)await deleteDoc(item.ref);
        for(const item of matchDocs.docs)await deleteDoc(item.ref);
        await deleteDoc(doc(db,"tournaments",tournamentId));
        invalidateTournamentCache("event:"+tournamentId);invalidateTournamentCache("teams:"+tournamentId);invalidateTournamentCache("matches:"+tournamentId);invalidateTournamentCache("list");
        alert("Tournament dan seluruh data peserta, jadwal, serta skor berhasil dihapus.");
        detail.innerHTML="";if(eventList)eventList.hidden=false;
        await loadTournamentList(profile,root);
      }catch(error){console.error("Delete tournament failed:",error);alert("Gagal menghapus tournament. Periksa koneksi dan Firestore Rules. Jika terhenti di tengah proses, sebagian data mungkin masih tersisa.");if(button)button.disabled=false;}
    });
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
    detail.querySelectorAll(".tournament-approve-seed").forEach(button=>button.addEventListener("click",async()=>{const team=socialParticipants.find(t=>t.id===button.dataset.teamId);if(!team)return;button.disabled=true;try{await updateDoc(doc(db,"tournamentTeams",team.id),{seedStatus:"APPROVED",registrationStatus:"CONFIRMED",seedVerifiedAt:serverTimestamp(),seedVerifiedBy:auth.currentUser?.uid||null,updatedAt:serverTimestamp()});invalidateTournamentCache("teams:"+tournamentId);await openTournament(tournamentId,profile,root);}catch(error){console.error(error);alert("Gagal menyetujui seed. Periksa Firestore Rules.");button.disabled=false;}}));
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
      const team=(socialFormat?socialParticipants:confirmed).find(t=>t.id===form.dataset.teamId);
      if(!team)return;
      const data=Object.fromEntries(new FormData(form));
      const socialEdit=event.format==="social_round_robin";
      const player1Name=String(data.player1Name||"").trim();
      const player2Name=socialEdit?"":String(data.player2Name||"").trim();
      const teamName=socialEdit?player1Name:String(data.teamName||"").trim();
      const seed=String(data.seed||team.seed||"").trim();
      const feedback=form.querySelector(".tournament-feedback");
      const submit=form.querySelector('button[type="submit"]');
      if(!teamName||(!socialEdit&&!player2Name)){feedback.textContent=socialEdit?"Nama pemain wajib diisi.":"Nama tim dan kedua pemain wajib diisi.";return;}
      if(!socialEdit&&player1Name.toLowerCase()===player2Name.toLowerCase()){feedback.textContent="Nama kedua pemain tidak boleh sama.";return;}
      submit.disabled=true;
      try{
        await updateDoc(doc(db,"tournamentTeams",team.id),socialEdit?{teamName:player1Name,player1Name,seed,seedStatus:"APPROVED",registrationStatus:"CONFIRMED",seedVerifiedAt:serverTimestamp(),seedVerifiedBy:auth.currentUser?.uid||null,updatedAt:serverTimestamp(),updatedBy:auth.currentUser?.uid||null}:{teamName,player1Name,player2Name,updatedAt:serverTimestamp(),updatedBy:auth.currentUser?.uid||null});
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
      const team=(socialFormat?socialParticipants:confirmed).find(t=>t.id===button.dataset.teamId);
      if(!team)return;
      const teamLabel=team.teamName||team.player1Name+" / "+team.player2Name;
      if(!confirm("Hapus tim "+teamLabel+" dari tournament? Biaya yang sudah dibayar tidak otomatis dikembalikan. Jadwal pertandingan tim ini juga akan dihapus."))return;
      button.disabled=true;
      try{
        const relatedMatches=matches.filter(m=>m.teamAId===team.id||m.teamBId===team.id);
        for(const match of relatedMatches)await deleteDoc(doc(db,"tournamentMatches",match.id));
        const guardId=team.socialIndividual?tournamentId+"_"+team.userId+"_social":team.payerId===team.userId?"admin_"+team.id:tournamentId+"_"+team.userId+"_"+team.category;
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
      if(event.format!=="social_round_robin"&&!confirmed.length){feedback.textContent="Belum ada regu terkonfirmasi.";return;}
      if(schedule.length&&event.format!=="social_round_robin"&&!confirm("Drawing baru akan menimpa jadwal dan skor yang sudah ada. Lanjutkan?"))return;
      button.disabled=true;feedback.textContent="Menyusun drawing…";
      try{
        if(event.format==="social_round_robin"){
          const targetPlayerCount=Number(event.socialConfig?.playerCount)||confirmed.length;
          const seedACount=approvedSocialConfig.seeds.find(seed=>seed.name==="Seed A")?.players.length||0;
          const seedBCount=approvedSocialConfig.seeds.find(seed=>seed.name==="Seed B")?.players.length||0;
          const expectedPerSeed=targetPlayerCount/2;
          if(!Number.isInteger(targetPlayerCount)||targetPlayerCount<10||targetPlayerCount>40||targetPlayerCount%2!==0||confirmed.length!==targetPlayerCount||seedACount!==expectedPerSeed||seedBCount!==expectedPerSeed){
            throw new Error("Komposisi drawing belum valid. Target: "+targetPlayerCount+" pemain; terverifikasi: "+confirmed.length+"/"+targetPlayerCount+"; Seed A: "+seedACount+"/"+expectedPerSeed+"; Seed B: "+seedBCount+"/"+expectedPerSeed+". Sesuaikan jumlah pemain pada Edit Tournament dan pastikan seluruh seed sudah diverifikasi.");
          }
          const drawingConfig={...approvedSocialConfig,playerCount:targetPlayerCount,matchCount:targetPlayerCount,appearances:4,seedCount:2};
          const socialMatches=buildSocialRoundRobinSchedule(drawingConfig).map(match=>({...match,tournamentId,category:"social_doubles",createdAt:serverTimestamp(),createdBy:auth.currentUser.uid}));
          const existingSocial=schedule.filter(match=>match.stage==="SOCIAL_ROUND_ROBIN");
          if(existingSocial.length&&!confirm("Generate ulang akan mengganti seluruh jadwal Social Round Robin dan menghapus skor yang sudah tersimpan. Lanjutkan?"))return;
          for(const match of existingSocial)await deleteDoc(doc(db,"tournamentMatches",match.id));
          for(const match of socialMatches)await addDoc(collection(db,"tournamentMatches"),match);
          await updateDoc(doc(db,"tournaments",tournamentId),{drawGenerated:true,drawGeneratedAt:serverTimestamp(),drawGeneratedBy:auth.currentUser.uid});
          invalidateTournamentCache("matches:"+tournamentId,"event:"+tournamentId);
          feedback.textContent=socialMatches.length+" pertandingan Social Round Robin berhasil dibuat.";
          await openTournament(tournamentId,profile,root);
          return;
        }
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
    $("#tournamentResetPlayoffs",detail)?.addEventListener("click",async()=>{
      const playoffMatches=schedule.filter(m=>m.stage==="PLAYOFF");
      if(!playoffMatches.length){alert("Belum ada data playoff yang perlu di-reset.");return;}
      if(!confirm("Reset seluruh pertandingan playoff untuk semua kategori? Semua skor dan hasil Upper/Lower Bracket hingga Grand Final akan dihapus. Hasil Group Stage tetap aman."))return;
      const button=$("#tournamentResetPlayoffs",detail),feedback=$("#tournamentDrawFeedback",detail);
      button.disabled=true;
      if($("#tournamentGeneratePlayoffs",detail))$("#tournamentGeneratePlayoffs",detail).disabled=true;
      feedback.textContent="Menghapus data playoff…";
      try{
        for(const match of playoffMatches)await deleteDoc(doc(db,"tournamentMatches",match.id));
        invalidateTournamentCache("matches:"+tournamentId);
        feedback.textContent="Playoff berhasil di-reset. Klik Generate Playoffs untuk membuat ulang dari klasemen Group Stage.";
        await openTournament(tournamentId,profile,root);
      }catch(error){
        console.error("Reset playoff failed:",error);
        feedback.textContent="Gagal reset playoff. Periksa Firestore Rules dan coba lagi.";
        button.disabled=false;
        if($("#tournamentGeneratePlayoffs",detail))$("#tournamentGeneratePlayoffs",detail).disabled=false;
      }
    });
    $("#tournamentGeneratePlayoffs",detail)?.addEventListener("click",async()=>{
      const feedback=$("#tournamentDrawFeedback",detail),button=$("#tournamentGeneratePlayoffs",detail);
      const groupMatches=schedule.filter(m=>m.stage==="GROUP");
      if(!groupMatches.length){feedback.textContent="Buat drawing Group Stage terlebih dahulu.";return;}
      if(groupMatches.some(m=>m.status!=="COMPLETED"||!m.winnerId)){feedback.textContent="Selesaikan seluruh pertandingan grup dan input skor terlebih dahulu.";return;}
      button.disabled=true;feedback.textContent="Menghitung jalur playoff…";
      try{
        const existing=schedule.filter(m=>m.stage==="PLAYOFF");
        const pending=[];
        const playerNames=(teamId)=>{const t=confirmed.find(x=>x.id===teamId);return t?[t.player1Name,t.player2Name].filter(Boolean).join(" / "):"TBD";};
        const makeMatch=(category,round,side,a,b)=>({tournamentId,category,stage:"PLAYOFF",bracketSide:side,round,teamAId:a.teamId,teamBId:b.teamId,teamAName:a.teamName||playerNames(a.teamId),teamBName:b.teamName||playerNames(b.teamId),status:"SCHEDULED",score:"",winnerId:"",scheduledDate:"",scheduledTime:"",createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});
        const winner=m=>m?.winnerId?{teamId:m.winnerId,teamName:m.winnerId===m.teamAId?m.teamAName:m.teamBName}:null;
        const loser=m=>m?.winnerId?{teamId:m.winnerId===m.teamAId?m.teamBId:m.teamAId,teamName:m.winnerId===m.teamAId?m.teamBName:m.teamAName}:null;
        for(const category of [...new Set(groupMatches.map(m=>m.category))]){
          const groupNames=[...new Set(groupMatches.filter(m=>m.category===category).map(m=>m.groupName))].sort();
          if(groupNames.length!==2)throw new Error("Playoff membutuhkan dua grup per kategori.");
          const list=existing.filter(m=>m.category===category);
          const find=round=>list.find(m=>m.round===round);
          const groupRows=groupNames.map(groupName=>{
            const gm=groupMatches.filter(m=>m.category===category&&m.groupName===groupName);
            const teams=confirmed.filter(t=>gm.some(m=>m.teamAId===t.id||m.teamBId===t.id));
            return calculateStandings(teams,gm);
          });
          if(groupRows.some(rows=>rows.length<2))throw new Error("Setiap grup harus memiliki minimal dua tim.");
          const [a,b]=groupRows;
          const syncOpeningMatch=async(round,side,teamA,teamB)=>{
            const current=find(round);
            const next=makeMatch(category,round,side,{teamId:teamA.teamId,teamName:playerNames(teamA.teamId)},{teamId:teamB.teamId,teamName:playerNames(teamB.teamId)});
            if(current){
              if(current.status==="COMPLETED"&&current.winnerId)return;
              await updateDoc(doc(db,"tournamentMatches",current.id),{teamAId:next.teamAId,teamBId:next.teamBId,teamAName:next.teamAName,teamBName:next.teamBName,status:"SCHEDULED",score:"",winnerId:"",updatedBy:auth.currentUser.uid});
            }else pending.push(next);
          };
          await syncOpeningMatch("Semifinal 1","UPPER",a[0],b[0]);
          await syncOpeningMatch("Semifinal 2","UPPER",a[1],b[1]);
          if(a[2]&&b[2])await syncOpeningMatch("Lower Round 2","LOWER_ROUND_2",a[2],b[2]);
          const semi1=find("Semifinal 1"),semi2=find("Semifinal 2");
          if(semi1?.status==="COMPLETED"&&semi2?.status==="COMPLETED"&&semi1.winnerId&&semi2.winnerId){
            if(!find("Upper Final"))pending.push(makeMatch(category,"Upper Final","UPPER_FINAL",winner(semi1),winner(semi2)));
            if(!find("Lower Round 1"))pending.push(makeMatch(category,"Lower Round 1","LOWER_ROUND_1",loser(semi1),loser(semi2)));
          }
          const lower1=find("Lower Round 1"),lower2=find("Lower Round 2");
          if(lower1?.status==="COMPLETED"&&lower2?.status==="COMPLETED"&&lower1.winnerId&&lower2.winnerId&&!find("Lower Bracket Final")){
            pending.push(makeMatch(category,"Lower Bracket Final","LOWER_FINAL",winner(lower1),winner(lower2)));
          }
          const upperFinal=find("Upper Final"),lowerFinal=find("Lower Bracket Final");
          if(upperFinal?.status==="COMPLETED"&&lowerFinal?.status==="COMPLETED"&&upperFinal.winnerId&&lowerFinal.winnerId&&!find("Grand Final")){
            pending.push(makeMatch(category,"Grand Final","GRAND_FINAL",winner(upperFinal),winner(lowerFinal)));
          }
        }
        if(!pending.length){feedback.textContent="Belum ada babak baru yang bisa dibuka. Pastikan kedua skor sudah disimpan pada setiap pertandingan yang selesai.";return;}
        for(const match of pending)await addDoc(collection(db,"tournamentMatches"),match);
        invalidateTournamentCache("matches:"+tournamentId);
        feedback.textContent=pending.length+" pertandingan / babak berhasil diperbarui.";
        await openTournament(tournamentId,profile,root);
      }catch(error){console.error(error);feedback.textContent=error.message||"Gagal menghitung playoff.";}
      finally{button.disabled=false;}
    });
    detail.querySelectorAll(".social-rr-score-form").forEach(form=>form.addEventListener("submit",async e=>{
      e.preventDefault();
      const match=schedule.find(item=>item.id===form.dataset.matchId);
      if(!match||match.stage!=="SOCIAL_ROUND_ROBIN")return;
      const scoreA=Number(form.elements.scoreA.value),scoreB=Number(form.elements.scoreB.value);
      if(!Number.isInteger(scoreA)||!Number.isInteger(scoreB)||scoreA<0||scoreB<0||scoreA===scoreB){alert("Skor harus berupa angka valid dan tidak boleh seri.");return;}
      const button=form.querySelector('button[type="submit"]');button.disabled=true;
      try{
        await updateDoc(doc(db,"tournamentMatches",match.id),{score:scoreA+"-"+scoreB,winnerSide:scoreA>scoreB?"A":"B",status:"COMPLETED",completedAt:serverTimestamp(),updatedAt:serverTimestamp(),updatedBy:auth.currentUser?.uid||null});
        invalidateTournamentCache("matches:"+tournamentId);
        await openTournament(tournamentId,profile,root);
      }catch(error){console.error("Social RR score save failed:",error);alert("Gagal menyimpan skor. Periksa Firestore Rules.");button.disabled=false;}
    }));
    detail.querySelectorAll(".bracket-score-form").forEach(form=>form.addEventListener("submit",async e=>{
      e.preventDefault();
      const match=schedule.find(item=>item.id===form.dataset.matchId);
      if(!match?.teamAId||!match?.teamBId)return;
      const scoreA=Number(form.elements.scoreA.value);
      const scoreB=Number(form.elements.scoreB.value);
      if(!Number.isInteger(scoreA)||!Number.isInteger(scoreB)||scoreA<0||scoreB<0||scoreA===scoreB){alert("Masukkan dua skor angka yang valid dan tidak boleh seri.");return;}
      const score=scoreA+"-"+scoreB,winnerId=getSingleSetScoreWinner(score,match.teamAId,match.teamBId);
      const submit=form.querySelector("button");submit.disabled=true;
      try{await updateDoc(doc(db,"tournamentMatches",match.id),{score,winnerId,status:"COMPLETED",completedAt:serverTimestamp(),updatedBy:auth.currentUser.uid});invalidateTournamentCache("matches:"+tournamentId);await openTournament(tournamentId,profile,root);}
      catch(error){console.error(error);alert("Gagal menyimpan skor. Periksa Firestore Rules.");submit.disabled=false;}
    }));
    const editForm=$("#tournamentEditForm",detail),editInput=$('input[name="editBannerFile"]',detail),editPreview=$("#tournamentEditBannerPreview",detail),editFeedback=$("#tournamentEditBannerFeedback",detail);
    $("#tournamentEditToggle",detail)?.addEventListener("click",()=>{editForm.hidden=!editForm.hidden;});
    const editFormatInput=$('select[name="editFormat"]',detail);
    const editRrWrap=$("#editRrTeamCountWrap",detail),editGroupWrap=$("#editGroupCountWrap",detail),editPerGroupWrap=$("#editTeamsPerGroupWrap",detail);
    const editSocialPlayerWrap=$("#editSocialPlayerCountWrap",detail),editSocialMatchWrap=$("#editSocialMatchCountWrap",detail);
    const editSocialPlayers=$('input[name="editSocialPlayerCount"]',detail),editSocialMatches=$('input[name="editSocialMatchCount"]',detail);
    const editCategoryPicker=$("#tournamentEditCategoryPicker",detail);
    const refreshEditSocialMatches=()=>{if(editSocialMatches&&editSocialPlayers)editSocialMatches.value=String(Number(editSocialPlayers.value)||0);};
    const refreshEditStructure=()=>{
      const grouped=editFormatInput?.value==="groups_playoffs",social=editFormatInput?.value==="social_round_robin";
      if(editCategoryPicker)editCategoryPicker.hidden=social;
      if(editRrWrap) editRrWrap.hidden=grouped||social;
      if(editGroupWrap) editGroupWrap.hidden=!grouped;
      if(editPerGroupWrap) editPerGroupWrap.hidden=!grouped;
      if(editSocialPlayerWrap)editSocialPlayerWrap.hidden=!social;
      if(editSocialMatchWrap)editSocialMatchWrap.hidden=!social;
      refreshEditSocialMatches();
    };
    editFormatInput?.addEventListener("change",refreshEditStructure);
    editSocialPlayers?.addEventListener("input",refreshEditSocialMatches);
    refreshEditStructure();
    editInput?.addEventListener("input",()=>{
      const url=bannerPath(editInput.value);
      if(editPreview) editPreview.innerHTML=url?'<img src="'+esc(url)+'" alt="Preview banner">':(editInput.value.trim()?"Nama file gambar tidak valid.":"Belum ada banner khusus event.");
    });
    editForm?.addEventListener("submit",async e=>{
      e.preventDefault();const data=Object.fromEntries(new FormData(editForm));
      const categories=data.editFormat==="social_round_robin"?[]:Array.from(editForm.querySelectorAll('input[name="editCategories"]:checked')).map(input=>input.value);
      const value=String(data.editBannerFile||"").trim(),feeValue=Number(data.editRegistrationFee);
      if(!String(data.editName||"").trim()){editFeedback.textContent="Nama tournament wajib diisi.";return;}
      if(data.editEndDate<data.editStartDate){editFeedback.textContent="Tanggal selesai tidak boleh sebelum tanggal mulai.";return;}
      if(data.editFormat!=="social_round_robin"&&!categories.length){editFeedback.textContent="Pilih minimal satu kategori pertandingan.";return;}
      const editSocialPlayerCount=Number(data.editSocialPlayerCount);
      if(data.editFormat==="social_round_robin"&&(!Number.isInteger(editSocialPlayerCount)||editSocialPlayerCount<10||editSocialPlayerCount>40||editSocialPlayerCount%2!==0)){editFeedback.textContent="Social Round Robin harus menggunakan jumlah pemain genap 10–40.";return;}
      if(!Number.isFinite(feeValue)||feeValue<0){editFeedback.textContent="Biaya pendaftaran tidak valid.";return;}
      if(value&&!validBannerFile(value)){editFeedback.textContent="Gunakan nama file gambar yang valid (.webp, .png, .jpg).";return;}
      const nextSocialConfig=data.editFormat==="social_round_robin"?{...(event.socialConfig||{}),playerCount:editSocialPlayerCount,matchCount:editSocialPlayerCount,appearances:4,seedCount:2,seeds:[{name:"Seed A",players:[]},{name:"Seed B",players:[]}]}:event.socialConfig;
      try{await updateDoc(doc(db,"tournaments",tournamentId),{name:String(data.editName).trim(),startDate:data.editStartDate,endDate:data.editEndDate,categories,format:data.editFormat,...(nextSocialConfig?{socialConfig:nextSocialConfig}:{}),plannedTeamCount:data.editFormat==="groups_playoffs"?(Number(data.editGroupCount)||2)*(Number(data.editTeamsPerGroup)||3):data.editFormat==="social_round_robin"?editSocialPlayerCount:(Number(data.editPlannedTeamCount)||5),groupCount:data.editFormat==="groups_playoffs"?(Number(data.editGroupCount)||2):0,teamsPerGroup:data.editFormat==="groups_playoffs"?(Number(data.editTeamsPerGroup)||3):(Number(data.editPlannedTeamCount)||5),registrationFee:feeValue,description:String(data.editDescription||"").trim(),notes:String(data.editNotes||"").trim(),bannerFile:value,updatedAt:serverTimestamp(),updatedBy:auth.currentUser?.uid||null});invalidateTournamentCache("event:"+tournamentId,"list");editFeedback.textContent="Tournament berhasil diperbarui.";setTimeout(()=>openTournament(tournamentId,profile,root),450);}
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
      const socialIndividual=event.format==="social_round_robin";
      const player1Name=String(socialIndividual?data.playerName:data.player1Name||"").trim();
      const player2Name=socialIndividual?"":String(data.player2Name||"").trim();
      const teamName=socialIndividual?player1Name:String(data.teamName||"").trim();
      const requestedSeed=String(data.seed||"").trim();
      if(socialIndividual){
        if(!player1Name||!["Seed A","Seed B"].includes(requestedSeed)){feedback.textContent="Isi nama pemain dan pilih Seed A atau Seed B.";return;}
        if(!admin&&socialParticipants.some(t=>t.userId===auth.currentUser.uid)){feedback.textContent="Akun ini sudah terdaftar untuk Social Round Robin.";return;}
      }else{
        if(!teamName||!player1Name||!player2Name){feedback.textContent="Lengkapi nama tim dan kedua pemain.";return;}
        if(player1Name.toLowerCase()===player2Name.toLowerCase()){feedback.textContent="Nama pemain 1 dan pemain 2 tidak boleh sama.";return;}
      }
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
        const guardRef=doc(db,"tournamentRegistrationGuards",admin?"admin_"+teamRef.id:tournamentId+"_"+userId+"_"+(socialIndividual?"social":data.category));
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
          if(!socialIndividual&&!allowedCategories.includes(data.category))throw new Error("Kategori pertandingan sudah tidak tersedia.");
          if(!admin&&guardSnap.exists())throw new Error(socialIndividual?"Akun ini sudah terdaftar untuk Social Round Robin.":"Kamu sudah mendaftarkan tim untuk kategori ini.");
          const currentFee=Number(currentEvent.registrationFee||0);
          if(!Number.isFinite(currentFee)||currentFee<=0)throw new Error("Biaya pendaftaran belum valid.");
          const userData=userSnap.data();
          const currentBalance=Number(userData.walletBalance||0);
          if(currentBalance<currentFee)throw new Error("Saldo G-WALLET tidak mencukupi. Silakan top up terlebih dahulu.");
          const newBalance=currentBalance-currentFee;
          transaction.update(userRef,{walletBalance:newBalance,totalPayment:Number(userData.totalPayment||0)+currentFee});
          transaction.set(guardRef,{userId,tournamentId,category:socialIndividual?"social_doubles":data.category,teamId:teamRef.id,status:"PAID",createdAt:serverTimestamp()});
          transaction.set(teamRef,{
            tournamentId,userId,payerId:userId,category:socialIndividual?"social_doubles":data.category,teamName,
            player1Name,player2Name,socialIndividual,seed:socialIndividual?requestedSeed:"",seedStatus:socialIndividual?(seedVerifier?"APPROVED":"PENDING"):"",registrationStatus:socialIndividual?(seedVerifier?"CONFIRMED":"PENDING_SEED"):"CONFIRMED",paymentStatus:"PAID",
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
        feedback.textContent=socialIndividual?(seedVerifier?"Registrasi berhasil. Seed langsung diverifikasi.":"Registrasi dan pembayaran berhasil. Seed menunggu verifikasi Coach/Admin."):"Registrasi berhasil. Biaya telah dipotong dari G-WALLET kamu.";
        setTimeout(()=>openTournament(tournamentId,profile,root),650);
      }catch(error){
        console.error("Tournament registration/payment failed:",error);
        feedback.textContent=error.message||"Registrasi gagal. Silakan coba lagi.";
        submit.disabled=false;submit.textContent="Daftar & Bayar dari G-WALLET";
      }
    });
  }catch(error){console.error("Tournament detail failed:",error);detail.innerHTML='<button type="button" class="tournament-back" id="tournamentDetailErrorBack">← Semua Tournament</button><div class="tournament-empty">Detail tournament gagal dimuat. Silakan coba lagi.</div>';$("#tournamentDetailErrorBack",detail)?.addEventListener("click",()=>{detail.innerHTML="";if(eventList)eventList.hidden=false;});}
}
