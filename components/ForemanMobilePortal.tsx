import WorkforceDocumentsPanel from './WorkforceDocumentsPanel';
import ForemanSignedDocuments from './ForemanSignedDocuments';
import ForemanOfflinePanel from './ForemanOfflinePanel';
import { reconcilePortalDownloads, prepareOfflineAttendance, queueOfflineAttendance, queuePortalSignature, synchronizePortalSignatures } from '../src/services/foremanOfflineService';
import { foremanVault, type ForemanVault } from '../src/lib/foremanLocalVault';
import { getAttendanceForemanEvidence, signAttendanceAsForeman } from '../src/services/foremanPortalService';
import { effectiveForemanTemplate, enabledForemanTemplate } from '../src/lib/foremanSignaturePolicy';
import { SIGNATURE_INK } from '../src/lib/signatureInk';
import { repeatForemanSignature, type ForemanSignatureTemplate } from '../src/lib/foremanSignatureTemplate';
import { reportOperationalError } from '../src/lib/operationalLog';
import { useHandwrittenSignature } from '../src/hooks/useHandwrittenSignature';
import { activateForemanPush, restoreForemanPush, disableForemanPush, foremanPushHelp } from '../src/services/foremanPushService';
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ModalPortal from './ModalPortal';
import { PreventionSection } from './PreventionSection';
import { appAlert, appConfirm } from '../src/lib/appDialog';
import { CheckCircle2, ChevronDown, ChevronRight, ClipboardList, ClipboardPenLine, Download, FileDown, FileSignature, GraduationCap, HardHat, Loader2, LogIn, LogOut, Maximize2, RefreshCw, RotateCcw, Save, Share2, ShieldCheck, Smartphone, Trash2, Wrench } from 'lucide-react';
import {
  ADDITIONAL_WORKSITE_DOCUMENTS,
  type AdditionalWorksiteDocumentType,
} from '../src/lib/worksiteAdditionalDocumentsCatalog';
import type { WorksiteDocumentContext } from '../src/lib/worksiteDocumentsPdf';
import {
  resolveForemanPortal,
  saveForemanAttendance,
  signForemanAttendance,
  revokeForemanAttendanceWorkerSignature,
   signMandatoryForemanDocument,
  revokeForemanOperationalWorkerSignature,
  finalizeForemanMandatoryDocument,
  correctForemanMandatoryWorkerName,
  getForemanMandatoryPdf,
  getForemanMandatorySignatures,
  repairForemanMandatoryAnchors,
  removeForemanMandatoryWorker,
  storeForemanMandatorySignedPdf,
  signImportedDocumentAsForeman,
  getImportedForemanSignature,
  createForemanOperationalDocument,
  updateForemanOperationalDraft,
  deleteForemanOperationalDraft,
  saveForemanAdditionalDraft,
  submitForemanAdditionalDraft,
  deleteForemanAdditionalDraft,
  deleteForemanAttendanceDraft,
  resubmitForemanDocument,
  type ForemanAttendanceRow,
  type ForemanMandatoryDocument,
  type ForemanPortalPayload,
} from '../src/services/foremanPortalService';
import { revokeMandatorySignatureV2, signMandatoryDocumentWorkerV2, submitMandatoryDocumentV2 } from '../src/services/mandatoryTraceabilityServiceV2';
import {
  analyzeMandatoryOriginalPdf,
  resolveMandatoryAnchorsWithOcrRows,
  base64ToBytes,
  buildSignedMandatoryPdf,
  bytesToBase64,
  sha256Hex,
  verifyMandatoryPdfFidelity,
  type MandatoryWorkerAnchor,
} from '../src/lib/mandatoryPdfOverlay';

const PartsPanel = lazy(()=>import('./PartsPanel'));
const ForemanVisitMinutes = lazy(()=>import('./ForemanVisitMinutes'));
const today = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};
const nowTime = () => new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const DEFAULT_EPIS = { casco:true, chaleco:true, orejeras:true, gafas:true, guantes:true, mascarillas:true, calzado:true };
const FOREMAN_DEVICE_TOKEN_KEY = 'pfea_foreman_device_token_v1';
const isStandaloneDisplay = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);
const isIosDevice = () => {
  const ua = navigator.userAgent.toLowerCase();
  const platform = String(navigator.platform || '').toLowerCase();
  return /iphone|ipad|ipod/.test(ua) || (platform.includes('mac') && navigator.maxTouchPoints > 1);
};
const isAndroidDevice = () => /android/i.test(navigator.userAgent);


export const SignaturePad: React.FC<{ title: string; onSave: (data: string) => void | Promise<void>; onCancel: () => void; draft?: {vault:ForemanVault|null;key:string} }> = ({ title, onSave, onCancel, draft }) => {
  const savingRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [draftValue,setDraftValue]=useState('');
  const [draftReady,setDraftReady]=useState(!draft?.vault);
  useEffect(()=>{let active=true;if(!draft?.vault){setDraftReady(true);return;}setDraftReady(false);void (draft.vault as ForemanVault).get<string>('signature-draft:'+draft.key).then(value=>{if(active&&value)setDraftValue(value);}).catch(()=>setSaveError('No se pudo recuperar el borrador de firma.')).finally(()=>{if(active)setDraftReady(true);});return()=>{active=false;};},[draft?.vault,draft?.key]);
  const { ref, handlers, clear, exportPng, error } = useHandwrittenSignature({ disabled: busy||!draftReady, value:draftValue, onChange:image=>{
    setDraftValue(image);void draft?.vault?.put('signature-draft:'+draft.key,image).catch(()=>setSaveError('No se pudo guardar el borrador en este dispositivo.'));
  } });
  const exportSignature = async () => {
    if (savingRef.current||!draftReady) return;
    const image = exportPng(true);
    if (!image) { setSaveError('Realiza la firma antes de guardarla.'); return; }
    savingRef.current = true; setBusy(true); setSaveError('');
    try { await onSave(image); await draft?.vault?.remove('signature-draft:'+draft.key).catch(()=>undefined); }
    catch (error:any) { setSaveError(error?.message || 'No se pudo guardar. Tu firma se conserva para reintentar.'); }
    finally { savingRef.current = false; setBusy(false); }
  };
  return <ModalPortal label={title}><div className="fixed inset-0 bg-slate-950/70 flex items-end sm:items-center justify-center p-0 sm:p-4" style={{paddingTop:'env(safe-area-inset-top)'}}>
    <div className="w-full max-w-lg rounded-t-3xl bg-white p-4 text-slate-900 shadow-2xl dark:bg-slate-900 dark:text-slate-50 sm:rounded-3xl sm:p-6" style={{paddingBottom:'max(16px, env(safe-area-inset-bottom))'}}>
      <h3 className="text-lg font-black text-slate-900 dark:text-slate-50">{title}</h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Firma con el dedo dentro del recuadro.</p>
      <canvas ref={ref} aria-label={title} className="mt-4 w-full h-[240px] sm:h-[280px] touch-none rounded-2xl border-2 border-slate-300 bg-white" {...handlers}/>
      {(error||saveError)&&<p role="alert" className="mt-2 text-sm font-bold text-red-700 dark:text-red-300">{error||saveError}</p>}
      <div className="fp-signature-actions mt-4 grid grid-cols-3 gap-2">
        <button disabled={busy} onClick={()=>{clear();setSaveError('');}} className="min-h-[52px] rounded-xl border border-slate-300 bg-white px-4 py-3 text-base font-bold text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-50 disabled:opacity-50"><RotateCcw className="inline w-4 h-4 mr-1"/>Borrar</button>
        <button disabled={busy} onClick={onCancel} className="min-h-[52px] rounded-xl border border-slate-300 bg-white px-4 py-3 text-base font-bold text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-50 disabled:opacity-50">Cancelar</button>
        <button disabled={busy} onClick={()=>void exportSignature()} className="min-h-[52px] rounded-xl bg-[#00548E] px-4 py-3 text-base font-black text-white disabled:opacity-50">{busy?'Guardando…':'Guardar'}</button>
      </div>
    </div>
  </div></ModalPortal>;
};

const PdfCanvasPreview: React.FC<{ bytes: Uint8Array; title: string; notice?: string; vault?: ForemanVault|null; onClose: () => void }> = ({ bytes, title, notice, vault, onClose }) => {
  const scrollRef=useRef<HTMLDivElement>(null);
  const hostRef=useRef<HTMLDivElement>(null);
  const [renderError,setRenderError]=useState('');
  const [rendering,setRendering]=useState(true);
  const [zoom,setZoom]=useState(1);

  useEffect(()=>{
    let cancelled=false;
    let pdf:any=null;
    let loadingTask:any=null;
    (async()=>{
      try{
        setRendering(true);
        setRenderError('');
        const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
        const workerModule=await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
        if(!pdfjs.GlobalWorkerOptions.workerSrc)pdfjs.GlobalWorkerOptions.workerSrc=workerModule.default;
        loadingTask=pdfjs.getDocument({data:bytes.slice(),useSystemFonts:true});
        pdf=await loadingTask.promise;
        const savedScroll=await vault?.get('pdf-scroll:'+title);
        const host=hostRef.current;
        if(!host||cancelled)return;
        host.innerHTML='';
        for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber+=1){
          if(cancelled)return;
          const page=await pdf.getPage(pageNumber);
          const base=page.getViewport({scale:1});
          const available=host.clientWidth||Math.min(window.innerWidth,900)*zoom;
          const scale=Math.min(3,available/base.width);
          const viewport=page.getViewport({scale});
          const canvas=document.createElement('canvas');
          canvas.width=Math.ceil(viewport.width);
          canvas.height=Math.ceil(viewport.height);
          canvas.style.width='100%';
          canvas.style.height='auto';
          canvas.style.display='block';
          canvas.style.background='#fff';
          canvas.style.boxShadow='0 8px 24px rgba(15,23,42,.12)';
          canvas.style.borderRadius='8px';
          const wrapper=document.createElement('div');
          wrapper.style.marginBottom='12px';
          wrapper.appendChild(canvas);
          host.appendChild(wrapper);
          const ctx=canvas.getContext('2d');
          if(!ctx)throw new Error('No se pudo preparar la vista del PDF.');
          await page.render({canvas,canvasContext:ctx,viewport}).promise;
        }
        if(!cancelled&&scrollRef.current)scrollRef.current.scrollTop=savedScroll||0;
      }catch(e:any){
        if(!cancelled)setRenderError(e?.message||'No se pudo mostrar el PDF.');
      }finally{
        if(!cancelled)setRendering(false);
      }
    })();
    return()=>{cancelled=true;void Promise.resolve(loadingTask?.destroy?.()).catch(()=>undefined);};
  },[bytes,zoom,vault,title]);

  return <ModalPortal label={title} layout="fullscreen"><div className="foreman-pdf-viewer">
    <div className="foreman-pdf-viewer-header dark:bg-slate-900" style={{paddingTop:'max(12px, env(safe-area-inset-top))'}}>
      <div className="min-w-0">
        <div className="truncate text-sm font-black text-slate-900 dark:text-slate-50">{title}</div>
        <div className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-300"><Maximize2 className="h-3.5 w-3.5"/>Pantalla completa · PDF real</div>
      </div>
      <button type="button" onClick={onClose} className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-black text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-50">Cerrar</button>
    </div>
    <div className="foreman-pdf-viewer-tools" aria-label="Escala del PDF">
      <button type="button" aria-label="Reducir PDF" disabled={zoom<=1} onClick={()=>setZoom(value=>Math.max(1,value-.5))}>−</button>
      <span aria-live="polite">{Math.round(zoom*100)} %</span>
      <button type="button" aria-label="Ampliar PDF" disabled={zoom>=3} onClick={()=>setZoom(value=>Math.min(3,value+.5))}>+</button>
      <button type="button" onClick={()=>setZoom(1)}>Ajustar a pantalla</button>
    </div>
    <div ref={scrollRef} onScroll={event=>{void vault?.put('pdf-scroll:'+title,event.currentTarget.scrollTop).catch(()=>undefined);}} className="foreman-pdf-viewer-pages" style={{paddingBottom:'max(16px, env(safe-area-inset-bottom))',WebkitOverflowScrolling:'touch'}}>
      {notice&&<div className="mx-auto mb-3 max-w-[900px] rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-bold leading-5 text-amber-900 dark:border-amber-700 dark:bg-amber-950/80 dark:text-amber-50">{notice}</div>}
      {rendering&&<div className="mx-auto mt-8 max-w-md rounded-2xl bg-white p-5 text-center text-sm font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-200">Cargando PDF…</div>}
      {renderError&&<div className="mx-auto mt-8 max-w-md rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-800 dark:border-rose-700 dark:bg-rose-950/80 dark:text-rose-100">{renderError}</div>}
      <div ref={hostRef} style={{width:`min(${900*zoom}px, ${100*zoom}%)`,margin:'0 auto'}} />
    </div>
  </div></ModalPortal>;
};

