import { equipmentNameKey, equipmentType, equipmentUnits, equipmentSummaryType, normalizeEquipmentText } from './inventoryEquipmentTypes';
import { reportOperationalError } from './operationalLog';
import { InventoryItem, saveInventoryItem } from '../services/inventoryService';

export type ImportedInventoryItem = Partial<InventoryItem> & { nombre: string; categoria: string };
export type InventoryImportPlanRow = { key: string; imported: ImportedInventoryItem; existing?: InventoryItem };

const normalize = (value: unknown) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();

const strongKeys = (item: Partial<InventoryItem>) => [
  ['MATRICULA', normalize(item.matricula)],
  ['SERIE', normalize(item.numeroSerie)],
  ['CODIGO', normalize(item.codigo)],
].filter(([, value]) => value).map(([field, value]) => field + ':' + value);

const technicalSignature=(item:Partial<InventoryItem>)=>JSON.stringify(Object.entries(item.detalles||{}).filter(([k])=>/^Excel · /i.test(k)&&/potencia|capacidad|caudal|medidas|dimension|longitud|voltaje|peso|diametro|color|material/i.test(k)).map(([k,v])=>[normalize(k),normalize(v)]).sort());
const signature = (item: Partial<InventoryItem>, baseLocation = '') =>
  [equipmentNameKey(item.nombre), normalize(item.marca), normalize(item.modelo),
    normalize(item.ubicacionActual || baseLocation),technicalSignature(item)].join('|');

export const inventoryIdentityKey = (item: Partial<InventoryItem>) =>
  strongKeys(item)[0] || 'FIRMA:' + signature(item);

const conflicts = (a: Partial<InventoryItem>, b: Partial<InventoryItem>) =>
  (['matricula', 'numeroSerie', 'codigo'] as const).some(field =>
    normalize(a[field]) && normalize(b[field]) && normalize(a[field]) !== normalize(b[field]));

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo Excel.'));
    reader.readAsDataURL(file);
  });

export const analyzeInventoryExcel = async (file: File): Promise<ImportedInventoryItem[]> => {
  if (!/\.xlsx?$/i.test(file.name)) throw new Error('El archivo debe estar en formato Excel (.xlsx o .xls).');
  const fileBase64 = await readFileAsDataUrl(file);
  const requestBody = JSON.stringify({ fileBase64, filename: file.name });
  let response = await fetch('/api/inventory-analyze-excel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: requestBody,
  });

  // En desarrollo local antiguo mantenemos compatibilidad con el endpoint Express.
  if (response.status === 404) {
    response = await fetch('/api/inventory/analyze-excel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: requestBody,
    });
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = payload?.error || (response.status === 413
      ? 'El Excel es demasiado grande para enviarlo al servidor.'
      : 'No se pudo analizar el Excel.');
    throw new Error(detail);
  }

  const validStates = new Set([
    'Disponible', 'Asignada a obra', 'En traslado', 'Averiada', 'En reparación',
    'Pendiente de revisión', 'Fuera de servicio', 'Baja',
  ]);

  return (Array.isArray(payload?.items) ? payload.items : [])
    .filter((item: any) => String(item?.nombre || '').trim())
    .map((item: any) => ({
      codigo: String(item.codigo || '').trim(),
      categoria: String(item.categoria || 'OTROS').trim() || 'OTROS',
      nombre: String(item.nombre || '').trim(),
      marca: String(item.marca || '').trim(),
      modelo: String(item.modelo || '').trim(),
      numeroSerie: String(item.numeroSerie || '').trim(),
      matricula: String(item.matricula || '').trim(),
      cantidad: equipmentUnits(item.cantidad),
      tipoGestion: item.tipoGestion === 'lote' ? 'lote' : 'individual',
      estado: validStates.has(String(item.estado || '')) ? String(item.estado) : 'Disponible',
      ubicacionActual: String(item.ubicacionActual || '').trim(),
      detalles: item.detalles && typeof item.detalles === 'object' ? item.detalles : {},
      observaciones: String(item.observaciones || '').trim(),
      activo: true,
    }));
};

export const isInventorySummaryRow = (item: ImportedInventoryItem) =>
  /^(?:resumen|totales|summary|subtotal)(?:\s|$)/.test(normalizeEquipmentText(item.detalles?.['Hoja origen']));

