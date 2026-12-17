import type {
  BoardState,
  BoardSettings,
  BoardView,
  Study,
  Line,
} from "./types";
import { createBoard } from "./board";
import { moveBeat } from "./board/motion";
import { warmVoice, speak, stopVoice, voiceBusy } from "./voice";
import {
  Game,
  START_FEN,
  replay,
  notation,
  parseUcci,
  moveToUcci,
  checkingLines,
  positionExplanation,
} from "./chess";
import { warmEngine, analyse, type Analysis } from "./engine";
import "./coach.css";
import {findShortMate} from "./mate-search";
import {strongSearch, strongReady, warmStrong, hasStrongSupport} from "./pikafish";
import {explainLine, planText, studyReference, type Evidence, type PlanStep} from "./coach";
import { catalog, labels, findStudy } from "./library";
import { featured } from "./featured";
import { read, save, last, record } from "./storage";
import { esc, icon, btn, modal, closeModal, toast, safeUrl } from "./ui";

import {remember,complete} from "./forks";
type Mode = "read" | "memory" | "apply" | "duel";
interface Session {
  id: string;
  index: number;
  ply: number;
  extra: Line[];
  mode: Mode;
  origin: number;
  home: number;
  forkSeen?: boolean;
  forkTask?: string;
  reviewKey?: string;
  pendingReply?: boolean;
  bookReply?: string;
}
const defaults: BoardSettings = {
  skin: "wood",
  coordinates: true,
  paths: true,
  guides: true,
  sound: true,
  coachVoice: true,
  demoVoice: true,
  reduced: false,
  rotate: false,
};
const modes: Record<Mode, string> = {
  read: "棋谱研读",
  memory: "主变背谱",
  apply: "实战应变",
  duel: "引擎对弈",
};
const free: Study = {
  id: "free-game",
  kind: "opening",
  title: "自由对弈",
  summary: "你落子后电脑自动应手。需要比较候选着时点「指导」。",
  tags: ["人机对弈"],
  lines: [{ name: "实战着法", moves: [] }],
};
let study: Study = featured,
  state: Session = {
    id: featured.id,
    index: 0,
    ply: 8,
    extra: [],
    mode: "read",
    origin: 8,
    home: 0,
  };
let settings = { ...defaults, ...read("board-settings", defaults) },
  board: BoardView | undefined,
  host: HTMLElement | undefined,
  g = new Game(),
  selected = "",
  tab = "coach",
  rate = 1,
  playing = 0,
  generation = 0,
  hint = "",
  feedback = "",
  engineBusy = false,
  reviewHidden = false;
let lastDrawnFen = "";
let boardPosition: BoardState | undefined;
let previewOrigin: BoardState | undefined;
let hintBusy = false;
type CoachLine = { title:string; steps:PlanStep[]; depth?:number; evaluation?:string };
function redEvaluation(a:Analysis,redToMove:boolean){
  const sign=redToMove?1:-1;
  if(a.mate!==undefined && a.mate!==0)return (a.mate*sign>0?"红":"黑")+"方有引擎杀势";
  if(a.cp===undefined)return "";
  const red=a.cp*sign;
  return "红方评分 "+(red>0?"+":"")+(red/100).toFixed(2);
}
let variations:CoachLine[] = [], reference:Evidence|undefined;
let deepBusy=false, deepStatus="", deepId=0, deepFen="";
function clearAssessment(){
  deepId++; deepBusy=false; deepStatus=""; deepFen=""; variations=[]; reference=undefined;
}
let inputEvents: AbortController | undefined;
let hintRoute:
  | {
      fen: string;
      move: string;
      source: "book" | "engine" | "quick" | "record";
      alternatives: string[];
    }
  | undefined;
let finishMove: (() => void) | undefined;
let moveSettled: Promise<void> = Promise.resolve();
let viewedKey = "",
  viewedRoot = "",
  viewedMoves: string[] = [];
let indexedStudy: Study | undefined,
  sourceIndex = new Map<string, { idx: number; ply: number; move: string }[]>();
let lines: Line[] = [],
  names: string[] = [],
  fens: string[] = [],
  cacheLine: Line | undefined,
  cacheKey = "",
  cachedMoves: string[] = [],
  cachedGame = new Game();
const tabText: Record<string, string> = {
  coach: "局面解析",
  notes: "我的批注",
};
const getLine = () => lines[state.index] || lines[0];
const getRoot = () => study.fen || START_FEN;
export function currentStudy() {
  return study;
}
const key = () =>
  [
    study.id,
    getRoot().split(" ")[0],
    ...getLine().moves.slice(0, state.ply),
  ].join("/");
