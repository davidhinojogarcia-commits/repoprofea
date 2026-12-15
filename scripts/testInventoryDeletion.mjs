import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { build } from 'esbuild';
const output=new URL('./.inventory-delete-service.mjs',import.meta.url);
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const park=uuid(1), otherPark=uuid(2), user=uuid(3);
const item=(id,parkId=park,active=true)=>({id:uuid(id),park_id:parkId,activo:active});
const state={rows:[item(10),item(11),item(12,park,false),item(13,otherPark)],calls:[],pending:[],denied:false};
globalThis.__inventoryDeleteState=state;
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});
try {
 await build({stdin:{contents:"export {deleteInventoryItems,ensureInventoryReady} from './src/services/inventoryService';",resolveDir:new URL('../',import.meta.url).pathname},outfile:output.pathname,bundle:true,platform:'node',format:'esm',plugins:[{name:'synthetic-service-boundaries',setup(b){
 b.onResolve({filter:/\/lib\/supabase$/},()=>({path:'supabase',namespace:'mock'}));
 b.onResolve({filter:/\/lib\/offlineStore$/},()=>({path:'offline',namespace:'mock'}));
 b.onResolve({filter:/inventoryZona6Seed$/},()=>({path:'seed',namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},args=>{
 if(args.path==='offline')return {contents:"export const listOfflineOperations=async()=>globalThis.__inventoryDeleteState.pending;export const offlineCacheKey=()=>'';export const readOfflineCache=async()=>null;export const writeOfflineCache=async()=>{};"};
 if(args.path==='seed')return {contents:"export const loadInventoryZona6Seed=async()=>{throw Error('Historical seed must not auto-run')};"};
 return {contents:"export const getSessionUser=async()=>({id:'"+user+"'});export const queueOfflineRpc=()=>{throw Error('Unexpected queued delete')};export const queueOfflineStorageUpload=queueOfflineRpc;export const queueOfflineStorageRemove=queueOfflineRpc;export const supabase={query:async(table,opts)=>{const s=globalThis.__inventoryDeleteState;s.calls.push({table,...opts});if(table==='inventory_parks')return [{id:'"+park+"',nombre:'Nave logística Antonio Ramos',zona:'Zona 6',created_by:'"+user+"'}];if(table!=='inventory_items')throw Error('Unexpected table');const params=new URLSearchParams(opts.query);const park=params.get('park_id').slice(3);if(opts.method==='DELETE'){if(s.denied)return [];const ids=params.get('id').slice(4,-1).split(',');const deleted=s.rows.filter(r=>r.park_id===park&&ids.includes(r.id));s.rows=s.rows.filter(r=>!deleted.includes(r));return deleted.map(r=>({id:r.id}));}const offset=Number(params.get('offset')||0);return s.rows.filter(r=>r.park_id===park).sort((a,b)=>a.id.localeCompare(b.id)).slice(offset,offset+500).map(r=>({id:r.id}));}};"};
 });
 }}]});
 const {deleteInventoryItems,ensureInventoryReady}=await import(output.href);
 await assert.rejects(()=>deleteInventoryItems(park,[]),/no válida/);
 await assert.rejects(()=>deleteInventoryItems(park,['x']),/no válida/);
 navigator.onLine=false;await assert.rejects(()=>deleteInventoryItems(park,[uuid(10)]),/conexión/);navigator.onLine=true;
 state.pending=[{}];await assert.rejects(()=>deleteInventoryItems(park,[uuid(10)]),/Sincroniza/);state.pending=[];
 assert.equal(state.calls.length,0);
 await assert.rejects(()=>deleteInventoryItems(park,[uuid(10)],true),/ha cambiado/);
 assert.equal(state.rows.length,4);
 state.denied=true;await assert.rejects(()=>deleteInventoryItems(park,[uuid(10)]),/0 de 1/);state.denied=false;
 assert.equal((await deleteInventoryItems(park,[uuid(10),uuid(10)])).deleted,1);
 assert.equal((await deleteInventoryItems(park,[uuid(11),uuid(12)],true)).deleted,2);
 assert.deepEqual(state.rows,[item(13,otherPark)]);
 assert(state.calls.filter(c=>c.method==='DELETE').every(c=>c.networkOnly&&c.prefer==='return=representation'&&c.query.startsWith('park_id=eq.'+park+'&id=in.(')));
 await ensureInventoryReady();assert.equal(state.rows.length,1,'empty original park is not repopulated');
 state.rows.push(...Array.from({length:81},(_,i)=>item(100+i)));
 assert.equal((await deleteInventoryItems(park,state.rows.filter(r=>r.park_id===park).map(r=>r.id),true)).deleted,81);
 assert.deepEqual(state.rows,[item(13,otherPark)]);
 console.log('PASS inventory deletion: explicit IDs, no offline queue, stale complete selection, denied response, active/archive, chunking, other park protected, no historical reseed. Synthetic REST transport.');
}finally{await fs.rm(output,{force:true});delete globalThis.__inventoryDeleteState;}
