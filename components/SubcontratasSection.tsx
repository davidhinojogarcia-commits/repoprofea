import {workKey} from '../src/lib/programYears';
import { ProgramContext,useWorkMatch } from './ProgramYears';
import { reportOperationalError } from '../src/lib/operationalLog';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import ModalPortal from './ModalPortal';
import { appConfirm } from '../src/lib/appDialog';
import {
  HardHat, FileCheck, AlertTriangle, CheckCircle2, XCircle, Clock,
  Sparkles, UploadCloud, FileText, Download, Copy, Trash2, Plus,
  Search, Filter, Building2, Calendar, UserCheck, FileWarning,
  ShieldCheck, MessageSquare, Edit3, Save, RefreshCw, ChevronRight,
  AlertCircle, Phone, Mail, Check, X, Info, BarChart3, SlidersHorizontal,
  FileSignature, Eye, Briefcase
} from 'lucide-react';
import { Subcontratista, SubcontrataDocItem, SubcontrataDocEstado, SubcontrataEstadoExpediente, SubcontrataTrabajadorCAE, ReporteTecnicoConfig } from '../types';
import { 
  createNewSubcontratista, 
  getSubcontrataCompliance, 
  generateRequerimientoText, 
  generateSubcontrataReportPDF,
  generateObraConsolidatedReportPDF,
  DEFAULT_SUBCONTRATA_CHECKLIST,
  DEFAULT_REPORTE_TECNICO_CONFIG,
  syncSubcontrataChecklistWithTemplate
} from '../src/lib/subcontratasDefaults';
import { formatDate } from '../src/lib/exportUtils';
import { FileUploaderIA } from './FileUploaderIA';
import { ChecklistConfigModal } from './ChecklistConfigModal';
import { PageHeader } from './ui/PageHeader';
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from '../constants';
import { createDocument, deleteDocument, updateDocument, subscribeToDocuments } from '../src/services/databaseService';
import { loadSubcontrataSettings, saveSubcontrataSettings } from '../src/services/subcontrataSettingsService';
import { useAuthShell } from './AuthGate';

interface SubcontratasSectionProps {
  savedObras: string[];
  supervisoresDisponibles?: string[];
  onToast: (message: string, type: 'success' | 'error') => void;
  onUpdateSavedObras?: (newObras: string[]) => void;
}

const STORAGE_KEY = 'profea_subcontratas_v1';

const CAE_PERSON_DOC_LABELS: Record<string, string> = {
  altas_ss: 'Alta / ITA / RNT / IDC',
  dni_nie: 'DNI / NIE',
  aptitud_medica: 'Aptitud médica',
  formacion_prl: 'Formación PRL',
  entrega_epis: 'Entrega de EPIs',
  autorizacion_maquinaria: 'Autorización de maquinaria',
};

const formatCaePersonDocument = (value: string) =>
  CAE_PERSON_DOC_LABELS[value] || value.replace(/_/g, ' ');

