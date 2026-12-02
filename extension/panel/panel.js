import { placeNewPieces } from "../lib/place.js";
import { createSession, addPieces, addSource, addBranch, setState, explainLinks, reddest, toJSON, fromJSON } from "../lib/session.js";
import { post } from "../lib/api.js";
import { UNFOG_WEB } from "../lib/config.js";
import { createCache, chromeStore, nextMode } from "../lib/ai_cache.js";
import { createMap } from "../lib/map3d.js";
import { createEngineView } from "../lib/engine_view.js";
import { viewFor, partFor, linkParts, linksFromGrade, stillToConnect } from "../lib/engine_parts.js";
import { record, micStatus, blobToBase64 } from "../lib/recorder.js";
import { saveAudio, getAudio, saveBlob } from "../lib/audiostore.js";
import { buildSampleBundle } from "../lib/sample_export.js";
import { startTutor, nextTutorStep, shouldResendWithTranscript, relatedSources, feedbackTags, segmentTranscript, linksToCredit, MAX_FOLLOW_UPS } from "../lib/tutor.js";
import { nextStep, markerNumbers, I_GET_IT } from "../lib/next_step.js";
import { playExplainer } from "../lib/explainer3d.js";
import { latestMissingPiece, sourceSentenceId } from "../lib/explainer_timeline.js";
import { matchScene, revisablePiece, showRevisePiece, checkPrediction, reviseStep, failureFor, REVISE_STEPS } from "../lib/revise_scenes.js";
import { mountRevise } from "../lib/revise3d.js";
import { recordingShortcutFor, dayWeekFade } from "../lib/recording_shortcuts.js";

const screens = {
  start: document.getElementById("screen-start"),
  map: document.getElementById("screen-map"),
  after: document.getElementById("screen-after"),
};
const newSessionBtn = document.getElementById("new-session");
const openReplayBtn = document.getElementById("open-replay");
const downloadSampleBtn = document.getElementById("download-sample");
const questionInput = document.getElementById("question");
const startBtn = document.getElementById("start");
const titleEl = document.getElementById("question-title");
const goalsEl = document.getElementById("goals");
const startError = document.getElementById("start-error");
const termsEl = document.getElementById("terms");
const traceEl = document.getElementById("trace");
const retryBtn = document.getElementById("retry");
let canvas = document.getElementById("map");
const engineStill = document.getElementById("engine-still");
const toConnect = document.getElementById("to-connect");
const toConnectList = document.getElementById("to-connect-list");
const weekBox = document.getElementById("week");
const weekPlayBtn = document.getElementById("week-play");
const weekRun = document.getElementById("week-run");
const weekRange = document.getElementById("week-range");
const weekDayEl = document.getElementById("week-day");
const weekNote = document.getElementById("week-note");
const weekBackBtn = document.getElementById("week-back");
const termsCard = document.getElementById("terms-card");
const directionsEl = document.getElementById("directions");
const tutorCard = document.getElementById("tutor");
const tutorQuestion = document.getElementById("tutor-question");
const tutorFeedback = document.getElementById("tutor-feedback");
const tutorHeard = document.getElementById("tutor-heard");
const tutorTranscript = document.getElementById("tutor-transcript");
const tutorSource = document.getElementById("tutor-source");
const explainBtn = document.getElementById("explain");
const nextStepText = document.getElementById("next-step-text");
const nextStepBtn = document.getElementById("next-step-btn");
const micBtn = document.getElementById("mic");
const typeInsteadBtn = document.getElementById("type-instead");
const typedForm = document.getElementById("typed-form");
const typedInput = document.getElementById("typed");
const endBtn = document.getElementById("end");
const explainerList = document.getElementById("explainer-list");
const explainerStatus = document.getElementById("explainer-status");
const explainerStage = document.getElementById("explainer-stage");
const reviseBox = document.getElementById("revise");
const reviseSentence = document.getElementById("revise-sentence");
const revisePredict = document.getElementById("revise-predict");
const reviseOptions = document.getElementById("revise-options");
const reviseStage = document.getElementById("revise-stage");
const reviseExplain = document.getElementById("revise-explain");
const reviseSteps = document.getElementById("revise-steps");
const typedSendBtn = typedForm.querySelector("button[type=submit]");

const TRACE_STEP_MS = 350;
const FAIL_TEXT = "Couldn't reach Unfog. Try again.";

let session = null;
let ended = false;
let map = null;
let mapKind = null;

function show(name) {
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
}

function save() {
  if (ended) return Promise.resolve();
  return chrome.storage.local.set({ session: toJSON(session) });
}

