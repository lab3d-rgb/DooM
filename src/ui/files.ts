import { portable, unpack } from "../io/portable.ts";
import { inheritRender } from "../io/render-info.ts";
import { SONGS } from "../songs/index.ts";
import { finishSong, startGuide } from "./guide.ts";
import { app } from "./app.ts";
import { button, download, h, icon, pickFile, select, setLearnHook, toast } from "./dom.ts";
import { clipOf, demoProject, defaultSynth, newClip, newTrack } from "../core/project.ts";
import { encodeWav } from "../io/wav.ts";
import { EXPORT_FORMATS, MIME, encodeAudio, extOf } from "../io/audio.ts";
import { openHistory } from "./history.ts";
import { audioIn, measureDelay, recPrefs, saveRecPrefs } from "./recording.ts";
import { exportPref, setExportFormat } from "./master.ts";
import { addBufferToLibrary, openOutputs } from "./dj.ts";
import { mainOutput } from "./djOutputs.ts";
import { zip } from "../io/zip.ts";
import { exportDawproject, importDawproject, type Stem } from "../io/dawproject.ts";
import { readSmf, writeSmf } from "../io/smf.ts";
import { importMixxxMapping } from "../io/midi.ts";
import { Controls } from "../core/controls.ts";
import { Bridge } from "../io/bridge.ts";
import { played } from "../core/midi-fx.ts";
import { ceilBar } from "../core/time.ts";
import { limit } from "../master/limiter.ts";

export const bridge = new Bridge();
const chans = (b: AudioBuffer) => [b.getChannelData(0), b.numberOfChannels > 1 ? b.getChannelData(1) : b.getChannelData(0)];
const safe = (s: string) => s.replace(/[^\w\- ]+/g, "").trim() || "openprod";

async function renderStems(): Promise<Stem[]> {
  const stems: Stem[] = [];
  for (const t of app.project.tracks) {
    if (t.instrument.type === "midi") continue;
    toast(`Elaboro ${t.name}...`);
    const b = await app.render_offline({ only: new Set([t.id]) });
    stems.push({ trackId: t.id, wav: encodeWav(chans(b), b.sampleRate, 24), seconds: b.duration, sampleRate: b.sampleRate });
  }
  return stems;
}

export async function openFile() {
  const [f] = await pickFile(".json,.openprod,.dawproject,.mid,.midi");
  if (!f) return;
  const buf = new Uint8Array(await f.arrayBuffer());
  try {
    if (/\.dawproject$/i.test(f.name)) {
      const { project, skipped } = await importDawproject(buf, demoProject());
      project.name = f.name.replace(/\.dawproject$/i, "");
      app.setProject(project);
      toast(skipped.length ? `Importato. Non trasferito: ${skipped.slice(0, 4).join(", ")}${skipped.length > 4 ? "..." : ""}` : "Importato");
    } else if (/\.midi?$/i.test(f.name)) {
      const smf = readSmf(buf);
      app.checkpoint();
      const p = app.project;
      // An empty song takes over the tempo and the time signatures of the file.
      if (!p.tracks.length) app.engine.retime(() => { p.bpm = smf.bpm; p.sig = smf.sig ?? [4, 4]; p.tempo = smf.tempo; p.sigs = smf.sigs; });
      for (const tr of smf.tracks) {
        const len = ceilBar(p, Math.max(...tr.notes.map((n) => n.t + n.d)));
        const t = newTrack(tr.name, { type: "synth", params: defaultSynth() }, (p.tracks.length * 67) % 360, p.scenes.length);
        t.slots[0] = newClip(tr.name, len, t.hue, tr.notes);
        t.lane.push({ clip: t.slots[0].id, start: 0, len });
        p.tracks.push(t);
      }
      app.changed({ rebuild: true });
      toast(`${smf.tracks.length === 1 ? "Aggiunta 1 traccia" : `Aggiunte ${smf.tracks.length} tracce`} da ${f.name}`);
    } else {
      const p = await unpack(new TextDecoder().decode(buf), app.ctx);
      app.setProject(p);
    }
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), "error");
  }
}