export const buildInventoryImportPlan = (detected: ImportedInventoryItem[], existingItems: InventoryItem[], baseLocation = '') => {
  const summaryRows = detected.filter(isInventorySummaryRow);
  const detailRows = detected.filter(item => !isInventorySummaryRow(item));
  const detailPlan = buildDetailedInventoryImportPlan(detailRows, existingItems, baseLocation);
  const totals = new Map<string,{type:string;declared:number;detail:number;summaryRows:ImportedInventoryItem[]}>();
  for (const item of summaryRows) {
    const type = equipmentSummaryType(item);
    const entry = totals.get(type) || {type,declared:0,detail:0,summaryRows:[]};
    entry.declared += equipmentUnits(item.cantidad);
    entry.summaryRows.push(item);
    totals.set(type,entry);
  }
  // Compare the deduplicated detail in the file, independently of existing database rows.
  const sourcePlan = buildDetailedInventoryImportPlan(detailRows, [], baseLocation);
  for (const row of sourcePlan.rows) {
    if (row.imported.estado === 'Baja' || row.imported.activo === false) continue;
    const type = equipmentSummaryType(row.imported);
    const entry = totals.get(type) || {type,declared:0,detail:0,summaryRows:[]};
    entry.detail += equipmentUnits(row.imported.cantidad);
    totals.set(type,entry);
  }
  const reconciliation = summaryRows.length ? [...totals.values()].sort((a,b)=>a.type.localeCompare(b.type,'es')).map(entry=>({
    type:entry.type, declared:entry.summaryRows.length?entry.declared:null, detail:entry.detail,
    difference:entry.summaryRows.length?entry.detail-entry.declared:null,
    status:!entry.summaryRows.length?'sin resumen':entry.detail===entry.declared?'cuadra':entry.detail===0?'solo resumen':'diferencia',
  })) : [];
  // A summary-only workbook may be a valid stock list. Never treat summary rows as
  // additional stock in a mixed workbook; require review for categories without detail.
  const summaryOnly = summaryRows.length>0 && detailRows.length===0;
  const plan = summaryOnly ? buildDetailedInventoryImportPlan(summaryRows, existingItems,baseLocation) : detailPlan;
  const existingSummary = existingItems.filter(item=>item.activo && item.estado!=='Baja' && isInventorySummaryRow(item));
  const differences = reconciliation.filter(row=>row.status!=='cuadra');
  const summaryCandidates=summaryOnly?[]:summaryRows.filter(item=>item.detalles?.['Revisión necesaria']||reconciliation.some(r=>r.type===equipmentSummaryType(item)&&r.status==='solo resumen')).map(item=>({...item,detalles:{...item.detalles,'Revisión necesaria':'Partida de resumen sin detalle confirmado; importar solo si representa existencias adicionales. '+String(item.detalles?.['Revisión necesaria']||'')}}));
  return {...plan, reconciliation, summaryOnly, summaryRowCount:summaryRows.length,
    existingSummaryCount:existingSummary.length, discrepancies:differences.length,
    review:plan.review + (!summaryOnly?differences.length:0)+summaryCandidates.length,
    reviewRows:[...plan.reviewRows,...summaryCandidates],
  };
};

