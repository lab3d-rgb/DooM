import { generator } from "./generator.ts";
import { demoProject, type Project } from "../core/project.ts";
import { deleteSong, openBook, readBook, saveError, writeSong } from "../io/songs.ts";
import { forget } from "../io/history.ts";
import { app } from "./app.ts";
import { button, h, icon } from "./dom.ts";
import { exportProject, openFile } from "./files.ts";
import { isBeat } from "./beat.ts";

export function songBar() {
  const title = app.project.name;
  return h("div", { class: "song-bar", role: "group", "aria-label": "Brano attuale" },
    button("Brani", () => songs(), { title: "Libreria dei brani" }),
    h("button", { class: "song-title", title: "Rinomina " + title, onclick: () => songs(true) }, title),
    h("span", { class: `save-state ${app.status === "Save failed" ? "bad" : ""}`, role: "status", title: app.status === "Save failed" ? saveError : app.status }, ({ "Saved": "Salvato", "Unsaved": "Non salvato", "Save failed": "Salvataggio fallito" } as Record<string, string>)[app.status] ?? app.status),
    button("Salva", () => app.save(true), { title: "Salva su questo dispositivo (Ctrl+S)" }));
}

function songs(rename = false) {
  const name = h("input", { value: app.project.name, maxLength: 160, "aria-label": "Nome del brano" });
  const message = h("p", { role: "alert" });
  const list = h("div", { class: "song-list" }), room = h("p", { class: "muted xs" });
  const dialog = h("dialog", { class: "song-dialog", "aria-label": "Libreria dei brani" });
  const action = (label: string, fn: () => void | Promise<void>) => button(label, async () => {
    try { await fn(); } catch (e) { message.textContent = e instanceof Error ? e.message : saveError; }
  });
  const title = () => {
    if (!name.value.trim()) throw new Error("Dai un nome al brano.");
    return name.value.trim();
  };
  const keep = () => {
    if (!app.save(true)) throw new Error(saveError);
  };
  const open = (project: Project, id?: string) => {
    keep();
    app.setProject(project, true, id);
    app.engine.loop = null;
    app.selClip = null;
    app.view = "session";
    app.engine.mode = "session";
    if (isBeat(project)) app.engine.launchScene(0);
    else if (id) app.recallView();
    app.save();
    app.render();
    dialog.close();
  };
  const refresh = () => {
    const { songs } = readBook();
    list.replaceChildren(...songs.map(s => {
      const b = action(s.name, () => {
        if (app.songId === s.id) { dialog.close(); return; }
        open(s.project, s.id);
      });
      b.dataset.song = s.id;
      b.title = "Apri " + s.name;
      if (s.id === app.songId) b.setAttribute("aria-current", "true");
      const drop = action("", async () => {
        if (!confirm(`Eliminare "${s.name}" e le sue versioni precedenti da questo dispositivo? L'operazione non si può annullare.`)) return;
        await deleteSong(s.id);
        await forget(s.id);
        refresh();
      });
      drop.className = "btn xs ghost";
      drop.title = "Elimina " + s.name;
      drop.append(icon("trash"));
      return h("div", { class: "song-item" }, b, s.id === app.songId ? null : drop);
    }));
  };
  const apply = action("Rinomina", () => {
    const next = title();
    app.project.name = next;
    app.render();
    keep();
    dialog.close();
  });
  name.onkeydown = e => { if (e.key === "Enter") apply.click(); };
  dialog.append(h("div", { class: "song-line" }, h("h2", null, "Brani su questo dispositivo"), button(icon("x"), () => dialog.close(), { title: "Chiudi la libreria" })),
    h("div", { class: "song-line" }, name, apply),
    h("div", { class: "song-line" },
      action("Nuovo", () => open({ ...demoProject(), name: "Senza titolo", tracks: [] })),
      action("Genera musica", () => generator((project, form) => {
        keep();
        const id = writeSong(project, undefined, true, false);
        open(project, id);
        if (form === "Song") {
          app.view = "arrange";
          app.engine.mode = "arrange";
        } else app.engine.launchScene(0);
        app.rememberView();
        app.render();
      })),
      action("Salva come", () => {
        const next = title();
        keep();
        if (!app.save(true, next)) throw new Error(saveError);
        app.render();
        dialog.close();
      }),
      action("Duplica", () => {
        keep();
        writeSong({ ...app.project, name: app.project.name + " copia" }, undefined, true, false);
        refresh();
      })),
    message, h("h3", null, "Apri un brano"), list, room,
    h("div", { class: "song-line" },
      action("Importa progetto", async () => { dialog.close(); await openFile(); }),
      action("Esporta progetto", exportProject)));
  void navigator.storage?.estimate?.().then(({ usage = 0, quota = 0 }) => {
    const size = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
    if (quota) room.textContent = `Brani, registrazioni e campioni occupano ${size(usage)} su questo dispositivo. Il browser consente fino a ${size(quota)}.`;
  });
  // Another tab may have saved something since.
  void openBook().then(refresh, () => { message.textContent = "Archivio dei brani non disponibile. Esporta per conservare una copia."; });
  try { refresh(); } catch { message.textContent = "Archivio dei brani non disponibile. Esporta per conservare una copia."; }
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  if (rename) name.select();
}