export function saveFile() {
  app.save(true);
}

export async function exportProject() {
  const name = safe(app.project.name);
  download(`${name}.openprod`, await portable(app.project), "application/json");
}

export function fileMenu(): HTMLElement {
  const p = app.project;
  const item = (label: string, f: () => void | Promise<void>, hint = "") => h("button", { class: "mi", onclick: async () => { close(); try { await f(); } catch (e) { toast(e instanceof Error ? e.message : String(e), "error"); } } }, h("span", null, label), h("span", { class: "muted xs" }, hint));
  const menu = h("div", { class: "menu" },
    h("div", { class: "glabel" }, "Progetto"),
    item("Nuovo", () => { if (confirm("Creare un nuovo progetto vuoto? Se vuoi conservare quello attuale, salvalo prima.")) app.setProject({ ...demoProject(), name: "Senza titolo", tracks: [] }); }),
    item("Progetto demo", () => app.setProject(demoProject())),
    item("Apri...", openFile, ".openprod, .dawproject, .mid"),
    h("div", { class: "glabel" }, "Brani di esempio"),
    ...SONGS.flatMap((song) => [
      item(`Costruisci "${song.name}" passo passo`, () => startGuide(song), "guidato"),
      item(`Apri "${song.name}"`, () => finishSong(song), "completo"),
    ]),
    item("Salva", saveFile, "Ctrl+S"),
    item("Versioni precedenti", openHistory, "torna indietro"),
    item("Esporta progetto", exportProject, ".openprod con i campioni"),
    h("div", { class: "glabel" }, "Esporta"),
    h("label", { class: "mi fmt" }, h("span", null, "Formato audio"), select(exportPref.format, EXPORT_FORMATS, (v) => setExportFormat(v), "xs")),
    item("Mixdown", async () => {
      toast("Elaboro...");
      const b = await app.render_offline();
      // The live limiter is a fast compressor; the export gets a true brickwall at the master ceiling.
      const e = extOf(exportPref.format);
      download(`${safe(p.name)}.${e}`, encodeAudio(limit(chans(b), b.sampleRate, p.master.ceiling), b.sampleRate, exportPref.format, b), MIME[e]);
    }, "l'arrangiamento, nel formato qui sopra"),
    item("Mixdown nella libreria DJ", async () => {
      toast("Elaboro...");
      const b = await app.render_offline();
      const out = limit(chans(b), b.sampleRate, p.master.ceiling);
      const buf = app.ctx.createBuffer(2, out[0].length, b.sampleRate);
      out.forEach((c, i) => buf.copyToChannel(c as Float32Array<ArrayBuffer>, i));
      const t = await addBufferToLibrary(inheritRender(buf, b), p.name);
      if (t) toast(`Nella libreria DJ: ${t.bpm.toFixed(1)} BPM, ${t.key} ${t.keyName}`);
    }, "esporta, analizza, pronto da mixare"),
    item("Stem (WAV in un file zip)", async () => {
      const stems = await renderStems();
      const files: Record<string, Uint8Array> = {};
      for (const s of stems) files[`${safe(p.tracks.find((t) => t.id === s.trackId)!.name)}.wav`] = s.wav;
      download(`${safe(p.name)}-stems.zip`, zip(files), "application/zip");
    }, "per Ableton, FL, Logic, Pro Tools"),
    item("DAWproject", () => download(`${safe(p.name)}.dawproject`, exportDawproject(p), "application/zip"), "Bitwig, Studio One, Cubase"),
    item("DAWproject con audio", async () => download(`${safe(p.name)}.dawproject`, exportDawproject(p, await renderStems()), "application/zip"), "note e stem esportati"),
    item("File MIDI", () => {
      const tracks = p.tracks.map((t) => {
        const notes = t.lane.flatMap((pl) => {
          const c = clipOf(t, pl.clip);
          if (!c) return [];
          return played(t.noteFx, p.key, c, pl).map((n) => ({ ...n, t: pl.start + n.t }));
        });
        return { name: t.name, notes };
      }).filter((t) => t.notes.length);
      download(`${safe(p.name)}.mid`, writeSmf({ ppq: 480, bpm: p.bpm, sig: p.sig, tempo: p.tempo, sigs: p.sigs, tracks }), "audio/midi");
    }, "arrangiamento, una traccia ciascuno"),
  );
  const close = () => { menu.remove(); document.removeEventListener("pointerdown", outside, true); };
  const outside = (e: Event) => { if (!menu.contains(e.target as Node)) close(); };
  setTimeout(() => document.addEventListener("pointerdown", outside, true));
  return menu;
}

