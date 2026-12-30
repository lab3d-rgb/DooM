import { saveGenerated } from "./browser.ts";
import { Engine } from "../core/engine.ts";
import type { Project } from "../core/project.ts";
import { generate, genres, validRecipe, type Recipe, type Form } from "../songs/generate.ts";
import { encodeWav } from "../io/wav.ts";
import { app } from "./app.ts";
import { h, button, select, download } from "./dom.ts";

const bankKey="openprod-recipes-v1";
const keys=["C","C#","D","Eb","E","F","F#","G","Ab","A","Bb","B"];

// Render a second cycle so the first beat carries the previous cycle's tails.
async function loopBuffer(project:Project, part:string){
  const hit=part.endsWith(" hit");
  const sr=app.ctx.sampleRate, beats=16, seconds=hit?1:beats*60/project.bpm;
  const samples=Math.round(sr*seconds), start=Math.round(sr*((hit?0:seconds)+.112));
  const ctx=new OfflineAudioContext(2,start+samples,sr);
  await ctx.audioWorklet.addModule("./fx-processor.js");
  const engine=new Engine(ctx);
  const p=structuredClone(project);
  if(part!=="Full mix")p.tracks=p.tracks.filter(t=>t.name===part.replace(/ hit$/,""));
  for(const t of p.tracks){
    const clip=t.slots[project.scenes.length===1?0:2];
    if(hit && clip){
      const first=clip.notes[0];
      clip.notes=[{...first,t:0}];
    }
    t.lane=clip?[{start:0,len:beats*2,clip:clip.id}]:[];
  }
  engine.load(p);
  engine.mode="arrange";
  engine.startTime=.1;
  engine.playing=true;
  engine.scheduleSpan(0,hit?1:beats*2);
  const raw=await ctx.startRendering();
  const out=app.ctx.createBuffer(2,samples,sr);
  for(let ch=0;ch<2;ch++){
    const data=out.getChannelData(ch);
    data.set(raw.getChannelData(ch).subarray(start));
    const edge=Math.round(.002*sr);
    for(let i=0;i<edge;i++){
      data[i]*=i/edge;
      data[samples-1-i]*=i/edge;
    }
  }
  return out;
}

