import { app, type View } from "./app.ts";
import { button, download, h, icon, pickFile, toast } from "./dom.ts";
import { ALL_VIEWS, WORKSPACES, cleanLayout, dropWorkspace, keepWorkspace, layout, savedWorkspaces, setLayout, type Layout } from "./layout.ts";
import { action, allActions, comboOf, isCustom, keyOf, match, resetKeys, setKey, showKey } from "./actions.ts";
import { ask } from "./menu.ts";
import { toggleBrowser } from "./browser.ts";
import { keys } from "./keyboard.ts";
import { PRESETS, applyTheme, sanitize, theme } from "./theme.ts";
import { VIEW_INFO } from "./views.ts";

export type Tab = "workspace" | "bar" | "keys" | "look";
let tab: Tab = "workspace";
export const customizeTab = (t: Tab) => { tab = t; };

export function useWorkspace(name: string) {
  const w = WORKSPACES.find((x) => x.name === name);
  if (w) {
    setLayout(w);
    app.view = w.start;
    if (keys.open !== w.keys) { keys.open = w.keys; localStorage.setItem("openprod-keys", w.keys ? "1" : "0"); }
    toggleBrowser(w.browser && innerWidth > 900);
    return;
  }
  const own = savedWorkspaces().find((x) => x.name === name);
  if (!own) return;
  setLayout(own);
  if (!layout.views.includes(app.view)) app.view = layout.views[0];
  app.render();
}

// A little drawing of the screen a workspace makes.
function sketch(l: Layout & { browser?: boolean; keys?: boolean }) {
  return h("span", { class: `ws-map ${l.nav} ${l.dock} ${l.editor ? "" : "no-ed"}` }, h("i", { class: "m-top" }), l.nav === "side" ? h("i", { class: "m-nav" }) : null, l.browser ? h("i", { class: "m-snd" }) : null, h("i", { class: "m-main" }), l.editor ? h("i", { class: "m-ed" }) : null, l.keys ? h("i", { class: "m-keys" }) : null);
}

// A list that can be put in order by dragging or with the arrow buttons.
function sortable<T extends string>(items: T[], label: (t: T) => (Node | string)[], done: (t: T[]) => void, drop: (t: T) => void) {
  const row = (t: T, i: number) => {
    const move = (d: number) => { const n = [...items]; n.splice(i, 1); n.splice(i + d, 0, t); done(n); };
    const el = h("li", { draggable: true }, h("span", { class: "grab", "aria-hidden": "true" }, "\u22ee\u22ee"), ...label(t), h("span", { class: "grow" }),
      button(icon("up"), () => move(-1), { class: `xs ghost ${i ? "" : "disabled"}`, title: "Sposta su" }), button(icon("down"), () => move(1), { class: `xs ghost ${i < items.length - 1 ? "" : "disabled"}`, title: "Sposta giù" }),
      button(icon("x"), () => drop(t), { class: "xs ghost", title: "Nascondi" }));
    el.addEventListener("dragstart", (e) => { e.dataTransfer!.setData("text/openprod-row", t); el.classList.add("moving"); });
    el.addEventListener("dragend", () => el.classList.remove("moving"));
    el.addEventListener("dragover", (e) => { if (e.dataTransfer!.types.includes("text/openprod-row")) { e.preventDefault(); el.classList.add("drop-above"); } });
    el.addEventListener("dragleave", () => el.classList.remove("drop-above"));
    el.addEventListener("drop", (e) => { e.preventDefault(); const k = e.dataTransfer!.getData("text/openprod-row") as T; if (k === t || !items.includes(k)) return; const n = items.filter((x) => x !== k); n.splice(n.indexOf(t), 0, k); done(n); });
    return el;
  };
  return h("ul", { class: "sorter" }, ...items.map(row));
}

const pick = <T extends string>(label: string, value: T, opts: [T, string][], set: (v: T) => void) => h("div", { class: "opt" }, h("span", null, label), h("div", { class: "seg" }, ...opts.map(([v, l]) => button(l, () => set(v), { class: `sm ${v === value ? "on" : ""}` }))));

