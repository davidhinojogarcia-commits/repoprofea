import type {Part,Project,Finding} from './domain';

export type Evidence={
  origin:'Memoria'|'Plano'; page:number; sheet:string; scope:string; text:string;
};
export type Comparison={planQuantity:boolean;state:'difference'|'check'|'match';partId:string;detail:string;source:string};
const clean=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const unit=(s:string)=>clean(s).replace('²','2').replace('³','3').replace(/^ml$/,'m').replace(/^(uds?\.?|unidades?)$/,'u');
const num=(v:string)=>Number(v.includes(',')?v.replace(/\./g,'').replace(',','.'):v);
const fmt=(v:number)=>v.toLocaleString('es-ES',{maximumFractionDigits:4});
const dimensions=/(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)(?:\s*[x×]\s*(\d+(?:[.,]\d+)?))?\s*(mm|cm|m\b)?/i;
const lights=/\b(\d+)\s+(faroles?|brazos?|luminarias?)\b/i;
const diameter=/(?:[øØ⌀]|\bDN\s*|di[aá]metro\s*(?:de\s*)?)(\d+(?:[.,]\d+)?)\s*(mm|cm|m\b)?/i;
const measure=/(?:^|\s)(\d+(?:\.\d{3})*(?:,\d+)?|\d+\.\d+)\s*(m[²³23]|ml|m|ud[s]?\.?|u|kg|t|unidades?)(?![a-z0-9])/gi;
const family=(s:string)=>clean(s).match(/\b(adoquin|baldosa|bordillo|farola|tuberia|canalizacion|solera|arqueta|losa|pavimento|hormigon|zanja|muro|colector|banco|papelera|baldosin|rejilla|barandilla|loseta|pozo)/)?.[1];
const signal=(s:string)=>dimensions.test(s)||lights.test(s)||diameter.test(s)||!!s.match(measure);

// Keep page-level evidence, never turn a drawing number or a scale into a takeoff.
export function extractEvidence(text:string):Evidence[]{
 const result:Evidence[]=[];
 const pages=text.split(/\[P[ÁA]GINA (\d+)\]/i);
 let memo=false,area='';
 for(let i=2;i<pages.length;i+=2){
   const page=+pages[i-1];
   const raw=pages[i].split(/Código Seguro De Verificación|Diputación de Cádiz\. SAM/i)[0];
   const lines=raw.split('\n').map(x=>x.trim()).filter(Boolean);
   const id=raw.match(/plano\s*(?:n[º°o.]*)?\s*:?\s*(\d+(?:\.\d+)*)(?!\d)/i)?.[1]
     ||raw.match(/plano n[º°]\s*:\s*\n[^\n]*?\b(\d+\.\d+)\s*\n/i)?.[1];
   const sheet=id||'';
   const plan=!!sheet && (/escala\s*[:=]|^\s*plano\s+(?:n[º°]\s*:?\s*)?\d/im.test(raw))&&!/relaci[oó]n de planos/i.test(raw);
   if(plan){
     memo=false;
     if(/estado actual|estado previo|\be\.\s*a\.\s/i.test(raw))continue;
     for(const line of lines){
       const cut=line.split(/Diputación|Dibujado:|Fecha y Firma|PROFEA|Exp\. nº/i)[0].trim();
       if(!cut||/existente|escala\s*:|^plano n/i.test(cut)||!signal(cut))continue;
       result.push({origin:'Plano',page,sheet,scope:sheet.includes('.')?sheet.split('.')[0]:'',text:cut.slice(0,500)});
     }
     continue;
   }
   let block='';
   const flush=()=>{
     if(memo&&signal(block))result.push({origin:'Memoria',page,sheet:'',scope:area,text:block.slice(0,1200)});
     block='';
   };
   for(const line of lines){
     const n=clean(line);
     if(/^(?:[\d.]+ )?memoria(?: descriptiva| constructiva)?\.?$/.test(n)){flush();memo=true;area='';continue;}
     if(/^(?:[\d.]+ )?(?:an[e]?xos?\b|pliego de |mediciones y presupuesto|cuadro de precios|justificacion de precios|presupuesto general|relacion de planos)/.test(n)){flush();memo=false;area='';}
     if(!memo)continue;
     if(/^(?:[\d.]+ )?(?:estudio (?:basico )?de seguridad|aplicacion de la seguridad)/.test(n)){flush();memo=false;continue;}
     const a=n.match(/^(?:[\d.]+ )?actuacion (\d+)/);
     if(a){flush();area=a[1];continue;}
     if(/^(?:[•-]|\d+\. |partida |[\w-]+\d+\s)/i.test(line)||block.length>900||/[.]$/.test(block))flush();
     block=(block+' '+line).trim();
   }
   flush();
 }
 return result;
}