export function settingsPanel(onClose: () => void): HTMLElement {
  const m = app.midi;
  const panel = h("div", { class: "modal" }, h("div", { class: "sheet" },
    h("header", null, h("h2", null, "Collegamenti"), button(icon("x"), onClose, { class: "ghost" })),
    h("section", null, h("h3", null, "Audio"),
      h("p", { class: "muted sm" }, `Frequenza di campionamento ${app.ctx.sampleRate} Hz, latenza di uscita ${Math.round(((app.ctx.outputLatency || 0) + app.ctx.baseLatency) * 1000)} ms.`),
      mainOutput(), button("Cuffie e uscite del mixer", () => { onClose(); void openOutputs(); }, { class: "sm" })),
    recordingSection(),
    h("section", null, h("h3", null, "MIDI"),
      !m.access ? button("Collega dispositivi MIDI", async () => { await m.init(); if (m.error) toast(m.error, "error"); app.render(); }) : h("div", null,
        h("div", { class: "glabel" }, "Ingressi"),
        m.inputs.length ? h("ul", null, ...m.inputs.map((i) => h("li", null, i.name))) : h("p", { class: "muted sm" }, "Nessun ingresso MIDI trovato."),
        h("label", { class: "row" }, h("input", { type: "checkbox", checked: m.clockIn, onchange: (e: Event) => { m.clockIn = (e.target as HTMLInputElement).checked; } }), "Segui il clock MIDI in ingresso (tempo, avvio, arresto)"),
        h("div", { class: "glabel" }, "Invia il clock MIDI a"),
        m.outputs.length ? h("div", null, ...m.outputs.map((o) => h("label", { class: "row" }, h("input", { type: "checkbox", checked: m.clockOutputs.has(o.id), onchange: (e: Event) => { (e.target as HTMLInputElement).checked ? m.clockOutputs.add(o.id) : m.clockOutputs.delete(o.id); } }), o.name ?? o.id)))
          : h("p", { class: "muted sm" }, "Nessuna uscita MIDI trovata."),
        h("div", { class: "glabel" }, "Mappatura del controller"),
        h("div", { class: "row gap" },
          button("MIDI learn", () => {
            onClose();
            toast("Clicca una manopola, un fader o un pulsante, poi muovi un controllo sul tuo dispositivo. Premi Esc per terminare.");
            const name = (id: string) => Controls.get(id)?.label ?? id;
            setLearnHook((id) => { m.map.learn(id); toast(Controls.get(id)?.kind === "button" ? `Premi e rilascia il pulsante per ${name(id)}` : `Ora muovi la manopola o il fader per ${name(id)}`); });
            m.map.onLearned = (b) => toast(`${name(b.control)} è mappato. Clicca il controllo successivo o premi Esc per terminare.`);
            const done = (e: KeyboardEvent) => { if (e.key === "Escape") { setLearnHook(null); m.map.learn(null); document.removeEventListener("keydown", done); toast("MIDI learn disattivato"); } };
            document.addEventListener("keydown", done);
          }),
          button("Importa mappatura Mixxx", async () => {
            const [f] = await pickFile(".xml");
            if (!f) return;
            const r = importMixxxMapping(await f.text());
            m.map.add(r.bindings);
            toast(`${r.name}: ${r.bindings.length} controlli mappati${r.skipped ? `, ${r.skipped} controlli basati su script ignorati` : ""}`);
            app.render();
          }),
          m.map.bindings.length ? button(`Cancella le associazioni (${m.map.bindings.length})`, () => m.map.clear(), { class: "ghost" }) : null),
        h("p", { class: "muted sm" }, "Le mappature Mixxx usano gli stessi nomi dei controlli dei deck DJ di OpenProd, quindi i controlli semplici della maggior parte delle oltre 300 mappature funzionano. Le jog wheel gestite da script no. I pulsanti mappati si illuminano sui controller che accettano di ricevere indietro il proprio messaggio."))),
    h("section", null, h("h3", null, "Bridge OSC"),
      h("p", { class: "muted sm" }, "Esegui ", h("code", null, "npx openprod bridge"), " per comunicare con TouchOSC, Max, Pure Data, TouchDesigner, Resolume e altre app OSC. Invia /openprod/control/<control> <0..1> per muovere qualsiasi controllo."),
      h("div", { class: "row gap" },
        bridge.status === "on" ? button("Disconnetti", () => bridge.disconnect()) : button("Collega al bridge", () => bridge.connect()),
        h("span", { class: "muted sm" }, bridge.status))),
    h("section", null, h("h3", null, "Altre app"),
      h("ul", { class: "sm" },
        h("li", null, "Ableton Live, FL Studio, Logic, Reaper: esporta gli stem o un file MIDI, oppure invia il MIDI in uscita tramite una porta virtuale e sincronizza con il clock MIDI."),
        h("li", null, "Bitwig, Studio One, Cubase: File, Export, DAWproject conserva tracce, clip, note e livelli del mixer."),
        h("li", null, "Rekordbox, Traktor, Serato, Engine DJ, VirtualDJ: esporta la libreria DJ dalla vista DJ."),
        h("li", null, "Synth hardware e drum machine: tracce MIDI out più clock MIDI in uscita."))),
  ));
  panel.addEventListener("pointerdown", (e) => { if (e.target === panel) onClose(); });
  return panel;
}