function ensureMap() {
  const kind = session ? viewFor(session) : "map";
  if (kind === mapKind) return;
  if (map) {
    map.dispose();
    map = null;
    renderWeek(null);
    // a canvas keeps its first WebGL context, so the new view needs a fresh one
    const fresh = canvas.cloneNode(false);
    canvas.replaceWith(fresh);
    canvas = fresh;
  }
  mapKind = kind;
  engineStill.hidden = true;
  try {
    map = kind === "engine" ? createEngineView(canvas, { onSelect: selectPiece, onWeek: renderWeek }) : createMap(canvas, { compact: true, onSelect: selectPiece });
    canvas.hidden = false;
    termsCard.hidden = true;
  } catch {
    canvas.hidden = true;
    engineStill.hidden = kind !== "engine";
    termsCard.hidden = false;
  }
}

function renderWeek(state) {
  weekRun.hidden = !state;
  weekPlayBtn.hidden = !!state;
  if (!state) return;
  weekDayEl.textContent = Math.round(state.day);
  weekRange.value = state.day;
  weekNote.hidden = state.playing || state.day < 7;
}

weekPlayBtn.addEventListener("click", () => map?.week?.play());
weekRange.addEventListener("input", () => map?.week?.scrub(Number(weekRange.value)));
weekBackBtn.addEventListener("click", () => map?.week?.reset());

function renderToConnect() {
  const items = session && mapKind === "engine" ? stillToConnect(session) : [];
  toConnect.hidden = !items.length;
  toConnectList.replaceChildren(...items.map((item) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = item.label;
    btn.disabled = !item.pieceId;
    btn.title = item.pieceId ? "Answer the connecting question" : "Open one of these parts first";
    btn.addEventListener("click", () => openLinkTutor(item));
    li.append(btn);
    return li;
  }));
}

function renderTerms() {
  ensureMap();
  map?.update(session);
  renderToConnect();
  weekBox.hidden = !(map?.week && session.pieces.some((p) => p.state === "green"));
  termsEl.replaceChildren(
    ...session.terms.map((record) => {
      const li = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = record.term;
      li.append(name);
      for (const piece of session.pieces.filter((p) => p.termId === record.id)) {
        const linked = piece.state === "yellow" && piece.evidence.at(-1)?.sourceId;
        const chip = document.createElement(linked ? "button" : "span");
        chip.className = `chip chip-${piece.state}`;
        chip.textContent = piece.label;
        if (linked) {
          chip.type = "button";
          chip.addEventListener("click", () => selectPiece(piece.id));
        }
        li.append(chip);
      }
      return li;
    }),
  );
  renderNextStep();
  retryBtn.hidden = !session.terms.some((t) => unsplit(t) && !pending.has(t.id));
  refreshDirections();
}

let nextAction = null;

function renderNextStep() {
  const step = nextStep(session);
  nextAction = step;
  nextStepText.textContent = step.text;
  const tutorOnThisPiece = tutor?.pieceId === step.pieceId && !tutorCard.hidden;
  nextStepBtn.hidden = (step.kind !== "read" && step.kind !== "explain") || tutorOnThisPiece;
  nextStepBtn.textContent = step.kind === "read" ? "Show me" : I_GET_IT;
}

nextStepBtn.addEventListener("click", () => {
  if (!nextAction?.pieceId) return;
  if (nextAction.kind === "read") {
    selectPiece(nextAction.pieceId);
    return;
  }
  startVoiceCheck(nextAction.pieceId);
});

const pending = new Set();

const KIND_LABELS = { deeper: "Go deeper", connect: "Connect", real_world: "Real world" };
let directions = [];
let directionsKey = "";

function branchId(d) {
  return `b-${d.kind}-${d.targetPieceId}`;
}

function renderDirections() {
  directionsEl.hidden = !directions.length;
  directionsEl.replaceChildren(
    ...directions.map((d) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn";
      btn.textContent = KIND_LABELS[d.kind];
      btn.title = d.title;
      btn.disabled = session.branches.some((b) => b.id === branchId(d));
      btn.addEventListener("click", () => openDirection(d));
      return btn;
    }),
  );
}

