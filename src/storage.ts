import { createClient } from "@supabase/supabase-js";
import { publicConfig } from "./cloud";
export type LearningEvent = {
  id: string;
  kind: "mark" | "mistake" | "plan" | "done" | "skip" | "swap";
  key: string;
  value: any;
  at: number;
};
export function read<T>(key: string, fallback: T): T {
  try {
    return (
      JSON.parse(localStorage.getItem("yiyan:" + key) || "null") ?? fallback
    );
  } catch {
    return fallback;
  }
}
export function save(key: string, v: unknown) {
  localStorage.setItem("yiyan:" + key, JSON.stringify(v));
}
const client = createClient(publicConfig.url, publicConfig.key, {
  auth: {
    persistSession: true,
    detectSessionInUrl: true,
    autoRefreshToken: true,
  },
});
let events: LearningEvent[] = read("learning", []),
  busy = false,
  again = false;
let authUser = "",
  authMail = "";
const listeners = new Set<() => void>();
export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function notify() {
  for (const fn of listeners) fn();
}
export function allEvents() {
  return events.slice();
}
export function last(kind: LearningEvent["kind"], key: string) {
  return events.filter((e) => e.kind === kind && e.key === key).at(-1)?.value;
}
export function record(kind: LearningEvent["kind"], key: string, value: any) {
  const event = { id: crypto.randomUUID(), kind, key, value, at: Date.now() };
  events = [...events, event];
  save("learning", events);
  notify();
  void sync();
}
export function account() {
  return authMail || (authUser ? "设备账户" : "");
}
async function ensureSession() {
  const r = await client.auth.getSession();
  if (r.data.session) return;
  if (r.error) throw r.error;
  const { error } = await client.auth.signInAnonymously();
  if (error) throw error;
}
export async function pairCode() {
  await ensureSession();
  const { data, error } = await client.rpc("study_make_pair");
  if (error) throw error;
  return String(data);
}
export async function joinPair(token: string) {
  await ensureSession();
  const { error } = await client.rpc("study_use_pair", { token: token.trim() });
  if (error) throw error;
  await sync();
}
let status = "本机保存";
export function syncStatus() {
  return status;
}
export async function emailSignIn(email: string) {
  const { error } = await client.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: location.origin + location.pathname },
  });
  if (error) throw error;
}
export async function signOut() {
  const { error } = await client.auth.signOut();
  if (error) throw error;
}
export async function sync() {
  if (!authUser) return;
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  const initialUser = authUser;
  try {
    const owner = await client.rpc("study_owner");
    if (owner.error || !owner.data) throw Error("无法读取学习账户");
    const uid = String(owner.data);
    if (initialUser !== authUser) return;
    const sent = new Set(read<string[]>("sent:" + uid, []));
    const pending = events.filter((e) => !sent.has(e.id));
    for (let i = 0; i < pending.length; i += 150) {
      const batch = pending.slice(i, i + 150);
      const { error } = await client.from("learning_events").upsert(
        batch.map((event) => ({ owner_id: uid, event_id: event.id, event })),
        { onConflict: "owner_id,event_id", ignoreDuplicates: true },
      );
      if (error) throw error;
      batch.forEach((e) => sent.add(e.id));
    }
    const merged = new Map(events.map((e) => [e.id, e]));
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await client
        .from("learning_events")
        .select("event")
        .eq("owner_id", uid)
        .order("event_id")
        .range(offset, offset + 499);
      if (error) throw error;
      for (const item of data) {
        const e = item.event as LearningEvent;
        merged.set(e.id, e);
        sent.add(e.id);
      }
      if (data.length < 500) break;
    }
    if (initialUser !== authUser) return;
    for (const e of events) merged.set(e.id, e);
    events = [...merged.values()].sort(
      (a, b) => a.at - b.at || a.id.localeCompare(b.id),
    );
    save("learning", events);
    save("sent:" + uid, [...sent]);
    status = "已同步";
  } catch {
    status = "待同步";
  } finally {
    busy = false;
    notify();
    if (again) {
      again = false;
      void sync();
    }
  }
}
client.auth.onAuthStateChange((_event, session) => {
  const next = session?.user.id || "";
  const previous = read<string>("owner", "");
  if (next && previous && previous !== next) {
    events = read("archive:" + next, []);
    save("learning", events);
  }
  if (next) {
    save("owner", next);
    save("archive:" + next, events);
  }
  if (!next && authUser) {
    save("archive:" + authUser, events);
    events = [];
    save("learning", events);
    save("owner", "");
  }
  authUser = next;
  authMail = session?.user.email || "";
  status = next ? "待同步" : "本机保存";
  notify();
  if (next) setTimeout(sync, 0);
});
window.addEventListener("online", () => void sync());
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void sync();
});
setInterval(() => {
  if (!document.hidden) void sync();
}, 30000);
