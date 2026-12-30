import { app, type View } from "./app.ts";
import { button, h, icon, toast } from "./dom.ts";
import { VIEW_INFO } from "./views.ts";
import { SITE } from "../brand.ts";
import { timeMap } from "../core/time.ts";
import { Guest, Host, type Desk, type Edit, type Op } from "../core/together.ts";
import { codeIn, invite, join, type Line } from "../io/peer.ts";
import { parseProject } from "../io/songs.ts";
import { library } from "../dj/library.ts";
import type { Project } from "../core/project.ts";

// Several people in one song, each on their own computer, joined directly to the one who invites.
type Person = { id: string; name: string; hue: number; track: string; view: string };
type Msg = Edit | { t: "hi"; name: string } | { t: "you"; id: string } | { t: "here"; name: string; track: string; view: string } | { t: "people"; list: Person[] }
  | { t: "want"; ids: string[] } | { t: "play"; beat: number; at: number } | { t: "stop" } | { t: "time"; at: number; host?: number };

const NAME = "openprod-my-name", FAR = "openprod-join-far", BIG = 500e6;
const lines = new Map<string, Line>(); // for a guest, just the host
const asked = new Set<string>(), waiting = new Map<string, Set<string>>(); // recordings on their way, and who else waits for them
let host: Host | null = null, guest: Guest | null = null, me = "", people: Person[] = [], timer = 0, ticks = 0, opened = 0, known = "", dialog: HTMLDialogElement | null = null;
let held: (() => void)[] = [], pressing = false, playAlong = false, quiet = false, clock = 0, best = Infinity;

const myName = () => localStorage.getItem(NAME) || "Qualcuno";
const short = (v: unknown, n = 40) => (typeof v === "string" ? v.slice(0, n) : "");
export const sharing = () => !!host || !!guest;
export const others = () => people.filter((p) => p.id !== me);
// Marks of the people who are on a track right now.
export const whoIsOn = (track: string) => others().filter((p) => p.track === track).map((p) => h("span", { class: "who", style: `--hue:${p.hue}`, title: `${p.name} è qui` }, p.name.slice(0, 1).toUpperCase()));

// ---------- the open song ----------

const typing = () => /^(TEXTAREA|INPUT)$/.test(document.activeElement?.tagName ?? "") && !!document.activeElement?.closest("#app");
let late = false;
// Redrawing would take the text cursor away, so it waits until you are done typing.
const redraw = () => { if (typing()) late = true; else { late = false; app.render(); } };
const desk: Desk = {
  get: () => app.project,
  put(ops: Op[]) { if (!ops.length) return; app.absorb(ops); redraw(); void fetchMissing(); },
  open(p: Project) {
    for (const t of p.tracks) if (t.code !== undefined) app.holdCode(t.code);
    app.setProject(p);
    app.share(true);
    opened = app.opened;
    app.view = "arrange"; app.engine.mode = "arrange";
    app.render();
    void fetchMissing();
  },
  check(p) { parseProject(JSON.stringify(p)); },
};

async function fetchMissing() {
  await app.ensureSamples();
  if (!sharing()) return;
  const ids = [...app.sampleIds()].filter((id) => !app.samples.has(id) && !asked.has(id));
  if (!ids.length) return;
  for (const id of ids) asked.add(id);
  tell({ t: "want", ids });
}

async function give(to: string, ids: string[]) {
  const used = app.sampleIds();
  for (const id of ids.slice(0, 5000)) {
    if (typeof id !== "string" || !used.has(id)) continue;
    const blob = await library.audio("sample:" + id).catch(() => undefined);
    if (blob) void lines.get(to)?.file(id, blob);
    else if (host) { if (!waiting.has(id)) waiting.set(id, new Set()); waiting.get(id)!.add(to); }
  }
}

async function took(id: string, blob: Blob) {
  asked.delete(id);
  try { await app.addSample(blob, id); } catch { toast("Impossibile leggere una registrazione di un altro partecipante", "error"); return; }
  app.engine.resync();
  redraw();
  for (const to of waiting.get(id) ?? []) void lines.get(to)?.file(id, blob);
  waiting.delete(id);
}

// ---------- messages ----------

const tell = (m: Msg, only?: string, not?: string) => { for (const [id, l] of lines) if ((!only || id === only) && id !== not) l.send(m); };
const show = () => { app.render(); paint?.(); };