async function openDirection(d) {
  if (/^https?:\/\//.test(d.url)) chrome.tabs.create({ url: d.url });
  addBranch(session, {
    id: branchId(d),
    kind: d.kind,
    title: d.title,
    url: d.url,
    targetPieceId: d.targetPieceId,
  });
  await save();
  renderTerms();
  renderDirections();
}

async function refreshDirections() {
  const target = reddest(session);
  if (!target) {
    directions = [];
    directionsKey = "";
    renderDirections();
    return;
  }
  const key = `${target}|${session.pieces.length}`;
  if (key === directionsKey) return;
  directionsKey = key;
  try {
    const data = await post("/directions", {
      question: session.question,
      pieces: session.pieces.map(({ id, label, question }) => ({ id, label, question })),
      reddestPieceId: target,
    });
    directions = data.directions;
  } catch {
    directionsKey = "";
    return;
  }
  renderDirections();
}

async function showSource(pieceId) {
  const piece = session?.pieces.find((p) => p.id === pieceId);
  const sourceId = piece?.state === "yellow" && piece.evidence.at(-1)?.sourceId;
  const source = sourceId && session.sources.find((x) => x.id === sourceId);
  if (!source) return;
  const bare = (u) => (u ?? "").split("#")[0];
  const tabs = await chrome.tabs.query({});
  const tab = tabs.find((t) => bare(t.url) === bare(source.url));
  const found = tab
    ? await chrome.tabs.sendMessage(tab.id, { type: "SHOW_SENTENCE", text: source.text }).catch(() => false)
    : false;
  if (!found) traceEl.textContent = "Couldn't find that sentence on this page";
}

function selectPiece(pieceId) {
  const piece = session?.pieces.find((p) => p.id === pieceId);
  const evidence = piece?.state === "yellow" && piece.evidence.at(-1);
  if (evidence && !evidence.openedAt) {
    evidence.openedAt = Date.now();
    save();
    renderNextStep();
  }
  showSource(pieceId);
  openTutor(pieceId);
}

let tutor = null;

function speak(text) {
  if (!text || !globalThis.speechSynthesis) return;
  speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en"));
  utter.voice = voices.find((v) => /female|zira|aria|jenny|samantha|susan|hazel/i.test(v.name)) ?? null;
  speechSynthesis.speak(utter);
}
globalThis.speechSynthesis?.getVoices();

function tutorPiece() {
  return tutor && session.pieces.find((p) => p.id === tutor.pieceId);
}

function setFeedback(text, ok = false) {
  tutorFeedback.hidden = !text;
  tutorFeedback.textContent = text;
  tutorFeedback.classList.toggle("ok", ok);
}

function setTaggedFeedback(items) {
  tutorFeedback.replaceChildren(
    ...items.map(({ tag, text }) => {
      const row = document.createElement("span");
      row.className = "tutor-note";
      const pill = document.createElement("span");
      pill.className = `tutor-tag ${tag === "Misconception" ? "tag-wrong" : "tag-missing"}`;
      pill.textContent = tag;
      row.append(pill, text);
      return row;
    }),
  );
  tutorFeedback.hidden = !items.length;
  tutorFeedback.classList.remove("ok");
}

function showTranscript(text, highlights = [], source = "") {
  tutorHeard.hidden = !text;
  tutorTranscript.replaceChildren(
    ...segmentTranscript(text, highlights).map(({ text: part, kind }) => {
      if (!kind) return document.createTextNode(part);
      const mark = document.createElement("span");
      mark.className = `hl-${kind}`;
      mark.textContent = part;
      return mark;
    }),
  );
  tutorSource.hidden = !source;
  tutorSource.textContent = source ? `The source says: ${source}` : "";
}

function showAnswerControls(on) {
  micBtn.hidden = !on;
  typeInsteadBtn.hidden = !on;
  if (!on) typedForm.hidden = true;
}

function openTutor(pieceId) {
  const piece = session?.pieces.find((p) => p.id === pieceId);
  if (piece?.state !== "yellow" || tutor?.recorder) return;
  if (tutor?.pieceId === pieceId && !tutorCard.hidden) return;
  const related = relatedSources(session, piece);
  tutor = { pieceId, step: startTutor(), answers: [], followUp: "", related, question: piece.question || "" };
  tutorCard.hidden = false;
  showTranscript("");
  tutorQuestion.textContent = piece.question || `Explain "${piece.label}" in your own words.`;
  if (related.length) askConnectingQuestion(piece, related);
  setFeedback("");
  explainBtn.hidden = false;
  showAnswerControls(false);
  renderNextStep();
}

function openLinkTutor({ key, pieceId }) {
  const piece = session?.pieces.find((p) => p.id === pieceId);
  if (!piece || tutor?.recorder) return;
  const other = linkParts(key).find((p) => p !== partFor(piece.label));
  const related = relatedSources(session, piece).filter((r) => partFor(r.label) === other);
  const question = `How does the ${partFor(piece.label)} connect to the ${other}?`;
  tutor = { pieceId, step: startTutor(), answers: [], followUp: "", related, question, link: key };
  tutorCard.hidden = false;
  showTranscript("");
  tutorQuestion.textContent = question;
  if (related.length) askConnectingQuestion(piece, related);
  setFeedback("");
  explainBtn.hidden = false;
  showAnswerControls(false);
  renderNextStep();
}

async function askConnectingQuestion(piece, related) {
  const source = session.sources.find((x) => x.id === piece.evidence.findLast((e) => e.sourceId)?.sourceId);
  if (!source) return;
  const current = tutor;
  try {
    const data = await post("/tutor/question", {
      pieceLabel: piece.label,
      sourceSentence: source.text.slice(0, 600),
      related,
    });
    // Skip if the student moved on or already answered, so the question never changes under them.
    if (tutor !== current || current.answers.length || !data?.question) return;
    if (current.link && !linksFromGrade({ verdict: "understood", question: data.question }).includes(current.link)) return;
    current.question = data.question.slice(0, 300);
    tutorQuestion.textContent = current.question;
  } catch {}
}

function beginVoiceCheck() {
  if (!tutorPiece()) return;
  explainBtn.hidden = true;
  showAnswerControls(true);
  speak(tutorQuestion.textContent);
}

function startVoiceCheck(pieceId) {
  openTutor(pieceId);
  beginVoiceCheck();
}

explainBtn.textContent = I_GET_IT;
explainBtn.addEventListener("click", beginVoiceCheck);

function showTyping() {
  typedForm.hidden = false;
  typedInput.focus();
}

typeInsteadBtn.addEventListener("click", showTyping);

const fmt = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

let permissionTabOpened = false;
let grading = false;

function setGrading(on) {
  grading = on;
  micBtn.disabled = on;
  typeInsteadBtn.disabled = on;
  typedSendBtn.disabled = on;
}

async function startRecording() {
  if (grading) return;
  let rec;
  try {
    rec = await record({ onAutoStop: () => stopRecording(), onInterim: (text) => showTranscript(text) });
  } catch (err) {
    if (err?.name === "NotAllowedError" && (await micStatus()) !== "denied") {
      if (permissionTabOpened) {
        setFeedback("Allow the microphone in the tab we opened, or Type instead");
      } else {
        permissionTabOpened = true;
        chrome.tabs.create({ url: chrome.runtime.getURL("permission/permission.html") });
        setFeedback("Allow the microphone in the new tab, then press Record again.");
      }
    } else {
      setFeedback("Microphone unavailable. Type your explanation instead.");
      showTyping();
    }
    return;
  }
  globalThis.speechSynthesis?.cancel();
  const started = Date.now();
  tutor.recorder = rec;
  micBtn.classList.add("recording");
  const tick = () => (micBtn.textContent = `Stop ${fmt(Date.now() - started)} / ${fmt(rec.maxMs)}`);
  tick();
  tutor.timer = setInterval(tick, 250);
}

async function stopRecording() {
  const rec = tutor?.recorder;
  if (!rec) return;
  clearInterval(tutor.timer);
  micBtn.classList.remove("recording");
  micBtn.textContent = "Record";
  tutor.recorder = null;
  setGrading(true);
  try {
    const blob = await rec.stop();
    await grade({ audioB64: await blobToBase64(blob), audioMime: blob.type || "audio/webm" }, rec.transcript(), blob);
  } finally {
    setGrading(false);
  }
}

micBtn.addEventListener("click", () => (tutor?.recorder ? stopRecording() : startRecording()));

typedForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = typedInput.value.trim();
  if (!text || grading) return;
  setGrading(true);
  try {
    await grade({ transcript: text }, text, null);
    typedInput.value = "";
  } finally {
    setGrading(false);
  }
});