function trackStudy() {
  if (
    !study.id.startsWith("private-") &&
    study !== free &&
    !last("done", "view/" + study.id)
  )
    record("done", "view/" + study.id, { id: study.id });
}
function persist() {
  save("reader", state);
  save("session:" + study.id, state);
}
function cancel() {
  generation++;
  clearAssessment();
  stopVoice();
  finishMove?.();
  finishMove = undefined;
  moveSettled = Promise.resolve();
  hintBusy = false;
  stopPreview();
  state.pendingReply = false;
  delete state.bookReply;
  engineBusy = false;
  if (playing) {
    clearInterval(playing);
    playing = 0;
  }
  hint = "";
  hintRoute = undefined;
  selected = "";
}
function timeline() {
  lines = [...study.lines, ...state.extra];
  state.index = Math.max(0, Math.min(state.index, lines.length - 1));
  const l = getLine();
  state.ply = Math.max(0, Math.min(state.ply, l.moves.length));
  const stamp = getRoot() + "|" + l.moves.join(" ");
  if (cacheKey !== stamp || cacheLine !== l) {
    const extend =
      cacheKey &&
      cacheLine === l &&
      cachedMoves.length <= l.moves.length &&
      cachedMoves.every((m, i) => m === l.moves[i]);
    if (!extend) {
      cachedGame = new Game(getRoot());
      cachedMoves = [];
      names = [];
      fens = [cachedGame.fen];
    }
    for (const m of l.moves.slice(cachedMoves.length)) {
      names.push(notation(cachedGame.fen, m));
      cachedGame.moveUcci(m);
      fens.push(cachedGame.fen);
      cachedMoves.push(m);
    }
    cacheKey = stamp;
    cacheLine = l;
  }
  const path = l.moves.slice(0, state.ply),
    nextKey = getRoot() + "|" + path.join(" ");
  if (nextKey !== viewedKey) {
    if (
      viewedRoot === getRoot() &&
      path.length === viewedMoves.length + 1 &&
      viewedMoves.every((m, i) => m === path[i])
    )
      g.moveUcci(path[path.length - 1]);
    else g = replay(getRoot(), path);
    viewedRoot = getRoot();
    viewedMoves = path;
    viewedKey = nextKey;
  }
}
function parseFenForLabels() {
  const parts = getRoot().split(/\s+/);
  return { first: Number(parts[5]) || 1, offset: parts[1] === "b" ? 1 : 0 };
}
function turnText() {
  return g.turn === "w" ? "红方" : "黑方";
}
function plyLabel(n: number) {
  const root = new Game(getRoot()).position;
  const offset = (root.fullmove - 1) * 2 + (root.turn === "b" ? 1 : 0);
  const absolute = n + offset;
  return n === 0
    ? "起始局面"
    : "第 " +
        Math.ceil(absolute / 2) +
        " 回合 · " +
        (absolute % 2 ? "红" : "黑");
}
function visit(
  index: number,
  ply: number,
  transition: BoardState["transition"] = "jump",
) {
  trackStudy();
  cancel();
  state.pendingReply = false;
  feedback = "";
  delete state.forkTask;
  state.index = index;
  state.ply = ply;
  draw(transition);
}
function samePosition(fen: string) {
  return fen.split(" ").slice(0, 2).join(" ");
}
function isErrorLine(l: Line) {
  return !!(l.analysis?.boundedComparison && l.analysis.main);
}
function choicesAt() {
  if (indexedStudy !== study) {
    sourceIndex = new Map();
    for (let i = 0; i < study.lines.length; i++) {
      const l = study.lines[i];
      if (isErrorLine(l)) continue;
      const t = new Game(getRoot());
      for (let j = 0; j < l.moves.length; j++) {
        const k = samePosition(t.fen),
          list = sourceIndex.get(k) || [];
        if (!list.some((v) => v.move === l.moves[j]))
          list.push({ idx: i, ply: j, move: l.moves[j] });
        sourceIndex.set(k, list);
        t.moveUcci(l.moves[j]);
      }
    }
    indexedStudy = study;
  }
  return sourceIndex.get(samePosition(g.fen)) || [];
}
function verifiedMatePaths() {
  const list = (study as Study & { proofLines?: string[] }).proofLines || [];
  const prefix = getLine().moves.slice(0, state.ply).join("");
  return list
    .filter((line) => line.startsWith(prefix) && line.length > prefix.length)
    .map((line) => line.slice(prefix.length));
}
function relatedStudies() {
  const words = study.tags.filter(
    (t) => !["红胜", "黑胜", "和棋", "全国赛", "象甲"].includes(t),
  );
  return catalog
    .filter((s) => s !== study && !s.id.startsWith("private-"))
    .map((s) => ({
      s,
      n:
        (s.source?.url && s.source.url === study.source?.url ? 20 : 0) +
        (study.tags[0] === s.tags[0] ? 3 : 0) +
        words.filter(
          (t) =>
            s.tags.includes(t) || s.title.includes(t) || s.summary.includes(t),
        ).length,
    }))
    .filter((v) => v.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 2)
    .map((v) => v.s);
}
function acceptReply(move: string) {
  appendMove(move);
  if (state.mode !== "apply" && state.mode !== "memory") return;
  reviewHidden = state.mode === "memory";
  if (
    state.ply === getLine().moves.length &&
    state.index < study.lines.length
  ) {
    if (!isErrorLine(getLine()))
      record("done", study.id, { id: study.id, mode: state.mode });
    feedback = "本线练习完成。";
  }
}
async function opponentSearch(root:string,path:string[],ms:number,_only:undefined,valid:()=>boolean,fen:string):Promise<Analysis>{
  if(strongReady()){
    try {return (await strongSearch(root,path,fen,ms,1,valid))[0];}
    catch(e){if(!valid())throw e;}
  }
  return analyse(root,path,ms,undefined,valid,fen);
}
async function resumeReply() {
  const t = generation;
  engineBusy = true;
  renderSide();
  try {
    if (
      state.bookReply &&
      g.legalMoves().map(moveToUcci).includes(state.bookReply)
    ) {
      acceptReply(state.bookReply);
      return;
    }
    const a = await opponentSearch(
      getRoot(),
      getLine().moves.slice(0, state.ply),
      300,
      undefined,
      () => generation === t,
      g.fen,
    );
    if (t !== generation) return;
    if (g.legalMoves().map(moveToUcci).includes(a.best)) {
      if (state.mode !== "duel")
        feedback = a.engine + " · " + positionExplanation(g.fen, a.best, a.pv);
      acceptReply(a.best);
    }
  } catch (e) {
    if (t === generation) feedback = (e as Error).message;
  } finally {
    if (t === generation) {
      state.pendingReply = false;
      delete state.bookReply;
      engineBusy = false;
      draw("move", "coach");
    }
  }
}

