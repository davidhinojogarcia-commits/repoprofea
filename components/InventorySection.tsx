import { reportOperationalError } from '../src/lib/operationalLog';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import ModalPortal from './ModalPortal';
import { InventoryInvitationLink } from './InventoryInvitationLink';
import { InventoryUsageBadge } from './InventoryUsageBadge';
import { sendInventoryBreakdownWithConnectedGmail,beginGmailOAuth } from '../src/lib/gmailConnection';
import { supabase } from '../src/lib/supabase';
import { filterInventoryItems, inventoryIsInUse, inventorySupervisors, inventorySupervisorColor, inventorySupervisorLabel,inventoryResponsibility } from '../src/lib/inventoryUsage';
import {
  AlertTriangle,
  Boxes,
  Camera,
  CircleDot,
  ClipboardList,
  Download,
  Edit3,
  FileCheck2,
  FileDown,
  FolderOpen,
  History,
  Mail,
  MapPinned,
  Navigation,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Share2,
  Stethoscope,
  Trash2,
  Truck,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { PageHeader } from './ui/PageHeader';
import { exportInventoryStatusPdf } from '../src/lib/inventoryPdf';
import { equipmentUnits, summarizeEquipment } from '../src/lib/inventoryEquipmentTypes';
import { analyzeInventoryExcel, applyInventoryImportPlan, buildAutomaticInventoryImportPlan, buildInventoryImportPlan, resolveInventoryReview, type InventoryReviewDecision, type ImportedInventoryItem } from '../src/lib/inventoryExcelImport';
import {
  INVENTORY_ZONES,
  MACHINE_DOCUMENT_TYPES,
  InventoryDocument,
  InventoryItem,
  InventoryMaintenance,
  InventoryMovement,
  InventoryPark,
  InventoryParkInvitation,
  InventoryParkShare,
  addInventoryDocument,
  addInventoryMaintenance,
  createInventoryDocumentMailLinks,
  createInventoryParkInvitation,
  deleteInventoryDocument,
  deleteInventoryMovement,
  deleteInventoryItems,
  ensureInventoryReady,
  listInventoryDocuments,
  listInventoryExportSnapshot,
  listInventoryItems,
  listInventoryMaintenance,
  listInventoryMovements,
  listInventoryParkInvitations,
  listInventoryParkShares,
  listInventoryParks,
  parkBaseLocation,
  registerInventoryMovement,
  respondInventoryParkInvitation,
  revokeInventoryParkMember,
  saveInventoryItem,
  sendInventoryParkInvitationEmail,
  softDeleteInventoryItem,
  updateInventoryMovement,
  updateInventoryPark,
  uploadInventoryDocuments,
  uploadInventoryPhotos,
} from '../src/services/inventoryService';

interface InventorySectionProps { savedObras: string[]; }
type Tab = 'resumen' | 'inventario' | 'movimientos' | 'mantenimiento' | 'documentacion' | 'trazabilidad';

const STATUS_OPTIONS = ['Disponible', 'Asignada a obra', 'En traslado', 'Averiada', 'En reparación', 'Pendiente de revisión', 'Fuera de servicio', 'Baja'];
const MOVEMENT_TYPES = ['Salida a obra', 'Traslado', 'Devolución a nave', 'Avería', 'Envío a reparación', 'Regreso de reparación', 'Cambio de estado'];
const REQUIRED_MACHINE_DOCS = ['Marcado CE / placa identificativa', 'Declaración CE de conformidad', 'Manual de instrucciones', 'Revisión / comprobación periódica'];
const BREAKDOWN_NOTICE = '[Aviso mantenimiento preparado]';
const inputClass = 'w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm';

const supervisorColor = inventorySupervisorColor;
const supervisorAccessLabel = inventorySupervisorLabel;
const itemSupervisor = inventoryResponsibility;

const statusClass = (status: string) => {
  const s = (status || '').toLowerCase();
  if (s.includes('aver') || s.includes('fuera') || s.includes('baja')) return 'bg-red-100 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800';
  if (s.includes('repar') || s.includes('revisión')) return 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
  if (s.includes('obra') || s.includes('traslado')) return 'bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800';
  return 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
};

const equipmentLabel = (item: InventoryItem) => {
  const id = item.matricula || item.numeroSerie;
  const model = [item.marca, item.modelo].filter(Boolean).join(' ');
  return [item.codigo, item.nombre, model || null, id || null].filter(Boolean).join(' · ');
};


const Field = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="block min-w-0"><span className="block text-[10px] uppercase tracking-wider font-black text-slate-400 mb-1.5">{label}</span>{children}</label>;
const Modal = ({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) => <ModalPortal label={title}><div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"><div role="dialog" aria-modal="true" aria-label={title} className="w-full sm:max-w-3xl max-h-[94vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl"><div className="sticky top-0 z-10 flex items-center justify-between p-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur"><h3 className="font-black pr-3">{title}</h3><button onClick={onClose} className="w-10 h-10 grid place-items-center rounded-xl bg-slate-100 dark:bg-slate-800"><X className="w-5 h-5" /></button></div><div className="p-4 sm:p-5">{children}</div></div></div></ModalPortal>;
const Action = ({ title, onClick, icon, danger = false }: { title: string; onClick: () => void; icon: React.ReactNode; danger?: boolean }) => <button type="button" title={title} onClick={onClick} className={`w-10 h-10 sm:w-8 sm:h-8 grid place-items-center rounded-xl sm:rounded-lg border transition-colors [&>svg]:w-4 [&>svg]:h-4 ${danger ? 'border-red-200 text-red-600 bg-red-50/60 dark:border-red-900 dark:bg-red-950/20' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800'}`}>{icon}</button>;
const Kpi = ({ label, value }: { label: string; value: number }) => <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3"><div className="text-xl font-black">{value}</div><div className="text-[9px] sm:text-[10px] break-words uppercase tracking-wider font-bold text-slate-400">{label}</div></div>;

export const InventorySection: React.FC<InventorySectionProps> = ({ savedObras }) => {
  const [tab, setTab] = useState<Tab>('resumen');
  const [parks, setParks] = useState<InventoryPark[]>([]);
  const [park, setPark] = useState<InventoryPark | null>(null);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [deleteSelectionMode,setDeleteSelectionMode]=useState(false);
  const [deleteSelection,setDeleteSelection]=useState<string[]>([]);
  const [deleteTarget,setDeleteTarget]=useState<{parkId:string;parkName:string;entries:InventoryItem[];mode:'individual'|'selected'|'complete'}|null>(null);
  const [deletePhrase,setDeletePhrase]=useState('');
  const [deleteBusy,setDeleteBusy]=useState(false);
  const [deleteNotice,setDeleteNotice]=useState<{error:boolean;message:string}|null>(null);
  const deleteRequest=useRef(false);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [maintenance, setMaintenance] = useState<InventoryMaintenance[]>([]);
  const [documents, setDocuments] = useState<InventoryDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actorId,setActorId]=useState('');
  const [breakdownNotice,setBreakdownNotice]=useState<{movementId:string;message:string;code?:string;sent?:boolean}|null>(null);
  const [breakdownSending,setBreakdownSending]=useState(false);
  const breakdownRequest=useRef(false);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [supervisorId, setSupervisorId] = useState('');
  const [editingItem, setEditingItem] = useState<(Partial<InventoryItem> & { nombre: string; categoria: string }) | null>(null);
  const [movementItem, setMovementItem] = useState<InventoryItem | null>(null);
  const [editingMovement, setEditingMovement] = useState<InventoryMovement | null>(null);
  const [maintenanceItem, setMaintenanceItem] = useState<InventoryItem | null>(null);
  const [documentItem, setDocumentItem] = useState<InventoryItem | null>(null);
  const [traceItemId, setTraceItemId] = useState('');
  const [quickItemId, setQuickItemId] = useState('');
  const [shareEmail, setShareEmail] = useState('');
  const [shareBusy, setShareBusy] = useState(false);
  const shareRequest = useRef(false);
  const invitationRequest = useRef(false);
  const [shareLink, setShareLink] = useState<{ parkId: string; invitationId: string; email: string } | null>(null);
  const [parkShares, setParkShares] = useState<InventoryParkShare[]>([]);
  const [incomingInvitations, setIncomingInvitations] = useState<InventoryParkInvitation[]>([]);
  const [invitationBusyId, setInvitationBusyId] = useState('');
  const [shareNotice, setShareNotice] = useState<{ type: 'success' | 'warning' | 'error'; message: string } | null>(null);
  const [qrItem, setQrItem] = useState<InventoryItem | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [parkName, setParkName] = useState('');
  const [parkZone, setParkZone] = useState('Zona 1');
  const [coordinatorEmail, setCoordinatorEmail] = useState('');
  const [parkSaving, setParkSaving] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [fullExportBusy, setFullExportBusy] = useState<'excel' | 'pdf' | null>(null);
  const [excelImportBusy, setExcelImportBusy] = useState(false);
  const [excelImportNotice, setExcelImportNotice] = useState('');
  const [excelReview, setExcelReview] = useState<string[]>([]);
  const [importDraft,setImportDraft]=useState<{parkId:string;plan:ReturnType<typeof buildInventoryImportPlan>;existing:InventoryItem[]}|null>(null);
  const [reviewDecisions,setReviewDecisions]=useState<Record<number,InventoryReviewDecision>>({});
  const [acceptedDifferences,setAcceptedDifferences]=useState<string[]>([]);
  const [reviewError,setReviewError]=useState('');
  const [savedReview,setSavedReview]=useState<Record<number,string>>({});
  const importRequest=useRef(false);
  const excelImportRef = useRef<HTMLInputElement>(null);
  const movementUploads = useRef<{ id: string; files: File[]; paths: string[] } | null>(null);

  const loadParkData = async (selected: InventoryPark) => {
    if (selected.id !== park?.id) { setSupervisorId(''); setDeleteSelection([]); setDeleteSelectionMode(false); setDeleteTarget(null); setDeleteNotice(null); }
    setPark(selected); setParkName(selected.nombre); setParkZone(selected.zona); setCoordinatorEmail(selected.coordinatorEmail || '');
    const [i, m, mt, docs, shares] = await Promise.all([
      listInventoryItems(selected.id),
      listInventoryMovements(selected.id),
      listInventoryMaintenance(selected.id),
      listInventoryDocuments(selected.id),
      listInventoryParkShares(selected.id),
    ]);
    setItems(i); setMovements(m); setMaintenance(mt); setDocuments(docs); setParkShares(shares);
    setSupervisorId(current => !current || current === '__UNASSIGNED__' || shares.some(share => share.status === 'accepted' && share.userId === current) ? current : '');
    const active = i.filter(x => x.activo);
    const requestedId = new URLSearchParams(window.location.search).get('inventoryItem');
    const initialId = requestedId && active.some(x => x.id === requestedId) ? requestedId : active[0]?.id || '';
    if (!quickItemId || !active.some(x => x.id === quickItemId)) setQuickItemId(initialId);
    if (!traceItemId || !active.some(x => x.id === traceItemId)) setTraceItemId(initialId);
    if (requestedId && active.some(x => x.id === requestedId)) setTab('trazabilidad');
  };

  const reload = async (preferredParkId?: string) => {
    setLoading(true); setError('');
    try {
      const [ensured, invitations] = await Promise.all([
        ensureInventoryReady(),
        listInventoryParkInvitations(),
      ]);
      setIncomingInvitations(invitations);
      const all = await listInventoryParks();
      setParks(all);
      const selected = all.find(p => p.id === preferredParkId) || all.find(p => p.id === park?.id) || all.find(p => p.id === ensured.id) || all[0];
      if (selected) await loadParkData(selected);
    } catch (e: any) { setError(e?.message || 'No se pudo cargar el inventario.'); }
    finally { setLoading(false); }
  };

  useEffect(() => { void supabase.auth.getSession().then(({data})=>setActorId(data.session?.user?.id||''));void reload(); }, []);
  const notifyBreakdown=async(movementId:string)=>{
    if(breakdownRequest.current)return;
    if(!navigator.onLine){setBreakdownNotice({movementId,message:'Aviso pendiente de envío. Cuando vuelva la conexión y el movimiento esté sincronizado, envíalo desde Movimientos.'});return;}
    breakdownRequest.current=true;setBreakdownSending(true);
    try{const result=await sendInventoryBreakdownWithConnectedGmail(movementId);setBreakdownNotice({movementId,sent:true,message:`Gmail ha aceptado el aviso desde ${result.from}. No se ha confirmado su entrega.`});}
    catch(e:any){setBreakdownNotice({movementId,message:e.message||'No se pudo confirmar el aviso de avería.',code:e.code});}
    finally{breakdownRequest.current=false;setBreakdownSending(false);}
  };
  const authorizeBreakdownGmail=async()=>{
    try{const {loadAppBusinessSettings}=await import('../src/services/appSettingsService');const settings=await loadAppBusinessSettings();await beginGmailOAuth(settings.supervisor.email);}
    catch(e:any){setError(e.message);}
  };

  useEffect(() => {
    const handleSyncState = (event: Event) => {
      const detail = (event as CustomEvent<{ online?: boolean; pending?: number; syncing?: boolean; lastSyncedAt?: number | null }>).detail;
      if (!detail?.online || detail.syncing || detail.pending !== 0 || !detail.lastSyncedAt) return;
      if (park?.id) void reload(park.id);
    };
    window.addEventListener('profea:offline-sync-state', handleSyncState as EventListener);
    return () => window.removeEventListener('profea:offline-sync-state', handleSyncState as EventListener);
  }, [park?.id]);

  const baseLocation = park ? parkBaseLocation(park) : '';
  const activeItems = useMemo(() => items.filter(i => i.activo), [items]);
  const quickItem = activeItems.find(i => i.id === quickItemId) || activeItems[0] || null;
  const categories = useMemo<string[]>(() => Array.from(new Set<string>((status==='Baja'?items:activeItems).map(i => String(i.categoria || '')).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'es')), [activeItems,items,status]);
  const filtered = useMemo(() => filterInventoryItems(status==='Baja'?items.filter(i=>!i.activo||i.estado==='Baja').map(i=>({...i,estado:'Baja'})):activeItems, parkShares, { search, category, status, supervisorId }), [activeItems,items,parkShares,search,category,status,supervisorId]);
  const canDelete = Boolean(park && actorId && (park.isOwned || parkShares.some(s=>s.userId===actorId&&s.status==='accepted'&&(s.isOwner||s.role==='responsable'))));
  useEffect(()=>{setDeleteSelection([]);},[park?.id,search,category,status,supervisorId,tab]);
  const visibleSelected=filtered.filter(i=>deleteSelection.includes(i.id));
  const toggleDeleteSelection=(id:string)=>setDeleteSelection(previous=>previous.includes(id)?previous.filter(value=>value!==id):[...previous,id]);
  const openDelete=(mode:'individual'|'selected'|'complete',entries:InventoryItem[])=>{
    if(!park||!canDelete||!entries.length||deleteRequest.current||excelImportBusy)return;
    const scoped=entries.filter(i=>i.parkId===park.id);
    if(scoped.length!==entries.length)return;
    setDeleteNotice(null);setDeletePhrase('');setDeleteTarget({parkId:park.id,parkName:park.zona+' · '+park.nombre,entries:scoped,mode});
  };
  const submitDelete=async()=>{
    if(!deleteTarget||!park||park.id!==deleteTarget.parkId||!canDelete||deleteRequest.current)return;
    if(deleteTarget.mode!=='individual'&&deletePhrase.trim()!==(deleteTarget.mode==='complete'?'VACIAR':'ELIMINAR'))return;
    const target=deleteTarget;
    deleteRequest.current=true;setDeleteBusy(true);
    let notice:{error:boolean;message:string};
    try{
      const result=await deleteInventoryItems(target.parkId,target.entries.map(i=>i.id),target.mode==='complete');
      notice={error:false,message:result.deleted+' fichas eliminadas definitivamente.'};
    }catch(error:any){
      reportOperationalError('inventory.delete-items',error);
      notice={error:true,message:error?.message||'No se pudo confirmar la eliminación.'};
    }
    setDeleteTarget(null);setDeleteSelection([]);setDeleteSelectionMode(false);
    setEditingItem(null);setMovementItem(null);setMaintenanceItem(null);setDocumentItem(null);setQrItem(null);setQuickItemId('');setTraceItemId('');
    await reload(target.parkId);
    setDeleteNotice(notice);setDeleteBusy(false);deleteRequest.current=false;
  };
  const traceMovements = useMemo(() => movements.filter(m => m.itemId === traceItemId).slice().reverse(), [movements, traceItemId]);
  const inUseItems = useMemo(
    () => activeItems.filter(item => inventoryIsInUse(item.estado)),
    [activeItems],
  );
  const countUnits = (entries: InventoryItem[]) => entries.reduce((sum, i) => sum + (i.estado === 'Baja' ? 0 : equipmentUnits(i.cantidad)), 0);
  const kpis = useMemo(() => ({ total: countUnits(activeItems), disponibles: countUnits(activeItems.filter(i => i.estado === 'Disponible')), curso: countUnits(inUseItems), incidencias: countUnits(activeItems.filter(i => /aver|repar|revisión|fuera/i.test(i.estado))) }), [activeItems, inUseItems]);
  const typeTotals = useMemo(() => summarizeEquipment(activeItems), [activeItems]);

  const openQr = async (item: InventoryItem) => {
    const url = new URL(window.location.href); url.search = ''; url.searchParams.set('inventoryItem', item.id);
    setQrItem(item); setQrDataUrl(await QRCode.toDataURL(url.toString(), { width: 320, margin: 2 }));
  };

  const exportPdf = async () => {
    if (!park) return;
    setPdfBusy(true);
    try {
      await exportInventoryStatusPdf({
        park,
        items: activeItems,
        movements,
        maintenance,
        documents,
      });
    } catch (e: any) {
      alert(e?.message || 'No se pudo generar el informe de situación.');
    } finally {
      setPdfBusy(false);
    }
  };

  const exportCompletePark = async (format: 'excel' | 'pdf') => {
    if (!park || fullExportBusy) return;
    if (!navigator.onLine) {
      alert('Para exportar el parque completo es necesario disponer de conexión y sincronizar antes los cambios pendientes.');
      return;
    }
    setFullExportBusy(format);
    try {
      const exportedPark = park;
      const snapshot = await listInventoryExportSnapshot(exportedPark.id, { includeMovements: format === 'excel' });
      if (format === 'excel') {
        const { exportInventoryParkExcel } = await import('../src/lib/inventoryExcelExport');
        await exportInventoryParkExcel(exportedPark, snapshot);
      } else {
        const { exportInventoryParkFullPdf } = await import('../src/lib/inventoryFullPdf');
        await exportInventoryParkFullPdf(exportedPark, snapshot);
      }
    } catch (e: any) {
      reportOperationalError('inventory.complete-export', e);
      alert(e?.message || 'No se pudo exportar el parque. No se generó un archivo parcial.');
    } finally {
      setFullExportBusy(null);
    }
  };

  const importInventoryExcel = async (file: File) => {
    if (!park || importRequest.current || importDraft) return;
    importRequest.current=true;setExcelImportBusy(true);setExcelImportNotice('');setExcelReview([]);setReviewError('');
    try {
      const detected=await analyzeInventoryExcel(file);
      if(!detected.length)throw new Error('No se reconocieron filas en el Excel.');
      const existing=await listInventoryItems(park.id);
      const plan=buildAutomaticInventoryImportPlan(detected,existing,baseLocation);
      const result=await applyInventoryImportPlan(park.id,baseLocation,plan.rows);
      await reload(park.id);
      setExcelReview(plan.notices);
      setExcelImportNotice((result.failed?'Importación parcial: ':'Importación completada: ')+result.created+' fichas nuevas · '+result.updated+' actualizadas · '+result.failed+' errores. '+(plan.notices.length?'Se conservan los datos originales de las incidencias; consulta el informe informativo.':''));
    } catch(error:any){setExcelImportNotice(error?.message||'No se pudo analizar el Excel.');}
    finally{importRequest.current=false;setExcelImportBusy(false);if(excelImportRef.current)excelImportRef.current.value='';}
  };
  const saveSingleReview=async(index:number)=>{
    if(!importDraft||!park||park.id!==importDraft.parkId||importRequest.current||savedReview[index])return;
    const draft=importDraft,decision=reviewDecisions[index];
    if(!decision)return;
    setReviewError('');
    importRequest.current=true;setExcelImportBusy(true);
    try{
      if(!navigator.onLine)throw new Error('Se necesita conexión para guardar.');
      const current=await listInventoryItems(park.id);
      if(draft.plan.existingSummaryCount&&!draft.plan.summaryOnly&&decision.action!=='duplicate'&&decision.action!=='ignore')throw new Error('Revisa primero las fichas antiguas del resumen para evitar duplicidades.');
      const scope={...draft.plan,reviewRows:[draft.plan.reviewRows[index]],reconciliation:[]};
      const resolved=resolveInventoryReview(scope,[decision],current,[]);
      const rows=resolved.slice(scope.rows.length);
      if(rows.length){
        const result=await applyInventoryImportPlan(park.id,baseLocation,rows);
        if(result.failed||result.created+result.updated!==rows.length)throw new Error('No se pudo confirmar el guardado. Comprueba el inventario antes de reintentar.');
      }
      setSavedReview(prev=>({...prev,[index]:rows.length?'Importada':decision.action==='duplicate'?'Duplicado confirmado':'Fila descartada'}));
      const fresh=await listInventoryItems(park.id);
      setImportDraft(prev=>prev?{...prev,existing:fresh}:prev);
      await reload(park.id);
      setExcelImportNotice('Revisión parcial guardada. Puedes continuar con las demás herramientas.');
    }catch(error:any){setReviewError(error?.message||'No se pudo guardar la herramienta.');}
    finally{importRequest.current=false;setExcelImportBusy(false);}
  };
  const submitReviewedImport=async()=>{
    if(!importDraft||!park||park.id!==importDraft.parkId||importRequest.current)return;
    const draft=importDraft;
    setReviewError('');
    try{
      const pending=draft.plan.reviewRows.map((raw,index)=>({raw,index})).filter(({index})=>!savedReview[index]);
      const decisions=pending.map(({index})=>reviewDecisions[index]);
      if(decisions.some(d=>!d))throw new Error('Debes decidir sobre todas las filas dudosas.');
      const rows=resolveInventoryReview({...draft.plan,reviewRows:pending.map(p=>p.raw)},decisions,draft.existing,acceptedDifferences);
      if(draft.plan.existingSummaryCount&&!draft.plan.summaryOnly)throw new Error('Existen fichas de resúmenes antiguos. Revísalas en el inventario antes de importar para no duplicar existencias.');
      if(!navigator.onLine)throw new Error('Se necesita conexión para finalizar la importación.');
      importRequest.current=true;setExcelImportBusy(true);
      const current=await listInventoryItems(park.id);
      const fingerprint=(entries:InventoryItem[])=>JSON.stringify(entries.map(i=>[i.id,i.updatedAt,i.cantidad,i.activo,i.estado]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
      if(fingerprint(current)!==fingerprint(draft.existing))throw new Error('El inventario cambió durante la revisión. Cancela y vuelve a analizar el Excel.');
      const result=await applyInventoryImportPlan(park.id,baseLocation,rows);
      setImportDraft(null);await reload(park.id);
      setExcelImportNotice((result.failed?'Importación parcial: ':'Importación completada: ')+result.created+' nuevas · '+result.updated+' actualizadas · '+result.failed+' errores.');
    }catch(error:any){setReviewError(error?.message||'No se pudo finalizar.');}
    finally{importRequest.current=false;setExcelImportBusy(false);}
  };
  const saveParkConfig = async () => {
    if (!park) return;
    setParkSaving(true);
    try { const updated = await updateInventoryPark(park.id, { nombre: parkName, zona: parkZone, coordinatorEmail }); await reload(updated.id); }
    catch (e: any) { alert(e?.message || 'No se pudo guardar la configuración del parque.'); }
    finally { setParkSaving(false); }
  };

  const inviteSupervisor = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!park || !shareEmail.trim() || shareRequest.current) return;
    shareRequest.current = true;
    setShareBusy(true);
    setShareNotice(null);
    setShareLink(null);
    try {
      const invitation = await createInventoryParkInvitation(park.id, shareEmail);
      setShareLink({ parkId: park.id, invitationId: invitation.invitationId, email: invitation.email });
      setShareEmail('');
      try {
        await sendInventoryParkInvitationEmail(invitation.invitationId);
        setShareNotice({
          type: 'success',
          message: `Invitación enviada a ${invitation.email}. El parque se compartirá cuando el compañero la acepte.`,
        });
      } catch {
        setShareNotice({
          type: 'warning',
          message: `Invitación guardada para ${invitation.email}. No se pudo enviar el correo automático. Puedes compartir el enlace de abajo; el compañero también la verá al entrar en Herramientas y maquinaria con su cuenta.`,
        });
      }
      await loadParkData(park);
    } catch (err: any) {
      setShareNotice({ type: 'error', message: err?.message || 'No se pudo crear la invitación.' });
    } finally {
      shareRequest.current = false;
      setShareBusy(false);
    }
  };

  const answerInvitation = async (invitation: InventoryParkInvitation, accept: boolean) => {
    if (invitationRequest.current) return;
    invitationRequest.current = true;
    setInvitationBusyId(invitation.invitationId);
    try {
      await respondInventoryParkInvitation(invitation.invitationId, accept);
      const url = new URL(window.location.href);
      if (url.searchParams.get('inventoryInvite') === invitation.invitationId) {
        url.searchParams.delete('inventoryInvite');
        window.history.replaceState(null, '', url.toString());
      }
      setShareNotice({
        type: 'success',
        message: accept
          ? `Has aceptado compartir ${invitation.parkZone} · ${invitation.parkName}. El acceso queda guardado hasta que se revoque.`
          : `Has rechazado la invitación a ${invitation.parkZone} · ${invitation.parkName}.`,
      });
      await reload(accept ? invitation.parkId : park?.id);
    } catch (err: any) {
      setShareNotice({ type: 'error', message: err?.message || 'No se pudo responder a la invitación.' });
    } finally {
      invitationRequest.current = false;
      setInvitationBusyId('');
    }
  };

  const revokeShare = async (share: InventoryParkShare) => {
    if (!park || !share.userId || share.isOwner) return;
    if (!window.confirm(`¿Revocar el acceso de ${share.displayName} a este parque?`)) return;
    try {
      await revokeInventoryParkMember(park.id, share.userId);
      setShareNotice({ type: 'success', message: `Acceso revocado a ${share.displayName}.` });
      await reload(park.id);
    } catch (err: any) {
      setShareNotice({ type: 'error', message: err?.message || 'No se pudo revocar el acceso.' });
    }
  };

  const removeMovement = async (movement: InventoryMovement) => {
    if (!park || !confirm('¿Eliminar este movimiento? El cambio quedará registrado internamente en la auditoría.')) return;
    try { await deleteInventoryMovement(movement.id, { parkId: park.id, itemId: movement.itemId }); await reload(park.id); }
    catch (e: any) { alert(e?.message || 'No se pudo eliminar el movimiento.'); }
  };

  const requestedInvitationId = new URLSearchParams(window.location.search).get('inventoryInvite');
  if (loading) return <div className="ui-surface p-10 flex items-center justify-center gap-3"><RefreshCw className="w-5 h-5 animate-spin" /> Cargando parque de maquinaria…</div>;

  return <div className="space-y-4 sm:space-y-6 pb-24 md:pb-10">
    <PageHeader eyebrow={`${park?.zona || 'Zona'} · ${park?.isOwned === false ? 'Parque compartido' : 'Parque propio'}`} title="Herramientas y maquinaria" description="Gestión rápida de equipos, documentación, mantenimiento y trazabilidad." icon={<Wrench className="h-5 w-5" />} />
    {error && <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700"><AlertTriangle className="inline w-4 h-4 mr-2" />{error}</div>}
    {breakdownNotice&&<div role="status" className="rounded-xl border p-4 space-y-2"><p>{breakdownNotice.message}</p>{!breakdownNotice.sent&&<button type="button" disabled={breakdownSending} className="min-h-[44px] rounded-xl border px-3 font-bold" onClick={()=>void notifyBreakdown(breakdownNotice.movementId)}>{breakdownSending?'Enviando…':breakdownNotice.code==='GMAIL_BREAKDOWN_UNCERTAIN'?'Comprobar aviso en Gmail':'Reintentar aviso por Gmail'}</button>}{['GMAIL_NOT_CONNECTED','GMAIL_RECONNECT_REQUIRED','GMAIL_SENDER_MISMATCH','GMAIL_SEND_PERMISSION_REQUIRED'].includes(breakdownNotice.code||'')&&<button type="button" className="min-h-[44px] rounded-xl border px-3 font-bold" onClick={()=>void authorizeBreakdownGmail()}>Autorizar Gmail del supervisor</button>}</div>}
    <div className="flex flex-wrap items-center gap-3 text-xs">
      <button type="button" onClick={() => void reload(park?.id)} className="rounded-xl border border-slate-300 px-3 py-2 font-bold">Actualizar invitaciones y parque</button>
      {!error && requestedInvitationId && !incomingInvitations.some(invitation => invitation.invitationId === requestedInvitationId) && <p role="status">No hay una invitación pendiente de este enlace para tu cuenta. Comprueba que has iniciado sesión con el correo invitado; también puede haber sido respondida o revocada.</p>}
    </div>

    {!!incomingInvitations.length && (
      <div className="space-y-2">
        {incomingInvitations.map(invitation => (
          <div key={invitation.invitationId} className="rounded-2xl border border-blue-200 bg-blue-50/80 dark:border-blue-900 dark:bg-blue-950/30 p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <div className="font-black text-sm">Invitación para compartir parque</div>
              <div className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                <b>{invitation.inviterName}</b> quiere compartir contigo <b>{invitation.parkZone} · {invitation.parkName}</b>.
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Si aceptas, el parque permanecerá disponible en tu cuenta hasta que se revoque el acceso.
              </div>
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                disabled={!!invitationBusyId}
                onClick={() => void answerInvitation(invitation, false)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-bold"
              >
                Rechazar
              </button>
              <button
                type="button"
                disabled={!!invitationBusyId}
                onClick={() => void answerInvitation(invitation, true)}
                className="rounded-xl bg-brand-primary text-white px-4 py-2.5 text-xs font-black"
              >
                {invitationBusyId === invitation.invitationId ? 'Procesando…' : 'Aceptar y compartir'}
              </button>
            </div>
          </div>
        ))}
      </div>
    )}

    {shareNotice && (
      <div className={`rounded-xl border px-4 py-3 text-xs font-semibold ${
        shareNotice.type === 'success'
          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/25 dark:text-emerald-200'
          : shareNotice.type === 'warning'
            ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/25 dark:text-amber-200'
            : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/25 dark:text-red-200'
      }`}>
        {shareNotice.message}
      </div>
    )}

    <div className="md:hidden sticky top-2 z-30 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur p-3 shadow-lg">
      <select className={`${inputClass} font-bold`} value={quickItem?.id || ''} onChange={e => setQuickItemId(e.target.value)}>{activeItems.map(i => <option key={i.id} value={i.id}>{equipmentLabel(i)}</option>)}</select>
      {quickItem && <div className="mt-2 flex items-center justify-between gap-2"><div className="min-w-0"><div className="text-xs truncate text-slate-500">{quickItem.ubicacionActual}</div><span className={`inline-flex mt-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusClass(quickItem.estado)}`}>{quickItem.estado}</span><div className="mt-1"><InventoryUsageBadge item={quickItem} shares={parkShares} /></div></div><div className="grid grid-cols-4 gap-1.5 shrink-0"><Action title="Mover" onClick={() => setMovementItem(quickItem)} icon={<Truck />} /><Action title="Foto/estado" onClick={() => setMovementItem(quickItem)} icon={<Camera />} /><Action title="Trazabilidad" onClick={() => { setTraceItemId(quickItem.id); setTab('trazabilidad'); }} icon={<MapPinned />} /><Action title="Documentos" onClick={() => { setDocumentItem(quickItem); setTab('documentacion'); }} icon={<FolderOpen />} /></div></div>}
    </div>

    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2"><Kpi label="Equipos" value={kpis.total} /><Kpi label="Disponibles" value={kpis.disponibles} /><Kpi label="En uso" value={kpis.curso} /><Kpi label="Incidencias" value={kpis.incidencias} /></div>

    {parkShares.filter(share => share.status === 'accepted').length > 1 && (
      <div className="ui-surface p-3 flex flex-wrap items-center gap-2">
        <span className="text-[10px] uppercase tracking-wider font-black text-slate-400 mr-1">Supervisores del parque</span>
        {inventorySupervisors(parkShares).map(share => (
          <span key={share.participantKey} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-bold">
            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: supervisorColor(share.userId, parkShares) }} />
            {share.displayName} · {supervisorAccessLabel(share, parkShares)} · {inUseItems.filter(item => inventoryResponsibility(item, parkShares)?.userId === share.userId).length} en uso
            <button type="button" aria-label={`Ver equipos de ${share.displayName}`} className="underline underline-offset-2 ml-1" onClick={() => { setSupervisorId(share.userId || ''); setSearch(''); setCategory(''); setStatus(''); setTab('inventario'); }}>Ver equipos</button>
          </span>
        ))}
      </div>
    )}

    <div className="grid grid-cols-2 sm:flex gap-2">
      <button onClick={() => setEditingItem({ codigo: '', categoria: '', nombre: '', cantidad: 1, tipoGestion: 'individual', estado: 'Disponible', ubicacionActual: baseLocation, detalles: {}, observaciones: '', activo: true })} className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-primary text-white px-4 py-3 text-sm font-bold"><Plus className="w-4 h-4" />Nuevo equipo</button>
      <button onClick={() => void exportCompletePark('excel')} disabled={Boolean(fullExportBusy)} className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50" title="Exportar el inventario, supervisores y todos los registros históricos disponibles en un libro Excel institucional"><Download className="w-4 h-4" />{fullExportBusy==='excel'?'Generando Excel…':'Exportar Excel completo'}</button>
      <button onClick={() => void exportCompletePark('pdf')} disabled={Boolean(fullExportBusy)} className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#00548E] px-4 py-3 text-sm font-bold text-white disabled:opacity-50" title="Informe institucional del parque completo, responsables y documentación (sin histórico de movimientos)"><FileDown className="w-4 h-4" />{fullExportBusy==='pdf'?'Generando PDF…':'Exportar PDF completo'}</button>
      <button onClick={() => void exportPdf()} disabled={pdfBusy} className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-800 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100" title="Informe operativo de equipos desplazados, asignados y con incidencias"><FileDown className="w-4 h-4" />{pdfBusy ? 'Generando…' : 'Informe de situación'}</button>
    </div>

    <details className="ui-surface p-4 group">
      <summary className="cursor-pointer list-none flex items-center justify-between font-black text-sm"><span>Parque, zona y uso compartido</span><span className="text-xs text-slate-400 group-open:hidden">Configurar</span></summary>
      <div className="pt-4 space-y-4">
        <div className="grid sm:grid-cols-3 gap-3"><Field label="Parque visible"><select className={inputClass} value={park?.id || ''} onChange={async e => { const p = parks.find(x => x.id === e.target.value); if (p) { setLoading(true); try { await loadParkData(p); } finally { setLoading(false); } } }}>{parks.map(p => <option key={p.id} value={p.id}>{p.zona} · {p.nombre}{p.isOwned === false ? ' · Compartido' : ''}</option>)}</select></Field><Field label="Nombre"><input className={inputClass} value={parkName} onChange={e => setParkName(e.target.value)} /></Field><Field label="Zona"><select className={inputClass} value={parkZone} onChange={e => setParkZone(e.target.value)}>{INVENTORY_ZONES.map(z => <option key={z}>{z}</option>)}</select></Field></div>
        <div className="grid lg:grid-cols-2 gap-3">
          <Field label="Correo coordinador / responsable de mecánica">
            <input type="email" className={inputClass} value={coordinatorEmail} onChange={e => setCoordinatorEmail(e.target.value)} placeholder="mantenimiento@..." />
          </Field>
          <form className="flex gap-2 items-end" onSubmit={inviteSupervisor}>
            <div className="flex-1">
              <Field label="Invitar supervisor al parque">
                <input
                  type="email"
                  required
                  className={inputClass}
                  value={shareEmail}
                  onChange={e => setShareEmail(e.target.value)}
                  placeholder="correo.corporativo@..."
                />
              </Field>
            </div>
            <button
              disabled={shareBusy}
              className="h-[42px] rounded-xl bg-slate-900 dark:bg-blue-600 text-white px-4 inline-flex items-center gap-2 font-bold text-xs"
            >
              <Share2 className="w-4 h-4" />
              {shareBusy ? 'Enviando…' : 'Invitar'}
            </button>
          </form>
        </div>

        <div className="rounded-xl border border-blue-200 bg-blue-50 dark:bg-blue-950/20 p-3 text-xs text-blue-800 dark:text-blue-200">
          La invitación no concede acceso automáticamente. El compañero debe aceptarla con su cuenta corporativa. Tras aceptarla, el parque queda compartido de forma permanente hasta revocación.
        </div>
        {shareLink?.parkId === park?.id && shareLink && <InventoryInvitationLink key={shareLink.invitationId} invitationId={shareLink.invitationId} email={shareLink.email} disabled={shareBusy} />}

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
            <div className="font-black text-sm">Personas con acceso al parque</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Los colores identifican quién está usando cada equipo.</div>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {parkShares.map(share => (
              <div key={share.participantKey} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-3 h-3 rounded-full shrink-0 ${share.status === 'pending' ? 'opacity-35' : ''}`}
                    style={{ backgroundColor: share.status === 'pending' ? '#94a3b8' : supervisorColor(share.userId, parkShares) }}
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-bold truncate">{share.displayName}</div>
                    <div className="text-[11px] text-slate-500 truncate">{share.email}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  {park && share.status === 'pending' && share.participantKey.startsWith('invite:') && <button type="button" onClick={() => setShareLink({ parkId: park.id, invitationId: share.participantKey.slice(7), email: share.email })} className="rounded-lg border border-blue-300 px-2.5 py-1.5 text-[10px] font-bold">Compartir invitación</button>}
                  <span className={`rounded-full border px-2 py-1 text-[10px] font-bold ${
                    share.status === 'pending'
                      ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300'
                  }`}>
                    {supervisorAccessLabel(share, parkShares)}
                  </span>
                  {!share.isOwner && share.status === 'accepted' && (
                    <button
                      type="button"
                      onClick={() => void revokeShare(share)}
                      className="rounded-lg border border-red-200 dark:border-red-900 px-2.5 py-1.5 text-[10px] font-bold text-red-700 dark:text-red-300"
                    >
                      Revocar
                    </button>
                  )}
                </div>
              </div>
            ))}
            {!parkShares.length && <div className="px-4 py-3 text-xs text-slate-500">No hay participantes registrados.</div>}
          </div>
        </div>

        <button onClick={() => void saveParkConfig()} disabled={parkSaving} className="inline-flex items-center gap-2 rounded-xl bg-brand-primary text-white px-4 py-2.5 text-sm font-bold"><Save className="w-4 h-4" />Guardar configuración</button>
      </div>
    </details>

    <div className="ui-surface p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="min-w-0">
        <div className="font-black text-sm">Carga masiva de herramientas y maquinaria</div>
        <div className="text-xs text-slate-500 mt-1">Reconoce automáticamente los datos del Excel, crea equipos nuevos y actualiza coincidencias sin duplicarlas.</div>
        {excelImportNotice && <div className="mt-2 text-xs font-semibold text-blue-700 dark:text-blue-300">{excelImportNotice}</div>}
        {!!excelReview.length && <details className="mt-2 text-xs"><summary className="cursor-pointer font-bold text-amber-800 dark:text-amber-300">Informe de importación · {excelReview.length} avisos informativos</summary><div className="mt-2 max-h-60 overflow-y-auto space-y-1">{excelReview.map((line, index) => <p key={index} className="break-words text-slate-600 dark:text-slate-300">{line}</p>)}</div></details>}
      </div>
      <div className="shrink-0">
        <input
          ref={excelImportRef}
          type="file"
          accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
          className="hidden"
          onChange={event => {
            const file = event.target.files?.[0];
            if (file) void importInventoryExcel(file);
          }}
        />
        <button
          type="button"
          disabled={excelImportBusy || !park}
          onClick={() => excelImportRef.current?.click()}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-primary text-white px-4 py-2.5 text-sm font-black disabled:opacity-60"
        >
          {excelImportBusy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
          {excelImportBusy ? 'Analizando Excel…' : 'Importar Excel'}
        </button>
      </div>
    </div>
    <div className="sticky top-0 z-20 -mx-1 px-1 py-2 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur overflow-x-auto"><div className="flex gap-2 min-w-max">{([
      ['resumen', 'Resumen', ClipboardList], ['inventario', 'Inventario', Boxes], ['movimientos', 'Movimientos', History], ['mantenimiento', 'Mantenimiento', Stethoscope], ['documentacion', 'Documentos', FileCheck2], ['trazabilidad', 'Trazabilidad', MapPinned],
    ] as [Tab, string, React.ElementType][]).map(([id, label, Icon]) => <button style={{ whiteSpace: 'nowrap', flexShrink: 0, width: 'auto' }} key={id} onClick={() => setTab(id)} className={`inline-flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs sm:text-sm font-bold border ${tab === id ? 'bg-brand-primary text-white border-brand-primary' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'}`}><Icon className="w-4 h-4" />{label}</button>)}</div></div>

    {tab === 'resumen' && <section className="ui-surface p-3 sm:p-5" aria-label="Resumen por tipo de equipo"><div className="flex items-center justify-between gap-2 mb-3"><h3 className="font-black text-sm sm:text-base">Inventario por tipo</h3><span className="text-xs text-slate-500 dark:text-slate-400">{typeTotals.length} tipos · {kpis.total} unidades</span></div>{typeTotals.length ? <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">{typeTotals.map(({type, quantity}) => <div key={type} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2"><span className="min-w-0 break-words text-sm font-semibold">{type}</span><span className="shrink-0 font-black tabular-nums text-sm text-brand-primary dark:text-blue-300">{quantity}</span></div>)}</div> : <p className="text-sm text-slate-500">No hay equipos activos en este parque.</p>}</section>}
    {tab === 'resumen' && <SummaryView items={activeItems} movements={movements} documents={documents} shares={parkShares} onOpenItem={id => { setTraceItemId(id); setTab('trazabilidad'); }} />}
    {tab === 'inventario' && deleteNotice && <div role={deleteNotice.error?'alert':'status'} className={'rounded-xl border p-3 text-sm '+(deleteNotice.error?'border-red-300 bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200':'border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200')}>{deleteNotice.message}</div>}
    {tab === 'inventario' && canDelete && <div className="ui-surface p-3 flex flex-wrap items-center gap-2">
      <button type="button" disabled={deleteBusy||excelImportBusy} onClick={()=>{setDeleteSelectionMode(!deleteSelectionMode);setDeleteSelection([]);}} className="rounded-xl border px-3 py-2.5 text-sm font-bold">{deleteSelectionMode?'Cancelar selección':'Seleccionar equipos'}</button>
      {deleteSelectionMode && <><button type="button" disabled={!filtered.length||deleteBusy} onClick={()=>setDeleteSelection(visibleSelected.length===filtered.length?[]:filtered.map(i=>i.id))} className="rounded-xl border px-3 py-2.5 text-sm font-bold">{filtered.length>0&&visibleSelected.length===filtered.length?'Deseleccionar visibles':'Seleccionar visibles'}</button><button type="button" disabled={!visibleSelected.length||deleteBusy||excelImportBusy} onClick={()=>openDelete('selected',visibleSelected)} className="rounded-xl border border-red-300 text-red-700 dark:text-red-300 px-3 py-2.5 text-sm font-bold disabled:opacity-40">Eliminar seleccionados ({visibleSelected.length})</button></>}
      <button type="button" disabled={!items.length||deleteBusy||excelImportBusy} onClick={()=>openDelete('complete',items)} className="ml-auto inline-flex items-center gap-2 rounded-xl border border-red-300 text-red-700 dark:text-red-300 px-3 py-2.5 text-sm font-bold disabled:opacity-40"><Trash2 className="w-4 h-4"/>Vaciar inventario</button>
    </div>}
    {tab === 'inventario' && <InventoryView items={filtered} canDelete={canDelete} selectionMode={deleteSelectionMode&&canDelete} selectedIds={deleteSelection} onSelect={toggleDeleteSelection} onPermanentDelete={i=>openDelete('individual',[i])} documents={documents} shares={parkShares} categories={categories} search={search} category={category} status={status} supervisorId={supervisorId} setSupervisorId={setSupervisorId} setSearch={setSearch} setCategory={setCategory} setStatus={setStatus} onMove={setMovementItem} onMaintenance={setMaintenanceItem} onDocument={i => { setDocumentItem(i); setTab('documentacion'); }} onEdit={i => setEditingItem({ ...i })} onQr={openQr} onTrace={i => { setTraceItemId(i.id); setTab('trazabilidad'); }} onDelete={async i => { if (!park || !confirm(`¿Dar de baja ${i.nombre}?`)) return; await softDeleteInventoryItem(i.id); await reload(park.id); }} />}
    {tab === 'movimientos' && <MovementsView actorId={actorId} onNotify={id=>void notifyBreakdown(id)} movements={movements} items={items} onTrace={id => { setTraceItemId(id); setTab('trazabilidad'); }} onEdit={setEditingMovement} onDelete={removeMovement} />}
    {tab === 'mantenimiento' && <MaintenanceView maintenance={maintenance} items={activeItems} onAdd={setMaintenanceItem} />}
    {tab === 'documentacion' && park && <DocumentsView park={park} items={activeItems} documents={documents} selectedItem={documentItem} setSelectedItem={setDocumentItem} onReload={() => reload(park.id)} />}
    {tab === 'trazabilidad' && park && <TraceView park={park} shares={parkShares} items={activeItems} selectedId={traceItemId} setSelectedId={setTraceItemId} movements={traceMovements} onEdit={setEditingMovement} onDelete={removeMovement} />}

    {importDraft && <Modal title="Revisión asistida del Excel" onClose={()=>{if(!importRequest.current)setImportDraft(null);}}>
      <div className="space-y-4">
        <p className="text-sm">Comprueba los equipos dudosos y las diferencias antes de guardar. Puedes importar cada herramienta por separado y dejar las demás pendientes.</p>
        <div className="rounded-xl border p-3 text-sm">Importación propuesta: {importDraft.plan.rows.length} fichas · {importDraft.plan.reviewRows.length-Object.keys(savedReview).length} filas pendientes · {Object.keys(savedReview).length} resueltas · {importDraft.plan.duplicates} duplicados reconocidos.</div>
        {importDraft.plan.reconciliation.length>0&&<div className="space-y-2"><h4 className="font-bold">Comparación con el resumen original</h4>{importDraft.plan.reconciliation.map(row=><div key={row.type} className="rounded-xl border p-3 text-sm"><b>{row.type}</b><p>Excel: {row.declared??'Sin total'} · Detalle: {row.detail} · {row.status}</p>{row.status!=='cuadra'&&!importDraft.plan.summaryOnly&&<label className="flex items-start gap-2 mt-2"><input type="checkbox" checked={acceptedDifferences.includes(row.type)} onChange={e=>setAcceptedDifferences(prev=>e.target.checked?[...prev,row.type]:prev.filter(t=>t!==row.type))}/>Confirmo que he revisado esta diferencia y acepto las cantidades del detalle corregido.</label>}</div>)}</div>}
        {importDraft.plan.reviewRows.map((raw,index)=>{
          const decision=reviewDecisions[index];
          if(savedReview[index])return <div key={index} className="rounded-xl border border-emerald-300 p-3 text-sm text-emerald-700 dark:text-emerald-300"><b>{index+1}. {raw.nombre}</b> · {savedReview[index]}</div>;
          const item=decision?.item||raw;
          const change=(patch:Partial<ImportedInventoryItem>)=>setReviewDecisions(prev=>({...prev,[index]:{action:prev[index]?.action||'new',existingId:prev[index]?.existingId,item:{...(prev[index]?.item||raw),...patch}}}));
          return <div key={index} className="rounded-xl border p-3 space-y-2"><h4 className="font-bold text-sm">{index+1}. {raw.nombre}</h4><p className="text-xs break-words">{String(raw.detalles?.['Hoja origen']||'')} · fila {String(raw.detalles?.['Fila origen']||raw.detalles?.['Filas origen']||'')} · {String(raw.detalles?.['Revisión necesaria']||'Coincidencia o cantidad dudosa')}</p>
          {raw.detalles?.['Celdas originales']!=null&&<p className="text-xs break-words text-slate-500">{String(raw.detalles['Celdas originales'])}</p>}
          <Field label="Decisión"><select className={inputClass} value={decision?.action||''} onChange={e=>{const action=e.target.value as InventoryReviewDecision['action'];setReviewDecisions(prev=>{const next={...prev};if(!action)delete next[index];else next[index]={action,item,existingId:undefined};return next;});}}><option value="">Pendiente de confirmar</option><option value="new">Añadir como equipo nuevo</option><option value="update">Actualizar ficha existente</option><option value="duplicate">Es un duplicado (no sumar)</option><option value="ignore">No es una herramienta</option></select></Field>
          {decision&&(decision.action==='new'||decision.action==='update')&&<><div className="grid sm:grid-cols-2 gap-2"><Field label="Nombre"><input className={inputClass} value={item.nombre} onChange={e=>change({nombre:e.target.value})}/></Field><Field label="Categoría"><input className={inputClass} value={item.categoria} onChange={e=>change({categoria:e.target.value})}/></Field><Field label="Cantidad"><input type="number" min="1" step="1" className={inputClass} value={item.cantidad??''} onChange={e=>change({cantidad:Number(e.target.value)})}/></Field><Field label="Código"><input className={inputClass} value={item.codigo||''} onChange={e=>change({codigo:e.target.value})}/></Field></div>{decision.action==='update'&&<Field label="Ficha existente"><select className={inputClass} value={decision.existingId||''} onChange={e=>setReviewDecisions(prev=>({...prev,[index]:{...decision,existingId:e.target.value}}))}><option value="">Selecciona equipo</option>{importDraft.existing.filter(i=>i.activo&&i.estado!=='Baja').map(i=><option key={i.id} value={i.id}>{equipmentLabel(i)} · {i.cantidad} ud.</option>)}</select></Field>}</>}
          <button type="button" disabled={excelImportBusy||!decision} onClick={()=>void saveSingleReview(index)} className="w-full rounded-xl bg-brand-primary px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40">{decision?.action==='ignore'||decision?.action==='duplicate'?'Confirmar decisión':'Importar esta herramienta'}</button>
          </div>;
        })}
        {reviewError&&<p role="alert" className="text-sm text-red-700 dark:text-red-300">{reviewError}</p>}
        <div className="flex flex-wrap justify-end gap-2"><button disabled={excelImportBusy} onClick={()=>setImportDraft(null)} className="rounded-xl border px-4 py-3 text-sm font-bold">{Object.keys(savedReview).length?'Cerrar revisión (conservar guardadas)':'Cancelar'}</button><button disabled={excelImportBusy||importDraft.plan.reviewRows.some((_,index)=>!savedReview[index]&&!reviewDecisions[index])} onClick={()=>void submitReviewedImport()} className="rounded-xl bg-brand-primary text-white px-4 py-3 text-sm font-bold disabled:opacity-40">{excelImportBusy?'Guardando…':'Confirmar e importar'}</button></div>
      </div>
    </Modal>}
    {deleteTarget && <Modal title={deleteTarget.mode==='complete'?'Vaciar inventario completo':'Eliminar equipos definitivamente'} onClose={()=>{if(!deleteRequest.current)setDeleteTarget(null);}}>
      <div className="space-y-4">
        <div className="rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/30 p-3 text-sm text-red-800 dark:text-red-200">
          <div className="font-black flex gap-2 items-center"><AlertTriangle className="w-5 h-5"/>Operación irreversible</div>
          <p className="mt-2">{deleteTarget.parkName}</p>
          <p className="mt-1"><b>{deleteTarget.entries.length} fichas · {deleteTarget.entries.reduce((n,i)=>n+equipmentUnits(i.cantidad),0)} unidades</b></p>
          <p className="mt-2">Se eliminarán las fichas y sus movimientos, mantenimientos y referencias documentales. No se elimina el parque ni se modifican otros parques.</p>
          {deleteTarget.mode==='complete'&&<p className="mt-2 font-bold">Incluye equipos activos y dados de baja, aunque no estén visibles por los filtros.</p>}
        </div>
        {deleteTarget.mode!=='complete'&&<div className="max-h-40 overflow-auto rounded-xl border p-3 text-xs space-y-1">{deleteTarget.entries.map(i=><div key={i.id}>{equipmentLabel(i)} · {equipmentUnits(i.cantidad)} ud.</div>)}</div>}
        <p className="text-sm text-slate-600 dark:text-slate-300">Se recomienda exportar primero el Excel completo. La baja ordinaria conserva el historial.</p>
        {deleteTarget.mode!=='individual'&&<Field label={'Escribe '+(deleteTarget.mode==='complete'?'VACIAR':'ELIMINAR')+' para confirmar'}><input className={inputClass} value={deletePhrase} disabled={deleteBusy} onChange={e=>setDeletePhrase(e.target.value)} autoComplete="off" /></Field>}
        <div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={deleteBusy} onClick={()=>setDeleteTarget(null)} className="rounded-xl border px-4 py-3 text-sm font-bold">Cancelar</button><button type="button" disabled={deleteBusy||(deleteTarget.mode!=='individual'&&deletePhrase.trim()!==(deleteTarget.mode==='complete'?'VACIAR':'ELIMINAR'))} onClick={()=>void submitDelete()} className="rounded-xl bg-red-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-40">{deleteBusy?'Eliminando…':'Eliminar definitivamente'}</button></div>
      </div>
    </Modal>}
    {editingItem && park && <ItemModal item={editingItem} categories={categories} baseLocation={baseLocation} onClose={() => setEditingItem(null)} onSave={async draft => { await saveInventoryItem(park.id, draft, baseLocation); setEditingItem(null); await reload(park.id); }} />}
    {movementItem && park && <MovementModal actorId={actorId} item={movementItem} shares={parkShares} savedObras={savedObras} baseLocation={baseLocation} maintenanceEmail={park.coordinatorEmail || ''} onClose={() => { movementUploads.current = null; setMovementItem(null); }} onSave={async data => {
      const previousUpload = movementUploads.current;
      const sameFiles = previousUpload?.id === data.movementId && previousUpload.files.length === data.files.length && previousUpload.files.every((file, index) => file === data.files[index]);
      const paths = sameFiles ? previousUpload.paths : data.files.length ? await uploadInventoryPhotos(park.id, movementItem.id, data.files) : [];
      movementUploads.current = { id: data.movementId, files: data.files, paths };
      const isBreakdown = data.tipo === 'Avería';
      const observation = data.observaciones;
      await registerInventoryMovement({
        itemId: movementItem.id,
        parkId: park.id,
        origen: movementItem.ubicacionActual,
        estadoAnterior: movementItem.estado,
        tipo: data.tipo,
        destino: data.destino,
        estadoNuevo: data.estadoNuevo,
        responsableId: data.responsableId,
        movementId: data.movementId,
        observaciones: observation,
        latitud: data.latitud,
        longitud: data.longitud,
        fotoPaths: paths,
      });
      movementUploads.current = null;
      setMovementItem(null);
      await reload(park.id);
      if(isBreakdown)await notifyBreakdown(data.movementId);
    }} />}
    {editingMovement && park && <MovementEditModal movement={editingMovement} item={items.find(i => i.id === editingMovement.itemId) || null} onClose={() => setEditingMovement(null)} onSave={async data => { const newPaths = data.files.length ? await uploadInventoryPhotos(park.id, editingMovement.itemId, data.files) : []; await updateInventoryMovement({ movementId: editingMovement.id, affectsCurrentState: movements.find(m => m.itemId === editingMovement.itemId)?.id === editingMovement.id, responsableId: editingMovement.responsableId || null, itemId: editingMovement.itemId, parkId: park.id, tipo: data.tipo, destino: data.destino, estadoNuevo: data.estadoNuevo, observaciones: data.observaciones, latitud: data.latitud, longitud: data.longitud, fotoPaths: [...data.keptPaths, ...newPaths] }); setEditingMovement(null); await reload(park.id); }} />}
    {maintenanceItem && park && <MaintenanceModal item={maintenanceItem} onClose={() => setMaintenanceItem(null)} onSave={async d => { const paths = d.files.length ? await uploadInventoryDocuments(park.id, maintenanceItem.id, d.files, 'maintenance') : []; await addInventoryMaintenance(park.id, maintenanceItem.id, { tipo: d.tipo, fecha: d.fecha, proximaRevision: d.proximaRevision, proveedor: d.proveedor, mechanicName: d.mechanicName, coste: d.coste, observaciones: d.observaciones, signedDocumentPaths: paths, createdBy: null }); setMaintenanceItem(null); await reload(park.id); }} />}
    {qrItem && <Modal title={`QR · ${qrItem.nombre}`} onClose={() => setQrItem(null)}><div className="text-center"><img src={qrDataUrl} alt="Código QR" className="mx-auto w-64 h-64 rounded-xl bg-white p-3" /><div className="mt-3 font-bold">{qrItem.codigo}</div></div></Modal>}
  </div>;
};

const SummaryView = ({ items, movements, documents, shares, onOpenItem }: { items: InventoryItem[]; movements: InventoryMovement[]; documents: InventoryDocument[]; shares: InventoryParkShare[]; onOpenItem: (id: string) => void }) => <div className="grid lg:grid-cols-2 gap-4"><div className="ui-surface p-4 sm:p-5"><h3 className="font-black mb-3">Equipos en curso / incidencia</h3><div className="space-y-2">{items.filter(i => i.estado !== 'Disponible').slice(0, 12).map(i => { const responsible = itemSupervisor(i, shares); const color = responsible ? supervisorColor(responsible.userId, shares) : undefined; return <button key={i.id} onClick={() => onOpenItem(i.id)} className="w-full text-left rounded-xl border border-slate-200 dark:border-slate-800 p-3" style={color ? { borderLeftWidth: 4, borderLeftColor: color } : undefined}><div className="flex flex-col items-start justify-between gap-2 sm:flex-row"><div className="min-w-0 flex-1"><div className="break-words font-bold text-sm">{equipmentLabel(i)}</div><InventoryUsageBadge item={i} shares={shares} /></div><span className={`inline-flex h-auto max-w-full shrink-0 self-start items-center justify-center rounded-full border px-3 py-1 text-center text-xs font-bold leading-snug whitespace-normal sm:max-w-[45%] ${statusClass(i.estado)}`}>{i.estado}</span></div><div className="text-xs text-slate-500 mt-1 truncate">{i.ubicacionActual}</div></button>; })}{!items.some(i => i.estado !== 'Disponible') && <div className="text-sm text-slate-500">No hay equipos actualmente en curso.</div>}</div></div><div className="ui-surface p-4 sm:p-5"><h3 className="font-black mb-3">Actividad reciente</h3><div className="space-y-2">{movements.slice(0, 10).map(m => { const item = items.find(i => i.id === m.itemId); return <button key={m.id} onClick={() => onOpenItem(m.itemId)} className="w-full text-left rounded-xl border border-slate-200 dark:border-slate-800 p-3"><div className="font-bold text-sm">{item?.nombre || 'Equipo'} · {m.tipo}</div><div className="text-xs text-slate-500 mt-1">{m.destino} · {new Date(m.createdAt).toLocaleString('es-ES')}</div>{m.fotoUrls?.[0] && <img src={m.fotoUrls[0]} className="mt-2 w-full h-28 object-cover rounded-xl" alt="Estado del equipo" />}</button>; })}</div><div className="mt-4 text-xs text-slate-500">{documents.length} documentos archivados.</div></div></div>;

const InventoryView = ({ items, canDelete, selectionMode, selectedIds, onSelect, onPermanentDelete, documents, shares, categories, search, category, status, supervisorId, setSupervisorId, setSearch, setCategory, setStatus, onMove, onMaintenance, onDocument, onEdit, onQr, onTrace, onDelete }: { items: InventoryItem[]; canDelete: boolean; selectionMode: boolean; selectedIds: string[]; onSelect:(id:string)=>void; onPermanentDelete:(i:InventoryItem)=>void; documents: InventoryDocument[]; shares: InventoryParkShare[]; categories: string[]; search: string; category: string; status: string; supervisorId: string; setSupervisorId: (v: string) => void; setSearch: (v: string) => void; setCategory: (v: string) => void; setStatus: (v: string) => void; onMove: (i: InventoryItem) => void; onMaintenance: (i: InventoryItem) => void; onDocument: (i: InventoryItem) => void; onEdit: (i: InventoryItem) => void; onQr: (i: InventoryItem) => void; onTrace: (i: InventoryItem) => void; onDelete: (i: InventoryItem) => void }) => <div className="space-y-3"><div className="ui-surface p-3 grid sm:grid-cols-2 lg:grid-cols-4 gap-2"><input aria-label="Buscar equipo o responsable" className={inputClass} value={search} onChange={e => setSearch(e.target.value)} placeholder="Nombre, código o persona…" /><select className={inputClass} value={category} onChange={e => setCategory(e.target.value)}><option value="">Todas las categorías</option>{categories.map(c => <option key={c}>{c}</option>)}</select><select className={inputClass} value={status} onChange={e => setStatus(e.target.value)}><option value="">Todos los estados</option><option value="__IN_USE__">En uso (todos)</option>{STATUS_OPTIONS.map(s => <option key={s}>{s}</option>)}</select><select aria-label="Filtrar por responsable" className={inputClass} value={supervisorId} onChange={e => setSupervisorId(e.target.value)}><option value="">Todos los responsables</option>{inventorySupervisors(shares).map(share => <option key={share.userId} value={share.userId}>{share.displayName}</option>)}<option value="__UNASSIGNED__">En uso · responsable pendiente</option></select></div>{!items.length && <div role="status" className="ui-surface p-4 text-sm">No hay equipos que coincidan con los filtros.</div>}<div className="md:hidden space-y-3">{items.map(i => { const docs = documents.filter(d => d.itemId === i.id); const responsible = itemSupervisor(i, shares); const color = responsible ? supervisorColor(responsible.userId, shares) : undefined; return <div key={i.id} className="ui-surface p-4" style={color && inventoryIsInUse(i.estado) ? { borderLeftWidth: 4, borderLeftColor: color } : undefined}><div className="flex justify-between gap-3">{selectionMode&&<input type="checkbox" className="h-5 w-5 shrink-0" aria-label={`Seleccionar ${i.codigo} ${i.nombre}`} checked={selectedIds.includes(i.id)} onChange={()=>onSelect(i.id)}/>}<div className="min-w-0 flex-1"><div className="font-black">{i.codigo} · {i.nombre}</div><div className="text-xs text-slate-500 mt-1">{[i.marca, i.modelo, i.matricula || i.numeroSerie].filter(Boolean).join(' · ') || i.categoria}</div><div className="text-xs text-slate-400 mt-1 truncate">{i.ubicacionActual}</div><InventoryUsageBadge item={i} shares={shares} /></div><span className={`h-fit shrink-0 rounded-full border px-2 py-1 text-[10px] font-bold ${statusClass(i.estado)}`}>{i.estado}</span></div><div className="grid grid-cols-4 gap-2 mt-4"><QuickAction label="Mover" icon={<Truck />} onClick={() => onMove(i)} /><QuickAction label="Foto" icon={<Camera />} onClick={() => onMove(i)} /><QuickAction label={`Docs ${docs.length}`} icon={<FolderOpen />} onClick={() => onDocument(i)} /><QuickAction label="Trazar" icon={<MapPinned />} onClick={() => onTrace(i)} /></div><div className="flex gap-2 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800"><Action title="Mantenimiento" onClick={() => onMaintenance(i)} icon={<Stethoscope />} /><Action title="Editar" onClick={() => onEdit(i)} icon={<Edit3 />} /><Action title="QR" onClick={() => void onQr(i)} icon={<QrCode />} />{canDelete&&i.activo&&<Action title="Dar de baja" onClick={() => onDelete(i)} icon={<CircleDot />} />}{canDelete&&<Action title="Eliminar definitivamente" danger onClick={() => onPermanentDelete(i)} icon={<Trash2 />} />}</div></div>; })}</div><div className="hidden md:block ui-surface overflow-x-auto"><table className="w-full text-sm"><thead className="bg-slate-50 dark:bg-slate-800/60 text-[11px] uppercase text-slate-500"><tr>{selectionMode&&<th className="p-2 text-left">Sel.</th>}<th className="p-3 text-left">Equipo</th><th className="p-3 text-left">Estado</th><th className="p-3 text-left">Ubicación</th><th className="p-3 text-left">Responsable</th><th className="p-3 text-left">Docs</th><th className="p-3 text-right">Acciones</th></tr></thead><tbody>{items.map(i => { const responsible = itemSupervisor(i, shares); const color = responsible ? supervisorColor(responsible.userId, shares) : undefined; return <tr key={i.id} className="border-t border-slate-100 dark:border-slate-800">{selectionMode&&<td className="p-2"><input type="checkbox" className="h-5 w-5" aria-label={`Seleccionar ${i.codigo} ${i.nombre}`} checked={selectedIds.includes(i.id)} onChange={()=>onSelect(i.id)}/></td>}<td className="p-3" style={color && inventoryIsInUse(i.estado) ? { borderLeft: `4px solid ${color}` } : undefined}><b>{i.codigo} · {i.nombre}</b><div className="text-xs text-slate-500">{[i.marca, i.modelo, i.matricula || i.numeroSerie].filter(Boolean).join(' · ') || i.categoria}</div></td><td className="p-3"><span className={`rounded-full border px-2 py-1 text-[10px] font-bold ${statusClass(i.estado)}`}>{i.estado}</span></td><td className="p-3 text-xs">{i.ubicacionActual}</td><td className="p-3 text-xs"><InventoryUsageBadge item={i} shares={shares} /></td><td className="p-3">{documents.filter(d => d.itemId === i.id).length}</td><td className="p-3"><div className="flex justify-end gap-1"><Action title="Mover" onClick={() => onMove(i)} icon={<Truck />} /><Action title="Mantenimiento" onClick={() => onMaintenance(i)} icon={<Stethoscope />} /><Action title="Documentos" onClick={() => onDocument(i)} icon={<FolderOpen />} /><Action title="Editar" onClick={() => onEdit(i)} icon={<Edit3 />} /><Action title="QR" onClick={() => void onQr(i)} icon={<QrCode />} /><Action title="Trazabilidad" onClick={() => onTrace(i)} icon={<MapPinned />} />{canDelete&&i.activo&&<Action title="Dar de baja" onClick={() => onDelete(i)} icon={<CircleDot />} />}{canDelete&&<Action title="Eliminar definitivamente" danger onClick={() => onPermanentDelete(i)} icon={<Trash2 />} />}</div></td></tr>; })}</tbody></table></div></div>;

const QuickAction = ({ label, icon, onClick }: { label: string; icon: React.ReactNode; onClick: () => void }) => <button onClick={onClick} className="min-h-16 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex flex-col items-center justify-center gap-1 text-[11px] font-bold [&>svg]:w-5 [&>svg]:h-5">{icon}<span>{label}</span></button>;

const MovementsView = ({ actorId,onNotify,movements, items, onTrace, onEdit, onDelete }: { actorId:string;onNotify:(id:string)=>void; movements: InventoryMovement[]; items: InventoryItem[]; onTrace: (id: string) => void; onEdit: (m: InventoryMovement) => void; onDelete: (m: InventoryMovement) => void }) => <div className="ui-surface overflow-hidden"><div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800"><h3 className="font-black">Movimientos</h3><p className="text-xs text-slate-500 mt-1">Los errores pueden corregirse o eliminarse. La modificación queda guardada en la auditoría interna.</p></div><div className="divide-y divide-slate-100 dark:divide-slate-800">{movements.map(m => { const item = items.find(i => i.id === m.itemId); return <div key={m.id} className="p-4"><div className="flex gap-3"><button onClick={() => onTrace(m.itemId)} className="flex-1 text-left min-w-0"><div className="font-bold">{item ? equipmentLabel(item) : 'Equipo'} · {m.tipo}</div><div className="text-xs text-slate-500 mt-1">{m.origen} → {m.destino}</div><div className="text-[10px] text-slate-400 mt-1">{new Date(m.createdAt).toLocaleString('es-ES')}</div>{m.observaciones?.includes(BREAKDOWN_NOTICE) && <div className="mt-2 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700"><Mail className="w-3 h-3" />Aviso a mantenimiento preparado</div>}</button>{m.fotoUrls?.[0] && <img src={m.fotoUrls[0]} alt="Estado" className="w-20 h-16 rounded-xl object-cover" />}</div><div className="flex gap-2 mt-3">{m.tipo==='Avería'&&m.createdBy===actorId&&<button className="min-h-[44px] rounded-xl border px-3 text-sm font-bold" onClick={()=>onNotify(m.id)}>Avisar al mecánico por Gmail</button>}<Action title="Editar movimiento" onClick={() => onEdit(m)} icon={<Edit3 />} /><Action title="Eliminar movimiento" danger onClick={() => onDelete(m)} icon={<Trash2 />} /><Action title="Ver trazabilidad" onClick={() => onTrace(m.itemId)} icon={<MapPinned />} /></div></div>; })}</div></div>;

const MaintenanceView = ({ maintenance, items, onAdd }: { maintenance: InventoryMaintenance[]; items: InventoryItem[]; onAdd: (i: InventoryItem) => void }) => <div className="grid lg:grid-cols-[1fr_320px] gap-4"><div className="ui-surface overflow-hidden"><div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 font-black">Historial de mantenimiento</div><div className="divide-y divide-slate-100 dark:divide-slate-800">{maintenance.map(m => { const item = items.find(i => i.id === m.itemId); return <div key={m.id} className="p-4"><div className="font-bold">{item?.nombre || 'Equipo'} · {m.tipo}</div><div className="text-xs text-slate-500 mt-1">{m.fecha}{m.proximaRevision ? ` · Próxima: ${m.proximaRevision}` : ''}{m.proveedor ? ` · ${m.proveedor}` : ''}</div>{m.observaciones && <div className="text-xs mt-2">{m.observaciones}</div>}<div className="flex flex-wrap gap-2 mt-3">{m.signedDocumentUrls?.map((d, idx) => <a key={d.path} href={d.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs font-bold"><Download className="w-3.5 h-3.5" />Parte {idx + 1}</a>)}</div></div>; })}</div></div><div className="ui-surface p-4 sm:p-5"><h3 className="font-black mb-3">Registrar actuación</h3><div className="space-y-2">{items.map(i => <button key={i.id} onClick={() => onAdd(i)} className="w-full text-left p-3 rounded-xl border border-slate-200 dark:border-slate-800"><div className="font-bold text-sm">{i.nombre}</div><div className="text-[10px] text-slate-400">{i.codigo} · {i.estado}</div></button>)}</div></div></div>;