async function grade(input, spoken, blob) {
  const piece = tutorPiece();
  const source = piece && session.sources.find((x) => x.id === piece.evidence.findLast((e) => e.sourceId)?.sourceId);
  if (!source) return;
  const base = {
    pieceLabel: piece.label,
    sourceSentence: source.text,
    previousAnswers: tutor.answers.slice(-2),
    followUpQuestion: tutor.followUp,
    related: tutor.related,
    question: tutor.question.slice(0, 300),
  };
  setFeedback("Checking your explanation against the source");
  let data;
  try {
    data = await post("/tutor", { ...base, ...input });
    if (!input.transcript && shouldResendWithTranscript(data, spoken, false)) {
      data = await post("/tutor", { ...base, transcript: spoken.trim() });
    }
  } catch {
    setFeedback(FAIL_TEXT);
    return;
  }
  if (tutorPiece() !== piece) return;
  const answer = (data.transcript || spoken || "").trim().slice(0, 2000);
  showTranscript(answer, data.highlights, source.text);
  if (answer) tutor.answers.push(answer);
  tutor.step = nextTutorStep(tutor.step, data.verdict);
  if (tutor.step.action === "green") {
    const audioKey = blob ? `audio-${piece.id}-${Date.now()}` : undefined;
    if (blob) await saveAudio(audioKey, blob).catch(() => {});
    const wasGreen = piece.state === "green";
    if (!wasGreen) setState(session, piece.id, "green", {
      verdict: "understood",
      audioKey,
      transcript: data.transcript,
      followUpsUsed: MAX_FOLLOW_UPS - tutor.step.followUpsLeft,
    });
    const before = session.links.length;
    explainLinks(session, linksToCredit({ verdict: data.verdict, question: tutor.question, followUp: tutor.followUp, link: tutor.link }), { pieceId: piece.id, question: tutor.question, audioKey });
    const linked = session.links.length > before;
    await save();
    renderTerms();
    showAnswerControls(false);
    setFeedback(linked ? "You explained how these parts connect." : "You explained it. This piece is green.", true);
    tutor = null;
    renderNextStep();
    return;
  }
  if (data.missingPiece && data.provider !== "rules" && piece.state !== "green") {
    piece.evidence.at(-1).missingPiece = data.missingPiece;
    await save();
  }
  if (tutor.step.action === "follow_up") {
    if (data.provider === "rules") {
      console.debug("[unfog]", "tutor fallback: couldn't check this against the source yet");
      setFeedback("");
    } else setTaggedFeedback(feedbackTags(data));
    tutor.followUp = (data.followUp || "").slice(0, 300);
    tutorQuestion.textContent = data.followUp;
    speak(data.followUp);
    return;
  }
  showAnswerControls(false);
  if (data.provider === "rules") console.debug("[unfog]", "tutor fallback: rules provider");
  const tags = feedbackTags(data);
  setFeedback("Come back to this one");
  if (tags.length) {
    setTaggedFeedback(tags);
    tutorFeedback.prepend("Come back to this one. ");
  }
  tutor = null;
  renderNextStep();
}