function hear(from: string, raw: unknown) {
  const m = raw as Msg, now = performance.now(); // the audio clock stands still while this runs
  if (!m || typeof m !== "object") return;
  // Edits wait while you hold the mouse, so nothing moves under your hand.
  if (["song", "edits", "edit", "state", "again"].includes(m.t)) {
    const go = () => { if (host) host.receive(from, m as Edit); else guest?.receive(m as Edit); };
    if (pressing) held.push(go); else go();
    return;
  }
  if (host) {
    const p = people.find((x) => x.id === from);
    if (m.t === "hi" && !p) {
      people.push({ id: from, name: short(m.name) || "Qualcuno", hue: [200, 330, 90, 40, 270, 160][lines.size % 6], track: "", view: "" });
      tell({ t: "you", id: from }, from);
      host.welcome(from);
      tell({ t: "people", list: people });
      toast(`${people[people.length - 1].name} è entrato`);
      show();
    } else if (!p) return;
    else if (m.t === "here") { Object.assign(p, { name: short(m.name) || p.name, track: short(m.track, 80), view: short(m.view, 20) }); tell({ t: "people", list: people }); redraw(); paint?.(); }
    else if (m.t === "time") tell({ t: "time", at: Number(m.at), host: performance.now() }, from);
    else if (m.t === "play" || m.t === "stop") tell(m, undefined, from);
  } else {
    if (m.t === "you") { me = m.id; guest = new Guest(me, desk, (e) => tell(e)); }
    else if (m.t === "people" && Array.isArray(m.list)) { people = m.list.slice(0, 50).map((x) => ({ id: short(x.id), name: short(x.name) || "Qualcuno", hue: Number(x.hue) || 0, track: short(x.track, 80), view: short(x.view, 20) })); redraw(); paint?.(); }
    else if (m.t === "time" && m.host !== undefined) {
      // The quickest answer tells the difference between the two clocks best.
      const trip = now - m.at;
      if (trip < best) { best = trip; clock = m.host + trip / 2 - now; }
    }
  }
  if (m.t === "want" && Array.isArray(m.ids)) void give(from, m.ids);
  if (m.t === "play" && playAlong && Number.isFinite(m.beat) && Number.isFinite(m.at)) {
    quiet = true;
    if (app.engine.playing) app.stop();
    const time = timeMap(app.project), lead = 0.12, b = time.beat(time.sec(m.beat) + (now + clock - m.at) / 1000 + lead);
    app.engine.mode = "arrange";
    app.engine.play(b, app.ctx.currentTime + lead);
    quiet = false;
    app.render();
  }
  if (m.t === "stop" && playAlong && app.engine.playing) { quiet = true; app.stop(); quiet = false; }
}

app.onTransport = (playing, now) => {
  if (!sharing() || !playAlong || quiet || (playing && app.engine.mode !== "arrange")) return;
  const until = (app.engine.startTime - app.ctx.currentTime) * 1000; // the engine starts a moment after the click
  tell(playing ? { t: "play", beat: app.engine.startBeat, at: now + clock + until } : { t: "stop" });
};

function tick() {
  if (app.opened !== opened) { leave("Hai aperto un altro brano, quindi hai lasciato quello condiviso."); return; }
  ticks++;
  if (host) { host.flush(); if (ticks % 40 === 0) host.tell(); } else guest?.flush();
  if (guest && ticks % 25 === 1) tell({ t: "time", at: performance.now() });
  const mine = JSON.stringify([app.selTrack, app.view, myName()]);
  if (mine !== known && me) {
    known = mine;
    if (host) { Object.assign(people[0], { name: myName(), track: app.selTrack, view: app.view }); tell({ t: "people", list: people }); paint?.(); }
    else tell({ t: "here", name: myName(), track: app.selTrack, view: app.view });
  }
}

const release = () => { pressing = false; const l = held; held = []; for (const f of l) try { f(); } catch { leave("L'altro ha inviato dati che questa versione non sa leggere."); return; } };
const press = () => { pressing = true; };
const blurred = () => setTimeout(() => { if (late && !typing()) redraw(); });

const gone = () => { for (const l of lines.values()) l.close(); };

function begin() {
  addEventListener("pagehide", gone);
  known = ""; ticks = 0; best = Infinity; clock = 0; opened = app.opened;
  addEventListener("pointerdown", press, true);
  for (const e of ["pointerup", "pointercancel", "blur"]) addEventListener(e, release);
  addEventListener("focusout", blurred);
  clearInterval(timer);
  timer = window.setInterval(tick, 120);
}

function wire(id: string, line: Line) {
  line.onMessage = (m) => { try { hear(id, m); } catch { host ? line.close() : leave("L'altro ha inviato dati che questa versione non sa leggere."); } };
  line.wants = (file, size) => asked.has(file) && size < BIG;
  line.onFile = (file, blob) => void took(file, blob);
  line.onClose = () => {
    if (!lines.delete(id)) return;
    if (host) { const p = people.find((x) => x.id === id); people = people.filter((x) => x.id !== id); if (p) toast(`${p.name} è uscito`); tell({ t: "people", list: people }); show(); }
    else leave("Connessione terminata. Conservi una copia del brano.");
  };
}

