import {numberES,uid,norm,cents,type Resource} from './domain';
import type {ImportedProject} from './import';

type Entry={group:string;index:number;name:string;price:number;quantity:number;unit:string;amount:number;page:number};
export type Report={title:string;summary:string[];catalog:Entry[];plans:string[];auxiliary:string[];chapters:string[]};
type Breakdown={code:string;resources:Resource[];lines:string[]};
const unit='(?:m[²³23]?|ml|u|ud|kg|t|h|l|pa)';
const header=new RegExp('^(\\d+(?:\\.\\d+)+) ('+unit+') (.+)$','i');
const breakdown=new RegExp('^(\\d+(?:\\.\\d+)+) (\\S+) ('+unit+') ','i');

export function parseReport(text:string,file:string,out:ImportedProject):Report|undefined {
 const report:Report={title:'',summary:[],catalog:[],plans:[],auxiliary:[],chapters:[]};
 const sections=text.split(/\[P[ÁA]GINA (\d+)\]/i);
 const details=new Map<string,Breakdown>();
 let section='',group='',pending='',chapter='',measuring=false;
 let current:Breakdown|undefined;
 let item:{ordinal:string;name:string;page:number;measurements:string[]}|undefined;
 const repeated=new Map<string,number>();
 for(let i=2;i<sections.length;i+=2){
   for(const line of sections[i].trim().split('\n').slice(0,3))
     repeated.set(line,(repeated.get(line)||0)+1);
 }
 for(let i=2;i<sections.length;i+=2){
   const page=Number(sections[i-1]);
   const rows=sections[i].split(/(?:Diputación de Cádiz\. SAM|Código Seguro De Verificación)/i)[0].trim().split('\n');
   const start=rows.findIndex(x=>/^cuadro resumen del proyecto/i.test(x));
   if(start>=0){
     section='';
     const end=rows.findIndex((x,n)=>n>start&&/^total proyecto/i.test(x));
     report.summary=rows.slice(start,end<0?undefined:end+1);
     const title=report.summary.join('\n').match(/DATOS PROYECTO[^\n]*\n([\s\S]+?)\nFecha\s*:/i);
     if(title)report.title=title[1].replace(/\s+/g,' ').replace(/([.,])(?=[A-ZÁÉÍÓÚÑ])/g,'$1 ');
     continue;
   }
   if(rows.some(x=>/^relación de planos/i.test(x))){
     report.plans.push(...rows.filter(x=>/^(plano n|actuación \d)/i.test(x)));continue;
   }
   for(const [index,raw] of rows.entries()){
     const line=raw.trim(),s=norm(line);
     if(!line||/^pagina \d+$/i.test(s)||index<3&&(repeated.get(raw)||0)>3)continue;
     const groupMatch=line.match(/^[\d.]+ cuadro de (maquinaria|materiales|mano de obra especializada)/i);
     if(groupMatch){section='catalog';group=groupMatch[1];pending='';continue;}
     if(/^[\d.]+ precios auxiliares/.test(s)){section='auxiliary';continue;}
     if(/^[\d.]+ justificacion de precios/.test(s)){section='details';continue;}
     if(/^(?:[\d.]+ )?mediciones y presupuesto\.?$/.test(s)){section='budget';continue;}
     if(section==='auxiliary'){report.auxiliary.push(line);continue;}
     if(section==='catalog'){
       if(/^importe total/i.test(line)){section='';continue;}
       if(!pending&&!/^\d+ /.test(line))continue;
       pending=(pending+' '+line).trim().replace(/ (\d[.\d]*,\d{2}) (\d+,\d{3}) (\d) ([hH]) /,' $2 $1$3 $4 ');
       const m=pending.match(/^(\d+) (.+?) ([\d.]+,\d+) ([\d.]+,\d+)(?: ([^\s\d]\S*))? ([\d.]+,\d{2})$/);
       if(m){
         report.catalog.push({group,index:+m[1],name:m[2],price:numberES(m[3]),quantity:numberES(m[4]),unit:m[5]||'',amount:numberES(m[6]),page});
         pending='';
       }
       continue;
     }
     if(section==='details'){
       const h=line.match(breakdown);
       if(h){current={code:h[2],resources:[],lines:[]};details.set(h[1],current);continue;}
       if(!current||/^nº codigo/.test(s))continue;
       current.lines.push(line);
       if(/^precio total (?:redondeado )?por/.test(s)){current=undefined;continue;}
       const m=line.match(/^(\S+) ([\d.]+,\d+) (\S+) (.+?) ([\d.]+,\d+) ([\d.]+,\d{2})$/);
       if(m){
         const [,code,q,token,label,price,amount]=m;
         const missingUnit=report.catalog.some(e=>!e.unit && e.name.startsWith(token+' '+label));
         const u=missingUnit?'':token,name=missingUnit?token+' '+label:label;
         const kind=norm(u)==='h'?(/^M/.test(code)?'equipment':/^TO/.test(code)?'labor':'unknown'):/^(ER|ET|\d{2}|AGM)/.test(code)?'unknown':'material';
         current.resources.push({code,name,unit:u,yield:numberES(q),kind,source:'PDF p. '+page,price:numberES(price),amount:numberES(amount)});
       }else if(current.resources.length&&!/^[\d.,]+ %|^sin descomposici/i.test(line)){
         const last=current.resources.at(-1)!;
         const suffix=last.code.endsWith('-')&&line.match(/^([A-Z0-9-]+) (.+)$/);
         if(suffix){last.code+=suffix[1];last.name+=' '+suffix[2];}
         else last.name+=' '+line;
       }
       continue;
     }
     if(section!=='budget')continue;
     const ch=line.match(/^Presupuesto parcial nº (.+)/i);
     if(ch){chapter=ch[1];continue;}
     if(/^total presupuesto parcial/.test(s)){report.chapters.push(line);continue;}
     if(/^nº ud|^total subcapitulo/.test(s))continue;
     const h=line.match(header);
     if(h){item={ordinal:h[1],name:h[3],page,measurements:[]};measuring=false;continue;}
     if(!item)continue;
     const total=line.match(/^Total (\S+) [ .]*:?\s*([\d.,]+) ([\d.,]+) ([\d.,]+)$/i);
     if(total){
       const [,u,q,p,a]=total,detail=details.get(item.ordinal);
       const quantity=numberES(q),price=numberES(p),reportedAmount=numberES(a);
       if([quantity,price,reportedAmount].every(Number.isFinite)){
         out.parts.push({...item,id:uid(),chapter,code:detail?.code||item.ordinal,unit:u,quantity,price,reportedAmount,executed:0,planQuantity:null,planReference:'',source:file+' p. '+item.page+' · '+item.ordinal,resources:detail?.resources||[],breakdown:detail?.lines||[]});
       }
       item=undefined;continue;
     }
     if(/^uds?\./i.test(line))measuring=true;
     if(measuring)item.measurements.push(line);else item.name+=' '+line;
   }
 }
 if(!report.summary.length&&!out.parts.length&&!report.catalog.length&&!report.plans.length)return;
 if(out.parts.length){
   const total=out.parts.reduce((n,x)=>n+cents(x.reportedAmount!),0);
   const pem=report.summary.find(x=>/^PEM /i.test(x));
   if(pem&&cents(numberES(pem.slice(4)))!==total)out.notes.push('Revisar el total de partidas frente al PEM.');
   out.notes.push(out.parts.length+' partidas · '+report.chapters.length+' capítulos · '+report.catalog.length+' precios unitarios.');
 }
 return report;
}
