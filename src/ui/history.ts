import { app } from "./app.ts";
import { button, h, icon, toast } from "./dom.ts";
import { versions } from "../io/history.ts";
import { parseProject } from "../io/songs.ts";

export async function openHistory() {
  const all = app.songId ? await versions(app.songId).catch(() => []) : [];
  const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "proprio ora" : m < 60 ? `${m} min fa` : m < 1440 ? `${Math.round(m / 60)} h fa` : new Date(t).toLocaleDateString(); };
  const d = h("dialog", { class: "song-dialog", "aria-label": "Versioni precedenti" }, h("div", { class: "song-line" }, h("h2", null, "Versioni precedenti"), button(icon("x"), () => d.close(), { class: "ghost", title: "Chiudi" })),
    h("p", { class: "muted" }, all.length ? "Conservate su questo dispositivo. Il ripristino si può annullare." : "Ancora nulla. Una versione viene conservata ogni pochi minuti mentre lavori e a ogni salvataggio."),
    h("div", { class: "song-list" }, ...all.map((v) => button(h("span", null, `${ago(v.at)}${v.manual ? ", salvata da te" : ""}`, h("em", { class: "muted" }, ` ${JSON.parse(v.json).tracks.length} tracce`)), () => {
      app.checkpoint();
      app.project = parseProject(v.json);
      app.stop();
      app.changed({ rebuild: true });
      app.compileAll();
      void app.ensureSamples().then(() => app.render());
      d.close();
      toast("Versione ripristinata. Annulla ti riporta dov'eri.");
    }))));
  d.onclose = () => d.remove();
  document.body.append(d);
  d.showModal();
}
