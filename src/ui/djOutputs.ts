// Headphones and hardware mixers: which way each part of the DJ setup leaves the computer.
import type { Target } from "../io/output.ts";
import { app } from "./app.ts";
import { button, h, select, toast } from "./dom.ts";
import { DECKS, type Deck } from "../dj/deck.ts";

const STORE = "openprod-dj-out";
const SPLIT = "split"; // main in the left ear, headphones in the right
type Prefs = { mixer: boolean; phones: Target; decks: Target[]; studio: Target; mix: number; level: number };
const prefs: Prefs = { mixer: false, phones: "off", decks: [], studio: "ch:0", mix: 0, level: 0.8 };
try { Object.assign(prefs, JSON.parse(localStorage.getItem(STORE) ?? "{}")); } catch { /* start fresh */ }
// One pair of channels per deck, in order, like the channels on a mixer.
prefs.decks = DECKS.map((_, i) => prefs.decks[i] ?? `ch:${i * 2}`);
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(prefs)); } catch { /* lasts until the page closes */ } };

let decks: Deck[] = [];
const direct = new Map<Deck, AudioNode>(); // each deck on its way to a hardware mixer
let cueSide: GainNode, mainSide: GainNode, phones: GainNode;

function level() {
  const t = app.ctx.currentTime;
  cueSide.gain.setTargetAtTime(Math.cos((prefs.mix * Math.PI) / 2), t, 0.01);
  mainSide.gain.setTargetAtTime(Math.sin((prefs.mix * Math.PI) / 2), t, 0.01);
  phones.gain.setTargetAtTime(prefs.level, t, 0.01);
}

// The master limiter holds the main mix back. The headphones and the direct outputs wait as long, so beats line up.
function late(from: AudioNode) {
  const d = app.ctx.createDelay(0.1);
  d.delayTime.value = app.engine.masterDelay;
  from.connect(d);
  return d;
}