const prefix = (a: string[], b: string[]) => {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
};
export function openStudy(s: Study = featured, mode?: Mode, resume = false) {
  stopReader();
  study = s;
  const saved = resume ? read<Session | null>("session:" + s.id, null) : null;
  state = saved ?? {
    id: s.id,
    index: 0,
    ply: s.startPly ?? 0,
    extra: [],
    mode: mode || "read",
    origin: s.startPly ?? 0,
    home: 0,
  };
  if (!saved && mode) state.mode = mode;
  reviewHidden = state.mode === "memory" || !!state.reviewKey;
  tab = "coach";
  feedback = "";
  cacheKey = "";
  selected = "";
}
export function restoreStudy() {
  const s = read<Session | null>("reader", null);
  openStudy(
    s?.id === free.id ? free : findStudy(s?.id || "") || featured,
    undefined,
    true,
  );
}
export function stopReader() {
  cancel();
  inputEvents?.abort();
  lastDrawnFen = "";
  board?.dispose();
  board = undefined;
  host = undefined;
}
export function mountReader(el: HTMLElement) {
  host = el;
  inputEvents?.abort();
  inputEvents = new AbortController();
  const warm = () => {
    if (settings.demoVoice || settings.coachVoice) warmVoice();
  };
  document.addEventListener(
    "coach-voice-change",
    () => {
      const label = voiceBusy() ? "停止朗读" : "朗读棋评";
      for (const button of document.querySelectorAll<HTMLButtonElement>(
        '[data-act="readcomment"]',
      )) {
        const caption = button.querySelector("span");
        if (caption) caption.textContent = label;
        button.title = label;
        button.setAttribute("aria-label", label);
      }
    },
    { signal: inputEvents.signal },
  );
  for (const event of ["pointerdown", "touchend", "keydown", "click"])
    document.addEventListener(event, warm, {
      capture: true,
      signal: inputEvents.signal,
    });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) stopVoice();
    },
    { signal: inputEvents.signal },
  );
  el.innerHTML =
    '<div id="readhead"></div><div class="workbench"><section class="stage"><div class="boardframe"><div id="boardbar"></div><div id="boardhost" aria-label="中国象棋棋盘"></div></div><div id="mobilebrief"></div><div class="mobile-plan" data-plan-panel></div><div id="playbar"></div><div id="scoretrack"></div></section><aside class="inspector" id="inspector"></aside></div>';
  board = createBoard(el.querySelector("#boardhost")!, onSquare);
  board.configure(settings);
  draw("chapter");
  if (state.mode === "duel") {warmEngine();warmStrong();}
  if (state.pendingReply && !g.status().over) void resumeReply();
  else if (sessionStorage.getItem("resume-deep-fen") === g.fen) {
    sessionStorage.removeItem("resume-deep-fen");
    if (hasStrongSupport()) void giveHint().then(() => {
      if (hintRoute?.source === "book") void assessPosition("deep");
    });
  }
}
function revealBoard() {
  const frame = host?.querySelector(".boardframe");
  const bounds = frame?.getBoundingClientRect();
  if (bounds && (bounds.top < 0 || bounds.bottom > innerHeight))
    frame?.scrollIntoView({ behavior: "instant", block: "center" });
}
function stopPreview() {
  if (!previewOrigin) return;
  const original = previewOrigin;
  previewOrigin = undefined;
  host?.querySelector("#boardhost")?.removeAttribute("data-preview");
  board?.setPosition({ ...original, transition: "restore", beat: undefined });
}
async function previewHint(moves?: string[]) {
  const route = hintRoute,
    token = generation;
  if (!route) return;
  await moveSettled;
  if (
    selected ||
    !board ||
    !boardPosition ||
    route !== hintRoute ||
    token !== generation ||
    route.fen !== g.fen
  )
    return;
  stopPreview();
  const origin = {...boardPosition};
  const trial = new Game(origin.fen);
  const sequence=moves?.length?moves.slice(0,9):[route.move];
  let index=0;
  previewOrigin=origin;
  function next(){
  if(previewOrigin!==origin || !board)return;
  if(index>=sequence.length){stopPreview();if(route!==hintRoute && token===generation)draw("restore");return;}
  const fromFen=trial.fen,move=sequence[index++];
  try {trial.moveUcci(move);} catch {stopPreview();return;}
  const status = trial.status();
  const beat = moveBeat(fromFen, move, rate, () => {});
  if (!beat) { stopPreview();return; }
  host?.querySelector("#boardhost")?.setAttribute("data-preview", sequence.length===1?"指导试演":"研判试演 "+index+" / "+sequence.length);
  beat.onFinish = () =>
    queueMicrotask(() => {
      if (previewOrigin === origin) next();
    });
  board.setPosition({
    fen: trial.fen,
    last: move,
    beat,
    transition: "move",
    recommended: move,
    marker:
      status.reason === "checkmate"
        ? "mate"
        : status.inCheck
          ? "check"
          : undefined,
    checks: status.inCheck ? checkingLines(trial) : [],
  });
  }
  next();
}
function draw(
  transition: BoardState["transition"] = "move",
  narration: "coach" | "demo" = "demo",
) {
  if (!host) return;
  stopPreview();
  timeline();
  const line = getLine(),
    status = g.status();
  const targets = selected
    ? g
        .legalMoves()
        .map(moveToUcci)
        .filter((m) => m.startsWith(selected))
        .map((m) => m.slice(2))
    : [];
  if (deepFen && deepFen !== g.fen) clearAssessment();
  if (hintRoute && hintRoute.fen !== g.fen) {
    hint = "";
    hintRoute = undefined;
  }
  const lastmove = state.ply ? line.moves[state.ply - 1] : undefined;
  const marker =
    status.reason === "checkmate"
      ? "mate"
      : status.inCheck
        ? "check"
        : line.notes?.[state.ply - 1]?.includes("妙手") ||
            (study.kind === "tactic" && state.ply === 1) ||
            (study.kind === "mate" && state.ply === 1)
          ? "key"
          : undefined;
  const before = fens[state.ply - 1];
  const token = generation;
  const beat =
    transition === "move" &&
    lastmove &&
    before === lastDrawnFen &&
    before !== g.fen
      ? moveBeat(before, lastmove, narration === "demo" ? rate : 1, () => {
          if (generation !== token) return;
          if (g.fen !== lastDrawnFen || document.hidden) return;
          if (
            narration === "coach" ? !settings.coachVoice : !settings.demoVoice
          )
            return;
          const side = g.turn === "w" ? "黑方" : "红方";
          const victim = beat?.victim;
          const captured: Record<string, string> = {
            R: "车",
            r: "车",
            N: "马",
            n: "马",
            C: "炮",
            c: "炮",
            B: "相",
            b: "象",
            A: "仕",
            a: "士",
            P: "兵",
            p: "卒",
          };
          const cue =
            (victim ? "，吃" + captured[victim] : "") +
            (marker === "mate"
              ? "，绝杀，" + side + "胜"
              : marker === "check"
                ? "，将军"
                : "");
          const comment =
            narration === "coach" &&
            state.mode !== "duel" &&
            !reviewHidden &&
            marker !== "mate"
              ? state.mode === "memory"
                ? ""
                : spokenCommentary()
                    .split(/(?<=[。！？])/u)
                    .filter(
                      (sentence) =>
                        sentence.trim() !== names[state.ply - 1] + "。",
                    )
                    .slice(0, 2)
                    .join("")
              : "";
          const call = side + "，" + names[state.ply - 1] + cue + "。";
          const reason = comment
            ? positionExplanation(before, lastmove)
                .split("。")
                .slice(1)
                .join("。")
            : "";
          speak(call + comment, true, call + reason);
        })
      : undefined;
  lastDrawnFen = g.fen;
  if (beat) {
    finishMove?.();
    moveSettled = new Promise((resolve) => {
      const finish = () => {
        if (finishMove === finish) finishMove = undefined;
        resolve();
      };
      finishMove = finish;
      beat.onFinish = finish;
    });
  }
  const boardHost = host.querySelector<HTMLElement>("#boardhost")!;
  boardHost.setAttribute(
    "aria-label",
    hintRoute
      ? "中国象棋棋盘，指导箭头：" +
          notation(g.fen, hintRoute.move) +
          "，从 " +
          hintRoute.move.slice(0, 2) +
          " 到 " +
          hintRoute.move.slice(2)
      : "中国象棋棋盘",
  );
  boardPosition = {
    beat,
    fen: g.fen,
    last: lastmove,
    selected,
    targets,
    marker,
    checks: status.inCheck ? checkingLines(g) : [],
    transition,
    recommended: hintRoute?.move,
    annotated: hintRoute?.alternatives,
  };
  board?.setPosition(boardPosition);
  persist();
  const label = study === featured ? "开局定式" : labels[study.kind];
  const isDuel = state.mode === "duel";
  host.querySelector("#readhead")!.innerHTML =
    '<div class="eyebrow"><i></i>' +
    esc(label) +
    "<span>/</span>" +
    esc(study.tags?.slice(0, 2).join(" · ") || "实战研习") +
    '</div><div class="titlebar"><h1>' +
    esc(study.title) +
    '</h1><div class="titleactions">' +
    (study === featured && state.mode === "read"
      ? btn("tryline", "试走应法", { icon: "swords" })
      : btn("library", "选谱", { icon: "book" })) +
    btn("mode", "训练方式", { icon: "target", cls: "primary" }) +
    "</div></div>";
  host.querySelector("#boardbar")!.innerHTML =
    '<div class="boardbrand">' +
    icon("cube", 15) +
    '<span>3D 棋盘</span><i></i><button data-act="skin" title="切换棋具材质"><em class="swatch ' +
    settings.skin +
    '"></em>' +
    (settings.skin === "wood" ? "红木" : "金属") +
    '</button></div><div class="boardtools">' +
    btn("hint", "指导", {
      icon: "hint",
      cls: "mobile-board-guide",
      disabled: engineBusy || status.over,
    }) +
    btn("motion", settings.reduced ? "柔和走子" : "跳跃走子", {
      cls: "motion-style",
    }) +
    btn("camera", "复位", { icon: "reset" }) +
    btn("settings", "棋盘设置", { icon: "settings" }) +
    "</div>";
  host.querySelector("#playbar")!.innerHTML =
    '<div class="transport"><div class="transkeys">' +
    btn("first", "起始局面", {
      icon: "start",
      only: true,
      disabled: state.ply === 0,
    }) +
    btn("prev", "上一着", {
      icon: "left",
      only: true,
      disabled: state.ply === 0,
    }) +
    btn("play", playing ? "暂停" : canReplayHint() ? "重播指导" : "播放", {
      icon: playing ? "pause" : "play",
      only: true,
      cls: "roundplay",
      disabled: line.moves.length === 0 && !hintRoute,
    }) +
    btn("next", "下一着", {
      icon: "right",
      only: true,
      disabled: state.ply === line.moves.length,
    }) +
    btn("last", "谱尾", {
      icon: "end",
      only: true,
      disabled: state.ply === line.moves.length,
    }) +
    '</div><div class="playmeta"><label>速度<select id="speed" aria-label="播放速度">' +
    [0.5, 1, 1.5, 2]
      .map(
        (n) =>
          "<option " +
          (n === rate ? "selected" : "") +
          ' value="' +
          n +
          '">' +
          n +
          "×</option>",
      )
      .join("") +
    '</select></label></div></div><div class="scrubber"><span>' +
    esc(plyLabel(state.ply)) +
    '</span><input id="seek" type="range" aria-label="跳转着次" min="0" max="' +
    line.moves.length +
    '" value="' +
    state.ply +
    '"><small>' +
    state.ply +
    " / " +
    line.moves.length +
    " 着</small></div>";
  const hide = state.mode !== "read" && state.mode !== "duel";
  const initial = parseFenForLabels();
  const score = names
    .map((n, i) => {
      const visible = !hide || i < state.ply;
      return (
        '<button data-act="ply" data-value="' +
        (i + 1) +
        '" ' +
        (!visible ? "disabled" : "") +
        ' class="' +
        (i + 1 === state.ply ? "current" : "") +
        '">' +
        ((i + initial.offset) % 2 === 0 || i === 0
          ? "<small>" +
            (initial.first + Math.floor((i + initial.offset) / 2)) +
            (i === 0 && initial.offset ? "…" : ".") +
            "</small>"
          : "") +
        (visible ? esc(n) : "•••") +
        "</button>"
      );
    })
    .join("");
  host.querySelector("#scoretrack")!.innerHTML =
    '<div class="sectitle"><h3>' +
    icon("book", 16) +
    "着法记录</h3><span>" +
    esc(line.name) +
    '</span></div><div class="movegrid">' +
    (score || '<span class="quiet">落子后在此记录着法</span>') +
    "</div>";
  const grid = host.querySelector<HTMLElement>(".movegrid"),
    current = grid?.querySelector<HTMLElement>(".current");
  if (grid && current) {
    const off =
      current.getBoundingClientRect().bottom -
      grid.getBoundingClientRect().bottom;
    if (off > 0) grid.scrollTop += off;
  }
  renderSide();
}
function branchPanel() {
  const l = getLine();
  const hide = (state.mode === "memory" || state.mode === "apply") && !hint;
  return (
    '<section class="sideblock"><div class="sectitle"><h3>' +
    icon("branch", 17) +
    "变例树</h3><span>" +
    lines.length +
    " 条线路</span></div>" +
    (hide
      ? '<p class="quiet">独立训练中，点「指导」查看候选着。</p>'
      : '<div class="linetree">' +
        lines
          .map((v, i) => {
            let start = prefix(study.lines[0].moves, v.moves);
            const select = i === state.index;
            return (
              '<button class="lineitem ' +
              (select ? "active" : "") +
              '" data-act="line" data-value="' +
              i +
              '"><i></i><span><b>' +
              esc(v.name) +
              "</b><small>" +
              (i === 0
                ? "指定主变"
                : i < study.lines.length
                  ? (isErrorLine(v)
                      ? "误应与惩罚"
                      : v.source?.role?.includes("计算") ||
                          v.name.includes("另算")
                        ? "计算对照"
                        : "有据变例") +
                    " · 第 " +
                    (Math.floor(start / 2) + 1) +
                    " 回合分岔"
                  : "本机试走") +
              "</small></span>" +
              icon(select ? "check" : "right", 14) +
              "</button>"
            );
          })
          .join("") +
        "</div>") +
    "</section>"
  );
}
function currentCommentary() {
  const l = getLine(),
    n = state.ply;
  let desc = n ? l.notes?.[n - 1] : "";
  if (!desc && l.intro && n === l.moves.length) desc = l.intro;
  if (state.mode === "duel")
    desc = "需要比较当前局面的走法时，点「指导」即可在棋盘试演。";
  if (!desc && n > 0) desc = positionExplanation(fens[n - 1], l.moves[n - 1]);
  if (!desc) desc = l.intro || study.summary;
  const st = g.status();
  if (st.over && (state.mode === "duel" || n === l.moves.length)) {
    desc =
      st.reason === "checkmate"
        ? "将死。守方已无合法解将。"
        : st.reason === "stalemate"
          ? "困毙。轮到行棋的一方无着可走。"
          : st.reason === "repetition"
            ? "出现重复局面，可回到分岔另行研究。"
            : "本局已终止：" +
              (st.result === "draw"
                ? "和棋"
                : st.result === "red"
                  ? "红胜"
                  : "黑胜");
  }
  return desc;
}
function spokenCommentary() {
  if (state.mode === "duel" && feedback.includes("。"))
    return feedback.slice(feedback.indexOf("。") + 1) || currentCommentary();
  return currentCommentary();
}
function renderSide() {
  if (!host) return;
  const l = getLine(),
    hidden = reviewHidden && !hint,
    n = state.ply;
  const cur = n ? names[n - 1] : "起始局面";
  const desc = currentCommentary();
  const guideButton = host.querySelector<HTMLButtonElement>(
    ".mobile-board-guide",
  );
  if (guideButton)
    guideButton.disabled = engineBusy || hintBusy || g.status().over;
  const compact = host.querySelector("#mobilebrief");
  if (compact)
    compact.innerHTML =
      "<div><small>" +
      esc(turnText()) +
      "行棋 · " +
      esc(cur) +
      "</small><p>" +
      esc(
        hint ||
          (hidden
            ? "独立判断当前局面，点指导查看候选着。"
            : feedback.startsWith("你的应法")
              ? feedback + " " + desc
              : desc),
      ) +
      '</p></div><div class="mobilequick">' +
      btn("mobilelines", "变例", { icon: "branch" }) +
      btn("mobilecoach", "棋评", { icon: "layers" }) +
      "</div>";
  const mobilePlan=host.querySelector(".mobile-plan");
  if(mobilePlan)mobilePlan.innerHTML=assessmentMarkup();
  const note = read<{ text: string; stars: number }>("note:" + key(), {
    text: "",
    stars: 0,
  });
  const source =
    (l as Line & { source?: Study["source"] }).source || study.source;
  const links = source
    ? '<div class="source">谱源 ' +
      (safeUrl(source.url)
        ? '<a target="_blank" rel="noopener" href="' +
          safeUrl(source.url) +
          '">' +
          esc(source.label) +
          " ↗</a>"
        : esc(source.label)) +
      "</div>"
    : "";
  const importFindings = study.id.startsWith("private-")
    ? read<{ ply: number; text: string }[]>("analysis:" + study.id, [])
    : [];
  const finding = importFindings.find((f) => f.ply + 1 === n);
  const reviewLinks = importFindings
    .map((f) =>
      btn("jumpissue", "第 " + (f.ply + 1) + " 着 · " + f.text, {
        value: study.id + "|" + f.ply,
      }),
    )
    .join("");
  const coach =
    '<div class="coach"><div class="turnline"><i class="' +
    (g.turn === "w" ? "rc" : "bc") +
    '"></i>' +
    turnText() +
    "行棋<span>" +
    modes[state.mode] +
    "</span></div><h2>" +
    esc(hidden ? "独立判断下一着" : cur) +
    "</h2><p>" +
    esc(
      hidden ? "先观察子力和攻守次序。想看候选着时，可点下方「指导」。" : desc,
    ) +
    "</p>" +
    (state.forkTask ? '<p class="fork-note">首处分歧 · 回忆指定一着</p>' : state.forkSeen ? '<p class="fork-note">已保存首次分歧</p>'+btn("nav","打开复习卡",{value:"plan",icon:"target"}) : "") +
    (finding
      ? '<p class="feedback">复盘建议 · ' + esc(finding.text) + "</p>"
      : "") +
    (feedback ? '<p class="feedback">' + esc(feedback) + "</p>" : "") +
    (hint
      ? '<div class="hintbox"><strong>\u2197 ' +
        (hintRoute?.source === "book"
          ? "本线推荐"
          : hintRoute?.source === "record" ? "实谱候选" : hintRoute?.source === "quick"
            ? "快速候选"
            : "引擎推荐") +
        "</strong> " +
        esc(hint) +
        "</div>"
      : "") +
    '<div data-plan-panel>' + assessmentMarkup() + '</div><div class="coachactions">' +
    btn(
      "hint",
      hintBusy
        ? "分析中…"
        : engineBusy
          ? "对方应手中"
          : hintRoute
            ? "重播指导"
            : "指导",
      {
        icon: "hint",
        cls: "primary",
        disabled: engineBusy || hintBusy || g.status().over,
      },
    ) +
    btn("readcomment", voiceBusy() ? "停止朗读" : "朗读棋评", {
      icon: "music",
    }) +
    btn("undo", "悔棋", { icon: "undo", disabled: state.ply === 0 }) +
    btn("restart", "重开", { icon: "reset" }) +
    (study === featured
      ? btn("opponent", "对手变招", { icon: "branch" })
      : "") +
    "</div></div>" +
    branchPanel() +
    '<div class="sidefoot">' +
    btn("backmain", "返回正谱", {
      icon: "branch",
      disabled: state.index === 0 && state.mode === "read",
    }) +
    btn("mark", "学习标记", { icon: "flag" }) +
    "</div>" +
    links +
    '<div class="related">' +
    (state.mode === "read" || hint
      ? btn("guidebook", "专题研读要点", { icon: "book" })
      : "") +
    reviewLinks +
    (study.id.startsWith("private-")
      ? btn("reviewgame", "分析实战错着", { value: study.id, icon: "target" })
      : "") +
    relatedStudies()
      .map((s) =>
        btn("openstudy", "关联 · " + s.title, { value: s.id, icon: "book" }),
      )
      .join("") +
    "</div>";
  const notes =
    '<section class="sideblock notes"><div class="sectitle"><h3>' +
    esc(plyLabel(n)) +
    " · " +
    esc(cur) +
    '</h3></div><div class="stars">' +
    [1, 2, 3, 4, 5]
      .map(
        (i) =>
          '<button data-act="star" data-value="' +
          i +
          '" aria-label="' +
          i +
          '星">' +
          (i <= note.stars ? "★" : "☆") +
          "</button>",
      )
      .join("") +
    '</div><textarea id="stepnote" placeholder="记录这个局面的关键判断…" rows="6">' +
    esc(note.text) +
    "</textarea>" +
    btn("savenote", "保存本步批注", { icon: "check", cls: "primary" }) +
    "</section>";
  host.querySelector("#inspector")!.innerHTML =
    '<div class="sidetabs">' +
    Object.entries(tabText)
      .map(([k, v]) =>
        btn("tab", v, {
          value: k,
          icon: k === "coach" ? "layers" : "note",
          cls: tab === k ? "on" : "",
        }),
      )
      .join("") +
    "</div>" +
    (tab === "coach" ? coach : notes);
}
function onSquare(s: string) {
  if (!host || engineBusy || (state.mode === "duel" && g.status().over)) return;
  if (playing) cancel();
  const ms = g.legalMoves().map(moveToUcci);
  if (selected && ms.includes(selected + s)) {
    const move = selected + s;
    selected = "";
    void inputMove(move);
    return;
  }
  selected = ms.some((m) => m.startsWith(s)) && selected !== s ? s : "";
  draw();
}
function appendMove(m: string) {
  const l = getLine(),
    prior = l.moves.slice(0, state.ply);
  if (l.moves[state.ply] === m) {
    state.ply++;
    return;
  }
  const reusable = lines.findIndex(
    (v) =>
      v.moves.length > state.ply &&
      v.moves[state.ply] === m &&
      prior.every((x, j) => v.moves[j] === x),
  );
  if (reusable >= 0) {
    state.index = reusable;
    state.ply++;
    return;
  }
  if (state.index >= study.lines.length && state.ply === l.moves.length) {
    l.moves.push(m);
    l.notes ??= [];
    l.notes.push("");
    state.ply++;
  } else {
    const v = {
      name: "试走 " + notation(g.fen, m),
      moves: [...prior, m],
      notes: [...(l.notes || []).slice(0, state.ply)],
    };
    state.extra.push(v);
    state.index = study.lines.length + state.extra.length - 1;
    state.ply++;
  }
}
async function inputMove(m: string) {
  trackStudy();
  cancel();
  state.pendingReply = false;
  const mode = state.mode,
    l = getLine(),
    wanted = l.moves[state.ply],
    choices = mode === "duel" || mode === "read" ? [] : choicesAt(),
    candidate = choices.find((v) => v.move === m);
  const target = state.forkTask;
  if (target && mode==="memory" && wanted) {
    if(m!==wanted){
      feedback=candidate?"这也是一条收录变例。请再试指定谱线。":"与指定谱线不同，请再试一次。";
      draw();toast(feedback);return;
    }
    delete state.forkTask;
    appendMove(m);
    state.mode="read";reviewHidden=false;
    feedback=complete(target)?"已回忆首处分歧。可以沿当前谱线继续研究。":"本次走对了，浏览器未能保存进度。";
    draw("move","coach");toast(feedback);return;
  }
  let captured=false;
  if ((mode==="apply"||mode==="read"||mode==="duel") && !state.reviewKey && !state.forkSeen &&
    (study.kind==="opening"||study.kind==="master") && wanted && m!==wanted &&
    state.index<study.lines.length && !isErrorLine(l)) {
    const alternative=choicesAt().find(x=>x.move===m);
    captured=remember(study,state.index,state.ply,g.fen,m,alternative?study.lines[alternative.idx].name:"");
    state.forkSeen=captured;
    if(captured)toast("首次分歧已存入学习计划");
  }
  if (mode === "memory" && wanted && m !== wanted) {
    feedback = "这着偏离所选谱序。可以点「指导」回忆本谱，或切到实战应变比较。";
    record("mistake", study.id + "@" + key(), {
      id: study.id,
      fen: g.fen,
      ply: state.ply,
      index: state.index,
      expected: wanted,
      mode,
    });
    draw();
    if (settings.coachVoice) speak(feedback);
    return;
  }
  if (
    mode === "apply" &&
    !candidate &&
    (wanted || study.kind === "mate") &&
    (study.kind === "tactic" ||
      study.kind === "mate" ||
      study.kind === "ending")
  ) {
    const accepted =
      (study as Study & { acceptedMoves?: string[] }).acceptedMoves || [];
    if (
      !(state.ply === 0 && accepted.includes(m)) &&
      !verifiedMatePaths().some((path) => path.startsWith(m))
    ) {
      feedback = "本题记录的达标续着没有这一着。可在自由推演中验证你的方案。";
      record("mistake", study.id + "@" + key(), {
        id: study.id,
        fen: g.fen,
        ply: state.ply,
        index: state.index,
        expected: wanted,
        mode,
      });
      draw();
      if (settings.coachVoice) speak(feedback);
      return;
    }
  }
  if (mode === "apply" && candidate && candidate.idx !== state.index) {
    state.index = candidate.idx;
    state.ply = candidate.ply;
    timeline();
  }
  if (
    (mode === "apply" || mode === "memory") &&
    state.reviewKey &&
    (candidate || m === wanted)
  ) {
    record("done", state.reviewKey, { reviewKey: state.reviewKey });
    delete state.reviewKey;
  }
  const ownReason = candidate
    ? study.lines[candidate.idx].notes?.[candidate.ply] ||
      study.lines[candidate.idx].intro
    : "";
  const trap =
    mode === "apply" &&
    !candidate &&
    study.kind === "opening" &&
    state.ply === study.startPly
      ? study.lines.find(
          (v) =>
            isErrorLine(v) &&
            v.moves[state.ply] === m &&
            prefix(l.moves, v.moves) >= state.ply,
        )
      : undefined;
  if (trap) {
    record("mistake", study.id + "@" + key(), {
      id: study.id,
      fen: g.fen,
      ply: state.ply,
      index: 0,
      expected: study.lines[0].moves[state.ply],
      mode,
    });
    state.index = study.lines.indexOf(trap);
    timeline();
  }
  const proof =
    mode === "apply" && study.kind === "mate"
      ? verifiedMatePaths()
          .filter((p) => p.startsWith(m))
          .sort((a, b) => b.length - a.length)[0]
      : undefined;
  appendMove(m);
  state.pendingReply = mode === "duel";
  feedback = trap
    ? "误应复盘 · " + trap.intro
    : mode === "apply" && candidate
      ? ownReason
        ? "你的应法 · " + ownReason
        : "已接入有谱源的应法。"
      : mode === "apply"
        ? "已转入实战分析，继续检验后续变化。"
        : "";
  reviewHidden = false;
  draw("move", "coach");
  if (mode === "read") return;
  if (
    (mode === "memory" || mode === "apply") &&
    state.ply === getLine().moves.length &&
    state.index < study.lines.length
  ) {
    if (!isErrorLine(getLine()))
      record("done", study.id, { id: study.id, mode });
    feedback = "本线练习完成。可回到分岔，换一种应法复练。";
    draw();
    return;
  }
  if (g.status().over) {
    state.pendingReply = false;
    if (
      mode === "apply" &&
      study.kind === "mate" &&
      g.status().reason === "checkmate"
    )
      record("done", study.id, { id: study.id, mode });
    persist();
    return;
  }
  const token = generation;
  let reply =
    proof && proof.length >= 8
      ? proof.slice(4, 8)
      : mode === "memory" || mode === "apply"
        ? getLine().moves[state.ply]
        : undefined;
  engineBusy = true;
  state.pendingReply = true;
  state.bookReply = reply;
  persist();
  renderSide();
  try {
    if (!reply) {
      const a = await opponentSearch(
        getRoot(),
        getLine().moves.slice(0, state.ply),
        mode === "duel" ? 300 : 500,
        undefined,
        () => generation === token,
        g.fen,
      );
      if (token !== generation) return;
      reply = a.best;
      if (
        mode !== "duel" &&
        reply &&
        g.legalMoves().map(moveToUcci).includes(reply)
      )
        feedback =
          a.engine +
          " · 深度 " +
          a.depth +
          "。" +
          positionExplanation(g.fen, reply, a.pv);
    }
    await moveSettled;
    if (
      token !== generation ||
      !reply ||
      !g.legalMoves().map(moveToUcci).includes(reply)
    )
      return;
    acceptReply(reply);
  } catch (e) {
    if (token === generation) feedback = "计算未完成：" + (e as Error).message;
  } finally {
    if (token === generation) {
      state.pendingReply = false;
      delete state.bookReply;
      engineBusy = false;
      draw("move", "coach");
    }
  }
}
function assessmentMarkup(){
  if (!hint && !deepStatus && !variations.length) return "";
  const lines=variations.map((row,i)=>{
    const first=row.steps[0];
    if(!first)return "";
    const sequence=row.steps.map(s=>'<span><small>'+s.side+'</small>'+esc(s.name)+'</span>').join("");
    return '<section class="coach-variation"><header><b>'+esc(row.title)+'</b>'+
      (row.depth?'<small>'+(row.evaluation?esc(row.evaluation)+' · ':'')+'深度 '+row.depth+'</small>':'')+'</header>'+
      '<p>'+esc(planText(row.steps))+'</p><div class="coach-sequence">'+sequence+'</div>'+
      (row.steps.length>1?btn("planline","推演这条变化",{value:String(i),icon:"play"}):'')+'</section>';
  }).join("");
  const ref=reference?'<p class="coach-evidence">同局面实谱 · '+esc(notation(g.fen,reference.move))+
    '，见于本库 '+reference.games+' 局赛事谱、'+reference.openings+' 个开局专题。'+
    (safeUrl(reference.url)?'<a href="'+esc(reference.url)+'" target="_blank" rel="noopener">'+esc(reference.title)+' ↗</a>':esc(reference.title))+'</p>':"";
  return '<div class="coach-plan">'+lines+ref+
    (deepStatus?'<p class="deep-state" role="status">'+esc(deepStatus)+'</p>':'')+
    (!hasStrongSupport() && navigator.serviceWorker?.controller && window.self===window.top && !sessionStorage.getItem("deep-reload-attempt")
      ?btn("enabledeep","保留棋局并重新载入深算",{icon:"reset"}):"")+
    '<div class="coach-depth">'+btn("deepcoach",deepBusy?"研判中…":"主变深算 · 8 秒",{icon:"target",disabled:deepBusy || engineBusy || hintBusy || g.status().over})+
    btn("deepcoach","长考 · 30 秒",{value:"study",disabled:deepBusy || engineBusy || hintBusy || g.status().over})+'</div>'+'</div>';
}
function refreshAssessment(){
  for(const panel of document.querySelectorAll<HTMLElement>("[data-plan-panel]"))panel.innerHTML=assessmentMarkup();
}
async function attachReference(fen:string,move:string){
  const token=generation, id=deepId;
  try{
    const found=await studyReference(fen,move);
    if(token===generation && id===deepId && g.fen===fen){reference=found;refreshAssessment();}
  }catch{ /* The board and search continue without the local study index. */ }
}
async function assessPosition(level: "standard" | "deep" | "study"){
  const principalMs = {standard:2400, deep:8000, study:30000}[level];
  const replyMs = {standard:1100, deep:3000, study:6000}[level];
  if(deepBusy || g.status().over || !host)return;
  const fen=g.fen, token=generation, id=++deepId, root=getRoot(), history=getLine().moves.slice(0,state.ply);
  const valid=()=>Boolean(host && generation===token && id===deepId && g.fen===fen);
  const status=(message:string)=>{if(valid() && deepStatus!==message){deepStatus=message;refreshAssessment();}};
  deepBusy=true;deepFen=fen;
  const prescribed=hintRoute?.source==="book";
  if(!prescribed)void attachReference(fen,hintRoute?.move||"");
  try{
    const proof=await findShortMate(root,history,fen,level==="standard"?1100:3000,valid);
    if(!valid())return;
    if(proof){
      const steps=explainLine(fen,proof.line), title="已验强杀 · "+proof.turns+" 着内将死";
      variations=[...(prescribed?variations.filter(v=>v.title==="所选谱线"):[]),{title,steps}];
      if(proof.alternative)variations.push({title:"对手换一种应法",steps:explainLine(fen,proof.alternative)});
      if(!prescribed){hintRoute={fen,move:proof.line[0],source:"engine",alternatives:[]};hint=title+"。"+planText(steps);}
      status(proof.defenses?"首着之后的 "+proof.defenses+" 种合法防守均在限步内将死。":"此着直接将死。");
      if(!selected && !previewOrigin && !finishMove)draw();else renderSide();
      return;
    }
    if(!hasStrongSupport()){
      status("当前会话使用轻量搜索。支持隔离的浏览器刷新后可启用皮卡鱼。");
      return;
    }
    status(strongReady()?"皮卡鱼正在比较候选着":"准备皮卡鱼，当前可以继续走棋");
    const [a]=await strongSearch(root,history,fen,principalMs,1,valid,status);
    if(!valid())return;
    const principal=explainLine(fen,a.pv);
    if(!principal.length)return;
    const book=prescribed?variations.filter(v=>v.title==="所选谱线"):[];
    variations=[...book,{title:"皮卡鱼主变",steps:principal,depth:a.depth,evaluation:redEvaluation(a,g.turn==="w")}];
    if(!prescribed){
      hintRoute={fen,move:a.best,source:"engine",alternatives:[]};
      hint="皮卡鱼 NNUE · 深度 "+a.depth+"。"+planText(principal);
    }
    void attachReference(fen,a.best);
    // Do not take a piece out of the player's hand or interrupt an actual move.
    if(!selected && !previewOrigin && !finishMove)draw();else renderSide();
    const next=new Game(fen);next.moveUcci(a.best);
    const legal=next.status();
    if(!legal.over && legal.legalMoves>1){
      status("正在复核对手的另一种抵抗");
      const replies=await strongSearch(root,[...history,a.best],next.fen,replyMs,2,valid);
      if(!valid())return;
      const other=replies.find(r=>r.best!==a.pv[1]);
      if(other)variations.push({title:"对手换一种应法",steps:explainLine(fen,[a.best,...other.pv]),depth:other.depth,evaluation:redEvaluation(other,next.turn==="w")});
    }
    status("皮卡鱼 NNUE · "+({standard:"标准",deep:"加深",study:"长考"}[level])+"研判。续着随对手的实际选择变化。");
  }catch(e){if(valid())status("深算暂不可用："+(e as Error).message);}
  finally{if(valid()){deepBusy=false;refreshAssessment();}}
}
async function giveHint() {
  if (engineBusy || hintBusy || g.status().over) return;
  selected = "";
  if (playing) cancel();
  if (hintRoute?.fen === g.fen) {
    void previewHint();
    if (settings.coachVoice) speak(hint);
    return;
  }
  const l = getLine();
  const expected = l.moves[state.ply];
  const singleLine =
    study.lines.length === 1 &&
    l === study.lines[0] &&
    expected &&
    !isErrorLine(l);
  const options =
    state.mode === "duel"
      ? []
      : singleLine
        ? [{ move: expected, idx: 0, ply: state.ply }]
        : choicesAt();
  const current =
    state.mode === "memory" && expected
      ? { move: expected, idx: state.index, ply: state.ply }
      : options.find((c) => c.move === expected) || options[0];
  if (current && state.mode !== "duel") {
    const sameLine = current.move === expected;
    const reason =
      (sameLine && l.notes?.[state.ply]) ||
      lines[current.idx].notes?.[current.ply] ||
      lines[current.idx].intro ||
      "可沿棋谱比较后续变化。";
    hintRoute = {
      fen: g.fen,
      move: current.move,
      source: "book",
      alternatives: options
        .map((c) => c.move)
        .filter((m) => m !== current.move)
        .slice(0, 2),
    };
    hint =
      "本线可试 " +
      notation(g.fen, current.move) +
      "。" +
      reason +
      (options.length > 1
        ? " 其他有据应法：" +
          options
            .filter((c) => c.move !== current.move)
            .map((c) => notation(g.fen, c.move))
            .join("、") +
          "。"
        : "");
    deepFen=g.fen;
    const bookLine=lines[current.idx].moves.slice(current.ply,current.ply+9);
    variations=[{title:"所选谱线",steps:explainLine(g.fen,bookLine)}];
    void attachReference(g.fen,current.move);
    draw();
    void previewHint();
    if (settings.coachVoice) speak(hint);
    return;
  }
  const token = generation;
  const requestedFen = g.fen;
  const records=studyReference(requestedFen).catch(()=>undefined);
  hintBusy = true;
  renderSide();
  try {
    const a = await analyse(
      getRoot(),
      getLine().moves.slice(0, state.ply),
      550,
      undefined,
      () => token === generation,
      requestedFen,
    );
    if (
      token === generation &&
      requestedFen === g.fen &&
      g.legalMoves().map(moveToUcci).includes(a.best)
    ) {
      const ref=await Promise.race([records,new Promise<undefined>(done=>setTimeout(()=>done(undefined),70))]);
      if(token!==generation || requestedFen!==g.fen)return;
      const useRecord=ref && a.depth<=2 && g.legalMoves().some(m=>moveToUcci(m)===ref.move);
      deepFen=g.fen;
      const recordLine=useRecord?findStudy(ref.id)?.lines[ref.line]?.moves.slice(ref.ply):undefined;
      const firstLine=explainLine(g.fen,useRecord?(recordLine||[ref.move]):a.pv);
      variations=firstLine.length>1?[{title:useRecord?"实战参照":"快速搜索主变",steps:firstLine,depth:useRecord?undefined:a.depth}]:[];
      hintRoute = {
        fen: g.fen,
        move: useRecord?ref.move:a.best,
        source: useRecord?"record":a.depth <= 1 ? "quick" : "engine",
        alternatives: [],
      };
      hint = useRecord ? "当前实谱可参照"+notation(g.fen,ref.move)+"。"+planText(firstLine) :
        a.engine +
        " · 深度 " +
        a.depth +
        "。" +
        positionExplanation(g.fen, a.best, a.pv);
    }
  } catch (e) {
    if (token === generation) feedback = (e as Error).message;
  } finally {
    if (token === generation) {
      hintBusy = false;
      draw();
      if (requestedFen === g.fen && hint) {
        void assessPosition("standard");
        void previewHint();
        if (settings.coachVoice) speak(hint);
      }
    }
  }
}
function canReplayHint() {
  return Boolean(
    hintRoute &&
      (!getLine().moves.length ||
        state.mode === "memory" ||
        state.mode === "apply"),
  );
}
function togglePlay() {
  if (!playing && canReplayHint()) {
    void previewHint();
    return;
  }
  if (!playing && (hintRoute || hintBusy)) cancel();
  if (playing) {
    cancel();
    draw();
    return;
  }
  if (state.mode !== "read" && state.mode !== "duel") {
    toast("请切换到棋谱研读后播放完整线路");
    return;
  }
  if (!getLine().moves.length) return;
  if (state.ply === getLine().moves.length) {
    state.ply = 0;
    draw("jump");
  }
  playing = window.setInterval(() => {
    if (finishMove || voiceBusy() || document.hidden) return;
    if (state.ply >= getLine().moves.length) {
      cancel();
      draw();
      return;
    }
    trackStudy();
    state.ply++;
    draw();
  }, 1150 / rate);
  draw();
}
export function beginReview(
  s: Study,
  index: number,
  ply: number,
  reviewKey?: string,
  forkTask?: string,
) {
  openStudy(s);
  state.index = index;
  state.ply = ply;
  state.home = index;
  state.origin = ply;
  state.mode = forkTask ? "memory":"apply";
  state.forkTask = forkTask;
  state.reviewKey = reviewKey;
  reviewHidden = true;
}
export function beginDuel() {
  openStudy(free, "duel", true);
  state.mode = "duel";
}
export function readerChange(id: string, val: string) {
  if (!host) return;
  if (id === "speed") {
    rate = Number(val);
    if (playing) {
      cancel();
      togglePlay();
    }
  }
  if (id === "seek") {
    const n = Number(val);
    if ((state.mode === "memory" || state.mode === "apply") && n > state.ply) {
      toast("训练时可用「指导」查看下一着");
      draw();
      return;
    }
    visit(state.index, n);
  }
}
export async function readerAction(act: string, v: string): Promise<boolean> {
  if (!host) return false;
  switch (act) {
    case "readcomment":
      if (voiceBusy()) {
        stopVoice();
        break;
      }
      warmVoice();
      speak(
        hint ||
          (reviewHidden
            ? "先独立判断，点指导后可听候选着。"
            : spokenCommentary()),
        false,
        !reviewHidden && state.ply
          ? positionExplanation(
              fens[state.ply - 1],
              getLine().moves[state.ply - 1],
            )
          : undefined,
      );
      break;
    case "mobilelines":
      modal("当前变例", branchPanel());
      break;
    case "mobilecoach":
      tab = "coach";
      renderSide();
      modal(
        "本步棋评",
        host.querySelector(".coach")?.innerHTML || "<p>请打开局面解析。</p>",
      );
      break;
    case "first":
      visit(state.index, 0);
      break;
    case "last":
    case "next":
    case "ply": {
      const to =
        act === "last"
          ? getLine().moves.length
          : act === "next"
            ? state.ply + 1
            : Number(v);
      if (
        (state.mode === "memory" || state.mode === "apply") &&
        to > state.ply
      ) {
        toast("请实际落子，或点「指导」");
        break;
      }
      visit(state.index, to, act === "next" ? "move" : "jump");
      break;
    }
    case "prev":
      visit(state.index, state.ply - 1);
      break;
    case "line": {
      closeModal();
      const i = Number(v),
        newLine = lines[i];
      if (!newLine) break;
      const shared = prefix(newLine.moves, getLine().moves);
      state.mode = "read";
      reviewHidden = false;
      visit(
        i,
        i === state.index
          ? state.ply
          : Math.min(shared + 1, newLine.moves.length),
        "branch",
      );
      break;
    }
    case "play":
      if (!playing) revealBoard();
      togglePlay();
      break;
    case "hint":
      closeModal();
      revealBoard();
      await giveHint();
      break;
    case "enabledeep":
      if (!hasStrongSupport() && navigator.serviceWorker?.controller && window.self===window.top){
        persist(); sessionStorage.setItem("deep-reload-attempt","1"); sessionStorage.setItem("resume-deep-fen",g.fen); location.reload();
      }
      break;
    case "deepcoach":
      if (!engineBusy && !hintBusy && !g.status().over) void assessPosition(v==="study"?"study":"deep");
      break;
    case "planline": {
      const row=variations[Number(v)];
      if(row && deepFen===g.fen){closeModal();revealBoard();void previewHint(row.steps.map(x=>x.move));}
      break;
    }
    case "guidebook": {
      const s = study as Study & {
        pitfall?: { moves: string[]; note: string };
        tablebase?: { result: string; pairedStudy: string };
        mateIn?: number;
        evidence?: { condition?: string };
        reachesStudy?: string;
        openingGuide?: {
          efficiency?: string;
          structure?: string;
          direction?: string;
        };
      };
      const texts = [
        s.summary,
        getLine().intro,
        s.evidence?.condition,
        s.pitfall
          ? "易错尝试 · " +
            s.pitfall.moves
              .map((m, i) =>
                notation(replay(getRoot(), s.pitfall!.moves, i).fen, m),
              )
              .join(" · ") +
            "。" +
            s.pitfall.note
          : "",
        s.tablebase
          ? "根局面 DTM 表库结论：" +
            s.tablebase.result +
            "。可以打开配对局面，对照移一格前后的胜和。"
          : "",
        ...Object.values(s.openingGuide || {}),
      ].filter(
        (x, i, arr) => typeof x === "string" && x && arr.indexOf(x) === i,
      );
      modal(
        "专题研读要点",
        "<h3>" +
          esc(s.title) +
          "</h3>" +
          texts.map((x) => "<p>" + esc(x) + "</p>").join("") +
          (s.tablebase && findStudy(s.tablebase.pairedStudy)
            ? btn("openstudy", "对照胜和边界", {
                value: s.tablebase.pairedStudy,
              })
            : "") +
          (s.reachesStudy && findStudy(s.reachesStudy)
            ? btn("openstudy", "进入兑子后的残局", { value: s.reachesStudy })
            : ""),
      );
      break;
    }
    case "tab":
      tab = v;
      renderSide();
      break;
    case "motion":
      boardSetting("reduced", !settings.reduced);
      break;
    case "camera":
      board?.resetCamera();
      break;
    case "skin":
      settings.skin = settings.skin === "wood" ? "metal" : "wood";
      save("board-settings", settings);
      board?.configure(settings);
      draw();
      break;
    case "settings":
      modal(
        "棋盘设置",
        '<div class="settinglist">' +
          Object.entries({
            coordinates: "棋盘坐标",
            paths: "上一步路径",
            guides: "变例辅助线",
            rotate: "拖动旋转视角",
            sound: "走子、吃子与将杀音效",
            demoVoice: "演示语音报着",
            coachVoice: "落子后讲解 · 微软晓晓",
            reduced: "柔和走子（关闭可看完整跳跃）",
          })
            .map(
              ([k, t]) =>
                "<label>" +
                t +
                '<input type="checkbox" data-setting="' +
                k +
                '" ' +
                (settings[k as keyof BoardSettings] ? "checked" : "") +
                "></label>",
            )
            .join("") +
          "</div>",
      );
      break;
    case "opponent":
      modal(
        "练习黑方变招",
        '<p>从 5. 兵七进一 接着练。选好黑方的应着后，先读它的用意，再自己走红棋。</p><div class="choices">' +
          [
            [0, "平炮兑车"],
            [4, "马盘河"],
            [5, "补左象"],
          ]
            .map(([i, t]) =>
              btn("tryopponent", String(t), {
                value: String(i),
                icon: "branch",
              }),
            )
            .join("") +
          "</div>",
      );
      break;
    case "tryopponent": {
      const i = Number(v);
      if (study !== featured || ![0, 4, 5].includes(i)) break;
      closeModal();
      state.mode = "apply";
      state.home = i;
      state.origin = 10;
      reviewHidden = false;
      visit(i, 10, "branch");
      if (settings.coachVoice) speak(currentCommentary());
      break;
    }
    case "tryline":
      delete state.forkTask;
      state.forkSeen=false;
      cancel();
      state.mode = "apply";
      state.origin = state.ply;
      state.home = state.index;
      reviewHidden = false;
      feedback = "请在棋盘落子，再看黑方的回应。";
      draw();
      break;
    case "mode":
      modal(
        "训练方式",
        '<div class="choices">' +
          Object.entries({
            read: "逐着研读并保留试走旁支",
            memory: "按选定主变严格检查谱序",
            apply: "接受有依据的变例，练习对方变招",
            duel: "从当前盘面与引擎继续走",
          })
            .map(
              ([k, d]) =>
                '<button data-act="setmode" data-value="' +
                k +
                '"><strong>' +
                modes[k as Mode] +
                "</strong><span>" +
                d +
                "</span></button>",
            )
            .join("") +
          "</div>",
      );
      break;
    case "setmode":
      delete state.forkTask;
      state.forkSeen=false;
      cancel();
      state.mode = v as Mode;
      if (state.mode === "duel") {warmEngine();warmStrong();}
      state.origin = state.ply;
      state.home = state.index < study.lines.length ? state.index : 0;
      reviewHidden = state.mode === "memory" || !!state.reviewKey;
      feedback = "";
      closeModal();
      draw();
      break;
    case "backmain":
      delete state.forkTask;
      state.forkSeen=false;
      state.mode = "read";
      reviewHidden = false;
      visit(
        0,
        Math.min(
          state.index === 0
            ? state.origin
            : prefix(study.lines[0].moves, getLine().moves),
          study.lines[0].moves.length,
        ),
        "branch",
      );
      break;
    case "undo":
      closeModal();
      visit(
        state.index,
        Math.max(
          state.origin > state.ply
            ? 0
            : state.mode === "read"
              ? 0
              : state.origin,
          state.ply - (state.mode === "read" || engineBusy ? 1 : 2),
        ),
      );
      break;
    case "restart":
      closeModal();
      cancel();
      feedback = "";
      state.ply = state.mode === "duel" && study === free ? 0 : state.origin;
      state.index = state.home;
      if (study === free) {
        state.extra = [];
        state.home = 0;
        state.origin = 0;
        state.index = 0;
      }
      draw("jump");
      break;
    case "savenote": {
      const n = read("note:" + key(), { text: "", stars: 0 });
      n.text = document.querySelector<HTMLTextAreaElement>("#stepnote")!.value;
      save("note:" + key(), n);
      toast("本步批注已保存");
      break;
    }
    case "star": {
      const n = read("note:" + key(), { text: "", stars: 0 });
      n.text =
        document.querySelector<HTMLTextAreaElement>("#stepnote")?.value || "";
      n.stars = n.stars === Number(v) ? 0 : Number(v);
      save("note:" + key(), n);
      renderSide();
      break;
    }
    case "mark":
      modal(
        "学习标记",
        '<div class="choices">' +
          ["掌握", "待复习", "重点"]
            .map((s) =>
              btn("setmark", s, {
                value: s,
                icon: last("mark", study.id) === s ? "check" : "flag",
              }),
            )
            .join("") +
          "</div>",
      );
      break;
    case "setmark":
      record("mark", study.id, v);
      closeModal();
      toast("已标记为" + v);
      break;
    default:
      return false;
  }
  return true;
}
export function boardSetting(k: string, v: boolean) {
  if (k in settings && k !== "skin") {
    (settings as any)[k] = v;
    if (k === "coachVoice" || k === "demoVoice") {
      if (v) warmVoice();
      else stopVoice();
    }
    save("board-settings", settings);
    board?.configure(settings);
    draw();
  }
}
