import { app, type View } from "./app.ts";
import { toast } from "./dom.ts";
import { addActions, edit, type Edit } from "./actions.ts";
import { VIEW_INFO } from "./views.ts";
import { layout, setLayout, WORKSPACES } from "./layout.ts";
import { useWorkspace } from "./customize.ts";
import { bar } from "./shell.ts";
import { exportProject, openFile, saveFile } from "./files.ts";
import { browser, toggleBrowser } from "./browser.ts";
import { keys as kbd, toggleKeys } from "./keyboard.ts";
import { openPalette } from "./palette.ts";
import { addTrack, type TrackType } from "./session.ts";
import { deleteTrack, duplicateTrack, picked, seek, toggleAutomation, toggleTempo } from "./arrange.ts";
import { recPrefs, rec, saveRecPrefs, toggleRecord } from "./recording.ts";
import { pluginDialog } from "./plugins.ts";
import { openTogether, sharing } from "./together.ts";
import { openTuner } from "./tuner.ts";
import { barAt, barStart } from "../core/time.ts";
import { openHistory } from "./history.ts";

const VIEW_KEYS: Record<View, string> = { session: "1", arrange: "2", code: "3", mix: "4", dj: "5", master: "6", sound: "7" };

export function toggleLoop() {
  const eng = app.engine, blocks = [...picked];
  if (eng.loop) eng.loop = null;
  else if (blocks.length) eng.loop = [Math.min(...blocks.map((b) => b.start)), Math.max(...blocks.map((b) => b.start + b.len))];
  else { const p = app.project, b = barAt(p, Math.max(0, eng.beat)); eng.loop = [b.start, barStart(p, b.bar + 4)]; }
  eng.resync();
  app.render();
}

const octave = (d: number) => { app.octave = Math.min(8, Math.max(0, app.octave + d)); kbd.octave = Math.min(7, Math.max(0, app.octave - 1)); app.render(); toast(`Ottava tastiera ${app.octave}`); };

