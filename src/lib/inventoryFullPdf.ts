import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { equipmentType, equipmentUnits } from './inventoryEquipmentTypes';
import type {
  InventoryPark, InventoryParkShare, InventoryItem, InventoryMovement,
  InventoryMaintenance, InventoryDocument,
} from '../services/inventoryService';
import { applyInstitutionalPdfStandard, applyPdfCopyrightStamp, renderInstitutionalReportHeader, renderInstitutionalSectionTitle } from './exportUtils';

type Snapshot = {
  exportedAt: string;
  items: InventoryItem[];
  movements: InventoryMovement[];
  maintenance: InventoryMaintenance[];
  documents: InventoryDocument[];
  shares: InventoryParkShare[];
};
const blue: [number,number,number] = [0,84,142];
const fmt = (value?: string | null) => value ? new Date(value).toLocaleString('es-ES') : '-';
const str = (value: unknown): string => value == null || value === '' ? '-' : typeof value === 'object' ? JSON.stringify(value) : String(value);
const isActive = (item: InventoryItem) => item.activo && item.estado !== 'Baja';
const units = (list: InventoryItem[]) => list.reduce((sum, item) => sum + equipmentUnits(item.cantidad), 0);
const safe = (s: string) => s.replace(/[^a-z0-9_-]+/gi, '_').slice(0,60);