function explicit(p:Part,line:string){
 const key=clean(line).replace(/^partida\s+(?:n[º°.]?\s*)?/,'');
 return [p.code,p.ordinal].some(x=>x&&clean(x).length>1&&key.startsWith(clean(x))&&/^[\s:;–-]/.test(key.slice(x.length)));
}
function candidates(parts:Part[],e:Evidence){
 const exact=parts.filter(p=>explicit(p,e.text));
 if(exact.length===1)return exact;
 const pool=(exact.length?exact:parts).filter(p=>!e.scope||p.ordinal?.split('.')[0]===e.scope||p.chapter.split(' ')[0]===e.scope);
 if(exact.length)return pool;
 const f=family(e.text);
 if(!f)return [];
 return pool.filter(p=>(family(p.name)===f || (['adoquin','baldosa'].includes(f)&&clean(p.name).includes(f)))&&!/^levantado|^demolicion|^retirada/.test(clean(p.name)));
}
const ref=(e:Evidence)=>[e.origin,e.sheet,'p. '+e.page].filter(Boolean).join(' ');
function spec(text:string){
 const d=text.match(dimensions),l=text.match(lights),b=text.match(diameter);
 if(d)return {type:'formato',values:d.slice(1,4).filter(Boolean).map(num),unit:d[4]?.toLowerCase()||'',label:d[0].trim()};
 if(l)return {type:'alumbrado',values:[+l[1]],unit:clean(l[2]),label:l[0]};
 if(b)return {type:'diámetro',values:[num(b[1])],unit:b[2]?.toLowerCase()||'',label:b[0].trim()};
}
const scale=(u:string)=>u==='m'?1000:u==='cm'?10:1;
export function compareDocuments(project:Project):Comparison[]{
 const rows:Comparison[]=[];
 for(const src of project.sources){
   const evidence=src.evidence||[];
   const own=project.parts.filter(p=>p.source.startsWith(src.name+' ')||p.source===src.name);
   const parts=own.length?own:project.parts;
   const groups=new Map<Part,Evidence[]>();
   for(const e of evidence){
     const possible=candidates(parts,e);
     if(possible.length!==1)continue;
     const p=possible[0];
     groups.set(p,[...(groups.get(p)||[]),e]);
   }
   for(const [p,entries] of groups){
     const label=(p.ordinal||p.code)+' · '+p.name.slice(0,55);
     const add=(state:Comparison['state'],detail:string,refs:Evidence[],planQuantity=false)=>rows.push({planQuantity,state,partId:p.id,detail:label+' — '+detail,source:[p.source,src.name,...refs.map(ref)].join(' · ')});
     const base=spec(p.name);
     const specs=entries.map(e=>({e,s:spec(e.text)})).filter(x=>x.s);
     for(const type of new Set(specs.map(x=>x.s!.type))){
       const linked=specs.filter(x=>x.s!.type===type);
       if(!linked.some(x=>x.e.origin==='Plano')&&!base)continue;
       const all=[...(base?.type===type?[base]:[]),...linked.map(x=>x.s!)];
       if(all.length<2||base?.type!==type&&new Set(linked.map(x=>ref(x.e))).size<2)continue;
       const equal=all.every(x=>x.values.length===all[0].values.length&&x.values.every((v,i)=>Math.abs(v*(x.unit&&all[0].unit?scale(x.unit):1)-all[0].values[i]*(x.unit&&all[0].unit?scale(all[0].unit):1))<0.00001)&&
          (type!=='alumbrado'||x.unit===all[0].unit));
       const desc=[...(base?.type===type?['Presupuesto '+base.label]:[]),...linked.map(x=>ref(x.e)+' '+x.s!.label)].join(' · ');
       add(equal?'match':'check',desc+(equal?'':' · Confirmar '+type+' y unidades con la dirección facultativa.'),linked.map(x=>x.e));
     }
     for(const e of entries){
       const rectangle=e.text.match(/(\d+)\s+(?:paños|rectángulos|zonas)\s+de\s+(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*m\b/i);
       if(rectangle&&explicit(p,e.text)&&unit(p.unit)==='m2'&&!/parcial|existente|deducir/i.test(e.text)){
         const value=+rectangle[1]*num(rectangle[2])*num(rectangle[3]);
         add(Math.abs(value-p.quantity)<0.0001?'match':'check',ref(e)+' · '+rectangle[0]+' = '+fmt(value)+' m² · Presupuesto '+fmt(p.quantity)+' m² · Diferencia '+fmt(value-p.quantity)+' m²',[e],e.origin==='Plano');
         continue;
       }
       if(!explicit(p,e.text)&&!/(?:superficie|longitud|volumen|medici[oó]n|cantidad|total)\s*(?:total)?\s*[:=]/i.test(e.text))continue;
       if(/parcial|subtotal|existente|deducir|por tramo/i.test(e.text))continue;
       const matches=Array.from(e.text.replace(/^(?:partida\s+)?[\w.-]+\s+/i,token=>explicit(p,e.text)?' ':token).matchAll(measure));
       if(matches.length!==1||dimensions.test(e.text)||diameter.test(e.text))continue;
       const [,value,u]=matches[0];
       if(!explicit(p,e.text)&&unit(u)!==unit(p.unit))continue;
       if(!/(?:superficie|longitud|volumen|medici[oó]n|cantidad|total)\b/i.test(e.text)&&!/[=:]\s*\d/.test(e.text)&&!/^\s*(?:partida\s+)?[\w.-]+\s+\d/i.test(e.text))continue;
       if(unit(u)!==unit(p.unit)){
         add('check',ref(e)+' indica '+value+' '+u+' y presupuesto '+fmt(p.quantity)+' '+p.unit+'. Verificar magnitudes.',[e]);continue;
       }
       const delta=num(value)-p.quantity;
       const same=Math.abs(delta)<0.0001;
       add(same?'match':explicit(p,e.text)?'difference':'check',ref(e)+' '+value+' '+u+' · Presupuesto '+fmt(p.quantity)+' '+p.unit+' · Diferencia '+fmt(delta)+' '+p.unit,[e],e.origin==='Plano');
     }
   }
 }
 return rows;
}
export function documentaryFindings(p:Project):Finding[]{
 return compareDocuments(p).filter(x=>x.state!=='match').map(x=>({severity:x.state==='difference'?'error':'warning',text:x.detail,source:x.source}));
}

export type Point=[number,number];
export type Trace={estimated?:boolean;sourceId:string;page:number;points:Point[];known:number;copies:number;area:boolean};
export function measured(trace:Trace){
 const {points,known,copies,area}=trace;
 const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 if(!(known>0)||!Number.isInteger(copies)||copies<1||points.length<(area?5:4))return null;
 const refLength=distance(points[0],points[1]);
 if(refLength<0.005)return null;
 const factor=known/refLength, shape=points.slice(2);
 let total=0;
 for(let i=0;i<shape.length;i++){
   const a=shape[i],b=shape[(i+1)%shape.length];
   if(area)total+=a[0]*b[1]-a[1]*b[0];
   else if(i+1<shape.length)total+=distance(a,b);
 }
 const value=(area?Math.abs(total)*factor*factor/2:total*factor)*copies;
 return value>0&&Number.isFinite(value)?Math.round(value*100)/100:null;
}
