import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import handler from '../api/inventory-analyze-excel';
import { recognizeInventoryEquipment, equipmentType, equipmentNameKey, equipmentSummaryType, summarizeEquipment } from '../src/lib/inventoryEquipmentTypes';
import { buildAutomaticInventoryImportPlan, buildInventoryImportPlan, resolveInventoryReview } from '../src/lib/inventoryExcelImport';
import type { InventoryItem } from '../src/services/inventoryService';

const raw = (nombre: string, cantidad = 1, extra: Record<string, unknown> = {}) => ({
  nombre, cantidad, categoria: 'Herramientas', activo: true, estado: 'Disponible',
  detalles: { 'Hoja origen': 'Inventario' }, ...extra,
});
assert.equal(equipmentType('HORM.'), 'Hormigonera');
assert.equal(equipmentType('mart. elec.'), 'Martillo eléctrico');
assert.equal(equipmentType('radial Bosch'), 'Amoladora / radial');
assert.equal(equipmentNameKey('radial'), equipmentNameKey('Amoladora / radial'));
assert.equal(equipmentType('martillo'), 'Martillo');
assert.notEqual(equipmentType('martillo neumático'), equipmentType('martillo eléctrico'));
assert.deepEqual(summarizeEquipment([raw('Horm.', 12), raw('Hormigoneras', 8), raw('Martillo eléctrico', 10), raw('Hormigonera', 3, { activo: false })]), [
  { type: 'Hormigonera', quantity: 20 }, { type: 'Martillo eléctrico', quantity: 10 }
]);
const rows = [raw('Horm.', 12), raw('Hormigonera', 8)];
const plan = buildInventoryImportPlan(rows, [], 'Nave');
assert.equal(plan.creates, 1);
assert.equal(plan.rows[0].imported.cantidad, 20);
const existing = { ...plan.rows[0].imported, id: 'existing', ubicacionActual: 'Nave' } as InventoryItem;
const repeated = buildInventoryImportPlan(rows, [existing], 'Nave');
assert.equal(repeated.creates, 0);
assert.equal(repeated.updates, 1);
assert.equal(repeated.rows[0].imported.cantidad, 20);
const different = buildInventoryImportPlan([raw('Horm.', 1, { codigo: 'A' }), raw('Hormigonera', 1, { codigo: 'B' })], []);
assert.equal(different.creates, 2);
const duplicated = buildInventoryImportPlan([raw('Horm.', 1, { codigo: 'A' }), raw('Hormigonera', 1, { codigo: 'A' })], []);
assert.equal(duplicated.creates, 1);
assert.equal(duplicated.duplicates, 1);
assert.equal(buildInventoryImportPlan([raw('Horm.', 4)], [existing], 'Nave').review, 1);
assert.equal(buildInventoryImportPlan(rows, [{ ...existing, activo: false }], 'Nave').review, 1);
assert.equal(buildInventoryImportPlan([raw('Horm.', 4), raw('Hormigonera', 4, { detalles: { 'Hoja origen': 'Otra' } })], [], 'Nave').review, 2);
console.log('Inventory classification and import plan assertions passed.');

for (const [a,b] of [
  ['Martillo compresor eléctrico','MARTILLOS ELÉCTRICOS: 27Kg.17Kg.11Kg.5Kg.'],
  ['MOTO SIERRA','Motosierra gasolina'],
  ['Bandeja compactadora','Bandeja vibrante'],
  ['BOMBA ACHIQUE AGUA','Bomba de achique'],
  ['MAQUINA CORTE ASFALTO','Cortadora de juntas'],
  ['VIBRADOR HORMIGÓN','Vibro hormigón'],
  ['BATIDORA MEZCLADORA MORTERO','Mezcladora electrica'],
  ['Montacargas','MONTECARGAS'],
  ['Cuadro de luz','CUADRO ELECT.'],
  ['Regla Vibradora fratasadora','REGLA VIBRADORA'],
]) {
  assert.equal(equipmentType(a),equipmentType(b),a);
  assert.equal(equipmentType(equipmentType(a)),equipmentType(a));
}
assert.equal(equipmentSummaryType({nombre:'Martillo compresor 11kg',categoria:'Martillo compresor electrico'}),'Martillo eléctrico');
assert.equal(equipmentSummaryType({nombre:'Amarilla',categoria:'PASARELA'}),'Pasarela');
assert.equal(equipmentSummaryType({nombre:'Completo europeo',categoria:'ANDAMIOS'}),'Andamio');
assert.equal(equipmentSummaryType({nombre:'Vallas',categoria:'VALLA LEONERA'}),'Valla leonera');
assert.notEqual(equipmentType('Autohormigonera'),equipmentType('Hormigonera'));
assert.notEqual(equipmentType('Valla de cerramiento'),equipmentType('Valla peatonal'));
assert.deepEqual(summarizeEquipment([raw('MOTO SIERRA',2),raw('Motosierra gasolina',3)]),[{type:'Motosierra',quantity:5}]);

