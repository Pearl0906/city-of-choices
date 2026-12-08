import { createWorld } from "./world.js";
import { missions, skillMeta } from "./story.js";

const $ = (id) => document.getElementById(id);
const skillNames = Object.keys(skillMeta);
const initialSkills = () => Object.fromEntries(skillNames.map((s) => [s, 35]));
let state = {
  missionIndex: 0, xp: 0, skills: initialSkills(), log: [], decisions: [],
  relationships: { maya: 0, thabo: 0, lebo: 0, amara: 0 }, flags: {}, started: false
};
let world, nearbyMission = null, currentMission = null, chosen = false, ambienceOn = false;

const startScreen = $("startScreen"), gameScreen = $("gameScreen"), dashboard = $("dashboard");
const overlay = $("dialogOverlay"), reflectionOverlay = $("reflectionOverlay");
const choiceList = $("choiceList"), feedbackPanel = $("feedbackPanel"), continueButton = $("continueButton");

function clamp(value, min = 0, max = 100) { return Math.max(min, Math.min(max, value)); }
function addLog(title, detail) {
  state.log.unshift({ title, detail });
  state.log = state.log.slice(0, 7);
  renderLog();
}
function renderSkills(container = $("skillList"), final = false) {
  container.innerHTML = "";
  skillNames.forEach((name) => {
    const value = Math.round(state.skills[name]);
    const row = document.createElement("div");
    row.className = final ? "final-skill-row" : "skill-row";
    if (final) {
      row.innerHTML = `<span>${name}</span><div class="final-meter"><span style="width:${value}%"></span></div><b>${value}</b>`;
    } else {
      row.classList.add("skill-row-interactive");
      row.setAttribute("role", "button");
      row.setAttribute("tabindex", "0");
      row.setAttribute("aria-label", `View ${name} skill insight, score ${value}`);
      row.innerHTML = `<span class="skill-icon">${skillMeta[name].icon}</span><div class="skill-info"><strong>${name}</strong><div class="skill-meter"><span style="width:${value}%;background:${skillMeta[name].color}"></span></div></div><span class="skill-score">${value} <small>↗</small></span>`;
      row.addEventListener("click", () => showDashboardDetail("SKILL INSIGHT", name, skillInsight(name, value)));
      row.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); showDashboardDetail("SKILL INSIGHT", name, skillInsight(name, value)); } });
    }
    container.appendChild(row);
  });
}
function renderLog() {
  $("eventLog").innerHTML = "";
  $("logCount").textContent = `${state.log.length} EVENTS`;
  if (!state.log.length) {
    $("eventLog").innerHTML = '<p class="empty-log">Your decisions will appear here.</p>';
    return;
  }
  state.log.forEach((event) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "log-item log-item-interactive";
    item.innerHTML = `<div><b>${escapeHtml(event.title)}</b>${escapeHtml(event.detail)}<small class="log-open-hint">VIEW EVENT ↗</small></div>`;
    item.addEventListener("click", () => showDashboardDetail("MISSION LOG", event.title, event.detail));
    $("eventLog").appendChild(item);
  });
}
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
const skillDescriptions = {
  "Communication": "Sharing information clearly, listening carefully, and choosing a respectful response. Practise by asking clarifying questions and confirming next steps.",
  "Teamwork": "Working toward shared outcomes, including others, and agreeing on ownership. Practise by asking whose input is missing and making responsibilities clear.",
  "Problem-Solving": "Defining the real problem, checking evidence, and comparing options before acting. Practise by identifying the cause before jumping to a solution.",
  "Emotional Intelligence": "Recognising emotions in yourself and others, then responding thoughtfully. Practise by pausing under pressure and considering another person's perspective.",
  "Time Management": "Prioritising work, estimating effort, and communicating deadline risks early. Practise by choosing the three most important outcomes for the day."
};
function skillInsight(name, value) {
  const band = value >= 70 ? "A current strength" : value >= 50 ? "Developing well" : "An opportunity to practise";
  return `${band} · ${value}/100. ${skillDescriptions[name] || "Keep practising this skill in realistic workplace situations."}`;
}
function showDashboardDetail(label, title, detail) {
  const panel = $("dashboardDetail");
  if (!panel) return;
  $("dashboardDetailLabel").textContent = label;
  $("dashboardDetailTitle").textContent = title;
  $("dashboardDetailText").textContent = detail;
  panel.classList.remove("hidden");
  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function updateDashboard() {
  renderSkills();
  $("xpValue").textContent = state.xp;
  $("levelChip").textContent = `LVL ${String(1 + Math.floor(state.xp / 90)).padStart(2, "0")}`;
  $("playerMood").textContent = state.missionIndex === 0 ? "Ready for the day" : state.missionIndex >= 5 ? "Day complete" : "Learning in real time";
  $("progressText").textContent = `${Math.min(state.missionIndex, 5)} / 5 missions`;
  $("progressBar").style.width = `${Math.min(state.missionIndex, 5) * 20}%`;
  renderLog();
}
function startGame() {
  state = { missionIndex: 0, xp: 0, skills: initialSkills(), log: [], decisions: [], relationships: { maya: 0, thabo: 0, lebo: 0, amara: 0 }, flags: {}, started: true };
  startScreen.classList.add("hidden");
  gameScreen.classList.remove("hidden");
  dashboard.classList.remove("hidden");
  overlay.classList.add("hidden");
  reflectionOverlay.classList.add("hidden");
  world = createWorld($("world"), {
    onNearby: (mission) => { nearbyMission = mission; $("interactPrompt").classList.toggle("hidden", !mission || mission.done); },
    onLocation: (location) => $("locationName").textContent = location.toUpperCase(),
    onInteract: (mission) => openMission(mission)
  });
  world.attachMissions(missions);
  world.setCompleted([]);
  updateDashboard();
  setScene(0);
  world.start();
}
function setScene(index) {
  const mission = missions[index];
  if (!mission) return;
  $("sceneTime").textContent = `${mission.time} · ${mission.daypart}`;
  $("sceneTitle").textContent = mission.sceneTitle;
  $("objectiveText").textContent = mission.objective;
  $("locationName").textContent = mission.location.toUpperCase();
}
function openMission(mission) {
  if (mission.done || overlay.classList.contains("hidden") === false) return;
  currentMission = mission;
  chosen = false;
  const idx = missions.indexOf(mission);
  setScene(idx);
  $("dialogTag").textContent = `MISSION 0${idx + 1} / 05`;
  $("npcAvatar").textContent = mission.npc.initial;
  $("npcName").textContent = mission.npc.name;
  $("npcRole").textContent = mission.npc.role;
  $("dialogLocation").textContent = mission.location.toUpperCase();
  $("dialogTitle").textContent = mission.title;
  $("dialogStory").textContent = mission.getStory(state);
  choiceList.innerHTML = "";
  feedbackPanel.classList.add("hidden");
  continueButton.classList.add("hidden");
  $("dialogHint").textContent = "CHOOSE A RESPONSE TO CONTINUE";
  mission.choices.forEach((choice, i) => {
    const button = document.createElement("button");
    button.className = "choice-button";
    button.innerHTML = `<span class="choice-letter">${String.fromCharCode(65 + i)}</span><span><b>${escapeHtml(choice.label)}</b><small>${escapeHtml(choice.preview)}</small></span>`;
    button.addEventListener("click", () => chooseOption(choice, i));
    choiceList.appendChild(button);
  });
  overlay.classList.remove("hidden");
}
function chooseOption(choice, index) {
  if (chosen) return;
  chosen = true;
  const effects = choice.effects;
  Object.entries(effects.skills || {}).forEach(([skill, delta]) => state.skills[skill] = clamp(state.skills[skill] + delta));
  Object.entries(effects.relationships || {}).forEach(([person, delta]) => state.relationships[person] = (state.relationships[person] || 0) + delta);
  Object.entries(effects.flags || {}).forEach(([flag, value]) => state.flags[flag] = value);
  state.xp += choice.xp;
  state.decisions.push({ mission: currentMission.id, title: currentMission.title, choice: choice.label, consequence: choice.consequence, effects: effects.skills, xp: choice.xp });
  addLog(currentMission.title, choice.log);
  $("feedbackText").textContent = choice.consequence;
  $("skillImpact").innerHTML = "";
  Object.entries(effects.skills || {}).forEach(([skill, delta]) => {
    const chip = document.createElement("span");
    chip.className = "impact-chip";
    chip.textContent = `${delta >= 0 ? "+" : ""}${delta} ${skill}`;
    $("skillImpact").appendChild(chip);
  });
  choiceList.querySelectorAll("button").forEach((button, i) => {
    button.disabled = true;
    if (i === index) button.style.borderColor = "#e27663";
    button.style.opacity = i === index ? "1" : ".47";
  });
  feedbackPanel.classList.remove("hidden");
  continueButton.classList.remove("hidden");
  $("dialogHint").textContent = "YOUR CHOICE HAS BEEN RECORDED";
  updateDashboard();
}
function continueMission() {
  if (!chosen) return;
  const idx = missions.indexOf(currentMission);
  currentMission.done = true;
  state.missionIndex = idx + 1;
  world.setCompleted(missions.filter((m) => m.done).map((m) => m.id));
  overlay.classList.add("hidden");
  if (state.missionIndex >= missions.length) {
    setTimeout(showReflection, 350);
  } else {
    const next = missions[state.missionIndex];
    world.setPlayerPosition(next.spawn.x, next.spawn.y);
    setScene(state.missionIndex);
    updateDashboard();
  }
}
function getStrongestSkill() {
  return [...skillNames].sort((a,b) => state.skills[b] - state.skills[a])[0];
}
function getGrowthSkill() {
  return [...skillNames].sort((a,b) => state.skills[a] - state.skills[b])[0];
}
function buildReflection() {
  const strong = getStrongestSkill(), growth = getGrowthSkill();
  const positive = state.decisions.filter((d) => Object.values(d.effects || {}).some((v) => v > 0)).length;
  const challenges = state.decisions.filter((d) => Object.values(d.effects || {}).some((v) => v < 0));
  const daySummary = state.decisions.map((d) => d.choice).join(" ");
  const teamworkLine = state.skills.Teamwork >= 55
    ? "You made space for other people to contribute and helped the team move forward."
    : "There were moments when shared ownership could have been stronger. Bringing people in earlier may help the whole team deliver.";
  const communicationLine = state.skills.Communication >= 55
    ? "Your choices showed that clear, respectful communication can protect trust even when the pressure rises."
    : "Some conversations could have been clearer or more curious. Try checking what the other person means before deciding how to respond.";
  const timeLine = state.skills["Time Management"] >= 55
    ? "You kept deadlines visible and made deliberate trade-offs instead of treating every task as equally urgent."
    : "Competing demands put pressure on your planning. Tomorrow, write down deadlines, estimate effort, and agree on what can move before work piles up.";
  const problemLine = state.skills["Problem-Solving"] >= 55
    ? "You looked for practical next steps instead of getting stuck on the first obstacle."
    : "When plans shifted, pausing to identify the cause and compare two workable options could make your response more effective.";
  const emotionalLine = state.skills["Emotional Intelligence"] >= 55
    ? "You showed awareness of how pressure affects people and made room for a thoughtful response."
    : "Pressure sometimes narrowed your response. A short pause, a clarifying question, and a calm reply can help you stay in control without ignoring the issue.";
  const decisions = state.decisions.map((d) => `<div class="reflection-block"><h3><span>↗</span>${escapeHtml(d.title)}</h3><p><b>You chose:</b> ${escapeHtml(d.choice)}. ${escapeHtml(d.consequence)}</p></div>`).join("");
  const recommendation = {
    "Time Management": "Before opening your inbox, list your three most important outcomes, block time for the hardest one, and tell your team early if a deadline is at risk.",
    "Teamwork": "Agree on owners and check-in times together. Ask whose input is missing before locking in a plan.",
    "Communication": "Use a simple pattern: describe what happened, explain the impact, then ask a clear question or propose a next step.",
    "Emotional Intelligence": "When you feel defensive, pause for one breath, name the concern, and respond to the feedback rather than the feeling it triggered.",
    "Problem-Solving": "Define the problem, separate facts from assumptions, compare at least two options, then communicate your chosen fallback."
  }[growth];
  return { strong, growth, positive, challenges, decisions, recommendation, teamworkLine, communicationLine, timeLine, problemLine, emotionalLine, daySummary };
}
function showReflection() {
  const r = buildReflection();
  $("reflectionBody").innerHTML = `
    <div class="reflection-block"><h3><span>✦</span>The day you built</h3><p>You navigated five connected workplace moments, from the first deadline to the final conversation. ${r.positive} of your decisions showed at least one constructive behaviour. Your choices—not a random script—shaped this report.</p></div>
    <div class="reflection-block"><h3><span>◎</span>What your choices revealed</h3><p>${r.teamworkLine} ${r.communicationLine} ${r.timeLine} ${r.problemLine} ${r.emotionalLine}</p></div>
    <div class="reflection-block"><h3><span>↗</span>Your decision trail</h3>${r.decisions}</div>
    <div class="reflection-block"><h3><span>★</span>Your strongest skill: ${r.strong}</h3><p>Your current score is ${Math.round(state.skills[r.strong])}/100. This was the strongest area in today's decision profile. Keep practising it in different situations so it becomes a reliable habit.</p></div>
    <div class="reflection-block"><h3><span>⌁</span>Your growth edge: ${r.growth}</h3><p>Your current score is ${Math.round(state.skills[r.growth])}/100. This is the skill with the most room to grow in this playthrough. It is not a fixed label—it is a useful place to start tomorrow.</p></div>`;
  renderSkills($("finalSkillList"), true);
  const badges = [];
  if (state.skills.Teamwork >= 55) badges.push(["♧","Team Builder"]);
  if (state.skills["Problem-Solving"] >= 55) badges.push(["⌘","Calm in the Chaos"]);
  if (state.skills.Communication >= 55) badges.push(["↗","Clear Signal"]);
  if (state.skills["Time Management"] >= 55) badges.push(["◷","Deadline Navigator"]);
  if (state.skills["Emotional Intelligence"] >= 55) badges.push(["♡","Steady Under Pressure"]);
  if (!badges.length) badges.push(["✦","Growth in Progress"]);
  $("badgeArea").innerHTML = badges.map(([icon,label]) => `<span class="badge"><span>${icon}</span>${label}</span>`).join("");
  $("tomorrowText").textContent = `Start with ${r.growth.toLowerCase()}: ${r.recommendation}`;
  overlay.classList.add("hidden");
  reflectionOverlay.classList.remove("hidden");
  addLevelProgressButton();
  updateDashboard();
}
function downloadReflection() {
  const r = buildReflection();
  const report = [
    "CITY OF CHOICES — END-OF-DAY REFLECTION",
    "========================================",
    `Experience points: ${state.xp}`,
    "",
    "DECISIONS",
    ...state.decisions.map((d, i) => `${i + 1}. ${d.title}\n   Choice: ${d.choice}\n   Consequence: ${d.consequence}`),
    "",
    "SKILL PROFILE",
    ...skillNames.map((s) => `${s}: ${Math.round(state.skills[s])}/100`),
    "",
    `Strongest skill: ${r.strong}`,
    `Growth edge: ${r.growth}`,
    `Tomorrow's action: ${r.recommendation}`,
    "",
    "Your code shows what you can build. Your behaviour shows who you are becoming."
  ].join("\n");
  const blob = new Blob([report], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = "city-of-choices-reflection.txt"; a.click();
  URL.revokeObjectURL(url);
}

const playerCard = document.querySelector(".player-card");
if (playerCard) {
  playerCard.setAttribute("role", "button");
  playerCard.setAttribute("tabindex", "0");
  playerCard.setAttribute("aria-label", "View player dossier details");
  const openDossier = () => showDashboardDetail("PLAYER DOSSIER", "Your professional journey", `You have earned ${state.xp} XP and completed ${Math.min(state.missionIndex, 5)} of 5 workplace missions. Your skill scores update as you make decisions. Use the skill list to explore practical ways to build each capability.`);
  playerCard.addEventListener("click", openDossier);
  playerCard.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openDossier(); } });
}
const detailClose = $("closeDashboardDetail");
if (detailClose) detailClose.addEventListener("click", () => $("dashboardDetail").classList.add("hidden"));
$("beginButton").addEventListener("click", startGame);
$("continueButton").addEventListener("click", continueMission);
$("closeDialog").addEventListener("click", () => { if (!chosen) overlay.classList.add("hidden"); });
$("restartButton").addEventListener("click", () => { missions.forEach((m) => m.done = false); startGame(); });
$("downloadReport").addEventListener("click", downloadReflection);
$("soundToggle").addEventListener("click", () => {
  ambienceOn = !ambienceOn;
  $("soundToggle").textContent = ambienceOn ? "♫ ON" : "♫";
  $("soundToggle").style.color = ambienceOn ? "var(--coral)" : "var(--cyan)";
});
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !chosen) overlay.classList.add("hidden");
});


