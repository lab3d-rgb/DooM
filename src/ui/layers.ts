import { uid, type SamplerParams, type Track, type Zone } from "../core/project.ts";
import { noteName } from "../core/util.ts";
import { app } from "./app.ts";
import { button, h, pickFile, select } from "./dom.ts";

const selected = new WeakMap<SamplerParams, number>();
export function layers(track: Track, p: SamplerParams) {
  const zones = p.zones ?? [];
  const index = Math.min(selected.get(p) ?? 0, zones.length - 1);
  const z = zones[index];
  const msg = h("span", { role: "status" });
  function update(list: Zone[], active: number) {
    app.checkpoint();
    p.layered = true;
    p.zones = list;
    delete p.sample;
    selected.set(p, active);
    app.attachSamples();
    app.changed();
  }
  const single = (s: string, name: string): Zone => ({
    s, name, root: p.root, lo: 0, hi: 127, vlo: 0, vhi: 1,
    start: 0, end: 1, loop: false, gain: 1, seamMs: 0,
  });
  const add = button("Aggiungi livello", async () => {
    const [file] = await pickFile("audio/*");
    if (!file) return;
    const id = uid("s");
    try { await app.addSample(file, id); }
    catch { msg.textContent = "Impossibile decodificare o salvare il campione."; return; }
    if (!add.isConnected) return;
    const list = [...zones];
    if (!list.length && p.sample) list.push({ ...single(p.sample, "Originale"), start: p.start ?? 0,
      end: p.end ?? 1, loop: p.loop, seamMs: p.seamMs ?? 0 });
    list.push({ ...single(id, file.name), gain: list.length ? 0.5 : 1 });
    update(list, list.length - 1);
  });
  const box = h("section", { class: "matrix layers" }, h("div", { class: "bench-line" },
    h("h2", null, "Livelli di campioni"), z && !p.layered
      ? button("Modifica come livelli", () => update(zones.map(row => ({ ...row })), 0)) : add), msg);
  if (!z || !p.layered) {
    box.append(h("small", null, z ? "La modifica attiva i livelli sovrapposti. Le note non mappate diventano mute."
      : "Aggiungi una registrazione per distribuirla sui tasti. Gli intervalli sovrapposti suonano insieme."));
    return box;
  }
  const picker = select(String(index), zones.map((row, i) => [String(i), (i + 1) + ". " + (row.name ?? row.s)]),
    id => { selected.set(p, Number(id)); app.render(); });
  picker.setAttribute("aria-label", "Livello campione");
  const remove = button("Rimuovi livello", () => update(zones.filter(row => row !== z), 0));
  remove.disabled = zones.length === 1;
  function field(key: "root"|"lo"|"hi"|"vlo"|"vhi"|"gain"|"start"|"end"|"seamMs", label: string, max: number, scale = 1) {
    const value = () => z[key] ?? (key === "gain" || key === "end" ? 1 : 0);
    const display = () => Number((value() * scale).toFixed(4));
    const input = h("input", { type: "number", min: 0, max, step: scale === 1 ? 1 : "any", value: display(), "aria-label": label });
    input.onchange = () => {
      const n = input.valueAsNumber / scale;
      const next = { ...z, [key]: n };
      if (!Number.isFinite(n) || !input.checkValidity() || next.lo > next.hi || next.vlo > next.vhi ||
          (next.start ?? 0) >= (next.end ?? 1) || (next.start ?? 0) > 0.99) {
        input.value = String(display());
        msg.textContent = "Controlla l'intervallo. È stato mantenuto il valore precedente.";
        return;
      }
      app.checkpoint();
      z[key] = n;
      app.changed();
    };
    return h("label", null, label, input);
  }
  const loop = z.loop ?? p.loop;
  box.append(h("div", { class: "bench-line" }, picker, remove,
    button(loop ? "Disattiva loop" : "Metti in loop", () => { app.checkpoint(); z.loop = !loop; app.changed(); }),
    button("Ascolta sovrapposizione", () => app.engine.audition(track.id, Math.min(z.hi, Math.max(z.lo,z.root)), (z.vlo + z.vhi) / 2, 1.3))),
    h("div", { class: "zone-grid" },
      field("root", "Nota fondamentale", 127), field("lo", "Tasto più basso", 127), field("hi", "Tasto più alto", 127),
      field("vlo", "Velocity min. %", 100, 100), field("vhi", "Velocity max %", 100, 100), field("gain", "Livello %", 200, 100),
      field("start", "Inizio %", 99, 100), field("end", "Fine %", 100, 100), loop && field("seamMs", "Raccordo ms", 30)),
    h("small", null, noteName(z.lo) + " to " + noteName(z.hi) + " · Fondamentale " + noteName(z.root) +
      " · Suonano tutti i livelli corrispondenti. I vuoti restano muti."));
  return box;
}
