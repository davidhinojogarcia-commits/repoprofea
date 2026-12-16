import React,{useEffect,useMemo,useState} from 'react';
import {HardHat,RefreshCw} from 'lucide-react';
import type {Person} from '../types';
import {money} from '../src/lib/project/domain';
import {laborOverview,laborPeriod,workKey,type LaborBudget} from '../src/lib/project/laborOverview';
import {loadLaborBudgets} from '../src/services/projectControlService';

type Props={key?:string;owner:string;people:Person[];works:string[];selected:string[];mode:string;start:string;end:string};
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Madrid'});
const date=(v:string)=>v.split('-').reverse().join('/');
const pct=(value:number)=>value.toLocaleString('es-ES',{maximumFractionDigits:1})+' %';
const warning='text-amber-800 dark:text-amber-300';
const over='text-red-700 dark:text-red-300';

export function LaborBudgetChart({owner,people,works,selected,mode,start,end}:Props){
  const [rows,setRows]=useState<LaborBudget[]|null>(null);
  const [failed,setFailed]=useState(false);
  const [revision,retry]=useState(0);
  const [day,setDay]=useState(today);
  useEffect(()=>{
    const refresh=()=>retry(n=>n+1);
    window.addEventListener('profea:project-saved',refresh);
    const update=()=>setDay(today());
    const timer=setInterval(update,60000);
    window.addEventListener('focus',update);
    return ()=>{window.removeEventListener('profea:project-saved',refresh);clearInterval(timer);window.removeEventListener('focus',update)};
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    setRows(null);setFailed(false);
    loadLaborBudgets(owner,controller.signal).then(result=>{
      if(!controller.signal.aborted)setRows(result);
    }).catch(()=>{if(!controller.signal.aborted)setFailed(true)});
    return ()=>controller.abort();
  },[owner,revision]);
  const period=useMemo(()=>laborPeriod(mode,start,end,day),[mode,start,end,day]);
  const data=useMemo(()=>{
    if(!rows||period.invalid)return [];
    const budgets=new Map<string,LaborBudget>(rows.map(r=>[workKey(r.obra),r] as const));
    const groups=new Map<string,Person[]>();
    for(const person of people){
      const k=workKey(person.obra||'');
      if(!groups.has(k))groups.set(k,[]);
      groups.get(k)!.push(person);
    }
    const keys=new Set(selected.map(workKey));
    return works.filter(w=>keys.has('todas')||keys.has(workKey(w))).map(name=>{
      const key=workKey(name),row=budgets.get(key);
      const summary=row?laborOverview(row,groups.get(key)||[],owner,period):null;
      return {name,budget:summary?.budget??null,totals:summary?.totals??null};
    }).sort((a,b)=>Number(b.budget!==null)-Number(a.budget!==null));
  },[rows,period,people,works,selected,owner]);

  return <section aria-label="Mano de obra por obra" className="min-w-0 bg-white dark:bg-slate-900 p-4 sm:p-6 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-800">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-sm font-bold uppercase tracking-wider flex items-center gap-2 text-slate-800 dark:text-slate-100"><HardHat className="w-5 h-5 shrink-0 text-brand-primary dark:text-blue-400"/>Mano de obra por obra</h3>
      <button type="button" className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Actualizar presupuestos" title="Actualizar presupuestos" onClick={()=>retry(n=>n+1)}><RefreshCw className="w-4 h-4"/></button>
    </div>
    <p className="text-xs text-slate-600 dark:text-slate-300">Coste estimado de contratos confirmados a {date(period.until)}</p>
    <div className="flex flex-wrap gap-x-4 gap-y-1 py-3 text-xs font-medium text-slate-700 dark:text-slate-200">
      {['Gastado','Contratado pendiente','Disponible'].map((label,i)=><span key={label} className="flex items-center gap-1.5"><span className={'rounded-sm w-3 h-3 '+['bg-blue-700 dark:bg-blue-500','bg-teal-500 dark:bg-teal-400','bg-slate-200 dark:bg-slate-700'][i]}/>{label}</span>)}
    </div>
    <div aria-live="polite" className="text-xs text-slate-600 dark:text-slate-300 border-t border-slate-200 dark:border-slate-700">
      {failed?<p className="py-5">No se han podido cargar los presupuestos. Pulsa Actualizar presupuestos para reintentar.</p>
      :!rows?<p className="py-5">Consultando presupuestos…</p>
      :period.invalid?<p className="py-5">El periodo comienza después de la fecha de corte.</p>
      :!data.length?<p className="py-5">Sin obras seleccionadas.</p>
      :<div className="max-h-96 overflow-y-auto custom-scrollbar pr-1 divide-y divide-slate-100 dark:divide-slate-800">
        {data.map(({name,budget,totals})=>{
          const spent=totals?.spent??0, committed=totals?.committed??0;
          const available=budget===null?null:budget-committed;
          const excess=available!==null&&available<0;
          const scale=Math.max(budget??0,committed,1);
          const partial=!!totals?.missing;
          const pendingOnly=totals&&!totals.confirmed&&(partial||totals.pending>0);
          return <article key={name} className="py-3 space-y-2 tabular-nums">
            <div className="flex items-baseline flex-wrap justify-between gap-1">
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 break-words max-w-full">{name}</h4>
              <span>{budget===null?'Sin presupuesto':<>Previsto <b className="text-slate-800 dark:text-slate-100">{money(budget)}</b></>}</span>
            </div>
            {!totals||pendingOnly?<div className="space-y-2">
              {budget!==null&&<div aria-hidden="true" className="h-3 rounded-full border border-dashed border-slate-400 dark:border-slate-500"/>}
              <p className={warning}>{pendingOnly?'Gasto pendiente · Revisa contratos y tarifas en Proyecto.':budget===null?'Falta configurar el proyecto.':'Gasto pendiente · Revisa las fechas de inicio y fin en Proyecto.'}</p>
            </div>:<>
              {budget!==null&&scale>0&&(budget>0||committed>0)&&<div className="relative flex h-3 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-700" role="img" aria-label={name+' · Gastado '+money(spent)+' · Contratado pendiente '+money(committed-spent)+' · Previsto '+money(budget)}>
                <span className="bg-blue-700 dark:bg-blue-500" style={{width:100*spent/scale+'%'}}/>
                <span className="bg-teal-500 dark:bg-teal-400" style={{width:100*(committed-spent)/scale+'%'}}/>
                {excess&&<span className="absolute inset-y-0 right-0 bg-red-600 border-l-2 border-white" style={{width:100*(committed-budget)/scale+'%'}}/>}
              </div>}
              <div className="flex justify-between gap-2 flex-wrap">
                <span className="font-bold text-blue-800 dark:text-blue-300">Gastado {money(spent)} {budget!==null&&budget>0?' · '+pct(100*spent/budget):''}</span>
                {available!==null&&<span className={excess?over+' font-bold':''}>{excess?'Exceso contratado':partial||totals.pending?'Saldo provisional':'Disponible'} <b>{money(Math.abs(available))}</b></span>}
              </div>
              {committed>spent&&<p>Contratado pendiente <b>{money(committed-spent)}</b></p>}
              {period.from&&<p>Gastado desde {date(period.from)} <b>{money(totals.period)}</b></p>}
              {(partial||totals.pending>0)&&<p className={warning}>Cálculo parcial · {partial?totals.missing+' sin valorar. ':''}{totals.pending>0?totals.pending+' por confirmar en Proyecto.':''}</p>}
            </>}
          </article>;
        })}
      </div>}
    </div>
  </section>;
}
