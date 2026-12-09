import type { Study } from "./types";
import { featured } from "./featured";
import { read, save } from "./storage";
export const catalog: Study[] = [featured];
export const labels: Record<string, string> = {
  opening: "开局定式",
  tactic: "中局战术",
  mate: "绝杀阵型",
  ending: "实用残局",
  strategy: "局势判断",
  master: "名局详解",
};
const urls = ["openings", "masters", "tactics", "endgames", "strategies"];
export async function loadLibrary() {
  const results = await Promise.all(
    urls.map(async (name) => {
      try {
        const r = await fetch("./data/" + name + ".json");
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!Array.isArray(data)) throw Error();
        return data as Study[];
      } catch {
        return [];
      }
    }),
  );
  for (const list of results) {
    for (const s of list) {
      if (
        s.id &&
        s.title &&
        s.lines?.[0]?.moves &&
        !catalog.some((g) => g.id === s.id)
      )
        catalog.push(s);
    }
  }
  for (const s of read<Study[]>("imports", []))
    if (!catalog.some((g) => g.id === s.id)) catalog.push(s);
}
export function addImport(s: Study) {
  catalog.push(s);
  const arr = read<Study[]>("imports", []);
  arr.push(s);
  save("imports", arr);
}
export function findStudy(id: string) {
  return catalog.find((s) => s.id === id);
}
export function publicStudies() {
  return catalog.filter(
    (s) => s.id !== featured.id && !s.id.startsWith("private-"),
  );
}