const DocumentsView = ({ park, items, documents, selectedItem, setSelectedItem, onReload }: { park: InventoryPark; items: InventoryItem[]; documents: InventoryDocument[]; selectedItem: InventoryItem | null; setSelectedItem: (i: InventoryItem | null) => void; onReload: () => Promise<void> }) => {
  const [uploadItem, setUploadItem] = useState<InventoryItem | null>(null); const [mailBusy, setMailBusy] = useState(false);
  const current = selectedItem || items[0] || null; const currentDocs = current ? documents.filter(d => d.itemId === current.id) : []; const missing = REQUIRED_MACHINE_DOCS.filter(t => !currentDocs.some(d => d.documentType === t));
  const sendMail = async () => { if (!park.coordinatorEmail) return alert('Guarda primero el correo del coordinador / responsable de mecánica.'); if (!current || !currentDocs.length) return; setMailBusy(true); try { const docs = await createInventoryDocumentMailLinks(currentDocs, 60); const body = ['Documentación de maquinaria', '', `Equipo: ${current.nombre}`, `Código: ${current.codigo}`, '', ...docs.map(d => `- ${d.documentType}: ${d.downloadUrl}`)].join('\n'); window.location.href = `mailto:${encodeURIComponent(park.coordinatorEmail)}?subject=${encodeURIComponent(`Documentación maquinaria · ${current.nombre}`)}&body=${encodeURIComponent(body)}`; } finally { setMailBusy(false); } };
  return <div className="space-y-4"><div className="ui-surface p-4"><Field label="Equipo"><select className={inputClass} value={current?.id || ''} onChange={e => setSelectedItem(items.find(i => i.id === e.target.value) || null)}>{items.map(i => <option key={i.id} value={i.id}>{equipmentLabel(i)}</option>)}</select></Field><div className="grid grid-cols-2 gap-2 mt-3"><button disabled={!current} onClick={() => current && setUploadItem(current)} className="rounded-xl bg-brand-primary text-white px-3 py-3 text-sm font-bold inline-flex items-center justify-center gap-2"><Upload className="w-4 h-4" />Subir</button><button disabled={!current || mailBusy} onClick={() => void sendMail()} className="rounded-xl border px-3 py-3 text-sm font-bold inline-flex items-center justify-center gap-2"><Mail className="w-4 h-4" />Enviar</button></div>{current && <div className={`mt-3 rounded-xl border p-3 text-xs ${missing.length ? 'border-amber-200 bg-amber-50 dark:bg-amber-950/20' : 'border-emerald-200 bg-emerald-50 dark:bg-emerald-950/20'}`}><b>{missing.length ? 'Expediente incompleto' : 'Documentación básica completa'}</b>{missing.length > 0 && <div className="mt-1">Pendiente: {missing.join(' · ')}</div>}</div>}</div><div className="space-y-2">{currentDocs.map(doc => <div key={doc.id} className="ui-surface p-4 flex gap-3 justify-between"><div className="min-w-0"><div className="font-bold">{doc.documentType}</div><div className="text-xs text-slate-500 truncate">{doc.title}</div></div><div className="flex gap-2"><a href={doc.downloadUrl} target="_blank" rel="noreferrer" className="w-10 h-10 grid place-items-center rounded-xl border"><Download className="w-4 h-4" /></a><button onClick={async () => { if (!confirm('¿Eliminar documento?')) return; await deleteInventoryDocument(doc); await onReload(); }} className="w-10 h-10 grid place-items-center rounded-xl border border-red-200 text-red-600"><Trash2 className="w-4 h-4" /></button></div></div>)}</div>{uploadItem && <DocumentUploadModal park={park} item={uploadItem} onClose={() => setUploadItem(null)} onSaved={async () => { setUploadItem(null); await onReload(); }} />}</div>;
};

