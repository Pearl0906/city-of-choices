import { createWorld } from "./world.js";
import { missions, skillMeta } from "./story.js";

const $ = (id) => document.getElementById(id);
const skillNames = Object.keys(skillMeta);
const initialSkills = () => Object.fromEntries(skillNames.map((s) => [s, 50]));
let state = {
  missionIndex: 0, xp: 0, skills: initialSkills(), log: [], decisions: [],
  relationships: { maya: 0, thabo: 0, lebo: 0, amara: 0 }, flags: {}, started: false
};
let world, nearbyMission = null, currentMission = null, chosen = false, ambienceOn = false;
let speechRecognition = null;
let voiceResponseRequested = false;
let characterRequestId = 0;
const accessibilityDefaults = { narration: false, dyslexia: false, largeText: false, focusReading: false, reducedMotion: false };
let accessibilityPrefs = { ...accessibilityDefaults };
try {
  accessibilityPrefs = { ...accessibilityDefaults, ...JSON.parse(localStorage.getItem("cityOfChoicesAccessibility") || "{}") };
} catch { /* Keep safe defaults when storage is unavailable or invalid. */ }

const startScreen = $("startScreen"), gameScreen = $("gameScreen"), dashboard = $("dashboard");
const overlay = $("dialogOverlay"), reflectionOverlay = $("reflectionOverlay");
const choiceList = $("choiceList"), feedbackPanel = $("feedbackPanel"), continueButton = $("continueButton");

function clamp(value, min = 0, max = 100) { return Math.max(min, Math.min(max, value)); }

