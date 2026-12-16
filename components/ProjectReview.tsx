import {detectPanel} from '../src/lib/project/contour';
import React,{useEffect,useRef,useState} from 'react';
import {BUTTON_SECONDARY} from '../constants';
import {compareDocuments,measured,type Point} from '../src/lib/project/compare';
import type {Project,Part,Source} from '../src/lib/project/domain';

type Props={key?:string;project:Project;read:(s:Source)=>Promise<Blob>;analyse:(s:Source)=>void;update:(id:string,fields:Partial<Part>)=>void};
const input='rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-900 p-2 w-full min-w-0';
export function ProjectReview({project,read,analyse,update}:Props){
 const pdfs=project.sources.filter(s=>/\.pdf$/i.test(s.name));
 const comparisons=compareDocuments(project);
 const [selected,select]=useState('');
 const source=pdfs.find(s=>s.id===selected)||pdfs[0];
 const matches=comparisons.filter(x=>x.state==='match');
 const evidence=source?.evidence||[];
 const quantities=new Set(comparisons.filter(x=>x.planQuantity).map(x=>x.partId));
 const untested=project.parts.filter(p=>!quantities.has(p.id)&&p.planQuantity===null);
 if(!source)return null;
 return <div className="space-y-3 my-4 text-sm">
 <label className="block font-semibold">PDF original<select className={input} value={source.id} onChange={e=>select(e.target.value)}>{pdfs.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
 <button className={BUTTON_SECONDARY} onClick={()=>analyse(source)}>Reanalizar memoria y planos</button>
 <p>El análisis conserva las partidas, las contrataciones y las mediciones manuales. Guarda los cambios para conservar la revisión.</p>
 <div className="rounded-xl bg-slate-100 dark:bg-slate-800 p-3 space-y-2">
 <strong>Comparación del proyecto</strong>
 <p>{quantities.size} partidas con cantidad de plano detectada · {untested.length} pendientes de cotejo cuantitativo.</p>
 <details><summary className="cursor-pointer">Sin cantidad comparable ({untested.length})</summary>{untested.map(p=><p key={p.id}>{p.ordinal||p.code} · {p.name.slice(0,90)}</p>)}</details>
 <details><summary className="cursor-pointer">Coincidencias documentales ({matches.length})</summary>{matches.map((m,i)=><p key={i} className="py-2">{m.detail} · {m.source}</p>)}</details>
 <details><summary className="cursor-pointer">Extractos del PDF seleccionado ({evidence.length})</summary>{evidence.map((e,i)=><p key={i} className="py-2 break-words"><b>{e.origin} {e.sheet} · p. {e.page}</b> {e.text}</p>)}</details>
 </div>
 <PlanTool key={source.id} source={source} read={read} project={project} update={update}/>
 </div>;
}

function PlanTool({source,read,project,update}:Omit<Props,'analyse'>&{source:Source}){
 const options=project.parts.filter(p=>/^(m|ml|m²|m2)$/i.test(p.unit));
 const [id,choose]=useState('');
 const part=options.find(p=>p.id===id);
 const [page,setPage]=useState(source.evidence?.find(x=>x.origin==='Plano')?.page||1);
 const [known,setKnown]=useState('');
 const [copies,setCopies]=useState(1);
 const [points,setPoints]=useState<Point[]>([]);
 const [width,setWidth]=useState(1);
 const [auto,setAuto]=useState(false);
 const [estimated,setEstimated]=useState(false);
 const [whole,setWhole]=useState(false);
 useEffect(()=>setWhole(false),[known,points,copies,id,page]);
 const [zoom,setZoom]=useState(100);
 const [status,setStatus]=useState('');
 const canvas=useRef<HTMLCanvasElement>(null);
 const version=useRef(0);
 useEffect(()=>()=>{version.current++},[]);
 const [loaded,setLoaded]=useState(0);
 const render=async()=>{
   const job=++version.current;
   setLoaded(0);setStatus('Leyendo plano…');
   let task:any;
   try{
     const {setupPdfJs}=await import('../src/lib/clientDocumentText');
     const pdfjs=await setupPdfJs();
     const file=await read(source);
     task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer())});
     const doc=await task.promise;
     if(!Number.isInteger(page)||page<1||page>doc.numPages)throw Error('Indica una página entre 1 y '+doc.numPages);
     const sheet=await doc.getPage(page);
     const base=sheet.getViewport({scale:1});
     const view=sheet.getViewport({scale:2600/Math.max(base.width,base.height)});
     if(job!==version.current||!canvas.current)return;
     const c=canvas.current;
     c.width=Math.round(view.width);c.height=Math.round(view.height);
     await sheet.render({canvas:c,canvasContext:c.getContext('2d'),viewport:view}).promise;
     if(job!==version.current)return;
     setWidth(c.width);setLoaded(page);setStatus('');
   }catch(e:any){if(job===version.current)setStatus(e.message||'No se pudo leer el plano.');}
   finally{await task?.destroy();}
 };
 const trace={estimated,sourceId:source.id,page,points,known:Number(known.replace(',','.')),copies,area:/[²2]/.test(part?.unit||'')};
 const value=measured(trace);
 const active=loaded===page&&page>0;
 if(!options.length)return null;
 return <details className="border rounded-xl p-3 space-y-3">
 <summary className="font-semibold cursor-pointer">Medir longitud o superficie sobre el plano</summary>
 <p>Selecciona una partida y abre la página del PDF. Marca primero los dos extremos de una cota conocida. Después señala los vértices en orden, sin cruzar lados. La superficie se cierra automáticamente. Usa copias solo para zonas idénticas.</p>
 <label className="block">Partida<select className={input} value={id} onChange={e=>{
   const x=options.find(p=>p.id===e.target.value);
   setAuto(false);choose(e.target.value);const saved=x?.trace?.sourceId===source.id?x.trace:null;
   setEstimated(!!saved?.estimated);setPoints(saved?.points||[]);setKnown(saved?String(saved.known):'');setCopies(saved?.copies||1);
   if(saved)setPage(saved.page);
 }}><option value="">Selecciona partida</option>{options.map(x=><option key={x.id} value={x.id}>{x.ordinal||x.code} · {x.name.slice(0,65)} ({x.unit})</option>)}</select></label>
 <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
 <label>Página PDF<input className={input} type="number" min={1} value={page||''} onChange={e=>{version.current++;setLoaded(0);setStatus('');setEstimated(false);setPage(+e.target.value);setPoints([]);setKnown('');setCopies(1)}}/></label>
 <label>Cota real (m)<input inputMode="decimal" className={input} value={known} onChange={e=>setKnown(e.target.value)}/></label>
 <label>Copias<input className={input} type="number" min={1} value={copies||''} onChange={e=>setCopies(+e.target.value)}/></label>
 <button className={BUTTON_SECONDARY} disabled={!part||!page||status==='Leyendo plano…'} onClick={render}>Abrir plano</button></div>
 <p role="status">{status}</p>
 <div hidden={!active}>
 {trace.area&&<label className="block my-2"><input type="checkbox" checked={auto} onChange={e=>setAuto(e.target.checked)}/> Detectar paño rectangular. Tras calibrar, toca el interior de un recinto cerrado de fondo claro y líneas oscuras. Revisa el perímetro rojo antes de aplicar la estimación.</label>}
 <label>Ampliación {zoom}% <input type="range" min="100" max="600" step="25" value={zoom} onChange={e=>setZoom(+e.target.value)}/></label>
 <p>{points.length<2?'Calibración en azul · punto '+(points.length+1):'Trazado en rojo · '+(points.length-2)+' vértices'}</p>
 <div className="overflow-auto max-h-[60vh] border"><div className="relative" style={{width:zoom+'%'}}>
 <canvas className="w-full block" ref={canvas}/>
 <svg className="absolute inset-0 w-full h-full cursor-crosshair" viewBox={'0 0 '+width+' '+(canvas.current?.height||1)} onClick={e=>{
   const box=e.currentTarget.getBoundingClientRect();
   const pt:Point=[(e.clientX-box.left)/box.width,(e.clientY-box.top)/box.width];
   if(auto&&trace.area&&points.length>=2&&canvas.current){
     const c=canvas.current;
     const panel=detectPanel(c.getContext('2d')!.getImageData(0,0,c.width,c.height),pt);
     setStatus(panel?'Contorno estimado. Verifica los cuatro lados.':'Sin rectángulo cerrado fiable. Desactiva la detección y marca los vértices.');
     setEstimated(!!panel);setPoints([...points.slice(0,2),...(panel||[])]);
   }else setPoints(prev=>[...prev,pt]);
 }}>
 {[points.slice(0,2),points.slice(2)].map((ps,i)=>{
   const coords=ps.map(([x,y])=>[x*width,y*width].join(',')).join(' ');
   return <g key={i} stroke={i?'#be123c':'#0369a1'} strokeWidth={4} fill="none">
   {i&&trace.area?<polygon points={coords} fill="#be123c22"/>:<polyline points={coords}/>}
   {ps.map(([x,y],j)=><circle key={j} cx={x*width} cy={y*width} r={6} fill="white"/>)}</g>
 })}</svg></div></div>
 <div className="flex flex-wrap gap-2 my-2"><button className={BUTTON_SECONDARY} onClick={()=>setPoints(points.slice(0,-1))}>Deshacer punto</button><button className={BUTTON_SECONDARY} onClick={()=>{setEstimated(false);setPoints([]);setStatus('')}}>Reiniciar trazado</button></div>
 {part&&value!==null&&<><p className="font-semibold">Plano {value.toLocaleString('es-ES')} {part.unit} (estimación) · Presupuesto {part.quantity.toLocaleString('es-ES')} {part.unit}</p>
 <label className="block my-2"><input type="checkbox" checked={whole} onChange={e=>setWhole(e.target.checked)}/> He comprobado la cota, el trazado y que se incluye la partida completa.</label>
 {whole&&<p>Diferencia estimada {(value-part.quantity).toLocaleString('es-ES',{maximumFractionDigits:2})} {part.unit}</p>}
 <button className={BUTTON_SECONDARY} disabled={!whole} onClick={()=>{
   if(part.planQuantity!==null&&!window.confirm('¿Sustituir la medición de plano de esta partida?'))return;
   update(part.id,{trace,planQuantity:value,planReference:source.name+(estimated?' · Contorno estimado':' · Trazado calibrado')+' · p. '+page+' · Cota '+trace.known+' m · '+copies+' copias'});
 }}>Aplicar medición a la partida</button></>}
 </div></details>;
}