const buildDetailedInventoryImportPlan = (detected: ImportedInventoryItem[], existingItems: InventoryItem[], baseLocation = '') => {
  const groups = new Map<string, ImportedInventoryItem[]>();
  const identified: ImportedInventoryItem[] = [];
  const blockedKeys = new Set<string>();
  const reviewRows: ImportedInventoryItem[] = [];
  let duplicates = 0;
  for (const raw of detected) {
    if (raw.detalles?.['Revisión necesaria']) { reviewRows.push(raw); continue; }
    const canonical = equipmentType(raw.nombre);
    const nombre = equipmentNameKey(raw.nombre) === equipmentNameKey(canonical) && /^[A-ZÁÉÍÓÚÑ]/.test(canonical) ? canonical : raw.nombre;
    const item = { ...raw, nombre, detalles: nombre !== raw.nombre ? { ...raw.detalles, 'Nombre original Excel': raw.nombre } : raw.detalles,
      cantidad: equipmentUnits(raw.cantidad) };
    if (strongKeys(item).length) {
      const keys = strongKeys(item);
      const matches = identified.filter(previous => strongKeys(previous).some(k => keys.includes(k)));
      if (keys.some(key => blockedKeys.has(key))) { reviewRows.push(item); keys.forEach(key => blockedKeys.add(key)); continue; }
      if (matches.length > 1 || matches.some(previous => conflicts(previous, item) || previous.cantidad !== item.cantidad)) {
        for (const previous of matches) { identified.splice(identified.indexOf(previous), 1); reviewRows.push(previous); strongKeys(previous).forEach(key => blockedKeys.add(key)); }
        keys.forEach(key => blockedKeys.add(key)); reviewRows.push(item); continue;
      }
      if (matches.length === 1) {
        const previous = matches[0];
        const previousDetails=previous.detalles;
        Object.assign(previous, Object.fromEntries(Object.entries(item).filter(([, v]) => v !== '' && v != null)));
        previous.detalles={...previousDetails,...item.detalles,'Registros originales Excel':[...(Array.isArray(previousDetails?.['Registros originales Excel'])?previousDetails['Registros originales Excel']:[previousDetails||{}]),item.detalles||{}]};
        duplicates++;
      } else identified.push(item);
    } else {
      const key = signature(item, baseLocation);
      const group = groups.get(key) || [];
      group.push(item); groups.set(key, group);
    }
  }

  const candidates = identified.filter(item => { if (!strongKeys(item).some(key => blockedKeys.has(key))) return true; reviewRows.push(item); return false; });
  for (const group of groups.values()) {
    // Identical unidentified rows in different sheets could be repeated stock lists.
    const sheets = new Set(group.map(item => String(item.detalles?.['Hoja origen'] || '')));
    if (sheets.size > 1) { reviewRows.push(...group); continue; }
    const cantidad = group.reduce((sum, item) => sum + equipmentUnits(item.cantidad), 0);
    if (new Set(group.map(item => item.estado)).size > 1) { reviewRows.push(...group); continue; }
    candidates.push({ ...group[0], cantidad, tipoGestion: cantidad > 1 ? 'lote' : group[0].tipoGestion,
      detalles: { ...group[0].detalles, 'Filas origen': group.map(item => item.detalles?.['Fila origen']).filter(Boolean).join(', '), ...(group.length>1?{'Registros originales Excel':group.map(item=>item.detalles||{})}:{}) } });
  }

  const rows: InventoryImportPlanRow[] = [];
  const used = new Set<string>();
  for (const imported of candidates) {
    const keys = strongKeys(imported);
    const exact = existingItems.filter(item => strongKeys(item).some(k => keys.includes(k)));
    const similar = existingItems.filter(item => signature(item, baseLocation) === signature(imported, baseLocation));
    const matches = exact.length ? exact : keys.length ? similar.filter(item => !strongKeys(item).length) : similar;
    if (matches.length > 1 || matches.some(item => !item.activo || item.estado === 'Baja' || conflicts(item, imported) || used.has(item.id))) {
      reviewRows.push(imported); continue;
    }
    const existing = matches[0];
    const sameNameModel = (item: Partial<InventoryItem>) =>
      equipmentNameKey(item.nombre) === equipmentNameKey(imported.nombre) &&
      normalize(item.marca) === normalize(imported.marca) && normalize(item.modelo) === normalize(imported.modelo);
    if (!existing && !keys.length && !imported.ubicacionActual && existingItems.some(sameNameModel)) {
      reviewRows.push(imported); continue;
    }
    // An unidentified row cannot safely overwrite a separately tracked individual.
    if (existing && (!keys.length && strongKeys(existing).length || !exact.length && keys.length)) {
      reviewRows.push(imported); continue;
    }
    // Never assume a partial import is evidence that units have disappeared.
    if (existing && !keys.length && existing.cantidad > equipmentUnits(imported.cantidad)) {
      reviewRows.push(imported); continue;
    }
    if (existing) used.add(existing.id);
    rows.push({ key: inventoryIdentityKey(imported), imported, existing });
  }
  return { rows, creates: rows.filter(row => !row.existing).length,
    updates: rows.filter(row => Boolean(row.existing)).length, review: reviewRows.length, reviewRows, duplicates };
};