function applyAccessibilityPrefs() {
  document.body.classList.toggle("dyslexia-friendly", accessibilityPrefs.dyslexia);
  document.body.classList.toggle("large-reading-text", accessibilityPrefs.largeText);
  document.body.classList.toggle("focus-reading", accessibilityPrefs.focusReading);
  document.body.classList.toggle("reduce-motion", accessibilityPrefs.reducedMotion);
  const map = { narration: "narrationSetting", dyslexia: "dyslexiaSetting", largeText: "largeTextSetting", focusReading: "simpleTextSetting", reducedMotion: "reducedMotionSetting" };
  Object.entries(map).forEach(([key, id]) => { const input = $(id); if (input) input.checked = Boolean(accessibilityPrefs[key]); });
  try { localStorage.setItem("cityOfChoicesAccessibility", JSON.stringify(accessibilityPrefs)); } catch { /* Session-only preferences still work. */ }
  updateSpeechSupportNote();
}
function updateSpeechSupportNote(message = "") {
  const note = $("speechSupportNote");
  if (!note) return;
  const hasTTS = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  const hasSTT = "SpeechRecognition" in window || "webkitSpeechRecognition" in window;
  note.textContent = message || (hasTTS && hasSTT
    ? "Voice features appear available in this browser. Microphone permission may be required."
    : hasTTS
      ? "Read-aloud is available. Voice input is not supported by this browser; use the clickable choices instead."
      : "Voice support is limited in this browser. Keyboard and clickable controls remain available.");
}
function speakText(text, force = false) {
  if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
    updateSpeechSupportNote("Read-aloud is not supported in this browser. You can still use all on-screen choices.");
    return;
  }
  if (!force && !accessibilityPrefs.narration && !voiceResponseRequested) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(String(text || ""));
  utterance.rate = 0.92;
  utterance.pitch = 1;
  utterance.lang = document.documentElement.lang || "en";
  window.speechSynthesis.speak(utterance);
}
async function askCharacterAI(message) {
  const requestId = ++characterRequestId;
  const status = $("voiceStatus");
  const replyBox = $("aiCharacterReply");
  if (status) status.textContent = "The character is thinking…";
  if (replyBox) { replyBox.classList.remove("hidden"); replyBox.textContent = "Thinking…"; }
  let requestTimeout;
  try {
    const controller = new AbortController();
    requestTimeout = setTimeout(() => controller.abort(), 22000);
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        message,
        character: $("npcName")?.textContent || "Workplace colleague",
        role: $("npcRole")?.textContent || "Colleague",
        scenario: $("dialogStory")?.textContent || "",
        mission: $("dialogTitle")?.textContent || "Emotional intelligence practice",
        choices: [...($("choiceList")?.querySelectorAll(".choice-button") || [])].map((button, index) => ({
          option: String.fromCharCode(65 + index),
          label: button.querySelector("b")?.textContent || button.innerText
        }))
      })
    });
    clearTimeout(requestTimeout);
    const data = await response.json().catch(() => ({}));
    if (requestId !== characterRequestId || overlay.classList.contains("hidden")) return;
    if (!response.ok) throw new Error(data.error || "AI service is not configured yet.");
    if (replyBox) replyBox.textContent = data.reply || "I’m listening. What would you like to try next?";
    if (status) status.textContent = "Character response ready. You can keep talking or choose a response below.";
    if (accessibilityPrefs.narration || voiceResponseRequested) speakText(data.reply || "", true);
  } catch (error) {
    clearTimeout(requestTimeout);
    if (requestId !== characterRequestId || overlay.classList.contains("hidden")) return;
    const message = error?.name === "AbortError"
      ? "The AI request timed out. Please try again."
      : (error.message || "Could not reach the AI service.");
    if (replyBox) replyBox.textContent = message;
    if (status) status.textContent = message;
  }
}
function startCharacterConversation() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const status = $("voiceStatus");
  const input = $("characterMessage");
  let receivedTranscript = false;
  if (!Recognition) {
    if (status) status.textContent = "Voice input is not supported in this browser. In Chrome, allow microphone access for this site, or type your response below.";
    input?.focus();
    return;
  }
  stopVoiceInput();
  speechRecognition = new Recognition();
  speechRecognition.lang = "en-ZA";
  speechRecognition.interimResults = true;
  speechRecognition.maxAlternatives = 1;
  speechRecognition.onstart = () => {
    $("talkToCharacterButton")?.classList.add("is-listening");
    if (status) status.textContent = "Microphone ready — speak now. Your words will appear here before I send them to the character.";
  };
  speechRecognition.onspeechstart = () => {
    if (status) status.textContent = "I can hear you…";
  };
  speechRecognition.onresult = (event) => {
    let finalTranscript = "";
    let interimTranscript = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const transcript = result?.[0]?.transcript?.trim() || "";
      if (result.isFinal) finalTranscript += transcript + " ";
      else interimTranscript += transcript + " ";
    }
    const partial = (finalTranscript || interimTranscript).trim();
    if (partial && input) input.value = partial;
    if (finalTranscript.trim()) {
      receivedTranscript = true;
      const transcript = finalTranscript.trim();
      voiceResponseRequested = true;
      if (status) status.textContent = "I heard: “" + transcript + "”. Sending it to the character…";
      stopVoiceInput();
      askCharacterAI(transcript);
    }
  };
  speechRecognition.onnomatch = () => {
    if (status) status.textContent = "I couldn't make out those words. Please try speaking a little closer to the microphone, or type your message.";
  };
  speechRecognition.onerror = (event) => {
    const messages = {
      "not-allowed": "Microphone permission was denied. Click the site controls beside the address bar, allow Microphone, then reload the page.",
      "service-not-allowed": "The browser blocked speech recognition. Allow microphone access and try again.",
      "no-speech": "I didn't detect speech. Click Talk naturally and start speaking soon after it listens.",
      "audio-capture": "No microphone was detected. Check that your microphone is connected and selected in Chrome.",
      "network": "Browser speech recognition couldn't reach its speech service. Check your internet connection and try again.",
      "aborted": "Voice listening was stopped. Click Talk naturally to try again."
    };
    if (status) status.textContent = messages[event.error] || "Voice input error (" + event.error + "). You can type your response instead.";
  };
  speechRecognition.onend = () => {
    $("talkToCharacterButton")?.classList.remove("is-listening");
    if (!receivedTranscript && status && status.textContent.startsWith("Microphone ready")) {
      status.textContent = "I didn't receive any words. Click Talk naturally, then speak clearly after the microphone starts listening.";
    } else if (!receivedTranscript && status && status.textContent === "I can hear you…") {
      status.textContent = "I heard some sound but couldn't turn it into words. Please try again or type your message.";
    }
    if (speechRecognition) speechRecognition = null;
  };
  try { speechRecognition.start(); }
  catch {
    speechRecognition = null;
    if (status) status.textContent = "The microphone could not start. Check site microphone permissions and try again.";
  }
}
function getCurrentDialogText() {
  const story = $("dialogStory")?.textContent || "";
  const choices = [...($("choiceList")?.querySelectorAll(".choice-button") || [])]
    .map((button, i) => "Option " + String.fromCharCode(65 + i) + ". " + button.innerText.replace(/\s+/g, " ").trim())
    .join(". ");
  const feedback = $("feedbackPanel") && !$("feedbackPanel").classList.contains("hidden") ? $("feedbackText").textContent : "";
  return [$("dialogTitle")?.textContent, story, choices, feedback].filter(Boolean).join(". ");
}
function stopVoiceInput() {
  if (speechRecognition) {
    const activeRecognition = speechRecognition;
    speechRecognition = null;
    activeRecognition.onresult = null;
    activeRecognition.onerror = null;
    activeRecognition.onend = null;
    try { activeRecognition.abort(); } catch { try { activeRecognition.stop(); } catch { /* Already stopped. */ } }
  }
  $("speakChoiceButton")?.classList.remove("is-listening");
  $("stageSpeakChoice")?.classList.remove("is-listening");
}
function stopAllSpeech() {
  characterRequestId += 1;
  stopVoiceInput();
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  voiceResponseRequested = false;
}
function chooseFromSpokenText(transcript) {
  const spoken = transcript.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const dialogOpen = $("dialogOverlay") && !$("dialogOverlay").classList.contains("hidden");
  const stageContent = $("stageContent");
  const answerButtons = dialogOpen
    ? [...($("choiceList")?.querySelectorAll(".choice-button") || [])]
    : [...(stageContent?.querySelectorAll(".puzzle-option[data-answer]") || [])];
  const pairButtons = !dialogOpen ? [...(stageContent?.querySelectorAll("[data-pairs]") || [])] : [];
  const memoryButtons = !dialogOpen ? [...(stageContent?.querySelectorAll("[data-card]") || [])] : [];
  const pingoButtons = !dialogOpen ? [...(stageContent?.querySelectorAll("[data-col]") || [])] : [];
  const gameType = dialogOpen ? "dialog" : answerButtons.length ? "answers" : pairButtons.length ? "pairs" : memoryButtons.length ? "memory" : pingoButtons.length ? "pingo" : "";
  const buttons = gameType === "dialog" || gameType === "answers" ? answerButtons
    : gameType === "pairs" ? pairButtons : gameType === "memory" ? memoryButtons
    : gameType === "pingo" ? pingoButtons : [];
  const status = dialogOpen ? $("voiceStatus") : $("stageVoiceStatus");
  if (!buttons.length || (dialogOpen && chosen)) {
    if (status) status.textContent = dialogOpen && chosen
      ? "Your response is already recorded. Select Continue to move on."
      : "Voice control is available while a game is active. Use the on-screen controls on this screen.";
    return false;
  }

  const letterMatch = spoken.match(/\b(?:option\s*)?([abcd])\b/);
  const numberWords = {
    one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4,
    five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7,
    eight: 8, eighth: 8, ten: 10, twelve: 12, fifteen: 15, twenty: 20, twentyfive: 25
  };
  const spokenNumber = spoken.match(/\b(1|2|3|4|5|6|7|8|10|12|15|20|25|one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh|eight|eighth|ten|twelve|fifteen|twenty|twenty five|twentyfive)\b/);
  const numericValue = spokenNumber
    ? (/^\d+$/.test(spokenNumber[1]) ? Number(spokenNumber[1]) : numberWords[spokenNumber[1].replace(/\s/g, "")])
    : null;
  let index = letterMatch ? letterMatch[1].charCodeAt(0) - 97 : null;

  if (gameType === "pairs") {
    if (index === null && numericValue !== null) {
      const exactPair = buttons.findIndex(button => Number(button.dataset.pairs) === numericValue);
      if (exactPair >= 0) index = exactPair;
    }
  } else if (gameType === "memory") {
    const cardMatch = spoken.match(/\b(?:card|tile|position)\s*(\d+|one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh|eight|eighth|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|twentyfive)\b/);
    const cardWordValues = { ...numberWords, nine: 9, ninth: 9, eleven: 11, eleventh: 11, thirteen: 13, thirteenth: 13, fourteen: 14, fourteenth: 14, sixteen: 16, sixteenth: 16, seventeen: 17, seventeenth: 17, eighteen: 18, eighteenth: 18, nineteen: 19, nineteenth: 19 };
    const value = cardMatch ? (/^\d+$/.test(cardMatch[1]) ? Number(cardMatch[1]) : cardWordValues[cardMatch[1]]) : numericValue;
    if (value !== null && value !== undefined) index = value - 1;
  } else if (gameType === "pingo") {
    const columnMatch = spoken.match(/\b(?:column|col|drop|place)\s*(?:number\s*)?(\d+|one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh)\b/);
    const value = columnMatch ? (/^\d+$/.test(columnMatch[1]) ? Number(columnMatch[1]) : numberWords[columnMatch[1]]) : numericValue;
    if (value !== null && value !== undefined) index = value - 1;
  } else if (index === null && numericValue !== null) {
    index = numericValue - 1;
  }

  if (index === null && (gameType === "dialog" || gameType === "answers")) {
    const tokens = spoken.split(" ").filter(word => word.length > 3);
    let bestScore = 0, bestIndex = -1;
    buttons.forEach((button, i) => {
      const label = button.innerText.toLowerCase();
      const score = tokens.reduce((sum, token) => sum + (label.includes(token) ? 1 : 0), 0);
      if (score > bestScore) { bestScore = score; bestIndex = i; }
    });
    if (bestScore >= 2) index = bestIndex;
  }

  if (gameType === "pairs" && index === null) {
    if (status) status.textContent = "I heard “" + transcript + "”. Say the number of pairs you want, or say Option A, Option B, and so on.";
    return false;
  }
  if (index !== null && buttons[index] && !buttons[index].disabled) {
    voiceResponseRequested = true;
    const spokenSelection = gameType === "memory" ? "card " + (index + 1)
      : gameType === "pingo" ? "column " + (index + 1)
      : gameType === "pairs" ? buttons[index].dataset.pairs + " pairs"
      : "option " + String.fromCharCode(65 + index);
    buttons[index].click();
    const freshStatus = dialogOpen ? $("voiceStatus") : $("stageVoiceStatus");
    if (freshStatus) freshStatus.textContent = "Heard “" + transcript + "” — selected " + spokenSelection + ".";
    if (dialogOpen) {
      const feedback = $("feedbackPanel") && !$("feedbackPanel").classList.contains("hidden") ? $("feedbackText")?.textContent : "";
      if (feedback) speakText(feedback, true);
    } else if (gameType === "answers") {
      const feedback = $("puzzleFeedback");
      if (feedback && !feedback.classList.contains("hidden")) speakText(feedback.innerText, true);
    }
    return true;
  }
  if (index !== null && buttons[index]?.disabled) {
    const freshStatus = dialogOpen ? $("voiceStatus") : $("stageVoiceStatus");
    if (freshStatus) freshStatus.textContent = gameType === "memory"
      ? "That card is already matched or turned over. Choose another card."
      : gameType === "pingo" ? "That column is full or it is not your turn. Choose another column."
      : "That answer has already been submitted. Continue to the next step.";
    return false;
  }
  const help = gameType === "memory" ? "Say “Card 1”, “Card 2”, or another card position."
    : gameType === "pingo" ? "Say “Column 1” through “Column 7” to drop your red ball."
    : gameType === "pairs" ? "Say how many pairs you want, for example “eight pairs”."
    : "Please say “Option A”, “Option B”, “Option C”, or “Option D”, or select a response on screen.";
  if (status) status.textContent = "I heard: “" + transcript + "”. " + help;
  speakText("I heard you. " + help, true);
  return false;
}
function startVoiceChoice() {
  const dialogOpen = $("dialogOverlay") && !$("dialogOverlay").classList.contains("hidden");
  const status = dialogOpen ? $("voiceStatus") : $("stageVoiceStatus");
  const button = dialogOpen ? $("speakChoiceButton") : $("stageSpeakChoice");
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    if (status) status.textContent = "Voice input is not supported in this browser. Please use the clickable controls.";
    updateSpeechSupportNote(status?.textContent || "Voice input is not supported in this browser.");
    return;
  }
  const stageContent = $("stageContent");
  const hasStageActions = stageContent && stageContent.querySelector(
    ".puzzle-option[data-answer], [data-pairs], [data-card], [data-col]"
  );
  if (!dialogOpen && !hasStageActions) {
    if (status) status.textContent = "Start a game first, then use the microphone to answer by voice.";
    return;
  }
  if (dialogOpen && chosen) {
    if (status) status.textContent = "Your response is already recorded. Select Continue to move on.";
    return;
  }
  stopVoiceInput();
  speechRecognition = new Recognition();
  speechRecognition.lang = "en-ZA";
  speechRecognition.interimResults = true;
  speechRecognition.maxAlternatives = 1;
  let choiceTranscriptHandled = false;
  const gameHelp = dialogOpen || stageContent?.querySelector(".puzzle-option[data-answer]")
    ? "say Option A, Option B, Option C, or Option D"
    : stageContent?.querySelector("[data-pairs]") ? "say how many pairs you want, such as eight pairs"
    : stageContent?.querySelector("[data-card]") ? "say Card 1, Card 2, or another card position"
    : "say Column 1 through Column 7 to drop your ball";
  speechRecognition.onstart = () => {
    button?.classList.add("is-listening");
    if (status) status.textContent = "Listening… " + gameHelp + ".";
  };
  speechRecognition.onspeechstart = () => {
    if (status) status.textContent = "I can hear you… " + gameHelp + ".";
  };
  speechRecognition.onresult = (event) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i]?.[0]?.transcript?.trim() || "";
      if (event.results[i].isFinal && transcript && !choiceTranscriptHandled) {
        choiceTranscriptHandled = true;
        chooseFromSpokenText(transcript);
        return;
      }
      if (!event.results[i].isFinal) interim += transcript + " ";
    }
    if (interim.trim() && status) status.textContent = "I heard: “" + interim.trim() + "”. Keep going…";
  };
  speechRecognition.onerror = (event) => {
    const messages = {
      "not-allowed": "Microphone permission is blocked. In Chrome, open the site controls beside the address bar, set Microphone to Allow, and try again.",
      "service-not-allowed": "The browser's speech service is blocked. Check Chrome microphone permission and try again.",
      "no-speech": "No speech was detected. Click the microphone again, wait for “Listening…”, then speak your choice clearly. If it repeats, check Windows Settings → System → Sound → Input and Chrome site microphone permission.",
      "audio-capture": "No microphone audio is available. Check Windows Settings → System → Sound → Input and select your working microphone.",
      "network": "The browser could not reach its speech-recognition service. Check your internet connection and try again.",
      "aborted": "Voice listening was stopped. Click the microphone to try again."
    };
    if (status) status.textContent = messages[event.error] || "Voice input error (" + event.error + "). You can use the on-screen controls instead.";
  };
  speechRecognition.onend = () => {
    $("speakChoiceButton")?.classList.remove("is-listening");
    $("stageSpeakChoice")?.classList.remove("is-listening");
    if (speechRecognition) speechRecognition = null;
  };
  try { speechRecognition.start(); }
  catch {
    speechRecognition = null;
    if (status) status.textContent = "The microphone could not start. Try again or use the on-screen controls.";
  }
}
function addLog(title, detail) {
  state.log.unshift({ title, detail });
  state.log = state.log.slice(0, 7);
  renderLog();
}
function renderSkills(container = $("skillList"), final = false) {
  container.innerHTML = "";
  const hasEvidence = state.decisions.length > 0;
  if (!hasEvidence && !final) {
    const note = document.createElement("p");
    note.className = "skills-unassessed";
    note.textContent = "Not yet assessed";
    container.appendChild(note);
    const explanation = document.createElement("p");
    explanation.className = "skills-assessment-note";
    explanation.textContent = "Your practice indicators will appear after your first workplace decision.";
    container.appendChild(explanation);
    return;
  }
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
      row.setAttribute("aria-label", `View ${name} practice indicator, score ${value}`);
      row.innerHTML = `<span class="skill-icon">${skillMeta[name].icon}</span><div class="skill-info"><strong>${name}</strong><div class="skill-meter"><span style="width:${value}%;background:${skillMeta[name].color}"></span></div></div><span class="skill-score">${value} <small>↗</small></span>`;
      row.addEventListener("click", () => showDashboardDetail("PRACTICE INDICATOR", name, skillInsight(name, value) + " This is a game-based learning indicator, not a validated psychological assessment."));
      row.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); showDashboardDetail("PRACTICE INDICATOR", name, skillInsight(name, value) + " This is a game-based learning indicator, not a validated psychological assessment."); } });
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
  "Self-Awareness": "Notice and name your own emotions, triggers, assumptions, and impact. Practise by asking: what am I feeling, and what is this reaction telling me?",
  "Self-Regulation": "Create space between a feeling and an action. Practise a short pause, steady breathing, and a response that serves the situation rather than the impulse.",
  "Empathy": "Consider another person's feelings and context without assuming you know exactly what they think. Practise listening, checking your interpretation, and asking open questions.",
  "Relationship Management": "Navigate disagreement, communicate needs respectfully, repair tension, and agree next steps. Practise describing impact without blame and listening to the response.",
  "Emotional Resilience": "Recover from stress, setbacks, and feedback while staying open to learning. Practise separating one difficult moment from your overall worth and identifying a useful next step."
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
  stopAllSpeech();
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
  stopAllSpeech();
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
  $("voiceStatus").textContent = "";
  $("aiCharacterReply")?.classList.add("hidden");
  if ($("aiCharacterReply")) $("aiCharacterReply").textContent = "";
  if ($("characterMessage")) $("characterMessage").value = "";
  voiceResponseRequested = false;
  if (accessibilityPrefs.narration) speakText(getCurrentDialogText(), true);
}
function choiceCoaching(choice) {
  const effects = choice.effects?.skills || {};
  const entries = Object.entries(effects).sort((a, b) => b[1] - a[1]);
  const strongest = entries[0];
  const practice = {
    "Self-Awareness": "Before you act, name the emotion you notice and separate what you know from what you are assuming.",
    "Self-Regulation": "Pause for one breath, then choose a response that serves the situation rather than the first impulse.",
    "Empathy": "Ask one open question and reflect the other person's concern before offering a solution.",
    "Relationship Management": "Describe the impact without blame, then agree on one clear next step together.",
    "Emotional Resilience": "Treat feedback as information, ask for a concrete example, and choose one behaviour to practise."
  };
  const focus = strongest?.[0] || "Self-Awareness";
  const impact = strongest?.[1] || 0;
  const signal = impact > 0 ? "This response practises " + focus.toLowerCase() + "." : impact < 0 ? "This is a chance to practise " + focus.toLowerCase() + " in your next response." : "Notice the impact this response has on trust, clarity, and the next conversation.";
  return { focus, signal, practice: practice[focus] || practice["Self-Awareness"] };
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
  let coaching = $("choiceCoaching");
  if (!coaching) {
    coaching = document.createElement("div");
    coaching.id = "choiceCoaching";
    coaching.className = "choice-coaching";
    coaching.setAttribute("aria-live", "polite");
    feedbackPanel.appendChild(coaching);
  }
  const lesson = choiceCoaching(choice);
  coaching.innerHTML = '<p class="coaching-label">DAY 1 LEARNING MOMENT</p><p><strong>What to notice:</strong> ' + escapeHtml(lesson.signal) + '</p><p><strong>Try this in real life:</strong> ' + escapeHtml(lesson.practice) + '</p>';
  feedbackPanel.classList.remove("hidden");
  continueButton.classList.remove("hidden");
  $("dialogHint").textContent = "YOUR CHOICE HAS BEEN RECORDED";
  updateDashboard();
  if (accessibilityPrefs.narration || voiceResponseRequested) speakText(choice.consequence + " You can continue when you are ready.", true);
  voiceResponseRequested = false;
}
function continueMission() {
  if (!chosen) return;
  stopAllSpeech();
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
  const decisions = state.decisions.map((d) => `<div class="reflection-block"><h3><span>↗</span>${escapeHtml(d.title)}</h3><p><b>You chose:</b> ${escapeHtml(d.choice)}. ${escapeHtml(d.consequence)}</p></div>`).join("");
  const insights = {
    "Self-Awareness": state.skills["Self-Awareness"] >= 55
      ? "You noticed how your own reactions and assumptions can shape a conversation."
      : "Before responding, try naming the emotion or assumption you notice in yourself. Awareness gives you more choices.",
    "Self-Regulation": state.skills["Self-Regulation"] >= 55
      ? "You often created space to respond deliberately instead of acting on the first impulse."
      : "When pressure rises, pause for one breath before replying. You can acknowledge urgency without letting it choose your response.",
    "Empathy": state.skills.Empathy >= 55
      ? "You made room for other people's concerns and checked their perspective before deciding."
      : "Ask one open question and reflect back what you heard before offering your own solution.",
    "Relationship Management": state.skills["Relationship Management"] >= 55
      ? "You used respectful, clear responses to protect trust and move difficult conversations forward."
      : "Describe what happened and its impact without blaming character. Then ask a question that helps agree the next step.",
    "Emotional Resilience": state.skills["Emotional Resilience"] >= 55
      ? "You stayed open to learning and looked for a constructive next step when the day became difficult."
      : "Treat feedback or a setback as information, not a verdict on you. Ask for an example and choose one thing to practise."
  };
  const recommendation = {
    "Self-Awareness": "Before your next difficult conversation, write down what you are feeling, what triggered it, and what you know versus assume.",
    "Self-Regulation": "When pressure rises, take one slow breath, name the immediate concern, and choose your next sentence deliberately.",
    "Empathy": "In your next conversation, ask an open question, listen without interrupting, and reflect back the concern before responding.",
    "Relationship Management": "Describe the situation and its impact without blame, then agree on one specific next step with the other person.",
    "Emotional Resilience": "After feedback, identify one useful point, ask for an example if needed, and choose one behaviour to practise."
  }[growth];
  return { strong, growth, positive, challenges, decisions, recommendation, insights };
}
function showReflection() {
  const r = buildReflection();
  $("reflectionBody").innerHTML = `
    <div class="reflection-block"><h3><span>✦</span>The day you built</h3><p>You navigated five connected workplace moments involving pressure, mistakes, disagreement, trust, and feedback. ${r.positive} of your decisions showed at least one constructive behaviour. Your choices—not a random script—shaped this report.</p></div>
    <div class="reflection-block"><h3><span>◎</span>What your choices revealed</h3><p>${r.insights["Self-Awareness"]} ${r.insights["Self-Regulation"]} ${r.insights.Empathy} ${r.insights["Relationship Management"]} ${r.insights["Emotional Resilience"]}</p></div>
    <div class="reflection-block"><h3><span>↗</span>Your decision trail</h3>${r.decisions}</div>
    <div class="reflection-block"><h3><span>★</span>Your strongest EI capability: ${r.strong}</h3><p>Your current indicator is ${Math.round(state.skills[r.strong])}/100. This was the strongest area in today's decisions, not a fixed measure of who you are. Keep practising it in different situations so it becomes a reliable habit.</p></div>
    <div class="reflection-block"><h3><span>⌁</span>Your EI practice opportunity: ${r.growth}</h3><p>Your current indicator is ${Math.round(state.skills[r.growth])}/100. This is the capability to practise next in this playthrough. It is not a fixed label—it is a useful place to start tomorrow.</p></div>`;
  renderSkills($("finalSkillList"), true);
  const badges = [];
  if (state.skills.Empathy >= 55) badges.push(["♧","Team Builder"]);
  if (state.skills["Emotional Resilience"] >= 55) badges.push(["⌘","Calm in the Chaos"]);
  if (state.skills["Relationship Management"] >= 55) badges.push(["↗","Clear Signal"]);
  if (state.skills["Self-Regulation"] >= 55) badges.push(["◷","Deadline Navigator"]);
  if (state.skills["Self-Awareness"] >= 55) badges.push(["♡","Steady Under Pressure"]);
  if (!badges.length) badges.push(["✦","Growth in Progress"]);
  $("badgeArea").innerHTML = badges.map(([icon,label]) => `<span class="badge"><span>${icon}</span>${label}</span>`).join("");
  $("tomorrowText").textContent = `Practise ${r.growth.toLowerCase()}: ${r.recommendation}`;
  overlay.classList.add("hidden");
  reflectionOverlay.classList.remove("hidden");
  addLevelProgressButton();
  updateDashboard();
}
function downloadReflection() {
  const r = buildReflection();
  const report = [
    "CITY OF CHOICES — DAY 1 EMOTIONAL INTELLIGENCE REFLECTION",
    "========================================",
    `Experience points: ${state.xp}`,
    "",
    "DECISIONS",
    ...state.decisions.map((d, i) => `${i + 1}. ${d.title}\n   Choice: ${d.choice}\n   Consequence: ${d.consequence}`),
    "",
    "SKILL PROFILE — GAME-BASED LEARNING INDICATORS, NOT A VALIDATED PSYCHOLOGICAL ASSESSMENT",
    ...skillNames.map((s) => `${s}: ${Math.round(state.skills[s])}/100`),
    "",
    `Strongest skill: ${r.strong}`,
    `Growth edge: ${r.growth}`,
    `Day 1 practice action: ${r.recommendation}`,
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
  const openDossier = () => showDashboardDetail("DAY 1 · PLAYER DOSSIER", "Your professional journey", `You have earned ${state.xp} XP and completed ${Math.min(state.missionIndex, 5)} of 5 workplace missions. Skill indicators remain unassessed until you make your first workplace decision, then update as you play. These are game-based learning indicators, not a validated psychological assessment.`);
  playerCard.addEventListener("click", openDossier);
  playerCard.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openDossier(); } });
}
const detailClose = $("closeDashboardDetail");
if (detailClose) detailClose.addEventListener("click", () => $("dashboardDetail").classList.add("hidden"));
$("beginButton").addEventListener("click", startGame);
$("continueButton").addEventListener("click", continueMission);
$("closeDialog").addEventListener("click", () => {
  stopAllSpeech();
  if (!chosen) overlay.classList.add("hidden");
});
$("restartButton").addEventListener("click", () => { missions.forEach((m) => m.done = false); startGame(); });
$("downloadReport").addEventListener("click", downloadReflection);
$("accessibilityToggle").addEventListener("click", () => {
  const panel = $("accessibilityPanel");
  const opening = panel.classList.contains("hidden");
  panel.classList.toggle("hidden", !opening);
  $("accessibilityToggle").setAttribute("aria-expanded", String(opening));
  if (opening) $("closeAccessibility").focus();
});
$("closeAccessibility").addEventListener("click", () => {
  $("accessibilityPanel").classList.add("hidden");
  $("accessibilityToggle").setAttribute("aria-expanded", "false");
  $("accessibilityToggle").focus();
});
[
  ["narrationSetting", "narration"], ["dyslexiaSetting", "dyslexia"], ["largeTextSetting", "largeText"],
  ["simpleTextSetting", "focusReading"], ["reducedMotionSetting", "reducedMotion"]
].forEach(([id, key]) => $(id).addEventListener("change", (event) => {
  accessibilityPrefs[key] = event.target.checked;
  applyAccessibilityPrefs();
  if (key === "narration" && accessibilityPrefs.narration && !$("dialogOverlay").classList.contains("hidden")) speakText(getCurrentDialogText(), true);
  else if (key === "narration" && !accessibilityPrefs.narration && "speechSynthesis" in window) window.speechSynthesis.cancel();
}));
$("readDialogButton").addEventListener("click", () => speakText(getCurrentDialogText(), true));
$("speakChoiceButton").addEventListener("click", startVoiceChoice);
$("talkToCharacterButton").addEventListener("click", startCharacterConversation);
$("sendCharacterMessage").addEventListener("click", () => {
  const message = $("characterMessage")?.value?.trim();
  if (!message) {
    $("voiceStatus").textContent = "Type a message first, or use Talk naturally.";
    $("characterMessage")?.focus();
    return;
  }
  voiceResponseRequested = true;
  askCharacterAI(message);
});
$("characterMessage").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    $("sendCharacterMessage").click();
  }
});
document.addEventListener("click", (event) => {
  if (event.target.closest("#stageReadAloud")) {
    const area = $("stageContent");
    if (area) {
      const clone = area.cloneNode(true);
      clone.querySelectorAll(".stage-voice-controls,button").forEach((node) => node.remove());
      speakText(clone.innerText || clone.textContent, true);
    }
  }
  if (event.target.closest("#stageSpeakChoice")) startVoiceChoice();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("accessibilityPanel").classList.contains("hidden")) {
    $("accessibilityPanel").classList.add("hidden");
    $("accessibilityToggle").setAttribute("aria-expanded", "false");
  }
});
applyAccessibilityPrefs();
$("soundToggle").addEventListener("click", () => {
  ambienceOn = !ambienceOn;
  $("soundToggle").textContent = ambienceOn ? "♫ ON" : "♫";
  $("soundToggle").style.color = ambienceOn ? "var(--coral)" : "var(--cyan)";
});
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !chosen) {
    stopAllSpeech();
    overlay.classList.add("hidden");
  }
});


