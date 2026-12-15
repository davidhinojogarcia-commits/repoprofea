// Deterministic catalogue: classify independently of the equipment identity.
export const normalizeEquipmentText = (value: unknown) => String(value ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();

const types: [string, RegExp][] = [
  ['Autohormigonera', /^auto ?hormigoneras?\b/],
  ['Hormigonera', /^(?:horm|hormig|hormigoneras?|mezcladoras? de hormigon)\b/],
  ['Martillo eléctrico', /^mart(?:illo)?s? compresor(?:es)? elec(?:trico)?s?\b/],
  ['Taladro', /^martillos? taladros?\b/],
  ['Martillo eléctrico', /^(?:mart(?:illo)?s? (?:elec(?:trico)?s?|electricos?|demo(?:ledor)?(?:es)?|percutor(?:es)?)|picadoras? electricas?|martillos? demoledores?)\b/],
  ['Martillo neumático', /^mart(?:illo)?s? neum(?:atico)?s?\b/],
  ['Martillo compresor', /^mart(?:illo)?s? compresor(?:es)?\b/],
  ['Martillo', /^martillos?\b/],
  ['Amoladora / radial', /^(?:rad(?:ial)?(?:es)?|amol(?:adora)?s?|esmeriladoras?)\b/],
  ['Taladro', /^(?:taladros?|talad|tal)\b/],
  ['Atornillador', /^(?:atornilladores?|atornillador|atorn)\b/],
  ['Generador', /^(?:generadores?|generador|grupo(?:s)? electrogenos?|gen)\b/],
  ['Compresor', /^(?:compresores?|compresor|compres)\b/],
  ['Vibrador de hormigón', /^(?:vibradores?|vibrador|vibro|vibr)\b/],
  ['Bandeja vibrante', /^(?:bandejas? (?:vibrantes?|compactadoras?)|placas? vibrantes?|compactadoras? de placa)\b/],
  ['Pisón compactador', /^(?:pison(?:es)?|rana(?:s)? compactadora(?:s)?)\b/],
  ['Dúmper', /^(?:dumpers?|dumper|dumpe?r)\b/],
  ['Retroexcavadora', /^(?:retroexcavadoras?|retro)\b/],
  ['Excavadora', /^excavadoras?\b/],
  ['Miniexcavadora', /^(?:miniexcavadoras?|mini excavadoras?)\b/],
  ['Carretilla elevadora', /^(?:carretillas? elevadoras?|toros? mecanicos?)\b/],
  ['Carretilla', /^carretillas?\b/],
  ['Motosierra', /^moto ?sierras?\b/],
  ['Desbrozadora', /^(?:desbrozadoras?|desbroz)\b/],
  ['Sierra circular', /^sierras? circulares?\b/],
  ['Sierra de calar', /^sierras? de calar\b/],
  ['Cortadora de pavimento', /^(?:cortadoras? de pavimento|cortadoras? de asfalto|cortadoras? de juntas|maquinas? (?:de )?corte asfalto)\b/],
  ['Cortadora de azulejos', /^(?:cortadoras? de azulejos|cortadoras? de ceramica|maquinas? (?:de )?corte azulejos?)\b/],
  ['Soldadora', /^(?:soldadoras?|equipos? de soldadura)\b/],
  ['Hidrolimpiadora', /^(?:hidrolimpiadoras?|hidrolavadoras?)\b/],
  ['Bomba de achique', /^bombas? (?:de )?achique(?: agua)?\b/],
  ['Bomba de agua', /^(?:bombas? de agua|motobombas?)\b/],
  ['Batidora / mezcladora de mortero', /^(?:batidoras?|mezcladoras? electricas?|mezcladoras? de mortero)\b/],
  ['Cuadro eléctrico', /^cuadros? (?:de luz|elect(?:rico)?s?)\b/],
  ['Fratasadora', /^fratasadoras?\b/],
  ['Regla vibradora', /^reglas? vibradoras?\b/],
  ['Rozadora', /^(?:rozadoras?|maquinas? de regolas)\b/],
  ['Montacargas', /^(?:montacargas|montecargas)\b/],
  ['Rulo de lanza', /^rulos? (?:de )?lanza\b/],
  ['Pasarela', /^pasarelas?\b/],
  ['Tubo de desescombro', /^tubos? (?:de )?desescombro\b/],
  ['Tronzadora', /^tronzadoras?\b/],
  ['Pistola de impacto', /^pistolas? de impacto\b/],
  ['Mesa de corte con agua', /^(?:mesas? (?:de )?corte (?:con )?agua|maquinas? de agua corte)\b/],
  ['Mesa de corte de madera', /^mesas? (?:de )?corte (?:de )?madera\b/],
  ['Contenedor / caseta de obra', /^(?:contenedor(?:es)?|casetas? de obras?)\b/],
  ['Valla leonera', /^vallas? leoneras?\b/],
  ['Valla peatonal', /^vallas? (?:corte )?peatonal(?:es)?\b/],
  ['Valla de cerramiento', /^vallas? (?:de )?cerramiento\b/],
  ['Valla', /^vallas?\b/],
  ['WC portátil', /^wc portatil(?:es)?\b/],
  ['Trituradora de madera', /^trituradoras? de madera\b/],
  ['Camión', /^camion(?:es)?\b/],
  ['Furgoneta', /^furgon(?:eta)?s?\b/],
  ['Tractor', /^tractor(?:es)?\b/],
  ['Pala', /^palas?\b/],
  ['Pico', /^picos?\b/],
  ['Azada', /^azadas?\b/],
  ['Rastrillo', /^rastrillos?\b/],
  ['Llave', /^llaves?\b/],
  ['Destornillador', /^destornillador(?:es)?\b/],
  ['Alicate', /^alicates?\b/],
  ['Nivel', /^nivel(?:es)?\b/],
  ['Escalera', /^escaleras?\b/],
  ['Andamio', /^andamios?\b/],
  ['Puntal', /^puntal(?:es)?\b/],
];
export const knownEquipmentType = (value:unknown):string|null => {
  const clean=normalizeEquipmentText(value);
  return types.find(([label])=>normalizeEquipmentText(label)===clean)?.[0] || types.find(([,pattern])=>pattern.test(clean))?.[0] || null;
};
export function recognizeInventoryEquipment(name:unknown,sheet:unknown,category:unknown,description:unknown) {
  const original=String(name??'').trim();
  const normalized=normalizeEquipmentText(original);
  const primary=knownEquipmentType(original);
  const context=[sheet,category,description].map(knownEquipmentType).filter((t):t is string=>Boolean(t));
  const distinct=[...new Set(context)];
  const generic= /^(?:horm|hormig|mart|martillo|valla|bomba|maquina|equipo|herramienta|material|sin identificar|fila sin identificar)(?:\s|$)/.test(normalized);
  const compatible=(a:string,b:string)=>a===b||(a==='Martillo'&&b.startsWith('Martillo '))||(a==='Valla'&&b.startsWith('Valla '));
  if(primary&&distinct.some(t=>!compatible(primary,t)&&!compatible(t,primary))) return {type:primary,name:original,reason:'El nombre y el contexto apuntan a tipos de equipo diferentes: '+[primary,...distinct].join(' / ')};
  const type=primary&&generic?distinct.find(t=>compatible(primary,t)&&t!==primary)||primary:primary|| (distinct.length===1?distinct[0]:null);
  if(!type)return {type:null,name:original||'Fila sin identificar',reason:'No se identifica con seguridad el tipo de herramienta'};
  if(!primary&&distinct.length>1)return {type,name:original||type,reason:'Hay varios tipos de equipo posibles'};
  if(!primary&&!generic&&original)return {type,name:type,reason:'El nombre original no coincide claramente con el tipo sugerido por la hoja o categoría'};
  const suffix=primary?normalized.replace(types.find(([label,pattern])=>label===primary&&pattern.test(normalized))?.[1]||/$^/,'').trim():'';
  const display=primary&&suffix&&!generic?original:type;
  return {type,name:display,reason:undefined};
}
export const equipmentType = (name: unknown): string => {
  const clean = normalizeEquipmentText(name);
  const canonical = types.find(([label]) => normalizeEquipmentText(label) === clean);
  if (canonical) return canonical[0];
  return types.find(([, pattern]) => pattern.test(clean))?.[0] || clean || 'Sin identificar';
};
// For matching, preserve trailing specifications, not just the broad family.
export const equipmentNameKey = (name: unknown): string => {
  const clean = normalizeEquipmentText(name);
  if (types.some(([label]) => normalizeEquipmentText(label) === clean)) return clean;
  const match = types.find(([, pattern]) => pattern.test(clean));
  return match ? normalizeEquipmentText(match[0]) + clean.replace(match[1], '') : clean;
};
export const equipmentUnits = (value: unknown): number => {
  const n = Number(value ?? 1);
  return Number.isSafeInteger(n) && n > 0 ? n : 1;
};
// Category disambiguation is restricted to confirmed inventory names; it does not change item identity.
export const equipmentSummaryType = (item: { nombre: string; categoria?: string }): string => {
  const name = normalizeEquipmentText(item.nombre);
  const category = normalizeEquipmentText(item.categoria);
  if (category === 'pasarela' && /^(amarilla|cuadrada|bandillas)$/.test(name)) return 'Pasarela';
  if (category === 'andamios' && name === 'completo europeo') return 'Andamio';
  if (category === 'valla leonera' && /^vallas?$/.test(name)) return 'Valla leonera';
  if (category === 'martillo compresor electrico' && /^martillos? compresor\b/.test(name)) return 'Martillo eléctrico';
  return equipmentType(item.nombre);
};
export const summarizeEquipment = (items: readonly { nombre: string; categoria?: string; cantidad: number; activo: boolean; estado: string }[]) => {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (!item.activo || item.estado === 'Baja') continue;
    const type = equipmentSummaryType(item);
    counts.set(type, (counts.get(type) || 0) + equipmentUnits(item.cantidad));
  }
  return Array.from(counts, ([type, quantity]) => ({ type, quantity }))
    .sort((a, b) => b.quantity - a.quantity || a.type.localeCompare(b.type, 'es'));
};
