import { CHORDS, SCALES, SCALE_LABEL } from "../core/scales.ts";
import { ARP_MODES, NOTE_FX_ABOUT, NOTE_FX_DEFAULTS, NOTE_FX_LABEL, SCALE_IDS, played, type NoteFx, type NoteFxType } from "../core/midi-fx.ts";
import { clipsOf, uid, type Track } from "../core/project.ts";
import { app } from "./app.ts";
import { button, h, icon, knob, select, toast } from "./dom.ts";
import { ROOTS } from "./editor.ts";

const RATES: [string, string][] = [["1", "1/4"], ["0.6666667", "1/4 triplet"], ["0.75", "1/8 dotted"], ["0.5", "1/8"], ["0.3333333", "1/8 triplet"], ["0.25", "1/16"], ["0.1666667", "1/16 triplet"], ["0.125", "1/32"]];
const NOTE_FX = Object.keys(NOTE_FX_LABEL) as NoteFxType[];
export const takesNotes = (t: Track) => t.instrument.type !== "audio" && t.instrument.type !== "drums";

export function addNoteFx(t: Track, type: NoteFxType) {
  app.checkpoint();
  (t.noteFx ??= []).push({ id: uid("n"), type, on: true, p: { ...NOTE_FX_DEFAULTS[type] } });
  app.changed();
}

const signed = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v)}`;

// Devices that change notes sit before the instrument.
export function noteFxPanels(t: Track): HTMLElement[] {
  if (!takesNotes(t)) return [];
  return (t.noteFx ?? []).map((f, i) => panel(t, f, i));
}

function panel(t: Track, f: NoteFx, i: number) {
  const list = t.noteFx!, set = (k: string, v: number, render = false) => { f.p[k] = v; app.changed({ render }); };
  const pick = (k: string, items: [string, string][], label: string) => h("label", null, `${label} `, select(String(items.find(([v]) => Math.abs(Number(v) - f.p[k]) < 1e-3)?.[0] ?? items[0][0]), items, (v) => { app.checkpoint(); set(k, Number(v), true); }, "xs"));
  const turn = (k: string, label: string, min: number, max: number, step: number | undefined, fmt: (v: number) => string) => knob({ label, value: f.p[k], min, max, step, fmt, def: NOTE_FX_DEFAULTS[f.type][k], bipolar: min < 0, id: `[${t.name}].${f.type}${i + 1}_${k}`, onInput: (v) => set(k, v) });
  const flag = (k: string, label: string, title: string) => button(label, () => { app.checkpoint(); set(k, f.p[k] ? 0 : 1, true); }, { class: `sm ${f.p[k] ? "on" : ""}`, title });
  const pct = (v: number) => `${Math.round(v * 100)}%`, key = app.project.key;
  const body = f.type === "arp" ? [h("div", { class: "stack" }, pick("mode", ARP_MODES.map((m, n) => [String(n), m]), "Ordine"), pick("rate", RATES, "Velocità")),
    h("div", { class: "krow" }, turn("octaves", "Ottave", 1, 4, 1, String), turn("gate", "Durata", 0.05, 1.5, undefined, pct), flag("hold", "Mantieni", "Continua a suonare dopo aver lasciato i tasti"))]
    : f.type === "chord" ? [h("div", { class: "stack" }, pick("shape", CHORDS.map(([, l], n) => [String(n), l]), "Accordo"), key && key.scale !== "chromatic" ? h("span", { class: "muted xs" }, `Triadi e settime seguono ${ROOTS[key.root]} ${SCALE_LABEL[key.scale].toLowerCase()}`) : h("span", { class: "muted xs" }, "Imposta la tonalità del brano e gli accordi si adatteranno")),
      h("div", { class: "krow" }, turn("inversion", "Rivolto", 0, 3, 1, String), turn("octave", "Ottava", -2, 2, 1, signed), turn("strum", "Strum", 0, 0.25, undefined, (v) => (v < 0.005 ? "No" : `${v.toFixed(2)} bt`)))]
    : [h("div", { class: "stack" }, h("label", null, "Tonalità ", select(f.p.own ? "1" : "0", [["0", "Del brano"], ["1", "Propria"]], (v) => { app.checkpoint(); if (Number(v) && key) { f.p.root = key.root; f.p.scale = Math.max(0, SCALE_IDS.indexOf(key.scale)); } set("own", Number(v), true); }, "xs")),
        f.p.own ? h("span", { class: "row" }, pick("root", ROOTS.map((r, n) => [String(n), r]), ""), pick("scale", Object.keys(SCALES).map((s, n) => [String(n), SCALE_LABEL[s]]), "")) : !key || key.scale === "chromatic" ? h("span", { class: "muted xs" }, "Il brano non ha ancora una tonalità. Impostala in alto.") : h("span", { class: "muted xs" }, `${ROOTS[key.root]} ${SCALE_LABEL[key.scale].toLowerCase()}`)),
      h("div", { class: "krow" }, turn("shift", "Sposta", -24, 24, 1, signed))];
  const move = (d: number) => { const j = i + d; if (j < 0 || j >= list.length) return; app.checkpoint(); [list[i], list[j]] = [list[j], list[i]]; app.changed(); };
  return h("section", { class: `device note-device ${f.on ? "" : "off"}`, style: `--hue:${(t.hue + 330) % 360}` },
    h("header", null, h("span", null, icon(f.type), " ", NOTE_FX_LABEL[f.type]), h("span", { class: "tools" },
      button(icon("power"), () => { app.checkpoint(); f.on = !f.on; app.changed(); }, { class: `xs ghost ${f.on ? "on" : ""}`, title: f.on ? "Escludi" : "Attiva" }),
      button("<", () => move(-1), { class: "xs ghost", title: "Sposta a sinistra" }), button(">", () => move(1), { class: "xs ghost", title: "Sposta a destra" }),
      button(icon("x"), () => { app.checkpoint(); list.splice(i, 1); if (!list.length) delete t.noteFx; app.changed(); }, { class: "xs ghost", title: "Rimuovi" }))),
    h("div", { class: "dbody" }, ...body));
}

export function noteFxMenu(t: Track): HTMLElement | null {
  if (!takesNotes(t)) return null;
  return h("div", null, h("div", { class: "dim xs" }, "Note"), ...NOTE_FX.map((k) => button(h("span", null, icon(k), " ", NOTE_FX_LABEL[k]), () => addNoteFx(t, k), { class: "sm ghost", tip: NOTE_FX_ABOUT[k] })),
    t.noteFx?.some((f) => f.on) && t.code === undefined ? button("Scrivi nelle clip", () => writeNotes(t), { class: "sm ghost", tip: "Trasforma ciò che senti in note modificabili e rimuove gli effetti nota" }) : null);
}

export function writeNotes(t: Track) {
  app.checkpoint();
  for (const c of clipsOf(t)) if (!c.audio) c.notes = played(t.noteFx, app.project.key, c, { len: c.len });
  delete t.noteFx;
  app.changed();
  toast("Ora le note sono nelle clip");
}