export function leave(why = "") {
  if (!sharing() && !lines.size) return;
  clearInterval(timer);
  removeEventListener("pagehide", gone);
  removeEventListener("pointerdown", press, true);
  for (const e of ["pointerup", "pointercancel", "blur"]) removeEventListener(e, release);
  removeEventListener("focusout", blurred);
  const all = [...lines.values()];
  lines.clear(); asked.clear(); waiting.clear();
  host = guest = null; people = []; held = []; pressing = false; me = "";
  for (const l of all) l.close();
  app.share(false);
  if (why) toast(why);
  show();
}

function startHost() {
  if (host) return;
  // Clips that were copied by hand may share their notes. Here every clip needs its own.
  app.project = JSON.parse(JSON.stringify(app.project));
  app.changed({ rebuild: true });
  app.share(true);
  me = "host";
  people = [{ id: me, name: myName(), hue: 170, track: app.selTrack, view: app.view }];
  host = new Host(desk, (m, only) => tell(m, only));
  begin();
}

// ---------- screen ----------

let paint: (() => void) | null = null, count = 0;

export function openTogether(code = "") {
  dialog?.close();
  const d = dialog = h("dialog", { class: "song-dialog together", "aria-label": "Lavorate insieme" }), body = h("div", { class: "stack" }), say = h("p", { role: "alert" });
  const far = h("input", { type: "checkbox", checked: localStorage.getItem(FAR) !== "0", onchange: () => localStorage.setItem(FAR, far.checked ? "1" : "0") });
  const name = h("input", { value: localStorage.getItem(NAME) ?? "", maxLength: 40, placeholder: "Il tuo nome", "aria-label": "Il tuo nome", onchange: () => localStorage.setItem(NAME, name.value.trim()) });
  const box = (label: string, value: string) => h("div", { class: "song-line" }, h("input", { value, readOnly: true, "aria-label": label, onfocus: (e: Event) => (e.target as HTMLInputElement).select() }),
    button("Copia", async (e) => { try { await navigator.clipboard.writeText(value); (e.target as HTMLElement).textContent = "Copiato"; } catch { say.textContent = "Seleziona il testo e copialo a mano."; } }, { class: "primary" }));
  const back = () => button("Indietro", () => { stopWaiting(); home(); }, { class: "ghost" });
  let open: Line | null = null; // a line nobody answered yet
  const stopWaiting = () => { const l = open; open = null; if (l) { l.onClose = () => {}; l.close(); } };
  const problem = (e: unknown, text: string) => { console.warn(e); say.textContent = text; };

  const settings = () => h("label", { class: "far" }, far, h("span", null, "Siamo in luoghi diversi", h("small", { class: "muted" }, "Chiede a un server pubblico Google il tuo indirizzo internet, così i computer si trovano. Disattivalo se siete sulla stessa rete. Il brano non passa di lì.")));

  const home = () => {
    say.textContent = "";
    if (sharing()) {
      const list = () => people.map((p) => h("div", { class: "person" }, h("span", { class: "who", style: `--hue:${p.hue}` }, p.name.slice(0, 1).toUpperCase()), h("strong", null, p.name, p.id === me ? " (you)" : ""),
        h("span", { class: "muted sm" }, [app.project.tracks.find((t) => t.id === p.track)?.name, VIEW_INFO[p.view as View]?.label].filter(Boolean).join(", "))));
      const who = h("div", { class: "stack" }, ...list());
      paint = () => { if (sharing()) who.replaceChildren(...list()); else home(); };
      body.replaceChildren(who,
        h("label", { class: "far" }, h("input", { type: "checkbox", checked: playAlong, onchange: (e: Event) => { playAlong = (e.target as HTMLInputElement).checked; } }), h("span", null, "Riproduzione insieme", h("small", { class: "muted" }, "Avvio e arresto della timeline valgono per tutti quelli che hanno attivato questa opzione."))),
        h("div", { class: "row gap" }, host ? button("Invita un'altra persona", ask, { class: "primary" }) : null, button("Esci", () => { leave(host ? "Hai interrotto la condivisione" : "Sei uscito. Conservi una copia del brano."); }, {})),
        h("p", { class: "muted sm" }, host ? "Tutti sono collegati a te: la condivisione termina quando chiudi la pagina. Ognuno conserva una copia." : "Le tue modifiche arrivano subito a tutti. Annulla riguarda solo le tue."));
      return;
    }
    paint = null;
    body.replaceChildren(h("p", { class: "muted" }, "Apri un brano su più computer e modificatelo insieme. Il collegamento è diretto, senza server né account."),
      name, settings(),
      h("div", { class: "row gap" }, button("Invita qualcuno", ask, { class: "primary" }), button("Ho un invito", () => enter())),
      h("p", { class: "muted sm" }, "Invita solo persone a cui affidi il brano e le registrazioni. Alcune reti di uffici e scuole bloccano le connessioni dirette."));
  };

  async function ask() {
    localStorage.setItem(NAME, name.value.trim());
    say.textContent = "";
    body.replaceChildren(h("p", { class: "muted" }, "Creo l'invito..."));
    try {
      const it = await invite(far.checked), reply = h("textarea", { rows: 3, placeholder: "Incolla qui la risposta", "aria-label": "La risposta" });
      if (dialog !== d) { it.line.close(); return; }
      open = it.line;
      const connect = async () => {
        const c = codeIn(reply.value, "reply");
        if (!c) { say.textContent = "Non sembra una risposta. Deve iniziare con OPR."; return; }
        try { await it.accept(c); say.textContent = "Connessione..."; setTimeout(() => { if (open === it.line && dialog === d) say.textContent = "Ancora nessuna connessione. Controllate di avere entrambi questa finestra aperta. Se resta così, una rete la blocca."; }, 15000); }
        catch (e) { problem(e, "La risposta non corrisponde a questo invito. Creane uno nuovo e riprova."); }
      };
      reply.addEventListener("input", () => { if (codeIn(reply.value, "reply")) void connect(); });
      it.line.onOpen = () => {
        open = null;
        startHost();
        const id = `g${++count}${Math.random().toString(36).slice(2, 6)}`;
        lines.set(id, it.line);
        wire(id, it.line);
        home();
      };
      it.line.onClose = () => { if (open === it.line) { open = null; problem("closed", "Connessione fallita. Crea un nuovo invito e riprova."); } };
      body.replaceChildren(h("ol", { class: "steps" },
        h("li", null, h("strong", null, "Invia questo link"), box("Link di invito", `${location.protocol === "app:" ? SITE : location.href.split("#")[0]}#join=${it.code}`)),
        h("li", null, h("strong", null, "L'altra persona lo apre e ti invia una risposta"), h("p", { class: "muted sm" }, "Tieni aperta la finestra. Un invito vale per una persona.")),
        h("li", null, h("strong", null, "Incolla la sua risposta"), reply)), h("div", { class: "row gap" }, button("Collega", connect, { class: "primary" }), back()));
    } catch (e) { home(); problem(e, "Il browser non riesce a creare l'invito."); }
  }

  function enter(first = "") {
    say.textContent = "";
    const field = h("textarea", { rows: 3, placeholder: "Incolla qui il link di invito", "aria-label": "L'invito", value: first });
    body.replaceChildren(name, settings(), field, h("div", { class: "row gap" }, button("Crea la mia risposta", async () => {
      localStorage.setItem(NAME, name.value.trim());
      const c = codeIn(field.value, "invite");
      if (!c) { say.textContent = "Non sembra un invito. Incolla il link completo."; return; }
      if (sharing()) leave();
      say.textContent = "Creo la risposta...";
      try {
        const it = await join(c, far.checked);
        if (dialog !== d) { it.line.close(); return; }
        say.textContent = "";
        open = it.line;
        it.line.onOpen = () => { open = null; lines.set("host", it.line); wire("host", it.line); begin(); tell({ t: "hi", name: myName() }); toast("Collegato. Il brano sta arrivando."); d.close(); };
        it.line.onClose = () => { if (open === it.line) { open = null; problem("closed", "Connessione fallita. Chiedi un nuovo invito."); } };
        body.replaceChildren(h("ol", { class: "steps" }, h("li", null, h("strong", null, "Rimanda questa risposta"), box("La tua risposta", it.reply)), h("li", null, h("strong", null, "Attendi qui"), h("p", { class: "muted sm" }, "Il brano si apre quando l'altro la incolla. Il tuo resta salvato su questo dispositivo."))), back());
      } catch (e) { problem(e, "Invito illeggibile. Chiedine uno nuovo."); }
    }, { class: "primary" }), back()));
  }

  d.append(h("div", { class: "song-line" }, h("h2", null, "Lavorate insieme"), button(icon("x"), () => d.close(), { class: "ghost", title: "Chiudi" })), say, body);
  d.onclose = () => { stopWaiting(); d.remove(); if (dialog === d) { dialog = null; paint = null; } };
  if (code) enter(code); else home();
  document.body.append(d);
  d.showModal();
}

// A link with an invite in it opens the reply screen once the studio runs.
export function joinFromLink() {
  const code = codeIn(location.hash, "invite");
  if (!code) return;
  history.replaceState(null, "", location.href.split("#")[0]);
  openTogether(code);
}