const mergeItem = (existing: InventoryItem | undefined, imported: ImportedInventoryItem, baseLocation: string) => ({
  ...(existing || {}),
  ...(existing?.id ? { id: existing.id } : {}),
  codigo: imported.codigo || existing?.codigo || '',
  categoria: imported.categoria || existing?.categoria || 'OTROS',
  nombre: imported.nombre || existing?.nombre || 'Equipo sin nombre',
  marca: imported.marca || existing?.marca || null,
  modelo: imported.modelo || existing?.modelo || null,
  numeroSerie: imported.numeroSerie || existing?.numeroSerie || null,
  matricula: imported.matricula || existing?.matricula || null,
  cantidad: Math.max(1, Number(imported.cantidad || existing?.cantidad || 1)),
  tipoGestion: imported.tipoGestion === 'lote' ? 'lote' as const : (existing?.tipoGestion || 'individual' as const),
  estado: existing?.estado || imported.estado || 'Disponible',
  ubicacionActual: existing?.ubicacionActual || imported.ubicacionActual || baseLocation,
  obraActualId: existing?.obraActualId || null,
  responsableActual: existing?.responsableActual || null,
  detalles: { ...(existing?.detalles || {}), ...((imported.detalles as Record<string, unknown>) || {}) },
  observaciones: imported.observaciones || existing?.observaciones || null,
  activo: existing?.activo ?? imported.estado !== 'Baja',
});

export const applyInventoryImportPlan = async (parkId: string, baseLocation: string, rows: InventoryImportPlanRow[]) => {
  let created = 0;
  let updated = 0;
  let failed = 0;
  const queue = rows.slice();
  const runners = Array.from({ length: Math.min(8, Math.max(1, queue.length)) }, async () => {
    while (queue.length) {
      const row = queue.shift();
      if (!row) break;
      try {
        await saveInventoryItem(parkId, mergeItem(row.existing, row.imported, baseLocation), baseLocation);
        if (row.existing) updated += 1;
        else created += 1;
      } catch (error) {
        reportOperationalError('[inventory-excel-import] No se pudo guardar una fila', error);
        failed += 1;
      }
    }
  });
  await Promise.all(runners);
  return { created, updated, failed };
};

export type InventoryReviewDecision = {action:'new'|'update'|'duplicate'|'ignore'; item:ImportedInventoryItem; existingId?:string};
export function resolveInventoryReview(plan:ReturnType<typeof buildInventoryImportPlan>, decisions:InventoryReviewDecision[], existing:InventoryItem[], acceptedDifferences:string[]) {
  if(decisions.length!==plan.reviewRows.length) throw new Error('Resuelve todas las filas pendientes.');
  const unresolved=plan.reconciliation.filter(r=>r.status!=='cuadra'&&!plan.summaryOnly&&!acceptedDifferences.includes(r.type));
  if(unresolved.length) throw new Error('Confirma todas las diferencias del resumen.');
  const rows=plan.rows.slice();
  const used=new Set(rows.map(r=>r.existing?.id).filter(Boolean));
  for (const decision of decisions) {
    if(decision.action==='ignore'||decision.action==='duplicate') continue;
    const item=decision.item;
    if(!item.nombre.trim()||item.nombre==='Fila sin identificar'||!item.categoria.trim()||!Number.isSafeInteger(item.cantidad)||Number(item.cantidad)<=0) throw new Error('Confirma nombre, categoría y cantidad positiva de cada equipo.');
    const {['Revisión necesaria']:ignored,...details}=item.detalles||{};
    const imported={...item,detalles:{...details,'Revisión manual':'Confirmada'},tipoGestion:Number(item.cantidad)>1?'lote' as const:'individual' as const};
    const target=decision.action==='update'?existing.find(i=>i.id===decision.existingId):undefined;
    if(decision.action==='update'&&(!target||!target.activo||target.estado==='Baja'||used.has(target.id))) throw new Error('Selecciona una ficha activa que no esté ya asignada a otra fila.');
    if (target && conflicts(target,imported)) throw new Error('Los identificadores de la ficha seleccionada son incompatibles.');
    const keys=strongKeys(imported);
    if(existing.some(i=>i.id!==target?.id&&strongKeys(i).some(k=>keys.includes(k)))||rows.some(r=>strongKeys(r.imported).some(k=>keys.includes(k)))) throw new Error('Código, serie o matrícula repetidos: corrige el identificador o confirma que es duplicado.');
    if(target) used.add(target.id);
    rows.push({key:inventoryIdentityKey(imported),imported,existing:target});
  }
  return rows;
}


