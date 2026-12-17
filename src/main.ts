import "./style.css";
import "./music.css";
import { startMusic, musicAction } from "./music";
import {
  catalog,
  labels,
  loadLibrary,
  findStudy,
  addImport,
  publicStudies,
} from "./library";
import { featured } from "./featured";
import { esc, btn, icon, modal, closeModal, toast } from "./ui";
import {
  read,
  save,
  record,
  last,
  account,
  syncStatus,
  emailSignIn,
  signOut,
  sync,
  subscribe,
  pairCode,
  joinPair,
} from "./storage";
import {
  openStudy,
  restoreStudy,
  mountReader,
  stopReader,
  readerAction,
  readerChange,
  boardSetting,
  beginReview,
  beginDuel,
  currentStudy,
} from "./reader";
import {
  planHTML,
  planAction,
  submitPlan,
  replaceTask,
  reviewItems,
} from "./planner";
import { forks,uid,valid } from "./forks";
import { parseImportPreview, notation, Game, START_FEN } from "./chess";
import { analyse } from "./engine";
import type { Study } from "./types";

let page = "reader",
  filter = "all",
  query = "",
  limit = 36,
  reviewRun = 0;
const pages: Record<string, [string, string]> = {
  reader: ["棋谱研读", "book"],
  topics: ["专题训练", "layers"],
  masters: ["名局典藏", "grid"],
  plan: ["学习计划", "flag"],
};
const $ = (s: string) => document.querySelector<HTMLElement>(s)!;
const ui = document.querySelector("#app")!;
ui.innerHTML =
  '<header class="mast"><div class="mastin"><button class="brand" data-act="nav" data-value="reader"><span class="seal">弈</span><b>弈研棋室</b></button><nav id="nav"></nav><div class="accounttools">' +
  btn("music", "配乐", { icon: "music" }) +
  btn("import", "导入棋谱", { icon: "upload" }) +
  btn("account", "同步进度", { icon: "cloud" }) +
  '</div></div></header><main id="content"></main><footer><span class="footmark">弈</span><span>弈研棋室</span><div>' +
  btn("duel", "自由对弈", { icon: "swords" }) +
  btn("about", "谱源与版本", { icon: "book" }) +
  "</div></footer>";