const ForemanMobilePortalContent: React.FC<{ token: string }> = ({ token }) => {
  const [data,setData]=useState<ForemanPortalPayload|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [tab,setTab]=useState<'mandatory'|'epis'|'formacion'|'maquinaria'|'control'|'documents'|'completed'|'prevention'|'visits'|'parts'>(()=>new URLSearchParams(window.location.search).has('parts')?'parts':'mandatory');
  const [documentView,setDocumentView]=useState<'other'|'rechazo_voluntario'|'salida_obra'>('other');
  const [date,setDate]=useState(today());
  const [attendanceEvidence,setAttendanceEvidence]=useState<any>(null);
  const [attendanceSigning,setAttendanceSigning]=useState(false);
  const [attendanceSignatureRevision,setAttendanceSignatureRevision]=useState<string|null>(null);
  const [rows,setRows]=useState<ForemanAttendanceRow[]>([]);
  const [signing,setSigning]=useState<{workerId:number;kind:'entry'|'exit'}|null>(null);
  const [saving,setSaving]=useState(false);
  const [selectedPeriodKeys,setSelectedPeriodKeys]=useState<Set<string>>(new Set());
  const [trainingAction,setTrainingAction]=useState('Información y formación preventiva del puesto de trabajo y de la obra');
  const [trainingDuration,setTrainingDuration]=useState('');
  const [epiSelection,setEpiSelection]=useState<Record<string,boolean>>(DEFAULT_EPIS);
  const [machineryByWorker,setMachineryByWorker]=useState<Record<string,string>>({});
  const [globalMachinery,setGlobalMachinery]=useState('');
  const [docType,setDocType]=useState<AdditionalWorksiteDocumentType>('ausencia_trabajador');
  const [workerId,setWorkerId]=useState<number|''>('');
  const [answers,setAnswers]=useState<Record<string,string>>({});
  const [docSignatures,setDocSignatures]=useState<Record<string,string>>({});
  const [docSigning,setDocSigning]=useState<'worker'|'foreman'|null>(null);
  const [correctionDocumentId,setCorrectionDocumentId]=useState<string>('');
  const [additionalDraftId,setAdditionalDraftId]=useState('');
  const [operationalEdit,setOperationalEdit]=useState<{
    id:string;type:string;workDate:string;workerIds:number[];details:Record<string,any>;
    signedCount:number;
  }|null>(null);
  const [operationalWorkerSearch,setOperationalWorkerSearch]=useState('');
  const [mandatorySigning,setMandatorySigning]=useState<{documentId:string;workerId:number;documentWorkerId?:string;name:string}|null>(null);
  const [mandatoryWorkerChoice,setMandatoryWorkerChoice]=useState<Record<string,string>>({});
  const [installPromptAvailable,setInstallPromptAvailable]=useState(Boolean(window.__profeaInstallPrompt));
  const [installHelpVisible,setInstallHelpVisible]=useState(false);
  const [installedStandalone,setInstalledStandalone]=useState(isStandaloneDisplay());
  const [pdfPreview,setPdfPreview]=useState<{bytes:Uint8Array;title:string;notice?:string;documentId?:string}|null>(null);
  const [operationFeedback,setOperationFeedback]=useState('');
  // Prevent accidental duplicate relations from rapid repeated taps.
  const preparingOperationalRef=useRef(false);
  const submittingAdditionalRef=useRef(false);
  const revokingWorkerSignatureRef=useRef(false);
  const [focusDocumentId,setFocusDocumentId]=useState('');
  const [pushActive,setPushActive]=useState(false);
  const [pushBusy,setPushBusy]=useState(false);
  const [pushMessage,setPushMessage]=useState('');
  const [pushDocumentId,setPushDocumentId]=useState(()=>new URLSearchParams(window.location.search).get('document')||'');
  useEffect(()=>{let alive=true;void restoreForemanPush(token).then(active=>{if(alive)setPushActive(active);}).catch(()=>{if(alive)setPushMessage('No se pudieron comprobar los avisos. Pulsa Activar para volver a intentarlo.');});return()=>{alive=false;};},[token]);
  const togglePush=async()=>{
    if(pushBusy)return;
    setPushBusy(true);setPushMessage('');
    try{if(pushActive){await disableForemanPush(token);setPushActive(false);setPushMessage('Avisos desactivados en este dispositivo.');}
    else{await activateForemanPush(token);setPushActive(true);setPushMessage('Recibirás un aviso cuando llegue un documento nuevo a tu obra.');}}
    catch(error:any){setPushMessage(error?.message||'No se pudieron activar los avisos.');}
    finally{setPushBusy(false);}
  };

  const [selectedMandatoryPeriodKeys,setSelectedMandatoryPeriodKeys]=useState<Set<string>>(new Set());
  const [expandedMandatoryDocuments,setExpandedMandatoryDocuments]=useState<Set<string>>(new Set());
  const [mandatorySignatureImages,setMandatorySignatureImages]=useState<Record<string,Record<string,string>>>({});
  const [foremanDocumentSigning,setForemanDocumentSigning]=useState<string|null>(null);
  const [foremanDocumentSignatureRevision,setForemanDocumentSignatureRevision]=useState<string|null>(null);
  const [foremanEvidence,setForemanEvidence]=useState<Record<string,{signed:boolean;signature?:string;signedAt?:string}>>({});
  useEffect(()=>{
    let alive=true;
    const pending=(data?.mandatoryDocuments||[]).filter(doc=>expandedMandatoryDocuments.has(doc.id)&&enabledForemanTemplate(doc));
    void Promise.all(pending.map(async doc=>{
      const evidence=await getImportedForemanSignature(token,doc.id);
      if(alive)setForemanEvidence(previous=>({...previous,[doc.id]:evidence}));
    })).catch((e:any)=>{if(alive)setError(e?.message||'No se pudo comprobar la firma del encargado.');});
    return()=>{alive=false;};
  },[token,data?.mandatoryDocuments,expandedMandatoryDocuments]);
  const [nameCorrection,setNameCorrection]=useState<{documentId:string;workerId:number;value:string}|null>(null);

  const [refreshingDocuments,setRefreshingDocuments]=useState(false);
  const [documentsUpdatedAt,setDocumentsUpdatedAt]=useState('');
  const vaultRef=useRef<ForemanVault|null>(null);
  const workspaceRestoredRef=useRef(false);
  const localRowsRef=useRef<{date:string;rows:ForemanAttendanceRow[]}|null>(null);
  const storageBlockedRef=useRef(false);
  const [workspaceReady,setWorkspaceReady]=useState(false);
  const [localSaveStatus,setLocalSaveStatus]=useState('Recuperando trabajo…');
  const [connectionOnline,setConnectionOnline]=useState(navigator.onLine);
  const workspaceRef=useRef<any>(null);
  workspaceRef.current={signing,mandatorySigning,foremanDocumentSigning,docSigning,attendanceSigning,attendanceSignatureRevision,foremanDocumentSignatureRevision,rowDraft:localRowsRef.current,tab,date,rows,trainingAction,trainingDuration,epiSelection,machineryByWorker,globalMachinery,docType,workerId,answers,docSignatures,correctionDocumentId,
    selectedPeriodKeys:[...selectedPeriodKeys],selectedMandatoryPeriodKeys:[...selectedMandatoryPeriodKeys],expandedMandatoryDocuments:[...expandedMandatoryDocuments],mandatoryWorkerChoice};
  const restoreWorkspace=async(vault:ForemanVault)=>{
    if(workspaceRestoredRef.current)return;
    const draft=await vault.get<any>('workspace');
    if(draft){
      setTab(draft.tab);setDate(draft.date);setRows(draft.rows||[]);
      setSigning(draft.signing||null);setMandatorySigning(draft.mandatorySigning||null);setForemanDocumentSigning(draft.foremanDocumentSigning||null);setDocSigning(draft.docSigning||null);setAttendanceSigning(Boolean(draft.attendanceSigning));
      setAttendanceSignatureRevision(draft.attendanceSignatureRevision??null);setForemanDocumentSignatureRevision(draft.foremanDocumentSignatureRevision??null);
      localRowsRef.current=draft.rowDraft||null;
      setTrainingAction(draft.trainingAction);setTrainingDuration(draft.trainingDuration);
      setEpiSelection(draft.epiSelection);setMachineryByWorker(draft.machineryByWorker);setGlobalMachinery(draft.globalMachinery);
      setDocType(draft.docType);setWorkerId(draft.workerId);setAnswers(draft.answers);setDocSignatures(draft.docSignatures);setCorrectionDocumentId(draft.correctionDocumentId);
      setSelectedPeriodKeys(new Set(draft.selectedPeriodKeys));setSelectedMandatoryPeriodKeys(new Set(draft.selectedMandatoryPeriodKeys));
      setExpandedMandatoryDocuments(new Set(draft.expandedMandatoryDocuments));setMandatoryWorkerChoice(draft.mandatoryWorkerChoice||{});
    }
    const preview=await vault.get<any>('preview');
    if(preview&&preview.documentId)setPdfPreview({...preview,bytes:base64ToBytes(preview.base64)});
    workspaceRestoredRef.current=true;setWorkspaceReady(true);setLocalSaveStatus('Trabajo recuperado');
  };
  useEffect(()=>{
    if(!workspaceReady||storageBlockedRef.current)return;
    let active=true;
    setLocalSaveStatus('Guardando en este dispositivo…');
    void vaultRef.current?.put('workspace',workspaceRef.current).then(()=>{if(active)setLocalSaveStatus('Guardado en este dispositivo');})
      .catch(()=>{if(active)setLocalSaveStatus('No se pudo guardar en este dispositivo. Comprueba el espacio disponible.');});
    return()=>{active=false;};
  },[signing,mandatorySigning,foremanDocumentSigning,docSigning,attendanceSigning,attendanceSignatureRevision,foremanDocumentSignatureRevision,workspaceReady,tab,date,rows,trainingAction,trainingDuration,epiSelection,machineryByWorker,globalMachinery,docType,workerId,answers,docSignatures,correctionDocumentId,selectedPeriodKeys,selectedMandatoryPeriodKeys,expandedMandatoryDocuments,mandatoryWorkerChoice]);
  useEffect(()=>{
    if(!workspaceReady||storageBlockedRef.current)return;
    void vaultRef.current?.put('preview',pdfPreview?{base64:bytesToBase64(pdfPreview.bytes),title:pdfPreview.title,notice:pdfPreview.notice,documentId:pdfPreview.documentId}:null)
      .catch(()=>setLocalSaveStatus('No se pudo conservar el visor en este dispositivo.'));
  },[workspaceReady,pdfPreview]);
  useEffect(()=>{
    const flush=()=>{
      if(!workspaceRestoredRef.current||storageBlockedRef.current)return;
      void vaultRef.current?.put('workspace',workspaceRef.current).catch(()=>setLocalSaveStatus('No se pudo guardar en este dispositivo.'));
    };
    window.addEventListener('pagehide',flush);document.addEventListener('visibilitychange',flush);
    return()=>{window.removeEventListener('pagehide',flush);document.removeEventListener('visibilitychange',flush);};
  },[]);
  useEffect(()=>{
    if(!workspaceReady||!data)return;
    let cancelled=false;
    void vaultRef.current?.get<number>('main-scroll').then(value=>{
      if(!cancelled&&value!=null)requestAnimationFrame(()=>{if(!cancelled)window.scrollTo(0,value);});
    });
    return()=>{cancelled=true;};
  },[workspaceReady]);
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    const save=()=>{if(!storageBlockedRef.current&&workspaceRestoredRef.current)void vaultRef.current?.put('main-scroll',window.scrollY).catch(()=>undefined);};
    const scroll=()=>{clearTimeout(timer);timer=setTimeout(save,150);};
    window.addEventListener('scroll',scroll,{passive:true});window.addEventListener('pagehide',save);
    return()=>{clearTimeout(timer);window.removeEventListener('scroll',scroll);window.removeEventListener('pagehide',save);};
  },[]);
  useEffect(()=>{
    const check=()=>{
      setConnectionOnline(navigator.onLine);
      if(!navigator.onLine)void vaultRef.current?.authorized().then(valid=>{if(!valid){setData(null);setError('Conéctate para verificar tu acceso. Tu trabajo local se conserva.');}}).catch(()=>setError('No se pudo comprobar el acceso local.'));
    };
    window.addEventListener('online',check);window.addEventListener('offline',check);document.addEventListener('visibilitychange',check);
    return()=>{window.removeEventListener('online',check);window.removeEventListener('offline',check);document.removeEventListener('visibilitychange',check);};
  },[]);
  useEffect(()=>{
    if(!workspaceReady||!data)return;
    let cancelled=false;let timer:ReturnType<typeof setTimeout>|undefined;
    void vaultRef.current?.get<number>('lease').then(expires=>{
      if(cancelled||!expires)return;
      timer=setTimeout(()=>{if(!navigator.onLine){setData(null);setError('Conéctate para verificar tu acceso. El trabajo local se conserva.');}},Math.max(0,expires-Date.now())+1);
    });
    return()=>{cancelled=true;clearTimeout(timer);};
  },[workspaceReady,data]);
  const lastPortalRefreshRef=useRef(0);
  const refreshInFlightRef=useRef<Promise<void>|null>(null);
  const hasDataRef=useRef(false);
  useEffect(()=>{hasDataRef.current=Boolean(data);},[data]);
  useEffect(()=>{
    const updatePrompt=()=>setInstallPromptAvailable(Boolean(window.__profeaInstallPrompt));
    const installed=()=>{setInstalledStandalone(true);setInstallPromptAvailable(false);setInstallHelpVisible(false);};
    const media=window.matchMedia('(display-mode: standalone)');
    const mediaChanged=()=>setInstalledStandalone(isStandaloneDisplay());
    window.addEventListener('profea:install-prompt-ready',updatePrompt);
    window.addEventListener('appinstalled',installed);
    media.addEventListener?.('change',mediaChanged);
    return ()=>{
      window.removeEventListener('profea:install-prompt-ready',updatePrompt);
      window.removeEventListener('appinstalled',installed);
      media.removeEventListener?.('change',mediaChanged);
    };
  },[]);

  const installForemanApp=async()=>{
    const prompt=window.__profeaInstallPrompt;
    if(prompt){
      try{
        await prompt.prompt();
        const choice=await prompt.userChoice;
        delete window.__profeaInstallPrompt;
        setInstallPromptAvailable(false);
        if(choice.outcome==='accepted')setInstalledStandalone(true);
        else setInstallHelpVisible(true);
        return;
      }catch{
        setInstallHelpVisible(true);
        return;
      }
    }
    setInstallHelpVisible(true);
  };

  const unlinkForemanDevice=async()=>{
    const ok=await appConfirm('¿Desvincular este dispositivo del portal de encargados?', {
      title:'Desvincular dispositivo',
      confirmLabel:'Desvincular',
    });
    if(!ok)return;
    try{await disableForemanPush(token);}catch{await appAlert('No se pudieron desactivar los avisos. Comprueba la conexión y vuelve a intentarlo.',{title:'Dispositivo pendiente de desvincular'});return;}
    storageBlockedRef.current=true;
    await vaultRef.current?.clear();
    try{localStorage.removeItem(FOREMAN_DEVICE_TOKEN_KEY);}catch{}
    try{document.cookie=`${FOREMAN_DEVICE_TOKEN_KEY}=; Max-Age=0; Path=/; SameSite=Lax; Secure`;}catch{}
    window.location.href='/';
  };

  const refresh=useCallback(async()=>{
    if(refreshInFlightRef.current)return refreshInFlightRef.current;
    const task=(async()=>{
      if(!hasDataRef.current)setLoading(true);
      setError('');
      setRefreshingDocuments(true);
      try{
        const vault=vaultRef.current||(typeof indexedDB!=='undefined'&&globalThis.crypto?.subtle?await foremanVault(token):null);vaultRef.current=vault;
        if(navigator.onLine===false){
          if(!vault||!await vault.authorized())throw new Error('Conéctate para verificar tu acceso y recuperar el trabajo.');
          const cached=await vault.get<ForemanPortalPayload>('portal');
          if(!cached)throw new Error('Abre primero el portal con conexión para preparar este dispositivo.');
          await restoreWorkspace(vault);setData(cached);return;
        }
        const next=await resolveForemanPortal(token);
        if(!next.valid){storageBlockedRef.current=true;await vault?.clear();setData(null);throw new Error('Este acceso no es válido o ha sido revocado.');}
        if(vault){
          try{await vault.authorize();await restoreWorkspace(vault);if(navigator.locks)await reconcilePortalDownloads(token,next.mandatoryDocuments.map(d=>d.id));}
          catch{setLocalSaveStatus('Almacenamiento local no disponible. Necesitas conexión para guardar en el servidor.');}
        }else setLocalSaveStatus('Almacenamiento local no disponible. Necesitas conexión para guardar en el servidor.');
        setMandatorySigning(current=>current&&!next.mandatoryDocuments.some(d=>d.id===current.documentId)?null:current);
        setForemanDocumentSigning(current=>current&&!next.mandatoryDocuments.some(d=>d.id===current)?null:current);
        setPdfPreview(current=>current?.documentId&&!next.mandatoryDocuments.some(d=>d.id===current.documentId)?null:current);
        setData(next);
        void vault?.put('portal',next).catch(()=>setLocalSaveStatus('No se pudo preparar el portal sin conexión.'));
        lastPortalRefreshRef.current=Date.now();
        setDocumentsUpdatedAt(new Date().toLocaleTimeString('es-ES'));
      }catch(e:any){
        setError(e?.message||'No se pudo actualizar la documentación de la obra.');
      }finally{
        setLoading(false);
        setRefreshingDocuments(false);
        refreshInFlightRef.current=null;
      }
    })();
    refreshInFlightRef.current=task;
    return task;
  },[token]);
  useEffect(()=>{void refresh();},[refresh]);
  useEffect(()=>{if(workspaceReady&&navigator.onLine)void synchronizePortalSignatures(token).then(()=>refresh()).catch(()=>setLocalSaveStatus('No se pudo sincronizar. Las firmas locales se conservan.'));},[workspaceReady,token]);
  useEffect(()=>{
    if(!('serviceWorker' in navigator))return;
    const received=(event:MessageEvent)=>{if(event.data?.type!=='FOREMAN_DOCUMENT_AVAILABLE')return;void refresh();};
    navigator.serviceWorker.addEventListener('message',received);
    return()=>navigator.serviceWorker.removeEventListener('message',received);
  },[refresh]);
  useEffect(()=>{
    if(!pushDocumentId||!data)return;
    const doc=data.mandatoryDocuments.find(item=>item.id===pushDocumentId);
    if(!doc){setOperationFeedback('El documento del aviso no está disponible en esta obra. Puede haber sido retirado por el supervisor.');setPushDocumentId('');return;}
    setTab(['inicio','control_presencia','contrato','prorroga'].includes(doc.documentType)?'mandatory':doc.documentType==='epis'?'epis':doc.documentType==='formacion'?'formacion':'maquinaria');
    setSelectedMandatoryPeriodKeys(new Set());setExpandedMandatoryDocuments(current=>new Set([...current,doc.id]));setFocusDocumentId(doc.id);setPushDocumentId('');
  },[data,pushDocumentId]);
  useEffect(()=>{
    if(!focusDocumentId)return;
    const timer=window.setTimeout(()=>document.getElementById('foreman-signing-'+focusDocumentId)?.scrollIntoView?.({behavior:'smooth',block:'start'}),100);
    return()=>window.clearTimeout(timer);
  },[focusDocumentId,tab]);

  useEffect(()=>{
    const resume=()=>{
      if(document.visibilityState==='hidden'||navigator.onLine===false||Date.now()-lastPortalRefreshRef.current<30_000)return;
      void synchronizePortalSignatures(token).then(()=>refresh()).catch(()=>setLocalSaveStatus('No se pudo sincronizar. Las firmas locales se conservan.'));
    };
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('online',resume);
    return()=>{document.removeEventListener('visibilitychange',resume);window.removeEventListener('online',resume);};
  },[refresh]);

  useEffect(()=>{
    if(!data)return;
    const local=localRowsRef.current;
    const saved=data.attendance.find(a=>String(a.workDate).slice(0,10)===date);
    if(local?.date===date){
      const conflicting=local.rows.some(row=>{const remote=saved?.rows?.find(item=>item.workerId===row.workerId);return remote&&((remote.entrySignature&&remote.entryTime!==row.entryTime)||(remote.exitSignature&&remote.exitTime!==row.exitTime));});
      if(!conflicting){setRows(local.rows.map(row=>({...row,...(saved?.rows?.find(item=>item.workerId===row.workerId)?{entrySignature:saved!.rows.find(item=>item.workerId===row.workerId)?.entrySignature,exitSignature:saved!.rows.find(item=>item.workerId===row.workerId)?.exitSignature}:{})})));return;}
      setError('El control horario ha cambiado en otro dispositivo. Se muestran los datos confirmados; el borrador local se conserva para su revisión.');
    }
    if(saved?.rows?.length){
      setRows(saved.rows.map(row=>({
        ...row,
        entryTime: row.entryTime || data.defaultWorkStartHour || '08:00',
        exitTime: row.exitTime || data.defaultWorkEndHour || '15:00',
      })));
      return;
    }
    setRows(data.workers.map(w=>({
      workerId:Number(w.id),
      name:w.apellidosNombre,
      dni:w.dni,
      category:w.categoria,
      entryTime:data.defaultWorkStartHour || '08:00',
      exitTime:data.defaultWorkEndHour || '15:00',
      periodoInicio:w.periodoInicio || '',
      periodoFin:w.periodoFin || '',
      numOferta:w.numOferta || '',
      municipio:data.worksite?.municipio || '',
      empresa:data.worksite?.empresa || 'Diputación Provincial de Cádiz',
      codigoObra:data.worksite?.codigo || '',
    })));
  },[data,date]);

  useEffect(()=>{
    if(tab!=='control'||!data)return;
    let active=true;setAttendanceEvidence(null);
    void getAttendanceForemanEvidence(token,date).then((evidence:any)=>{if(active)setAttendanceEvidence({...evidence,workDate:date});}).catch((e:any)=>{if(active)setError(e.message);});
    return()=>{active=false;};
  },[tab,token,date,data]);
  const persist=async(nextRows:ForemanAttendanceRow[],status:'draft'|'completed'='draft')=>{
    setSaving(true);
    try{
      if(status==='completed'&&effectiveForemanTemplate('control_horario',attendanceEvidence?.workDate===date?attendanceEvidence.layout:undefined)?.required&&!(attendanceEvidence?.workDate===date&&attendanceEvidence.signed))throw new Error('Falta la firma obligatoria del encargado.');
      await saveForemanAttendance(token,date,nextRows,status);
      localRowsRef.current=null;
      setRows(nextRows);
      setError('');
      if(status==='completed')await refresh();
    }catch(e:any){
      setError(e?.message||'No se pudo guardar la jornada.');
    }finally{
      setSaving(false);
    }
  };
  const applySignature=async(image:string)=>{
    if(!signing)return;
    const currentSigning=signing;
    const next=rows.map(r=>r.workerId===currentSigning.workerId?{
      ...r,
      ...(currentSigning.kind==='entry'
        ? {entrySignature:image,entryTime:r.entryTime||data?.defaultWorkStartHour||nowTime()}
        : {exitSignature:image,exitTime:r.exitTime||data?.defaultWorkEndHour||nowTime()})
    }:r);
    setSaving(true);
    try{
      if(!navigator.onLine){
        await queueOfflineAttendance(token,date,rows,currentSigning.kind,image,currentSigning.workerId);
        setSigning(null);setOperationFeedback('Firma de jornada guardada en este dispositivo. Pendiente de sincronizar.');return;
      }
      await signForemanAttendance(token,date,next,currentSigning.workerId,currentSigning.kind,image);

      const verified=await resolveForemanPortal(token);
      if(!verified.valid)throw new Error('No se pudo verificar la firma guardada.');

      const savedDay=(verified.attendance||[]).find(item=>String(item.workDate||'').slice(0,10)===date);
      const savedRow=savedDay?.rows?.find(row=>Number(row.workerId)===Number(currentSigning.workerId));
      const signatureKey=currentSigning.kind==='entry'?'entrySignature':'exitSignature';

      if(!savedRow || (savedRow as any)[signatureKey] !== image){
        throw new Error('La firma no ha quedado guardada en la jornada. Vuelve a intentarlo.');
      }

      setSigning(null);
      localRowsRef.current=null;
      setData(verified);
      setRows(savedDay?.rows?.map(row=>({
        ...row,
        entryTime:row.entryTime||verified.defaultWorkStartHour||'08:00',
        exitTime:row.exitTime||verified.defaultWorkEndHour||'15:00',
      }))||next);
      setError('');
    }catch(e:any){
      setError(e?.message||'No se pudo guardar la firma.');
      throw e;
    }finally{
      setSaving(false);
    }
  };
  const revokeAttendanceWorkerSignature=async(workerId:number,kind:'entry'|'exit',name:string)=>{
    if(saving||attendanceLocked)return;
    const label=kind==='entry'?'entrada':'salida';
    if(!await appConfirm(`Se revocará solamente la firma de ${label} de ${name}. Después deberá firmar de nuevo. La firma de ${kind==='entry'?'salida':'entrada'} no se modificará.`,{
      title:'Corregir firma de '+label,confirmLabel:'Revocar y repetir firma',
    }))return;
    setSaving(true);setError('');
    try{
      const result=await revokeForemanAttendanceWorkerSignature(token,date,workerId,kind);
      if(!result?.revoked)throw new Error('La firma no se ha revocado. Actualiza la jornada.');
      const verified=await resolveForemanPortal(token);
      if(!verified.valid)throw new Error('No se ha podido verificar el guardado en la obra.');
      const savedDay=(verified.attendance||[]).find(day=>String(day.workDate||'').slice(0,10)===date);
      const savedRow=savedDay?.rows?.find(row=>Number(row.workerId)===workerId);
      const key=kind==='entry'?'entrySignature':'exitSignature';
      if(!savedRow||Boolean(savedRow[key]))throw new Error('La firma continúa guardada. Actualiza antes de reintentar.');
      setData(verified);
      setRows(savedDay.rows.map(row=>({
        ...row,
        entryTime:row.entryTime||verified.defaultWorkStartHour||'08:00',
        exitTime:row.exitTime||verified.defaultWorkEndHour||'15:00',
      })));
      setAttendanceEvidence(null);
      setOperationFeedback(`Firma de ${label} revocada y registrada. ${name} debe firmar de nuevo.`);
      setSigning({workerId,kind});
    }catch(e:any){
      const message=e?.message||'No se pudo revocar la firma de la jornada.';
      setError(message);setOperationFeedback(message);
    }finally{setSaving(false);}
  };
  const def=ADDITIONAL_WORKSITE_DOCUMENTS[docType];
  const selectedWorker=useMemo(()=>data?.workers.find(w=>Number(w.id)===Number(workerId)),[data?.workers,workerId]);
  const monthLabel = (key:string) => {
    const [year,month]=key.split('-');
    const names=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
    return `${names[Math.max(0,Number(month)-1)]||month} ${year}`;
  };
  const monthsForWorker = (worker:any) => {
    const start=String(worker.periodoInicio||'').slice(0,7);
    const end=String(worker.periodoFin||'').slice(0,7);
    if(!/^\d{4}-\d{2}$/.test(start)) return end ? [end] : [];
    if(!/^\d{4}-\d{2}$/.test(end) || end<start) return [start];
    const result:string[]=[];
    let [year,month]=start.split('-').map(Number);
    const [endYear,endMonth]=end.split('-').map(Number);
    for(let guard=0;guard<24;guard++){
      const key=`${year}-${String(month).padStart(2,'0')}`;
      result.push(key);
      if(year===endYear&&month===endMonth)break;
      month+=1;if(month>12){month=1;year+=1;}
    }
    return result;
  };
  const availableQuincenas=useMemo<string[]>(()=>Array.from(new Set<string>((data?.workers||[]).map(worker=>String(worker.quincena||'').trim()).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'es',{numeric:true})),[data?.workers]);
  const availableMonths=useMemo(()=>Array.from(new Set((data?.workers||[]).flatMap(worker=>monthsForWorker(worker)))).sort(),[data?.workers]);
  const quincenaGroups=useMemo(()=>{
    const groups=new Map<string,string[]>();
    for(const period of availableQuincenas){
      const month=(data?.workers||[]).filter(worker=>String(worker.quincena||'').trim()===period)
        .map(worker=>String(worker.periodoInicio||'').slice(0,7)).filter(value=>/^\d{4}-\d{2}$/.test(value)).sort()[0]||'other';
      groups.set(month,[...(groups.get(month)||[]),period]);
    }
    return [...groups.entries()].sort(([a],[b])=>a.localeCompare(b));
  },[availableQuincenas,data?.workers]);
  const togglePeriodKey=(key:string)=>setSelectedPeriodKeys(current=>{
    const next=new Set(current);
    if(next.has(key))next.delete(key);else next.add(key);
    return next;
  });
  const documentWorkers = useMemo(()=>{
    const workers=data?.workers||[];
    if(!selectedPeriodKeys.size)return [];
    return workers.filter(worker=>{
      const q=String(worker.quincena||'').trim();
      if(q&&selectedPeriodKeys.has('q:'+q))return true;
      return monthsForWorker(worker).some(month=>selectedPeriodKeys.has('m:'+month));
    });
  },[data?.workers,selectedPeriodKeys]);
  const selectedWorkerIds=useMemo(()=>new Set(documentWorkers.map(worker=>Number(worker.id))),[documentWorkers]);
  useEffect(()=>{
    if(!correctionDocumentId&&!additionalDraftId&&workerId!=='' && !documentWorkers.some(worker=>Number(worker.id)===Number(workerId))){
      setWorkerId('');
    }
  },[documentWorkers,workerId,correctionDocumentId,additionalDraftId]);
  const controlRows=useMemo(()=>rows.filter(row=>selectedWorkerIds.has(Number(row.workerId))),[rows,selectedWorkerIds]);
  const periodLabel = selectedPeriodKeys.size
    ? [...selectedPeriodKeys].map(key=>key.startsWith('q:')?key.slice(2):monthLabel(key.slice(2))).join(' + ')
    : 'Selecciona al menos un periodo';
  const worksiteContext: WorksiteDocumentContext = {
    obra: data?.obra || '',
    municipio: data?.worksite?.municipio || '',
    empresa: data?.worksite?.empresa || '',
    cif: data?.worksite?.cif || '',
    recursoPreventivo: data?.worksite?.recursoPreventivo || data?.foremanName || '',
    fecha: date,
    periodoLabel: periodLabel,
    accionFormativa: trainingAction,
    duracionFormacion: trainingDuration,
    epis: epiSelection,
    maquinariaPorTrabajador: machineryByWorker,
  };
  const prepareOperationalDocument=async(type:'epis'|'formacion'|'autorizacion_uso_maquinaria')=>{
    if(preparingOperationalRef.current)return;
    if(!documentWorkers.length){setError('Selecciona al menos un periodo con trabajadores.');return;}
    if(type==='autorizacion_uso_maquinaria' && documentWorkers.some(worker=>!String(machineryByWorker[String(worker.id)]||'').trim())){
      setError('Indica la maquinaria o equipos autorizados para todos los trabajadores seleccionados.');return;
    }
    preparingOperationalRef.current=true;
    setSaving(true);
    setOperationFeedback('');
    try{
      const createdId=String(await createForemanOperationalDocument({
        token,
        documentType:type,
        workDate:date,
        workerIds:documentWorkers.map(worker=>Number(worker.id)).filter(Number.isFinite),
        details:{
          periodoLabel:periodLabel,
          municipio:data?.worksite?.municipio||'',
          empresa:data?.worksite?.empresa||'',
          cif:data?.worksite?.cif||'',
          recursoPreventivo:data?.worksite?.recursoPreventivo||data?.foremanName||'',
          epis:epiSelection,
          accionFormativa:trainingAction,
          duracionFormacion:trainingDuration,
          maquinariaPorTrabajador:machineryByWorker,
        },
      })||'').trim();
      await refresh();
      setError('');
      setOperationFeedback(type==='formacion'
        ? 'Relación de Formación preparada. Debajo tienes los trabajadores para firmar.'
        : 'Documento preparado correctamente para recoger firmas.');
      if(createdId){
        setExpandedMandatoryDocuments(current=>new Set([...current,createdId]));
        setFocusDocumentId(createdId);
        window.setTimeout(()=>document.getElementById('foreman-signing-'+createdId)?.scrollIntoView({behavior:'smooth',block:'start'}),120);
      }
    }catch(e:any){
      const message=e?.message||'No se pudo preparar el documento para firmas.';
      setError(message);
      setOperationFeedback(message);

    }finally{
      preparingOperationalRef.current=false;
      setSaving(false);
    }
  };
  const editOperationalDocument=(doc:ForemanMandatoryDocument)=>{
    setOperationalWorkerSearch('');
    setOperationalEdit({
      id:doc.id,type:doc.documentType,workDate:String(doc.workDate||'').slice(0,10),
      workerIds:(doc.workers||[]).map(worker=>Number(worker.id)).filter(Number.isFinite),
      details:{...(doc.details||{}),epis:{...(doc.details?.epis||{})},
        maquinariaPorTrabajador:{...(doc.details?.maquinariaPorTrabajador||{})}},
      signedCount:Object.keys(doc.signatures||{}).length,
    });
  };
  const saveOperationalEdit=async()=>{
    if(!operationalEdit||saving)return;
    if(!operationalEdit.workerIds.length){setError('Selecciona al menos un trabajador.');return;}
    if(operationalEdit.type==='autorizacion_uso_maquinaria' && operationalEdit.workerIds.some(id=>
      !String(operationalEdit.details.maquinariaPorTrabajador?.[String(id)]||'').trim())){
      setError('Indica la maquinaria autorizada de cada trabajador incluido.');return;
    }
    const changedSignatures=operationalEdit.signedCount>0;
    if(changedSignatures&&!await appConfirm(
      'Este documento contiene firmas. Para modificar los datos o trabajadores se retirarán TODAS sus firmas y habrá que recogerlas de nuevo. La versión anterior quedará registrada.',
      {title:'Modificar documento firmado',confirmLabel:'Retirar firmas y guardar'}
    ))return;
    setSaving(true);setError('');
    try{
      await updateForemanOperationalDraft({
        token,documentId:operationalEdit.id,workDate:operationalEdit.workDate,
        workerIds:operationalEdit.workerIds,details:operationalEdit.details,
        resetSignatures:changedSignatures,
      });
      setOperationalEdit(null);
      await refresh();
      setOperationFeedback(changedSignatures
        ? 'Documento corregido. Las firmas anteriores se han retirado: recoge las nuevas antes de enviar.'
        : 'Cambios del documento guardados.');
    }catch(e:any){setError(e?.message||'No se pudo editar el documento.');}
    finally{setSaving(false);}
  };
  const deleteOperational=async(doc:ForemanMandatoryDocument)=>{
    if(saving)return;
    const count=Object.keys(doc.signatures||{}).length;
    if(!await appConfirm(
      `¿Eliminar esta relación preparada? ${count? `Contiene ${count} firma(s), que dejarán de estar activas. `:''}El documento todavía no enviado desaparecerá del portal y quedará constancia de la eliminación.`,
      {title:'Eliminar documento en preparación',confirmLabel:'Eliminar documento'}
    ))return;
    setSaving(true);setError('');
    try{
      await deleteForemanOperationalDraft(token,doc.id);
      setOperationalEdit(null);await refresh();
      setOperationFeedback('Documento eliminado antes de enviarlo al supervisor.');
    }catch(e:any){setError(e?.message||'No se pudo eliminar el documento.');}
    finally{setSaving(false);}
  };
  const operationalDocumentsFor=(type:'epis'|'formacion'|'maquinaria')=>{
    const accepted=type==='maquinaria'?['maquinaria','autorizacion_uso_maquinaria']:[type];
    return (data?.mandatoryDocuments||[]).filter(doc=>accepted.includes(String(doc.documentType)));
  };
  const generateAdditionalPdf = async () => {
    if (!selectedWorker) {setError('Selecciona un trabajador.');return;}
    setSaving(true);
    try {
      const { generateAdditionalWorksiteDocument } = await import('../src/lib/worksiteAdditionalDocumentsPdf');
      const context = {
        obra: data?.obra || '',
        municipio: data?.worksite?.municipio || '',
        empresa: data?.worksite?.empresa || '',
        cif: data?.worksite?.cif || '',
        fecha: date,
        responsable: data?.worksite?.recursoPreventivo || data?.foremanName || '',
        supervisor: selectedWorker.supervisorResponsable || '',
      };
      const out=generateAdditionalWorksiteDocument(
        docType,
        selectedWorker,
        context,
        answers,
        { worker:docSignatures.worker, foreman:docSignatures.foreman },
      );
      out.doc.save(out.filename);
    } catch (e:any) {
      setError(e?.message||'No se pudo generar el PDF.');
    } finally {
      setSaving(false);
    }
  };
  const mandatoryLabel=(type:string)=>({
    inicio:'Inicio / incorporación',
    contrato:'Contrato de trabajo',
    prorroga:'Prórroga de contrato',
    control_presencia:'Control de presencia',
    epis:'Entrega de EPIs',
    formacion:'Formación e información',
    maquinaria:'Autorización de maquinaria',
    autorizacion_uso_maquinaria:'Autorización al uso de maquinaria',
  } as Record<string,string>)[type]||type;

  const showPdfPreview=(bytes:Uint8Array,title:string,notice?:string,documentId?:string)=>{
    setPdfPreview({bytes,title,notice,documentId});
  };

  const closePdfPreview=()=>setPdfPreview(null);

  const completedPdfFileName=(doc:ForemanMandatoryDocument,sourceName?:string)=>{
    const fallback=`${mandatoryLabel(doc.documentType)}-${String(doc.workDate||'').slice(0,10)||'documento'}.pdf`;
    const raw=String(sourceName||doc.details?.sourceFilename||fallback).trim()||fallback;
    const base=/\.pdf$/i.test(raw)?raw:raw+'.pdf';
    return base.replace(/[\\/:*?"<>|]+/g,'-');
  };

  const getCompletedMandatoryPdf=async(doc:ForemanMandatoryDocument)=>{
    // Native documents are generated from persisted data, just as in the
    // supervisor dashboard. Only imported documents have a stored PDF original.
    if(doc.details?.originalPdfMode!=='overlay'&&!['contrato','prorroga'].includes(doc.documentType)){
      const [signatures,evidence]=await Promise.all([
        getForemanMandatorySignatures(token,doc.id),
        enabledForemanTemplate(doc)?getImportedForemanSignature(token,doc.id):Promise.resolve(null),
      ]);
      const {generateForemanMandatoryDocumentPdf}=await import('../src/lib/foremanDocumentsPdf');
      const output=generateForemanMandatoryDocumentPdf({...doc,signatures,
        details:{...doc.details,foremanSignature:evidence?.signature}},data?.obra||'');
      return {bytes:new Uint8Array(output.doc.output('arraybuffer')),filename:output.filename};
    }
    const source=await getForemanMandatoryPdf(token,doc.id,'signed');
    if(!source?.base64||source.variant!=='signed'){
      throw new Error('No se ha encontrado el PDF firmado de este documento.');
    }
    return {
      bytes:base64ToBytes(source.base64),
      filename:completedPdfFileName(doc,source.filename),
    };
  };

  const previewCompletedMandatoryPdf=async(doc:ForemanMandatoryDocument)=>{
    setSaving(true);
    setOperationFeedback('');
    try{
      const file=await getCompletedMandatoryPdf(doc);
      showPdfPreview(file.bytes,`${mandatoryLabel(doc.documentType)} · PDF firmado`,undefined,doc.id);
      setError('');
    }catch(e:any){
      const message=e?.message||'No se pudo abrir el PDF firmado.';
      setError(message);
      await appAlert(message,{title:'No se pudo abrir el PDF firmado',kind:'error'});
    }finally{
      setSaving(false);
    }
  };

  const shareCompletedMandatoryPdf=async(doc:ForemanMandatoryDocument)=>{
    setSaving(true);
    setOperationFeedback('');
    try{
      const fileData=await getCompletedMandatoryPdf(doc);
      const blob=new Blob([fileData.bytes],{type:'application/pdf'});
      const file=new File([blob],fileData.filename,{type:'application/pdf'});
      const nav=navigator as Navigator & {canShare?:(data:ShareData)=>boolean};

      if(typeof navigator.share==='function' && (!nav.canShare || nav.canShare({files:[file]}))){
        await navigator.share({
          title:mandatoryLabel(doc.documentType),
          text:`Documento firmado · ${data?.obra||''}`,
          files:[file],
        });
        setOperationFeedback('PDF compartido correctamente.');
        return;
      }

      const url=URL.createObjectURL(blob);
      const a=document.createElement('a');
      a.href=url;
      a.download=fileData.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),1500);
      setOperationFeedback('Este dispositivo no permite compartir archivos directamente. Se ha descargado el PDF firmado.');
    }catch(e:any){
      if(e?.name==='AbortError')return;
      const message=e?.message||'No se pudo compartir el PDF firmado.';
      setError(message);
      await appAlert(message,{title:'No se pudo compartir el PDF firmado',kind:'error'});
    }finally{
      setSaving(false);
    }
  };

  const assertStoredOriginalIntegrity=async(source:{base64:string;sha256?:string})=>{
    const expected=String(source.sha256||'').trim().toLowerCase();
    if(!expected)return;
    const actual=(await sha256Hex(base64ToBytes(source.base64))).toLowerCase();
    if(actual!==expected){
      throw new Error('El PDF original almacenado no coincide con el archivo importado. Se ha bloqueado la firma para proteger el documento.');
    }
  };

  const buildExactSignedPreview=async(doc:ForemanMandatoryDocument, verify=false)=>{
    const [source,realSignatures]=await Promise.all([
      getForemanMandatoryPdf(token,doc.id,'original'),
      getForemanMandatorySignatures(token,doc.id),
    ]);
    await assertStoredOriginalIntegrity(source);
    const anchors=(Array.isArray(doc.details?.workerAnchors)?doc.details.workerAnchors:[]) as MandatoryWorkerAnchor[];
    const requiredIds=new Set((Array.isArray(doc.details?.documentWorkersV2)?doc.details.documentWorkersV2:[])
      .filter((worker:any)=>worker.detectionStatus==='CONFIRMED')
      .map((worker:any)=>String(worker.legacyWorkerId)));
    const unresolved=anchors.filter(anchor=>requiredIds.has(String(anchor.workerId))&&(!anchor.resolved||anchor.signatureX==null||anchor.signatureY==null||anchor.signatureWidth==null||anchor.signatureHeight==null));
    if(unresolved.length)throw new Error('El supervisor debe resolver las posiciones de firma antes de continuar.');
    const template=enabledForemanTemplate(doc) as ForemanSignatureTemplate|undefined;
    const foreman=template?.enabled?await getImportedForemanSignature(token,doc.id):null;
    if(template?.enabled&&template.required&&!foreman?.signed)throw new Error('Falta la firma obligatoria del encargado.');
    const foremanInk=template?.enabled&&foreman?.signed&&foreman.signature?{signature:foreman.signature,template}:undefined;
    const bytes=await buildSignedMandatoryPdf({originalPdfBase64:source.base64,documentType:doc.documentType,anchors,signatures:realSignatures||{},foreman:foremanInk});
    const maskAnchors=[...anchors];
    if(foremanInk){
      const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
      const job=pdfjs.getDocument({data:base64ToBytes(source.base64),useSystemFonts:true});
      try{
        const opened=await job.promise;
        const dimensions=await Promise.all(Array.from({length:opened.numPages},async(_,index)=>{const page=await opened.getPage(index+1);const view=page.view;return {width:Number(view[2])-Number(view[0]),height:Number(view[3])-Number(view[1])};}));
        for(const rect of repeatForemanSignature(template,dimensions)){
          maskAnchors.push({workerId:-999999999,workerName:'Encargado',dni:'',page:rect.page,order:9999,nameX:null,nameY:null,rowHeight:null,
            signatureX:rect.x,signatureY:rect.y,signatureWidth:rect.width,signatureHeight:rect.height,resolved:true,confidence:1});
        }
      }finally{await job.destroy?.();}
    }
    const fidelity=verify?await verifyMandatoryPdfFidelity(source.base64,bytes,maskAnchors):null;
    return {source,bytes,fidelity,anchors};
  };

  const previewMandatoryPdf=async(doc:ForemanMandatoryDocument,variant:'original'|'signed')=>{
    setSaving(true);
    setOperationFeedback('');
    try{
      if(variant==='original'){
        const source=await getForemanMandatoryPdf(token,doc.id,'original');
        await assertStoredOriginalIntegrity(source);
        showPdfPreview(base64ToBytes(source.base64),`${mandatoryLabel(doc.documentType)} · Original`,undefined,doc.id);
      }else{
        const prepared=await buildExactSignedPreview(doc,false);
        showPdfPreview(prepared.bytes,`${mandatoryLabel(doc.documentType)} · Previsualización firmada`,undefined,doc.id);
      }
      setError('');
    }catch(e:any){
      const message=e?.message||'No se pudo abrir el PDF.';
      setError(message);
      setOperationFeedback(message);
    }finally{
      setSaving(false);
    }
  };

  const periodDisplayLabel=(doc:ForemanMandatoryDocument)=>{
    const explicit=String(doc.details?.periodoLabel||'').trim();
    if(explicit)return explicit;
    const key=String(doc.periodKey||'').trim();
    const match=key.match(/^(\d{4})-(\d{2})-(1Q|2Q)$/i);
    if(match){
      const monthNames=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
      const month=monthNames[Math.max(0,Number(match[2])-1)]||match[2];
      return `${match[3].toUpperCase()==='1Q'?'1ª quincena':'2ª quincena'} · ${month} ${match[1]}`;
    }
    const monthKey=key.match(/^(\d{4})-(\d{2})$/);
    const date=String(doc.workDate||'').slice(0,10);
    if(monthKey && !date.startsWith(key)){
      const names=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
      return `Mes de ${names[Math.max(0,Number(monthKey[2])-1)]||monthKey[2]} ${monthKey[1]}`;
    }
    if(/^\d{4}-\d{2}-\d{2}$/.test(date)){
      const [year,month,day]=date.split('-');
      const monthNames=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
      return `${Number(day)<=15?'1ª quincena':'2ª quincena'} · ${monthNames[Math.max(0,Number(month)-1)]||month} ${year}`;
    }
    return key||'Sin periodo';
  };

  const allAssignedMandatoryDocuments=(data?.mandatoryDocuments||[]).filter(document=>{
    if(!['inicio','control_presencia','contrato','prorroga'].includes(String(document.documentType||'')))return false;
    const lifecycle=String(document.lifecycleStatus||document.details?.lifecycleStatus||'');
    return !lifecycle || ['ASSIGNED','IN_SIGNATURE','RETURNED_FOR_CORRECTION','SUBMITTED','RECEIVED','REVIEWED'].includes(lifecycle);
  });

  const mandatoryPeriodOptions=useMemo(()=>{
    const byKey=new Map<string,{key:string;label:string;count:number;latest:number}>();
    for(const doc of allAssignedMandatoryDocuments){
      const key=String(doc.periodKey||doc.workDate||'sin-periodo');
      const current=byKey.get(key);
      // The declared fortnight wins over the upload/creation date for chronological ordering.
      const match=key.match(/^(\d{4})-(\d{2})(?:-(1Q|2Q))?$/i);
      const year=match?Number(match[1]):0;
      const month=match?Number(match[2]):0;
      const periodDate=match&&month>=1&&month<=12
        ? Date.UTC(year,month-1,match[3]?.toUpperCase()==='2Q'?16:1)
        : Date.parse(String(doc.workDate||''))||0;
      if(current){
        current.count+=1;
        current.latest=Math.max(current.latest,periodDate);
      }else{
        byKey.set(key,{key,label:periodDisplayLabel(doc),count:1,latest:periodDate});
      }
    }
    return [...byKey.values()].sort((a,b)=>b.latest-a.latest||a.label.localeCompare(b.label,'es'));
  },[data?.mandatoryDocuments]);

  const assignedMandatoryDocuments=allAssignedMandatoryDocuments.filter(doc=>
    !selectedMandatoryPeriodKeys.size || selectedMandatoryPeriodKeys.has(String(doc.periodKey||doc.workDate||'sin-periodo'))
  );

  const selectMandatoryPeriod=(key:string)=>
    setSelectedMandatoryPeriodKeys(key?new Set([key]):new Set());
  const mandatoryPeriodValue=selectedMandatoryPeriodKeys.size===1?[...selectedMandatoryPeriodKeys][0]:'';
  const mandatorySelectedLabel=mandatoryPeriodOptions.find(option=>option.key===mandatoryPeriodValue)?.label||'Todos los periodos';


  const signatureLoadsRef=useRef(new Map<string,Promise<void>>());
  const activePortalTokenRef=useRef(token);
  activePortalTokenRef.current=token;
  const loadMandatorySignatureImages=useCallback((documentId:string):Promise<void>=>{
    const key=JSON.stringify([token,documentId]);
    const existing=signatureLoadsRef.current.get(key);
    if(existing)return existing;
    const task=(async()=>{
      try{
        const real=await getForemanMandatorySignatures(token,documentId);
        if(activePortalTokenRef.current!==token)return;
        const images:Record<string,string>={};
        Object.entries(real||{}).forEach(([workerId,raw])=>{
          const value=typeof raw==='string'?raw:raw?.signature;
          if(typeof value==='string'&&value.startsWith('data:image/'))images[String(workerId)]=value;
        });
        setMandatorySignatureImages(current=>({...current,[documentId]:images}));
      }catch(error){
        if(activePortalTokenRef.current!==token)return;
        reportOperationalError('[foreman-signatures] No se pudieron cargar las miniaturas', error, 'warn');
        setOperationFeedback('No se pudieron cargar las firmas guardadas. Vuelve a abrir el documento para reintentar.');
      }finally{signatureLoadsRef.current.delete(key);}
    })();
    signatureLoadsRef.current.set(key,task);
    return task;
  },[token]);

  const toggleMandatoryDocument=(id:string)=>{
    const doc=data?.mandatoryDocuments.find(item=>item.id===id);
    // Signature metadata is already authorized by resolveForemanPortal. An
    // unsigned document has no image to download. No network effects in updaters.
    if(!expandedMandatoryDocuments.has(id)&&!mandatorySignatureImages[id]&&
      doc&&Object.values(doc.signatures||{}).some(Boolean))void loadMandatorySignatureImages(id);
    setExpandedMandatoryDocuments(current=>{
      const next=new Set(current);
      if(next.has(id))next.delete(id);else next.add(id);
      return next;
    });
  };

  const assignedByWorksiteAndPeriod=useMemo(()=>{
    const byWorksite=new Map<string,Map<string,ForemanMandatoryDocument[]>>();
    for(const doc of assignedMandatoryDocuments){
      const worksite=String(data?.obra||'Obra asignada').trim()||'Obra asignada';
      const period=periodDisplayLabel(doc);
      if(!byWorksite.has(worksite))byWorksite.set(worksite,new Map());
      const periods=byWorksite.get(worksite)!;
      if(!periods.has(period))periods.set(period,[]);
      periods.get(period)!.push(doc);
    }
    return [...byWorksite.entries()].map(([worksite,periodMap])=>({
      worksite,
      periods:[...periodMap.entries()]
        .map(([period,documents])=>({
          period,
          documents:[...documents].sort((a,b)=>String(b.workDate||'').localeCompare(String(a.workDate||''))),
          latestDate:Math.max(...documents.map(doc=>Date.parse(String(doc.workDate||''))||0)),
        }))
        .sort((a,b)=>b.latestDate-a.latestDate),
    }));
  },[assignedMandatoryDocuments,data?.obra]);

  const renderPeriodSelector=()=> <div role="group" aria-label="Periodos de trabajo" className="rounded-2xl border border-slate-200 bg-slate-50 p-3 space-y-3 dark:border-slate-700 dark:bg-slate-900">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-base font-black text-slate-900 dark:text-slate-100">Periodo de trabajo</h3>
      {selectedPeriodKeys.size>0&&<button type="button" onClick={()=>setSelectedPeriodKeys(new Set())} className="min-h-[44px] rounded-xl border bg-white px-3 py-2 text-sm font-bold dark:bg-slate-800">Limpiar selección</button>}
    </div>
    <p className="text-sm text-slate-600 dark:text-slate-300">Añade una o varias quincenas o meses. Solo se mostrará el personal de los periodos elegidos.</p>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {!!availableQuincenas.length&&<label className="min-w-0 text-sm font-bold">Quincena o contrato
        <select aria-label="Añadir quincena o contrato" value="" onChange={e=>{if(e.target.value)togglePeriodKey('q:'+e.target.value);}} className="mt-1 min-h-[50px] w-full min-w-0 rounded-xl border bg-white px-3 py-2 text-base dark:bg-slate-800">
          <option value="">Añadir quincena…</option>
          {quincenaGroups.map(([month,periods])=><optgroup key={month} label={month==='other'?'Otros periodos':monthLabel(month)}>
            {periods.map(period=><option key={period} value={period} disabled={selectedPeriodKeys.has('q:'+period)}>{period}{selectedPeriodKeys.has('q:'+period)?' · Añadido':''}</option>)}
          </optgroup>)}
        </select>
      </label>}
      {!!availableMonths.length&&<label className="min-w-0 text-sm font-bold">Mes completo
        <select aria-label="Añadir mes completo" value="" onChange={e=>{if(e.target.value)togglePeriodKey('m:'+e.target.value);}} className="mt-1 min-h-[50px] w-full min-w-0 rounded-xl border bg-white px-3 py-2 text-base dark:bg-slate-800">
          <option value="">Añadir mes…</option>
          {Array.from(new Set(availableMonths.map(month=>month.slice(0,4)))).map(year=><optgroup key={year} label={year}>
            {availableMonths.filter(month=>month.startsWith(year+'-')).map(month=><option key={month} value={month} disabled={selectedPeriodKeys.has('m:'+month)}>{monthLabel(month)}{selectedPeriodKeys.has('m:'+month)?' · Añadido':''}</option>)}
          </optgroup>)}
        </select>
      </label>}
    </div>
    {!availableQuincenas.length&&!availableMonths.length&&<p className="text-sm text-slate-500">No hay periodos disponibles en esta obra.</p>}
    {!!selectedPeriodKeys.size&&<details className="rounded-xl border bg-white p-3 dark:bg-slate-800">
      <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-bold">Ver o quitar periodos ({selectedPeriodKeys.size})</summary>
      <ul className="mt-2 space-y-2">{[...selectedPeriodKeys].map(key=><li key={key} className="flex min-w-0 items-center justify-between gap-2 rounded-lg bg-slate-50 pl-3 dark:bg-slate-900"><span className="min-w-0 break-words text-sm">{key.startsWith('q:')?key.slice(2):'Mes completo · '+monthLabel(key.slice(2))}</span><button type="button" aria-label={'Quitar '+(key.startsWith('q:')?key.slice(2):monthLabel(key.slice(2)))} onClick={()=>togglePeriodKey(key)} className="min-h-[44px] shrink-0 px-3 text-sm font-bold text-rose-700 dark:text-rose-300">Quitar</button></li>)}</ul>
    </details>}
    <div role="status" className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-sm font-bold text-[#00548E] dark:border-blue-900 dark:bg-blue-950 dark:text-blue-100">{selectedPeriodKeys.size?`${selectedPeriodKeys.size} periodo(s) · ${documentWorkers.length} trabajador(es)`:'Selecciona un periodo para ver los trabajadores'}</div>
    {!!documentWorkers.length&&<details className="rounded-xl border bg-white p-3 dark:bg-slate-800">
      <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-bold">Ver trabajadores ({documentWorkers.length})</summary>
      <div className="mt-2 max-h-56 overflow-y-auto divide-y">{documentWorkers.map(worker=><div key={worker.id} className="py-3">
        <div className="text-sm font-black text-slate-800 dark:text-slate-100">{worker.apellidosNombre}</div>
        <div className="text-xs text-slate-500 dark:text-slate-300">{worker.dni} · {worker.categoria}{worker.quincena?' · '+worker.quincena:''}</div>
      </div>)}</div>
    </details>}
  </div>;

  const prepareImportedWorkerSignature = async (doc:ForemanMandatoryDocument, worker:any) => {
    const v2Workers=Array.isArray(doc.details?.documentWorkersV2)?doc.details.documentWorkersV2:[];
    const documentWorker=v2Workers.find((item:any)=>Number(item.legacyWorkerId)===Number(worker.id));
    const anchor=(Array.isArray(doc.details?.workerAnchors)?doc.details.workerAnchors:[]).find((item:any)=>Number(item.workerId)===Number(worker.id));
    if(!documentWorker?.id||documentWorker.detectionStatus!=='CONFIRMED'||!anchor?.resolved||anchor.signatureX==null||anchor.signatureY==null||anchor.signatureWidth==null||anchor.signatureHeight==null){
      const message='Esta persona o su posición de firma sigue pendiente de revisión por el supervisor.';
      setError(message); setOperationFeedback(message); await appAlert(message,{title:'Pendiente de revisión',kind:'warning'}); return;
    }
    setMandatorySigning({documentId:doc.id,workerId:Number(worker.id),documentWorkerId:String(documentWorker.id),name:worker.apellidosNombre});
  };

  const removeImportedWorkerFromDocument=async(doc:ForemanMandatoryDocument,worker:any)=>{
    const workerId=Number(worker?.id);
    if(!Number.isFinite(workerId)||saving)return;
    setSaving(true);
    setOperationFeedback(`Quitando a ${worker.apellidosNombre} del documento…`);
    try{
      await removeForemanMandatoryWorker(token,doc.id,workerId);
      await refresh();
      setError('');
      setOperationFeedback(`${worker.apellidosNombre} se ha quitado del documento. Ya no cuenta como firma pendiente.`);
    }catch(e:any){
      const message=e?.message||'No se pudo quitar la persona del documento.';
      setError(message);
      setOperationFeedback(message);
    }finally{
      setSaving(false);
    }
  };

  const revokeWorkerSignature = async (doc:ForemanMandatoryDocument, worker:any) => {
    if(saving||revokingWorkerSignatureRef.current)return;
    const lifecycle=String(doc.lifecycleStatus||doc.details?.lifecycleStatus||'');
    if(['SUBMITTED','RECEIVED','REVIEWED'].includes(lifecycle)||doc.status==='completed'||doc.status==='reviewed'){
      const message='Este documento ya se ha enviado al supervisor. Debe devolverlo para corregir antes de revocar una firma; el PDF firmado anterior se conserva en el historial.';
      setError(message);setOperationFeedback(message);return;
    }
    const imported=['inicio','control_presencia','contrato','prorroga'].includes(String(doc.documentType));
    const documentWorker=imported
      ? (doc.details?.documentWorkersV2||[]).find((entry:any)=>String(entry.legacyWorkerId)===String(worker.id))
      : null;
    if(imported&&!['ASSIGNED','IN_SIGNATURE','RETURNED_FOR_CORRECTION'].includes(lifecycle)){
      setError('Este documento todavía no está disponible para corregir firmas. Solicita su revisión al supervisor.');return;
    }
    if(imported&&!documentWorker?.id){
      setError('No se pudo identificar esta firma. El supervisor debe revisar el documento.');return;
    }
    if(!await appConfirm(`Se revocará únicamente la firma de ${worker.apellidosNombre}. El documento quedará pendiente de esta firma y se abrirá el panel para repetirla. No se modificarán las firmas de otros trabajadores.`,{
      title:'Revocar firma del trabajador',confirmLabel:'Revocar y repetir firma',
    }))return;
    if(revokingWorkerSignatureRef.current)return;
    revokingWorkerSignatureRef.current=true;
    setSaving(true);setError('');
    try{
      const result=imported
        ? await revokeMandatorySignatureV2({token,documentId:doc.id,documentWorkerId:String(documentWorker.id)})
        : await revokeForemanOperationalWorkerSignature(token,doc.id,Number(worker.id));
      if(result?.revoked!==true)throw new Error('La firma ya no consta. Actualiza el documento para comprobar su estado.');
      const signatures=await getForemanMandatorySignatures(token,doc.id);
      if(signatures?.[String(worker.id)])throw new Error('La firma todavía consta en el documento. Actualiza antes de repetirla.');
      const updated=await resolveForemanPortal(token);
      if(!updated.valid)throw new Error('No se pudo verificar el acceso al documento.');
      const updatedDoc=(updated.mandatoryDocuments||[]).find(item=>item.id===doc.id);
      if(!updatedDoc)throw new Error('El documento ya no está disponible en esta obra.');
      if(updatedDoc.signatures?.[String(worker.id)])throw new Error('La firma sigue registrada en el documento. Actualiza antes de repetirla.');
      const verifiedWorker=imported
        ? (updatedDoc.details?.documentWorkersV2||[]).find((item:any)=>String(item.id)===String(documentWorker?.id))
        : null;
      if(imported&&(!verifiedWorker||verifiedWorker.detectionStatus!=='CONFIRMED'))throw new Error('La identidad documental debe revisarse antes de repetir la firma.');
      setData(updated);
      setMandatorySignatureImages(current=>{
        const next={...current,[doc.id]:{...current[doc.id]}};
        delete next[doc.id][String(worker.id)];return next;
      });
      setMandatoryWorkerChoice(current=>({...current,[doc.id]:String(worker.id)}));
      setOperationFeedback(`Firma revocada y registrada. ${worker.apellidosNombre} debe firmar de nuevo.`);
      setMandatorySigning({documentId:doc.id,workerId:Number(worker.id),
        ...(verifiedWorker?.id?{documentWorkerId:String(verifiedWorker.id)}:{}),
        name:worker.apellidosNombre});
    }catch(e:any){
      const message=e?.message||'No se pudo revocar la firma.';
      setError(message);setOperationFeedback(message);
    }finally{revokingWorkerSignatureRef.current=false;setSaving(false);}
  };

  const renderSigningDocument=(doc:ForemanMandatoryDocument)=> {
    const isImportedMandatory=['inicio','control_presencia','contrato','prorroga'].includes(String(doc.documentType));
    const assignedWorkers=doc.workers||[];
    const allSignatureIds=new Set(Object.keys(doc.signatures||{}).map(Number));
    const importedIdsForCount=isImportedMandatory && Array.isArray(doc.details?.importedWorkerIds)
      ? new Set(doc.details.importedWorkerIds.map((id:any)=>Number(id)).filter((id:number)=>Number.isFinite(id)))
      : null;
    const signatureIds=isImportedMandatory && importedIdsForCount
      ? new Set([...allSignatureIds].filter(id=>importedIdsForCount.has(id)))
      : allSignatureIds;
    const importedWorkerSnapshots=Array.isArray(doc.details?.importedWorkers)
      ? doc.details.importedWorkers
      : [];
    const workerAnchors=(Array.isArray(doc.details?.workerAnchors)?doc.details.workerAnchors:[]) as MandatoryWorkerAnchor[];
    const anchorWorkerSnapshots=workerAnchors.map(anchor=>({
      id:Number(anchor.workerId),
      apellidosNombre:String(anchor.workerName||'').trim(),
      dni:String(anchor.dni||'').trim(),
      categoria:'',
      obra:data?.worksite?.nombre||data?.obra||'',
    })).filter(worker=>Number.isFinite(worker.id)&&worker.id!==0&&worker.apellidosNombre);
    const importedWorkerMap=new Map<number,any>([
      ...anchorWorkerSnapshots.map((worker:any)=>[Number(worker.id),worker] as [number,any]),
      ...importedWorkerSnapshots.map((worker:any)=>[Number(worker.id),worker] as [number,any]),
    ]);
    const signedWorkers=isImportedMandatory
      ? [...signatureIds]
          .map(id=>importedWorkerMap.get(id) || (data?.workers||[]).find(worker=>Number(worker.id)===id))
          .filter(Boolean) as any[]
      : assignedWorkers.filter(worker=>signatureIds.has(Number(worker.id)));
    const signedCount=signatureIds.size;
    const correction=Boolean(doc.correctionPending);
    const lifecycle=String(doc.lifecycleStatus||doc.details?.lifecycleStatus||'');
    const closed=doc.status==='completed'||doc.status==='reviewed'||['SUBMITTED','RECEIVED','REVIEWED'].includes(lifecycle);
    const canRepeatSignature=!closed&&(!isImportedMandatory||['ASSIGNED','IN_SIGNATURE','RETURNED_FOR_CORRECTION'].includes(lifecycle));
    const sourceText=String(doc.details?.sourceText||'').trim();
    const workDate=String(doc.workDate||'').slice(0,10);

    const validForDocument=(worker:any)=>{
      if(doc.documentType!=='control_presencia')return true;
      const startDate=String(worker.periodoInicio||'').slice(0,10);
      const endDate=String(worker.periodoFin||'').slice(0,10);
      return (!startDate||startDate<=workDate)&&(!endDate||endDate>=workDate);
    };

    const importedWorkerOrder:number[]=
      isImportedMandatory && Array.isArray(doc.details?.importedWorkerIds)
        ? doc.details.importedWorkerIds.map((id:any)=>Number(id)).filter((id:number)=>Number.isFinite(id))
        : [];
    const importedWorkerIds=new Set<number>(importedWorkerOrder);
    const workerById=new Map<number,any>([
      ...(data?.workers||[]).map(worker=>[Number(worker.id),worker] as [number,any]),
      ...anchorWorkerSnapshots.map((worker:any)=>[Number(worker.id),worker] as [number,any]),
      ...importedWorkerSnapshots.map((worker:any)=>[Number(worker.id),worker] as [number,any]),
    ]);
    const importedAnchorMap=new Map(workerAnchors.map(anchor=>[Number(anchor.workerId),anchor]));
    const importedCandidates=isImportedMandatory
      ? importedWorkerOrder
          .map(id=>{
            const known=workerById.get(id);
            if(known)return known;
            const anchor=workerAnchors.find(candidate=>Number(candidate.workerId)===id);
            return {
              id,
              apellidosNombre:String(anchor?.workerName||'Persona incluida en el documento').trim(),
              dni:String(anchor?.dni||'').trim(),
              categoria:doc.category||'',
              obra:data?.worksite?.nombre||doc.details?.obra||'',
              __documentOnly:true,
            };
          })
          .filter((worker:any)=>!signatureIds.has(Number(worker.id)))
      : [];

    const operationalCandidates=!isImportedMandatory
      ? assignedWorkers.filter(worker=>!signatureIds.has(Number(worker.id)))
      : [];

    const selectedId=mandatoryWorkerChoice[doc.id]||'';
    const selectedCandidate=operationalCandidates.find(worker=>String(worker.id)===selectedId);

    const requiredSignatureTotal=isImportedMandatory
      ? importedWorkerIds.size
      : assignedWorkers.length;
    const pendingRequired=isImportedMandatory
      ? importedWorkerOrder.filter(id=>!signatureIds.has(id)).length
      : operationalCandidates.length;
    const exactOriginalMode=isImportedMandatory&&doc.details?.originalPdfMode==='overlay';
    const unresolvedAnchorCount=isImportedMandatory
      ? importedWorkerOrder.filter(id=>!importedAnchorMap.get(id)?.resolved).length
      : workerAnchors.filter(anchor=>!anchor.resolved).length;
    const foremanTemplate=enabledForemanTemplate(doc) as ForemanSignatureTemplate|undefined;
    const foremanRequired=Boolean(foremanTemplate?.enabled&&foremanTemplate.required);
    const foremanSigned=Boolean(foremanEvidence[doc.id]?.signed);
    const canFinalize=requiredSignatureTotal>0&&pendingRequired===0&&(!foremanRequired||foremanSigned);
    const expanded=expandedMandatoryDocuments.has(doc.id);
    const canManageOperational=!isImportedMandatory &&
      String(doc.periodKey||'').startsWith('encargado:') &&
      !doc.lifecycleStatus && !doc.correctionPending &&
      (doc.status==='pending'||doc.status==='in_progress');

    return <div id={'foreman-signing-'+doc.id} key={doc.id} className={`fp-document-card scroll-mt-24 min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900 ${focusDocumentId===doc.id?'ring-4 ring-blue-200 border-[#00548E]':''} ${correction?'border-amber-300':''}`}>
      <button type="button" onClick={()=>toggleMandatoryDocument(doc.id)} className="fp-document-toggle flex min-h-[62px] w-full min-w-0 items-start justify-between gap-2 p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00548E] sm:p-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="mt-0.5 shrink-0 text-[#00548E]">{expanded?<ChevronDown className="h-5 w-5"/>:<ChevronRight className="h-5 w-5"/>}</span>
          <div className="min-w-0">
            <div className="font-black">{mandatoryLabel(doc.documentType)}</div>
            <div className="mt-0.5 truncate text-sm font-bold text-[#00548E] dark:text-blue-300" title={String(doc.details?.sourceFilename||'')}>{String(doc.details?.sourceFilename||'Documento importado')}</div>
            <div className="mt-1 text-xs text-slate-500">{String(doc.workDate).slice(0,10)} · {periodDisplayLabel(doc)}{doc.category?' · '+doc.category:''}</div>
            {unresolvedAnchorCount>0&&<div className="mt-1 text-[11px] font-bold text-amber-700">{unresolvedAnchorCount} trabajador(es) pendientes de localizar con seguridad en el PDF</div>}
          </div>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-black ${closed?'bg-emerald-50 text-emerald-700':'bg-amber-50 text-amber-800'}`}>{signedCount}/{requiredSignatureTotal || 0}</span>
      </button>
      {expanded&&<div className="border-t p-4">
      {canManageOperational&&<div className="mb-3 grid grid-cols-2 gap-2" role="group" aria-label="Editar o eliminar documento antes de enviar">
        <button type="button" disabled={saving} onClick={()=>editOperationalDocument(doc)}
          className="min-h-[50px] rounded-xl border border-[#00548E] bg-white px-3 py-2.5 text-sm font-black text-[#00548E] disabled:opacity-50">Editar documento</button>
        <button type="button" disabled={saving} onClick={()=>void deleteOperational(doc)}
          className="min-h-[50px] rounded-xl border border-rose-300 bg-rose-50 px-3 py-2.5 text-sm font-black text-rose-800 disabled:opacity-50">Eliminar documento</button>
      </div>}

      {exactOriginalMode&&<div className="mt-3 rounded-2xl border border-blue-200 bg-blue-50/60 p-3">
        <div className="text-sm font-black text-[#00548E]">PDF original conservado</div>
        <p className="mt-1 text-sm leading-5 text-slate-600">El documento no se reconstruye. Las firmas se añaden como una capa sobre el archivo importado.</p>
        <div className="fp-action-row fp-action-row--two mt-3 grid grid-cols-2 gap-2">
          <button type="button" disabled={saving} onClick={()=>void previewMandatoryPdf(doc,'original')} className="min-h-[50px] rounded-xl border border-blue-200 bg-white px-3 py-2.5 text-sm font-black text-[#00548E]">Ver documento original</button>
          <button type="button" disabled={saving||signedCount===0} onClick={()=>void previewMandatoryPdf(doc,'signed')} className="min-h-[50px] rounded-xl bg-[#00548E] px-3 py-2.5 text-sm font-black text-white disabled:bg-slate-300">Previsualizar con firmas</button>
        </div>
        {operationFeedback&&<div className="mt-3 rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-bold text-slate-700">{operationFeedback}</div>}
        {unresolvedAnchorCount>0&&<div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900">
          No se colocará ninguna firma de forma aproximada. Corrige el nombre de la persona pendiente y vuelve a localizarla antes de firmar.
        </div>}
      </div>}
      {!exactOriginalMode&&sourceText&&<details className="mt-3 rounded-xl border border-blue-100 bg-blue-50/60 p-3" open>
        <summary className="cursor-pointer text-xs font-black text-[#00548E]">Datos del documento importado</summary>
        <pre className="mt-3 whitespace-pre-wrap break-words font-sans text-xs leading-5 text-slate-700">{sourceText}</pre>
      </details>}

      {correction&&<div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-900"><b>Devuelto por el supervisor:</b> {doc.correctionReason||'Revisa y corrige el documento.'}</div>}

      {!closed&&isImportedMandatory&&importedWorkerIds.size>0&&<div className="mt-3 rounded-2xl border-2 border-[#00548E]/20 bg-blue-50/50 p-3">
        <div className="text-base font-black text-[#00548E]">Personas listas para firmar</div>
        <p className="mt-1 text-sm leading-5 text-slate-600">Trabajadores revisados y habilitados por el supervisor para este documento.</p>
        {importedCandidates.length>0
          ? <div className="mt-3 space-y-2">{importedCandidates.map(worker=>{
              const editing=nameCorrection?.documentId===doc.id&&Number(nameCorrection.workerId)===Number(worker.id);
              return <div key={worker.id} className="w-full rounded-xl border border-blue-200 bg-white px-4 py-3 shadow-sm">
                {editing
                  ? <div className="space-y-2">
                      <label className="block text-xs font-black uppercase tracking-wide text-slate-500">Nombre que aparecerá en este documento</label>
                      <input
                        autoFocus
                        value={nameCorrection?.value||''}
                        onChange={e=>setNameCorrection(current=>current?{...current,value:e.target.value}:current)}
                        className="min-h-[50px] w-full rounded-xl border border-blue-200 px-3 py-2 text-base font-bold text-slate-900"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" disabled={saving} onClick={()=>setNameCorrection(null)} className="min-h-[46px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-black text-slate-700">Cancelar</button>
                        <button type="button" disabled={saving||String(nameCorrection?.value||'').trim().length<3} onClick={async()=>{
                          if(!nameCorrection)return;
                          setSaving(true);
                          try{
                            await correctForemanMandatoryWorkerName(token,doc.id,Number(worker.id),nameCorrection.value);
                            setNameCorrection(null);
                            await refresh();
                            setError('');
                            setOperationFeedback('Nombre corregido para este documento.');
                          }catch(e:any){
                            const message=e?.message||'No se pudo corregir el nombre.';
                            setError(message);
                            setOperationFeedback(message);
                          }finally{setSaving(false);}
                        }} className="min-h-[46px] rounded-xl bg-[#00548E] px-3 py-2 text-sm font-black text-white disabled:bg-slate-300">Guardar nombre</button>
                      </div>
                    </div>
                  : <>
                      <div className="text-base font-black text-slate-900">{worker.apellidosNombre}</div>
                      <div className="mt-1 text-sm text-slate-600 dark:text-slate-300">{worker.dni?worker.dni+' · ':''}{worker.categoria}</div>
                      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto]">
                        <button type="button" disabled={saving} onClick={()=>void prepareImportedWorkerSignature(doc,worker)} className="min-h-[50px] rounded-xl bg-[#00548E] px-3 py-2 text-sm font-black text-white disabled:opacity-50">Firmar esta persona</button>
                      </div>
                    </>}
              </div>;
            })}</div>
          : <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-black text-emerald-800">Todos los trabajadores habilitados por el supervisor ya han firmado.</div>}
      </div>}

      {!closed&&isImportedMandatory&&importedWorkerIds.size===0&&<div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        No se han podido leer nombres de personas en este PDF. El supervisor debe revisar los trabajadores y volver a enviar el documento al portal.
      </div>}

      {!closed&&!isImportedMandatory&&operationalCandidates.length>0&&<div className="mt-3 rounded-2xl border border-blue-100 bg-blue-50/40 p-3">
        <div className="text-base font-black text-[#00548E]">Trabajadores pendientes de firma</div>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Selecciona cada trabajador y recoge su firma. El documento no podrá finalizarse hasta completar todas.</p>
        <select value={selectedId} onChange={e=>setMandatoryWorkerChoice(current=>({...current,[doc.id]:e.target.value}))} className="mt-3 min-h-[56px] w-full rounded-xl border bg-white px-3 py-3 text-base font-semibold">
          <option value="">Seleccionar trabajador…</option>
          {operationalCandidates.map(worker=><option key={worker.id} value={String(worker.id)}>{worker.apellidosNombre} · {worker.dni}</option>)}
        </select>
        <button type="button" disabled={saving||!selectedCandidate} onClick={()=>{
          if(!selectedCandidate)return;
          setMandatorySigning({documentId:doc.id,workerId:Number(selectedCandidate.id),name:selectedCandidate.apellidosNombre});
        }} className="mt-2 min-h-[56px] w-full rounded-xl bg-[#00548E] px-4 py-3 text-base font-black text-white disabled:bg-slate-200 disabled:text-slate-500">Recoger firma del trabajador</button>
      </div>}

      <div className="mt-3 rounded-xl border bg-slate-50 p-3">
        <div className="text-xs font-black uppercase tracking-wide text-slate-500">Trabajadores que ya han firmado</div>
        {isImportedMandatory&&signedWorkers.length>0&&<p className="mt-2 text-xs font-semibold leading-5 text-slate-600 dark:text-slate-300">{canRepeatSignature
          ? '¿Firma incorrecta? Pulsa «Revocar y repetir firma» debajo del trabajador. Se retirará únicamente su firma y se abrirá el panel para repetirla.'
          : closed?'Documento enviado o revisado. Para repetir una firma, el supervisor debe devolverlo para corregir. La versión firmada anterior permanece en el historial.'
            :'El documento todavía no permite corregir firmas. Solicita al supervisor que complete su revisión.'}</p>}
        {!signedWorkers.length&&<div className="mt-2 text-sm font-semibold text-slate-500">Todavía no hay firmas guardadas.</div>}
        {!!signedWorkers.length&&<div className="mt-2 space-y-2">{signedWorkers.map(worker=><div key={worker.id} className="flex min-h-[58px] flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5">
          <span><span className="block text-sm font-black text-slate-800">{worker.apellidosNombre}</span><span className="block mt-1 text-xs text-slate-500">{worker.dni} · {worker.categoria}</span></span>
          {(()=>{
            const raw=doc.signatures?.[String(worker.id)];
            const rawValue=typeof raw==='string'?raw:raw?.signature;
            const signature=mandatorySignatureImages[doc.id]?.[String(worker.id)]
              || (typeof rawValue==='string'&&rawValue.startsWith('data:image/')?rawValue:'');
            if(isImportedMandatory&&signature){
              return <div className="ml-auto flex min-w-[112px] max-w-[150px] flex-col items-end">
                <img src={signature} alt={'Firma de '+worker.apellidosNombre} className="h-11 max-w-[145px] object-contain object-right"/>
                <span className="mt-1 text-[10px] font-black text-emerald-700">Firmado ✓</span>
              </div>;
            }
            return !isImportedMandatory&&correction&&!closed
              ? <button type="button" onClick={()=>setMandatorySigning({documentId:doc.id,workerId:Number(worker.id),name:worker.apellidosNombre})} className="rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-black text-amber-900">Volver a firmar</button>
              : <span className="ml-auto inline-flex min-h-11 items-center rounded-xl border border-emerald-200 bg-white px-3 text-xs font-black text-emerald-700">Firma guardada ✓</span>;
          })()}
          {canRepeatSignature&&(isImportedMandatory||['epis','formacion','maquinaria','autorizacion_uso_maquinaria'].includes(String(doc.documentType)))&&<button type="button" disabled={saving} onClick={()=>void revokeWorkerSignature(doc,worker)} aria-label={'Revocar y repetir firma de '+worker.apellidosNombre} className="min-h-[50px] rounded-xl border border-rose-300 bg-white px-3 py-2.5 text-sm font-black text-rose-800 dark:border-rose-700 dark:bg-slate-900 dark:text-rose-200 disabled:opacity-50">Revocar y repetir firma</button>}
        </div>)}</div>}
      </div>
      {foremanTemplate?.enabled&&<div className="mt-4 rounded-xl border-2 border-blue-200 bg-blue-50 p-4">
        <h4 className="font-black text-blue-900">Firma del encargado · Todas las páginas</h4>
        <p className="mt-1 text-sm text-blue-900">{foremanRequired?'Firma obligatoria antes de enviar.':'Firma habilitada por el supervisor.'} Su recuadro se repetirá en cada hoja.</p>
        <div className="mt-2 font-bold text-sm">{foremanSigned?'✓ Firma del encargado guardada': 'Pendiente de firma del encargado'}</div>
        {!closed&&<button type="button" disabled={saving} onClick={()=>{setForemanDocumentSignatureRevision(foremanEvidence[doc.id]?.signedAt??null);setForemanDocumentSigning(doc.id);}} className="mt-3 min-h-[52px] w-full rounded-xl bg-[#00548E] px-3 py-3 font-black text-white">{foremanSigned?'Volver a firmar como encargado':'Firmar como encargado'}</button>}
      </div>}
      {!closed&&pendingRequired>0&&<p className="mt-3 text-sm font-bold text-amber-900">Faltan {pendingRequired} firma(s) obligatoria(s) para enviar.</p>}
      {!closed&&isImportedMandatory&&<p className="mt-3 text-sm text-slate-600">Si una firma está mal colocada, pide al supervisor que retire el documento del portal y corrija su posición. No hace falta repetirla si corresponde a la persona correcta.</p>}

      {!closed&&<button id={'foreman-signing-'+doc.id} type="button" disabled={saving||!canFinalize} onClick={async()=>{
        if(pendingRequired>0){setError('Faltan firmas obligatorias. Completa todas antes de enviar.');return;}
        setSaving(true);
        setError('');
        try{
          let finalized:any;
          if(exactOriginalMode){
            setOperationFeedback('1/2 · Generando y validando el PDF firmado…');
            const prepared=await buildExactSignedPreview(doc,true);
            if(!prepared.fidelity?.ok)throw new Error('La comprobación de fidelidad ha detectado una diferencia fuera de las zonas de firma.');
            setOperationFeedback('2/2 · Enviando el mismo PDF al supervisor…');
            finalized=await submitMandatoryDocumentV2({token,documentId:doc.id,pdfBase64:bytesToBase64(prepared.bytes),signedSha256:await sha256Hex(prepared.bytes),fidelity:{...(prepared.fidelity||{}),originalSha256:prepared.source.sha256}});
          }else{
            finalized=await finalizeForemanMandatoryDocument(token,doc.id);
          }
          await refresh();
          setMandatoryWorkerChoice(current=>({...current,[doc.id]:''}));
          setOperationFeedback(finalized?.partial
            ? `Documento enviado al supervisor con ${finalized.signed||signedCount}/${finalized.total||requiredSignatureTotal} firmas.`
            : 'Documento firmado enviado correctamente al supervisor.');
          setTab('completed');
        }catch(e:any){
          const message=e?.message||'No se pudo enviar el documento.';
          setError(message);
          setOperationFeedback(message);
        }finally{setSaving(false);}
      }} className={`mt-4 min-h-[58px] w-full rounded-2xl px-4 py-4 text-base font-black text-white touch-manipulation disabled:bg-slate-200 disabled:text-slate-500 bg-emerald-600`}>
        Finalizar y enviar al supervisor
      </button>}

      {closed&&<div className={`mt-4 rounded-xl border px-3 py-2 text-center text-xs font-black ${doc.details?.submissionMode==='partial'?'border-amber-300 bg-amber-50 text-amber-900':'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{doc.details?.submissionMode==='partial'?`Documento enviado incompleto al supervisor · ${doc.details?.submittedSignedCount||0}/${doc.details?.submittedRequiredCount||requiredSignatureTotal} firmas`:'Documento finalizado y enviado al supervisor'}</div>}
      </div>}
    </div>;
  };

  if(loading&&!data)return <div className="min-h-screen bg-slate-100 flex items-center justify-center"><div className="text-center"><Loader2 className="w-9 h-9 animate-spin mx-auto text-[#00548E]"/><p className="mt-3 font-bold">Abriendo documentación de obra…</p></div></div>;
  if(!data)return <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4"><div className="max-w-md rounded-3xl bg-white border border-amber-200 p-7 text-center shadow-xl"><ShieldCheck className="w-10 h-10 mx-auto text-amber-500"/><h1 className="mt-3 text-xl font-black">Acceso no disponible</h1><p className="mt-2 text-sm text-slate-600">{error||'No se pudo cargar la documentación de la obra.'}</p><div className="mt-4 grid gap-2"><button type="button" onClick={()=>void refresh()} className="min-h-[50px] rounded-xl bg-[#00548E] px-5 py-3 text-sm font-black text-white"><RefreshCw className="mr-2 inline h-4 w-4"/>Reintentar</button><button type="button" onClick={unlinkForemanDevice} className="min-h-[50px] rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-black text-slate-700">Desvincular este dispositivo</button></div></div></div>;

  const currentAttendance=data?.attendance.find(day=>String(day.workDate).slice(0,10)===date);
  const attendanceLocked=Boolean(currentAttendance&&['completed','reviewed'].includes(currentAttendance.status)&&!currentAttendance.correctionPending);
  const additionalDrafts=(data?.documents||[]).filter(doc=>doc.status==='draft'&&!doc.correctionPending);
  const openAdditionalDraft=(doc:typeof additionalDrafts[number])=>{
    setAdditionalDraftId(doc.id);setCorrectionDocumentId('');setDocumentView('other');
    setDocType(doc.documentType as AdditionalWorksiteDocumentType);
    setWorkerId(Number(doc.workerId||'')||'');
    setDate(String(doc.workDate).slice(0,10));
    setAnswers({...doc.answers});setDocSignatures({});
    setTab('documents');
  };
  const patchAdditionalAnswer=(key:string,value:string)=>{
    setAnswers(current=>({...current,[key]:value}));
    setDocSignatures({}); // A changed signed statement must be signed again.
  };
  const resetAdditionalEditor=()=>{
    setAdditionalDraftId('');setCorrectionDocumentId('');setAnswers({});
    setDocSignatures({});setWorkerId('');
  };
  const saveAdditional=async()=>{
    if(!selectedWorker){setError('Selecciona un trabajador.');return;}
    setSaving(true);setError('');
    try{
      const id=await saveForemanAdditionalDraft({token,documentType:docType,workDate:date,
        workerId:Number(selectedWorker.id),answers,documentId:additionalDraftId||null});
      setAdditionalDraftId(id);setDocSignatures({});
      await refresh();setOperationFeedback('Borrador guardado. Puedes volver a abrirlo, editarlo o eliminarlo antes de enviarlo.');
    }catch(e:any){setError(e?.message||'No se pudo guardar el borrador.');}
    finally{setSaving(false);}
  };
  const deleteAdditional=async()=>{
    if(!additionalDraftId){resetAdditionalEditor();setOperationFeedback('Datos sin guardar descartados.');return;}
    if(!await appConfirm('Se eliminará este borrador sin enviar al supervisor.',{
      title:'Eliminar borrador',confirmLabel:'Eliminar borrador'}))return;
    setSaving(true);setError('');
    try{
      await deleteForemanAdditionalDraft(token,additionalDraftId);
      resetAdditionalEditor();await refresh();
      setOperationFeedback('Borrador eliminado.');
    }catch(e:any){setError(e?.message||'No se pudo eliminar el borrador.');}
    finally{setSaving(false);}
  };
  const attendanceTemplate=effectiveForemanTemplate('control_horario',attendanceEvidence?.workDate===date?attendanceEvidence.layout:undefined);
  const attendanceForemanSigned=Boolean(attendanceEvidence?.workDate===date&&attendanceEvidence.signed);
  const completedToday=controlRows.filter(r=>r.entrySignature&&r.exitSignature).length;
  return <div className="fp-portal-ui min-h-[100dvh] bg-slate-100 text-slate-900 overscroll-none">
    <header className="fp-portal-header sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200 shadow-sm px-4 pb-3" style={{paddingTop:'max(12px, env(safe-area-inset-top))'}}>
      <div className="max-w-4xl mx-auto">
        <div className="text-[11px] sm:text-xs font-black uppercase tracking-[.14em] text-[#00548E]">PFEA Encargados</div>
        <h1 className="mt-0.5 text-lg sm:text-xl font-black leading-tight break-words">{data.obra}</h1>
        <p className="mt-0.5 text-sm text-slate-600">{data.foremanName||'Encargado de obra'}</p>
      </div>
    </header>
    <main className="fp-portal-main max-w-4xl mx-auto px-3 sm:px-5 pt-3 sm:pt-5 pb-6 space-y-4">
      {operationFeedback&&/dispositivo|preparada/.test(operationFeedback)&&<p role="status" className="rounded-xl border bg-white p-3 text-sm font-bold">{operationFeedback}</p>}
      <ForemanOfflinePanel token={token} documents={data.mandatoryDocuments} onPreview={(bytes,title,documentId)=>setPdfPreview({bytes,title,documentId})} onSynchronized={()=>void refresh()}/>
      <div role="status" className="rounded-2xl border bg-white p-3 text-sm font-bold">{connectionOnline?'Con conexión':'Sin conexión'} · {localSaveStatus}</div>
      <section className="rounded-3xl border bg-white dark:bg-slate-900 p-4 space-y-3" aria-label="Avisos móviles">
        <h2 className="text-lg font-black">Avisos de mi obra</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">{pushActive?`Avisos activos en este dispositivo para ${data.obra}.`:'Activa las notificaciones para saber cuándo el supervisor envía un documento nuevo a tu obra.'}</p>
        {!pushActive&&foremanPushHelp()&&<p className="text-sm text-slate-600 dark:text-slate-300">{foremanPushHelp()}</p>}
        <button type="button" disabled={pushBusy||(!pushActive&&Boolean(foremanPushHelp()))} onClick={()=>void togglePush()} className="min-h-[52px] rounded-2xl bg-[#00548E] px-4 py-3 font-black text-white disabled:opacity-50">{pushBusy?'Guardando…':pushActive?'Desactivar avisos en este dispositivo':'Activar avisos de mi obra'}</button>
        {pushMessage&&<p role="status" className="text-sm text-slate-700 dark:text-slate-200">{pushMessage}</p>}
      </section>

      {!installedStandalone&&<section className="rounded-3xl border-2 border-[#00548E]/20 bg-white p-4 shadow-sm">
        <div className="flex items-start gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#00548E] text-white"><Smartphone className="h-6 w-6"/></div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-black text-slate-900 dark:text-slate-50">Instalar PFEA Encargados</h2>
            <p className="mt-1 text-sm leading-5 text-slate-600">Instálala en este móvil para abrir directamente el portal desde un icono, como una aplicación.</p>
          </div>
        </div>
        <button type="button" onClick={()=>void installForemanApp()} className="mt-4 min-h-[58px] w-full rounded-2xl bg-[#00548E] px-4 py-4 text-base font-black text-white">
          {isIosDevice()&&!installPromptAvailable?<><Share2 className="mr-2 inline h-5 w-5"/>Cómo instalar en iPhone</>:<><Download className="mr-2 inline h-5 w-5"/>Instalar PFEA Encargados</>}
        </button>
        {installHelpVisible&&<div className="mt-3 rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm leading-6 text-slate-700">
          {isIosDevice()
            ? <><b>iPhone/iPad:</b> abre este portal en Safari, pulsa <b>Compartir</b> y después <b>Añadir a pantalla de inicio</b>. Confirma con <b>Añadir</b>.</>
            : isAndroidDevice()
              ? <><b>Android:</b> abre el portal en Chrome o Edge y pulsa <b>Instalar aplicación</b>. Si no aparece el aviso automático, usa el menú del navegador y elige <b>Instalar aplicación</b> o <b>Añadir a pantalla de inicio</b>.</>
              : <>Usa la opción <b>Instalar aplicación</b> o <b>Añadir a pantalla de inicio</b> de tu navegador.</>}
        </div>}
        <p className="mt-3 text-xs leading-5 text-slate-500">Este dispositivo conservará localmente el acceso del encargado para que el icono instalado abra directamente su obra.</p>
        <button type="button" onClick={unlinkForemanDevice} className="mt-2 min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-black text-slate-700">Desvincular este dispositivo</button>
      </section>}

      {error&&<div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <div className="font-black">No se pudo completar la operación</div>
        <div className="mt-1">{error}</div>
        <button type="button" onClick={()=>void refresh()} className="mt-2 inline-flex min-h-10 items-center gap-2 rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-black"><RefreshCw className="h-4 w-4"/>Reintentar sin salir</button>
      </div>}
      <div
        role="navigation" aria-label="Secciones del portal de encargados"
        className="fp-section-nav w-full min-w-0 rounded-2xl border border-slate-200 bg-white/95 p-2 shadow-sm backdrop-blur dark:border-slate-700 dark:bg-slate-900/95"
      >
        <div className="mb-2 flex items-center justify-between gap-2 px-1 sm:hidden">
          <span className="text-sm font-black text-[#00548E] dark:text-blue-300">Sección del portal</span>
          <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Desliza para ver más <span aria-hidden="true">→</span></span>
        </div>
        <div className="fp-section-track w-full min-w-0 overflow-x-auto overscroll-x-contain rounded-xl pb-1 touch-pan-x" style={{WebkitOverflowScrolling:'touch'}} tabIndex={0} aria-label="Desliza horizontalmente por los botones de secciones">
          <div className="fp-section-items flex w-max min-w-full gap-2">
          <button aria-label="Control, inicios y contratos" aria-pressed={tab==='mandatory'} onClick={()=>setTab('mandatory')} style={{flex:'0 0 auto',minWidth:96,whiteSpace:'nowrap'}}  className={`fp-section-tab min-h-[64px] rounded-xl px-3 py-2 text-xs font-black touch-manipulation ${tab==='mandatory'?'bg-[#00548E] text-white':'text-slate-700'}`}><ClipboardList className="w-5 h-5 mx-auto mb-1"/><span className="block whitespace-nowrap">Control, inicios<br/>y contratos</span></button>
          <button aria-pressed={tab==='prevention'} onClick={()=>setTab('prevention')} style={{flex:'0 0 auto',minWidth:112,whiteSpace:'nowrap'}}  className={`fp-section-tab min-h-[64px] rounded-xl px-3 py-2 text-xs font-black touch-manipulation ${tab==='prevention'?'bg-[#00548E] text-white':'text-slate-700'}`}><ShieldCheck className="w-5 h-5 mx-auto mb-1"/><span className="block whitespace-nowrap">Prevención</span></button>
          <button type="button" aria-label="Partes y avisos" aria-pressed={tab==='parts'} onClick={()=>setTab('parts')} style={{flex:'0 0 auto',minWidth:112,whiteSpace:'nowrap'}}  className={`fp-section-tab min-h-[64px] rounded-xl px-3 py-2 text-xs font-black touch-manipulation ${tab==='parts'?'bg-red-700 text-white':'bg-red-50 text-red-800 ring-1 ring-inset ring-red-200 dark:bg-red-950 dark:text-red-200 dark:ring-red-800'}`}><ClipboardList aria-hidden="true" className="w-5 h-5 mx-auto mb-1"/><span className="block whitespace-nowrap">Partes y avisos</span></button>
          <button aria-pressed={tab==='epis'} onClick={()=>setTab('epis')} style={{flex:'0 0 auto',minWidth:82,whiteSpace:'nowrap'}}  className={`fp-section-tab min-h-[64px] rounded-xl px-3 py-2 text-xs font-black touch-manipulation ${tab==='epis'?'bg-[#00548E] text-white':'text-slate-700'}`}><HardHat className="w-5 h-5 mx-auto mb-1"/><span className="block whitespace-nowrap">EPIs</span></button>
          <button aria-pressed={tab==='formacion'} onClick={()=>setTab('formacion')} style={{flex:'0 0 auto',minWidth:104,whiteSpace:'nowrap'}}  className={`fp-section-tab min-h-[64px] rounded-xl px-3 py-2 text-xs font-black touch-manipulation ${tab==='formacion'?'bg-[#00548E] text-white':'text-slate-700'}`}><GraduationCap className="w-5 h-5 mx-auto mb-1"/><span className="block whitespace-nowrap">Formación</span></button>
          <button aria-pressed={tab==='maquinaria'} onClick={()=>setTab('maquinaria')} style={{flex:'0 0 auto',minWidth:108,whiteSpace:'nowrap'}}  className={`fp-section-tab min-h-[64px] rounded-xl px-3 py-2 text-xs font-black touch-manipulation ${tab==='maquinaria'?'bg-[#00548E] text-white':'text-slate-700'}`}><Wrench className="w-5 h-5 mx-auto mb-1"/><span className="block whitespace-nowrap">Maquinaria</span></button>
          <button aria-pressed={tab==='control'} onClick={()=>setTab('control')} style={{flex:'0 0 auto',minWidth:122,whiteSpace:'nowrap'}}  className={`fp-section-tab min-h-[64px] rounded-xl px-3 py-2 text-xs font-black touch-manipulation ${tab==='control'?'bg-[#00548E] text-white':'text-slate-700'}`}><LogIn className="w-5 h-5 mx-auto mb-1"/><span className="block whitespace-nowrap">Control horario</span></button>
          <button aria-pressed={tab==='documents'} onClick={()=>setTab('documents')} style={{flex:'0 0 auto',minWidth:110,whiteSpace:'nowrap'}}  className={`fp-section-tab min-h-[64px] rounded-xl px-3 py-2 text-xs font-black touch-manipulation ${tab==='documents'?'bg-[#00548E] text-white':'text-slate-700'}`}><FileSignature className="w-5 h-5 mx-auto mb-1"/><span className="block whitespace-nowrap">Documentos</span></button>
          <button type="button" aria-label="Actas de visitas" aria-pressed={tab==='visits'} onClick={()=>setTab('visits')} style={{flex:'0 0 auto',minWidth:130,whiteSpace:'nowrap'}}  className={`fp-section-tab min-h-[64px] rounded-xl px-3 py-2 text-xs font-black ${tab==='visits'?'bg-[#00548E] text-white':'text-slate-700'}`}><ClipboardPenLine className="w-5 h-5 mx-auto mb-1"/><span className="block whitespace-nowrap">Actas de visitas</span></button>
          <button aria-pressed={tab==='completed'} onClick={()=>setTab('completed')} style={{flex:'0 0 auto',minWidth:108,whiteSpace:'nowrap'}}  className={`fp-section-tab min-h-[64px] rounded-xl px-3 py-2 text-xs font-black touch-manipulation ${tab==='completed'?'bg-[#00548E] text-white':'text-slate-700'}`}><CheckCircle2 className="w-5 h-5 mx-auto mb-1"/><span className="block whitespace-nowrap">Finalizados</span></button>
          </div>
        </div>
      </div>

      {tab==='parts' && <Suspense fallback={<p>Cargando partes y avisos…</p>}><PartsPanel token={token} onBack={()=>setTab('mandatory')}/></Suspense>}
      {tab==='visits' && <Suspense fallback={<p>Cargando actas de visitas…</p>}><ForemanVisitMinutes token={token} onOpenPdf={showPdfPreview} /></Suspense>}
      {tab==='prevention' && <PreventionSection token={token} savedObras={[data.obra]} foremanName={data.foremanName} />}
      {tab==='control'&&<section className="space-y-3">
        <button type="button" disabled={saving||!connectionOnline} onClick={()=>{setSaving(true);void saveForemanAttendance(token,date,controlRows,'draft').then(()=>prepareOfflineAttendance(token,date)).then(()=>setOperationFeedback('Jornada preparada para firmar sin conexión. Conserva las horas configuradas hasta sincronizar.')).catch(e=>setError(e.message)).finally(()=>setSaving(false));}} className="min-h-[52px] rounded-xl border bg-white p-3 font-bold disabled:opacity-50">Preparar jornada sin conexión</button>

        <div className="rounded-2xl bg-white border p-4 space-y-4">
          <div><h2 className="text-lg font-black">Control horario</h2><p className="text-sm text-slate-600">Selecciona quincenas, meses o ambos. Los trabajadores del periodo aparecen debajo para firmar entrada y salida.</p></div>
          {renderPeriodSelector()}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"><div><p className="text-sm font-black text-slate-800">{completedToday}/{controlRows.length} trabajadores con entrada y salida firmadas</p><p className="mt-1 text-sm font-semibold text-slate-500">Horario predeterminado: {data.defaultWorkStartHour}–{data.defaultWorkEndHour}.</p></div><input type="date" value={date} onChange={e=>setDate(e.target.value)} className="min-h-[50px] w-full sm:w-auto rounded-xl border px-3 py-2 text-base font-bold bg-white"/></div>
        </div>
        {data.attendance.find(a=>String(a.workDate).slice(0,10)===date)?.correctionPending&&
          <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
            <div className="font-black text-amber-900">Corrección solicitada por el supervisor</div>
            <p className="mt-1 text-sm text-amber-800">{data.attendance.find(a=>String(a.workDate).slice(0,10)===date)?.correctionReason||'Revisa esta jornada antes de volver a finalizarla.'}</p>
          </div>}
        {attendanceLocked&&<p className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-bold text-blue-900">Jornada enviada: no se puede modificar desde el portal. Solicita su devolución al supervisor para corregirla.</p>}
        {controlRows.map(row=><div key={row.workerId} className="rounded-2xl bg-white border p-4 shadow-sm">
          <div><div className="font-black">{row.name}</div><div className="text-xs text-slate-500">{row.dni} · {row.category}</div></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
            <div className={`rounded-xl border p-2.5 ${row.entrySignature?'border-emerald-300 bg-emerald-50':'bg-white'}`}>
              <label className="block text-[10px] font-black uppercase text-slate-500">Hora entrada</label>
              <input
                type="time"
                value={row.entryTime || data.defaultWorkStartHour || '08:00'}
                disabled={saving||attendanceLocked||Boolean(row.entrySignature)}
                onChange={e=>{
                  const value=e.target.value;
                  setRows(current=>{const next=current.map(item=>item.workerId===row.workerId?{...item,entryTime:value,entrySignature:''}:item);localRowsRef.current={date,rows:next};return next;});
                }}
                className="mt-1 min-h-[50px] w-full rounded-xl border px-3 py-2 text-base font-black bg-white"
              />
              <button disabled={saving||attendanceLocked||Boolean(row.entrySignature)} onClick={()=>setSigning({workerId:row.workerId,kind:'entry'})} className={`mt-2 min-h-[50px] w-full rounded-xl px-3 py-3 text-sm font-black touch-manipulation ${row.entrySignature?'bg-emerald-600 text-white':'bg-slate-100 text-slate-800'}`}>
                <LogIn className="w-4 h-4 inline mr-1"/>{row.entrySignature?'Entrada firmada ✓':'Firmar entrada'}
              </button>
              {row.entrySignature&&!attendanceLocked&&<p className="mt-2 text-xs font-semibold text-slate-600">Para modificar la hora o corregir la firma, revócala primero.</p>}
              {row.entrySignature&&!attendanceLocked&&<button type="button" disabled={saving} onClick={()=>void revokeAttendanceWorkerSignature(row.workerId,'entry',row.name)} className="mt-2 min-h-[48px] w-full rounded-xl border border-rose-300 bg-white px-3 py-2 text-sm font-black text-rose-800 disabled:opacity-50">Revocar y repetir firma de entrada</button>}
            </div>
            <div className={`rounded-xl border p-2.5 ${row.exitSignature?'border-blue-300 bg-blue-50':'bg-white'}`}>
              <label className="block text-[10px] font-black uppercase text-slate-500">Hora salida</label>
              <input
                type="time"
                value={row.exitTime || data.defaultWorkEndHour || '15:00'}
                disabled={saving||attendanceLocked||Boolean(row.exitSignature)}
                onChange={e=>{
                  const value=e.target.value;
                  setRows(current=>{const next=current.map(item=>item.workerId===row.workerId?{...item,exitTime:value,exitSignature:''}:item);localRowsRef.current={date,rows:next};return next;});
                }}
                className="mt-1 min-h-[50px] w-full rounded-xl border px-3 py-2 text-base font-black bg-white"
              />
              <button disabled={saving||attendanceLocked||Boolean(row.exitSignature)} onClick={()=>setSigning({workerId:row.workerId,kind:'exit'})} className={`mt-2 min-h-[50px] w-full rounded-xl px-3 py-3 text-sm font-black touch-manipulation ${row.exitSignature?'bg-blue-600 text-white':'bg-slate-100 text-slate-800'}`}>
                <LogOut className="w-4 h-4 inline mr-1"/>{row.exitSignature?'Salida firmada ✓':'Firmar salida'}
              </button>
              {row.exitSignature&&!attendanceLocked&&<p className="mt-2 text-xs font-semibold text-slate-600">Para modificar la hora o corregir la firma, revócala primero.</p>}
              {row.exitSignature&&!attendanceLocked&&<button type="button" disabled={saving} onClick={()=>void revokeAttendanceWorkerSignature(row.workerId,'exit',row.name)} className="mt-2 min-h-[48px] w-full rounded-xl border border-rose-300 bg-white px-3 py-2 text-sm font-black text-rose-800 disabled:opacity-50">Revocar y repetir firma de salida</button>}
            </div>
          </div>
        </div>)}
        {attendanceTemplate&&<div className="rounded-2xl border-2 border-blue-200 bg-blue-50 p-4 text-slate-900"><h3 className="font-black">Firma del encargado</h3><p className="mt-1 text-sm">Completa primero las firmas de entrada y salida. Si cambias la jornada, el encargado deberá firmar de nuevo.</p><p className="mt-1 text-sm">{attendanceForemanSigned?'Firma guardada y verificada':attendanceTemplate.required?'Firma obligatoria pendiente':'Firma pendiente'}</p><button type="button" disabled={saving||attendanceLocked||!controlRows.length} onClick={()=>{setAttendanceSignatureRevision(attendanceEvidence?.workDate===date?attendanceEvidence.signedAt??null:null);setAttendanceSigning(true);}} className="mt-3 min-h-[52px] w-full rounded-xl bg-[#00548E] px-3 py-3 font-black text-white">Firmar como encargado</button></div>}
        <div className="fp-action-row fp-action-row--stack-mobile grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button disabled={saving||attendanceLocked||!controlRows.length} onClick={()=>void persist(rows,'draft')} className="w-full rounded-2xl border border-slate-300 bg-white py-4 font-black text-slate-800 disabled:opacity-50">{saving?<Loader2 className="w-5 h-5 animate-spin mx-auto"/>:<><Save className="inline w-5 h-5 mr-2"/>Guardar cambios</>}</button>
          <button disabled={saving||attendanceLocked||!controlRows.length||completedToday!==controlRows.length||Boolean(attendanceTemplate?.required&&!attendanceForemanSigned)} onClick={()=>void persist(controlRows,'completed')} className="w-full rounded-2xl bg-emerald-600 text-white py-4 font-black disabled:opacity-50">{saving?<Loader2 className="w-5 h-5 animate-spin mx-auto"/>:<><CheckCircle2 className="inline w-5 h-5 mr-2"/>Finalizar y enviar control horario</>}</button>
        </div>
        {currentAttendance?.status==='draft'&&!currentAttendance.correctionPending&&<button type="button"
          disabled={saving} onClick={async()=>{
            if(!await appConfirm('¿Eliminar el borrador de control horario de esta fecha? Si contiene firmas, quedarán conservadas en el registro de auditoría y tendrán que recogerse nuevamente.',
              {title:'Eliminar borrador de control horario',confirmLabel:'Eliminar borrador'}))return;
            setSaving(true);setError('');
            try{await deleteForemanAttendanceDraft(token,date);await refresh();setOperationFeedback('Borrador de control horario eliminado.');}
            catch(e:any){setError(e?.message||'No se pudo eliminar el borrador.');}
            finally{setSaving(false);}
          }} className="min-h-[50px] w-full rounded-xl border border-rose-300 bg-white px-4 py-3 text-sm font-black text-rose-700 disabled:opacity-50">
            <Trash2 className="mr-2 inline h-4 w-4"/>Eliminar borrador de control horario
          </button>}
      </section>}

      {tab==='mandatory'&&<section className="space-y-3">
        <div className="min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-4">
          <div>
            <h2 className="text-lg font-black leading-tight text-slate-900 dark:text-slate-100">Control, inicios y contratos</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Documentos enviados por el supervisor, listos para consultar y firmar.</p>
          </div>
          <label htmlFor="foreman-mandatory-period" className="block text-sm font-bold text-slate-700 dark:text-slate-200">1. Selecciona la quincena</label>
          <select
            id="foreman-mandatory-period"
            aria-label="Periodo o quincena de documentos"
            value={mandatoryPeriodValue}
            onChange={event=>selectMandatoryPeriod(event.target.value)}
            className="min-h-[50px] w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-bold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00548E] dark:border-slate-600 dark:bg-slate-800 dark:text-white"
          >
            <option value="">Todos los periodos · {allAssignedMandatoryDocuments.length} doc.</option>
            {mandatoryPeriodOptions.map(option=><option key={option.key} value={option.key}>{option.label} · {option.count} doc.</option>)}
          </select>
          <div role="group" aria-label="Acciones guiadas de documentos" className="fp-action-row fp-action-row--two grid grid-cols-2 gap-2">
            <button type="button" onClick={()=>selectMandatoryPeriod('')} aria-pressed={!selectedMandatoryPeriodKeys.size}
              className={`min-h-[48px] min-w-0 rounded-xl border px-3 py-2 text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00548E] ${!selectedMandatoryPeriodKeys.size?'border-[#00548E] bg-[#00548E] text-white':'border-slate-300 bg-white text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100'}`}>Todos</button>
            <button type="button" onClick={()=>void refresh()} disabled={refreshingDocuments}
              className="inline-flex min-h-[48px] min-w-0 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-2 py-2 text-sm font-bold text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00548E] disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
              <RefreshCw className="h-4 w-4 shrink-0"/>{refreshingDocuments?'Actualizando…':'Actualizar documentos'}
            </button>
          </div>
          <div role="status" className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
            <p>2. Abre un documento para revisar o firmar.</p>
            <p>{assignedMandatoryDocuments.length} de {allAssignedMandatoryDocuments.length} documentos · {mandatorySelectedLabel}</p>
            {documentsUpdatedAt&&<p>Última consulta: {documentsUpdatedAt}</p>}
          </div>
        </div>
        {assignedByWorksiteAndPeriod.map(group=><div key={group.worksite} className="space-y-3">
          <div className="rounded-2xl border-2 border-[#00548E]/20 bg-white px-4 py-3 shadow-sm">
            <div className="text-[11px] font-black uppercase tracking-[.12em] text-[#00548E]">Obra</div>
            <div className="mt-1 text-lg font-black text-slate-900">{group.worksite}</div>
          </div>
          {group.periods.map(periodGroup=><div key={periodGroup.period} className="space-y-2">
            <div className="flex items-center justify-between gap-3 px-1 py-1">
              <div>
                <div className="text-[10px] font-black uppercase tracking-wide text-slate-500">Periodo</div>
                <div className="mt-1 text-base font-black text-slate-900">{periodGroup.period}</div>
              </div>
              <div className="rounded-full bg-blue-50 px-3 py-1 text-xs font-black text-[#00548E]">{periodGroup.documents.length} doc.</div>
            </div>
            {periodGroup.documents.map(doc=>renderSigningDocument(doc))}
          </div>)}
        </div>)}
        {!assignedMandatoryDocuments.length&&<div className="rounded-2xl bg-white border p-8 text-center text-sm text-slate-500">{selectedMandatoryPeriodKeys.size?'No hay documentos en la quincena seleccionada. Pulsa «Todos» para ver los demás documentos enviados.':'No hay documentos enviados de Inicio ni Control de presencia para esta obra. Pulsa Actualizar documentos y comprueba con el supervisor la obra del envío.'}</div>}
      </section>}

      {tab==='epis'&&<section className="space-y-3">
        <div className="rounded-2xl bg-white border p-4 space-y-4">
          <div><h2 className="text-lg font-black">Entrega de EPIs</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Selecciona quincenas, meses o ambos, revisa los trabajadores y prepara el documento para que firmen uno a uno.</p></div>
          {renderPeriodSelector()}
          <label className="block text-sm font-black">Fecha
            <input type="date" value={date} onChange={e=>setDate(e.target.value)} className="mt-2 min-h-[52px] w-full rounded-xl border px-3 py-3 text-base bg-white"/>
          </label>
          <div>
            <div className="mb-2 text-sm font-black">EPIs entregados</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {Object.entries({casco:'Casco',chaleco:'Chaleco',orejeras:'Orejeras',gafas:'Gafas',guantes:'Guantes',mascarillas:'Mascarillas',calzado:'Calzado'}).map(([key,label])=><label key={key} className="flex items-center gap-2 rounded-xl border bg-white p-3 text-sm font-bold">
                <input type="checkbox" checked={epiSelection[key]!==false} onChange={e=>setEpiSelection(current=>({...current,[key]:e.target.checked}))}/>
                {label}
              </label>)}
            </div>
          </div>
          <button type="button" disabled={saving||!documentWorkers.length} onClick={()=>void prepareOperationalDocument('epis')} className="min-h-[56px] w-full rounded-2xl bg-[#00548E] px-4 py-3.5 text-base font-black text-white disabled:opacity-50">Preparar relación para firmas ({documentWorkers.length})</button>
        </div>
        {operationalDocumentsFor('epis').map(doc=>renderSigningDocument(doc))}
      </section>}

      {tab==='formacion'&&<section className="space-y-3">
        <div className="rounded-2xl bg-white border p-4 space-y-4">
          <div><h2 className="text-lg font-black">Formación e información</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Selecciona quincenas, meses o ambos. Los trabajadores seleccionados quedarán listos para firmar la misma relación de Formación e información de Documentación de obra.</p></div>
          {renderPeriodSelector()}
          <label className="block text-sm font-black">Fecha
            <input type="date" value={date} onChange={e=>setDate(e.target.value)} className="mt-2 min-h-[52px] w-full rounded-xl border px-3 py-3 text-base bg-white"/>
          </label>
          <div className="grid sm:grid-cols-[1fr_180px] gap-3">
            <label className="block text-sm font-black">Acción formativa / información
              <textarea rows={4} value={trainingAction} onChange={e=>setTrainingAction(e.target.value)} className="mt-2 w-full rounded-xl border px-3 py-3 text-base bg-white"/>
            </label>
            <label className="block text-sm font-black">Duración
              <input value={trainingDuration} onChange={e=>setTrainingDuration(e.target.value)} className="mt-2 min-h-[52px] w-full rounded-xl border px-3 py-3 text-base bg-white"/>
            </label>
          </div>
          <button type="button" disabled={saving||!documentWorkers.length} onClick={()=>void prepareOperationalDocument('formacion')} className="min-h-[56px] w-full rounded-2xl bg-[#00548E] px-4 py-3.5 text-base font-black text-white disabled:opacity-50">Preparar relación para firmas ({documentWorkers.length})</button>
          {operationFeedback&&<div className={`rounded-xl border px-4 py-3 text-sm font-bold ${error?'border-rose-200 bg-rose-50 text-rose-800':'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{operationFeedback}</div>}
        </div>
        {operationalDocumentsFor('formacion').map(doc=>renderSigningDocument(doc))}
      </section>}

      {tab==='maquinaria'&&<section className="space-y-3">
        <div className="rounded-2xl bg-white border p-4 space-y-4">
          <div><h2 className="text-lg font-black">Autorización al uso de maquinaria</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Mantiene el detalle por trabajador: selecciona periodos, indica la maquinaria/equipos y después recoge las firmas.</p></div>
          {renderPeriodSelector()}
          <label className="block text-sm font-black">Fecha
            <input type="date" value={date} onChange={e=>setDate(e.target.value)} className="mt-2 min-h-[52px] w-full rounded-xl border px-3 py-3 text-base bg-white"/>
          </label>
          <label className="block text-sm font-black">Maquinaria o equipos para aplicar a todos
            <textarea rows={3} value={globalMachinery} onChange={e=>setGlobalMachinery(e.target.value)} placeholder="Ej.: Dumper, hormigonera, radial…" className="mt-2 w-full rounded-xl border px-3 py-3 text-base bg-white"/>
          </label>
          <button type="button" onClick={()=>setMachineryByWorker(current=>({...current,...Object.fromEntries(documentWorkers.map(worker=>[String(worker.id),globalMachinery]))}))} className="rounded-xl border border-amber-300 bg-white px-4 py-2.5 text-sm font-black text-amber-900">Aplicar a todos los seleccionados</button>
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {documentWorkers.map(worker=><div key={worker.id} className="grid sm:grid-cols-[1fr_1.2fr] gap-2 rounded-xl border bg-white p-3">
              <div><div className="text-sm font-black">{worker.apellidosNombre}</div><div className="text-xs text-slate-500">{worker.dni} · {worker.categoria}</div></div>
              <input value={machineryByWorker[String(worker.id)]||''} onChange={e=>setMachineryByWorker(current=>({...current,[String(worker.id)]:e.target.value}))} placeholder="Máquinas separadas por coma" className="min-h-[46px] rounded-xl border px-3 py-2"/>
            </div>)}
          </div>
          <button type="button" disabled={saving||!documentWorkers.length} onClick={()=>void prepareOperationalDocument('autorizacion_uso_maquinaria')} className="min-h-[56px] w-full rounded-2xl bg-[#00548E] px-4 py-3.5 text-base font-black text-white disabled:opacity-50">Preparar autorización para firmas ({documentWorkers.length})</button>
        </div>
        {operationalDocumentsFor('maquinaria').map(doc=>renderSigningDocument(doc))}
      </section>}

      {tab==='documents'&&<section className="rounded-2xl bg-white border p-4 sm:p-5 space-y-4 shadow-sm">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-black">Documentos</h2>
            {(additionalDraftId||correctionDocumentId)&&<button type="button" disabled={saving}
              onClick={resetAdditionalEditor}
              className="min-h-[44px] rounded-xl border border-[#00548E] bg-white px-3 py-2 text-sm font-black text-[#00548E]">Nuevo documento</button>}
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Selecciona el documento que necesitas preparar o consultar.</p>
          {operationFeedback&&<p role="status" className="mt-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-bold text-blue-900">{operationFeedback}</p>}
        </div>

        {additionalDrafts.length>0&&<div className="rounded-2xl border border-blue-200 bg-blue-50 p-3 space-y-2">
          <h3 className="font-black text-[#00548E]">Borradores pendientes de enviar ({additionalDrafts.length})</h3>
          {additionalDrafts.map(doc=><div key={doc.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-slate-200 bg-white p-2">
            <button type="button" onClick={()=>openAdditionalDraft(doc)} className="min-h-[48px] min-w-0 rounded-lg px-2 text-left text-sm font-bold text-slate-900">
              <span className="block break-words">{ADDITIONAL_WORKSITE_DOCUMENTS[doc.documentType as AdditionalWorksiteDocumentType]?.short||doc.documentType}</span>
              <span className="block text-xs font-normal text-slate-600">{doc.workerSnapshot?.apellidosNombre||'Trabajador'} · {String(doc.workDate).slice(0,10)}</span>
            </button>
            <button type="button" disabled={saving} onClick={async()=>{
              if(!await appConfirm('¿Eliminar este borrador antes de enviarlo?',{title:'Eliminar borrador',confirmLabel:'Eliminar borrador'}))return;
              setSaving(true);setError('');
              try{await deleteForemanAdditionalDraft(token,doc.id);if(additionalDraftId===doc.id)resetAdditionalEditor();await refresh();}
              catch(e:any){setError(e?.message||'No se pudo eliminar el borrador.');}
              finally{setSaving(false);}
            }} className="min-h-[48px] rounded-lg border border-rose-200 bg-rose-50 px-3 text-sm font-black text-rose-700">Eliminar</button>
          </div>)}
        </div>}
        {data.documents.some(d=>d.correctionPending)&&<div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 space-y-3">
          <div>
            <div className="text-base font-black text-amber-900">Correcciones solicitadas por el supervisor</div>
            <p className="mt-1 text-sm text-amber-800">Estos documentos están desbloqueados únicamente para que hagas la corrección indicada y los vuelvas a enviar.</p>
          </div>
          {data.documents.filter(d=>d.correctionPending).map(d=><button
            key={d.id}
            type="button"
            onClick={()=>{
              setCorrectionDocumentId(String(d.id));
              setAdditionalDraftId('');
              setDocumentView('other');
              setDocType(d.documentType as AdditionalWorksiteDocumentType);
              setWorkerId(Number(d.workerId||'')||'');
              setDate(String(d.workDate).slice(0,10));
              setAnswers(d.answers||{});
              setDocSignatures(d.signatures||{});
            }}
            className="w-full rounded-xl border border-amber-300 bg-white p-3 text-left"
          >
            <div className="font-black">{ADDITIONAL_WORKSITE_DOCUMENTS[d.documentType as AdditionalWorksiteDocumentType]?.short||d.documentType}</div>
            <div className="mt-1 text-xs text-slate-500">{d.workerSnapshot?.apellidosNombre||'Trabajador'} · {String(d.workDate).slice(0,10)}</div>
            <div className="mt-2 text-sm font-semibold text-amber-900">Motivo: {d.correctionReason||'Revisar documento'}</div>
          </button>)}
        </div>}

        {documentView==='other'&&renderPeriodSelector()}
        <label className="block text-sm font-black">Documento
          <select value={documentView==='other'?docType:documentView} onChange={e=>{
            const value=e.target.value;
            if(value==='rechazo_voluntario'||value==='salida_obra'){
              setDocumentView(value);
            }else{
              setDocumentView('other');
              setDocType(value as AdditionalWorksiteDocumentType);
              setAnswers({});setDocSignatures({});setCorrectionDocumentId('');
            }
          }} className="mt-2 min-h-[52px] w-full rounded-xl border px-3 py-3 text-base font-semibold bg-white">
            {Object.entries(ADDITIONAL_WORKSITE_DOCUMENTS).map(([key,d])=><option key={key} value={key}>{d.short}</option>)}
            <option value="rechazo_voluntario">Rechazo voluntario</option>
            <option value="salida_obra">Salida de obra</option>
          </select>
        </label>
        {documentView!=='other'&&<WorkforceDocumentsPanel key={documentView} kind={documentView} token={token}/>}
        {documentView==='other'&&<>
        <label className="block text-sm font-black">Trabajador
          <select value={workerId} onChange={e=>{setWorkerId(e.target.value?Number(e.target.value):'');setDocSignatures({});}} className="mt-2 min-h-[52px] w-full rounded-xl border px-3 py-3 text-base font-semibold bg-white">
            <option value="">Seleccionar trabajador…</option>
            {(correctionDocumentId||additionalDraftId?data.workers:documentWorkers).map(w=><option key={w.id} value={w.id}>{w.apellidosNombre} · {w.dni}</option>)}
          </select>
        </label>
        <label className="block text-sm font-black">Fecha
          <input type="date" value={date} onChange={e=>{setDate(e.target.value);setDocSignatures({});}} className="mt-2 min-h-[52px] w-full rounded-xl border px-3 py-3 text-base bg-white"/>
        </label>
        {def.fields.map(field=><label key={field.key} className="block text-sm font-black">{field.label}
          {field.type==='textarea'
            ? <textarea rows={4} value={answers[field.key]||''} onChange={e=>patchAdditionalAnswer(field.key,e.target.value)} className="mt-2 w-full rounded-xl border px-3 py-3 text-base font-normal"/>
            : field.type==='select'
              ? <select value={answers[field.key]||''} onChange={e=>patchAdditionalAnswer(field.key,e.target.value)} className="mt-2 min-h-[52px] w-full rounded-xl border px-3 py-3 text-base font-normal bg-white"><option value="">Seleccionar…</option>{field.options?.map(o=><option key={o}>{o}</option>)}</select>
              : <input type={field.type||'text'} value={answers[field.key]||''} onChange={e=>patchAdditionalAnswer(field.key,e.target.value)} className="mt-2 min-h-[52px] w-full rounded-xl border px-3 py-3 text-base font-normal bg-white"/>
          }
        </label>)}
        <div className="fp-action-row fp-action-row--two grid grid-cols-1 sm:grid-cols-2 gap-3">
          {def.signatureWorker&&<button onClick={()=>setDocSigning('worker')} className={`min-h-[54px] rounded-2xl border px-4 py-3 text-base font-black touch-manipulation ${docSignatures.worker?'bg-emerald-50 border-emerald-300 text-emerald-800':'bg-white'}`}>Firma trabajador {docSignatures.worker?'✓':''}</button>}
          <button onClick={()=>setDocSigning('foreman')} className={`min-h-[54px] rounded-2xl border px-4 py-3 text-base font-black touch-manipulation ${docSignatures.foreman?'bg-emerald-50 border-emerald-300 text-emerald-800':'bg-white'}`}>Firmar como encargado {docSignatures.foreman?'✓':''}</button>
        </div>
          {def.signatureWorker&&docSignatures.worker&&<button type="button" disabled={saving} onClick={async()=>{
            if(!await appConfirm('Se anulará la firma del trabajador de este formulario sin enviar. Tendrá que firmarlo de nuevo.',{
              title:'Repetir firma del trabajador',confirmLabel:'Revocar y repetir firma'}))return;
            setDocSignatures(current=>{const next={...current};delete next.worker;return next;});
            setDocSigning('worker');
          }} className="min-h-[50px] w-full rounded-xl border border-rose-300 bg-white px-3 py-2 text-sm font-black text-rose-800 dark:border-rose-700 dark:bg-slate-900 dark:text-rose-200">Revocar y repetir firma del trabajador</button>}
        {correctionDocumentId&&<div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-3 text-sm font-black text-amber-900">Estás corrigiendo un documento devuelto por el supervisor.</div>}
        {additionalDraftId&&<div className="rounded-xl border border-blue-300 bg-blue-50 px-3 py-3 text-sm font-black text-blue-900">Editando borrador guardado. Si cambias los datos, vuelve a recoger las firmas antes de enviar.</div>}
        <button type="button" onClick={()=>void generateAdditionalPdf()} className="min-h-[54px] w-full rounded-2xl border-2 border-[#00548E] bg-white px-4 py-3 text-base font-black text-[#00548E]">
          <FileDown className="mr-2 inline h-5 w-5"/>Generar PDF exactamente como Documentación de obra
        </button>
        {!correctionDocumentId&&<div className="fp-action-row fp-action-row--two grid grid-cols-2 gap-2">
          <button type="button" disabled={saving||!selectedWorker} onClick={()=>void saveAdditional()}
            className="min-h-[52px] rounded-xl border border-[#00548E] bg-white px-3 py-2 text-sm font-black text-[#00548E] disabled:opacity-50">
            <Save className="mr-1 inline h-4 w-4"/>Guardar borrador
          </button>
          <button type="button" disabled={saving} onClick={()=>void deleteAdditional()}
            className="min-h-[52px] rounded-xl border border-rose-300 bg-white px-3 py-2 text-sm font-black text-rose-700 disabled:opacity-50">
            <Trash2 className="mr-1 inline h-4 w-4"/>{additionalDraftId?'Eliminar borrador':'Descartar'}
          </button>
        </div>}
        <button
          onClick={async()=>{
            if(submittingAdditionalRef.current)return;
            if(!selectedWorker)return alert('Selecciona un trabajador.');
            const missing=def.fields.filter(f=>f.required&&!String(answers[f.key]||'').trim());
            if(missing.length)return alert('Completa: '+missing.map(f=>f.label).join(', '));
            if(def.signatureWorker&&!docSignatures.worker)return alert('Falta la firma del trabajador.');
            if(!docSignatures.foreman)return alert('Falta la firma del encargado.');
            submittingAdditionalRef.current=true;
            setSaving(true);
            try{
              if(correctionDocumentId){
                await resubmitForemanDocument({token,documentId:correctionDocumentId,answers,signatures:docSignatures});
              }else{
                // Registrar el documento de forma estable y completar el mismo borrador.
                const savedId=await saveForemanAdditionalDraft({
                  token,documentType:docType,workDate:date,workerId:Number(selectedWorker.id),
                  answers,documentId:additionalDraftId||null,
                });
                setAdditionalDraftId(savedId);
                await submitForemanAdditionalDraft({token,documentId:savedId,answers,signatures:docSignatures});
              }
              resetAdditionalEditor();
              setError('');
              await refresh();setTab('completed');
            }catch(e:any){
              setError(e?.message||'No se pudo enviar el documento al supervisor.');
            }finally{submittingAdditionalRef.current=false;setSaving(false);}
          }}
          disabled={saving}
          className="min-h-[58px] w-full rounded-2xl bg-[#00548E] px-4 py-4 text-base font-black text-white touch-manipulation disabled:opacity-50"
        >
          {saving?'Guardando…':'Finalizar y enviar al supervisor'}
        </button>
        </>}
      </section>}

      {tab==='completed'&&<ForemanSignedDocuments refresh={()=>void refresh()} token={token} data={data} busy={saving} label={mandatoryLabel} preview={doc=>void previewCompletedMandatoryPdf(doc)} share={doc=>void shareCompletedMandatoryPdf(doc)}/>}
    </main>
    {operationalEdit&&<ModalPortal label="Editar relación preparada"><div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/70 p-0 sm:p-3">
      <div className="flex h-[100dvh] w-full max-w-2xl flex-col overflow-hidden bg-white text-slate-900 shadow-2xl sm:h-auto sm:max-h-[95dvh] sm:rounded-2xl">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b bg-[#00548E] px-4 py-3 text-white">
          <div className="min-w-0"><h2 className="text-lg font-black">Editar {mandatoryLabel(operationalEdit.type)}</h2>
            <p className="mt-1 text-xs text-blue-100">Solo antes de enviar al supervisor</p></div>
          <button type="button" onClick={()=>setOperationalEdit(null)} disabled={saving} aria-label="Cerrar editor de relación"
            className="min-h-[44px] shrink-0 rounded-xl border border-white/70 px-3 py-2 text-sm font-bold">Cerrar</button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4" style={{overscrollBehavior:'contain'}}>
          {operationalEdit.signedCount>0&&<p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-bold text-amber-900">
            Hay {operationalEdit.signedCount} firma(s) guardada(s). Para corregir el contenido, tendrás que confirmar su retirada y recogerlas de nuevo.
          </p>}
          <label className="block text-sm font-bold">Fecha del documento
            <input type="date" value={operationalEdit.workDate} onChange={e=>setOperationalEdit(d=>d?{...d,workDate:e.target.value}:d)}
              className="mt-2 min-h-[50px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900"/>
          </label>
          <label className="block text-sm font-bold">Buscar trabajador por nombre o DNI
            <input type="search" value={operationalWorkerSearch} onChange={e=>setOperationalWorkerSearch(e.target.value)}
              placeholder="Buscar en la obra…" className="mt-2 min-h-[50px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900"/>
          </label>
          <div className="rounded-2xl border border-slate-200 p-3">
            <div className="mb-2 flex items-center justify-between gap-2 text-sm font-black">
              <span>Trabajadores incluidos</span><span>{operationalEdit.workerIds.length} seleccionados</span>
            </div>
            <div className="max-h-[32dvh] space-y-1 overflow-y-auto">
              {data.workers.filter(w=>[w.apellidosNombre,w.dni].some(v=>String(v||'').toLocaleLowerCase('es').includes(operationalWorkerSearch.trim().toLocaleLowerCase('es'))))
                .map(w=><label key={w.id} className="flex min-h-[54px] cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2">
                  <input type="checkbox" checked={operationalEdit.workerIds.includes(Number(w.id))}
                    onChange={e=>setOperationalEdit(d=>{
                      if(!d)return d;
                      const ids=new Set(d.workerIds);
                      if(e.target.checked)ids.add(Number(w.id));else ids.delete(Number(w.id));
                      return {...d,workerIds:[...ids]};
                    })} className="h-6 w-6 shrink-0 accent-[#00548E]"/>
                  <span className="min-w-0"><span className="block break-words text-sm font-bold">{w.apellidosNombre}</span>
                    <span className="text-xs text-slate-600">{w.dni} · {w.categoria}</span></span>
                </label>)}
            </div>
          </div>
          {operationalEdit.type==='epis'&&<div className="space-y-2">
            <h3 className="text-sm font-black">EPIs entregados</h3>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries({casco:'Casco',chaleco:'Chaleco',orejeras:'Orejeras',gafas:'Gafas',
                guantes:'Guantes',mascarillas:'Mascarillas',calzado:'Calzado'}).map(([key,label])=><label key={key}
                  className="flex min-h-[50px] items-center gap-2 rounded-xl border p-3 text-sm font-bold">
                  <input type="checkbox" checked={operationalEdit.details.epis?.[key]!==false}
                    onChange={e=>setOperationalEdit(d=>d?{...d,details:{...d.details,epis:{...d.details.epis,[key]:e.target.checked}}}:d)}
                    className="h-5 w-5 accent-[#00548E]"/>{label}</label>)}
            </div></div>}
          {operationalEdit.type==='formacion'&&<div className="space-y-3">
            <label className="block text-sm font-bold">Acción formativa
              <textarea rows={3} value={operationalEdit.details.accionFormativa||''}
                onChange={e=>setOperationalEdit(d=>d?{...d,details:{...d.details,accionFormativa:e.target.value}}:d)}
                className="mt-2 w-full rounded-xl border p-3 text-base"/>
            </label>
            <label className="block text-sm font-bold">Duración
              <input value={operationalEdit.details.duracionFormacion||''}
                onChange={e=>setOperationalEdit(d=>d?{...d,details:{...d.details,duracionFormacion:e.target.value}}:d)}
                className="mt-2 min-h-[50px] w-full rounded-xl border px-3 text-base"/>
            </label></div>}
          {['maquinaria','autorizacion_uso_maquinaria'].includes(operationalEdit.type)&&<div className="space-y-2">
            <h3 className="text-sm font-black">Maquinaria autorizada por trabajador</h3>
            {operationalEdit.workerIds.map(id=>{
              const w=data.workers.find(person=>Number(person.id)===id);
              return <label key={id} className="block rounded-xl border border-slate-200 p-3 text-sm font-bold">
                {w?.apellidosNombre||'Trabajador '+id}
                <input value={operationalEdit.details.maquinariaPorTrabajador?.[String(id)]||''}
                  onChange={e=>setOperationalEdit(d=>d?{...d,details:{...d.details,
                    maquinariaPorTrabajador:{...d.details.maquinariaPorTrabajador,[String(id)]:e.target.value}}}:d)}
                  placeholder="Maquinaria o equipos" className="mt-2 min-h-[50px] w-full rounded-xl border px-3 text-base"/>
              </label>;
            })}
          </div>}
          {error&&<p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-800">{error}</p>}
        </div>
        <div className="fp-action-row fp-action-row--two grid shrink-0 grid-cols-2 gap-2 border-t bg-white p-3" style={{paddingBottom:'max(12px,env(safe-area-inset-bottom))'}}>
          <button type="button" disabled={saving} onClick={()=>setOperationalEdit(null)}
            className="min-h-[52px] rounded-xl border border-slate-300 px-3 text-sm font-black">Cancelar</button>
          <button type="button" disabled={saving||!operationalEdit.workerIds.length||!operationalEdit.workDate}
            onClick={()=>void saveOperationalEdit()}
            className="min-h-[52px] rounded-xl bg-[#00548E] px-3 text-sm font-black text-white disabled:opacity-50">
            {saving?'Guardando…':'Guardar cambios'}</button>
        </div>
      </div>
    </div></ModalPortal>}
    {pdfPreview&&<PdfCanvasPreview vault={vaultRef.current} bytes={pdfPreview.bytes} title={pdfPreview.title} notice={pdfPreview.notice} onClose={closePdfPreview}/>} 
    {attendanceSigning&&<SignaturePad draft={{vault:vaultRef.current,key:'attendance-foreman:'+date}} title="Firma del encargado · Control horario" onCancel={()=>setAttendanceSigning(false)} onSave={async image=>{
      setSaving(true);
      try{if(!navigator.onLine){await queueOfflineAttendance(token,date,controlRows,'foreman',image);setAttendanceSigning(false);setOperationFeedback('Firma del encargado guardada en este dispositivo. Pendiente de sincronizar.');return;}await saveForemanAttendance(token,date,controlRows,'draft');await signAttendanceAsForeman(token,date,image,attendanceSignatureRevision);const evidence=await getAttendanceForemanEvidence(token,date);if(!evidence.signed)throw new Error('No se pudo verificar la firma.');setAttendanceEvidence({...evidence,workDate:date});setError('');setAttendanceSigning(false);}
      catch(e:any){setError(e.message);throw e;}finally{setSaving(false);}
    }}/>}
    {signing&&<SignaturePad draft={{vault:vaultRef.current,key:'attendance:'+date+':'+signing.workerId+':'+signing.kind}} title={`Firma de ${signing.kind==='entry'?'entrada':'salida'}`} onSave={img=>applySignature(img)} onCancel={()=>setSigning(null)}/>}
    {docSigning&&<SignaturePad draft={{vault:vaultRef.current,key:'additional:'+docType+':'+workerId+':'+date+':'+docSigning}} title={docSigning==='worker'?'Firma del trabajador':'Firma del encargado'} onSave={img=>{setDocSignatures(s=>({...s,[docSigning]:img}));setDocSigning(null);}} onCancel={()=>setDocSigning(null)}/>}
    {foremanDocumentSigning&&<SignaturePad draft={{vault:vaultRef.current,key:'foreman:'+foremanDocumentSigning}} title="Firma del encargado (todas las páginas)" onSave={async img=>{
      const documentId=foremanDocumentSigning;
      setSaving(true);
      try{
        if(!navigator.onLine){
          await queuePortalSignature(token,{documentId,signature:img,foreman:true});
          setForemanDocumentSigning(null);setOperationFeedback('Firma del encargado guardada en este dispositivo. Pendiente de sincronizar.');return;
        }
        await signImportedDocumentAsForeman(token,documentId,img,foremanDocumentSignatureRevision);
        const evidence=await getImportedForemanSignature(token,documentId);
        if(!evidence.signed||!evidence.signature)throw new Error('No ha sido posible verificar la firma guardada.');
        setForemanEvidence(current=>({...current,[documentId]:evidence}));
        await refresh();
        setForemanDocumentSigning(null);setError('');setOperationFeedback('Firma del encargado guardada. Se aplicará a todas las páginas.');
      }catch(e:any){setError(e?.message||'Error al firmar como encargado.');throw e;}
      finally{setSaving(false);}
    }} onCancel={()=>setForemanDocumentSigning(null)}/>}
    {mandatorySigning&&<SignaturePad draft={{vault:vaultRef.current,key:'worker:'+mandatorySigning.documentId+':'+mandatorySigning.workerId}} title={'Firma de '+mandatorySigning.name} onSave={async img=>{
      const current=mandatorySigning;
      setSaving(true);
      try{
        if(!navigator.onLine){
          await queuePortalSignature(token,{documentId:current.documentId,workerId:current.workerId,documentWorkerId:current.documentWorkerId,signature:img});
          setMandatorySigning(null);setOperationFeedback('Firma guardada en este dispositivo. Pendiente de sincronizar.');return;
        }
        const currentDoc=(data?.mandatoryDocuments||[]).find(doc=>doc.id===current.documentId);
        if(currentDoc&&['inicio','control_presencia','contrato','prorroga'].includes(String(currentDoc.documentType))){
          if(!current.documentWorkerId)throw new Error('No se ha podido identificar de forma estable a esta persona dentro del documento.');
          await signMandatoryDocumentWorkerV2({token,documentId:current.documentId,documentWorkerId:current.documentWorkerId,signature:img});
        }else{
          await signMandatoryForemanDocument(token,current.documentId,current.workerId,img);
        }
        const [verified,realSignatures]=await Promise.all([
          resolveForemanPortal(token),
          getForemanMandatorySignatures(token,current.documentId),
        ]);
        if(!verified.valid)throw new Error('No se pudo verificar el acceso al documento firmado.');
        const verifiedDoc=(verified.mandatoryDocuments||[]).find(doc=>doc.id===current.documentId);
        if(!verifiedDoc)throw new Error('El documento ya no está disponible en esta obra.');
        const storedSignature=realSignatures?.[String(current.workerId)];
        const storedImage=typeof storedSignature==='string'?storedSignature:storedSignature?.signature;
        if(typeof storedImage!=='string'||storedImage!==img){
          throw new Error('La firma no ha quedado guardada correctamente. Vuelve a intentarlo.');
        }
        setMandatorySigning(null);
        setMandatorySignatureImages(previous=>({
          ...previous,
          [current.documentId]:{
            ...(previous[current.documentId]||{}),
            [String(current.workerId)]:storedImage,
          },
        }));
        const importedIds=Array.isArray(verifiedDoc?.details?.importedWorkerIds)
          ? verifiedDoc.details.importedWorkerIds.map((id:any)=>String(Number(id))).filter((id:string)=>id!=='NaN'&&id!=='0')
          : [];
        const signatureMap=verifiedDoc?.signatures||{};
        const allImportedSigned=importedIds.length>0 && importedIds.every((id:string)=>Boolean(signatureMap[id]));
        setData(verified);
        setMandatoryWorkerChoice(currentChoices=>({...currentChoices,[current.documentId]:''}));
        setError('');
        setOperationFeedback(allImportedSigned
          ? 'Todas las firmas están completas. Pulsa “Enviar documento firmado al supervisor”.'
          : 'Firma guardada correctamente.');
        if(allImportedSigned){
          window.setTimeout(()=>{
            document.getElementById('foreman-signing-'+current.documentId)?.scrollIntoView({behavior:'smooth',block:'center'});
          },120);
        }
      }catch(e:any){
        const message=e?.message||'No se pudo guardar la firma.';
        setError(message);
        setOperationFeedback(message);
        throw new Error(message);
      }finally{
        setSaving(false);
      }
    }} onCancel={()=>setMandatorySigning(null)}/>} 
  </div>;
};



// A portal token defines the full security scope of this screen and its local images.
export const ForemanMobilePortal: React.FC<{ token: string }> = ({token}) => <ForemanMobilePortalContent key={token} token={token}/>;