const summary=(nombre:string,cantidad:number)=>raw(nombre,cantidad,{detalles:{'Hoja origen':'RESUMEN'}});
const matched=buildInventoryImportPlan([summary('HORM.',18),raw('Hormigonera',10,{codigo:'H1'}),raw('Hormigonera',8,{codigo:'H2'})],[]);
assert.equal(matched.discrepancies,0);
assert.equal(matched.rows.length,2);
assert.equal(matched.rows.reduce((n,r)=>n+(r.imported.cantidad||0),0),18);
assert.equal(matched.reconciliation[0].declared,18);
const mismatch=buildInventoryImportPlan([summary('Hormigonera',18),raw('Hormigonera',16)],[]);
assert.equal(mismatch.discrepancies,1);
assert.equal(mismatch.reconciliation[0].difference,-2);
assert.equal(mismatch.review,1);
const only=buildInventoryImportPlan([summary('Hormigonera',18)],[]);
assert.equal(only.summaryOnly,true);
assert.equal(only.rows[0].imported.cantidad,18);
const missing=buildInventoryImportPlan([summary('Hormigonera',18),summary('Generador',7),raw('Hormigonera',18)],[]);
assert.equal(missing.reconciliation.find(r=>r.type==='Generador')?.status,'solo resumen');
assert.equal(missing.rows.length,1);
console.log('PASS workbook summary reconciliation, no double count, mismatch and summary-only.');

const uncertain=raw('Fila sin identificar',1,{detalles:{'Hoja origen':'Detalle','Revisión necesaria':'Cantidad dudosa'}});
const assisted=buildInventoryImportPlan([summary('Hormigonera',18),raw('Hormigonera',16),uncertain],[]);
assert.equal(assisted.reviewRows.length,1);
assert.throws(()=>resolveInventoryReview(assisted,[],[],[]));
assert.throws(()=>resolveInventoryReview(assisted,[{action:'new',item:uncertain}],[],['Hormigonera']));
const resolved=resolveInventoryReview(assisted,[{action:'new',item:{...uncertain,nombre:'Hormigonera',cantidad:2}}],[],['Hormigonera']);
assert.equal(resolved.reduce((n,r)=>n+(r.imported.cantidad||0),0),18);
assert.equal(resolveInventoryReview(assisted,[{action:'duplicate',item:uncertain}],[],['Hormigonera']).length,1);
console.log('PASS manual review decisions.');

assert.equal(recognizeInventoryEquipment('HORM.','Hormigoneras','','').name,'Hormigonera');
assert.ok(recognizeInventoryEquipment('HORM.','Bombas de achique','','').reason);
assert.ok(recognizeInventoryEquipment('XYZ','','','').reason);
assert.equal(missing.reviewRows.length,1);
assert.equal(missing.reviewRows[0].nombre,'Generador');
const technical=buildInventoryImportPlan([raw('Hormigonera',1,{detalles:{'Hoja origen':'Detalle','Excel · Capacidad [2]':'250 L'}}),raw('Hormigonera',1,{detalles:{'Hoja origen':'Detalle','Excel · Capacidad [2]':'300 L'}})],[]);
assert.equal(technical.rows.length,2);
console.log('PASS contextual recognition and technical field separation.');

const workbook=XLSX.utils.book_new();
XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['Nombre','Marca','Modelo','Nº serie','Caudal','Potencia','Tipo','Campo extra'],['Bomba de achique','Prinze','Vortex','30863-004','900 l/min','1,5 CV','Limpias','dato especial']]),'BOMBA DE ACHIQUE');
XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['Nombre','Cantidad','Capacidad'],['HORM.',2,'250 L']]),'Hormigoneras');
let payload:any;let status=0;
handler({method:'POST',body:{filename:'test.xlsx',fileBase64:XLSX.write(workbook,{bookType:'xlsx',type:'base64'})}},{status(n:number){status=n;return this;},json(v:any){payload=v;return this;}});
assert.equal(status,200);
assert.equal(payload.items.length,2);
const pump=payload.items[0];
assert.equal(pump.cantidad,1);
assert.equal(pump.numeroSerie,'30863-004');
assert.equal(pump.detalles['Excel · Caudal [5]'],'900 l/min');
assert.equal(pump.detalles['Excel · Campo extra [8]'],'dato especial');
assert.equal(pump.detalles['Revisión necesaria'],undefined);
assert.equal(payload.items[1].nombre,'Hormigonera');
assert.equal(payload.items[1].cantidad,2);
console.log('PASS real XLSX parser fixture, technical columns and source values.');

const auto=buildAutomaticInventoryImportPlan([summary('Hormigonera',18),raw('Hormigonera',18,{codigo:'H1'}),uncertain,summary('Generador',7)],[]);
assert.equal(auto.rows.length,3);
assert.equal(auto.rows.reduce((n,r)=>n+(r.imported.cantidad||0),0),26);
assert.ok(auto.rows.some(r=>r.imported.nombre.startsWith('Equipo sin identificar')));
assert.ok(auto.rows.find(r=>r.imported.nombre==='Hormigonera')?.imported.detalles?.['Resumen original Excel']);
const autoExisting=auto.rows.map((r,index)=>({...r.imported,id:'auto-'+index,ubicacionActual:'Nave'}) as InventoryItem);
const autoRepeat=buildAutomaticInventoryImportPlan([summary('Hormigonera',18),raw('Hormigonera',18,{codigo:'H1'}),uncertain,summary('Generador',7)],autoExisting,'Nave');
assert.equal(autoRepeat.creates,0);
assert.equal(autoRepeat.updates,3);
console.log('PASS automatic import includes uncertain records, summary-only types and repeat protection.');