// Automatic mode: preserve every detail row, without requiring a manual decision.
// Only identical source records or unambiguous identifiers may be merged.
export function buildAutomaticInventoryImportPlan(detected:ImportedInventoryItem[],existing:InventoryItem[],baseLocation='') {
  const details=detected.filter(i=>!isInventorySummaryRow(i));
  const summary=detected.filter(isInventorySummaryRow);
  const rows:InventoryImportPlanRow[]=[];
  const notices:string[]=[];
  const used=new Set<string>();
  const sourceKey=(i:Partial<InventoryItem>)=>{
    const d=i.detalles||{};
    return String(d['Clave origen automática']||'');
  };
  const makeKey=(i:ImportedInventoryItem)=>JSON.stringify([i.detalles?.['Hoja origen']||'',i.detalles?.['Fila origen']||'',i.detalles?.['Celdas originales']||'',i.nombre,i.codigo,i.numeroSerie,i.matricula,i.cantidad,i.marca,i.modelo]);
  const counts=new Map<string,number>();
  const add=(raw:ImportedInventoryItem)=>{
    const original=raw.detalles?.['Nombre original Excel'];
    const nombre=raw.nombre==='Fila sin identificar'?(String(original||'').trim()||'Equipo sin identificar · '+String(raw.detalles?.['Hoja origen']||'Excel')+' · fila '+String(raw.detalles?.['Fila origen']||'?')):raw.nombre;
    const key=makeKey(raw);
    const item:ImportedInventoryItem={...raw,nombre,cantidad:equipmentUnits(raw.cantidad),detalles:{...raw.detalles,'Clave origen automática':key}};
    const keys=strongKeys(item);
    const exact=existing.filter(i=>!used.has(i.id)&&i.activo&&i.estado!=='Baja'&&sourceKey(i)===key);
    const identified=keys.length?existing.filter(i=>!used.has(i.id)&&i.activo&&i.estado!=='Baja'&&strongKeys(i).some(k=>keys.includes(k))&&!conflicts(i,item)&&equipmentSummaryType(i)===equipmentSummaryType(item)):[];
    const target=exact.length===1?exact[0]:identified.length===1?identified[0]:undefined;
    const repeated=rows.find(r=>sourceKey(r.imported)===key);
    if(repeated)return;
    const sameIdentity=rows.find(r=>keys.length&&strongKeys(r.imported).some(k=>keys.includes(k))&&!conflicts(r.imported,item)&&equipmentSummaryType(r.imported)===equipmentSummaryType(item)&&r.imported.cantidad===item.cantidad);
    if(sameIdentity){
      sameIdentity.imported.detalles={...sameIdentity.imported.detalles,'Registros originales Excel':[...(Array.isArray(sameIdentity.imported.detalles?.['Registros originales Excel'])?sameIdentity.imported.detalles['Registros originales Excel']:[sameIdentity.imported.detalles||{}]),item.detalles||{}]};
      return;
    }
    if(item.detalles?.['Revisión necesaria'])notices.push(nombre+': '+String(item.detalles['Revisión necesaria']));
    if(!target&&(identified.length>1||existing.some(i=>keys.some(k=>strongKeys(i).includes(k)))))notices.push(nombre+': identificador coincidente; se conserva como ficha independiente sin sobrescribir.');
    if(target)used.add(target.id);
    rows.push({key,imported:item,existing:target});
    if(item.estado!=='Baja'&&item.activo!==false){const type=equipmentSummaryType(item);counts.set(type,(counts.get(type)||0)+equipmentUnits(item.cantidad));}
  };
  details.forEach(add);
  // A summary is a control total, never additional stock if the detail covers it.
  const groups=new Map<string,ImportedInventoryItem[]>();
  for(const item of summary){const t=equipmentSummaryType(item);groups.set(t,[...(groups.get(t)||[]),item]);}
  for(const [type,group] of groups){
    const declared=group.reduce((n,i)=>n+equipmentUnits(i.cantidad),0),detail=counts.get(type)||0;
    if(!detail){group.forEach(add);continue;}
    if(declared!==detail)notices.push(type+': resumen '+declared+' · detalle '+detail+'; prevalece el detalle.');
    const first=rows.find(r=>equipmentSummaryType(r.imported)===type);
    if(first)first.imported.detalles={...first.imported.detalles,'Resumen original Excel':group.map(i=>({...i,detalles:i.detalles||{}}))};
  }
  return {rows,notices,creates:rows.filter(r=>!r.existing).length,updates:rows.filter(r=>r.existing).length};
}