export const djOut = {
  cue: null as unknown as GainNode, // where the decks send when their headphone button is on

  // Builds the headphone bus.
  setup() {
    const ctx = app.ctx;
    this.cue = ctx.createGain();
    cueSide = ctx.createGain(); mainSide = ctx.createGain(); phones = ctx.createGain();
    late(this.cue).connect(cueSide).connect(phones);
    app.engine.master.out.connect(mainSide).connect(phones);
    level();
    app.out.on(() => { this.route(); app.render(); });
    app.out.onError = (m) => toast(m, "error");
  },

  // The decks in use.
  use(list: Deck[]) {
    for (const d of decks) if (!list.includes(d)) app.out.feed(`deck${d.index}`, direct.get(d)!, "off");
    decks = list;
    for (const d of decks) if (!direct.has(d)) direct.set(d, late(d.fxOut));
    this.route();
  },

  route() {
    const hw = this.hardware, split = !hw && prefs.phones === SPLIT;
    decks.forEach((d, i) => {
      d.toMix(!hw);
      app.out.feed(`deck${i}`, direct.get(d)!, hw ? prefs.decks[i] : "off");
    });
    app.out.feed("main", app.engine.master.out, hw ? prefs.studio : split ? "left" : "ch:0");
    app.out.feed("phones", phones, hw ? "off" : split ? "right" : prefs.phones);
  },

  // A hardware mixer does the mixing. Without it plugged in, the mix goes back to the screen so the decks are never silent.
  get hardware() { return prefs.mixer && decks.every((_, i) => app.out.available(prefs.decks[i])); },
  get ready() { return this.hardware || prefs.phones === SPLIT || app.out.available(prefs.phones); },
  get on() { return !prefs.mixer && prefs.phones !== "off"; },
  get mix() { return prefs.mix; }, set mix(v: number) { prefs.mix = v; level(); save(); },
  get level() { return prefs.level; }, set level(v: number) { prefs.level = v; level(); save(); },

  get label() {
    if (prefs.mixer) return this.hardware ? "Mix sul tuo mixer" : "Mixer non collegato";
    if (prefs.phones === "off") return "Configura cuffie";
    return this.ready ? "Cuffie attive" : "Cuffie non collegate";
  },

  open() {
    const body = h("div", { class: "outs" });
    const d = h("dialog", { class: "song-dialog", "aria-label": "Cuffie e uscite" },
      h("div", { class: "song-line" }, h("h2", null, "Cuffie e uscite"), button("Chiudi", () => d.close())), body);
    const draw = () => body.replaceChildren(...form());
    const set = (p: Partial<Prefs>) => { Object.assign(prefs, p); save(); this.route(); draw(); app.render(); };
    const place = (label: string, value: Target, pick: (t: Target) => void, extra: [Target, string][] = []) => {
      const list = [...extra, ...app.out.targets()];
      if (!list.some(([t]) => t === value)) list.push([value, "Non collegato al momento"]);
      const s = select(value, list, pick);
      s.setAttribute("aria-label", label);
      return h("label", { class: "out-row" }, h("span", null, label), s,
        button("Prova", () => app.out.test(value === SPLIT ? "right" : value), { class: "sm", title: `Riproduci tre bip su ${label}` }));
    };
    const form = (): Node[] => {
      const n = app.out.channels, choice = (mixer: boolean, title: string, about: string) =>
        h("button", { class: `btn out-choice ${prefs.mixer === mixer ? "on" : ""}`, "aria-pressed": String(prefs.mixer === mixer), onclick: () => set({ mixer }) }, h("b", null, title), h("small", null, about));
      return [
        mainOutput(),
        h("p", { class: "muted sm" }, n > 2 ? `Questa uscita ha ${n} canali.`
          : "Questa uscita ha 2 canali. Se il mixer o controller ne ha di più, sceglilo qui sopra. Se è già scelto e ne mostra 2, consulta la guida DJ."),
        h("div", { class: "out-choices" },
          choice(false, "Mixa sullo schermo", "Per controller DJ e schede audio. OpenProd mixa e invia il canale cuffie."),
          choice(true, "Mixa sul mio mixer", "Ogni deck ha il suo canale. Usa fader, EQ e pulsanti CUE del mixer.")),
        ...(prefs.mixer ? [
          ...decks.map((_, i) => place(`Deck ${DECKS[i]}`, prefs.decks[i], (v) => set({ decks: prefs.decks.map((x, k) => (k === i ? v : x)) }))),
          place("Studio e sampler", prefs.studio, (v) => set({ studio: v }), [["off", "No"]]),
          h("p", { class: "muted sm" }, this.hardware ? "Imposta questi canali del mixer su USB. Crossfader, fader e pulsanti cuffie sullo schermo non vengono usati."
            : `I deck sono mixati sullo schermo finché ognuno non ha un'uscita collegata.${decks.length * 2 > n ? ` ${decks.length} decks need ${decks.length * 2} channels, and the main output has ${n}.` : ""}`),
        ] : [
          place("Cuffie", prefs.phones, (v) => set({ phones: v }), [["off", "No"], [SPLIT, "Cavo sdoppiatore: principale a sinistra, cuffie a destra"]]),
          h("p", { class: "muted sm" }, "Nei controller DJ le cuffie sono di solito sui canali 3 e 4. Premi il pulsante cuffie di un deck per ascoltarlo prima che vada alle casse."),
        ]),
      ];
    };
    draw();
    const off = app.out.on(draw);
    d.onclose = () => { off(); d.remove(); };
    document.body.append(d);
    d.showModal();
  },
};

// The main output device, and a way to make the browser show the devices.
export function mainOutput(): HTMLElement {
  const out = app.out, fail = (e: unknown) => toast(e instanceof Error ? e.message : String(e), "error");
  const show = async () => { try { const id = await out.ask(); if (id && out.canPickMain) await out.setMain(id); } catch (e) { fail(e); } };
  const row = (...kids: Node[]) => h("div", { class: "out-row" }, h("span", null, "Uscita principale"), ...kids);
  if (!out.named) return row(button("Mostra i miei dispositivi audio", show, { class: "sm", title: "Il browser chiede prima il microfono, altrimenti nasconde i nomi dei dispositivi. Non viene registrato nulla" }));
  if (!out.canPickMain) return row(h("span", { class: "muted sm" }, "Questo browser usa l'uscita predefinita. Scegli il dispositivo nelle impostazioni audio del sistema."));
  const list: [string, string][] = [["", "Predefinita di sistema"], ...out.devices.map((d): [string, string] => [d.id, d.name])];
  if (!list.some(([id]) => id === out.main)) list.push([out.main, "Non collegato al momento"]);
  const s = select(out.main, list, (id) => out.setMain(id).catch(fail));
  s.setAttribute("aria-label", "Uscita principale");
  return row(s);
}