function setExplainerStatus(text) {
  explainerStatus.hidden = !text;
  explainerStatus.textContent = text;
}

let explainerBusy = false;

async function watchExplainer(piece) {
  if (explainerBusy) return;
  const source = session.sources.find((x) => x.id === sourceSentenceId(piece));
  if (!source) return;
  explainerBusy = true;
  explainerList.querySelectorAll("button").forEach((b) => (b.disabled = true));
  setExplainerStatus("Building your explainer");
  try {
    const script = await post("/explainer", {
      pieceLabel: piece.label,
      sourceSentence: source.text,
      missingPiece: latestMissingPiece(piece).slice(0, 300),
    });
    if (script.provider === "rules") console.debug("[unfog]", "explainer fallback: simple card");
    setExplainerStatus("");
    const stageCanvas = document.createElement("canvas");
    explainerStage.replaceChildren(stageCanvas);
    explainerStage.hidden = false;
    await playExplainer(stageCanvas, script);
  } catch (err) {
    setExplainerStatus(err.message === "WebGL unavailable" ? "3D isn't available in this browser." : FAIL_TEXT);
  } finally {
    explainerStage.hidden = true;
    explainerBusy = false;
    explainerList.querySelectorAll("button").forEach((b) => (b.disabled = false));
  }
}

let reviseScene = null;
let reviseBtn = null;
let reviseFlags = {};

reviseSteps.replaceChildren(
  ...REVISE_STEPS.flatMap((name, i) => {
    const box = document.createElement("li");
    box.className = "revise-step";
    box.textContent = name;
    if (i === 0) return [box];
    const arrow = document.createElement("li");
    arrow.className = "revise-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "→";
    return [arrow, box];
  }),
);

function setReviseFlags(patch) {
  reviseFlags = { ...reviseFlags, ...patch };
  const current = reviseStep(reviseFlags);
  reviseSteps.querySelectorAll(".revise-step").forEach((box, i) => {
    box.classList.toggle("is-current", i === current);
    if (i === current) box.setAttribute("aria-current", "step");
    else box.removeAttribute("aria-current");
  });
}

function resetRevise() {
  if (reviseBtn) reviseBtn.disabled = false;
  reviseScene?.dispose();
  reviseScene = null;
  reviseBox.hidden = true;
  revisePredict.hidden = true;
  reviseStage.hidden = true;
  reviseExplain.hidden = true;
  reviseWhy.hidden = true;
  reviseFailure.hidden = true;
  reviseSteps.hidden = true;
}

const reviseWhy = document.createElement("p");
reviseWhy.className = "revise-why";
reviseWhy.hidden = true;
reviseExplain.before(reviseWhy);

const reviseFailure = document.getElementById("revise-failure");
const reviseFailureKind = document.getElementById("revise-failure-kind");
const reviseRetry = document.getElementById("revise-retry");
reviseRetry.addEventListener("click", () => {
  reviseScene?.retry?.();
});

let reviseChoice = null;

function offerExplain(piece, scene) {
  reviseBox.hidden = false;
  setReviseFlags({ pushed: true, paused: true });
  const failure = scene && failureFor(scene);
  reviseFailure.hidden = !failure;
  if (failure) reviseFailureKind.textContent = failure.label;
  if (scene?.why) {
    const verdict = checkPrediction(scene, reviseChoice) ? "You predicted it. " : "Not quite. ";
    reviseWhy.textContent = verdict + scene.why;
    reviseWhy.hidden = false;
  }
  reviseExplain.hidden = false;
  reviseExplain.onclick = () => {
    resetRevise();
    ended = false;
    show("map");
    renderTerms();
    startVoiceCheck(piece.id);
  };
}