// Four-stage professional skills journey: Trainee, Young Professional, Team Leader, Pingo.
let unlockedStage = 1;
let activeStage = 1;
let memoryCards = [], flippedCards = [], matchedPairs = 0, memoryLocked = true;
let pingoBoard = [], pingoTurn = "player", pingoOver = false;
const stageInfo = [
  { name:"Trainee", subtitle:"A Day in the Life", skill:"Communication · Emotional intelligence · Teamwork · Problem-solving", purpose:"Practise everyday workplace judgement. Your choices shape relationships, deadlines, and the way your team experiences working with you." },
  { name:"Young Professional", subtitle:"The Pattern Lab", skill:"Problem-solving · Attention to detail", purpose:"Break a complex pattern into clues, test a hypothesis, and explain your reasoning before committing to an answer." },
  { name:"Team Leader", subtitle:"The Memory Room", skill:"Attention · Planning · Teamwork", purpose:"Notice details, hold information in mind, and use a calm, systematic strategy. Leaders make better decisions when they observe before acting." },
  { name:"Pingo", subtitle:"Connect Four Challenge", skill:"Strategic thinking · Problem-solving · Emotional regulation", purpose:"Plan ahead, anticipate an opponent’s move, and adapt when the board changes. A leader considers both the immediate move and what follows." }
];
function addLevelProgressButton() {
  const actions = document.querySelector(".report-actions");
  if (!actions) return;
  let btn = document.getElementById("nextLevelButton");
  if (!btn) {
    btn = document.createElement("button");
    btn.id = "nextLevelButton"; btn.className = "primary-button";
    actions.insertBefore(btn, $("downloadReport"));
  }
  if (unlockedStage <= 3) {
    btn.textContent = `Continue to Level ${unlockedStage + 1} →`;
    btn.classList.remove("hidden");
    btn.onclick = () => openStage(unlockedStage);
  } else {
    btn.textContent = "All four levels complete ✓";
    btn.disabled = true; btn.classList.remove("hidden");
  }
}
function ensureStageUI() {
  if (document.getElementById("stageOverlay")) return;
  const el = document.createElement("div");
  el.id = "stageOverlay"; el.className = "stage-overlay hidden";
  el.innerHTML = `<section class="stage-panel"><div class="stage-top"><span class="eyebrow accent">CITY OF CHOICES · SKILLS ARCADE</span><button id="stageClose" class="text-button" aria-label="Close">✕</button></div><div id="stageContent"></div></section>`;
  document.body.appendChild(el);
  document.getElementById("stageClose").onclick = () => { el.classList.add("hidden"); reflectionOverlay.classList.remove("hidden"); };
}
function openStage(stage) {
  activeStage = stage; ensureStageUI();
  reflectionOverlay.classList.add("hidden");
  $("stageOverlay").classList.remove("hidden");
  renderStageIntro(stage);
}
function renderStageIntro(stage) {
  const info = stageInfo[stage];
  $("stageContent").innerHTML = `<p class="eyebrow">LEVEL 0${stage+1} / 04</p><h1>${info.name}<br><em>${info.subtitle}</em></h1><p class="stage-purpose">${info.purpose}</p><div class="stage-skill"><b>SKILLS PRACTISED</b><span>${info.skill}</span></div><div class="stage-instructions"><h3>Before you begin</h3>${stage===1?'<ol><li>Read the clues carefully.</li><li>Choose the missing item in each pattern.</li><li>You can take your time; accuracy matters more than speed.</li></ol>':stage===2?'<ol><li>All object cards will be shown face-up for <b>5 seconds</b>.</li><li>Watch the objects and remember where you saw each one.</li><li>Cards flip down automatically. Select two cards to find matching pairs.</li><li>Choose the number of pairs; the maximum is <b>25 object pairs</b>.</li></ol>':'<ol><li>You play as <b>red</b>; the machine plays as <b>yellow</b>.</li><li>Take turns dropping a ball into a column.</li><li>Connect four of your colour horizontally, vertically, or diagonally to win.</li><li>The machine will block obvious threats and look for winning moves.</li></ol>'}</div><button id="startStageGame" class="primary-button">Start challenge <span>↗</span></button><p class="stage-foot">This is a practice environment, not a fixed assessment of your ability.</p>`;
  document.getElementById("startStageGame").onclick = () => stage===1 ? renderPuzzle() : stage===2 ? renderMemorySetup() : renderPingo();
}
function stageHeader(title, extra="") {
  return `<div class="stage-game-head"><div><p class="eyebrow">LEVEL 0${activeStage+1} · ${stageInfo[activeStage].name.toUpperCase()}</p><h2>${title}</h2></div><span class="stage-counter">${extra}</span></div>`;
}
const puzzles = [
 {q:"A team completes 2, 4, 8, 16 tasks across four sprints. If the pattern continues, how many tasks in sprint five?",opts:["20","24","30","32"],a:3,why:"Each sprint doubles the previous result: 2 → 4 → 8 → 16 → 32."},
 {q:"Three reports take 6 minutes to review. At the same rate, how long for 8 reports?",opts:["12 minutes","16 minutes","18 minutes","24 minutes"],a:1,why:"Each report takes 2 minutes, so 8 reports take 16 minutes."},
 {q:"You discover a dashboard total differs from the source file. What should you do first?",opts:["Publish and explain later","Change the source total","Trace the data and compare definitions","Delete the dashboard"],a:2,why:"Validate the source and definitions first; changing a number without evidence hides the cause."},
 {q:"A, C, F, J, O, __. Which letter comes next?",opts:["S","T","U","V"],a:2,why:"The gaps grow by one: +2, +3, +4, +5, then +6. O + 6 = U."},
 {q:"Two tasks are urgent, but one blocks three colleagues. What is the strongest first step?",opts:["Do the easiest task","Clarify impact and dependencies, then agree priorities","Work on both at once","Wait for someone to notice"],a:1,why:"Understand dependencies and communicate priorities before committing effort."}
];
function renderPuzzle() {
  let index=0, score=0;
  const draw=()=>{
    if(index>=puzzles.length){finishStage(`Puzzle complete: ${score}/${puzzles.length}`,`You practised structured reasoning and evidence-led decisions. ${score>=4?"Excellent pattern recognition.":"Review the explanations and try another round to strengthen your approach."}`);return;}
    const p=puzzles[index];
    $("stageContent").innerHTML=stageHeader("The Pattern Lab",`Question ${index+1} of ${puzzles.length}`)+`<div class="puzzle-card"><p class="puzzle-question">${p.q}</p><div class="puzzle-options">${p.opts.map((o,i)=>`<button class="puzzle-option" data-answer="${i}">${String.fromCharCode(65+i)}. ${o}</button>`).join("")}</div><div id="puzzleFeedback" class="puzzle-feedback hidden"></div><button id="puzzleNext" class="primary-button hidden">Next question →</button></div>`;
    document.querySelectorAll(".puzzle-option").forEach(b=>b.onclick=()=>{
      if(document.querySelector(".puzzle-option:disabled"))return;
      const correct=Number(b.dataset.answer)===p.a;if(correct)score++;
      document.querySelectorAll(".puzzle-option").forEach((x,i)=>{x.disabled=true;if(i===p.a)x.classList.add("correct");else if(x===b)x.classList.add("incorrect");});
      const fb=document.getElementById("puzzleFeedback");fb.innerHTML=`<b>${correct?"Correct.":"Not quite."}</b> ${p.why}`;fb.classList.remove("hidden");
      document.getElementById("puzzleNext").classList.remove("hidden");
    });
    document.getElementById("puzzleNext").onclick=()=>{index++;draw();};
  }; draw();
}
const objectPool = ["🍎","🚲","📚","☕","🌻","🎧","🧭","🪴","⌚","🧩","💡","✉️","🎒","🪙","🖊️","🕶️","🔑","📷","🧸","🍋","⚽","🎈","🪁","🧤","🌙"];
function renderMemorySetup() {
  $("stageContent").innerHTML=stageHeader("The Memory Room","Choose your challenge")+`<div class="puzzle-card"><p class="puzzle-question">How many matching pairs would you like to practise?</p><div class="pair-picker">${[6,8,10,12,15,20,25].map(n=>`<button class="puzzle-option" data-pairs="${n}">${n} pairs <small>· ${n*2} cards</small></button>`).join("")}</div><p class="stage-foot">More pairs increase the challenge. Choose a level that feels useful.</p></div>`;
  document.querySelectorAll("[data-pairs]").forEach(b=>b.onclick=()=>startMemory(Number(b.dataset.pairs)));
}
function startMemory(pairs) {
  const chosenObjects=[...objectPool].sort(()=>Math.random()-.5).slice(0,pairs);
  memoryCards=[...chosenObjects,...chosenObjects].map((emoji,i)=>({id:i,emoji,matched:false,up:true})).sort(()=>Math.random()-.5);
  flippedCards=[];matchedPairs=0;memoryLocked=true;
  drawMemory(`Memorise the objects — 5 seconds`);
  let count=5;const tick=()=>{if(!$("stageOverlay")||$("stageOverlay").classList.contains("hidden"))return;count--;if(count>0){const c=document.getElementById("memoryCountdown");if(c)c.textContent=`Cards flip in ${count}…`;setTimeout(tick,1000);}else{memoryCards.forEach(c=>c.up=false);memoryLocked=false;drawMemory("Find the matching pairs");}};setTimeout(tick,1000);
}
function drawMemory(status) {
  $("stageContent").innerHTML=stageHeader("The Memory Room",`${matchedPairs}/${memoryCards.length/2} pairs`)+`<p id="memoryCountdown" class="memory-status">${status}</p><div class="memory-grid" style="--memory-cols:${memoryCards.length>32?10:memoryCards.length>20?8:memoryCards.length>12?6:4}">${memoryCards.map(c=>`<button class="memory-card ${c.up||c.matched?"face-up":""} ${c.matched?"matched":""}" data-card="${c.id}" ${c.matched?"disabled":""}>${c.up||c.matched?c.emoji:"?"}</button>`).join("")}</div><p class="stage-foot">Pairs matched: ${matchedPairs} · Keep a steady pace and use the positions you remember.</p>`;
  document.querySelectorAll("[data-card]").forEach(b=>b.onclick=()=>flipMemory(Number(b.dataset.card)));
}
function flipMemory(id) {
  if(memoryLocked)return;
  const card=memoryCards.find(c=>c.id===id);if(!card||card.up||card.matched)return;
  card.up=true;flippedCards.push(card);drawMemory("Choose the second card");
  if(flippedCards.length===2){
    memoryLocked=true;
    if(flippedCards[0].emoji===flippedCards[1].emoji){
      flippedCards.forEach(c=>c.matched=true);matchedPairs++;flippedCards=[];memoryLocked=false;
      drawMemory("Match found — keep going");
      if(matchedPairs===memoryCards.length/2)setTimeout(()=>finishStage("All pairs matched!",`You found all ${matchedPairs} pairs. Careful observation and a repeatable search strategy helped you keep track of information.`),450);
    } else {
      setTimeout(()=>{flippedCards.forEach(c=>c.up=false);flippedCards=[];memoryLocked=false;drawMemory("No match — try again");},750);
    }
  }
}
function renderPingo() {
  pingoBoard=Array.from({length:6},()=>Array(7).fill(0));pingoTurn="player";pingoOver=false;drawPingo("Your move — red");
}
function drawPingo(status) {
  $("stageContent").innerHTML=stageHeader("Pingo · Connect Four",pingoTurn==="player"?"RED · YOUR TURN":"YELLOW · MACHINE")+`<p class="memory-status">${status}</p><div class="pingo-board">${Array.from({length:7},(_,c)=>`<button class="pingo-drop" data-col="${c}" ${pingoOver||pingoTurn!=="player"?"disabled":""}>↓</button>`).join("")}${pingoBoard.map(row=>row.map(v=>`<div class="pingo-cell"><span class="pingo-ball ${v===1?"red":v===2?"yellow":""}"></span></div>`).join("")).join("")}</div><div class="pingo-legend"><span>🔴 You</span><span>🟡 Machine</span></div><button id="pingoReset" class="secondary-button">Restart match ↻</button>`;
  document.querySelectorAll("[data-col]").forEach(b=>b.onclick=()=>pingoMove(Number(b.dataset.col),1));
  document.getElementById("pingoReset").onclick=renderPingo;
}
function pingoDrop(board,col,player) { for(let r=5;r>=0;r--)if(!board[r][col]){board[r][col]=player;return r;}return -1; }
function pingoWinner(board,player) {
 for(let r=0;r<6;r++)for(let c=0;c<7;c++)if(board[r][c]===player){
  for(const [dr,dc] of [[0,1],[1,0],[1,1],[1,-1]]){let ok=true;for(let k=1;k<4;k++){let rr=r+dr*k,cc=c+dc*k;if(rr<0||rr>=6||cc<0||cc>=7||board[rr][cc]!==player){ok=false;break;}}if(ok)return true;}
 }return false;
}
function pingoWinningCol(player) {
 for(let c=0;c<7;c++){if(pingoBoard[0][c])continue;const copy=pingoBoard.map(r=>r.slice());pingoDrop(copy,c,player);if(pingoWinner(copy,player))return c;}return -1;
}
function pingoMove(col,player) {
 if(pingoOver||pingoTurn!=="player"||pingoBoard[0][col])return;
 pingoDrop(pingoBoard,col,1);
 if(pingoWinner(pingoBoard,1)){pingoOver=true;drawPingo("You connected four! Red wins.");setTimeout(()=>finishStage("You beat the machine!", "You planned a successful line and converted it into a win. Keep anticipating the response after each move."),650);return;}
 if(pingoBoard[0].every(Boolean)){pingoOver=true;drawPingo("A draw — the board is full.");setTimeout(()=>finishStage("A strategic draw", "Neither side connected four. A draw can still show patient defence and careful planning."),650);return;}
 pingoTurn="machine";drawPingo("Machine is thinking…");
 setTimeout(()=>{
  let c=pingoWinningCol(2);if(c<0)c=pingoWinningCol(1);
  if(c<0){const valid=[3,2,4,1,5,0,6].filter(x=>!pingoBoard[0][x]);c=valid[Math.floor(Math.random()*valid.length)];}
  pingoDrop(pingoBoard,c,2);
  if(pingoWinner(pingoBoard,2)){pingoOver=true;drawPingo("Machine connected four. Review the threats, then continue.");setTimeout(()=>finishStage("The machine won this round", "The machine found a line before you did. Strategic growth comes from reviewing the open threats and noticing which move could have changed the outcome."),650);return;}
  if(pingoBoard[0].every(Boolean)){pingoOver=true;drawPingo("A draw — the board is full.");return;}
  pingoTurn="player";drawPingo("Your move — look for a win and block yellow.");
 },500);
}
function finishStage(title, detail) {
  const earned=activeStage===1?25:activeStage===2?35:40;
  state.xp+=earned;
  const skill=activeStage===1?"Problem-Solving":activeStage===2?"Teamwork":"Problem-Solving";
  state.skills[skill]=clamp(state.skills[skill]+8);
  addLog(stageInfo[activeStage].name,title);
  unlockedStage=Math.max(unlockedStage,activeStage+1);
  $("stageContent").innerHTML=`<div class="stage-complete"><div class="complete-mark">✦</div><p class="eyebrow accent">CHALLENGE COMPLETE</p><h1>${title}</h1><p>${detail}</p><div class="stage-skill"><b>SKILL REFLECTION</b><span>+${earned} XP · ${skill} +8</span></div><div class="stage-instructions"><h3>Take this into work</h3><p>${activeStage===1?"Pause, identify the pattern or root cause, then check your conclusion against the evidence.":activeStage===2?"Observe before reacting. Use a consistent strategy and share useful information with the people around you.":"Consider your next move and the response it may create. Calmly adapt rather than committing to the first plan."}</p></div><button id="stageContinue" class="primary-button">${activeStage<3?"Continue to Level "+(activeStage+2):"Complete journey ✓"} <span>→</span></button><button id="stageExit" class="secondary-button">Return to reflection</button></div>`;
  updateDashboard();
  document.getElementById("stageContinue").onclick=()=>{
    if(activeStage<3){openStage(activeStage+1);}else{ $("stageOverlay").classList.add("hidden"); showFinalJourney(); }
  };
  document.getElementById("stageExit").onclick=()=>{ $("stageOverlay").classList.add("hidden"); reflectionOverlay.classList.remove("hidden"); addLevelProgressButton(); };
}
function showFinalJourney() {
  $("stageOverlay").classList.add("hidden");
  reflectionOverlay.classList.remove("hidden");
  const heading=document.querySelector(".reflection-report h1");
  if(heading)heading.innerHTML="Four levels.<br><em>One growing you.</em>";
  const intro=document.querySelector(".report-intro");
  if(intro)intro.textContent="You completed the City of Choices journey: workplace decisions, logic puzzles, memory matching, and a strategy match against the machine.";
  unlockedStage=4;addLevelProgressButton();updateDashboard();
}