export function buildInventoryParkFullPdf(park: InventoryPark, snapshot: Snapshot) {
  const pdf = new jsPDF({ compress: true, unit: 'mm', format: 'a4' });
  const title = 'Informe general del parque de herramientas y maquinaria';
  const subtitle = `${park.zona} · ${park.nombre}`;
  const pageHeader = () => renderInstitutionalReportHeader(pdf,title,subtitle,{subtitle:'DESARROLLO LOCAL · GESTIÓN DE FONDOS PROFEA'});
  pageHeader();
  let y = 45;
  const newPage = () => { pdf.addPage(); pageHeader(); y = 45; };
  const section = (name: string) => {
    if(y>250)newPage();
    y=renderInstitutionalSectionTitle(pdf,name,y,{x:14,width:182});
  };
  const table = (head: string[], body: (string|number)[][], sizes?: Record<number,{cellWidth:number}>) => {
    autoTable(pdf,{
      startY:y,
      head:[head],
      body:body.length?body:[['Sin registros',...head.slice(1).map(()=>'-')]],
      theme:'grid',
      styles:{fontSize:7.1,cellPadding:2,overflow:'linebreak',valign:'top'},
      headStyles:{fillColor:blue,textColor:255,fontStyle:'bold'},
      alternateRowStyles:{fillColor:[241,247,252]},
      columnStyles:sizes,
      margin:{top:45,left:14,right:14,bottom:19},
      rowPageBreak:'avoid',
      showHead:'everyPage',
      didDrawPage:(data)=>{if(data.pageNumber>1)pageHeader();},
    });
    y=((pdf as any).lastAutoTable?.finalY||y+15)+7;
  };

  // Page 1 (and continuation pages if necessary): quantities, not record counts.
  const active = snapshot.items.filter(isActive);
  const inactive = snapshot.items.filter(i => !isActive(i));
  const counts = new Map<string, { active: number; inactive: number }>();
  for (const item of snapshot.items) {
    const type = equipmentType(item.nombre);
    const count = counts.get(type) || { active: 0, inactive: 0 };
    if (isActive(item)) count.active += equipmentUnits(item.cantidad);
    else count.inactive += equipmentUnits(item.cantidad);
    counts.set(type, count);
  }
  const totals = Array.from(counts.entries()).sort(([a],[b]) => a.localeCompare(b,'es'));
  section('1. Resumen de unidades por tipo de equipo');
  pdf.setFont('helvetica','normal');
  pdf.setFontSize(9);
  pdf.setTextColor(50,65,82);
  pdf.text('Fecha de corte: ' + fmt(snapshot.exportedAt),14,y);
  y+=6;
  pdf.setFont('helvetica','bold');
  pdf.text('TOTAL ACTIVO: ' + units(active) + ' unidades   |   Tipos activos: ' + totals.filter(([, count])=>count.active>0).length + '   |   Bajas: ' + units(inactive) + ' unidades',14,y,{maxWidth:182});
  y+=8;
  table(['Tipo de herramienta o maquinaria','Activas (ud.)','Bajas (ud.)','Total (ud.)'],[
    ...totals.map(([type,count])=>[type,count.active,count.inactive,count.active+count.inactive]),
    ['TOTAL GENERAL',units(active),units(inactive),units(snapshot.items)],
  ],{0:{cellWidth:107},1:{cellWidth:25},2:{cellWidth:25},3:{cellWidth:25}});
  if(y>258)newPage();
  pdf.setFont('helvetica','normal');
  pdf.setFontSize(8);
  pdf.setTextColor(60,72,88);
  pdf.text('Las cantidades incluyen las unidades de cada lote. Las bajas se separan del inventario activo.',14,y,{maxWidth:182});

  // The detailed inventory always begins on a fresh page after the summary.
  newPage();
  section('2. Inventario detallado · todas las herramientas y máquinas');
  const sortedItems=snapshot.items.slice().sort((a,b)=>
    Number(isActive(b))-Number(isActive(a)) ||
    equipmentType(a.nombre).localeCompare(equipmentType(b.nombre),'es') ||
    a.codigo.localeCompare(b.codigo,'es',{numeric:true}) || a.id.localeCompare(b.id));
  const names=new Map(snapshot.items.map(i=>[i.id,[i.codigo,i.nombre].filter(Boolean).join(' · ')]));
  const shareNames=new Map(snapshot.shares.filter(s=>s.userId).map(s=>[s.userId!,s.displayName]));
  const field=(label:string,value:unknown)=>label+': '+str(value);
  table(['Identificación','Datos técnicos','Situación y asignación','Observaciones y detalles'],sortedItems.map(i=>[
    [
      i.nombre + (isActive(i)?'':' (BAJA)'),
      field('Código',i.codigo),
      field('Tipo',equipmentType(i.nombre)),
      field('Categoría',i.categoria),
      field('Cantidad (ud.)',equipmentUnits(i.cantidad)),
      field('Gestión',i.tipoGestion==='lote'?'Lote':'Individual'),
    ].join('\n'),
    [
      field('Marca',i.marca),
      field('Modelo',i.modelo),
      field('Nº de serie',i.numeroSerie),
      field('Matrícula',i.matricula),
    ].join('\n'),
    [
      field('Estado',i.estado),
      field('Activo',isActive(i)?'Sí':'No'),
      field('Ubicación',i.ubicacionActual),
      field('Obra (referencia)',i.obraActualId),
      field('Responsable de uso',i.responsableActual ? shareNames.get(i.responsableActual) || i.responsableActual : null),
      field('Supervisor',i.supervisorResponsableNombre || (i.supervisorResponsableId ? shareNames.get(i.supervisorResponsableId) || i.supervisorResponsableId : null)),
      field('Alta',fmt(i.createdAt)),
      field('Actualización',fmt(i.updatedAt)),
    ].join('\n'),
    [
      field('Observaciones',i.observaciones),
      ...Object.entries(i.detalles || {}).map(([key,value])=>field(key,value)),
    ].join('\n'),
  ]),{0:{cellWidth:47},1:{cellWidth:35},2:{cellWidth:53},3:{cellWidth:47}});

  newPage();
  section('3. Identificación del parque');
  table(['Dato','Información'],[
    ['Zona',park.zona],['Parque',park.nombre],['Descripción',str(park.descripcion)],
    ['Coordinación del parque',str(park.coordinatorEmail)],
    ['Titularidad del acceso',park.isOwned===false?'Parque compartido':'Parque propio'],
    ['Registros activos',active.length],['Registros de baja',inactive.length],
    ['Movimientos',snapshot.movements.length],['Mantenimientos',snapshot.maintenance.length],['Documentos',snapshot.documents.length],
  ],{0:{cellWidth:55}});
  section('4. Supervisores y personas con acceso');
  table(['Nombre','Rol','Acceso','Titular'],snapshot.shares.map(s=>[
    s.displayName,s.role,s.status==='accepted'?'Aceptado':'Pendiente',s.isOwner?'Sí':'No',
  ]));
  section('5. Histórico de movimientos y cambios de estado registrados');
  table(['Fecha','Equipo','Movimiento','Origen / destino','Responsable'],snapshot.movements.slice().sort((a,b)=>a.createdAt.localeCompare(b.createdAt)).map(m=>[
    fmt(m.createdAt),names.get(m.itemId)||m.itemId,m.tipo,
    `${m.origen||'-'} → ${m.destino||'-'}${m.estadoAnterior||m.estadoNuevo?` · ${m.estadoAnterior||'-'} / ${m.estadoNuevo||'-'}`:''}`,
    str(m.createdByName||m.createdBy||m.responsableId),
  ]),{0:{cellWidth:30},1:{cellWidth:41},2:{cellWidth:28},3:{cellWidth:62},4:{cellWidth:21}});
  section('6. Mantenimientos y revisiones');
  table(['Equipo','Tipo','Fecha','Próxima revisión','Proveedor / técnico','Observaciones'],snapshot.maintenance.map(m=>[
    names.get(m.itemId)||m.itemId,m.tipo,m.fecha,str(m.proximaRevision),
    [m.proveedor,m.mechanicName].filter(Boolean).join(' · ')||'-',str(m.observaciones),
  ]));
  section('7. Documentación registrada');
  table(['Equipo','Documento','Archivo','Emisión','Caducidad'],snapshot.documents.map(d=>[
    names.get(d.itemId)||d.itemId,d.documentType,d.fileName,str(d.issueDate),str(d.expiryDate),
  ]));

  if(y>248)newPage();
  section('8. Alcance y advertencias de trazabilidad');
  pdf.setFontSize(8);
  pdf.setTextColor(60,72,88);
  const note='El documento refleja los datos y acontecimientos conservados por GestionProfea hasta el momento de exportación. No acredita acontecimientos previos al alta del sistema ni modificaciones que no se hayan registrado en el historial. Los documentos adjuntos se inventarían por referencia, sin incorporar automáticamente su contenido íntegro.';
  const lines=pdf.splitTextToSize(note,182);
  pdf.text(lines,14,y);
  applyInstitutionalPdfStandard(pdf);
  applyPdfCopyrightStamp(pdf);
  return pdf;
}

export async function exportInventoryParkFullPdf(park: InventoryPark, snapshot: Snapshot) {
  const pdf = buildInventoryParkFullPdf(park, snapshot);
  const filename=`PARQUE_COMPLETO_${safe(park.zona)}_${snapshot.exportedAt.slice(0,10)}.pdf`;
  pdf.save(filename);
  return filename;
}