function mountStage(piece, scene) {
  reviseStage.hidden = false;
  try {
    reviseScene = mountRevise(reviseStage, scene, {
      onMove: () => setReviseFlags({ moved: true }),
      onFailing: () => setReviseFlags({ pushed: true }),
      onRetry: () => {
        reviseFailure.hidden = true;
        reviseWhy.hidden = true;
        reviseExplain.hidden = true;
        setReviseFlags({ pushed: false, paused: false });
      },
      onPushed: () => offerExplain(piece, scene),
    });
    return true;
  } catch {
    reviseStage.hidden = true;
    offerExplain(piece);
    return false;
  }
}

function setSliderHidden(hidden) {
  const slider = reviseStage.querySelector(".revise-slider");
  if (slider) slider.hidden = hidden;
  const readout = reviseStage.querySelector(".revise-readout");
  if (readout) readout.hidden = hidden || !readout.textContent;
  const note = reviseStage.querySelector(".revise-note");
  if (note) note.hidden = hidden || !note.textContent;
}

async function revise(target) {
  const { piece, source } = target;
  resetRevise();
  reviseBtn.disabled = true;
  showRevisePiece(session, target);
  const scene = matchScene(piece.label, source.text);
  if (!scene) {
    await watchExplainer(piece);
    reviseBtn.disabled = true;
    offerExplain(piece);
    return;
  }
  reviseBox.hidden = false;
  reviseSentence.textContent = `"${source.text}"`;
  const upfront = Boolean(scene.part);
  reviseChoice = null;
  reviseFlags = {};
  reviseSteps.hidden = false;
  setReviseFlags({});
  if (upfront && mountStage(piece, scene)) setSliderHidden(true);
  revisePredict.querySelector("p").textContent = `What happens if you: ${scene.sliderLabel.toLowerCase()}?`;
  revisePredict.hidden = false;
  let predicted = false;
  reviseOptions.replaceChildren(
    ...scene.options.map((text, index) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn";
      b.textContent = text;
      b.addEventListener("click", () => {
        if (predicted) return;
        predicted = true;
        setReviseFlags({ predicted: true });
        b.setAttribute("aria-pressed", "true");
        reviseOptions.querySelectorAll("button").forEach((x) => (x.disabled = true));
        if (upfront) {
          reviseChoice = index;
          setSliderHidden(false);
        } else {
          reviseChoice = index;
          mountStage(piece, scene);
        }
      });
      return b;
    }),
  );
}

function showExplainers() {
  reviseBtn = null;
  resetRevise();
  const target = revisablePiece(session);
  const li = document.createElement("li");
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn";
  btn.textContent = "Revise the foggiest piece";
  btn.disabled = !target;
  reviseBtn = target ? btn : null;
  if (target) btn.addEventListener("click", () => revise(target));
  li.append(btn);
  const recap = document.createElement("button");
  recap.type = "button";
  recap.className = "btn";
  recap.textContent = "Rebuild it with your hands";
  recap.addEventListener("click", () => {
    const page = viewFor(session) === "engine" ? "ar.html" : "graph.html";
    chrome.tabs.create({ url: `${UNFOG_WEB}/${page}` });
  });
  const recapLi = document.createElement("li");
  recapLi.append(recap);
  explainerList.replaceChildren(li, recapLi);
  setExplainerStatus(target ? "" : "No piece has a source sentence to revise yet.");
}

function openReplay() {
  chrome.tabs.create({ url: chrome.runtime.getURL("replay/replay.html") });
}

function showAfter() {
  ended = true;
  show("after");
  showExplainers();
}

endBtn.addEventListener("click", async () => {
  ended = true;
  if (tutor?.recorder) {
    clearInterval(tutor.timer);
    micBtn.classList.remove("recording");
    micBtn.textContent = "Record";
    tutor.recorder.stop().catch(() => {});
  }
  tutorCard.hidden = true;
  tutor = null;
  await chrome.storage.local.set({ lastSession: toJSON(session) });
  await chrome.storage.local.remove("session");
  showAfter();
  chrome.runtime.sendMessage({ type: "STOP" }).catch(() => {});
  openReplay();
});

openReplayBtn.addEventListener("click", openReplay);

