export const esc = (s: unknown) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const paths: Record<string, string> = {
  music:
    '<path d="M9 17V6l11-3v11M9 10l11-3"/><ellipse cx="6" cy="18" rx="3" ry="2.4"/><ellipse cx="17" cy="15" rx="3" ry="2.4"/>',
  book: '<path d="M3 4c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1zM12 5v14"/>',
  layers: '<path d="m3 8 9-5 9 5-9 5zM4 12l8 5 8-5M4 16l8 5 8-5"/>',
  flag: '<path d="M5 21V4c5-4 9 3 15-1v11c-6 4-10-3-15 1"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  branch:
    '<circle cx="7" cy="5" r="2"/><circle cx="7" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M7 7v10m0-4c6 0 11 0 11-4"/>',
  hint: '<path d="M8 15c-5-5-1-12 4-12s9 7 4 12l-2 2h-4zM10 21h4"/>',
  play: '<path d="m8 4 12 8-12 8z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="4"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  start: '<path d="M5 5v14m13-14-8 7 8 7"/>',
  end: '<path d="M19 5v14M6 5l8 7-8 7"/>',
  settings:
    '<path d="M4 7h8m5 0h3M4 17h3m5 0h8"/><circle cx="14.5" cy="7" r="2.5"/><circle cx="9.5" cy="17" r="2.5"/>',
  cube: '<path d="m3 7 9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10"/>',
  note: '<path d="M4 5h11v3m4 7v5H4zM10 15l1-4 7-7 3 3-7 7z"/>',
  cloud:
    '<path d="M6 18a5 5 0 0 1-1-10 7 7 0 0 1 13-1 5.5 5.5 0 0 1 0 11H6z"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/>',
  reset: '<path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
  star: '<path d="m12 2 3 6.5 7 .9-5.1 5 .9 7-5.8-3.3-6 3.3 1-7-5-5 7-.9z"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  close: '<path d="m5 5 14 14M19 5 5 19"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/>',
  swords:
    '<path d="m3 3 4 1 12 14-2 2L4 7zM21 3l-4 1-4 5M9 14l-4 5M14 18l5-5M5 13l5 5"/>',
  target:
    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  settings2: '<path d="M3 8h18M8 3v18M16 3v18M3 16h18"/>',
  undo: '<path d="m8 4-5 5 5 5M3 9h11a6 6 0 0 1 0 12"/>',
};
export function icon(name: string, size = 18) {
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
    (paths[name] || "") +
    "</svg>"
  );
}
export function btn(
  act: string,
  label: string,
  opts: {
    icon?: string;
    cls?: string;
    value?: string;
    disabled?: boolean;
    only?: boolean;
  } = {},
) {
  return (
    '<button type="button" data-act="' +
    esc(act) +
    '" ' +
    (opts.value !== undefined ? 'data-value="' + esc(opts.value) + '" ' : "") +
    'class="' +
    esc(opts.cls || "") +
    '" title="' +
    esc(label) +
    '" aria-label="' +
    esc(label) +
    '" ' +
    (opts.disabled ? "disabled" : "") +
    ">" +
    (opts.icon ? icon(opts.icon) : "") +
    (opts.only ? "" : "<span>" + esc(label) + "</span>") +
    "</button>"
  );
}
export function closeModal() {
  document.querySelector("#overlays")!.replaceChildren();
}
export function modal(title: string, content: string) {
  document.querySelector("#overlays")!.innerHTML =
    '<div class="scrim"><section class="modal" role="dialog" aria-modal="true" aria-label="' +
    esc(title) +
    '"><div class="modhead"><h2>' +
    esc(title) +
    "</h2>" +
    btn("close", "关闭", { icon: "close", only: true }) +
    "</div>" +
    content +
    "</section></div>";
  setTimeout(
    () =>
      document
        .querySelector<HTMLElement>(
          ".modal input,.modal textarea,.modal button",
        )
        ?.focus(),
    0,
  );
}
let toastTimer = 0;
export function toast(s: string) {
  const n = document.querySelector("#notice")!;
  n.textContent = s;
  n.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => n.classList.remove("visible"), 3400);
}
export function safeUrl(s?: string) {
  try {
    const u = new URL(s || "");
    return /^https?:$/.test(u.protocol) ? esc(u.href) : "";
  } catch {
    return "";
  }
}