// Sound takes time to go out and come back. A take is moved back by that much so it lines up with the song.
function recordingSection() {
  const mic = audioIn(), reported = Math.round(mic.delay * 1000);
  const line = recPrefs.measured !== null ? `Ritardo di andata e ritorno misurato: ${Math.round(recPrefs.measured * 1000)} ms. Le registrazioni vengono anticipate di questo valore.`
    : reported ? `Il browser indica ${reported} ms. La misurazione è più precisa.` : "Le registrazioni vengono allineate con il ritardo indicato dal browser. La misurazione è più precisa.";
  return h("section", null, h("h3", null, "Registrazione"), h("p", { class: "muted sm" }, line),
    h("div", { class: "row gap" },
      h("label", null, "Conteggio iniziale ", select(String(recPrefs.count), [["0", "Nessuno"], ["1", "1 battuta"], ["2", "2 battute"]], (v) => { recPrefs.count = Number(v); saveRecPrefs(); })),
      recPrefs.measured === null ? h("label", null, "Regolazione fine (ms) ", h("input", { type: "number", class: "num-in", min: -200, max: 200, value: String(recPrefs.offset), onchange: (e: Event) => { recPrefs.offset = Math.min(200, Math.max(-200, Number((e.target as HTMLInputElement).value) || 0)); saveRecPrefs(); } })) : null,
      button("Misura il ritardo", async () => {
        toast("Riproduco cinque brevi clic. Tieni il microfono vicino all'altoparlante.");
        try { toast(`Misurato: ${Math.round((await measureDelay()) * 1000)} ms`); } catch (e) { toast(e instanceof Error ? e.message : String(e), "error"); }
        app.render();
      }, { class: "sm" }),
      recPrefs.measured !== null ? button("Usa il ritardo del browser", () => { recPrefs.measured = null; saveRecPrefs(); app.render(); }, { class: "sm ghost" }) : null));
}
