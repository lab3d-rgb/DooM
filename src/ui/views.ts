import type { View } from "./app.ts";
import type { IconName } from "./dom.ts";

export const VIEW_INFO: Record<View, { label: string; icon: IconName; group: string; about: string }> = {
  arrange: { label: "Arrangiamento", icon: "arrange", group: "Crea", about: "La timeline: registra, posiziona e modifica le clip dall'inizio alla fine" },
  session: { label: "Sessione", icon: "grid", group: "Crea", about: "La griglia delle clip: lancia i loop e prova le idee" },
  sound: { label: "Sound design", icon: "synth", group: "Crea", about: "Crea un suono con il synth o il campionatore" },
  code: { label: "Codice", icon: "code", group: "Crea", about: "Scrivi pattern sotto forma di codice" },
  mix: { label: "Mixer", icon: "mixer", group: "Rifinisci", about: "Bilancia tracce, effetti e mandate" },
  master: { label: "Master", icon: "master", group: "Rifinisci", about: "Dai al brano finito volume e uniformità" },
  dj: { label: "DJ", icon: "disc", group: "Suona", about: "Mixa brani finiti su due o quattro deck" },
};
