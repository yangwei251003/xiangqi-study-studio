import { publicStudies, findStudy } from "./library";
import { allEvents, last, record } from "./storage";
import { btn, esc, icon, modal, closeModal, toast } from "./ui";
import { forkList } from "./forks";
export const dateKey = (d = new Date()) =>
  d.getFullYear() +
  "-" +
  String(d.getMonth() + 1).padStart(2, "0") +
  "-" +
  String(d.getDate()).padStart(2, "0");
const directions = [
  "开局体系精进",
  "中局战术提升",
  "残局绝杀强化",
  "综合能力提升",
];
type Plan = {
  id: string;
  start: string;
  days: number;
  minutes: number;
  direction: string;
  tasks: string[][];
};
const getPlan = () => last("plan", "active") as Plan | undefined;
let day = 0;
function dateOf(p: Plan, i: number) {
  const d = new Date(p.start + "T12:00:00");
  d.setDate(d.getDate() + i);
  return dateKey(d);
}
function dayTasks(p: Plan, i: number): string[] {
  return last("swap", p.id + "/" + i) || p.tasks[i] || [];
}
export function reviewItems() {
  const unique = new Map<string, any>();
  for (const e of allEvents()) {
    if (e.kind === "mistake" && findStudy(e.value.id))
      unique.set(e.key, { ...e.value, key: e.key });
    else if (e.kind === "done" && e.value?.reviewKey)
      unique.delete(e.value.reviewKey);
  }
  return [...unique.values()].reverse();
}
export function planHTML() {
  const p = getPlan(),
    due = reviewItems(),
    marked = new Map<string, string>();
  for (const e of allEvents())
    if (e.kind === "mark") marked.set(e.key, e.value);
  const seen = new Set(
    allEvents()
      .filter((e) => e.kind === "done" && e.key.startsWith("view/"))
      .map((e) => e.value.id as string),
  );
  const recent = [...seen]
    .reverse()
    .map((id) => findStudy(id))
    .filter((s) => s)
    .slice(0, 8);
  const reviewList =
    due
      .map((m) =>
        btn("review", "重练 · " + (findStudy(m.id)?.title || "错题"), {
          icon: "target",
          value: m.key,
        }),
      )
      .join("") +
    [...marked]
      .filter(([id, v]) => v !== "掌握" && findStudy(id))
      .map(([id, v]) =>
        btn("openstudy", v + " · " + findStudy(id)!.title, {
          value: id,
          icon: "flag",
        }),
      )
      .join("");
  if (p) day = Math.max(0, Math.min(day, p.days - 1));
  return (
    '<div class="eyebrow"><i></i>学习计划</div><div class="titlebar"><h1>我的研习计划</h1>' +
    btn("makeplan", p ? "调整计划" : "制定计划", {
      icon: "flag",
      cls: "primary",
    }) +
    '</div><div class="planlayout"><section class="sheet">' +
    (!p
      ? "<h2>安排一周或一个月的训练</h2><p>选择方向和每天可用的时间，自由调换任务。所有专题都可以直接进入。</p>" +
        btn("makeplan", "制定计划", { cls: "primary", icon: "clock" })
      : '<div class="sectitle"><h2>' +
        esc(p.direction) +
        "</h2><span>" +
        p.days +
        " 天 · 每日 " +
        p.minutes +
        ' 分钟</span></div><div class="days">' +
        Array.from({ length: p.days }, (_, i) =>
          btn("day", dateOf(p, i).slice(5), {
            value: String(i),
            cls: i === day ? "active" : "",
          }),
        ).join("") +
        '</div><div class="sectitle"><h3>' +
        dateOf(p, day) +
        " 的任务</h3>" +
        btn("swapday", "调换日期", { icon: "reset" }) +
        "</div>" +
        dayTasks(p, day)
          .map((id, j) => {
            const t = findStudy(id),
              key = p.id + "/" + day + "/" + id;
            const done = last("done", key),
              skip = last("skip", key);
            return (
              '<div class="taskrow"><div><small>' +
              (Math.floor(p.minutes / dayTasks(p, day).length) +
                (j < p.minutes % dayTasks(p, day).length ? 1 : 0)) +
              " 分钟 · " +
              (done ? "已完成" : skip ? "已跳过" : "待练习") +
              '</small><button data-act="openstudy" data-value="' +
              esc(id) +
              '">' +
              esc(t?.title || id) +
              "</button></div>" +
              btn("taskdone", done ? "撤销完成" : "完成", {
                value: key,
                icon: "check",
              }) +
              btn("changetask", "换题", { value: String(j) }) +
              btn("taskskip", skip ? "恢复" : "跳过", { value: key }) +
              "</div>"
            );
          })
          .join("")) +
    '</section><aside class="sheet"><div class="sectitle"><h2>复习清单</h2>' +
    icon("book") +
    "</div>" +
    forkList(findStudy) +
    (reviewList
      ? '<div class="choices">' + reviewList + "</div>"
      : "<p>独立练习中的错题，以及标为「重点」「待复习」的局面会出现在这里。</p>") +
    (recent.length
      ? '<div class="sectitle"><h2>研读记录</h2><span>' +
        seen.size +
        ' 项</span></div><div class="choices">' +
        recent
          .map((s) =>
            btn("openstudy", s!.title, { value: s!.id, icon: "book" }),
          )
          .join("") +
        "</div>"
      : "") +
    "</aside></div>"
  );
}
export function planAction(act: string, v: string, render: () => void) {
  const p = getPlan();
  switch (act) {
    case "makeplan":
      modal(
        "制定研习计划",
        '<form id="planform"><label>训练方向<select name="dir">' +
          directions.map((d) => "<option>" + d + "</option>").join("") +
          '</select></label><label>周期<select name="days"><option value="7">一周</option><option value="30">一个月</option></select></label><label>每日训练<select name="minutes">' +
          [30, 60, 90]
            .map((n) => '<option value="' + n + '">' + n + " 分钟</option>")
            .join("") +
          '</select></label><button class="primary" type="submit">生成计划</button></form>',
      );
      break;
    case "day":
      day = Number(v);
      render();
      break;
    case "changetask":
      if (p) {
        const current = dayTasks(p, day);
        const positions = publicStudies().filter(
          (s) => !current.includes(s.id),
        );
        modal(
          "替换训练任务",
          '<form id="switchtask"><input type="hidden" name="slot" value="' +
            Number(v) +
            '"><label>选择棋谱或训练题<select name="study">' +
            positions
              .map(
                (s) =>
                  '<option value="' +
                  esc(s.id) +
                  '">' +
                  esc(s.title) +
                  "</option>",
              )
              .join("") +
            '</select></label><button class="primary">替换</button></form>',
        );
      }
      break;
    case "taskdone":
      if (!last("done", v)) record("skip", v, false);
      record("done", v, !last("done", v));
      render();
      break;
    case "taskskip":
      if (!last("skip", v)) record("done", v, false);
      record("skip", v, !last("skip", v));
      render();
      break;
    case "swapday":
      if (!p) return true;
      modal(
        "调换两天的任务",
        "<p>" +
          dateOf(p, day) +
          ' 与以下日期交换训练内容。</p><div class="days">' +
          Array.from({ length: p.days }, (_, i) =>
            i !== day
              ? btn("doswap", dateOf(p, i).slice(5), { value: String(i) })
              : "",
          ).join("") +
          "</div>",
      );
      break;
    case "doswap":
      if (!p) return true;
      {
        const j = Number(v),
          a = dayTasks(p, day),
          b = dayTasks(p, j);
        record("swap", p.id + "/" + day, b);
        record("swap", p.id + "/" + j, a);
        closeModal();
        render();
      }
      break;
    default:
      return false;
  }
  return true;
}
export function replaceTask(form: HTMLFormElement) {
  const p = getPlan();
  if (!p) return;
  const f = new FormData(form),
    slot = Number(f.get("slot")),
    id = String(f.get("study"));
  const list = dayTasks(p, day).slice();
  if (slot < 0 || slot >= list.length || !findStudy(id) || list.includes(id))
    return;
  list[slot] = id;
  record("swap", p.id + "/" + day, list);
  closeModal();
}
export function submitPlan(form: HTMLFormElement) {
  const f = new FormData(form),
    dir = String(f.get("dir")),
    days = Number(f.get("days")),
    minutes = Number(f.get("minutes"));
  const allowed =
    dir === directions[0]
      ? ["opening"]
      : dir === directions[1]
        ? ["tactic", "strategy"]
        : dir === directions[2]
          ? ["ending", "mate"]
          : ["opening", "tactic", "strategy", "ending", "mate"];
  const items = publicStudies().filter((s) => allowed.includes(s.kind));
  if (!items.length) {
    toast("所选方向的课程未能载入，请刷新重试");
    return false;
  }
  const masters = publicStudies().filter((s) => s.kind === "master");
  const slots = minutes / 30 + 1;
  const tasks = Array.from({ length: days }, (_, d) =>
    Array.from({ length: slots }, (_, j) => {
      const topic = items[(d * slots + j) % items.length];
      if (j === slots - 1 && masters.length) {
        const related = masters.filter((s) =>
          s.tags.some((t) => topic.tags.includes(t)),
        );
        return (related.length ? related : masters)[
          d % (related.length || masters.length)
        ].id;
      }
      return topic.id;
    }),
  );
  record("plan", "active", {
    id: crypto.randomUUID(),
    start: dateKey(),
    days,
    minutes,
    direction: dir,
    tasks,
  });
  day = 0;
  closeModal();
  return true;
}