// Every command, with its default key. Names here show in the search, the shortcut list and the toolbar picker.
export function studioActions() {
  const eng = app.engine, notDj = (f: () => void) => () => { if (app.view !== "dj") f(); };
  addActions(
    { id: "play", label: "Riproduci o ferma", group: "Registra e riproduci", icon: "play", keys: "space", bare: true, run: () => app.toggle(), on: () => eng.playing },
    { id: "record", label: "Registra", group: "Registra e riproduci", icon: "rec", keys: "r", bare: true, run: notDj(toggleRecord), on: () => rec.on, hint: "microphone audio midi take" },
    { id: "start", label: "Vai all'inizio", group: "Registra e riproduci", icon: "start", keys: "home", run: () => seek(0) },
    { id: "loop", label: "Attiva o disattiva loop", group: "Registra e riproduci", icon: "loop", keys: "mod+l", run: toggleLoop, on: () => !!eng.loop, hint: "cycle repeat" },
    { id: "metronome", label: "Metronomo", group: "Registra e riproduci", icon: "metro", keys: "m", bare: true, run: () => { eng.metronome = !eng.metronome; app.render(); }, on: () => eng.metronome, hint: "click" },
    { id: "count", label: "Conteggio prima di registrare", group: "Registra e riproduci", icon: "clock", run: () => { recPrefs.count = recPrefs.count ? 0 : 1; saveRecPrefs(); toast(recPrefs.count ? "Una battuta di clic prima di registrare" : "La registrazione parte subito"); app.render(); }, on: () => recPrefs.count > 0 },
    { id: "tuner", label: "Accordatore", group: "Registra e riproduci", icon: "tuner", run: () => void openTuner(), hint: "guitar pitch tune instrument" },
    ...(Object.keys(VIEW_INFO) as View[]).map((v) => ({ id: `view-${v}`, label: VIEW_INFO[v].label, group: "Vai a", icon: VIEW_INFO[v].icon, keys: VIEW_KEYS[v], bare: true, run: () => { app.view = v; app.rememberView(); app.render(); }, on: () => app.view === v, hint: VIEW_INFO[v].about })),
    ...([["audio", "Aggiungi traccia audio", "mic"], ["synth", "Aggiungi traccia synth", "synth"], ["drums", "Aggiungi traccia batteria", "drums"], ["sampler", "Aggiungi traccia sampler", "sample"], ["code", "Aggiungi traccia codice", "code"], ["midi", "Aggiungi traccia MIDI out", "midi"]] as [TrackType, string, "mic"][]).map(([k, label, icon]) => ({ id: `add-${k}`, label, group: "Tracce", icon, run: () => addTrack(k), hint: "new" })),
    { id: "dup-track", label: "Duplica traccia", group: "Tracce", icon: "copy", run: () => { if (app.track) duplicateTrack(app.track); } },
    { id: "del-track", label: "Elimina traccia", group: "Tracce", icon: "trash", run: () => { const t = app.track; if (t && confirm(`Eliminare ${t.name}? Puoi annullare.`)) deleteTrack(t); } },
    { id: "mute", label: "Silenzia traccia", group: "Tracce", keys: "shift+m", run: () => { const t = app.track; if (t) { t.mute = !t.mute; app.changed({ mix: true }); } }, on: () => !!app.track?.mute },
    { id: "solo", label: "Solo traccia", group: "Tracce", keys: "shift+s", run: () => { const t = app.track; if (t) { t.solo = !t.solo; app.changed({ mix: true }); } }, on: () => !!app.track?.solo },
    { id: "automation", label: "Mostra automazione", group: "Tracce", icon: "sliders", keys: "shift+a", run: () => toggleAutomation() },
    { id: "tempo-lane", label: "Cambi di tempo e indicazione", group: "Tracce", icon: "metro", run: () => { app.view = "arrange"; toggleTempo(); }, hint: "bpm ritardando accelerando meter" },
    { id: "plugin", label: "Aggiungi un plugin", group: "Tracce", icon: "plugin", run: pluginDialog, hint: "vst au wam web audio module effect instrument" },
    { id: "undo", label: "Annulla", group: "Modifica", icon: "undo", keys: "mod+z", run: () => app.undo() },
    { id: "redo", label: "Ripeti", group: "Modifica", icon: "redo", keys: "mod+shift+z", run: () => app.redo() },
    ...([["copy", "Copia", "mod+c", "copy"], ["cut", "Taglia", "mod+x", "cut"], ["paste", "Incolla", "mod+v"], ["duplicate", "Duplica", "mod+d", "copy"], ["split", "Dividi al cursore", "mod+e", "cut"], ["all", "Seleziona tutto", "mod+a"], ["delete", "Elimina", "delete", "trash"]] as [Edit, string, string, "cut"?][]).map(([id, label, keys, icon]) => ({ id, label, group: "Modifica", keys, icon, run: () => { edit(id); } })),
    { id: "none", label: "Annulla la selezione", group: "Modifica", keys: "escape", run: () => { if (!bar.closeTop()) edit("none"); } },
    { id: "search", label: "Cerca tutto", group: "Area di lavoro", icon: "search", keys: "mod+k", run: () => openPalette() },
    { id: "sounds", label: "Libreria suoni", group: "Area di lavoro", icon: "side", keys: "b", bare: true, run: notDj(() => toggleBrowser()), on: () => browser.open, hint: "library samples presets instruments" },
    { id: "keys", label: "Tastiera", group: "Area di lavoro", icon: "piano", keys: "mod+p", run: toggleKeys, on: () => kbd.open, hint: "piano play and record notes" },
    { id: "editor", label: "Pannello editor", group: "Area di lavoro", icon: "layout", keys: "mod+j", run: () => { setLayout({ editor: !layout.editor }); app.render(); }, on: () => layout.editor },
    { id: "visualizer", label: "Visualizzatore", group: "Area di lavoro", icon: "wave", keys: "v", bare: true, run: () => bar.toggle("viz") },
    { id: "customize", label: "Personalizza l'area di lavoro", group: "Area di lavoro", icon: "layout", keys: "mod+,", run: () => bar.customize("workspace"), hint: "layout panels toolbar" },
    { id: "shortcuts", label: "Scorciatoie da tastiera", group: "Area di lavoro", icon: "keyboard", keys: "?", run: () => bar.customize("keys"), hint: "keys help" },
    { id: "theme", label: "Temi e accessibilità", group: "Area di lavoro", icon: "palette", run: () => bar.toggle("theme"), hint: "colors dark light size contrast" },
    ...WORKSPACES.map((w) => ({ id: `ws-${w.name}`, label: `Area di lavoro ${w.name}`, group: "Area di lavoro", run: () => useWorkspace(w.name), hint: w.about })),
    { id: "octave-down", label: "Ottava tastiera giù", group: "Tastiera", keys: "z", bare: true, run: notDj(() => octave(-1)) },
    { id: "octave-up", label: "Ottava tastiera su", group: "Tastiera", keys: "x", bare: true, run: notDj(() => octave(1)) },
    { id: "save", label: "Salva", group: "Brano", icon: "save", keys: "mod+s", run: saveFile },
    { id: "open", label: "Apri un file", group: "Brano", icon: "folder", keys: "mod+o", run: () => void openFile() },
    { id: "together", label: "Lavorate insieme", group: "Brano", icon: "people", run: () => openTogether(), on: sharing, hint: "collaborate share live invite join friend" },
    { id: "history", label: "Versioni precedenti", group: "Brano", icon: "clock", run: () => void openHistory(), hint: "history restore backup" },
    { id: "export", label: "Esporta il progetto", group: "Brano", icon: "export", run: () => void exportProject() },
    { id: "settings", label: "Audio, MIDI e altre app", group: "Brano", icon: "gear", run: () => bar.toggle("settings"), hint: "settings microphone latency output controller" },
  );
}