export function generator(create:(p:Project,form:Form)=>void){
  const dialog=h("dialog",{class:"song-dialog generator","aria-label":"Genera musica"});
  const status=h("p",{role:"status"});
  const label=(s:string,el:HTMLElement)=>{el.setAttribute("aria-label",s);return h("label",null,s,el);};
  const number=(min:number,max:number)=>h("input",{type:"number",step:1,min,max,required:true});
  const IT:Record<string,string>={"Full mix":"Mix completo","Pulse hit":"Colpo Pulse","Shuffle hit":"Colpo Shuffle","Bass hit":"Colpo Bass","Chords hit":"Colpo Chords","Hook hit":"Colpo Hook",Major:"Maggiore",Minor:"Minore",Dorian:"Dorica",Backbeat:"Backbeat","Half time":"Half time",Soft:"Morbido",Bright:"Brillante",Dark:"Scuro"};
    const choose=(list:string[])=>select(list[0],list.map(s=>[s,IT[s]??s]),()=>{});
  const form=select<Form>("Loop",[["Loop","Loop · 4 battute"],["Beat","Beat · 4 battute"],["Song","Brano · 32 battute"]],()=>{});
  const part=choose(["Full mix","Pulse","Shuffle","Bass","Chords","Hook","Pulse hit","Shuffle hit","Bass hit","Chords hit","Hook hit"]);
  function syncParts(){
    for(const item of part.options)item.disabled=form.value==="Beat" && !["Full mix","Pulse","Shuffle","Pulse hit","Shuffle hit"].includes(item.value);
    if(part.selectedOptions[0]?.disabled)part.value="Full mix";
    if(!source)listen.textContent=part.value.endsWith(" hit")?"Ascolta colpo":"Ascolta loop";
  }
  form.onchange=syncParts;
  const bpm=number(60,200),swing=number(0,60),density=number(0,100),seed=number(0,999999);
  const key=choose(keys), scale=choose(["Major","Minor","Dorian"]),snare=choose(["Backbeat","Half time"]),color=choose(["Soft","Bright","Dark"]);
  const name=h("input",{placeholder:"Il mio groove",maxLength:40});
  const hits=Array.from({length:16},(_,i)=>{
    const b=button(String(i+1),()=>{b.setAttribute("aria-pressed",String(b.getAttribute("aria-pressed")!=="true"));invalidate();});
    b.setAttribute("aria-label","Kick "+(i+1));
    return b;
  });
  const read=():Recipe=>({bpm:bpm.valueAsNumber,key:keys.indexOf(key.value),swing:swing.valueAsNumber,density:density.valueAsNumber,
    scale:scale.value as Recipe["scale"],snare:snare.value as Recipe["snare"],color:color.value as Recipe["color"],
    kick:hits.map(b=>b.getAttribute("aria-pressed")==="true"?"x":".").join("")});
  const custom=new Map<string,Recipe>();
  try{
    for(const [k,r] of JSON.parse(localStorage.getItem(bankKey)??"[]"))if(typeof k==="string" && validRecipe(r)) custom.set(k,r);
  }catch{status.textContent="Impossibile leggere i generi salvati.";}
  const genre=choose(Object.keys(genres));
  for(const k of custom.keys())genre.append(h("option",{value:k},k));
  function setRecipe(r:Recipe){
    bpm.value=String(r.bpm);swing.value=String(r.swing);density.value=String(r.density);
    key.value=keys[r.key];scale.value=r.scale;color.value=r.color;snare.value=r.snare;
    hits.forEach((b,i)=>b.setAttribute("aria-pressed",String(r.kick[i]==="x")));
    name.value=custom.has(genre.value)?genre.value:"";
  }
  function preset(){setRecipe(custom.get(genre.value)??(Object.hasOwn(genres,genre.value)?genres[genre.value]:app.project.generator!.recipe));}
  genre.onchange=preset;
  preset();
  let gain:GainNode|undefined,source:AudioBufferSourceNode|undefined, revision=0, cached:AudioBuffer|undefined;
  function stop(){
    if(source && gain){
      const now=app.ctx.currentTime;
      gain.gain.setTargetAtTime(0,now,.003);
      source.stop(now+.025);source=undefined;
    }
    listen.textContent=part.value.endsWith(" hit")?"Ascolta colpo":"Ascolta loop";
  }
  function invalidate(){revision++;stop();cached=undefined;status.textContent="";}
  dialog.oninput=invalidate;
  function shuffle(){seed.value=String(((seed.valueAsNumber||0)+1+Math.floor(Math.random()*999999))%1000000);invalidate();}
  const listen=button("Ascolta loop",()=>{if(source)stop();else void render("play");});
  shuffle();
  const saved=app.project.generator;
  if(saved){
    if(![...genre.options].some(o=>o.value===saved.name))genre.append(h("option",{value:saved.name},saved.name));
    genre.value=saved.name;
    setRecipe(saved.recipe);
    seed.value=String(saved.seed);form.value=saved.form;syncParts();
  }
  function run(){
    if(!validRecipe(read()))throw Error("Usa 60-200 BPM, swing 0-60, densità 0-100 e almeno un colpo di cassa.");
    return generate(read(),form.value as Form,seed.valueAsNumber,name.value.trim()||genre.value);
  }
  const save=button("Scarica WAV",()=>void render("download"));
  const library=button("Salva nei campioni",()=>void render("library"));
  async function render(action:"play"|"download"|"library"){
    const rev=revision;
    listen.disabled=save.disabled=library.disabled=true;
    try{
      const p=run();
      const hit=part.value.endsWith(" hit");
      status.textContent="Elaboro…";
      if(action==="play")await app.ctx.resume();
      const buf=cached??await loopBuffer(p,part.value);
      if(rev!==revision||!dialog.open)return;
      cached=buf;
      if(action!=="play"){
        const wav=encodeWav([buf.getChannelData(0),buf.getChannelData(1)],buf.sampleRate);
        const title=[part.value==="Full mix"?(form.value==="Song"?"Tema":form.value):part.value,p.bpm+" BPM",p.name].join(" ");
        if(action==="library"){
          try{
            await saveGenerated(title,new Blob([wav.slice()],{type:"audio/wav"}));
            if(rev===revision)status.textContent="Salvato in Campioni → Generated.";
          }catch{if(rev===revision)status.textContent="Impossibile salvare. Controlla lo spazio disponibile o scarica il WAV.";}
          return;
        }
        download(title.replace(/[^a-zA-Z0-9 _-]/g,"_")+".wav",wav,"audio/wav");
      }else{
        source=app.ctx.createBufferSource();source.buffer=buf;source.loop=!hit;
        const current=source;
        source.onended=()=>{if(source===current){source=undefined;listen.textContent="Ascolta colpo";}};
        gain=app.ctx.createGain();
        gain.gain.value=0;
        gain.gain.setTargetAtTime(1,app.ctx.currentTime,.003);
        source.connect(gain).connect(app.ctx.destination);source.start();listen.textContent="Ferma anteprima";
      }
      status.textContent=(hit?"Colpo singolo · ":"4 battute · ")+buf.duration.toFixed(2)+" s · "+p.bpm+" BPM";
    }catch(e){status.textContent=e instanceof Error?e.message:"Impossibile elaborare.";}
    finally{listen.disabled=save.disabled=library.disabled=false;}
  }
  const store=button("Salva genere",()=>{
    const k=name.value.trim(),r=read();
    if(!k || Object.hasOwn(genres,k) || custom.has(k)){status.textContent="Scegli un nuovo nome per il genere.";return;}
    if(!validRecipe(r)){status.textContent="Controlla le impostazioni e seleziona un colpo di cassa.";return;}
    try{localStorage.setItem(bankKey,JSON.stringify([...custom,[k,r]]));}
    catch{status.textContent="Impossibile salvare il genere su questo dispositivo.";return;}
    custom.set(k,r);genre.append(h("option",{value:k},k));genre.value=k;status.textContent="Salvato su questo dispositivo.";
  });
  dialog.append(h("div",{class:"song-line"},h("h2",null,"Genera musica"),button("Chiudi",()=>dialog.close())),
    h("div",{class:"recipe"},label("Crea",form),label("Genere",genre),label("BPM",bpm),label("Tonalità",key),
      label("Scala",scale),label("Timbro",color),label("Swing %",swing),label("Densità %",density),label("Snare",snare),
      label("Seme",seed),label("Anteprima / WAV",part),button("Casuale",shuffle)),
    h("h3",null,"Pattern di cassa · una battuta"),h("div",{class:"kick-map"},hits),
    h("div",{class:"song-line"},label("Nome del genere personalizzato",name),store),
    h("p",null,"Scegli quattro battute o il primo colpo di una parte. I brani usano il tema."),
    h("div",{class:"song-line"},listen,save,library),status,
    button("Crea nuovo progetto",()=>{
      try {const p=run();stop();create(p,form.value as Form);dialog.close();}
      catch(e){status.textContent=e instanceof Error?e.message:"Impossibile salvare.";}
    },{class:"primary"}));
  dialog.onclose=()=>{invalidate();dialog.remove();};
  document.body.append(dialog);dialog.showModal();
}
