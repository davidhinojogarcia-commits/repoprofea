import assert from 'node:assert/strict';
import {audit,candidateContracts,emptyProject,materials,planLabor,replanConfirmed,scheduleWarnings,sumLabor} from '../src/lib/project/domain';
import {parseSummary,parseSheets,parseBc3,parseTechnicalText} from '../src/lib/project/import';
import type {Person} from '../types';
const result=parseSummary(`[PÁGINA 110]\nRESUMEN MANO DE OBRA CUALIFICADA\nENCARGADO 1 4 3.695,68 € 120 16,74 14.782,72 €\nCAPATAZ 3.293,95 € 0 0,00 - €\nOFICIAL-1ª 3 1 3.243,57 € 90 12,55 9.730,71 €\nOFICIAL-2ª 3.165,09 € 0 0,00 - €\nRESUMEN MANO DE OBRA NO CUALIFICADA\nPEÓN 33 15 99,95 € 495 69,04 49.475,25 €\nPEÓN 1 12 99,95 € 12 1,67 1.199,40 €\nTOTAL MANO DE OBRA S.P.E.E. 717 100,00 75.188,08 €\nDURACIÓN 4 MESES`, 'Algar.pdf');
assert.equal(result.labor.length,6);assert.equal(result.approvedAmount,75188.08);assert.equal(result.approvedJornals,717);assert.equal(result.months,4);
const p={...emptyProject(),labor:result.labor,approvedAmount:result.approvedAmount,approvedJornals:result.approvedJornals,start:'2027-01-01',end:'2027-04-30'};
assert.deepEqual(sumLabor(p.labor,30),{jornals:717,cents:7518808,contracts:38,unqualified:34});assert.equal(audit(p).length,0);
const planned=planLabor(p);assert.equal(planned.entries.length,38);assert.equal(planned.entries.reduce((n,x)=>n+x.cents,0),7518808);assert.equal(planned.entries.reduce((n,x)=>n+x.jornals,0),717);assert.deepEqual(planned.warnings,[]);assert.ok(planned.entries.every(x=>x.end<=p.end));
assert.ok(planLabor({...p,maximumConcurrent:1}).warnings.length>0);assert.ok(planLabor({...p,end:'2027-01-15'}).warnings.length>0);
assert.ok(scheduleWarnings(p,[...planned.entries.map((x,i)=>i===0?{...x,end:'2028-01-01'}:x)]).length>0);
const worker={id:1,obra:'ALGAR',ownerId:'owner',categoria:'Peón',apellidosNombre:'Prueba',dni:'fake',periodoInicio:'2027-01-01',periodoFin:'2027-01-15'} as Person;
const candidates=candidateContracts({...p,confirmedIds:['1']},[worker,{...worker,id:2},{...worker,id:3,ownerId:'other'}],'Algar','owner','2027-01-05');assert.equal(candidates.length,1);assert.equal(candidates[0].cost,149925);assert.equal(candidates[0].devenged,49975);assert.equal(candidates[0].jornals,15);assert.equal(candidates[0].state,'confirmed');
const revised=replanConfirmed({...p,schedule:planned.entries},candidates,'2027-01-01');assert.equal(revised.entries.filter(x=>x.actualId==='1').length,1);assert.equal(revised.entries.reduce((n,x)=>n+x.cents,0),7518808);
const imported=parseSheets([{name:'Partidas',rows:[['Código','Descripción','Unidad','Medición','Precio','Importe'],['P1','Solera','m2',10,20,200],['P2','Solera','m2',20,30,600]]},{name:'Recursos',rows:[['Código partida','Código recurso','Recurso','Unidad recurso','Rendimiento','Tipo recurso'],['P1','MAT1','Hormigón HA-25','m3',0.15,'material'],['P2','MAT1','Hormigón HA-25','m3',0.2,'material'],['P2','EQ1','Equipo','h',2,'maquinaria']]}],'test.xlsx');assert.equal(imported.parts.length,2);const mat=materials({...p,parts:imported.parts});assert.equal(mat.length,1);assert.equal(mat[0].quantity,5.5);assert.equal(mat[0].parts.length,2);assert.equal(audit({...p,parts:[{...imported.parts[0],planQuantity:12,planReference:'P04'}]}).length,1);
const bc3=parseBc3('~C|ROOT##||Proyecto|0||0|~C|C1#||Capítulo|0||0|~C|P1|m2|Solera|20||0|~C|M1|m3|Hormigón|100||3|~D|ROOT##|C1#\\1\\1\\|~D|C1#|P1\\1\\10\\|~D|P1|M1\\1\\0.15\\|','test.bc3');assert.equal(bc3.parts.length,1);assert.equal(materials({...p,parts:bc3.parts})[0].quantity,1.5);
const pdf=parseTechnicalText('[PÁGINA 5]\nPRESUPUESTO Y MEDICIONES\nCAPÍTULO 01 PAVIMENTOS\nP01 m2 Solera 10,00 20,00 200,00\n[PÁGINA 6]\nPRECIOS DESCOMPUESTOS\nP01 m2 Solera\nM01 m3 Material: Hormigón 0,15 100,00 15,00','presupuesto.pdf');assert.equal(pdf.parts.length,1);assert.equal(pdf.parts[0].resources[0].kind,'material');assert.equal(materials({...p,parts:pdf.parts})[0].quantity,1.5);
console.log('PASS Proyecto: ficha Algar (717 jornales / 75.188,08 €), reparto, capacidad, cuota, contratos, revisión, Excel y BC3.');

