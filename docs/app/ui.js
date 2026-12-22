// The sidebar, built from the schema. The same DOM serves all three themes;
// CSS decides whether a control looks like a rack knob, a typed label or a
// parts-list row.

import { STAGES, paramRef } from "./schema.js";
import { PATTERNS } from "./patterns.js";
import { GROUPS, LOOKS } from "./looks.js";

const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k === "dataset") Object.assign(n.dataset, v);
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null) n.append(k);
  return n;
};

function decimals(step) {
  const s = String(step);
  return s.includes(".") ? s.split(".")[1].length : 0;
}

export function formatValue(p, v) {
  if (p.type !== "range") return String(v);
  return Number(v).toFixed(Math.min(3, decimals(p.step)));
}

// onChange(stageId, paramId | "on", value)
export function buildStages(root, onChange) {
  root.replaceChildren();
  STAGES.forEach((s, si) => {
    const toggle = el("input", { type: "checkbox", "aria-label": `${s.label} on or off`, disabled: !s.ready,
      onchange: (e) => onChange(s.id, "on", e.target.checked) });
    const head = el("header", {},
      el("label", { class: "toggle" }, toggle, el("span", { class: "lamp", "aria-hidden": "true" }),
        el("span", { class: "name" }, s.label)),
      s.ready ? null : el("span", { class: "badge", title: `This stage is built in Phase ${s.phase}` }, `Phase ${s.phase}`));
    const params = el("div", { class: "params" });
    if (s.formats) {
      // a menu of era presets; it shows "Custom" once a knob moves off one
      const row = el("div", { class: "param format", dataset: { param: "__format" }, title: "Sets every control of this stage to a format of its era." });
      row.append(el("span", { class: "ref" }, "—"), el("label", { for: `p-${s.id}-format` }, "Format"),
        el("select", { id: `p-${s.id}-format`, onchange: (e) => onChange(s.id, "__format", e.target.value) },
          el("option", { value: "" }, "Custom"), s.formats.map((f) => el("option", { value: f.name }, f.name))));
      params.append(row);
    }
    s.params.forEach((p, pi) => {
      const id = `p-${s.id}-${p.id}`;
      const row = el("div", { class: "param", dataset: { param: p.id }, title: p.help });
      row.append(el("span", { class: "ref" }, paramRef(si, pi)), el("label", { for: id }, p.label));
      if (p.type === "choice") {
        row.append(el("select", { id, onchange: (e) => onChange(s.id, p.id, e.target.value) },
          p.options.map((o) => el("option", { value: o }, o === "source" ? "Source" : o))));
      } else if (p.type === "range") {
        const num = el("input", { class: "num", type: "text", inputmode: "decimal", "aria-label": `${p.label} value`,
          onchange: (e) => onChange(s.id, p.id, e.target.value),
          onkeydown: (e) => { if (e.key === "Enter") e.target.blur(); } });
        const range = el("input", { id, type: "range", min: p.min, max: p.max, step: p.step,
          oninput: (e) => onChange(s.id, p.id, Number(e.target.value)),
          ondblclick: () => onChange(s.id, p.id, p.default) });
        row.append(num, range);
        if (p.unit) row.dataset.unit = p.unit;
      } else {
        row.append(el("input", { id, type: "checkbox", onchange: (e) => onChange(s.id, p.id, e.target.checked) }));
      }
      params.append(row);
    });
    const help = el("p", { class: "help" }, s.help, s.ready ? null : ` Arrives in Phase ${s.phase}.`);
    root.append(el("section", { class: "stage", id: `stage-${s.id}`, dataset: { stage: s.id, ready: String(s.ready) } },
      head, help, params));
  });
}

// Writes a look into the controls without firing their events.
export function syncStages(root, look) {
  for (const s of STAGES) {
    const sec = root.querySelector(`[data-stage="${s.id}"]`);
    sec.dataset.on = String(look[s.id].on && s.ready);
    sec.querySelector("header input").checked = look[s.id].on;
    if (s.formats) {
      const f = s.formats.find((f) => Object.entries(f.values).every(([k, v]) => look[s.id][k] === v));
      sec.querySelector('[data-param="__format"] select').value = f ? f.name : "";
    }
    for (const p of s.params) {
      const row = sec.querySelector(`[data-param="${p.id}"]`), v = look[s.id][p.id];
      row.dataset.healthy = String(v === p.healthy);
      if (p.type === "choice") row.querySelector("select").value = v;
      else if (p.type === "bool") row.querySelector("input").checked = v;
      else {
        const range = row.querySelector('input[type="range"]'), num = row.querySelector(".num");
        if (Number(range.value) !== v) range.value = v;
        if (document.activeElement !== num) num.value = formatValue(p, v);
      }
    }
  }
}

// Theme C: the signal path as a block diagram. A click jumps to the stage.
export function buildChain(ol, look) {
  ol.replaceChildren(...STAGES.map((s) => el("li", { dataset: { stage: s.id, ready: String(s.ready), on: String(look[s.id].on) } },
    el("button", { type: "button", title: s.help, dataset: { phase: String(s.phase) }, onclick: () => {
      const sec = document.getElementById(`stage-${s.id}`);
      sec.scrollIntoView({ behavior: "smooth", block: "start" });
      sec.classList.remove("flash"); void sec.offsetWidth; sec.classList.add("flash");
    } }, s.short))));
}

// Theme B: a shelf of tapes. In Phase 0 the tapes are the test patterns.
export function buildShelf(div, onPick) {
  div.replaceChildren(...Object.entries(PATTERNS).map(([id, p]) =>
    el("button", { type: "button", class: "spine", dataset: { pattern: id }, title: `Load the ${p.label.toLowerCase()}`,
      onclick: () => onPick(id) }, p.label.toUpperCase(), el("i", {}, "T-120"))));
}

// The bundled looks, by group, with thumbnails drawn by the engine itself.
export function buildLooks(root, onPick) {
  root.replaceChildren(...GROUPS.flatMap((g) => [el("h2", {}, g.name),
    el("div", {}, LOOKS.filter((l) => l.group === g.id).map((l) => el("button", { type: "button", dataset: { look: l.id }, title: l.note, "aria-pressed": "false", onclick: () => onPick(l.id) },
      el("img", { src: new URL(`../looks/${l.id}.webp`, import.meta.url).href, alt: "", width: 640, height: 480, loading: "lazy" }), l.name)))]));
}

export function fillPatternSelect(sel) {
  sel.append(...Object.entries(PATTERNS).map(([id, p]) => el("option", { value: id }, p.label)));
}
