import React,{useEffect,useState} from 'react';
import {History} from 'lucide-react';
import {BUTTON_SECONDARY} from '../constants';
import {listProjectHistory,type ProjectRevision} from '../src/services/projectControlService';

type Props={key?:string;owner:string;obra:string;revision:number;disabled:boolean;restore:(revision:number)=>void};
export function ProjectHistory({owner,obra,revision,disabled,restore}:Props){
  const [open,setOpen]=useState(false);
  const [items,setItems]=useState<ProjectRevision[]>([]);
  const [cursor,setCursor]=useState(revision);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    if(!open)return;
    let active=true;
    setLoading(true);setError(false);
    listProjectHistory(owner,obra,cursor).then(page=>{
      if(active)setItems(prev=>[...prev.filter(x=>x.revision>=cursor),...page]);
    }).catch(()=>{if(active)setError(true)}).finally(()=>{if(active)setLoading(false)});
    return ()=>{active=false};
  },[open,owner,obra,cursor,retry]);
  if(revision<2)return null;
  return <div className="mt-3">
    <button className={BUTTON_SECONDARY} aria-expanded={open} onClick={()=>setOpen(!open)}>
      <History size={16}/> Historial de versiones
    </button>
    {open&&<div className="mt-2 text-sm space-y-2">
      <p>Recuperar una versión crea una nueva revisión. El historial se conserva.</p>
      <div className="max-h-64 overflow-auto divide-y dark:divide-slate-700">
        {items.map(item=><div key={item.revision} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span>Revisión {item.revision} · {new Date(item.updated_at).toLocaleString('es-ES',{timeZone:'Europe/Madrid'})}</span>
          <button className={BUTTON_SECONDARY} disabled={disabled} onClick={()=>restore(item.revision)}>Recuperar</button>
        </div>)}
      </div>
      {loading?<p>Consultando versiones…</p>:error?<button className={BUTTON_SECONDARY} onClick={()=>setRetry(n=>n+1)}>Reintentar historial</button>
      :items.length>0&&items.at(-1)!.revision>1?<button className={BUTTON_SECONDARY} onClick={()=>setCursor(items.at(-1)!.revision)}>Ver anteriores</button>:null}
    </div>}
  </div>;
}
