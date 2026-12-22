import {getSessionUser,supabase} from '../lib/supabase';
import type {Project} from '../lib/project/domain';
import {reportOperationalError} from '../lib/operationalLog';
const table='project_control';
const requireOwner=async(owner:string)=>{if((await getSessionUser())?.id!==owner)throw new Error('Sesión de proyecto no válida.');};
const filter=(owner:string,obra:string)=>`owner_id=eq.${encodeURIComponent(owner)}&obra=eq.${encodeURIComponent(obra)}`;
export async function loadProject(owner:string,obra:string){await requireOwner(owner);const rows=await supabase.query(table,{query:`${filter(owner,obra)}&select=revision,data,updated_at&limit=1`,fresh:true,networkOnly:true});return (rows?.[0]||null) as {revision:number;data:Project;updated_at:string}|null;}
export async function saveProject(owner:string,obra:string,revision:number,data:Project){await requireOwner(owner);const rows=await supabase.query(table,{method:revision?'PATCH':'POST',query:revision?`${filter(owner,obra)}&revision=eq.${revision}&select=revision`: 'select=revision',body:revision?{revision:revision+1,data}:{owner_id:owner,obra,revision:1,data},prefer:'return=representation',networkOnly:true});if(rows?.length!==1)throw new Error('El proyecto cambió en otro dispositivo. Recargue antes de guardar.');return Number(rows[0].revision);}
export async function archiveProjectSource(owner:string,id:string,file:File){await requireOwner(owner);const path=`${owner}/${id}/${file.name.replace(/[^\p{L}\p{N}._-]/gu,'_')}`;const r=await supabase.storage.from('project-originals').upload(path,file,{upsert:false});if(r.error)throw r.error;return path;}
export async function openProjectSource(owner:string,path:string){await requireOwner(owner);if(!path.startsWith(`${owner}/`))throw new Error('Archivo ajeno al proyecto.');const r=await supabase.storage.from('project-originals').download(path);if(r.error)throw r.error;return r.data;}

// Keep plans, measurements and private documents out of the dashboard response.
export async function loadLaborBudgets(owner:string,signal:AbortSignal):Promise<import('../lib/project/laborOverview').LaborBudget[]> {
  await requireOwner(owner);
  const fields=['approvedAmount','labor','start','end','monthDays','confirmedIds','excludedIds'];
  const select=['obra',...fields.map(field=>field+':data->'+field)].join(',');
  const rows=await supabase.query(table,{
    query:'owner_id=eq.'+encodeURIComponent(owner)+'&select='+encodeURIComponent(select),
    fresh:true,networkOnly:true,signal
  });
  if(!Array.isArray(rows))throw Error('Presupuestos no disponibles');
  return rows;
}

export type ProjectRevision={revision:number;updated_at:string};
export async function listProjectHistory(owner:string,obra:string,before:number):Promise<ProjectRevision[]> {
  await requireOwner(owner);
  return supabase.query('project_control_history',{
    query:filter(owner,obra)+'&revision=lt.'+before+'&select=revision,updated_at&order=revision.desc&limit=20',
    fresh:true,networkOnly:true
  });
}
export async function readProjectRevision(owner:string,obra:string,revision:number):Promise<Project> {
  await requireOwner(owner);
  const rows=await supabase.query('project_control_history',{
    query:filter(owner,obra)+'&revision=eq.'+revision+'&select=data&limit=1',
    fresh:true,networkOnly:true
  });
  const data=rows?.[0]?.data;
  if(data?.schema!==1||!Array.isArray(data.parts)||!Array.isArray(data.labor))throw Error('Revisión no disponible o incompatible.');
  return data;
}

// The project's stable obra reference is never changed by editing its title.
export async function loadProjectWorkIdentity(owner:string,obra:string):Promise<{nombre:string;codigo:string|null;titulo_proyecto:string|null}|undefined>{
  try {
    await requireOwner(owner);
    const rows=await supabase.query('obras',{query:`select=nombre,codigo,titulo_proyecto&nombre=eq.${encodeURIComponent(obra)}&owner_id=eq.${encodeURIComponent(owner)}&limit=1`,fresh:true,networkOnly:true});
    return rows?.[0];
  } catch(error) {
    reportOperationalError('No se pudo consultar la ficha de obra:',error);
    return undefined;
  }
}
