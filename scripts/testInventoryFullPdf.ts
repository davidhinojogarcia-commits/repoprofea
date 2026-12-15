import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { buildInventoryParkFullPdf } from '../src/lib/inventoryFullPdf';

const park = { id: 'park', nombre: 'Nave de prueba', zona: 'Zona 6' };
const item = (id: string, nombre: string, cantidad: number, extra: object = {}) => ({
  id, parkId: park.id, codigo: id, nombre, cantidad, categoria: 'Herramientas',
  estado: 'Disponible', ubicacionActual: 'Nave de prueba', tipoGestion: 'lote' as const,
  activo: true, detalles: {}, ...extra,
});
const snapshot = {
  exportedAt: '2026-12-15T08:00:00Z',
  items: [
    item('INV-001','Horm.',12,{marca:'MARCA-TEST',modelo:'MODELO-TEST',numeroSerie:'SERIE-TEST',
      matricula:'PLACA-TEST',observaciones:'OBSERVACION-TEST',detalles:{Potencia:'POTENCIA-TEST'}}),
    item('INV-002','Hormigonera',8),
    item('INV-003','Martillo eléctrico',10),
    item('INV-004','Hormigonera',2,{activo:false,estado:'Baja'}),
  ], movements: [], maintenance: [], documents: [], shares: [],
};
const snapshotWithHistory = {...snapshot, movements:[{id:'movement',origen:'ORIGEN-EXCLUIDO',destino:'DESTINO-EXCLUIDO'}]};
const doc = buildInventoryParkFullPdf(park, snapshotWithHistory);
// Inspect jsPDF page commands before compression to ensure order and no truncation.
const pages = (doc.internal as any).pages.slice(1).map((page:string[])=>page.join('\n'));
assert.match(pages[0], /TOTAL ACTIVO: 30 unidades/);
assert.match(pages[0], /Hormigonera/);
assert.match(pages[0], /TOTAL GENERAL/);
assert.doesNotMatch(pages[0], /INV-001/);
assert.match(pages[1], /INV-001/);
const all = pages.join('\n');
assert.doesNotMatch(all,/ORIGEN-EXCLUIDO|DESTINO-EXCLUIDO|CAMBIOS DE ESTADO REGISTRADOS/);
for(const value of ['INV-002','INV-003','INV-004','MARCA-TEST','MODELO-TEST','SERIE-TEST','PLACA-TEST','OBSERVACION-TEST','POTENCIA-TEST']) assert.ok(all.includes(value),value);
const pdf = await PDFDocument.load(doc.output('arraybuffer'));
assert.ok(pdf.getPageCount() >= 2);
assert.ok(Math.abs(pdf.getPage(0).getWidth()/72*25.4-210)<0.2);
assert.ok(Math.abs(pdf.getPage(0).getHeight()/72*25.4-297)<0.2);
const large = buildInventoryParkFullPdf(park,{...snapshot,items:Array.from({length:100},(_,i)=>item('BIG-'+i,'Tipo especial '+i,1))});
const largePages = (large.internal as any).pages.slice(1).map((page:string[])=>page.join('\n'));
const firstDetail = largePages.findIndex((page:string)=>page.includes('BIG-0'));
assert.ok(firstDetail>1,'Long summary must continue before detail');
assert.ok(largePages.slice(0,firstDetail).join('\n').includes('tipo especial 99'));
assert.ok(largePages.slice(firstDetail).join('\n').includes('BIG-99'));
console.log('PASS: inventory PDF summary first, complete detail and long-summary pagination.');

const variants = buildInventoryParkFullPdf(park,{...snapshot,items:[
 item('M-001','MOTO SIERRA',2),
 item('M-002','Motosierra gasolina',3),
 item('M-003','Motosierra',1,{activo:false,estado:'Baja'}),
 item('M-004','Martillo compresor eléctrico',4,{ubicacionActual:'Nave logística con descripción extensa '.repeat(8),observaciones:'Texto largo '.repeat(35)+'FIN-OBSERVACION'}),
 item('M-005','Martillo eléctrico',6),
]});
const variantPages = (variants.internal as any).pages.slice(1).map((page:string[])=>page.join('\n'));
assert.match(variantPages[0],/TOTAL ACTIVO: 15 unidades/);
assert.equal((variantPages[0].match(/\(Motosierra\)/g)||[]).length,1,'one row per type');
assert.ok(variantPages.slice(1).join('\n').includes('FIN-OBSERVACION'));
console.log('PASS: no movement history, canonical summary and long inventory cells.');