const TraceView = ({ park, shares, items, selectedId, setSelectedId, movements, onEdit, onDelete }: { park: InventoryPark; shares: InventoryParkShare[]; items: InventoryItem[]; selectedId: string; setSelectedId: (s: string) => void; movements: InventoryMovement[]; onEdit: (m: InventoryMovement) => void; onDelete: (m: InventoryMovement) => void }) => {
  const base = parkBaseLocation(park);
  const movingItems = useMemo(() => items.filter(i => /obra|traslado|aver|repar/i.test(i.estado) && i.ubicacionActual !== base), [items, base]);
  const item = movingItems.find(i => i.id === selectedId) || movingItems[0] || null;

  useEffect(() => { if (item && item.id !== selectedId) setSelectedId(item.id); }, [item, selectedId, setSelectedId]);

  if (!movingItems.length) return <div className="ui-surface p-5 text-sm text-slate-500">No hay equipos actualmente desplazados o en movimiento. En Trazabilidad se muestran los equipos asignados a obra, en traslado o con una incidencia fuera de la nave.</div>;

  return <div className="space-y-4">
    <div className="ui-surface p-4 space-y-4">
      <Field label="Equipo"><select value={item?.id || ''} onChange={e => setSelectedId(e.target.value)} className={inputClass}>{movingItems.map(i => <option key={i.id} value={i.id}>{equipmentLabel(i)}</option>)}</select></Field>
      {item && <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
        <div className="flex flex-wrap justify-between gap-3"><div><div className="text-lg font-black">{item.codigo} · {item.nombre}</div><div className="text-xs text-slate-500 mt-1">{item.categoria}</div></div><span className={`h-fit inline-flex rounded-full border px-2.5 py-1 text-[11px] font-bold ${statusClass(item.estado)}`}>{item.estado}</span></div>
        <div className="mt-3"><InventoryUsageBadge item={item} shares={shares} /></div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mt-4 text-xs">
          <div><div className="text-[10px] uppercase font-black text-slate-400">Marca</div><div className="font-semibold mt-1">{item.marca || '—'}</div></div>
          <div><div className="text-[10px] uppercase font-black text-slate-400">Modelo</div><div className="font-semibold mt-1">{item.modelo || '—'}</div></div>
          <div><div className="text-[10px] uppercase font-black text-slate-400">Matrícula</div><div className="font-semibold mt-1">{item.matricula || '—'}</div></div>
          <div><div className="text-[10px] uppercase font-black text-slate-400">Nº de serie</div><div className="font-semibold mt-1 break-all">{item.numeroSerie || '—'}</div></div>
          <div><div className="text-[10px] uppercase font-black text-slate-400">Ubicación actual</div><div className="font-semibold mt-1">{item.ubicacionActual || '—'}</div></div>
        </div>
      </div>}
    </div>
    <div className="ui-surface p-4 sm:p-5"><h3 className="font-black flex items-center gap-2"><MapPinned className="w-5 h-5 text-brand-primary" />Mapa visual</h3><p className="text-xs text-slate-500 mt-1">Cada punto con fotografía muestra el estado del equipo en ese momento.</p><TraceMap movements={movements} /></div>
    <div className="ui-surface p-4 sm:p-5"><h3 className="font-black mb-4">Trazabilidad completa</h3><div className="relative pl-7 space-y-4 before:absolute before:left-[10px] before:top-2 before:bottom-2 before:w-px before:bg-slate-300 dark:before:bg-slate-700"><div className="relative"><CircleDot className="absolute -left-7 top-0 w-5 h-5 text-brand-primary bg-white dark:bg-slate-900" /><div className="font-bold text-sm">{base}</div><div className="text-[10px] text-slate-400">Parque base</div></div>{movements.map((m, idx) => { const cleanObs = (m.observaciones || '').replace(BREAKDOWN_NOTICE, '').trim(); return <div key={m.id} className="relative"><CircleDot className="absolute -left-7 top-0 w-5 h-5 text-brand-primary bg-white dark:bg-slate-900" /><div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3"><div className="flex justify-between gap-2"><div><div className="font-bold text-sm">{idx + 1}. {m.tipo} → {m.destino}</div><div className="text-[10px] text-slate-400 mt-1">{new Date(m.createdAt).toLocaleString('es-ES')}</div>{m.observaciones?.includes(BREAKDOWN_NOTICE) && <div className="mt-2 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700"><Mail className="w-3 h-3" />Aviso a mantenimiento preparado</div>}</div><div className="flex gap-1"><Action title="Editar" onClick={() => onEdit(m)} icon={<Edit3 />} /><Action title="Eliminar" danger onClick={() => onDelete(m)} icon={<Trash2 />} /></div></div>{cleanObs && <div className="text-xs mt-2">{cleanObs}</div>}{m.fotoUrls?.length ? <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-3">{m.fotoUrls.map((url, i) => <a key={url} href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Estado ${i + 1}`} className="w-full h-32 sm:h-36 object-cover rounded-xl border" /></a>)}</div> : <div className="mt-2 text-[10px] text-slate-400">Sin fotografía asociada</div>}</div></div>; })}</div></div>
  </div>;
};

const TraceMap = ({ movements }: { movements: InventoryMovement[] }) => {
  const geo = movements.filter(m => m.latitud != null && m.longitud != null);
  if (!geo.length) return <div className="mt-4 rounded-2xl border border-dashed p-5 text-sm text-slate-500">Aún no hay movimientos con coordenadas. Al registrar un movimiento desde el móvil pulsa «Ubicación actual».</div>;
  const xs = geo.map(m => Number(m.longitud)); const ys = geo.map(m => Number(m.latitud)); const minX = Math.min(...xs); const maxX = Math.max(...xs); const minY = Math.min(...ys); const maxY = Math.max(...ys);
  const pts = geo.map((m, idx) => ({ m, idx, x: 8 + 84 * ((Number(m.longitud) - minX) / ((maxX - minX) || 1)), y: 86 - 72 * ((Number(m.latitud) - minY) / ((maxY - minY) || 1)) }));
  return <div className="mt-4 relative h-72 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"><svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full">{pts.slice(1).map((p, i) => <line key={`${p.m.id}-line`} x1={pts[i].x} y1={pts[i].y} x2={p.x} y2={p.y} stroke="currentColor" strokeWidth="0.8" className="text-brand-primary" />)}</svg>{pts.map(p => <div key={p.m.id} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${p.x}%`, top: `${p.y}%` }} title={`${p.idx + 1}. ${p.m.destino}`}>{p.m.fotoUrls?.[0] ? <img src={p.m.fotoUrls[0]} className="w-12 h-12 sm:w-14 sm:h-14 rounded-full object-cover border-4 border-white dark:border-slate-900 shadow-lg ring-2 ring-brand-primary" alt={`Punto ${p.idx + 1}`} /> : <div className="w-9 h-9 rounded-full bg-brand-primary text-white border-4 border-white dark:border-slate-900 shadow-lg grid place-items-center text-xs font-black">{p.idx + 1}</div>}<div className="absolute -bottom-2 -right-2 w-6 h-6 rounded-full bg-slate-900 text-white text-[10px] font-black grid place-items-center">{p.idx + 1}</div></div>)}</div>;
};

const ItemModal = ({ item, categories, baseLocation, onClose, onSave }: { item: Partial<InventoryItem> & { nombre: string; categoria: string }; categories: string[]; baseLocation: string; onClose: () => void; onSave: (i: any) => Promise<void> }) => { const [d, setD] = useState({ ...item, ubicacionActual: item.ubicacionActual || baseLocation }); const [saving, setSaving] = useState(false); return <Modal title={item.id ? 'Editar equipo' : 'Nuevo equipo'} onClose={onClose}><form onSubmit={async e => { e.preventDefault(); setSaving(true); try { await onSave(d); } finally { setSaving(false); } }} className="grid sm:grid-cols-2 gap-4"><Field label="Código"><input className={inputClass} value={d.codigo || ''} onChange={e => setD({ ...d, codigo: e.target.value })} /></Field><Field label="Categoría"><input list="inventory-categories" required className={inputClass} value={d.categoria || ''} onChange={e => setD({ ...d, categoria: e.target.value })} /><datalist id="inventory-categories">{categories.map(c => <option key={c} value={c} />)}</datalist></Field><div className="sm:col-span-2"><Field label="Equipo"><input required className={inputClass} value={d.nombre || ''} onChange={e => setD({ ...d, nombre: e.target.value })} /></Field></div><Field label="Marca"><input className={inputClass} value={d.marca || ''} onChange={e => setD({ ...d, marca: e.target.value })} /></Field><Field label="Modelo"><input className={inputClass} value={d.modelo || ''} onChange={e => setD({ ...d, modelo: e.target.value })} /></Field><Field label="Nº serie"><input className={inputClass} value={d.numeroSerie || ''} onChange={e => setD({ ...d, numeroSerie: e.target.value })} /></Field><Field label="Matrícula"><input className={inputClass} value={d.matricula || ''} onChange={e => setD({ ...d, matricula: e.target.value })} /></Field><Field label="Estado"><select className={inputClass} value={d.estado || 'Disponible'} onChange={e => setD({ ...d, estado: e.target.value })}>{STATUS_OPTIONS.map(s => <option key={s}>{s}</option>)}</select></Field><Field label="Ubicación"><input className={inputClass} value={d.ubicacionActual || ''} onChange={e => setD({ ...d, ubicacionActual: e.target.value })} /></Field><div className="sm:col-span-2"><Field label="Observaciones"><textarea rows={3} className={inputClass} value={d.observaciones || ''} onChange={e => setD({ ...d, observaciones: e.target.value })} /></Field></div><div className="sm:col-span-2 flex justify-end gap-2"><button type="button" onClick={onClose} className="px-4 py-3 rounded-xl border font-bold text-sm">Cancelar</button><button disabled={saving} className="px-5 py-3 rounded-xl bg-brand-primary text-white font-bold text-sm">Guardar</button></div></form></Modal>; };

const LocationButton = ({ onLocation }: { onLocation: (lat: number, lng: number) => void }) => <button type="button" onClick={() => navigator.geolocation?.getCurrentPosition(p => onLocation(p.coords.latitude, p.coords.longitude), () => alert('No se pudo obtener la ubicación. Revisa el permiso de localización.'))} className="w-full rounded-xl border border-brand-primary/30 bg-brand-primary/5 text-brand-primary py-3 text-sm font-bold inline-flex items-center justify-center gap-2"><Navigation className="w-4 h-4" />Ubicación actual</button>;

const MovementModal = ({ actorId, item, shares, savedObras, baseLocation, maintenanceEmail, onClose, onSave }: { actorId:string; item: InventoryItem; shares: InventoryParkShare[]; savedObras: string[]; baseLocation: string; maintenanceEmail: string; onClose: () => void; onSave: (d: any) => Promise<void> }) => {
  const [tipo, setTipo] = useState('Salida a obra'); const [destino, setDestino] = useState(''); const [estadoNuevo, setEstadoNuevo] = useState('Asignada a obra'); const [observaciones, setObservaciones] = useState(''); const [files, setFiles] = useState<File[]>([]); const [coords, setCoords] = useState<{ latitud: number | null; longitud: number | null }>({ latitud: null, longitud: null }); const [saving, setSaving] = useState(false);
  const [responsableId, setResponsableId] = useState(() => inventorySupervisors(shares).some(share => share.userId === actorId) ? actorId : '');
  const [movementId] = useState(() => crypto.randomUUID());
  const [saveError, setSaveError] = useState('');
  const savingRequest = useRef(false);
  useEffect(() => {
    const states: Record<string, string> = { 'Salida a obra': 'Asignada a obra', 'Traslado': 'En traslado', 'Devolución a nave': 'Disponible', 'Avería': 'Averiada', 'Envío a reparación': 'En reparación', 'Regreso de reparación': 'Disponible' };
    if (states[tipo]) setEstadoNuevo(states[tipo]);
    if (tipo === 'Devolución a nave' || tipo === 'Regreso de reparación') setDestino(baseLocation);
    else if (tipo === 'Avería') setDestino(item.ubicacionActual);
  }, [tipo, baseLocation, item.ubicacionActual]);
  const isBreakdown = tipo === 'Avería';
  return <Modal title={`Movimiento · ${item.nombre}`} onClose={saving ? () => {} : onClose}><form className="space-y-4" onSubmit={async e => { e.preventDefault(); if (savingRequest.current) return; if (!destino.trim() || (inventoryIsInUse(estadoNuevo) && !responsableId)) { setSaveError('Indica el destino y quién está usando el equipo.'); return; } savingRequest.current = true; setSaving(true); setSaveError(''); try { await onSave({ tipo, destino, estadoNuevo, responsableId, movementId, observaciones, files, ...coords }); } catch (error: any) { setSaveError(error?.message || 'No se pudo guardar el movimiento. Reintenta sin cerrar esta ventana.'); } finally { savingRequest.current = false; setSaving(false); } }}>
    <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs"><b>Equipo:</b> {equipmentLabel(item)}<br/><b>Origen:</b> {item.ubicacionActual}</div>
    <Field label="Tipo"><select className={inputClass} value={tipo} onChange={e => setTipo(e.target.value)}>{MOVEMENT_TYPES.map(x => <option key={x}>{x}</option>)}</select></Field>
    {isBreakdown && <div className={`rounded-xl border p-3 text-xs ${maintenanceEmail ? 'border-emerald-200 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-200' : 'border-amber-200 bg-amber-50 dark:bg-amber-950/20 text-amber-800 dark:text-amber-200'}`}>{maintenanceEmail ? <><b>Aviso automático preparado.</b><div className="mt-1">Al guardar la avería se enviará desde el Gmail autorizado del supervisor a <b>{maintenanceEmail}</b> con los datos de la máquina, obra e incidencia.</div></> : <><b>Falta configurar el correo de mantenimiento.</b><div className="mt-1">La avería se registrará igualmente, pero no se podrá preparar el aviso por correo hasta guardar el destinatario en «Parque, zona y uso compartido».</div></>}</div>}
    <Field label="Destino / obra"><input list="inventory-works" required className={inputClass} value={destino} onChange={e => setDestino(e.target.value)} /><datalist id="inventory-works">{savedObras.map(o => <option key={o} value={o} />)}<option value={baseLocation} /></datalist></Field>
    <Field label="Estado"><select className={inputClass} value={estadoNuevo} onChange={e => setEstadoNuevo(e.target.value)}>{STATUS_OPTIONS.map(s => <option key={s}>{s}</option>)}</select></Field>
    <Field label="Responsable / quién está usando el equipo"><select required={inventoryIsInUse(estadoNuevo)} disabled={!inventoryIsInUse(estadoNuevo) || saving} className={inputClass} value={inventoryIsInUse(estadoNuevo) ? responsableId : ''} onChange={event => setResponsableId(event.target.value)}><option value="">{inventoryIsInUse(estadoNuevo) ? 'Selecciona el supervisor que lo usa' : 'Sin usuario asignado'}</option>{inventorySupervisors(shares).map(share => <option key={share.userId} value={share.userId}>{share.displayName}</option>)}</select></Field>
    <p className="text-xs text-slate-500 dark:text-slate-400">El supervisor que registra el movimiento queda asociado al equipo. Puedes indicar quién lo está usando si es otra persona; al devolverlo se libera el uso, conservando al supervisor del movimiento.</p>
    {saveError && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800">{saveError}</p>}
    <Field label={isBreakdown ? 'Descripción de la avería' : 'Observaciones'}><textarea rows={isBreakdown ? 4 : 2} required={isBreakdown} className={inputClass} value={observaciones} onChange={e => setObservaciones(e.target.value)} placeholder={isBreakdown ? 'Describe qué le ocurre a la máquina, síntomas, daños observados…' : ''} /></Field>
    <div className="grid sm:grid-cols-2 gap-3"><label className="rounded-xl border p-3"><span className="text-xs font-bold flex items-center gap-2"><Camera className="w-4 h-4" />{isBreakdown ? 'Fotos de la avería' : 'Foto del estado'}</span><input type="file" accept="image/*" multiple onChange={e => setFiles(Array.from(e.target.files || []).slice(0, 4))} className="mt-3 block w-full text-xs" /><div className="mt-2 text-[10px] text-slate-500">Puedes hacer una foto, elegir de la fototeca o seleccionar imágenes desde Archivos/directorio.</div></label><div><LocationButton onLocation={(lat, lng) => setCoords({ latitud: lat, longitud: lng })} />{coords.latitud != null && <div className="text-[10px] text-emerald-600 mt-2 text-center">Ubicación registrada ✓</div>}</div></div>
    <button disabled={saving} className="w-full rounded-xl bg-brand-primary text-white py-3.5 font-black inline-flex items-center justify-center gap-2">{isBreakdown && maintenanceEmail ? <Mail className="w-4 h-4" /> : null}{saving ? 'Registrando…' : isBreakdown && maintenanceEmail ? 'Registrar avería y enviar por Gmail' : isBreakdown ? 'Registrar avería' : 'Registrar movimiento'}</button>
  </form></Modal>;
};

const MovementEditModal = ({ movement, item, onClose, onSave }: { movement: InventoryMovement; item: InventoryItem | null; onClose: () => void; onSave: (d: any) => Promise<void> }) => { const [tipo, setTipo] = useState(movement.tipo); const [destino, setDestino] = useState(movement.destino); const [estadoNuevo, setEstadoNuevo] = useState(movement.estadoNuevo || item?.estado || 'Disponible'); const [observaciones, setObservaciones] = useState((movement.observaciones || '').replace(BREAKDOWN_NOTICE, '').trim()); const [latitud, setLatitud] = useState<number | null>(movement.latitud ?? null); const [longitud, setLongitud] = useState<number | null>(movement.longitud ?? null); const [files, setFiles] = useState<File[]>([]); const [keptPaths, setKeptPaths] = useState<string[]>(movement.fotoPaths); const [busy, setBusy] = useState(false); return <Modal title="Corregir movimiento" onClose={onClose}><form className="space-y-4" onSubmit={async e => { e.preventDefault(); setBusy(true); try { const notice = movement.observaciones?.includes(BREAKDOWN_NOTICE) ? BREAKDOWN_NOTICE : ''; await onSave({ tipo, destino, estadoNuevo, observaciones: [observaciones, notice].filter(Boolean).join('\n'), latitud, longitud, files, keptPaths }); } finally { setBusy(false); } }}><div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/20 p-3 text-xs">Esta corrección actualiza la trazabilidad visible, pero el valor anterior permanece registrado en la auditoría interna.</div><Field label="Tipo"><select className={inputClass} value={tipo} onChange={e => setTipo(e.target.value)}>{MOVEMENT_TYPES.map(x => <option key={x}>{x}</option>)}</select></Field><Field label="Destino"><input required className={inputClass} value={destino} onChange={e => setDestino(e.target.value)} /></Field><Field label="Estado"><select className={inputClass} value={estadoNuevo} onChange={e => setEstadoNuevo(e.target.value)}>{STATUS_OPTIONS.map(s => <option key={s}>{s}</option>)}</select></Field><Field label="Observaciones"><textarea rows={2} className={inputClass} value={observaciones} onChange={e => setObservaciones(e.target.value)} /></Field>{movement.fotoUrls?.length ? <div><div className="text-[10px] uppercase font-black text-slate-400 mb-2">Fotos actuales · toca para quitar</div><div className="grid grid-cols-3 gap-2">{movement.fotoUrls.map((url, idx) => { const path = movement.fotoPaths[idx]; const kept = keptPaths.includes(path); return <button key={path} type="button" onClick={() => setKeptPaths(current => kept ? current.filter(p => p !== path) : [...current, path])} className={`relative rounded-xl overflow-hidden border-2 ${kept ? 'border-brand-primary' : 'border-red-400 opacity-40'}`}><img src={url} className="w-full h-24 object-cover" alt="Evidencia" />{!kept && <span className="absolute inset-0 grid place-items-center text-white bg-red-600/40 font-black text-xs">QUITAR</span>}</button>; })}</div></div> : null}<Field label="Añadir fotos"><input type="file" accept="image/*" multiple onChange={e => setFiles(Array.from(e.target.files || []).slice(0, 4))} className="block w-full text-xs" /><div className="mt-2 text-[10px] text-slate-500">Puedes hacer una foto, elegir de la fototeca o seleccionar imágenes desde Archivos/directorio.</div></Field><LocationButton onLocation={(lat, lng) => { setLatitud(lat); setLongitud(lng); }} />{latitud != null && <div className="text-[10px] text-emerald-600 text-center">Coordenadas guardadas ✓</div>}<button disabled={busy} className="w-full rounded-xl bg-brand-primary text-white py-3.5 font-black">Guardar corrección</button></form></Modal>; };

const MaintenanceModal = ({ item, onClose, onSave }: { item: InventoryItem; onClose: () => void; onSave: (d: any) => Promise<void> }) => { const [tipo, setTipo] = useState('Revisión / comprobación periódica'); const [fecha, setFecha] = useState(new Date().toISOString().slice(0, 10)); const [next, setNext] = useState(''); const [provider, setProvider] = useState(''); const [mechanicName, setMechanicName] = useState(''); const [cost, setCost] = useState(''); const [obs, setObs] = useState(''); const [files, setFiles] = useState<File[]>([]); const [busy, setBusy] = useState(false); return <Modal title={`Mantenimiento · ${item.nombre}`} onClose={onClose}><form className="grid sm:grid-cols-2 gap-4" onSubmit={async e => { e.preventDefault(); setBusy(true); try { await onSave({ tipo, fecha, proximaRevision: next || null, proveedor: provider || null, mechanicName: mechanicName || null, coste: cost ? Number(cost) : null, observaciones: obs, files }); } finally { setBusy(false); } }}><Field label="Tipo"><select className={inputClass} value={tipo} onChange={e => setTipo(e.target.value)}><option>Revisión / comprobación periódica</option><option>Mantenimiento preventivo</option><option>Reparación</option><option>Avería</option><option>ITV / inspección</option><option>Otro</option></select></Field><Field label="Fecha"><input required type="date" className={inputClass} value={fecha} onChange={e => setFecha(e.target.value)} /></Field><Field label="Próxima revisión"><input type="date" className={inputClass} value={next} onChange={e => setNext(e.target.value)} /></Field><Field label="Taller"><input className={inputClass} value={provider} onChange={e => setProvider(e.target.value)} /></Field><Field label="Mecánico / técnico"><input className={inputClass} value={mechanicName} onChange={e => setMechanicName(e.target.value)} /></Field><Field label="Coste"><input type="number" step="0.01" className={inputClass} value={cost} onChange={e => setCost(e.target.value)} /></Field><div className="sm:col-span-2"><Field label="Parte firmado"><input type="file" accept="application/pdf,image/*" multiple onChange={e => setFiles(Array.from(e.target.files || []).slice(0, 4))} className="block w-full text-sm" /></Field></div><div className="sm:col-span-2"><Field label="Observaciones"><textarea rows={3} className={inputClass} value={obs} onChange={e => setObs(e.target.value)} /></Field></div><div className="sm:col-span-2"><button disabled={busy} className="w-full rounded-xl bg-brand-primary text-white py-3.5 font-black">Guardar actuación</button></div></form></Modal>; };

const DocumentUploadModal = ({ park, item, onClose, onSaved }: { park: InventoryPark; item: InventoryItem; onClose: () => void; onSaved: () => Promise<void> }) => { const [type, setType] = useState<string>(MACHINE_DOCUMENT_TYPES[0]); const [title, setTitle] = useState(''); const [issueDate, setIssueDate] = useState(''); const [expiryDate, setExpiryDate] = useState(''); const [notes, setNotes] = useState(''); const [file, setFile] = useState<File | null>(null); const [busy, setBusy] = useState(false); return <Modal title={`Documento · ${item.nombre}`} onClose={onClose}><form className="space-y-4" onSubmit={async e => { e.preventDefault(); if (!file) return; setBusy(true); try { await addInventoryDocument({ parkId: park.id, itemId: item.id, documentType: type, title: title || file.name, file, issueDate: issueDate || null, expiryDate: expiryDate || null, notes: notes || null }); await onSaved(); } finally { setBusy(false); } }}><Field label="Tipo"><select className={inputClass} value={type} onChange={e => setType(e.target.value)}>{MACHINE_DOCUMENT_TYPES.map(t => <option key={t}>{t}</option>)}</select></Field><Field label="Título"><input className={inputClass} value={title} onChange={e => setTitle(e.target.value)} /></Field><div className="grid grid-cols-2 gap-3"><Field label="Emisión"><input type="date" className={inputClass} value={issueDate} onChange={e => setIssueDate(e.target.value)} /></Field><Field label="Caducidad"><input type="date" className={inputClass} value={expiryDate} onChange={e => setExpiryDate(e.target.value)} /></Field></div><Field label="Archivo"><input required type="file" accept="application/pdf,image/*" onChange={e => setFile(e.target.files?.[0] || null)} className="block w-full text-sm" /></Field><Field label="Notas"><textarea rows={2} className={inputClass} value={notes} onChange={e => setNotes(e.target.value)} /></Field><button disabled={busy} className="w-full rounded-xl bg-brand-primary text-white py-3.5 font-black">{busy ? 'Subiendo…' : 'Guardar documento'}</button></form></Modal>; };
