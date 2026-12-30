import { layers } from "./layers.ts";
import { Synth } from "../core/instruments.ts";
import { limits, maxRoutes, sources, targets } from "../core/routing.ts";
import { defaultSynth, type SynthParams, type Route, uid, type Track, type Instrument, type Fx } from "../core/project.ts";
import { app } from "./app.ts";
import { deviceView } from "./devices.ts";
import { button, h, live as moving, select } from "./dom.ts";
import { addTrack } from "./session.ts";

type Patch = { id: string; name: string; instrument: Instrument; fx: Fx[] };
const storage = "openprod-patches-v1";
const patches = (): Patch[] => JSON.parse(localStorage.getItem(storage) ?? "[]");
let advanced = false;
let patchesOpen = innerWidth > 760;
let pitch = 60;

function scope(track: Track) {
  const c = h("canvas", { width: 1600, height: 160, "aria-label": "Forma d'onda in uscita" });
  const out = h("output", { "aria-label": "Livello di picco", "aria-live": "off" }, "Silenzio");
  const meter = app.engine.channels.get(track.id)?.meter;
  if (meter) {
    const samples = new Float32Array(meter.fftSize);
    const g = c.getContext("2d")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduce";
    moving(c, () => {
      meter.getFloatTimeDomainData(samples);
      let peak = 0;
      g.clearRect(0, 0, c.width, c.height);
      g.beginPath();
      samples.forEach((x, i) => {
        peak = Math.max(peak, Math.abs(x));
        g.lineTo(i * c.width / samples.length, 80 - (reduced ? 0 : x * 150));
      });
      g.strokeStyle = getComputedStyle(c).color;
      g.lineWidth = 3;
      g.stroke();
      out.textContent = peak < 0.0001 ? "Silenzio" : (20 * Math.log10(peak)).toFixed(1) + " dBFS";
    }, reduced ? 300 : 40);
  }
  return h("div", { class: "bench-scope" }, c, out);
}

function range(label: string, value: number, fn: (n: number) => void, min = 0, max = 100, refresh = false) {
  const out = h("span", null, Math.round(value * 100) + "%");
  const input = h("input", { type: "range", min, max, value: Math.round(value * 100), "aria-label": label });
  let editing = false;
  const display = () => {
    const n = input.valueAsNumber;
    out.textContent = (min < 0 && n > 0 ? "+" : "") + n + "%";
  };
  display();
  input.oninput = () => {
    if (!editing) app.checkpoint();
    editing = true;
    fn(input.valueAsNumber / 100);
    display();
    app.changed({ render: false });
  };
  input.onchange = () => { editing = false; if (refresh) app.render(); };
  return h("label", null, label, input, out);
}

function live(t: Track) {
  const inst = app.engine.channels.get(t.id)?.inst;
  if (inst instanceof Synth) inst.update();
}

function matrix(t: Track, p: SynthParams) {
  const routes = p.routes ?? [];
  const change = (next: Route[]) => {
    app.checkpoint();
    p.routes = next;
    app.changed();
  };
  const add = button("Aggiungi percorso", () => change([...routes, { source: "sine", target: "cutoff", amount: 0.25 }]));
  add.disabled = routes.length >= maxRoutes;
  const rows = routes.map((r, i) => {
    const replace = (patch: Partial<Route>) => change(routes.map((row, j) => j === i ? { ...row, ...patch } : row));
    const src = select(r.source, Object.entries(sources) as [Route["source"], string][], source => replace({ source }));
    const dst = select(r.target, Object.entries(targets) as [Route["target"], string][], target => replace({ target }));
    src.setAttribute("aria-label", "Sorgente " + (i + 1));
    dst.setAttribute("aria-label", "Destinazione " + (i + 1));
    const amount = range("Intensità " + (i + 1), r.amount, n => { r.amount = n; live(t); }, -100);
    const remove = button("Rimuovi", () => change(routes.filter((_, j) => i !== j)));
    remove.setAttribute("aria-label", "Rimuovi percorso " + (i + 1));
    return h("div", { class: "route" }, h("label", null, "Sorgente " + (i + 1), src),
      h("label", null, "Destinazione " + (i + 1), dst), amount, remove);
  });
  return h("section", { class: "matrix", "aria-label": "Matrice di modulazione" },
    h("div", { class: "bench-line" }, h("h2", null, "Modulazione"), add),
    rows, h("small", null, "La profondità è condivisa per destinazione. L'escursione massima è " + limits.cutoff / 1200 +
      " ottave di cutoff, un semitono di intonazione o pan completo. La velocità LFO è condivisa."));
}