export const SubcontratasSection: React.FC<SubcontratasSectionProps> = ({
  savedObras,
  supervisoresDisponibles = [],
  onToast,
  onUpdateSavedObras
}) => {
  const { supervisorName } = useAuthShell();
  // Selected obra filter
  const [selectedObra, setSelectedObra] = useState<string>('todas');
  // Selected subcontractor for details view
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null);
  
  // List of subcontractors
  const [subcontratistas, setSubcontratistasState] = useState<Subcontratista[]>([]);
  const suppressSubPersistenceRef = useRef(false);
  const hydratedSubcontratasRef = useRef(false);

  const persistSubcontratas = async (previous: Subcontratista[], next: Subcontratista[]) => {
    if (suppressSubPersistenceRef.current || !hydratedSubcontratasRef.current) return;
    const previousById = new Map(previous.map(item => [item.id, item]));
    const nextById = new Map(next.map(item => [item.id, item]));
    try {
      for (const item of next) {
        const old = previousById.get(item.id);
        if (!old) await createDocument('subcontratas', item.id, item as any);
        else if (JSON.stringify(old) !== JSON.stringify(item)) await updateDocument('subcontratas', item.id, item as any);
      }
      for (const old of previous) {
        if (!nextById.has(old.id)) await deleteDocument('subcontratas', old.id);
      }
    } catch (error) {
      reportOperationalError('Error guardando subcontratas en Supabase:', error);
      onToast('No se pudieron guardar los cambios de subcontratas en Supabase.', 'error');
    }
  };

  const setSubcontratistas = useCallback((action: React.SetStateAction<Subcontratista[]>) => {
    setSubcontratistasState(previous => {
      const next = typeof action === 'function' ? (action as (prev: Subcontratista[]) => Subcontratista[])(previous) : action;
      void persistSubcontratas(previous, next);
      return next;
    });
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToDocuments<Subcontratista>('subcontratas', items => {
      suppressSubPersistenceRef.current = true;
      setSubcontratistasState(items);
      hydratedSubcontratasRef.current = true;
      queueMicrotask(() => { suppressSubPersistenceRef.current = false; });
    }, { includeShared: true }, error => {
      reportOperationalError('Error leyendo subcontratas de Supabase:', error);
      onToast('No se pudieron cargar las subcontratas desde Supabase.', 'error');
    });
    return () => unsubscribe();
  }, []);


  // Modals & UI States
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [isRequerimientoModalOpen, setIsRequerimientoModalOpen] = useState(false);
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [isFirmasModalOpen, setIsFirmasModalOpen] = useState(false);
  const [reporteConfig, setReporteConfig] = useState<ReporteTecnicoConfig>(() => ({ ...DEFAULT_REPORTE_TECNICO_CONFIG }));
  const [checklistTemplate, setChecklistTemplate] = useState<SubcontrataDocItem[]>(() => DEFAULT_SUBCONTRATA_CHECKLIST.map(item => ({ ...item })));
  const [aiAnalysisSummary, setAiAnalysisSummary] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [checklistCategoryFilter, setChecklistCategoryFilter] = useState<'todos' | 'empresa' | 'trabajadores' | 'maquinaria'>('todos');
  const [checklistStatusFilter, setChecklistStatusFilter] = useState<'todos' | 'rojos' | 'entregados'>('todos');
  const [editingCaeWorker, setEditingCaeWorker] = useState<{
    subId: string;
    worker: SubcontrataTrabajadorCAE;
    isNew: boolean;
  } | null>(null);

  // Obra Management States
  const [isManageObrasModalOpen, setIsManageObrasModalOpen] = useState(false);
  const [obrasRecursos, setObrasRecursos] = useState<Record<string, any>>({});
  const [editingObraState, setEditingObraState] = useState<{
    oldName: string;
    newName: string;
    recurso: string;
    categoria: string;
  } | null>(null);
  const [deletingObraState, setDeletingObraState] = useState<{
    obraName: string;
    subcontratasCount: number;
    action: 'reassign' | 'delete_all';
    targetObra: string;
  } | null>(null);
  const [newObraInput, setNewObraInput] = useState('');
  const [newObraRecurso, setNewObraRecurso] = useState('');
  const [newObraCategoria, setNewObraCategoria] = useState('Encargado de Obra');

  useEffect(() => {
    let cancelled = false;
    loadSubcontrataSettings().then(settings => {
      if (cancelled) return;
      if (settings.reporteConfig) setReporteConfig({ ...DEFAULT_REPORTE_TECNICO_CONFIG, ...settings.reporteConfig, supervisorNombre: supervisorName });
      if (Array.isArray(settings.checklistTemplate) && settings.checklistTemplate.length > 0) setChecklistTemplate(settings.checklistTemplate);
      if (settings.obrasRecursos) setObrasRecursos(settings.obrasRecursos);
    }).catch(error => {
      reportOperationalError('Error cargando configuración de subcontratas desde Supabase:', error);
      onToast('No se pudo cargar la configuración de subcontratas desde Supabase.', 'error');
    });
    return () => { cancelled = true; };
  }, [supervisorName]);

  // Form states for new subcontrata
  const [newForm, setNewForm] = useState({
    nombreEmpresa: '',
    cif: '',
    obra: savedObras[0] || '',
    municipio: '',
    personaContacto: '',
    telefono: '',
    email: '',
    actividadGremio: 'Albañilería y Revestimientos',
    fechaInicioPrevista: '',
    supervisorResponsable: supervisorName,
    recursoPreventivo: '',
    numeroTrabajadoresPrevistos: 2,
    notas: ''
  });

  useEffect(() => {
    setNewForm(prev => prev.supervisorResponsable === supervisorName ? prev : ({ ...prev, supervisorResponsable: supervisorName }));
  }, [supervisorName]);

  // Currently active subcontractor
  const activeSubcontrata = useMemo(() => {
    if (!selectedSubId) return null;
    return subcontratistas.find(s => s.id === selectedSubId) || null;
  }, [subcontratistas, selectedSubId]);

  // Filtered subcontractors by Obra & Search
  const matchesProgram=useWorkMatch();
  const program=React.useContext(ProgramContext);
  const [newProgramYear,setNewProgramYear]=useState(program?.scope.year||'');
  const filteredSubcontratistas = useMemo(() => {
    return subcontratistas.filter(sub => {
      const matchesObra = selectedObra === 'todas' || sub.obra === selectedObra;
      const term = searchTerm.toLowerCase().trim();
      const matchesSearch = !term || 
        sub.nombreEmpresa.toLowerCase().includes(term) ||
        sub.cif.toLowerCase().includes(term) ||
        sub.actividadGremio.toLowerCase().includes(term) ||
        sub.obra.toLowerCase().includes(term);
      return matchesProgram(sub.obra) && matchesObra && matchesSearch;
    });
  }, [subcontratistas, selectedObra, searchTerm,matchesProgram]);

  // Available obras for selector
  const allObrasList = useMemo(() => {
    const set = new Set<string>(savedObras);
    subcontratistas.forEach(s => {
      if (s.obra && matchesProgram(s.obra)) set.add(s.obra);
    });
    return Array.from(set);
  }, [savedObras, subcontratistas,matchesProgram]);

  // Compliance statistics by Obra based on uploaded documents
  const obrasComplianceStats = useMemo(() => {
    return allObrasList.map(obraName => {
      const subsInObra = subcontratistas.filter(s => s.obra === obraName);
      let totalDocs = 0;
      let entregadosDocs = 0;
      let faltantesDocs = 0;
      let aptasCount = 0;
      let condicionadasCount = 0;
      let denegadasCount = 0;

      subsInObra.forEach(sub => {
        if (sub.estadoExpediente === 'apto') aptasCount++;
        else if (sub.estadoExpediente === 'condicionado') condicionadasCount++;
        else if (sub.estadoExpediente === 'denegado') denegadasCount++;

        sub.checklist.forEach(item => {
          if (item.estado !== 'no_aplica') {
            totalDocs++;
            if (item.estado === 'entregado') {
              entregadosDocs++;
            } else {
              faltantesDocs++;
            }
          }
        });
      });

      const porcentaje = totalDocs > 0 ? Math.round((entregadosDocs / totalDocs) * 100) : 0;

      return {
        obra: obraName,
        totalSubcontratas: subsInObra.length,
        aptasCount,
        condicionadasCount,
        denegadasCount,
        totalDocs,
        entregadosDocs,
        faltantesDocs,
        porcentaje
      };
    });
  }, [allObrasList, subcontratistas]);

  // Global compliance across all registered subcontractors
  const globalObraStats = useMemo(() => {
    let totalDocs = 0;
    let entregadosDocs = 0;
    let faltantesDocs = 0;
    let aptasCount = 0;

    subcontratistas.forEach(sub => {
      if (sub.estadoExpediente === 'apto') aptasCount++;
      sub.checklist.forEach(item => {
        if (item.estado !== 'no_aplica') {
          totalDocs++;
          if (item.estado === 'entregado') {
            entregadosDocs++;
          } else {
            faltantesDocs++;
          }
        }
      });
    });

    const porcentaje = totalDocs > 0 ? Math.round((entregadosDocs / totalDocs) * 100) : 0;

    return {
      totalSubcontratas: subcontratistas.length,
      aptasCount,
      totalDocs,
      entregadosDocs,
      faltantesDocs,
      porcentaje
    };
  }, [subcontratistas]);

  // Handle adding a new subcontrata
  const handleCreateSubcontrata = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newForm.nombreEmpresa.trim()) {
      onToast('Introduzca la Razón Social de la empresa', 'error');
      return;
    }
    if (!newForm.cif.trim()) {
      onToast('Introduzca el CIF de la subcontrata', 'error');
      return;
    }

    const created = createNewSubcontratista(newForm.obra, supervisorName, {
      ...newForm,
      supervisorResponsable: supervisorName,
      checklist: checklistTemplate.map(item => ({ ...item }))
    });

    setSubcontratistas(prev => [created, ...prev]);
    setSelectedSubId(created.id);
    setIsNewModalOpen(false);
    onToast(`Subcontrata "${created.nombreEmpresa}" registrada correctamente`, 'success');

    // Reset form
    setNewForm({
      nombreEmpresa: '',
      cif: '',
      obra: savedObras[0] || '',
      municipio: '',
      personaContacto: '',
      telefono: '',
      email: '',
      actividadGremio: 'Albañilería y Revestimientos',
      fechaInicioPrevista: '',
      supervisorResponsable: supervisorName,
      recursoPreventivo: '',
      numeroTrabajadoresPrevistos: 2,
      notas: ''
    });
  };

  // Handle manual update of single checklist item
  const handleUpdateChecklistItem = (
    subId: string,
    itemId: string,
    updates: Partial<SubcontrataDocItem>
  ) => {
    setSubcontratistas(prev => prev.map(sub => {
      if (sub.id !== subId) return sub;
      const updatedChecklist = sub.checklist.map(item => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          ...updates,
          fechaEntrega: updates.estado === 'entregado' && !item.fechaEntrega 
            ? new Date().toISOString().slice(0, 10) 
            : updates.fechaEntrega !== undefined ? updates.fechaEntrega : item.fechaEntrega
        };
      });

      // Recalculate suggested state
      const tempSub = { ...sub, checklist: updatedChecklist };
      const comp = getSubcontrataCompliance(tempSub);

      return {
        ...sub,
        checklist: updatedChecklist,
        estadoExpediente: comp.estadoSugerido,
        fechaActualizacion: new Date().toISOString()
      };
    }));
  };

  // Quick toggle status for checklist item
  const handleToggleStatus = (subId: string, itemId: string, newStatus: SubcontrataDocEstado) => {
    handleUpdateChecklistItem(subId, itemId, { estado: newStatus });
  };


  const handleLibroSubcontratacionStatus = (subId: string, estado: 'registrado' | 'no_registrado') => {
    setSubcontratistas(prev => prev.map(sub => {
      if (sub.id !== subId) return sub;
      const updatedChecklist = sub.checklist.map(item => {
        if (item.id !== 'libro_subcontratacion') return item;
        const registrado = estado === 'registrado';
        return {
          ...item,
          estado: registrado ? 'entregado' : 'pendiente',
          fechaEntrega: registrado ? (item.fechaEntrega || new Date().toISOString().slice(0, 10)) : undefined,
        } as SubcontrataDocItem;
      });
      const tempSub: Subcontratista = {
        ...sub,
        libroSubcontratacionEstado: estado,
        checklist: updatedChecklist,
      };
      const comp = getSubcontrataCompliance(tempSub);
      return {
        ...tempSub,
        estadoExpediente: comp.estadoSugerido,
        fechaActualizacion: new Date().toISOString(),
      };
    }));
  };

  // Delete subcontractor
  const handleDeleteSubcontrata = async (subId: string, nombre: string) => {
    if (!(await appConfirm(
      `¿Está seguro de eliminar el registro de la subcontrata "${nombre}"?`,
      { title: 'Eliminar subcontrata', confirmLabel: 'Eliminar' },
    ))) return;
    setSubcontratistas(prev => prev.filter(s => s.id !== subId));
    if (selectedSubId === subId) setSelectedSubId(null);
    onToast(`Subcontrata "${nombre}" eliminada.`, 'success');
  };

  // Save and propagate legal checklist configuration
  const handleSaveChecklistTemplate = async (
    newTemplate: SubcontrataDocItem[],
    applyToActive: boolean,
    applyToAll: boolean
  ) => {
    try {
      await saveSubcontrataSettings({ checklistTemplate: newTemplate });
      setChecklistTemplate(newTemplate);
    } catch (error) {
      reportOperationalError('Error guardando checklist en Supabase:', error);
      onToast('No se pudo guardar el checklist en Supabase.', 'error');
      return;
    }

    if (applyToAll) {
      setSubcontratistas(prev => prev.map(sub => {
        const syncedChecklist = syncSubcontrataChecklistWithTemplate(sub.checklist, newTemplate);
        const compliance = getSubcontrataCompliance({ ...sub, checklist: syncedChecklist });
        return {
          ...sub,
          checklist: syncedChecklist,
          estadoExpediente: compliance.estadoSugerido,
          fechaActualizacion: new Date().toISOString()
        };
      }));
      onToast(`Checklist legal configurado y aplicado a las ${subcontratistas.length} subcontratas registradas.`, 'success');
    } else if (applyToActive && activeSubcontrata) {
      setSubcontratistas(prev => prev.map(sub => {
        if (sub.id !== activeSubcontrata.id) return sub;
        const syncedChecklist = syncSubcontrataChecklistWithTemplate(sub.checklist, newTemplate);
        const compliance = getSubcontrataCompliance({ ...sub, checklist: syncedChecklist });
        return {
          ...sub,
          checklist: syncedChecklist,
          estadoExpediente: compliance.estadoSugerido,
          fechaActualizacion: new Date().toISOString()
        };
      }));
      onToast(`Checklist legal actualizado para "${activeSubcontrata.nombreEmpresa}".`, 'success');
    } else {
      onToast('Checklist legal guardado como plantilla predeterminada para nuevas subcontratas.', 'success');
    }
  };

  // Update whole subcontractor profile
  const handleUpdateSubDetails = (subId: string, field: keyof Subcontratista, val: any) => {
    setSubcontratistas(prev => prev.map(s => {
      if (s.id !== subId) return s;
      return {
        ...s,
        [field]: val,
        fechaActualizacion: new Date().toISOString()
      };
    }));
  };

  const normalizeCaeWorkerDni = (value: string) =>
    String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  const handleMergeCaeWorkers = (
    subId: string,
    detectedWorkers: SubcontrataTrabajadorCAE[],
  ) => {
    setSubcontratistas(previous =>
      previous.map(sub => {
        if (sub.id !== subId) return sub;

        const currentWorkers = Array.isArray(sub.trabajadoresCae) ? sub.trabajadoresCae : [];
        const merged = [...currentWorkers];

        detectedWorkers.forEach(detected => {
          const detectedDni = normalizeCaeWorkerDni(detected.dni);
          const index = merged.findIndex(existing => {
            const existingDni = normalizeCaeWorkerDni(existing.dni);
            return (
              (detectedDni && existingDni === detectedDni) ||
              (!detectedDni && existing.id === detected.id)
            );
          });

          if (index < 0) {
            merged.push({
              ...detected,
              confirmadoPorUsuario: true,
              accesoModificadoManualmente: false,
            });
            return;
          }

          const existing = merged[index];
          const preserveManualAccess = existing.accesoModificadoManualmente === true;

          merged[index] = {
            ...existing,
            ...detected,
            id: existing.id,
            nombreApellidos:
              existing.confirmadoPorUsuario && existing.nombreApellidos
                ? existing.nombreApellidos
                : detected.nombreApellidos || existing.nombreApellidos,
            dni: detected.dni || existing.dni,
            puestoTrabajo:
              existing.confirmadoPorUsuario && existing.puestoTrabajo
                ? existing.puestoTrabajo
                : detected.puestoTrabajo || existing.puestoTrabajo,
            telefono: existing.telefono || detected.telefono || '',
            numeroSeguridadSocial:
              existing.numeroSeguridadSocial || detected.numeroSeguridadSocial || '',
            documentosAcreditados: Array.from(
              new Set([
                ...(existing.documentosAcreditados || []),
                ...(detected.documentosAcreditados || []),
              ]),
            ),
            archivosOrigen: Array.from(
              new Set([...(existing.archivosOrigen || []), ...(detected.archivosOrigen || [])]),
            ),
            estadoAcceso: preserveManualAccess ? existing.estadoAcceso : detected.estadoAcceso,
            motivosNoAutorizado: preserveManualAccess
              ? existing.motivosNoAutorizado || []
              : detected.motivosNoAutorizado || [],
            confirmadoPorUsuario: true,
            accesoModificadoManualmente: preserveManualAccess,
          };
        });

        return {
          ...sub,
          trabajadoresCae: merged,
          fechaActualizacion: new Date().toISOString(),
        };
      }),
    );
  };

  const handleSetCaeWorkerAccess = (
    subId: string,
    workerId: string,
    estadoAcceso: 'autorizado' | 'no_autorizado',
  ) => {
    setSubcontratistas(previous =>
      previous.map(sub => {
        if (sub.id !== subId) return sub;
        return {
          ...sub,
          trabajadoresCae: (sub.trabajadoresCae || []).map(worker =>
            worker.id === workerId
              ? {
                  ...worker,
                  estadoAcceso,
                  motivosNoAutorizado:
                    estadoAcceso === 'autorizado' ? [] : worker.motivosNoAutorizado || [],
                  confirmadoPorUsuario: true,
                  accesoModificadoManualmente: true,
                }
              : worker,
          ),
          fechaActualizacion: new Date().toISOString(),
        };
      }),
    );

    onToast(
      estadoAcceso === 'autorizado'
        ? 'Trabajador autorizado para entrar en la obra.'
        : 'Trabajador marcado como no autorizado para entrar en la obra.',
      'success',
    );
  };

  const handleStartAddCaeWorker = (subId: string) => {
    setEditingCaeWorker({
      subId,
      isNew: true,
      worker: {
        id: `cae_manual_${crypto.randomUUID?.() || Date.now()}`,
        nombreApellidos: '',
        dni: '',
        puestoTrabajo: '',
        telefono: '',
        numeroSeguridadSocial: '',
        fechaAltaObra: '',
        fechaBajaObra: '',
        observaciones: '',
        estadoAcceso: 'no_autorizado',
        motivosNoAutorizado: [],
        documentosAcreditados: [],
        archivosOrigen: [],
        confirmadoPorUsuario: true,
        accesoModificadoManualmente: true,
      },
    });
  };

  const handleStartEditCaeWorker = (subId: string, worker: SubcontrataTrabajadorCAE) => {
    setEditingCaeWorker({
      subId,
      isNew: false,
      worker: {
        ...worker,
        motivosNoAutorizado: [...(worker.motivosNoAutorizado || [])],
        documentosAcreditados: [...(worker.documentosAcreditados || [])],
        archivosOrigen: [...(worker.archivosOrigen || [])],
      },
    });
  };

  const handleSaveCaeWorker = () => {
    if (!editingCaeWorker) return;
    const worker = editingCaeWorker.worker;

    if (!worker.nombreApellidos.trim() || !worker.dni.trim() || !worker.puestoTrabajo.trim()) {
      onToast('Indique nombre y apellidos, DNI/NIE y puesto de trabajo.', 'error');
      return;
    }

    const cleanWorker: SubcontrataTrabajadorCAE = {
      ...worker,
      nombreApellidos: worker.nombreApellidos.trim(),
      dni: worker.dni.trim().toUpperCase(),
      puestoTrabajo: worker.puestoTrabajo.trim(),
      telefono: worker.telefono?.trim() || '',
      numeroSeguridadSocial: worker.numeroSeguridadSocial?.trim() || '',
      observaciones: worker.observaciones?.trim() || '',
      confirmadoPorUsuario: true,
    };

    setSubcontratistas(previous =>
      previous.map(sub => {
        if (sub.id !== editingCaeWorker.subId) return sub;

        const current = sub.trabajadoresCae || [];
        const duplicateDni = current.some(
          item =>
            item.id !== cleanWorker.id &&
            normalizeCaeWorkerDni(item.dni) === normalizeCaeWorkerDni(cleanWorker.dni),
        );
        if (duplicateDni) return sub;

        const exists = current.some(item => item.id === cleanWorker.id);
        return {
          ...sub,
          trabajadoresCae: exists
            ? current.map(item => (item.id === cleanWorker.id ? cleanWorker : item))
            : [...current, cleanWorker],
          fechaActualizacion: new Date().toISOString(),
        };
      }),
    );

    const currentSub = subcontratistas.find(sub => sub.id === editingCaeWorker.subId);
    const duplicated = (currentSub?.trabajadoresCae || []).some(
      item =>
        item.id !== cleanWorker.id &&
        normalizeCaeWorkerDni(item.dni) === normalizeCaeWorkerDni(cleanWorker.dni),
    );
    if (duplicated) {
      onToast('Ya existe un trabajador de esta empresa con ese DNI/NIE.', 'error');
      return;
    }

    setEditingCaeWorker(null);
    onToast(
      editingCaeWorker.isNew
        ? 'Trabajador añadido a la empresa.'
        : 'Datos del trabajador actualizados.',
      'success',
    );
  };

  const handleDeleteCaeWorker = async (subId: string, worker: SubcontrataTrabajadorCAE) => {
    if (
      !(await appConfirm(
        `¿Eliminar a "${worker.nombreApellidos || worker.dni}" de los trabajadores de esta empresa?`,
        { title: 'Eliminar trabajador', confirmLabel: 'Eliminar' },
      ))
    ) {
      return;
    }

    setSubcontratistas(previous =>
      previous.map(sub =>
        sub.id === subId
          ? {
              ...sub,
              trabajadoresCae: (sub.trabajadoresCae || []).filter(item => item.id !== worker.id),
              fechaActualizacion: new Date().toISOString(),
            }
          : sub,
      ),
    );
    onToast('Trabajador eliminado de la empresa.', 'success');
  };

  // Copy formal requirement text to clipboard
  const handleCopyRequerimiento = () => {
    if (!activeSubcontrata) return;
    const text = generateRequerimientoText(
      activeSubcontrata,
      activeSubcontrata.obra,
      supervisorName
    );
    navigator.clipboard.writeText(text);
    onToast('Texto de requerimiento formal copiado al portapapeles.', 'success');
  };

  // PDF Export
  const handleExportPDF = async () => {
    if (!activeSubcontrata) return;
    try {
      await generateSubcontrataReportPDF(
        activeSubcontrata,
        supervisorName,
        undefined,
        {
          tecnicoNombre: reporteConfig.tecnicoNombre,
          coordinadorNombre: reporteConfig.coordinadorNombre,
          empresaCoordinacion: reporteConfig.empresaCoordinacion,
          supervisorNombre: supervisorName
        }
      );
      onToast('Informe oficial en PDF descargado correctamente.', 'success');
    } catch (err) {
      reportOperationalError('Error generating PDF:', err);
      onToast('Error al generar el informe en PDF.', 'error');
    }
  };

  // Helper to persist updated obras list
  const persistObrasList = (updatedObras: string[]) => {
    onUpdateSavedObras?.(updatedObras);
  };

  // Add a new obra to the catalog
  const handleAddNewObra = async (nameToAdd?: string, recursoToAdd?: string, categoriaToAdd?: string) => {
    const name = (nameToAdd || newObraInput).trim();
    const recurso = (recursoToAdd || newObraRecurso).trim();
    const categoria = (categoriaToAdd || newObraCategoria).trim() || 'Encargado de Obra';
    if (!name) {
      onToast('Introduzca el nombre de la nueva obra.', 'error');
      return;
    }
    if (!recurso) {
      onToast('El campo Recurso Preventivo es obligatorio.', 'error');
      return;
    }
    if ((program?.works || allObrasList).some(o => workKey(o)===workKey(name))) {
      onToast('Ya existe una obra registrada con ese nombre.', 'error');
      return;
    }
    if(program){
      if(!program.data.years.includes(newProgramYear)||program.data.closed.includes(newProgramYear)){
        onToast('Elige una convocatoria abierta en Configuración → Obras.', 'error');return;
      }
      if(!await program.save({assigned:{...program.data.assigned,[workKey(name)]:newProgramYear}})){
        onToast('No se pudo guardar la convocatoria de la obra.', 'error');return;
      }
    }
    const updated = [...savedObras, name];
    persistObrasList(updated);
    const nextRecursos = { ...obrasRecursos, [name]: { recursoPreventivoNombre: recurso, recursoPreventivoCategoria: categoria } };
    setObrasRecursos(nextRecursos);
    void saveSubcontrataSettings({ obrasRecursos: nextRecursos }).catch(error => {
      reportOperationalError('Error guardando recurso preventivo en Supabase:', error);
      onToast('No se pudo guardar el recurso preventivo en Supabase.', 'error');
    });
    setNewObraInput('');
    setNewObraRecurso('');
    setNewObraCategoria('Encargado de Obra');
    onToast(`Obra "${name}" añadida con recurso preventivo "${recurso}".`, 'success');
  };

  // Open modal to edit obra name and recurso preventivo
  const handleOpenEditObra = (obraName: string) => {
    const currentRec = obrasRecursos[obraName];
    setEditingObraState({ 
      oldName: obraName, 
      newName: obraName,
      recurso: currentRec?.recursoPreventivoNombre || '',
      categoria: currentRec?.recursoPreventivoCategoria || 'Encargado de Obra'
    });
  };

  // Save edited obra name and recurso preventivo across catalog and all subcontractors
  const handleSaveEditObra = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingObraState) return;
    const { oldName, newName, recurso, categoria } = editingObraState;
    const trimmedNew = newName.trim();
    const trimmedRec = recurso.trim();
    if (!trimmedNew) {
      onToast('El nombre de la obra no puede estar vacío.', 'error');
      return;
    }
    if (!trimmedRec) {
      onToast('El nombre del Recurso Preventivo es obligatorio.', 'error');
      return;
    }
    if(program?.data.assigned[workKey(oldName)]&&workKey(trimmedNew)!==workKey(oldName)){
      onToast('Conserva el código para mantener el histórico de la obra.', 'error');return;
    }
    if (trimmedNew !== oldName && (program?.works||allObrasList).some(o=>o!==oldName&&workKey(o)===workKey(trimmedNew))) {
      onToast('Ya existe otra obra con ese nombre.', 'error');
      return;
    }

    // 1. Update saved obras
    const updatedObras = savedObras.map(o => o === oldName ? trimmedNew : o);
    if (!updatedObras.includes(trimmedNew)) {
      updatedObras.push(trimmedNew);
    }
    persistObrasList(updatedObras);

    // 2. Update recurso preventivo and rename if needed
    const nextRecursos = { ...obrasRecursos };
    if (trimmedNew !== oldName) delete nextRecursos[oldName];
    nextRecursos[trimmedNew] = { recursoPreventivoNombre: trimmedRec, recursoPreventivoCategoria: categoria.trim() || 'Encargado de Obra' };
    setObrasRecursos(nextRecursos);
    void saveSubcontrataSettings({ obrasRecursos: nextRecursos }).catch(error => {
      reportOperationalError('Error actualizando recurso preventivo en Supabase:', error);
      onToast('No se pudo actualizar el recurso preventivo en Supabase.', 'error');
    });

    // 3. Update all subcontratas
    setSubcontratistas(prev => prev.map(s => {
      if (s.obra === oldName) {
        return { ...s, obra: trimmedNew, fechaActualizacion: new Date().toISOString() };
      }
      return s;
    }));

    // 4. Update current filter if matching
    if (selectedObra === oldName) {
      setSelectedObra(trimmedNew);
    }

    setEditingObraState(null);
    onToast(`Obra "${trimmedNew}" y su Recurso Preventivo actualizados correctamente.`, 'success');
  };

  // Open modal to delete an obra
  const handleOpenDeleteObra = (obraName: string) => {
    const subsInObra = subcontratistas.filter(s => s.obra === obraName);
    const remainingObras = allObrasList.filter(o => o !== obraName);
    setDeletingObraState({
      obraName,
      subcontratasCount: subsInObra.length,
      action: 'reassign',
      targetObra: remainingObras[0] || ''
    });
  };

  // Confirm delete obra
  const handleConfirmDeleteObra = () => {
    if (!deletingObraState) return;
    const { obraName, subcontratasCount, action, targetObra } = deletingObraState;

    if (action === 'reassign' && subcontratasCount > 0 && !targetObra) {
      onToast('Seleccione una obra de destino para reasignar las subcontratas.', 'error');
      return;
    }

    // 1. Update subcontratistas
    if (action === 'reassign' && subcontratasCount > 0) {
      setSubcontratistas(prev => prev.map(s => {
        if (s.obra === obraName) {
          return { ...s, obra: targetObra, fechaActualizacion: new Date().toISOString() };
        }
        return s;
      }));
      onToast(`Las subcontratas de "${obraName}" han sido reasignadas a "${targetObra}".`, 'success');
    } else {
      setSubcontratistas(prev => prev.filter(s => s.obra !== obraName));
      if (subcontratasCount > 0) {
        onToast(`Se eliminaron las ${subcontratasCount} subcontratas asociadas a "${obraName}".`, 'success');
      }
    }

    // 2. Remove from catalog and delete preventive resource
    const updatedObras = savedObras.filter(o => o !== obraName);
    persistObrasList(updatedObras);
    const nextRecursos = { ...obrasRecursos };
    delete nextRecursos[obraName];
    setObrasRecursos(nextRecursos);
    void saveSubcontrataSettings({ obrasRecursos: nextRecursos }).catch(error => {
      reportOperationalError('Error eliminando recurso preventivo en Supabase:', error);
      onToast('No se pudo actualizar la configuración de recursos en Supabase.', 'error');
    });

    // 3. Update filter if matching
    if (selectedObra === obraName) {
      setSelectedObra('todas');
    }

    setDeletingObraState(null);
    onToast(`Obra "${obraName}" eliminada correctamente del catálogo.`, 'success');
  };

  // Export consolidated PDF report by obra
  const handleExportConsolidatedPDF = async (obraName?: string) => {
    const targetObra = obraName || (selectedObra !== 'todas' ? selectedObra : allObrasList[0]);
    if (!targetObra) {
      onToast('Seleccione una obra para generar el reporte consolidado.', 'error');
      return;
    }
    const subsInObra = subcontratistas.filter(s => s.obra === targetObra);
    if (subsInObra.length === 0) {
      onToast(`No hay subcontratas registradas en "${targetObra}". Registre al menos una para emitir el informe consolidado.`, 'error');
      return;
    }

    try {
      const supervisor = supervisorName;
      await generateObraConsolidatedReportPDF(targetObra, subsInObra, supervisor, {
        tecnicoNombre: reporteConfig.tecnicoNombre,
        coordinadorNombre: reporteConfig.coordinadorNombre,
        empresaCoordinacion: reporteConfig.empresaCoordinacion,
        supervisorNombre: supervisorName
      });
      onToast(`Informe consolidado de "${targetObra}" generado correctamente con diseño oficial de Diputación.`, 'success');
    } catch (err) {
      reportOperationalError('Error generating consolidated PDF:', err);
      onToast('Error al exportar el reporte consolidado en PDF.', 'error');
    }
  };

  return (
    <div id="subcontratas-section-container" className="space-y-6 pb-12">
      <PageHeader
        eyebrow="Prevención y Coordinación de Actividades Empresariales"
        title="Control de Subcontratas de Obra (CAE)"
        description="Expediente documental por empresa, personal y maquinaria, con análisis automático y validación humana antes de aplicar cambios."
        icon={<HardHat className="h-5 w-5" />}
        actions={
          <>
            <button
              id="btn-reporte-consolidado-top"
              type="button"
              onClick={() => handleExportConsolidatedPDF()}
              className={`${BUTTON_SECONDARY} text-xs`}
              title="Exportar reporte técnico consolidado en PDF de la obra"
            >
              <Download className="w-4 h-4" />
              <span>Reporte Técnico PDF</span>
            </button>

            <button
              id="btn-firmas-reporte-top"
              type="button"
              onClick={() => setIsFirmasModalOpen(true)}
              className={`${BUTTON_SECONDARY} text-xs`}
              title="Configurar las firmas oficiales del reporte técnico"
            >
              <FileSignature className="w-4 h-4" />
              <span>Firmas</span>
            </button>

            <button
              id="btn-gestionar-obras-top"
              type="button"
              onClick={() => setIsManageObrasModalOpen(true)}
              className={`${BUTTON_SECONDARY} text-xs`}
              title="Gestionar catálogo de obras"
            >
              <Building2 className="w-4 h-4" />
              <span>Obras</span>
            </button>

            <button
              id="btn-configurar-checklist-top"
              type="button"
              onClick={() => setIsConfigModalOpen(true)}
              className={`${BUTTON_SECONDARY} text-xs`}
              title="Configurar la documentación obligatoria del checklist legal"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Checklist</span>
              <span className="ui-status ui-status--info !px-1.5 !py-1 text-[10px]">
                {checklistTemplate.filter(i => i.obligatorio).length}
              </span>
            </button>

            <button
              id="btn-nueva-subcontrata"
              type="button"
              onClick={() => setIsNewModalOpen(true)}
              className={`${BUTTON_PRIMARY} text-xs`}
            >
              <Plus className="w-4 h-4" />
              <span>Nueva Subcontrata</span>
            </button>
          </>
        }
      />

      {/* Visual Progress Bar Section for Each Obra */}
      <div id="progreso-cumplimiento-obras" className="ui-surface p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-400 rounded-lg">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                  Cumplimiento del Checklist Legal por Obra
                </h2>
                <span className="px-2 py-0.5 text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-md border border-slate-200 dark:border-slate-700">
                  CAE PROFEA
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Porcentaje de documentación legal subida y verificada conforme a la Ley 32/2006 y RD 1627/1997.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 self-start sm:self-center">
            <div className="text-right">
              <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 block uppercase tracking-wider">
                Total Provincial
              </span>
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {globalObraStats.entregadosDocs} de {globalObraStats.totalDocs} docs.
              </span>
            </div>
            <div className={`px-2.5 py-1 rounded-lg text-xs font-extrabold flex items-center gap-1.5 ${
              globalObraStats.porcentaje === 100
                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                : globalObraStats.porcentaje >= 60
                ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300'
                : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
            }`}>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{globalObraStats.porcentaje}% Global</span>
            </div>
          </div>
        </div>

        {/* Obra Progress Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {obrasComplianceStats.map((stat) => {
            const isSelected = selectedObra === stat.obra;
            const hasSubcontratas = stat.totalSubcontratas > 0;
            
            // Progress color
            let progressColor = 'bg-rose-500';
            let badgeStyle = 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
            if (stat.porcentaje === 100 && hasSubcontratas) {
              progressColor = 'bg-emerald-500';
              badgeStyle = 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
            } else if (stat.porcentaje >= 60) {
              progressColor = 'bg-blue-600';
              badgeStyle = 'bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800';
            } else if (stat.porcentaje >= 30) {
              progressColor = 'bg-amber-500';
              badgeStyle = 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800';
            }

            return (
              <div
                key={stat.obra}
                id={`obra-progress-card-${stat.obra.replace(/\s+/g, '-').toLowerCase()}`}
                onClick={() => setSelectedObra(isSelected ? 'todas' : stat.obra)}
                className={`p-4 rounded-xl border transition-all cursor-pointer text-left relative ${
                  isSelected
                    ? 'border-blue-600 dark:border-blue-500 bg-blue-50/50 dark:bg-blue-950/40 ring-2 ring-blue-500/20 shadow-xs'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 shadow-2xs'
                }`}
                title={`Haga clic para filtrar por "${stat.obra}"`}
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <Building2 className={`w-4 h-4 mt-0.5 shrink-0 ${isSelected ? 'text-blue-700 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'}`} />
                    <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-snug truncate" title={stat.obra}>
                      {stat.obra}
                    </h4>
                  </div>
                  <span className={`px-2 py-0.5 text-[10px] font-bold border rounded-full shrink-0 ${badgeStyle}`}>
                    {stat.porcentaje}%
                  </span>
                </div>

                {/* Progress Bar */}
                <div className="space-y-1.5 my-2.5">
                  <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${progressColor}`}
                      style={{ width: `${stat.porcentaje}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      {stat.entregadosDocs} de {stat.totalDocs} docs. subidos
                    </span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      {stat.totalSubcontratas} {stat.totalSubcontratas === 1 ? 'subcontrata' : 'subcontratas'}
                    </span>
                  </div>
                </div>

                {/* Status Badges Row */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                  {hasSubcontratas ? (
                    <>
                      {stat.faltantesDocs > 0 ? (
                        <span className="text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1">
                          <X className="w-3 h-3 text-rose-500 shrink-0" />
                          <span>{stat.faltantesDocs} pendientes/caducados</span>
                        </span>
                      ) : (
                        <span className="text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1">
                          <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                          <span>Documentación al 100%</span>
                        </span>
                      )}

                      <span className="text-slate-400 dark:text-slate-500 font-mono text-[10px]">
                        {stat.aptasCount}/{stat.totalSubcontratas} aptas
                      </span>
                    </>
                  ) : (
                    <span className="text-slate-400 dark:text-slate-500 italic text-[11px]">
                      Sin subcontratistas dados de alta
                    </span>
                  )}
                </div>

                {/* Obra Quick Actions Row: Export PDF, Edit, Delete */}
                <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleExportConsolidatedPDF(stat.obra);
                    }}
                    className="flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-blue-700 dark:text-blue-400 hover:bg-blue-100/80 dark:hover:bg-blue-950/60 rounded-md transition-colors cursor-pointer"
                    title={`Exportar Reporte Técnico PDF de ${stat.obra}`}
                  >
                    <Download className="w-3 h-3" />
                    <span>Reporte Técnico PDF</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenEditObra(stat.obra);
                      }}
                      className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                      title={`Editar nombre de "${stat.obra}"`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenDeleteObra(stat.obra);
                      }}
                      className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-md transition-colors cursor-pointer"
                      title={`Eliminar obra "${stat.obra}"`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {isSelected && (
                  <div className="absolute top-2 right-2 flex items-center">
                    <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-400"></span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Obra Filter & Search Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-xl shadow-xs border border-slate-200 dark:border-slate-800 p-4 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 mr-1">
            Filtrar por Obra:
          </span>
          <button
            onClick={() => setSelectedObra('todas')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              selectedObra === 'todas'
                ? 'bg-blue-700 text-white shadow-xs'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            Todas las Obras ({subcontratistas.length})
          </button>
          {allObrasList.map(obraName => {
            const count = subcontratistas.filter(s => s.obra === obraName).length;
            const stat = obrasComplianceStats.find(o => o.obra === obraName);
            const pct = stat ? stat.porcentaje : 0;
            return (
              <button
                key={obraName}
                onClick={() => setSelectedObra(obraName)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer truncate max-w-xs flex items-center gap-1.5 ${
                  selectedObra === obraName
                    ? 'bg-blue-700 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <span>{obraName} ({count})</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                  selectedObra === obraName
                    ? 'bg-blue-800 text-blue-100'
                    : pct === 100
                    ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                    : pct >= 50
                    ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}>
                  {pct}%
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Buscar por empresa, CIF o gremio..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900"
          />
        </div>
      </div>

      {/* Main Layout: Master-Detail view */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Subcontractors List */}
        <div className="lg:col-span-4 space-y-3 min-w-0">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 truncate">
              Subcontratistas Registrados ({filteredSubcontratistas.length})
            </h2>
            {selectedObra !== 'todas' && (
              <span className="text-xs text-blue-700 dark:text-blue-400 font-medium truncate ml-2">
                {selectedObra}
              </span>
            )}
          </div>

          {/* Focused Obra Progress Banner when filtering by specific obra */}
          {selectedObra !== 'todas' && (() => {
            const currentObraStat = obrasComplianceStats.find(o => o.obra === selectedObra);
            if (!currentObraStat) return null;
            return (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 shadow-2xs space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 truncate pr-2">
                    <Building2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="truncate">Cumplimiento {currentObraStat.obra}</span>
                  </span>
                  <span className={`font-black text-xs px-2 py-0.5 rounded-full shrink-0 ${
                    currentObraStat.porcentaje === 100 ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300' :
                    currentObraStat.porcentaje >= 60 ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300' :
                    currentObraStat.porcentaje >= 30 ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300' :
                    'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300'
                  }`}>
                    {currentObraStat.porcentaje}% ({currentObraStat.entregadosDocs}/{currentObraStat.totalDocs} docs)
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      currentObraStat.porcentaje === 100 ? 'bg-emerald-500' :
                      currentObraStat.porcentaje >= 60 ? 'bg-blue-600' :
                      currentObraStat.porcentaje >= 30 ? 'bg-amber-500' : 'bg-rose-500'
                    }`}
                    style={{ width: `${currentObraStat.porcentaje}%` }}
                  />
                </div>
              </div>
            );
          })()}

          {filteredSubcontratistas.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center">
              <Building2 className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">No hay subcontratistas en esta obra</p>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-1 mb-4">
                Comience añadiendo una subcontrata para controlar su documentación obligatoria.
              </p>
              <button
                onClick={() => setIsNewModalOpen(true)}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-lg transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Registrar Subcontrata
              </button>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[750px] overflow-y-auto pr-1">
              {filteredSubcontratistas.map((sub, sIdx) => {
                const compliance = getSubcontrataCompliance(sub);
                const isSelected = selectedSubId === sub.id;

                let badgeColor = 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800';
                let badgeLabel = 'Pendiente';
                if (sub.estadoExpediente === 'apto') {
                  badgeColor = 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
                  badgeLabel = 'Autorizado (Apto)';
                } else if (sub.estadoExpediente === 'denegado') {
                  badgeColor = 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
                  badgeLabel = 'No Autorizado';
                } else if (sub.estadoExpediente === 'condicionado') {
                  badgeColor = 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
                  badgeLabel = 'Condicionado';
                }

                return (
                  <div
                    key={`sub_${sub.id}_${sIdx}`}
                    id={`sub-card-${sub.id}`}
                    onClick={() => setSelectedSubId(sub.id)}
                    className={`p-4 rounded-xl border transition-all cursor-pointer text-left ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/40 border-blue-500 dark:border-blue-500 shadow-xs ring-1 ring-blue-500'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug truncate" title={sub.nombreEmpresa}>
                          {sub.nombreEmpresa}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5 truncate">
                          CIF: {sub.cif} · {sub.actividadGremio}
                        </p>
                      </div>
                      <span className={`px-2 py-0.5 text-[11px] font-semibold border rounded-full shrink-0 ${badgeColor}`}>
                        {badgeLabel}
                      </span>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span className="truncate max-w-[170px]" title={sub.obra}>
                        📍 {sub.obra}
                      </span>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {compliance.porcentaje}% ({compliance.entregados}/{compliance.total})
                      </span>
                    </div>

                    {/* Mini Progress Bar */}
                    <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full mt-2 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          compliance.porcentaje === 100
                            ? 'bg-emerald-500'
                            : compliance.porcentaje > 50
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                        }`}
                        style={{ width: `${compliance.porcentaje}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Detailed Checklist & AI Verification Panel */}
        <div className="lg:col-span-8 min-w-0">
          {activeSubcontrata ? (
            <div className="space-y-6">
              {/* Profile Card */}
              <div className="bg-white dark:bg-slate-900 rounded-xl shadow-xs border border-slate-200 dark:border-slate-800 p-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 truncate" title={activeSubcontrata.nombreEmpresa}>
                        {activeSubcontrata.nombreEmpresa}
                      </h2>
                      <span className="px-2.5 py-0.5 text-xs font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-md border border-slate-200 dark:border-slate-700">
                        CIF: {activeSubcontrata.cif}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Obra: <strong className="text-slate-800 dark:text-slate-200">{activeSubcontrata.obra}</strong> · Gremio: <strong className="text-slate-800 dark:text-slate-200">{activeSubcontrata.actividadGremio}</strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      id="btn-generar-informe-pdf"
                      onClick={handleExportPDF}
                      className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white rounded-lg shadow-xs transition-colors cursor-pointer"
                      title="Generar informe de estado de la subcontrata en PDF con escudo de Diputación"
                    >
                      <Download className="w-3.5 h-3.5 text-blue-300" />
                      <span>Informe estado subcontrata</span>
                    </button>
                    <button
                      id="btn-abrir-requerimiento"
                      onClick={() => setIsRequerimientoModalOpen(true)}
                      className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-lg shadow-xs transition-colors cursor-pointer"
                      title="Generar requerimiento formal de subsanación para enviar a la subcontrata"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Requerimiento subcontrata</span>
                    </button>
                    <button
                      onClick={() => handleDeleteSubcontrata(activeSubcontrata.id, activeSubcontrata.nombreEmpresa)}
                      className="p-2 text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors cursor-pointer"
                      title="Eliminar registro"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Subcontractor Metadata Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4 text-xs">
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 block">Supervisor Obra:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {supervisorName || 'No asignado'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 block">Recurso Preventivo:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {activeSubcontrata.recursoPreventivo || 'Pendiente designación'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 block">Fecha Inicio Prevista:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {activeSubcontrata.fechaInicioPrevista ? formatDate(activeSubcontrata.fechaInicioPrevista) : 'No definida'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 block">Personal Previsto:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {activeSubcontrata.numeroTrabajadoresPrevistos || 1} trabajadores
                    </span>
                  </div>
                </div>

                {/* Status Bar / Verdict Selector */}
                <div className="mt-5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Estado de Acceso a Obra:
                    </span>
                    <select
                      value={activeSubcontrata.estadoExpediente}
                      onChange={e => handleUpdateSubDetails(activeSubcontrata.id, 'estadoExpediente', e.target.value as SubcontrataEstadoExpediente)}
                      className={`text-xs font-bold px-3 py-1.5 rounded-lg border focus:outline-hidden cursor-pointer ${
                        activeSubcontrata.estadoExpediente === 'apto'
                          ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700'
                          : activeSubcontrata.estadoExpediente === 'denegado'
                          ? 'bg-rose-100 dark:bg-rose-950/80 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-700'
                          : activeSubcontrata.estadoExpediente === 'condicionado'
                          ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-700'
                          : 'bg-blue-100 dark:bg-blue-950/80 text-blue-800 dark:text-blue-200 border-blue-300 dark:border-blue-700'
                      }`}
                    >
                      <option value="apto">✓ AUTORIZADO (APTO PARA ENTRAR A OBRA)</option>
                      <option value="condicionado">⚠️ ACCESO CONDICIONADO A SUBSANACIÓN</option>
                      <option value="denegado">✕ DENEGADO / ACCESO NO PERMITIDO</option>
                      <option value="pendiente">⏳ PENDIENTE DE REVISIÓN DOCUMENTAL</option>
                    </select>
                  </div>

                  {(() => {
                    const comp = getSubcontrataCompliance(activeSubcontrata);
                    return (
                      <div className="flex items-center gap-3 text-xs">
                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                          ✓ {comp.entregados} entregados
                        </span>
                        <span className="text-rose-700 dark:text-rose-400 font-semibold">
                          ✕ {comp.pendientes} pendientes
                        </span>
                        {comp.caducados > 0 && (
                          <span className="text-amber-700 dark:text-amber-400 font-semibold">
                            ⚠️ {comp.caducados} caducados
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Trabajadores de la empresa */}
              <div className="bg-white dark:bg-slate-900 rounded-xl shadow-xs border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
                {(() => {
                  const companyWorkers = activeSubcontrata.trabajadoresCae || [];
                  const authorizedCount = companyWorkers.filter(worker => worker.estadoAcceso === 'autorizado').length;
                  const deniedCount = companyWorkers.length - authorizedCount;

                  return (
                    <>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 shrink-0">
                            <UserCheck className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-base font-black text-slate-900 dark:text-white">
                              Trabajadores de la empresa
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                              Relación nominal del personal de la subcontrata y autorización individual de acceso a obra.
                              Los trabajadores detectados en ITA/RNT/IDC se incorporan aquí al confirmar el cotejo.
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleStartAddCaeWorker(activeSubcontrata.id)}
                          className="ui-button-primary inline-flex items-center justify-center gap-2 shrink-0"
                        >
                          <Plus className="w-4 h-4" />
                          Añadir trabajador
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-2 text-xs">
                        <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold">
                          Total: {companyWorkers.length}
                        </span>
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 font-bold">
                          Autorizados: {authorizedCount}
                        </span>
                        <span className="px-2.5 py-1 rounded-lg bg-rose-100 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 font-bold">
                          No autorizados: {deniedCount}
                        </span>
                      </div>

                      {companyWorkers.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center">
                          <UserCheck className="w-9 h-9 mx-auto text-slate-400 mb-2" />
                          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                            Todavía no hay trabajadores asociados a esta empresa.
                          </p>
                          <p className="text-xs text-slate-500 mt-1">
                            Puede añadirlos manualmente o incorporarlos automáticamente al analizar y guardar ITA/RNT/IDC.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {companyWorkers.map(worker => (
                            <div
                              key={worker.id}
                              className={`rounded-xl border p-4 ${
                                worker.estadoAcceso === 'autorizado'
                                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/35 dark:bg-emerald-950/10'
                                  : 'border-rose-200 dark:border-rose-900/60 bg-rose-50/35 dark:bg-rose-950/10'
                              }`}
                            >
                              <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h4 className="text-sm font-black text-slate-900 dark:text-white">
                                      {worker.nombreApellidos || 'Nombre pendiente'}
                                    </h4>
                                    <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-white/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                                      {worker.dni || 'DNI/NIE pendiente'}
                                    </span>
                                    {worker.confianza && (
                                      <span className="text-[10px] px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold">
                                        Detección {worker.confianza}
                                      </span>
                                    )}
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-3 text-xs">
                                    <div>
                                      <span className="block text-slate-400">Puesto de trabajo</span>
                                      <strong className="text-slate-800 dark:text-slate-200">
                                        {worker.puestoTrabajo || 'Pendiente'}
                                      </strong>
                                    </div>
                                    <div>
                                      <span className="block text-slate-400">Teléfono</span>
                                      <strong className="text-slate-800 dark:text-slate-200">
                                        {worker.telefono || 'No indicado'}
                                      </strong>
                                    </div>
                                    <div>
                                      <span className="block text-slate-400">Nº Seguridad Social</span>
                                      <strong className="text-slate-800 dark:text-slate-200">
                                        {worker.numeroSeguridadSocial || 'No indicado'}
                                      </strong>
                                    </div>
                                    <div>
                                      <span className="block text-slate-400">Periodo en obra</span>
                                      <strong className="text-slate-800 dark:text-slate-200">
                                        {worker.fechaAltaObra || worker.fechaBajaObra
                                          ? `${worker.fechaAltaObra || '—'} → ${worker.fechaBajaObra || '—'}`
                                          : 'No indicado'}
                                      </strong>
                                    </div>
                                  </div>

                                  {worker.documentosAcreditados?.length > 0 && (
                                    <div className="mt-3">
                                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                                        Documentación acreditada
                                      </span>
                                      <div className="flex flex-wrap gap-1.5 mt-1">
                                        {worker.documentosAcreditados.map(documento => (
                                          <span
                                            key={documento}
                                            className="px-2 py-1 rounded-md text-[10px] font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                                          >
                                            {formatCaePersonDocument(documento)}
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  )}

                                  {worker.archivosOrigen?.length > 0 && (
                                    <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                                      <strong>Archivos origen:</strong> {worker.archivosOrigen.join(' · ')}
                                    </p>
                                  )}

                                  {worker.estadoAcceso === 'no_autorizado' && (
                                    <div className="mt-3 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-white/70 dark:bg-rose-950/20 p-2.5">
                                      <p className="text-[10px] font-black uppercase tracking-wider text-rose-700 dark:text-rose-300">
                                        Motivo / incidencias
                                      </p>
                                      <p className="text-xs text-rose-700 dark:text-rose-300 mt-1">
                                        {worker.motivosNoAutorizado?.length
                                          ? worker.motivosNoAutorizado.join(' · ')
                                          : 'Sin motivo indicado. Puede añadirlo desde Editar datos.'}
                                      </p>
                                    </div>
                                  )}

                                  {worker.observaciones && (
                                    <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                                      <strong>Observaciones:</strong> {worker.observaciones}
                                    </p>
                                  )}
                                </div>

                                <div className="w-full xl:w-[290px] shrink-0 space-y-2">
                                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                                    Autorización para entrar en obra
                                  </p>
                                  <div className="grid grid-cols-2 gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleSetCaeWorkerAccess(activeSubcontrata.id, worker.id, 'autorizado')
                                      }
                                      className={`min-h-11 rounded-xl border px-3 py-2 text-xs font-black inline-flex items-center justify-center gap-1.5 transition-colors ${
                                        worker.estadoAcceso === 'autorizado'
                                          ? 'bg-emerald-600 border-emerald-700 text-white shadow-sm'
                                          : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                      }`}
                                    >
                                      <ShieldCheck className="w-4 h-4" />
                                      Autorizado
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleSetCaeWorkerAccess(activeSubcontrata.id, worker.id, 'no_autorizado')
                                      }
                                      className={`min-h-11 rounded-xl border px-3 py-2 text-xs font-black inline-flex items-center justify-center gap-1.5 transition-colors ${
                                        worker.estadoAcceso === 'no_autorizado'
                                          ? 'bg-rose-600 border-rose-700 text-white shadow-sm'
                                          : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                      }`}
                                    >
                                      <XCircle className="w-4 h-4" />
                                      No autorizado
                                    </button>
                                  </div>

                                  <div className="flex gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handleStartEditCaeWorker(activeSubcontrata.id, worker)}
                                      className="flex-1 min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                      Editar datos
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteCaeWorker(activeSubcontrata.id, worker)}
                                      className="min-h-10 px-3 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-white dark:bg-slate-800 text-rose-600 dark:text-rose-400"
                                      title="Eliminar trabajador"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              {/* FileUploaderIA Component: Drag and drop PDFs, AI extraction against legal checklist, and red alert highlighting */}
              <FileUploaderIA
                subcontrata={activeSubcontrata}
                onChecklistUpdate={(updatedChecklist, newEstadoExpediente, summaryText) => {
                  setSubcontratistas(prev => prev.map(s => {
                    if (s.id !== activeSubcontrata.id) return s;
                    return {
                      ...s,
                      checklist: updatedChecklist,
                      estadoExpediente: newEstadoExpediente,
                      fechaActualizacion: new Date().toISOString()
                    };
                  }));
                  setAiAnalysisSummary(summaryText);
                }}
                onToast={onToast}
                onFilterMissingInRed={() => setChecklistStatusFilter('rojos')}
                onOpenRequerimiento={() => setIsRequerimientoModalOpen(true)}
                onWorkersUpdate={workers => handleMergeCaeWorkers(activeSubcontrata.id, workers)}
              />

              {/* Checklist Legal Controls & Items */}
              <div className="bg-white dark:bg-slate-900 rounded-xl shadow-xs border border-slate-200 dark:border-slate-800 p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <FileCheck className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" />
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                          Checklist Reglamentario Obligatorio
                        </h3>
                        <button
                          type="button"
                          onClick={() => setIsConfigModalOpen(true)}
                          className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800 transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
                          title="Definir o editar los documentos obligatorios del checklist legal (Seguro RC, TC1, Certificados de estar al corriente...)"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>Configurar Requisitos</span>
                        </button>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {activeSubcontrata.checklist.filter(i => i.obligatorio && i.estado !== 'no_aplica').length} requisitos obligatorios para acceso a obra conforme a la Ley 32/2006 y RD 1627/1997.
                      </p>
                    </div>
                  </div>

                  {/* Filters by Category */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={() => setChecklistCategoryFilter('todos')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                        checklistCategoryFilter === 'todos'
                          ? 'bg-slate-800 dark:bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      Todos ({activeSubcontrata.checklist.length})
                    </button>
                    <button
                      onClick={() => setChecklistCategoryFilter('empresa')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                        checklistCategoryFilter === 'empresa'
                          ? 'bg-slate-800 dark:bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      1. Empresa ({activeSubcontrata.checklist.filter(i => i.categoria === 'empresa').length})
                    </button>
                    <button
                      onClick={() => setChecklistCategoryFilter('trabajadores')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                        checklistCategoryFilter === 'trabajadores'
                          ? 'bg-slate-800 dark:bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      2. Personal ({activeSubcontrata.checklist.filter(i => i.categoria === 'trabajadores').length})
                    </button>
                    <button
                      onClick={() => setChecklistCategoryFilter('maquinaria')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                        checklistCategoryFilter === 'maquinaria'
                          ? 'bg-slate-800 dark:bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      3. Maquinaria ({activeSubcontrata.checklist.filter(i => i.categoria === 'maquinaria').length})
                    </button>

                    <span className="text-slate-300 dark:text-slate-700 mx-1">|</span>

                    <button
                      onClick={() => setChecklistStatusFilter(checklistStatusFilter === 'rojos' ? 'todos' : 'rojos')}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors flex items-center gap-1 ${
                        checklistStatusFilter === 'rojos'
                          ? 'bg-rose-700 text-white'
                          : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 border border-rose-200 dark:border-rose-800'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                      Ver Faltantes en Rojo
                    </button>
                  </div>
                </div>

                {/* Checklist items listing */}
                <div className="space-y-3">
                  {activeSubcontrata.checklist
                    .filter(item => {
                      if (checklistCategoryFilter !== 'todos' && item.categoria !== checklistCategoryFilter) return false;
                      if (checklistStatusFilter === 'rojos') {
                        return item.estado === 'pendiente' || item.estado === 'caducado' || item.estado === 'incompleto';
                      }
                      if (checklistStatusFilter === 'entregados') {
                        return item.estado === 'entregado';
                      }
                      return true;
                    })
                    .map((item, index) => {
                      const isDelivered = item.estado === 'entregado';
                      const isMissing = item.estado === 'pendiente';
                      const isExpiredOrDeficient = item.estado === 'caducado' || item.estado === 'incompleto';
                      const isNotApplicable = item.estado === 'no_aplica';

                      return (
                        <div
                          key={`doc_item_${item.id}_${index}`}
                          id={`doc-item-${item.id}`}
                          className={`p-4 rounded-xl border transition-all ${
                            isMissing
                              ? 'border-2 border-l-4 border-l-rose-600 bg-rose-50/70 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800/80 ring-1 ring-rose-300 dark:ring-rose-800/60 shadow-2xs'
                              : isExpiredOrDeficient
                              ? 'border-2 border-l-4 border-l-amber-500 bg-amber-50/70 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800/80 ring-1 ring-amber-300 dark:ring-amber-800/60 shadow-2xs'
                              : isDelivered
                              ? 'border border-l-4 border-l-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/80'
                              : 'bg-slate-50/60 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 opacity-60'
                          }`}
                        >
                          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                                  #{index + 1}
                                </span>
                                <h4 className={`text-sm font-bold ${isMissing ? 'text-rose-950 dark:text-rose-200 font-black' : isExpiredOrDeficient ? 'text-amber-950 dark:text-amber-200 font-black' : 'text-slate-900 dark:text-slate-100'}`}>
                                  {item.nombre}
                                </h4>
                                {isMissing && (
                                  <span className="px-2 py-0.5 text-[10px] font-extrabold bg-rose-600 text-white rounded-md tracking-wider flex items-center gap-1 shadow-2xs">
                                    <X className="w-3 h-3" />
                                    FALTANTE (EN ROJO)
                                  </span>
                                )}
                                {isExpiredOrDeficient && (
                                  <span className="px-2 py-0.5 text-[10px] font-extrabold bg-amber-600 text-white rounded-md tracking-wider flex items-center gap-1 shadow-2xs">
                                    <AlertTriangle className="w-3 h-3" />
                                    CADUCADO / DEFICIENTE
                                  </span>
                                )}
                                {isDelivered && (
                                  <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 rounded-md flex items-center gap-1 border border-emerald-200 dark:border-emerald-800">
                                    <Check className="w-3 h-3 text-emerald-700 dark:text-emerald-400" />
                                    CONFORME
                                  </span>
                                )}
                                {item.obligatorio ? (
                                  <span className="px-2 py-0.5 text-[10px] font-bold bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 rounded-md border border-rose-200 dark:border-rose-800">
                                    OBLIGATORIO LEY
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-md border border-slate-200 dark:border-slate-700">
                                    SI APLICA
                                  </span>
                                )}
                                {item.detectadoPorIA && (
                                  <span className="px-2 py-0.5 text-[10px] font-bold bg-indigo-100 dark:bg-indigo-950/80 text-indigo-800 dark:text-indigo-300 rounded-md flex items-center gap-1 border border-indigo-200 dark:border-indigo-800">
                                    <Sparkles className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                                    Verificado
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {item.descripcion}
                              </p>
                              <p className="text-[11px] text-slate-400 dark:text-slate-500 font-mono">
                                ⚖️ {item.normativa}
                              </p>
                            </div>

                            {item.id === 'libro_subcontratacion' && (
                              <div className="flex flex-col gap-1.5 shrink-0 min-w-[190px]">
                                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                  Estado del Libro
                                </label>
                                <select
                                  value={activeSubcontrata.libroSubcontratacionEstado || (isDelivered ? 'registrado' : 'no_registrado')}
                                  onChange={e => handleLibroSubcontratacionStatus(activeSubcontrata.id, e.target.value as 'registrado' | 'no_registrado')}
                                  className={`px-3 py-2 text-xs font-bold rounded-lg border cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-blue-500 ${
                                    (activeSubcontrata.libroSubcontratacionEstado || (isDelivered ? 'registrado' : 'no_registrado')) === 'registrado'
                                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                                      : 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800'
                                  }`}
                                  aria-label="Estado del Libro de Subcontratación"
                                >
                                  <option value="registrado">Registrado</option>
                                  <option value="no_registrado">No registrado</option>
                                </select>
                              </div>
                            )}

                            {/* Status Selector Buttons */}
                            {item.id !== 'libro_subcontratacion' && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleToggleStatus(activeSubcontrata.id, item.id, 'entregado')}
                                className={`px-2.5 py-1.5 text-xs font-bold rounded-lg border transition-all flex items-center gap-1 cursor-pointer ${
                                  isDelivered
                                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                    : 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
                                }`}
                                title="Marcar como entregado y conforme"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Entregado
                              </button>

                              <button
                                type="button"
                                onClick={() => handleToggleStatus(activeSubcontrata.id, item.id, 'pendiente')}
                                className={`px-2.5 py-1.5 text-xs font-bold rounded-lg border transition-all flex items-center gap-1 cursor-pointer ${
                                  isMissing
                                    ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                                    : 'bg-white dark:bg-slate-800 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/50'
                                }`}
                                title="Marcar como pendiente / falta entregar"
                              >
                                <X className="w-3.5 h-3.5" />
                                Pendiente
                              </button>

                              <button
                                type="button"
                                onClick={() => handleToggleStatus(activeSubcontrata.id, item.id, 'caducado')}
                                className={`px-2.5 py-1.5 text-xs font-bold rounded-lg border transition-all flex items-center gap-1 cursor-pointer ${
                                  isExpiredOrDeficient
                                    ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                                    : 'bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/50'
                                }`}
                                title="Marcar como caducado o incompleto"
                              >
                                <AlertTriangle className="w-3.5 h-3.5" />
                                Caducado / Incidencia
                              </button>

                              <button
                                type="button"
                                onClick={() => handleToggleStatus(activeSubcontrata.id, item.id, 'no_aplica')}
                                className={`px-2 py-1.5 text-xs font-medium rounded-lg border transition-all cursor-pointer ${
                                  isNotApplicable
                                    ? 'bg-slate-700 dark:bg-slate-600 text-white border-slate-700 dark:border-slate-600'
                                    : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-750'
                                }`}
                                title="No aplica a los trabajos de esta subcontrata"
                              >
                                N/A
                              </button>
                            </div>
                            )}
                          </div>

                          {/* Editable fields: dates and observations */}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3 pt-3 border-t border-slate-200/60 dark:border-slate-800 text-xs">
                            <div>
                              <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
                                Fecha Entrega / Emisión:
                              </label>
                              <input
                                type="date"
                                value={item.fechaEntrega || ''}
                                onChange={e => handleUpdateChecklistItem(activeSubcontrata.id, item.id, { fechaEntrega: e.target.value })}
                                className="w-full px-2.5 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-1 focus:ring-blue-500 focus:outline-hidden"
                              />
                            </div>
                            <div>
                              <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
                                Fecha Caducidad / Vencimiento:
                              </label>
                              <input
                                type="date"
                                value={item.fechaCaducidad || ''}
                                onChange={e => handleUpdateChecklistItem(activeSubcontrata.id, item.id, { fechaCaducidad: e.target.value })}
                                className="w-full px-2.5 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-1 focus:ring-blue-500 focus:outline-hidden"
                              />
                            </div>
                            <div>
                              <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
                                Observaciones Técnicas / Incidencias:
                              </label>
                              <input
                                type="text"
                                placeholder="Ej: Válido hasta fin de mes, falta firma..."
                                value={item.observaciones || ''}
                                onChange={e => handleUpdateChecklistItem(activeSubcontrata.id, item.id, { observaciones: e.target.value })}
                                className="w-full px-2.5 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-1 focus:ring-blue-500 focus:outline-hidden"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-12 text-center">
              <HardHat className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
                Seleccione una subcontrata del listado
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mt-1">
                Elija una subcontrata en el panel lateral para revisar su checklist legal, cargar y analizar documentación o generar el informe de estado de la subcontrata.
              </p>
            </div>
          )}
        </div>
      </div>

      {editingCaeWorker && (
        <ModalPortal label="SubcontratasSection"><div className="fixed inset-0 z-[145] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <div className="w-full max-w-3xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white">
                  {editingCaeWorker.isNew ? 'Añadir trabajador de la empresa' : 'Editar trabajador de la empresa'}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Datos del trabajador y situación individual de acceso a obra.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCaeWorker(null)}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5 max-h-[75dvh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Nombre y apellidos *</label>
                  <input
                    type="text"
                    value={editingCaeWorker.worker.nombreApellidos}
                    onChange={event =>
                      setEditingCaeWorker(current =>
                        current ? { ...current, worker: { ...current.worker, nombreApellidos: event.target.value } } : current
                      )
                    }
                    className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">DNI / NIE *</label>
                  <input
                    type="text"
                    value={editingCaeWorker.worker.dni}
                    onChange={event =>
                      setEditingCaeWorker(current =>
                        current ? { ...current, worker: { ...current.worker, dni: event.target.value.toUpperCase() } } : current
                      )
                    }
                    className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Puesto de trabajo *</label>
                  <input
                    type="text"
                    value={editingCaeWorker.worker.puestoTrabajo}
                    onChange={event =>
                      setEditingCaeWorker(current =>
                        current ? { ...current, worker: { ...current.worker, puestoTrabajo: event.target.value } } : current
                      )
                    }
                    className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Teléfono</label>
                  <input
                    type="tel"
                    value={editingCaeWorker.worker.telefono || ''}
                    onChange={event =>
                      setEditingCaeWorker(current =>
                        current ? { ...current, worker: { ...current.worker, telefono: event.target.value } } : current
                      )
                    }
                    className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Nº Seguridad Social</label>
                  <input
                    type="text"
                    value={editingCaeWorker.worker.numeroSeguridadSocial || ''}
                    onChange={event =>
                      setEditingCaeWorker(current =>
                        current
                          ? { ...current, worker: { ...current.worker, numeroSeguridadSocial: event.target.value } }
                          : current
                      )
                    }
                    className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Alta / inicio en obra</label>
                  <input
                    type="date"
                    value={editingCaeWorker.worker.fechaAltaObra || ''}
                    onChange={event =>
                      setEditingCaeWorker(current =>
                        current ? { ...current, worker: { ...current.worker, fechaAltaObra: event.target.value } } : current
                      )
                    }
                    className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Baja / fin en obra</label>
                  <input
                    type="date"
                    value={editingCaeWorker.worker.fechaBajaObra || ''}
                    onChange={event =>
                      setEditingCaeWorker(current =>
                        current ? { ...current, worker: { ...current.worker, fechaBajaObra: event.target.value } } : current
                      )
                    }
                    className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-500 mb-2">
                  Autorización para entrar en obra
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setEditingCaeWorker(current =>
                        current
                          ? {
                              ...current,
                              worker: {
                                ...current.worker,
                                estadoAcceso: 'autorizado',
                                motivosNoAutorizado: [],
                                accesoModificadoManualmente: true,
                              },
                            }
                          : current
                      )
                    }
                    className={`min-h-12 rounded-xl border text-xs font-black inline-flex items-center justify-center gap-2 ${
                      editingCaeWorker.worker.estadoAcceso === 'autorizado'
                        ? 'bg-emerald-600 border-emerald-700 text-white'
                        : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    AUTORIZADO
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingCaeWorker(current =>
                        current
                          ? {
                              ...current,
                              worker: {
                                ...current.worker,
                                estadoAcceso: 'no_autorizado',
                                accesoModificadoManualmente: true,
                              },
                            }
                          : current
                      )
                    }
                    className={`min-h-12 rounded-xl border text-xs font-black inline-flex items-center justify-center gap-2 ${
                      editingCaeWorker.worker.estadoAcceso === 'no_autorizado'
                        ? 'bg-rose-600 border-rose-700 text-white'
                        : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <XCircle className="w-4 h-4" />
                    NO AUTORIZADO
                  </button>
                </div>
              </div>

              {editingCaeWorker.worker.estadoAcceso === 'no_autorizado' && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Motivo de no autorización
                  </label>
                  <textarea
                    rows={3}
                    value={(editingCaeWorker.worker.motivosNoAutorizado || []).join('\n')}
                    onChange={event =>
                      setEditingCaeWorker(current =>
                        current
                          ? {
                              ...current,
                              worker: {
                                ...current.worker,
                                motivosNoAutorizado: event.target.value
                                  .split('\n')
                                  .map(value => value.trim())
                                  .filter(Boolean),
                              },
                            }
                          : current
                      )
                    }
                    placeholder="Una incidencia por línea…"
                    className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Observaciones</label>
                <textarea
                  rows={3}
                  value={editingCaeWorker.worker.observaciones || ''}
                  onChange={event =>
                    setEditingCaeWorker(current =>
                      current ? { ...current, worker: { ...current.worker, observaciones: event.target.value } } : current
                    )
                  }
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                />
              </div>

              {editingCaeWorker.worker.documentosAcreditados?.length > 0 && (
                <div>
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    Documentación acreditada por el análisis
                  </p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {editingCaeWorker.worker.documentosAcreditados.map(documento => (
                      <span
                        key={documento}
                        className="px-2 py-1 rounded-md text-[10px] bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                      >
                        {formatCaePersonDocument(documento)}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingCaeWorker(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveCaeWorker}
                className="ui-button-primary inline-flex items-center gap-2"
              >
                <Save className="w-4 h-4" />
                Guardar trabajador
              </button>
            </div>
          </div>
        </div></ModalPortal>
      )}

      {/* Modal: Nueva Subcontrata */}
      {isNewModalOpen && (
        <ModalPortal label="SubcontratasSection"><div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl max-w-xl w-full p-6 space-y-5 my-8 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 rounded-lg">
                  <HardHat className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Nueva Subcontrata de Obra
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Registro de empresa para control documental y CAE
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsNewModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubcontrata} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Razón Social de la Empresa Subcontratista *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Construcciones y Excavaciones García S.L."
                    value={newForm.nombreEmpresa}
                    onChange={e => setNewForm({ ...newForm, nombreEmpresa: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    CIF / NIF de la Empresa *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: B11234567"
                    value={newForm.cif}
                    onChange={e => setNewForm({ ...newForm, cif: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Obra de Destino *
                  </label>
                  <select
                    value={newForm.obra}
                    onChange={e => setNewForm({ ...newForm, obra: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-hidden bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {allObrasList.map(o => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Gremio o Actividad a Desarrollar
                  </label>
                  <input
                    type="text"
                    placeholder="Ej: Albañilería, Cerrajería, Pintura..."
                    value={newForm.actividadGremio}
                    onChange={e => setNewForm({ ...newForm, actividadGremio: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Supervisor / Técnico Responsable
                  </label>
                  <input
                    type="text"
                    placeholder="Nombre y apellidos de la cuenta"
                    value={supervisorName}
                    readOnly
                    aria-readonly="true"
                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Persona de Contacto
                  </label>
                  <input
                    type="text"
                    placeholder="Ej: Juan Pérez"
                    value={newForm.personaContacto}
                    onChange={e => setNewForm({ ...newForm, personaContacto: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Teléfono de Contacto
                  </label>
                  <input
                    type="tel"
                    placeholder="Ej: 600 123 456"
                    value={newForm.telefono}
                    onChange={e => setNewForm({ ...newForm, telefono: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Fecha Prevista de Inicio
                  </label>
                  <input
                    type="date"
                    value={newForm.fechaInicioPrevista}
                    onChange={e => setNewForm({ ...newForm, fechaInicioPrevista: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Nº Operarios Previstos
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={newForm.numeroTrabajadoresPrevistos}
                    onChange={e => setNewForm({ ...newForm, numeroTrabajadoresPrevistos: parseInt(e.target.value, 10) || 1 })}
                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsNewModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold bg-blue-700 hover:bg-blue-800 text-white rounded-lg shadow-xs transition-colors cursor-pointer"
                >
                  Crear Subcontrata y Generar Checklist
                </button>
              </div>
            </form>
          </div>
        </div></ModalPortal>
      )}

      {/* Modal: Requerimiento Formal Automático */}
      {isRequerimientoModalOpen && activeSubcontrata && (
        <ModalPortal label="SubcontratasSection"><div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl max-w-2xl w-full p-6 space-y-5 my-8 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 rounded-lg">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Requerimiento Formal de Subsanación Documental
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Texto oficial generado automáticamente con la relación de documentación pendiente o caducada
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsRequerimientoModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative">
              <textarea
                readOnly
                rows={14}
                value={generateRequerimientoText(
                  activeSubcontrata,
                  activeSubcontrata.obra,
                  supervisorName || 'Supervisor Responsable'
                )}
                className="w-full p-4 font-mono text-xs text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl leading-relaxed focus:outline-hidden select-all"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                💡 Puede copiar el texto para remitirlo por correo electrónico o WhatsApp a la subcontrata.
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopyRequerimiento}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-700 hover:bg-blue-800 text-white rounded-lg shadow-xs transition-colors cursor-pointer"
                >
                  <Copy className="w-4 h-4" />
                  Copiar al Portapapeles
                </button>
                <button
                  onClick={() => setIsRequerimientoModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div></ModalPortal>
      )}

      {/* Modal: Configuración del Checklist Legal de Subcontratas */}
      <ChecklistConfigModal
        isOpen={isConfigModalOpen}
        onClose={() => setIsConfigModalOpen(false)}
        currentTemplate={activeSubcontrata ? activeSubcontrata.checklist : checklistTemplate}
        activeSubcontrataName={activeSubcontrata?.nombreEmpresa}
        totalSubcontratasCount={subcontratistas.length}
        onSaveTemplate={handleSaveChecklistTemplate}
        onToast={onToast}
      />

      {/* Modal: Gestión del Catálogo de Obras */}
      {isManageObrasModalOpen && (
        <ModalPortal label="SubcontratasSection"><div 
          id="modal-gestionar-obras"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full p-6 shadow-xl border border-slate-200 dark:border-slate-800 space-y-5 animate-in fade-in zoom-in duration-200">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 rounded-xl">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    Gestión de Obras PROFEA
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Añada nuevas obras, edite nombres o elimine obras del catálogo provincial.
                  </p>
                </div>
              </div>
              <button
                id="btn-close-gestionar-obras"
                onClick={() => setIsManageObrasModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Formulario para añadir nueva obra con Recurso Preventivo */}
            <form 
              onSubmit={(e) => {
                e.preventDefault();
                handleAddNewObra();
              }}
              className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Añadir Nueva Obra al Catálogo
                  {program&&<select required value={newProgramYear} aria-label="Anualidad PROFEA de la obra" onChange={e=>setNewProgramYear(e.target.value)} className="block rounded-lg border p-2 dark:bg-slate-900">
                    <option value="">Anualidad PROFEA</option>
                    {program.data.years.filter(y=>!program.data.closed.includes(y)).map(y=><option key={y}>{y}</option>)}
                  </select>}
                </label>
                <span className="text-[11px] text-blue-700 dark:text-blue-400 font-medium">
                  Incluye Recurso Preventivo para el Reporte Técnico PDF
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-5">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Nombre de la Obra *
                  </label>
                  <input
                    id="input-nueva-obra-gestion"
                    type="text"
                    required
                    value={newObraInput}
                    onChange={(e) => setNewObraInput(e.target.value)}
                    placeholder="Ej: Obra PFEA Jerez de la Frontera"
                    className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-850 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-hidden focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div className="md:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Recurso Preventivo (Encargado) *
                  </label>
                  <input
                    id="input-nuevo-recurso-obra"
                    type="text"
                    required
                    value={newObraRecurso}
                    onChange={(e) => setNewObraRecurso(e.target.value)}
                    placeholder="Ej: Manuel Pérez Gómez"
                    className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-850 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-hidden focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Categoría del Puesto
                  </label>
                  <select
                    id="select-nueva-categoria-obra"
                    value={newObraCategoria}
                    onChange={(e) => setNewObraCategoria(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-850 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="Encargado de Obra">Encargado de Obra</option>
                    <option value="Capataz de Obra">Capataz de Obra</option>
                    <option value="Técnico Básico PRL (60h)">Técnico Básico PRL (60h)</option>
                    <option value="Oficial 1ª / Recurso Preventivo">Oficial 1ª / Recurso Preventivo</option>
                    <option value="Jefe de Obra">Jefe de Obra</option>
                    <option value="Personal Designado PRL">Personal Designado PRL</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  id="btn-confirmar-anadir-obra"
                  type="submit"
                  className="flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Añadir Obra y Recurso</span>
                </button>
              </div>
            </form>

            {/* Listado de Obras registradas */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">
                <span>Obras Registradas ({allObrasList.length})</span>
                <span>Acciones</span>
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
                {allObrasList.map((obra) => {
                  const subsCount = subcontratistas.filter(s => s.obra === obra).length;
                  const stat = obrasComplianceStats.find(o => o.obra === obra);
                  const pct = stat ? stat.porcentaje : 0;
                  const recursoInfo = obrasRecursos[obra];
                  return (
                    <div 
                      key={obra}
                      className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <Building2 className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                          <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate" title={obra}>
                            {obra}
                          </span>
                          <span className={`px-2 py-0.5 text-[10px] font-extrabold rounded-full border ${
                            pct === 100
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                              : pct >= 50
                              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                              : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                          }`}>
                            {pct}% legal
                          </span>
                        </div>

                        {/* Recurso Preventivo y Subcontratas Info */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 ml-6 text-xs">
                          <span className="text-slate-500 dark:text-slate-400">
                            {subsCount} {subsCount === 1 ? 'subcontrata' : 'subcontratas'}
                          </span>
                          {recursoInfo?.recursoPreventivoNombre ? (
                            <span className="flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                              <UserCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                              <span className="text-slate-900 dark:text-slate-100">{recursoInfo.recursoPreventivoNombre}</span>
                              <span className="text-slate-400 dark:text-slate-500">·</span>
                              <span className="px-1.5 py-0.5 text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded font-medium">
                                {recursoInfo.recursoPreventivoCategoria || 'Encargado de Obra'}
                              </span>
                            </span>
                          ) : (
                            <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400 text-[11px]">
                              <AlertCircle className="w-3 h-3 shrink-0" />
                              <span>Sin recurso preventivo asignado</span>
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setIsManageObrasModalOpen(false);
                            handleExportConsolidatedPDF(obra);
                          }}
                          className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/70 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg transition-colors cursor-pointer"
                          title={`Descargar reporte técnico PDF de ${obra}`}
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Reporte</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEditObra(obra)}
                          className="p-2 text-slate-600 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-lg transition-colors cursor-pointer"
                          title={`Editar obra y recurso preventivo de "${obra}"`}
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenDeleteObra(obra)}
                          className="p-2 text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors cursor-pointer"
                          title={`Eliminar obra "${obra}"`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsManageObrasModalOpen(false)}
                className="px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div></ModalPortal>
      )}

      {/* Modal: Editar Nombre de Obra y Recurso Preventivo */}
      {editingObraState && (
        <ModalPortal label="SubcontratasSection"><div 
          id="modal-editar-obra"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200 dark:border-slate-800 space-y-4 animate-in fade-in zoom-in duration-200">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 rounded-lg">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Editar Obra y Recurso Preventivo
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Configuración de firmas y responsables para el Reporte Técnico PDF.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingObraState(null)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded-md cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditObra} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
                  Nombre de la Obra *
                </label>
                <input
                  id="input-editar-nombre-obra"
                  type="text"
                  required
                  value={editingObraState.newName}
                  onChange={(e) => setEditingObraState({ ...editingObraState, newName: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-blue-600"
                />
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  ℹ️ El nuevo nombre se sincronizará automáticamente en el catálogo y en todas las subcontratas asociadas.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
                  Nombre y Apellidos del Recurso Preventivo *
                </label>
                <input
                  id="input-editar-recurso-obra"
                  type="text"
                  required
                  placeholder="Ej: Manuel Pérez Gómez"
                  value={editingObraState.recurso}
                  onChange={(e) => setEditingObraState({ ...editingObraState, recurso: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
                  Categoría del Puesto de Trabajo
                </label>
                <select
                  id="select-editar-categoria-obra"
                  value={editingObraState.categoria}
                  onChange={(e) => setEditingObraState({ ...editingObraState, categoria: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-blue-600"
                >
                  <option value="Encargado de Obra">Encargado de Obra</option>
                  <option value="Capataz de Obra">Capataz de Obra</option>
                  <option value="Técnico Básico PRL (60h)">Técnico Básico PRL (60h)</option>
                  <option value="Oficial 1ª / Recurso Preventivo">Oficial 1ª / Recurso Preventivo</option>
                  <option value="Jefe de Obra">Jefe de Obra</option>
                  <option value="Personal Designado PRL">Personal Designado PRL</option>
                </select>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                  ℹ️ Figura en la casilla de firma "RECURSO PREVENTIVO DE LA OBRA" del Reporte Técnico PDF.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingObraState(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  id="btn-guardar-edicion-obra"
                  type="submit"
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-700 hover:bg-blue-800 text-white rounded-lg shadow-xs transition-colors cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Guardar Cambios</span>
                </button>
              </div>
            </form>
          </div>
        </div></ModalPortal>
      )}

      {/* Modal: Confirmación de Eliminación de Obra */}
      {deletingObraState && (
        <ModalPortal label="SubcontratasSection"><div 
          id="modal-eliminar-obra"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200 dark:border-slate-800 space-y-4 animate-in fade-in zoom-in duration-200">
            <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="p-2.5 bg-rose-50 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 rounded-xl">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  ¿Eliminar Obra "{deletingObraState.obraName}"?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Esta acción retirará la obra del catálogo provincial de subcontratas.
                </p>
              </div>
            </div>

            {deletingObraState.subcontratasCount > 0 ? (
              <div className="space-y-4">
                <div className="p-3.5 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 rounded-xl text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                  <p className="font-bold mb-1">
                    ⚠️ Esta obra cuenta actualmente con {deletingObraState.subcontratasCount} {deletingObraState.subcontratasCount === 1 ? 'subcontrata registrada' : 'subcontratas registradas'}.
                  </p>
                  <p>
                    Para evitar pérdidas involuntarias de expedientes, seleccione cómo desea proceder:
                  </p>
                </div>

                <div className="space-y-2.5">
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800 transition-colors">
                    <input
                      type="radio"
                      name="delete-action"
                      checked={deletingObraState.action === 'reassign'}
                      onChange={() => setDeletingObraState({ ...deletingObraState, action: 'reassign' })}
                      className="mt-0.5 text-blue-600 focus:ring-blue-500"
                    />
                    <div className="space-y-1.5 flex-1">
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100 block">
                        Reasignar subcontratas a otra obra existente
                      </span>
                      {deletingObraState.action === 'reassign' && (
                        <select
                          id="select-obra-reasignar"
                          value={deletingObraState.targetObra}
                          onChange={(e) => setDeletingObraState({ ...deletingObraState, targetObra: e.target.value })}
                          className="w-full text-xs p-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-blue-600 focus:outline-hidden"
                        >
                          {allObrasList
                            .filter(o => o !== deletingObraState.obraName)
                            .map(o => (
                              <option key={o} value={o}>{o}</option>
                            ))}
                        </select>
                      )}
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50/40 dark:bg-rose-950/30 cursor-pointer hover:bg-rose-50/70 dark:hover:bg-rose-950/50 transition-colors">
                    <input
                      type="radio"
                      name="delete-action"
                      checked={deletingObraState.action === 'delete_all'}
                      onChange={() => setDeletingObraState({ ...deletingObraState, action: 'delete_all' })}
                      className="mt-0.5 text-rose-600 focus:ring-rose-500"
                    />
                    <div>
                      <span className="text-xs font-bold text-rose-900 dark:text-rose-200 block">
                        Eliminar la obra y dar de baja sus {deletingObraState.subcontratasCount} subcontratas
                      </span>
                      <span className="text-[11px] text-rose-700 dark:text-rose-300">
                        Se borrarán los checklists y registros de expedientes de esta obra.
                      </span>
                    </div>
                  </label>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Esta obra no tiene subcontratas vinculadas. Puede eliminarse de forma segura sin afectar a ningún expediente.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDeletingObraState(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                id="btn-confirmar-eliminar-obra"
                type="button"
                onClick={handleConfirmDeleteObra}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded-lg shadow-xs transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Confirmar Eliminación</span>
              </button>
            </div>
          </div>
        </div></ModalPortal>
      )}

      {/* Modal: Firmas y Datos Predeterminados del Reporte Técnico PDF */}
      {isFirmasModalOpen && (
        <ModalPortal label="SubcontratasSection"><div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200 my-auto">
            {/* Header */}
            <div className="p-6 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-400 rounded-xl">
                  <FileSignature className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    Firmas y Datos Predeterminados del Reporte Técnico PDF
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Configure únicamente las firmas que deban aparecer. Deje cualquier casilla de firma en blanco para omitirla del PDF.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsFirmasModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 overflow-y-auto space-y-6">
              <form
                id="form-firmas-reporte"
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveSubcontrataSettings({ reporteConfig }).then(() => onToast('Configuración de firmas del Reporte Técnico guardada correctamente.', 'success')).catch(error => { reportOperationalError("components/SubcontratasSection.tsx:3023", error); onToast('No se pudo guardar la configuración del Reporte Técnico.', 'error'); });
                  setIsFirmasModalOpen(false);
                }}
                className="grid grid-cols-1 md:grid-cols-2 gap-4"
              >
                {/* Nombre y Apellidos del Técnico de Obra */}
                <div className="p-4 rounded-xl border-2 border-blue-300 dark:border-blue-700 bg-blue-50/30 dark:bg-blue-950/20 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-bold text-blue-950 dark:text-blue-200 uppercase tracking-wider">
                    <UserCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Nombre y Apellidos del Técnico de Obra
                  </label>
                  <input
                    type="text"
                    value={reporteConfig.tecnicoNombre}
                    onChange={(e) => setReporteConfig({ ...reporteConfig, tecnicoNombre: e.target.value })}
                    placeholder="Ej: David Hinojo García"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-bold text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-medium">
                    Si queda en blanco, la firma <strong>"Por el Técnico"</strong> no aparecerá en el PDF.
                  </p>
                </div>

                {/* Coordinador de Seguridad y Salud */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    Coordinador de Seguridad y Salud (CSS)
                  </label>
                  <input
                    type="text"
                    value={reporteConfig.coordinadorNombre}
                    onChange={(e) => setReporteConfig({ ...reporteConfig, coordinadorNombre: e.target.value })}
                    placeholder="Ej: David Hinojo García"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-medium">
                    Si queda en blanco, no se mostrará ninguna firma de Coordinación de Seguridad y Salud.
                  </p>
                </div>

                {/* Empresa de Coordinación */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    <Building2 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    Empresa o Entidad de Coordinación
                  </label>
                  <input
                    type="text"
                    value={reporteConfig.empresaCoordinacion}
                    onChange={(e) => setReporteConfig({ ...reporteConfig, empresaCoordinacion: e.target.value })}
                    placeholder="Ej: Área de Cooperación - Excma. Diputación Provincial de Cádiz"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-medium">
                    Dato informativo opcional de coordinación. No sustituye al nombre del firmante ni crea una firma por sí mismo.
                  </p>
                </div>

                {/* Supervisor de obra */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    <Briefcase className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    Supervisor de obra
                  </label>
                  <input
                    type="text"
                    value={supervisorName}
                    readOnly
                    aria-readonly="true"
                    placeholder="Nombre y apellidos de la cuenta"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-medium">
                    Se asigna automáticamente desde el nombre y apellidos de la cuenta activa.
                  </p>
                </div>
              </form>

              {/* Live Signature Preview */}
              <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider flex items-center gap-2">
                    <Eye className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Vista Previa de Firmas del Reporte Técnico PDF
                  </h3>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                    {[supervisorName, reporteConfig.tecnicoNombre, reporteConfig.coordinadorNombre].filter(value => value?.trim()).length} firmas configuradas
                  </span>
                </div>

                {[supervisorName, reporteConfig.tecnicoNombre, reporteConfig.coordinadorNombre].some(value => value?.trim()) ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 bg-slate-100/70 dark:bg-slate-950/50 p-4 rounded-xl border border-slate-200/80 dark:border-slate-800">
                    {supervisorName?.trim() && (
                      <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg overflow-hidden flex flex-col justify-between shadow-2xs">
                        <div className="bg-[#00548e] text-white text-[10px] font-extrabold px-2 py-1 text-center tracking-wider uppercase">SUPERVISOR DE OBRA</div>
                        <div className="h-14 flex items-center justify-center text-slate-300 dark:text-slate-600 text-xs italic">[Espacio para Firma]</div>
                        <div className="p-2 border-t border-slate-100 dark:border-slate-800 text-center bg-slate-50/50 dark:bg-slate-800/30">
                          <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200 block truncate">Fdo: {supervisorName}</span>
                        </div>
                      </div>
                    )}
                    {reporteConfig.tecnicoNombre?.trim() && (
                      <div className="bg-white dark:bg-slate-900 border-2 border-blue-500 dark:border-blue-400 rounded-lg overflow-hidden flex flex-col justify-between shadow-xs">
                        <div className="bg-blue-700 text-white text-[10px] font-extrabold px-2 py-1 text-center tracking-wider uppercase flex items-center justify-center gap-1">
                          <UserCheck className="w-3 h-3" /> POR EL TÉCNICO
                        </div>
                        <div className="h-14 flex items-center justify-center text-slate-300 dark:text-slate-600 text-xs italic">[Espacio para Firma]</div>
                        <div className="p-2 border-t border-slate-100 dark:border-slate-800 text-center bg-blue-50/50 dark:bg-blue-950/40">
                          <span className="text-[11px] font-bold text-blue-900 dark:text-blue-200 block truncate">Fdo: {reporteConfig.tecnicoNombre}</span>
                        </div>
                      </div>
                    )}
                    {reporteConfig.coordinadorNombre?.trim() && (
                      <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg overflow-hidden flex flex-col justify-between shadow-2xs">
                        <div className="bg-[#00548e] text-white text-[10px] font-extrabold px-2 py-1 text-center tracking-wider uppercase">COORDINACIÓN SEG. Y SALUD</div>
                        <div className="h-14 flex items-center justify-center text-slate-300 dark:text-slate-600 text-xs italic">[Espacio para Firma]</div>
                        <div className="p-2 border-t border-slate-100 dark:border-slate-800 text-center bg-slate-50/50 dark:bg-slate-800/30">
                          <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200 block truncate">Fdo: {reporteConfig.coordinadorNombre}</span>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400">
                    No se incluirá ninguna firma en el documento exportado. Introduzca un nombre solo en las firmas que necesite.
                  </div>
                )}
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  El Recurso Preventivo forma parte de la documentación CAE, pero no se incluye como firmante del Reporte Técnico.
                </p>
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsFirmasModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                form="form-firmas-reporte"
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-700 hover:bg-blue-800 text-white rounded-lg shadow-xs transition-colors cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>Guardar Configuración</span>
              </button>
            </div>
          </div>
        </div></ModalPortal>
      )}
    </div>
  );
};