downloadSampleBtn.addEventListener("click", async () => {
  const { lastSession, lastTil } = await chrome.storage.local.get(["lastSession", "lastTil"]);
  if (!lastSession) return;
  const bundle = await buildSampleBundle(lastSession, getAudio, blobToBase64, lastTil);
  const url = URL.createObjectURL(new Blob([JSON.stringify(bundle)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "sample_session.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
});

newSessionBtn.addEventListener("click", () => {
  session = null;
  ended = false;
  questionInput.value = "";
  startBtn.disabled = true;
  show("start");
  questionInput.focus();
});

const resolved = new Set();

async function sendMarkers() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  const bare = (u) => (u ?? "").split("#")[0];
  const numbers = markerNumbers(session);
  const markers = [];
  for (const piece of session.pieces) {
    if (piece.state === "red" || !numbers.has(piece.id)) continue;
    const source = session.sources.find((x) => x.id === piece.evidence.at(-1)?.sourceId);
    if (source && bare(source.url) === bare(tab.url)) markers.push({ n: numbers.get(piece.id), text: source.text });
  }
  chrome.tabs.sendMessage(tab.id, { type: "SHOW_MARKERS", markers }).catch(() => {});
}

// Markers live in the page DOM, so a reload or tab switch needs them sent again.
chrome.tabs.onActivated.addListener(() => { if (session && !ended) sendMarkers(); });
chrome.tabs.onUpdated.addListener((_id, info, tab) => {
  if (info.status === "complete" && tab.active && session && !ended) sendMarkers();
});

const shotDone = new Set();

async function captureShots(url) {
  const evidences = session.pieces
    .filter((p) => p.state === "yellow")
    .map((p) => p.evidence.at(-1))
    .filter((e) => e?.shotKey && !shotDone.has(e.shotKey) && session.sources.find((x) => x.id === e.sourceId)?.url === url);
  if (!evidences.length) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  for (const ev of evidences) {
    shotDone.add(ev.shotKey);
    try {
      const source = session.sources.find((x) => x.id === ev.sourceId);
      await chrome.tabs.sendMessage(tab.id, { type: "SHOW_SENTENCE", text: source.text });
      await wait(600);
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 70 });
      await saveBlob(ev.shotKey, await (await fetch(dataUrl)).blob());
    } catch (err) {
      console.debug("[unfog]", "screenshot capture failed", err);
    }
  }
}

async function handleSentences(msg) {
  const reds = session.pieces.filter((p) => p.state === "red");
  if (!reds.length || !msg.sentences?.length) return;
  const key = `${msg.url}|${msg.sentences.map((s) => s.id).join()}|${reds.map((p) => p.id).join()}`;
  if (resolved.has(key)) return;
  resolved.add(key);
  let data;
  try {
    data = await post("/resolve", {
      pieces: reds.map(({ id, label, question }) => ({ id, label, question })),
      sentences: msg.sentences,
      url: msg.url,
    });
  } catch {
    resolved.delete(key);
    return;
  }
  let changed = 0;
  for (const m of data.matches) {
    const sentence = msg.sentences.find((s) => s.id === m.sentenceId);
    const piece = session.pieces.find((p) => p.id === m.pieceId);
    if (!sentence || piece?.state !== "red") continue;
    addSource(session, { id: sentence.id, text: sentence.text, url: msg.url });
    setState(session, piece.id, "yellow", { sourceId: sentence.id, shotKey: `shot-${sentence.id}` });
    changed += 1;
  }
  if (changed) {
    await save();
    renderTerms();
    sendMarkers();
    traceEl.textContent = `${changed} piece${changed > 1 ? "s" : ""} turned yellow: this page explains ${changed > 1 ? "them" : "it"}`;
    captureShots(msg.url).then(sendMarkers).catch((err) => console.debug("[unfog]", "screenshot capture failed", err));
  } else {
    traceEl.textContent = "Not covered on this page yet";
  }
  if (data.provider === "rules") console.debug("[unfog]", data.trace?.[0] ?? "rules provider: matched by shared keywords");
}

function unsplit(record) {
  return !session.pieces.some((p) => p.termId === record.id);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function playTrace(lines) {
  for (const line of lines) {
    traceEl.textContent = line;
    await wait(TRACE_STEP_MS);
  }
}

async function splitTerm(record) {
  traceEl.textContent = `Splitting "${record.term}"`;
  let data;
  try {
    data = await post("/split", { term: record.term, context: record.context ?? "", question: session.question });
  } catch {
    traceEl.textContent = FAIL_TEXT;
    return;
  }
  await playTrace(data.trace);
  addPieces(session, record.id, data.pieces);
  await placeNewPieces(session, post);
  await save();
  renderTerms();
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (active) chrome.tabs.sendMessage(active.id, { type: "RESEND_SENTENCES" }).catch(() => {});
}

function openMap() {
  titleEl.textContent = session.question;
  goalsEl.replaceChildren(
    ...(session.goals ?? []).map((g) => {
      const li = document.createElement("li");
      li.textContent = g.text;
      return li;
    }),
  );
  goalsEl.hidden = !session.goals?.length;
  show("map");
  ensureMap();
  renderTerms();
}

startBtn.disabled = true;
questionInput.addEventListener("input", () => {
  startBtn.disabled = !questionInput.value.trim();
});
questionInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !startBtn.disabled) {
    e.preventDefault();
    startBtn.click();
  }
});

const analyseEl = document.getElementById("analyse");