function editSource(t: Track) {
  const ins = t.instrument;
  if (ins.type === "sampler" && ins.params.sample && !ins.params.zones?.length) {
    const p = ins.params;
    const seam = h("input", { type: "range", min: 0, max: 30, value: p.seamMs ?? 0, "aria-label": "Raccordo del loop" });
    const ms = h("span", null, seam.value + " ms");
    let editing = false;
    seam.onchange = () => { editing = false; };
    seam.oninput = () => {
      if (!editing) app.checkpoint();
      editing = true;
      p.seamMs = seam.valueAsNumber;
      ms.textContent = seam.value + " ms";
      app.changed({ render: false });
    };
    return h("section", { class: "bench-sliders" },
      p.loop && h("label", null, "Raccordo del loop", seam, ms),
      range("Taglio inizio", p.start ?? 0, n => { p.start = n; }, 0, Math.round((p.end ?? 1) * 100) - 1, true),
      range("Taglio fine", p.end ?? 1, n => { p.end = n; }, Math.round((p.start ?? 0) * 100) + 1, 100, true));
  }
  if (ins.type !== "synth") return null;
  const p = ins.params;
  return h("section", { class: "bench-source" },
    button(p.harmonics ? "Usa oscillatore 1" : "Armoniche additive", () => {
      app.checkpoint();
      if (p.harmonics) { delete p.harmonics; delete p.frameB; delete p.morph; }
      else p.harmonics = [1, 0.35, 0.17, 0.08, 0, 0, 0, 0];
      app.changed();
    }, { title: "Alterna l'oscillatore 1 tra forma d'onda e otto parziali sinusoidali" }),
    advanced && button(p.frameB ? "Rimuovi frame B" : "Wavetable a due frame", () => {
      app.checkpoint();
      if (p.frameB) { delete p.frameB; delete p.morph; }
      else {
        p.harmonics ??= [1, 0, 0, 0, 0, 0, 0, 0];
        p.frameB = [0.65, 0.12, 0.59, 0.05, 0.31, 0, 0.2, 0.08];
        p.morph = 0.5;
      }
      app.changed();
    }),
    p.harmonics && h("div", { class: "bench-sliders" },
      p.harmonics.map((v, i) => range((p.frameB ? "Frame A " : "Parziale ") + (i + 1), v, n => { p.harmonics![i] = n; }))),
    p.frameB && advanced && h("div", { class: "bench-sliders" },
      p.frameB.map((v, i) => range("Frame B " + (i + 1), v, n => { p.frameB![i] = n; }))),
    p.frameB && h("div", { class: "bench-sliders" }, range("Morph verso B", p.morph ?? 0, n => { p.morph = n; live(t); })));
}