export function customizePanel(close: () => void, look: () => void): HTMLElement {
  const put = (l: Partial<Layout>) => { setLayout(l); app.render(); };
  const own = savedWorkspaces();
  const body: Record<Tab, () => Node[]> = {
    workspace: () => [
      h("p", { class: "muted" }, "Scegli una disposizione di partenza, poi modifica ciò che vuoi. Resta su questo dispositivo."),
      h("div", { class: "ws-cards" }, ...WORKSPACES.map((w) => h("button", { class: `ws-card ${layout.name === w.name ? "on" : ""}`, onclick: () => useWorkspace(w.name) }, sketch(w), h("strong", null, w.name), h("span", null, w.about))),
        ...own.map((w) => h("div", { class: `ws-card mine ${layout.name === w.name ? "on" : ""}` }, h("button", { onclick: () => useWorkspace(w.name) }, sketch(w), h("strong", null, w.name), h("span", null, "Le tue")), button(icon("x"), () => { dropWorkspace(w.name); app.render(); }, { class: "xs ghost", title: `Elimina ${w.name}` })))),
      h("div", { class: "cz-cols" },
        h("section", null, h("h3", null, "Schede"),
          sortable(layout.views, (v) => [icon(VIEW_INFO[v].icon), h("span", null, VIEW_INFO[v].label)], (views) => put({ views }), (v) => { if (layout.views.length > 1) put({ views: layout.views.filter((x) => x !== v) }); else toast("Lascia almeno una scheda"); }),
          h("div", { class: "row" }, ...ALL_VIEWS.filter((v) => !layout.views.includes(v)).map((v: View) => button(h("span", null, icon("plus"), VIEW_INFO[v].label), () => put({ views: [...layout.views, v] }), { class: "sm" })))),
        h("section", null, h("h3", null, "Pannelli"),
          pick("Posizione schede", layout.nav, [["side", "Di lato"], ["top", "In alto"]], (nav) => put({ nav })),
          pick("Nomi sotto le icone", layout.labels ? "y" : "n", [["y", "Mostra"], ["n", "Nascondi"]], (v) => put({ labels: v === "y" })),
          pick("L'editor si apre", layout.dock, [["bottom", "Sotto"], ["right", "A destra"]], (dock) => put({ dock })),
          pick("Libreria suoni", layout.sounds, [["left", "Sinistra"], ["right", "Destra"]], (sounds) => put({ sounds })),
          pick("Tracce timeline", layout.lanes, [["small", "Piccole"], ["medium", "Medie"], ["large", "Grandi"]], (lanes) => put({ lanes })),
          pick("Aiuto in basso", layout.hints ? "y" : "n", [["y", "Mostra"], ["n", "Nascondi"]], (v) => put({ hints: v === "y" })))),
      h("div", { class: "row gap" },
        button("Salva come area di lavoro", () => ask("Nome dell'area di lavoro", WORKSPACES.some((w) => w.name === layout.name) ? "La mia area di lavoro" : layout.name, (v) => { if (WORKSPACES.some((w) => w.name === v)) { toast("Nome già usato da un'area predefinita", "error"); return; } keepWorkspace(v); app.render(); }), { class: "sm primary" }),
        button("Esporta", () => download(`${layout.name.toLowerCase().replace(/\W+/g, "-")}.openprod-workspace.json`, JSON.stringify({ layout, shortcuts: Object.fromEntries(allActions().filter((a) => isCustom(a.id)).map((a) => [a.id, keyOf(a.id)])), theme: theme() }, null, 2), "application/json"), { class: "sm", tip: "Disposizione, scorciatoie e colori in un file, per un altro computer" }),
        button("Importa", async () => {
          const [f] = await pickFile(".json,application/json");
          if (!f) return;
          try {
            const j = JSON.parse(await f.text());
            if (!j.layout) throw 0;
            Object.assign(layout, cleanLayout(j.layout)); keepWorkspace(layout.name);
            for (const [k, v] of Object.entries(j.shortcuts ?? {})) if (action(k) && typeof v === "string") setKey(k, v);
            if (j.theme) applyTheme(sanitize(j.theme));
            app.render();
          } catch { toast("Il file non è un'area di lavoro", "error"); }
        }, { class: "sm" })),
    ],
    bar: () => {
      const rest = allActions().filter((a) => a.icon && !layout.tools.includes(a.id) && a.group !== "Go to");
      return [
        h("p", { class: "muted" }, "Scegli i pulsanti in alto a destra. Riproduci, ferma, registra e loop ci sono sempre."),
        h("div", { class: "cz-cols" },
          h("section", null, h("h3", null, "Nella barra"), sortable(layout.tools.filter((t) => action(t)), (id) => { const a = action(id)!; return [icon(a.icon ?? "right"), h("span", null, a.label)]; }, (tools) => put({ tools }), (t) => put({ tools: layout.tools.filter((x) => x !== t) }))),
          h("section", null, h("h3", null, "Aggiungi un pulsante"), h("div", { class: "tool-pick" }, ...rest.map((a) => button(h("span", null, icon(a.icon!), a.label), () => put({ tools: [...layout.tools, a.id] }), { class: "sm" }))))),
      ];
    },
    keys: () => {
      const list = h("div", { class: "key-list" });
      const fill = (q = "") => {
        const groups = new Map<string, Node[]>();
        for (const a of allActions()) {
          if (q && match(q, `${a.label} ${a.group} ${showKey(keyOf(a.id))}`) < 0) continue;
          const k = keyOf(a.id), b = button(k ? showKey(k) : "Imposta tasto", () => {
            b.textContent = "Premi i tasti...";
            b.classList.add("on");
            const grab = (e: KeyboardEvent) => {
              e.preventDefault(); e.stopPropagation();
              const c = comboOf(e);
              if (!c) return;
              document.removeEventListener("keydown", grab, true);
              if (c !== "escape") {
                const was = allActions().find((x) => x.id !== a.id && keyOf(x.id) === c);
                setKey(a.id, c === "delete" && k ? "" : c);
                if (was) toast(`${showKey(c)} era di ${was.label}, che ora non ha tasti.`);
              }
              fill(search.value);
            };
            document.addEventListener("keydown", grab, true);
          }, { class: `xs key ${k ? "" : "ghost"}`, title: `Cambia tasto per ${a.label}` });
          const row = h("div", { class: "key-row" }, h("span", null, a.label), isCustom(a.id) ? button("Ripristina", () => { setKey(a.id, null); fill(search.value); }, { class: "xs ghost" }) : null, b);
          (groups.get(a.group) ?? groups.set(a.group, []).get(a.group)!).push(row);
        }
        list.replaceChildren(...[...groups].map(([g, r]) => h("section", null, h("h3", null, g), ...r)));
      };
      const search = h("input", { type: "search", placeholder: "Cerca un comando", "aria-label": "Cerca un comando", oninput: () => fill(search.value) });
      fill();
      return [h("div", { class: "row gap" }, search, h("span", { class: "muted grow" }, "Clicca un tasto e premi quello nuovo. Canc lo rimuove. I tasti da A a ; suonano note, meglio non usarli."), button("Ripristina tutto", () => { resetKeys(); fill(search.value); }, { class: "sm ghost" })), list];
    },
    look: () => [
      h("div", { class: "th-presets big" }, ...PRESETS.filter((p) => (p.group ?? "OpenProd") === "OpenProd").map((p) => h("button", { class: `th-preset ${p.name === theme().name ? "on" : ""}`, title: p.name, onclick: () => { applyTheme(structuredClone(p)); app.render(); } },
        h("span", { class: "th-sw", style: `background:${p.colors.bg1};border-color:${p.colors.line2}` }, h("i", { style: `background:${p.colors.bg3}` }), h("i", { style: `background:${p.colors.accent}` }), h("i", { style: `background:${p.colors.deckB}` })), h("span", null, p.name)))),
      h("div", { class: "row gap" }, button("Temi, colori, dimensioni e accessibilità", look, { class: "primary" }), h("span", { class: "muted" }, `${PRESETS.length} temi. Puoi cambiare colori, testo, angoli e spaziature.`))],
  };
  const tabs: [Tab, string][] = [["workspace", "Area di lavoro"], ["bar", "Barra in alto"], ["keys", "Scorciatoie"], ["look", "Aspetto"]];
  return h("div", { class: "modal", onclick: (e: Event) => { if (e.target === e.currentTarget) close(); } },
    h("div", { class: "sheet wide customize", role: "dialog", "aria-label": "Personalizza" },
      h("header", null, h("h2", null, "Personalizza"), h("div", { class: "seg", role: "tablist" }, ...tabs.map(([t, l]) => h("button", { class: `btn sm ${t === tab ? "on" : ""}`, role: "tab", "aria-selected": String(t === tab), onclick: () => { tab = t; app.render(); } }, l))), button(icon("x"), close, { class: "ghost", title: "Chiudi" })),
      h("div", { class: "cz-body" }, ...body[tab]())));
}