// Four-stage professional skills journey: Trainee, Young Professional, Team Leader, Pingo.
let unlockedStage = 1;
let activeStage = 1;
let memoryCards = [], flippedCards = [], matchedPairs = 0, memoryLocked = true;
let pingoBoard = [], pingoTurn = "player", pingoOver = false, pingoDifficulty = "medium";
const stageInfo = [
  { name:"Trainee", subtitle:"The EI Workday", skill:"Self-awareness · Self-regulation · Empathy · Relationship management · Resilience", purpose:"Explore how your emotions, assumptions, and responses affect trust, conflict, and collaboration across five connected workplace moments." },
  { name:"Young Professional", subtitle:"The Emotion Lab", skill:"Self-awareness · Self-regulation · Empathy · Resilience", purpose:"Practise noticing triggers, separating facts from assumptions, listening with curiosity, and responding constructively to feedback." },
  { name:"Team Leader", subtitle:"Read the Room", skill:"Empathy · Emotional cues · Checking assumptions", purpose:"Match emotion cues while remembering that expressions are clues, not proof. In real conversations, ask people how they feel instead of guessing." },
  { name:"Pingo", subtitle:"Pause Before You Play", skill:"Patience · Frustration tolerance · Recovery", purpose:"Use Connect Four to practise pausing, adapting, and recovering after setbacks. The outcome of the game does not determine your emotional intelligence." }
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
  document.getElementById("stageClose").onclick = () => {
    stopAllSpeech();
    el.classList.add("hidden");
    reflectionOverlay.classList.remove("hidden");
  };
}
function openStage(stage) {
  stopAllSpeech();
  activeStage = stage; ensureStageUI();
  reflectionOverlay.classList.add("hidden");
  $("stageOverlay").classList.remove("hidden");
  renderStageIntro(stage);
}
function renderStageIntro(stage) {
  const info = stageInfo[stage];
  $("stageContent").innerHTML = `<p class="eyebrow">LEVEL 0${stage+1} / 04</p><h1>${info.name}<br><em>${info.subtitle}</em></h1><p class="stage-purpose">${info.purpose}</p><div class="stage-skill"><b>EI CAPABILITIES PRACTISED</b><span>${info.skill}</span></div><div class="stage-instructions"><h3>Before you begin</h3>${stage===1?'<ol><li>Read each workplace scenario carefully.</li><li>Choose the response that shows awareness, curiosity, or regulation.</li><li>Read the explanation, even if you chose a different answer.</li></ol>':stage===2?'<ol><li>All emotion-cue cards will be shown face-up for <b>5 seconds</b>.</li><li>Notice each cue and remember where you saw it.</li><li>Cards flip down automatically. Select two cards to find matching pairs.</li><li>Choose the number of pairs; the maximum is <b>25 pairs</b>.</li><li>In real life, a facial expression alone cannot tell you exactly what someone feels.</li></ol>':'<ol><li>You play as <b>red</b>; the machine plays as <b>yellow</b>.</li><li>Take turns dropping a ball into a column.</li><li>Connect four of your colour horizontally, vertically, or diagonally to win.</li><li>Notice impatience or frustration if it appears. Pause and adapt; winning is not an EI score.</li></ol>'}</div><button id="startStageGame" class="primary-button">Start challenge <span>↗</span></button><p class="stage-foot">This is a practice environment, not a fixed assessment of your emotional intelligence.</p>`;
  document.getElementById("startStageGame").onclick = () => stage===1 ? renderPuzzle() : stage===2 ? renderMemorySetup() : renderPingo();
}
function stageHeader(title, extra="") {
  return `<div class="stage-game-head"><div><p class="eyebrow">LEVEL 0${activeStage+1} · ${stageInfo[activeStage].name.toUpperCase()}</p><h2>${title}</h2></div><span class="stage-counter">${extra}</span></div><div class="stage-voice-controls"><button type="button" class="secondary-button" id="stageReadAloud">🔊 Read this screen aloud</button><button type="button" class="secondary-button" id="stageSpeakChoice">🎙 Speak an answer</button><span id="stageVoiceStatus" aria-live="polite"></span></div>`;
}
const puzzles = [
 {q:"A teammate replies sharply when you ask about a delay. What is the most emotionally intelligent first step?",opts:["Tell them to calm down","Notice your own reaction and ask what is happening","Assume they are being disrespectful","Complain to the team lead immediately"],a:1,why:"Notice your own reaction first, then ask a curious, non-accusatory question. A sharp reply may signal stress, but it does not tell you the whole story."},
 {q:"You feel embarrassed after a manager points out a mistake. Which response shows self-regulation?",opts:["Explain why it was not your fault","Stay silent and avoid the manager","Take a breath, listen, and ask what to correct first","Promise it will never happen again"],a:2,why:"A brief pause helps you respond rather than react. Listening and clarifying the next step turns discomfort into useful action."},
 {q:"Two colleagues disagree and both say they are not being heard. What would show empathy?",opts:["Choose the person you agree with","Ask each person to explain their concern and reflect back what you heard","Tell them to stop taking it personally","Leave them to sort it out"],a:1,why:"Reflective listening helps people feel understood without requiring you to agree with either position."},
 {q:"A colleague misses a deadline. You do not know why. Which statement separates facts from assumptions?",opts:["You clearly do not care about this project","You missed the agreed deadline; is something blocking the work?","You always leave things to the last minute","I knew I could not rely on you"],a:1,why:"Describe the observable event and ask an open question. Avoid turning one event into a judgement about someone's character."},
 {q:"You receive feedback that feels unfair. What is the most resilient response?",opts:["Reject it immediately","Accept every word as completely true","Ask for a specific example, consider it, and decide what you can learn","Avoid future feedback conversations"],a:2,why:"Resilience is not agreeing with everything. It means staying open long enough to understand the feedback, test it, and choose a constructive next step."}
];
function renderPuzzle() {
  let index=0, score=0;
  const draw=()=>{
    if(index>=puzzles.length){finishStage(`Puzzle complete: ${score}/${puzzles.length}`,`You practised noticing emotional cues, checking assumptions, and choosing a thoughtful response. ${score>=4?"Strong emotional awareness.":"Review the explanations and try another round to strengthen your approach."}`);return;}
    const p=puzzles[index];
    $("stageContent").innerHTML=stageHeader("The Emotion Lab",`Question ${index+1} of ${puzzles.length}`)+`<div class="puzzle-card"><p class="puzzle-question">${p.q}</p><div class="puzzle-options">${p.opts.map((o,i)=>`<button class="puzzle-option" data-answer="${i}">${String.fromCharCode(65+i)}. ${o}</button>`).join("")}</div><div id="puzzleFeedback" class="puzzle-feedback hidden"></div><button id="puzzleNext" class="primary-button hidden">Next question →</button></div>`;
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
const objectPool = ["😟","😤","😌","🥹","😳","🤔","😊","😔","😬","😮","😕","😎","🙁","😠","😶","🥰","😥","😇","😣","🙂","😨","😴","😏","😭","🤗"];
function renderMemorySetup() {
  $("stageContent").innerHTML=stageHeader("Read the Room","Choose your emotional-cue challenge")+`<div class="puzzle-card"><p class="puzzle-question">How many emotional-cue pairs would you like to practise?</p><div class="pair-picker">${[6,8,10,12,15,20,25].map(n=>`<button class="puzzle-option" data-pairs="${n}">${n} pairs <small>· ${n*2} cards</small></button>`).join("")}</div><p class="stage-foot">More pairs increase the challenge. The aim is careful observation, not guessing how someone feels.</p></div>`;
  document.querySelectorAll("[data-pairs]").forEach(b=>b.onclick=()=>startMemory(Number(b.dataset.pairs)));
}
function startMemory(pairs) {
  const chosenObjects=[...objectPool].sort(()=>Math.random()-.5).slice(0,pairs);
  memoryCards=[...chosenObjects,...chosenObjects].map((emoji,i)=>({id:i,emoji,matched:false,up:true})).sort(()=>Math.random()-.5);
  flippedCards=[];matchedPairs=0;memoryLocked=true;
  drawMemory(`Observe the emotional cues — 5 seconds`);
  let count=5;const tick=()=>{if(!$("stageOverlay")||$("stageOverlay").classList.contains("hidden"))return;count--;if(count>0){const c=document.getElementById("memoryCountdown");if(c)c.textContent=`Cards flip in ${count}…`;setTimeout(tick,1000);}else{memoryCards.forEach(c=>c.up=false);memoryLocked=false;drawMemory("Match the emotional cues");}};setTimeout(tick,1000);
}
function drawMemory(status) {
  $("stageContent").innerHTML=stageHeader("Read the Room",`${matchedPairs}/${memoryCards.length/2} pairs`)+`<p id="memoryCountdown" class="memory-status">${status}</p><div class="memory-grid" style="--memory-cols:${memoryCards.length>32?10:memoryCards.length>20?8:memoryCards.length>12?6:4}">${memoryCards.map(c=>`<button class="memory-card ${c.up||c.matched?"face-up":""} ${c.matched?"matched":""}" data-card="${c.id}" ${c.matched?"disabled":""}>${c.up||c.matched?c.emoji:"?"}</button>`).join("")}</div><p class="stage-foot">Pairs matched: ${matchedPairs} · Use the positions you remember, and treat each cue as a possibility rather than a certainty.</p>`;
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
  $("stageContent").innerHTML=stageHeader("Pause Before You Play · Pingo","Choose difficulty")+`<div class="puzzle-card"><p class="puzzle-question">How challenging should the machine be?</p><div class="puzzle-options"><button class="puzzle-option" data-difficulty="easy"><b>Easy</b><br><small>Practise the basics</small></button><button class="puzzle-option" data-difficulty="medium"><b>Medium</b><br><small>Plans ahead and blocks threats</small></button><button class="puzzle-option" data-difficulty="hard"><b>Hard</b><br><small>Searches several moves ahead</small></button></div><p class="stage-foot">You play red. The machine plays yellow. You can change difficulty at any time by restarting.</p></div>`;
  document.querySelectorAll("[data-difficulty]").forEach(b=>b.onclick=()=>startPingoMatch(b.dataset.difficulty));
}
function startPingoMatch(difficulty=pingoDifficulty) {
  pingoDifficulty=difficulty;
  pingoBoard=Array.from({length:6},()=>Array(7).fill(0));pingoTurn="player";pingoOver=false;
  drawPingo("Your move — red. Difficulty: "+pingoDifficulty[0].toUpperCase()+pingoDifficulty.slice(1)+".");
}
function drawPingo(status) {
  $("stageContent").innerHTML=stageHeader("Pause Before You Play · Pingo",pingoTurn==="player"?"RED · YOUR TURN":"YELLOW · MACHINE")+`<p class="memory-status">${status}</p><p class="stage-foot">Difficulty: <b>${pingoDifficulty[0].toUpperCase()+pingoDifficulty.slice(1)}</b></p><div class="pingo-board">${Array.from({length:7},(_,c)=>`<button class="pingo-drop" data-col="${c}" ${pingoOver||pingoTurn!=="player"?"disabled":""}>↓</button>`).join("")}${pingoBoard.map(row=>row.map(v=>`<div class="pingo-cell"><span class="pingo-ball ${v===1?"red":v===2?"yellow":""}"></span></div>`).join("")).join("")}</div><div class="pingo-legend"><span>🔴 You</span><span>🟡 Machine</span></div><button id="pingoReset" class="secondary-button">Restart match ↻</button><button id="pingoChangeDifficulty" class="secondary-button">Change difficulty</button>`;
  document.querySelectorAll("[data-col]").forEach(b=>b.onclick=()=>pingoMove(Number(b.dataset.col),1));
  document.getElementById("pingoReset").onclick=()=>startPingoMatch(pingoDifficulty);
  document.getElementById("pingoChangeDifficulty").onclick=renderPingo;
}
function pingoDrop(board,col,player) { for(let r=5;r>=0;r--)if(!board[r][col]){board[r][col]=player;return r;}return -1; }
function pingoWinner(board,player) {
 for(let r=0;r<6;r++)for(let c=0;c<7;c++)if(board[r][c]===player){
  for(const [dr,dc] of [[0,1],[1,0],[1,1],[1,-1]]){let ok=true;for(let k=1;k<4;k++){let rr=r+dr*k,cc=c+dc*k;if(rr<0||rr>=6||cc<0||cc>=7||board[rr][cc]!==player){ok=false;break;}}if(ok)return true;}
 }return false;
}
function pingoWinningCol(player, board=pingoBoard) {
 for(let c=0;c<7;c++){if(board[0][c])continue;const copy=board.map(r=>r.slice());pingoDrop(copy,c,player);if(pingoWinner(copy,player))return c;}return -1;
}
const pingoColumnOrder = [3,2,4,1,5,0,6];
function pingoValidCols(board) { return pingoColumnOrder.filter(c=>!board[0][c]); }
function pingoEvaluate(board) {
  let score=0;
  for(let r=0;r<6;r++)if(board[r][3]===2)score+=4;else if(board[r][3]===1)score-=4;
  const scoreWindow=(cells)=>{
    const machine=cells.filter(v=>v===2).length, human=cells.filter(v=>v===1).length, empty=cells.filter(v=>v===0).length;
    if(machine&&human)return 0;
    if(machine===4)return 100000;
    if(human===4)return -100000;
    if(machine===3&&empty===1)return 120;
    if(machine===2&&empty===2)return 18;
    if(machine===1&&empty===3)return 3;
    if(human===3&&empty===1)return -150;
    if(human===2&&empty===2)return -20;
    if(human===1&&empty===3)return -2;
    return 0;
  };
  for(let r=0;r<6;r++)for(let c=0;c<7;c++){
    if(c<=3)score+=scoreWindow([board[r][c],board[r][c+1],board[r][c+2],board[r][c+3]]);
    if(r<=2)score+=scoreWindow([board[r][c],board[r+1][c],board[r+2][c],board[r+3][c]]);
    if(r<=2&&c<=3)score+=scoreWindow([board[r][c],board[r+1][c+1],board[r+2][c+2],board[r+3][c+3]]);
    if(r<=2&&c>=3)score+=scoreWindow([board[r][c],board[r+1][c-1],board[r+2][c-2],board[r+3][c-3]]);
  }
  return score;
}
function pingoMinimax(board,depth,alpha,beta,maximizing) {
  if(pingoWinner(board,2))return {score:100000+depth};
  if(pingoWinner(board,1))return {score:-100000-depth};
  const valid=pingoValidCols(board);
  if(depth===0||!valid.length)return {score:pingoEvaluate(board)};
  let bestCol=valid[0];
  if(maximizing){
    let value=-Infinity;
    for(const col of valid){const copy=board.map(row=>row.slice());pingoDrop(copy,col,2);const score=pingoMinimax(copy,depth-1,alpha,beta,false).score;if(score>value){value=score;bestCol=col;}alpha=Math.max(alpha,value);if(alpha>=beta)break;}
    return {col:bestCol,score:value};
  }
  let value=Infinity;
  for(const col of valid){const copy=board.map(row=>row.slice());pingoDrop(copy,col,1);const score=pingoMinimax(copy,depth-1,alpha,beta,true).score;if(score<value){value=score;bestCol=col;}beta=Math.min(beta,value);if(alpha>=beta)break;}
  return {col:bestCol,score:value};
}
function pingoMachineMove() {
  const valid=pingoValidCols(pingoBoard);
  if(!valid.length)return -1;
  const win=pingoWinningCol(2);if(win>=0)return win;
  const block=pingoWinningCol(1);
  if(pingoDifficulty==="easy"){
    if(block>=0&&Math.random()<0.55)return block;
    const casual=[3,2,4,1,5,0,6].filter(c=>!pingoBoard[0][c]);
    return casual[Math.floor(Math.random()*casual.length)];
  }
  if(block>=0)return block;
  if(pingoDifficulty==="medium"){
    const scored=valid.map(col=>{const copy=pingoBoard.map(row=>row.slice());pingoDrop(copy,col,2);return {col,score:pingoEvaluate(copy)+(col===3?7:0)+(Math.random()*8)};}).sort((a,b)=>b.score-a.score);
    return scored[0].col;
  }
  return pingoMinimax(pingoBoard,5,-Infinity,Infinity,true).col ?? valid[0];
}
function pingoMove(col,player) {
 if(pingoOver||pingoTurn!=="player"||pingoBoard[0][col])return;
 pingoDrop(pingoBoard,col,1);
 if(pingoWinner(pingoBoard,1)){pingoOver=true;drawPingo("You connected four! Red wins.");setTimeout(()=>finishStage("You beat the machine!", "You found a winning line. Notice how you handled anticipation and pressure; the win itself is not a measure of emotional intelligence."),650);return;}
 if(pingoBoard[0].every(Boolean)){pingoOver=true;drawPingo("A draw — the board is full.");setTimeout(()=>finishStage("A strategic draw", "Neither side connected four. Notice whether you stayed patient and adapted when your first plan did not work."),650);return;}
 pingoTurn="machine";drawPingo("Machine is thinking…");
 setTimeout(()=>{
  const c=pingoMachineMove();
  if(c<0){pingoOver=true;drawPingo("A draw — the board is full.");return;}
  pingoDrop(pingoBoard,c,2);
  if(pingoWinner(pingoBoard,2)){pingoOver=true;drawPingo("Machine connected four. Review the threats, then continue.");setTimeout(()=>finishStage("The machine won this round", "The machine found a line first. A setback is a chance to practise frustration tolerance: pause, review what happened, and choose one thing to try differently."),650);return;}
  if(pingoBoard[0].every(Boolean)){pingoOver=true;drawPingo("A draw — the board is full.");return;}
  pingoTurn="player";drawPingo("Your move — pause, scan the board, and choose deliberately.");
 },500);
}
function finishStage(title, detail) {
  stopAllSpeech();
  const earned=activeStage===1?25:activeStage===2?35:40;
  state.xp+=earned;
  addLog(stageInfo[activeStage].name,title);
  unlockedStage=Math.max(unlockedStage,activeStage+1);
  const takeaway = activeStage===1
    ? "Pause, name the feeling, separate facts from assumptions, and choose a response aligned with your values."
    : activeStage===2
      ? "Treat emotional cues as possibilities, not proof. Check your interpretation by listening and asking respectfully."
      : "Notice frustration or urgency, pause before acting, and adapt when a plan does not work. A setback does not define you.";
  $("stageContent").innerHTML=`<div class="stage-complete"><div class="complete-mark">✦</div><p class="eyebrow accent">CHALLENGE COMPLETE</p><h1>${title}</h1><p>${detail}</p><div class="stage-skill"><b>PROGRESS</b><span>+${earned} XP · Reflection practice complete; no EI score change</span></div><div class="stage-instructions"><h3>Take this into work</h3><p>${takeaway}</p></div><button id="stageContinue" class="primary-button">${activeStage<3?"Continue to Level "+(activeStage+2):"Complete journey ✓"} <span>→</span></button><button id="stageExit" class="secondary-button">Return to reflection</button></div>`;
  updateDashboard();
  document.getElementById("stageContinue").onclick=()=>{
    stopAllSpeech();
    if(activeStage<3){openStage(activeStage+1);}else{ $("stageOverlay").classList.add("hidden"); showFinalJourney(); }
  };
  document.getElementById("stageExit").onclick=()=>{
    stopAllSpeech();
    $("stageOverlay").classList.add("hidden");
    reflectionOverlay.classList.remove("hidden");
    addLevelProgressButton();
  };
}
function showFinalJourney() {
  stopAllSpeech();
  $("stageOverlay").classList.add("hidden");
  reflectionOverlay.classList.remove("hidden");
  const heading=document.querySelector(".reflection-report h1");
  if(heading)heading.innerHTML="Four levels.<br><em>One growing you.</em>";
  const intro=document.querySelector(".report-intro");
  if(intro)intro.textContent="You completed the City of Choices journey: workplace decisions, logic puzzles, memory matching, and a strategy match against the machine.";
  unlockedStage=4;addLevelProgressButton();updateDashboard();
}