function navigate(dest: string, keep = false) {
  if (!pages[dest]) return;
  const old = page;
  reviewRun++;
  if (old === "reader" && dest !== "reader") stopReader();
  page = dest;
  filter = "all";
  query = "";
  limit = 36;
  if (page === "reader" && !keep) restoreStudy();
  render();
}
function renderNav() {
  $("#nav").innerHTML = Object.entries(pages)
    .map(([k, [v, i]]) =>
      btn("nav", v, { icon: i, value: k, cls: k === page ? "current" : "" }),
    )
    .join("");
}
function card(s: Study, i: number) {
  const progress =
    last("mark", s.id) ||
    (last("done", s.id)
      ? "已练习"
      : last("done", "view/" + s.id)
        ? "已研读"
        : "");
  const k = s.kind,
    chars: Record<string, string> = {
      opening: "炮",
      master: "谱",
      mate: "杀",
      ending: "和",
      tactic: "势",
      strategy: "局",
    };
  const sub = s.players?.join(" 对 ") || s.tags.slice(0, 3).join(" · ");
  return (
    '<button class="studycard kind-' +
    k +
    '" data-act="openstudy" data-value="' +
    esc(s.id) +
    '"><span class="cardpiece">' +
    (chars[k] || "谱") +
    '</span><div class="cardbody"><small>' +
    esc(labels[k] || "专题") +
    (s.year ? " · " + esc(s.year) : "") +
    (progress ? " · " + esc(progress) : "") +
    "</small><h3>" +
    esc(s.title) +
    "</h3><p>" +
    esc(sub) +
    "</p></div>" +
    icon("right", 16) +
    "</button>"
  );
}
function filtered() {
  const list =
    page === "masters"
      ? catalog.filter((s) => s.kind === "master")
      : publicStudies().filter((s) => s.kind !== "master");
  return list.filter(
    (s) =>
      (filter === "all" || s.kind === filter || s.tags.includes(filter)) &&
      (!query ||
        [s.title, s.summary, s.event, s.tags.join(" "), s.players?.join(" ")]
          .join(" ")
          .includes(query)),
  );
}
function paintCards() {
  const rows = filtered();
  $("#cataloggrid").innerHTML =
    rows.slice(0, limit).map(card).join("") ||
    '<p class="empty">当前条件下没有匹配的棋谱。</p>';
  $("#catalogcount").textContent = rows.length + " 项";
  $("#more").innerHTML =
    rows.length > limit ? btn("more", "显示更多", { icon: "chevron" }) : "";
}
function libraryPage() {
  const master = page === "masters",
    kinds = master
      ? [
          "all",
          ...new Set(
            catalog
              .filter((s) => s.kind === "master")
              .flatMap((s) => s.tags)
              .filter((t) => /全国|象甲|个人棋谱/.test(t)),
          ),
        ]
      : ["all", "opening", "tactic", "strategy", "mate", "ending"];
  return (
    '<div class="eyebrow"><i></i>研习目录</div><div class="titlebar"><h1>' +
    pages[page][0] +
    "</h1>" +
    btn(master ? "import" : "duel", master ? "导入棋谱" : "自由对弈", {
      icon: master ? "upload" : "swords",
    }) +
    '</div><div class="librarybar"><div class="filters">' +
    kinds
      .map((t) =>
        btn("filter", t === "all" ? "全部" : labels[t] || t, {
          value: t,
          cls: filter === t ? "active" : "",
        }),
      )
      .join("") +
    '</div><label class="search">' +
    icon("search", 16) +
    '<input id="search" placeholder="搜索棋谱、棋手或招法" value="' +
    esc(query) +
    '"></label></div><div class="catalogmeta" id="catalogcount"></div><div class="cataloggrid" id="cataloggrid"></div><div id="more"></div>'
  );
}
function render() {
  renderNav();
  const el = $("#content");
  if (page === "reader") {
    mountReader(el);
    return;
  }
  el.innerHTML = page === "plan" ? planHTML() : libraryPage();
  if (page !== "plan") paintCards();
}
function showStudy(s: Study) {
  openStudy(s);
  navigate("reader", true);
  window.scrollTo({ top: 0, behavior: "instant" });
}
function accountModal() {
  const pairing =
    '<p>在原设备生成配对码，在另一台设备输入。关联后自动合并课程进度、计划和错题，各端保留自己的棋局。</p><div class="actions">' +
    btn("makepair", "生成配对码") +
    btn("enterpair", "输入配对码") +
    "</div>";
  modal(
    "学习进度同步",
    pairing +
      "<hr>" +
      (account()
        ? "<p>已登录 " +
          esc(account()) +
          '。课程进度、学习计划和错题会自动同步。</p><p class="quiet">' +
          esc(syncStatus()) +
          '</p><div class="actions">' +
          btn("syncnow", "立即同步", { icon: "cloud" }) +
          btn("logout", "退出登录") +
          "</div>"
        : '<p>也可使用邮箱链接登录。邮件送达取决于发信服务配置。</p><form id="loginform"><label>邮箱<input type="email" name="email" autocomplete="email" required placeholder="you@example.com"></label><button type="submit" class="primary">发送登录链接</button><small id="loginmsg" role="status"></small></form>'),
  );
}
function importModal() {
  modal(
    "导入棋谱",
    '<form id="importform"><label>谱名<input name="title" placeholder="我的实战复盘" maxlength="100"></label><label>读取文件<input type="file" id="pgnfile" accept=".pgn,.txt"></label><label>中文着法或 ICCS 坐标<textarea name="moves" rows="5" required placeholder="1. 炮二平五 马8进7  2. 马二进三 车9平8"></textarea></label><p class="quiet">支持象棋 PGN、起始 FEN 标签及主线着法。分支与原文件中的注释会略过。</p><div id="parsemsg" role="status"></div><button class="primary" type="submit">检查并预览</button></form>',
  );
}
function importReady(s: Study) {
  modal(
    "棋谱已导入",
    "<h3>" +
      esc(s.title) +
      "</h3><p>已核对 " +
      s.lines[0].moves.length +
      " 个半回合，初始轮到" +
      (new Game(s.fen).turn === "w" ? "红" : "黑") +
      '方。</p><div class="actions">' +
      btn("openstudy", "打开棋谱", { value: s.id, cls: "primary" }) +
      btn("reviewgame", "分析错着", { value: s.id, icon: "target" }) +
      "</div>",
  );
}
async function analyseGame(s: Study) {
  const token = ++reviewRun,
    ms = s.lines[0].moves,
    root = s.fen || START_FEN,
    g = new Game(root),
    out: { ply: number; text: string }[] = [];
  const valid = () =>
    token === reviewRun && !!document.querySelector("#analysismeter");
  modal(
    "实战复盘",
    "<p>" +
      esc(s.title) +
      '</p><progress id="analysismeter" max="' +
      ms.length +
      '" value="0"></progress><p id="analysistext">正在检查双方着法…</p><div id="analysislist"></div>' +
      btn("cancelreview", "停止分析"),
  );
  try {
    for (let ply = 0; ply < ms.length; ply++) {
      if (!valid()) return;
      const history = ms.slice(0, ply),
        m = ms[ply];
      const best = await analyse(root, history, 240, undefined, valid);
      if (!valid()) return;
      if (best.best !== m) {
        const own = await analyse(root, history, 200, [m], valid);
        const score = (a: typeof own) =>
          a.mate !== undefined
            ? Math.sign(a.mate) * 30000 - Math.abs(a.mate) * Math.sign(a.mate)
            : a.cp || 0;
        if (score(best) - score(own) > 110) {
          const deeper = await analyse(root, history, 600, undefined, valid),
            other = await analyse(root, history, 450, [m], valid);
          if (deeper.best !== m && score(deeper) - score(other) > 110) {
            const preview = new Game(g.fen);
            const text = deeper.pv
              .slice(0, 4)
              .map((move) => {
                const t = notation(preview.fen, move);
                preview.moveUcci(move);
                return t;
              })
              .join(" · ");
            out.push({
              ply,
              text:
                "实走 " +
                notation(g.fen, m) +
                "；可比较 " +
                text +
                "（深度 " +
                deeper.depth +
                "）。",
            });
          }
        }
      }
      g.moveUcci(m);
      if (!valid()) return;
      const meter =
        document.querySelector<HTMLProgressElement>("#analysismeter")!;
      meter.value = ply + 1;
      $("#analysistext").textContent =
        "已检查 " +
        (ply + 1) +
        " / " +
        ms.length +
        " 着，发现 " +
        out.length +
        " 处可复查。";
      $("#analysislist").innerHTML = out
        .map((e) =>
          btn("jumpissue", "第 " + (e.ply + 1) + " 着 · " + e.text, {
            value: s.id + "|" + e.ply,
          }),
        )
        .join("");
      save("analysis:" + s.id, out);
    }
    if (valid())
      $("#analysistext").textContent = out.length
        ? "复盘完成。点选变化可回到原局面。"
        : "本次搜索用时内没有复算确认的明显错着。";
  } catch (e) {
    if (valid())
      $("#analysistext").textContent = "分析未完成：" + (e as Error).message;
  }
}
async function action(a: string, v: string) {
  if (a === "music" || a.startsWith("music-")) {
    musicAction(a, v);
    return;
  }
  switch (a) {
    case "nav":
      navigate(v);
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    case "library":
      navigate("topics");
      return;
    case "makepair": {
      const code = await pairCode();
      modal(
        "在另一台设备上输入",
        '<p>此码十分钟内有效，使用一次后失效。请只交给你自己的设备。</p><input id="codeout" readonly value="' +
          esc(code) +
          '"><div class="actions">' +
          btn("copypair", "复制配对码") +
          "</div>",
      );
      return;
    }
    case "copypair": {
      const box = $("#codeout") as HTMLInputElement;
      try {
        await navigator.clipboard.writeText(box.value);
        toast("已复制");
      } catch {
        box.select();
        toast("已选中配对码，可复制");
      }
      return;
    }
    case "enterpair":
      modal(
        "关联原设备",
        '<form id="pairform"><label>一次性配对码<input name="token" required autocomplete="off"></label><button class="primary">关联并同步</button><small id="pairmsg"></small></form>',
      );
      return;
    case "close":
    case "cancelreview":
      reviewRun++;
      closeModal();
      return;
    case "account":
      accountModal();
      return;
    case "syncnow":
      await sync();
      accountModal();
      return;
    case "logout":
      await signOut();
      accountModal();
      return;
    case "about":
      modal(
        "谱源与版本",
        '<p>弈研棋室 · 中国象棋进阶研习工具</p><p>谱例在研读页标注出处。局面建议由本机引擎计算，有限搜索用于对照续着。训练规则中的复杂长捉需结合正式规则复核。</p><a href="https://github.com/yangwei251003/xiangqi-study-studio" target="_blank" rel="noopener">源码、资料与许可 ↗</a>',
      );
      return;
    case "filter":
      filter = v;
      limit = 36;
      render();
      return;
    case "more":
      limit += 48;
      paintCards();
      return;
    case "duel":
      closeModal();
      beginDuel();
      navigate("reader", true);
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    case "import":
      importModal();
      return;
    case "openstudy": {
      const s = findStudy(v);
      if (s) {
        closeModal();
        showStudy(s);
      }
      return;
    }
    case "reviewgame": {
      const s = findStudy(v);
      if (s) await analyseGame(s);
      return;
    }
    case "jumpissue": {
      const [id, n] = v.split("|");
      closeModal();
      const s = findStudy(id);
      if (s) {
        showStudy(s);
        await readerAction("ply", n);
      }
      return;
    }
    case "fork": {
      const f=forks().find(x=>uid(x)===v);
      const s=f&&findStudy(f.id);
      if(f&&s&&valid(f,s)){
        beginReview(s,f.index,f.ply,undefined,v);
        navigate("reader",true);
      }
      return;
    }
    case "review": {
      const m = reviewItems().find((i) => i.key === v);
      if (m) {
        const s = findStudy(m.id);
        if (s) {
          beginReview(s, m.index, m.ply, m.key);
          navigate("reader", true);
        }
      }
      return;
    }
  }
  if (page === "reader" && (await readerAction(a, v))) return;
  if (page === "plan") planAction(a, v, render);
}
document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  if (t.classList.contains("scrim")) {
    closeModal();
    reviewRun++;
    return;
  }
  const b = t.closest<HTMLButtonElement>("[data-act]");
  if (!b || b.disabled) return;
  void action(b.dataset.act!, b.dataset.value || "").catch((e) =>
    toast(e.message),
  );
});
document.addEventListener("change", async (e) => {
  const i = e.target as HTMLInputElement;
  if (i.dataset.setting) {
    boardSetting(i.dataset.setting, i.checked);
    return;
  }
  if (i.id === "pgnfile" && i.files?.[0]) {
    const file = i.files[0];
    if (file.size > 1024 * 1024) {
      toast("请使用小于 1 MB 的单局棋谱");
      return;
    }
    const f = document.querySelector<HTMLFormElement>("#importform")!;
    (f.elements.namedItem("moves") as HTMLTextAreaElement).value =
      await file.text();
    (f.elements.namedItem("title") as HTMLInputElement).value =
      file.name.replace(/\.[^.]+$/, "");
    return;
  }
  readerChange(i.id, i.value);
});
document.addEventListener("input", (e) => {
  const i = e.target as HTMLInputElement;
  if (i.id === "search") {
    query = i.value.trim();
    limit = 36;
    paintCards();
  }
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target as HTMLFormElement;
  const data = new FormData(f);
  try {
    if (f.id === "switchtask") {
      replaceTask(f);
      render();
    } else if (f.id === "pairform") {
      await joinPair(String(data.get("token")));
      accountModal();
      toast("设备已关联");
    } else if (f.id === "planform") {
      if (submitPlan(f)) render();
    } else if (f.id === "loginform") {
      const b = f.querySelector("button")!;
      b.disabled = true;
      try {
        await emailSignIn(String(data.get("email")).trim());
        $("#loginmsg").textContent =
          "登录链接已请求，请在这台设备的浏览器打开邮箱中的链接。";
      } finally {
        b.disabled = false;
      }
    } else if (f.id === "importform") {
      const { study, variations, comments } = parseImportPreview(
        String(data.get("moves")),
        String(data.get("title")),
      );
      modal(
        "确认导入主线",
        "<h3>" + esc(study.title) + "</h3><p>主线 " + study.lines[0].moves.length +
        " 个半回合。将略过 " + variations + " 个分支、" + comments +
        " 条批注。</p><p>仅保存主线，原文件不会被改写。如需保留分支和批注，请另存原谱。</p>" +
        '<div class="actions">' + btn("close", "取消") +
        '<button class="primary" type="button" id="confirm-import">确认导入</button></div>',
      );
      document.querySelector("#confirm-import")!.addEventListener("click", () => {
        addImport(study);
        importReady(study);
      }, { once: true });
    }
  } catch (err) {
    const dest = f.querySelector<HTMLElement>("#parsemsg,#loginmsg,#pairmsg");
    if (dest) dest.textContent = (err as Error).message;
    else toast((err as Error).message);
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeModal();
    reviewRun++;
    return;
  }
  if (
    page !== "reader" ||
    document.querySelector(".modal") ||
    (e.target as HTMLElement).matches(
      "input,textarea,select,[contenteditable],canvas,button",
    )
  )
    return;
  const a = (
    { ArrowLeft: "prev", ArrowRight: "next", " ": "play" } as Record<
      string,
      string
    >
  )[e.key];
  if (a) {
    e.preventDefault();
    void readerAction(a, "");
  }
});
subscribe(() => {
  if (page === "plan" && !document.querySelector(".modal")) render();
});
async function prepareOfflineBoard() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const input = new AbortController();
  const markActive = () => input.abort();
  for (const event of ["pointerdown", "keydown", "touchstart"]) {
    document.addEventListener(event, markActive, {
      capture: true,
      passive: true,
      signal: input.signal,
    });
  }
  try {
    const started = performance.now();
    await navigator.serviceWorker.register("./sw.js");
    await navigator.serviceWorker.ready;
    if (
      crossOriginIsolated ||
      sessionStorage.getItem("coi-reloaded") ||
      input.signal.aborted
    )
      return;
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener(
          "controllerchange",
          () => resolve(),
          { once: true },
        ),
      );
    if (!input.signal.aborted && performance.now() - started < 2000) {
      sessionStorage.setItem("coi-reloaded", "1");
      location.reload();
    }
  } catch {
    // The local search and board work without a service worker.
  } finally {
    input.abort();
  }
}
async function start() {
  void prepareOfflineBoard();
  const savedId = read<{ id: string } | null>("reader", null)?.id;
  const immediate =
    !savedId || savedId === featured.id || savedId === "free-game";
  if (immediate) {
    restoreStudy();
    render();
  }
  await loadLibrary();
  if (!immediate) {
    restoreStudy();
    render();
  } else if (page !== "reader" && !document.querySelector(".modal")) render();
}
startMusic();
void start().catch((e) => {
  ui.innerHTML =
    "<main><h1>棋谱载入失败</h1><p>" +
    esc(e.message) +
    '</p><button onclick="location.reload()">重新打开</button></main>';
});