export function soundDesign() {
  const t = app.track;
  const init = () => {
    addTrack("synth");
    const track = app.track!;
    track.instrument = { type: "synth", params: { ...defaultSynth(), wave1: "sine", mix: 0, res: 0.7, fenv: 0, cutoff: 9000 } };
    app.changed({ rebuild: track });
  };
  const make = [button("Nuovo synth", init), button("Nuova batteria", () => addTrack("drums")), button("Nuovo sampler", () => addTrack("sampler"))];
  if (!t) return h("section", { class: "bench" }, h("div", { class: "bench-line" }, h("h1", null, "Sound design"), ...make));
  const tracks = select(t.id, app.project.tracks.map(x => [x.id, x.name]), v => {
    app.selTrack = v;
    app.selClip = null;
    app.render();
  });
  tracks.setAttribute("aria-label", "Traccia da progettare");
  const name = h("input", { class: "name-in", placeholder: "Nome della patch", "aria-label": "Nome della patch", maxLength: 80 });
  const msg = h("span", { role: "status" });
  const saved = h("select", { class: "sel", "aria-label": "Le mie patch" });
  const refresh = () => {
    try {
      saved.replaceChildren(h("option", { value: "" }, "Le mie patch"), ...patches().map(p => h("option", { value: p.id }, p.name)));
    } catch { msg.textContent = "Archivio patch non disponibile."; }
  };
  refresh();
  const save = button("Salva patch", () => {
    if (!name.value.trim()) { msg.textContent = "Prima dai un nome alla patch."; name.focus(); return; }
    try {
      const p: Patch = { id: uid("patch"), name: name.value.trim(), instrument: t.instrument, fx: t.fx };
      localStorage.setItem(storage, JSON.stringify([p, ...patches()]));
      refresh();
      saved.value = p.id;
      msg.textContent = "Salvata sul dispositivo";
    } catch { msg.textContent = "Impossibile salvare la patch."; }
  });
  const load = button("Usa sulla traccia", () => {
    if (app.engine.playing) { msg.textContent = "Ferma la riproduzione per cambiare patch."; return; }
    const patch = patches().find(p => p.id === saved.value);
    if (!patch) { msg.textContent = "Prima scegli una patch."; return; }
    app.checkpoint();
    t.instrument = patch.instrument;
    t.fx = patch.fx.map(f => ({ ...f, id: uid("f") }));
    app.changed({ rebuild: t });
    void app.ensureSamples().then(r => { if (r.failed) { const el = document.querySelector(".bench [role=status]"); if (el) el.textContent = "Mancano i campioni della patch."; } });
  });
  const note = h("input", { type: "number", min: 0, max: 127, value: t.instrument.type === "drums" ? 36 : pitch, "aria-label": "Nota MIDI" });
  note.onchange = () => { if (note.checkValidity() && Number.isFinite(note.valueAsNumber)) pitch = note.valueAsNumber; };
  const play = button("Ascolta", () => {
    if (!note.checkValidity() || !Number.isFinite(note.valueAsNumber)) { msg.textContent = "Scegli una nota da 0 a 127."; return; }
    pitch = note.valueAsNumber;
    app.engine.audition(t.id, pitch, 0.78, 0.68);
  }, { class: "primary", title: "Suona la nota scelta con gli effetti di questa traccia" });
  const rack = deviceView(true), source = editSource(t), plain = t.instrument.type === "synth" && !t.instrument.params.harmonics;
  if (app.engine.playing) {
    for (const b of rack.querySelectorAll<HTMLButtonElement>(".tools button, .addfx button")) {
      b.disabled = true;
      b.title = "Ferma la riproduzione prima di cambiare gli effetti";
    }
  }
  return h("section", { class: "bench" + (advanced ? " advanced" : "") },
    h("div", { class: "bench-line bench-top" }, h("h1", null, "Sound design"), tracks, h("label", null, "Nota ", note), play, h("span", { class: "grow" }), ...make),
    scope(t),
    h("div", { class: "bench-line bench-tools" },
      button(advanced ? "Meno controlli" : "Tutti i controlli", () => { advanced = !advanced; app.render(); }),
      h("details", { open: patchesOpen, class: "patches", ontoggle: (e: Event) => {
      const el = e.target as HTMLDetailsElement;
      if (el.isConnected) patchesOpen = el.open;
    } }, h("summary", null, "Libreria patch"), h("div", { class: "bench-line" }, name, save, saved, load)), plain && source), msg,
    advanced && t.instrument.type === "synth" && matrix(t, t.instrument.params),
    advanced && t.instrument.type === "sampler" && layers(t, t.instrument.params),
    !plain && source, rack);
}