// Visual only: the real split happens later; this keyword guess just picks which branch lights up.
async function playAnalyse(brief) {
  const steps = [...analyseEl.children];
  const kind = /engine|machine|motor|pump|turbine|gear|device|circuit/i.test(brief) ? "machine" : "idea";
  steps.forEach((li) => li.className = "");
  analyseEl.hidden = false;
  for (const li of steps.slice(0, 2)) { li.classList.add("on"); await wait(450); }
  for (const li of steps.slice(2)) li.classList.add(li.dataset.kind === kind ? "pick" : "skip");
  await wait(400);
}

startBtn.addEventListener("click", async () => {
  const brief = questionInput.value.trim();
  startBtn.disabled = true;
  startError.hidden = true;
  let goals = [];
  const analysing = playAnalyse(brief);
  try {
    const [data] = await Promise.all([post("/goals", { brief }), analysing]);
    goals = data.goals;
    console.debug("[unfog]", "goals provider", data.provider);
  } catch (err) {
    console.debug("[unfog]", "goals failed", err);
    analyseEl.hidden = true;
    startError.hidden = false;
    startBtn.disabled = false;
    return;
  }
  ended = false;
  resolved.clear();
  directions = [];
  directionsKey = "";
  const firstLine = brief.split("\n").find((l) => l.trim()) ?? brief;
  session = createSession(firstLine.trim().slice(0, 300), Date.now, goals);
  session.terms = [];
  await save();
  await chrome.runtime.sendMessage({ type: "START" });
  openMap();
});

let queue = Promise.resolve();

function enqueue(task) {
  queue = queue.then(task, task);
  return queue;
}

async function handleConfused(msg) {
  if (session.terms.some((t) => t.term === msg.term)) return;
  const record = {
    id: `t-${session.terms.length + 1}`,
    term: msg.term,
    url: msg.url,
    context: msg.context ?? "",
  };
  session.terms.push(record);
  await save();
  renderTerms();
  scheduleSplit(record);
}

function scheduleSplit(record) {
  if (pending.has(record.id)) return;
  pending.add(record.id);
  renderTerms();
  return enqueue(async () => {
    try {
      await splitTerm(record);
    } finally {
      pending.delete(record.id);
      renderTerms();
    }
  });
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "MIC_READY" && tutor) setFeedback("Microphone ready. Press Record.");
  if (!session || ended) return;
  if (msg.type === "CONFUSED") handleConfused(msg);
  if (msg.type === "PAGE_SENTENCES") enqueue(() => handleSentences(msg));
});

retryBtn.addEventListener("click", () => {
  const record = session.terms.find((t) => unsplit(t) && !pending.has(t.id));
  if (record) scheduleSplit(record);
});

const stored = await chrome.storage.local.get(["session", "lastSession"]);
if (stored.session) {
  session = fromJSON(stored.session);
  session.terms ??= [];
  chrome.runtime.sendMessage({ type: "START" });
  openMap();
} else if (stored.lastSession) {
  session = fromJSON(stored.lastSession);
  showAfter();
} else {
  show("start");
}

document.addEventListener("keydown", async (e) => {
  if (!(e.altKey && e.shiftKey && e.code === "KeyD")) return;
  const store = chromeStore();
  if (!store) return;
  const mode = nextMode(await createCache(store).mode());
  await store.set("sampleMode", mode);
  console.debug("[unfog] sample mode", mode);
});

async function loadRecordingShortcut(build) {
  const { session: snapshot, tutor: shot } = build();
  if (tutor?.recorder) return;
  tutor = null;
  tutorCard.hidden = true;
  ended = false;
  session = fromJSON(snapshot);
  await save();
  map?.week?.reset();
  openMap();
  if (shot) {
    openTutor(shot.pieceId);
    showTranscript(shot.answer, shot.grade.highlights);
    setTaggedFeedback(feedbackTags(shot.grade));
    tutor.answers.push(shot.answer);
    tutor.step = nextTutorStep(tutor.step, shot.grade.verdict);
    tutor.followUp = shot.grade.followUp;
    tutorQuestion.textContent = shot.grade.followUp;
    explainBtn.hidden = true;
    showAnswerControls(true);
  }
  if (build === dayWeekFade) map?.week?.scrub(0);
}

document.addEventListener("keydown", (e) => {
  const build = recordingShortcutFor(e);
  if (build) loadRecordingShortcut(build);
});

const viewWrap = document.querySelector(".view-wrap");
// The side panel may refuse real full screen, so fall back to filling the panel.
document.getElementById("full").addEventListener("click", async () => {
  if (document.fullscreenElement) return document.exitFullscreen();
  if (viewWrap.classList.toggle("expanded")) await viewWrap.requestFullscreen?.().then(() => viewWrap.classList.remove("expanded"), () => {});
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") viewWrap.classList.remove("expanded");
});