import {projectLines} from '../src/lib/project/layout';
const rows=projectLines([{str:'15',transform:[1,0,0,1,80,97]},{str:'PEÓN 100',transform:[1,0,0,1,2,100]},{str:'Total',transform:[1,0,0,1,2,88]}]);
assert.equal(rows,'PEÓN 100 15\nTotal');
const full=parseTechnicalText(`[PÁGINA 5]
1.1.2. CUADRO de MATERIALES.
1 Arena
lavada 10,000 2,000 m3 20,00
IMPORTE TOTAL: 20,00
[PÁGINA 6]
2. JUSTIFICACIÓN de PRECIOS.
1.1 ABC m2 Solera
R1 0,500 m3 Arena 10,000 5,00
Precio total por m2 . 5,00
[PÁGINA 7]
3. MEDICIONES Y PRESUPUESTO.
Presupuesto parcial nº 1 Pavimento
1.1 M2 Solera
Uds. Largo Ancho
1 2 2
[PÁGINA 8]
Total m2 ....: 4,00 5,00 20,00
[PÁGINA 9]
CUADRO RESUMEN DEL PROYECTO
RESUMEN MANO DE OBRA NO CUALIFICADA
PEÓN 100 15 10,00 € 1.500 100,00 15.000,00 €
TOTAL MANO DE OBRA 1.500 100,00 15.000,00 €`,'test.pdf');
assert.equal(full.approvedJornals,1500);
assert.equal(full.labor[0].reportedJornals,1500);
assert.equal(full.report?.catalog[0].name,'Arena lavada');
assert.equal(full.parts[0].resources[0].yield,0.5);
assert.equal(full.parts[0].reportedAmount,20);
assert.equal(full.parts[0].measurements?.length,2);

import {compareDocuments,extractEvidence,measured} from '../src/lib/project/compare';
const checkDocs=(text:string)=>{
 const project={...emptyProject(),parts:full.parts,sources:[{id:'src',kind:'pdf',path:'',name:'test.pdf',notes:[],evidence:extractEvidence(text)}]};
 return compareDocuments(project);
};
const example=`[PÁGINA 1]
2. MEMORIA CONSTRUCTIVA.
Partida 1.1 Total 4,00 m²
[PÁGINA 2]
Plano nº: 1.3
Partida 1.1 Total 4,50 m²`;
assert.deepEqual(checkDocs(example).map(x=>x.state),['match','difference']);
assert.equal(checkDocs(example.replace('4,50 m²','4,50 ml'))[1].state,'check');
assert.equal(checkDocs(example.replace('Total 4,50','Subtotal 4,50')).length,1);
assert.equal(checkDocs(example.replace('Plano nº:', 'Estado actual\nPlano nº:')).length,1);
assert.equal(checkDocs(example.replace('Total 4,50 m²','2 paños de 1,00 x 2,00 m'))[1].state,'match');
assert.equal(checkDocs(example.replace('Total 4,50 m²','Total 5,00 m² y 3,00 m²')).length,1);
const trace={known:2,copies:4,area:true,page:1,sourceId:'src',points:[[0,0],[0.2,0],[0,0],[0.6,0],[0.6,0.5],[0,0.5]] as [number,number][]};
assert.equal(measured(trace),120);
assert.equal(measured({...trace,area:false,copies:1}),17);
assert.equal(measured({...trace,known:0}),null);
assert.equal(measured({...trace,points:[[0,0],[0,0],...trace.points]}),null);
console.log('PASS Planos: áreas, longitudes, referencias, estados previos, unidades y ambigüedad.');

import {detectPanel} from '../src/lib/project/contour';
const bitmap={width:200,height:100,data:new Uint8ClampedArray(200*100*4).fill(255)};
for(let y=10;y<=60;y++)for(let x=10;x<=90;x++)if(x===10||x===90||y===10||y===60)bitmap.data.fill(0,4*(200*y+x),4*(200*y+x+1));
assert.equal(detectPanel(bitmap,[0.25,0.2])?.length,4);
assert.equal(detectPanel(bitmap,[0.8,0.1]),null);
bitmap.data.fill(255,4*(200*10+50),4*(200*10+51));
assert.equal(detectPanel(bitmap,[0.25,0.2]),null);
