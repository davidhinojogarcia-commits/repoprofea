import type { Person } from '../../../types';
import { candidateContracts, cents, dateValue, emptyProject, iso, sumLabor, type Project } from './domain';

export type LaborBudget = Pick<Project, 'approvedAmount'|'labor'|'start'|'end'|'monthDays'|'confirmedIds'|'excludedIds'> & { obra:string };
export const workKey = (name:string) => name.trim().toLocaleLowerCase('es-ES');

export function laborPeriod(mode:string, start:string, end:string, today:string) {
  const from = mode==='mes_actual' ? today.slice(0,7)+'-01' : mode==='ano_actual' ? today.slice(0,4)+'-01-01' : mode==='fechas' ? start : '';
  const until = mode==='fechas' && end && end<today ? end : today;
  return {from,until,invalid: !!from && from>until};
}

export function laborOverview(row:LaborBudget, people:Person[], owner:string, range:ReturnType<typeof laborPeriod>) {
  const project={...emptyProject(),...row};
  const budget=project.approvedAmount!=null ? cents(project.approvedAmount)
    : project.labor.length ? sumLabor(project.labor,project.monthDays).cents : null;
  if(!(dateValue(project.start)<=dateValue(project.end)))return {budget,totals:null};
  const candidates=candidateContracts(project,people,row.obra,owner,range.until);
  const confirmed=candidates.filter(c=>c.state==='confirmed');
  const priced=confirmed.filter(c=>c.cost!==null);
  const spent=priced.reduce((sum,c)=>sum+c.devenged!,0);
  const committed=priced.reduce((sum,c)=>sum+c.cost!,0);
  const before=range.from ? candidateContracts(project,people,row.obra,owner,iso(dateValue(range.from)-86400000))
    .reduce((sum,c)=>sum+(c.state==='confirmed'?c.devenged??0:0),0) : 0;
  const missing=confirmed.length-priced.length+project.confirmedIds.filter(id=>!candidates.some(c=>c.id===id)).length;
  return {budget,totals:{spent,committed,period:spent-before,missing,
    pending:candidates.filter(c=>c.state==='pending').length,confirmed:priced.length}};
}
