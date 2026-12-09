import tracks from "./music-tracks.json";
import { btn, esc, icon, modal } from "./ui";
import { read, save } from "./storage";

const moods = { calm: "闲雅舒缓", tense: "激烈鏖战" } as const;
type Track = (typeof tracks)[number];
type Status = "loading" | "playing" | "blocked" | "paused" | "error";
const key = "instrumental-music";
const previous = read(key, { track: tracks[0].id, enabled: true, volume: 72 });
let current = tracks.find((track) => track.id === previous.track) ?? tracks[0];
let enabled = previous.enabled !== false;
let volume = Number.isFinite(previous.volume)
  ? Math.max(0, Math.min(100, previous.volume))
  : 72;
let status: Status = "paused";
let attempt = 0;
const player = new Audio();
player.id = "study-audio";
player.preload = "none";
player.hidden = true;
const playlist = () => tracks.filter((track) => track.mood === current.mood);
function saveSettings() {
  try {
    save(key, { track: current.id, enabled, volume });
  } catch {
    /* Storage can be full or disabled; keep this session's controls active. */
  }
}
player.volume = 0.5;
const hardwareVolume = Math.abs(player.volume - 0.5) > 0.01;
const time = (seconds: number) =>
  Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");

let ducked = false;
export function duckMusic(on: boolean) {
  if (ducked === on) return;
  ducked = on;
  setVolume();
}
function setVolume() {
  player.volume = (volume / 100) ** 2 * (ducked ? 0.24 : 1);
  player.muted = volume === 0 || (ducked && hardwareVolume);
}
function update() {
  const header =
    document.querySelector<HTMLButtonElement>('[data-act="music"]');
  if (header) {
    header.dataset.playing = String(status === "playing");
    header.title = "棋室配乐 · " + current.title;
  }
  const panel = document.querySelector<HTMLElement>("#music-panel");
  if (!panel) return;
  panel.dataset.mood = current.mood;
  panel.querySelector<HTMLElement>(".music-title")!.textContent = current.title;
  panel.querySelector<HTMLElement>(".music-byline")!.textContent =
    current.ensemble;
  const states: Record<Status, string> = {
    loading: "载入中",
    playing: "正在播放",
    paused: enabled ? "已暂停" : "已关闭",
    blocked: "等待点击播放",
    error: "曲目未能载入，可重试或切歌",
  };
  panel.querySelector<HTMLElement>(".music-state")!.textContent =
    states[status];
  const toggle = panel.querySelector<HTMLButtonElement>(
    '[data-act="music-play"]',
  )!;
  const active = enabled && (status === "loading" || status === "playing");
  const action = active
    ? "暂停配乐"
    : status === "error"
      ? "重试播放"
      : "播放配乐";
  toggle.innerHTML = icon(active ? "pause" : "play", 17);
  toggle.setAttribute("aria-label", action);
  toggle.title = action;
  const power = panel.querySelector<HTMLInputElement>("#music-enabled")!;
  power.checked = enabled;
  const level = panel.querySelector<HTMLInputElement>("#music-volume")!;
  level.value = String(volume);
  level.hidden = hardwareVolume;
  panel.querySelector("output")!.textContent = hardwareVolume
    ? "使用设备音量键"
    : volume + "%";
  for (const b of panel.querySelectorAll<HTMLButtonElement>(
    '[data-act="music-mood"]',
  )) {
    b.setAttribute("aria-pressed", String(b.dataset.value === current.mood));
  }
  const list = panel.querySelector<HTMLElement>(".music-tracks")!;
  if (list.dataset.mood !== current.mood) {
    list.dataset.mood = current.mood;
    list.innerHTML = playlist()
      .map(
        (track) =>
          '<button type="button" data-act="music-track" data-value="' +
          esc(track.id) +
          '" aria-label="播放' +
          esc(track.title) +
          '"><i aria-hidden="true">' +
          icon("music", 15) +
          "</i><span><b>" +
          esc(track.title) +
          "</b><small>" +
          esc(track.ensemble) +
          "</small></span><time>" +
          time(track.seconds) +
          "</time></button>",
      )
      .join("");
  }
  for (const b of list.querySelectorAll("button")) {
    b.setAttribute("aria-pressed", String(b.dataset.value === current.id));
  }
}
function fail(name: string) {
  if (!enabled) return;
  status = name === "NotAllowedError" ? "blocked" : "error";
  update();
}
async function play() {
  if (!enabled) return;
  const serial = ++attempt;
  status = "loading";
  if (player.dataset.track !== current.id || player.error) {
    player.dataset.track = current.id;
    player.src = new URL(
      "./music/" + current.id + ".mp3",
      document.baseURI,
    ).href;
    player.load();
  }
  update();
  try {
    await player.play();
    if (serial !== attempt || !enabled) return;
    status = player.paused ? "paused" : "playing";
    update();
  } catch (error) {
    if (serial === attempt)
      fail(error instanceof DOMException ? error.name : "MediaError");
  }
}
function power(on: boolean) {
  enabled = on;
  saveSettings();
  if (on) {
    void play();
    return;
  }
  ++attempt;
  player.pause();
  status = "paused";
  update();
}
function select(track: Track, start: boolean) {
  if (current.id !== track.id) {
    ++attempt;
    player.pause();
    status = "paused";
    current = track;
  }
  if (start) enabled = true;
  saveSettings();
  if (enabled) void play();
  else update();
}
function advance(offset: number) {
  const list = playlist();
  const i = list.findIndex((track) => track.id === current.id);
  select(list[(i + offset + list.length) % list.length], false);
}
export function openMusic() {
  modal(
    "棋室配乐",
    '<div id="music-panel"><section class="music-now"><div class="music-disc" aria-hidden="true"><i>弈</i></div><div><small class="music-state" role="status"></small><h3 class="music-title"></h3><span class="music-byline"></span></div><div class="music-transport">' +
      btn("music-prev", "上一首", { icon: "start", only: true }) +
      btn("music-play", "播放配乐", { icon: "play", only: true }) +
      btn("music-next", "下一首", { icon: "end", only: true }) +
      '</div></section><div class="music-moods" role="group" aria-label="曲风">' +
      Object.entries(moods)
        .map(([id, label]) => btn("music-mood", label, { value: id }))
        .join("") +
      '</div><div class="music-tracks" role="group" aria-label="当前曲风的曲目"></div><div class="music-settings"><label><input id="music-enabled" type="checkbox">开启配乐并在进站时播放</label><label class="music-level">音量<input id="music-volume" type="range" min="0" max="100" step="1"><output></output></label></div></div>',
  );
  update();
}
export function musicAction(action: string, value: string) {
  switch (action) {
    case "music":
      openMusic();
      break;
    case "music-play":
      power(!(enabled && (status === "playing" || status === "loading")));
      break;
    case "music-prev":
      advance(-1);
      break;
    case "music-next":
      advance(1);
      break;
    case "music-mood": {
      if (value === current.mood) break;
      const track = tracks.find((t) => t.mood === value);
      if (track) select(track, false);
      break;
    }
    case "music-track": {
      const track = tracks.find((t) => t.id === value);
      if (track) select(track, true);
      break;
    }
  }
}
export function startMusic() {
  setVolume();
  document.body.append(player);
  navigator.serviceWorker?.addEventListener("controllerchange", () => {
    if (enabled && status === "error") void play();
  });
  player.addEventListener("ended", () => {
    if (enabled) advance(1);
  });
  player.addEventListener("error", () => {
    if (player.error) fail("MediaError");
  });
  player.addEventListener("pause", () => {
    if (player.paused && status === "playing" && !player.ended) {
      status = "paused";
      update();
    }
  });
  // Retry a policy-blocked start within the user's gesture. Music controls
  // handle their own intent, so opening the panel to turn music off is quiet.
  function unlock(event: Event) {
    if (
      !event.isTrusted ||
      status !== "blocked" ||
      !enabled ||
      (event.target instanceof Element &&
        event.target.closest('#music-panel,[data-act="music"]'))
    )
      return;
    if (
      event instanceof KeyboardEvent &&
      (event.repeat || event.ctrlKey || event.altKey || event.metaKey)
    )
      return;
    void play();
  }
  document.addEventListener("click", unlock, true);
  document.addEventListener("pointerup", unlock, true);
  document.addEventListener("keydown", unlock, true);
  document.addEventListener("change", (event) => {
    const input = event.target;
    if (input instanceof HTMLInputElement && input.id === "music-enabled")
      power(input.checked);
  });
  document.addEventListener("input", (event) => {
    const input = event.target;
    if (input instanceof HTMLInputElement && input.id === "music-volume") {
      volume = input.valueAsNumber;
      setVolume();
      saveSettings();
      update();
    }
  });
  if (enabled) void play();
  else update();
}
