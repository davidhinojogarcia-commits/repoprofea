import {
  getSessionUser,
  queueOfflineRpc,
  queueOfflineStorageRemove,
  queueOfflineStorageUpload,
  supabase,
} from '../lib/supabase';
import { listOfflineOperations, offlineCacheKey, readOfflineCache, writeOfflineCache } from '../lib/offlineStore';
import { loadInventoryZona6Seed } from '../data/inventoryZona6Seed';
import { inventoryIsInUse } from '../lib/inventoryUsage';

export const INVENTORY_DEFAULT_PARK_NAME = 'Parque / nave logística';
export const INVENTORY_DEFAULT_ZONE = 'Zona 1';
export const INVENTORY_BASE_LOCATION = `${INVENTORY_DEFAULT_PARK_NAME} (${INVENTORY_DEFAULT_ZONE})`;
export const INVENTORY_ZONES = Array.from({ length: 9 }, (_, i) => `Zona ${i + 1}`);

export const MACHINE_DOCUMENT_TYPES = [
  'Marcado CE / placa identificativa',
  'Declaración CE de conformidad',
  'Manual de instrucciones',
  'Revisión / comprobación periódica',
  'Certificado de mantenimiento',
  'ITV / inspección reglamentaria',
  'Seguro / póliza',
  'Ficha técnica',
  'Autorización de uso',
  'Otro documento',
] as const;

export type InventoryItem = {
  id: string;
  parkId: string;
  codigo: string;
  categoria: string;
  nombre: string;
  marca?: string | null;
  modelo?: string | null;
  numeroSerie?: string | null;
  matricula?: string | null;
  cantidad: number;
  tipoGestion: 'individual' | 'lote';
  estado: string;
  ubicacionActual: string;
  obraActualId?: string | null;
  responsableActual?: string | null;
  supervisorResponsableId?: string | null;
  supervisorResponsableNombre?: string | null;
  detalles: Record<string, unknown>;
  observaciones?: string | null;
  activo: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export type InventoryMovement = {
  responsableId?: string | null;
  id: string;
  parkId: string;
  itemId: string;
  tipo: string;
  origen: string;
  destino: string;
  obraId?: string | null;
  estadoAnterior?: string | null;
  estadoNuevo?: string | null;
  observaciones?: string | null;
  latitud?: number | null;
  longitud?: number | null;
  fotoPaths: string[];
  fotoUrls?: string[];
  createdBy?: string | null;
  createdByName?: string | null;
  createdAt: string;
};

export type InventoryMaintenance = {
  id: string;
  parkId: string;
  itemId: string;
  tipo: string;
  fecha: string;
  proximaRevision?: string | null;
  proveedor?: string | null;
  mechanicName?: string | null;
  coste?: number | null;
  observaciones?: string | null;
  signedDocumentPaths: string[];
  signedDocumentUrls?: { path: string; url: string }[];
  createdBy?: string | null;
  createdAt: string;
};

export type InventoryDocument = {
  id: string;
  parkId: string;
  itemId: string;
  documentType: string;
  title: string;
  filePath: string;
  fileName: string;
  issueDate?: string | null;
  expiryDate?: string | null;
  notes?: string | null;
  createdAt: string;
  downloadUrl?: string;
};

export type InventoryPark = {
  id: string;
  nombre: string;
  zona: string;
  descripcion?: string | null;
  coordinatorEmail?: string | null;
  createdBy?: string | null;
  isOwned?: boolean;
};

export type InventoryParkShare = {
  participantKey: string;
  userId?: string | null;
  email: string;
  displayName: string;
  status: 'accepted' | 'pending';
  role: string;
  isOwner: boolean;
  acceptedAt?: string | null;
};

export type InventoryParkInvitation = {
  invitationId: string;
  parkId: string;
  parkName: string;
  parkZone: string;
  inviterName: string;
  inviterEmail?: string | null;
  createdAt: string;
};

export type InventoryInvitationCreateResult = {
  invitationId: string;
  email: string;
  displayName: string;
  parkName: string;
  status: 'pending';
};

const parkBaseLocation = (park: Pick<InventoryPark, 'nombre' | 'zona'>) => `${park.nombre} (${park.zona})`;

const mapPark = (row: any, userId?: string): InventoryPark => ({
  id: row.id,
  nombre: row.nombre || INVENTORY_DEFAULT_PARK_NAME,
  zona: row.zona || INVENTORY_DEFAULT_ZONE,
  descripcion: row.descripcion,
  coordinatorEmail: row.coordinator_email,
  createdBy: row.created_by,
  isOwned: userId ? row.created_by === userId : undefined,
});

const mapItem = (row: any): InventoryItem => ({
  id: row.id,
  parkId: row.park_id,
  codigo: row.codigo || '',
  categoria: row.categoria || '',
  nombre: row.nombre || '',
  marca: row.marca,
  modelo: row.modelo,
  numeroSerie: row.numero_serie,
  matricula: row.matricula,
  cantidad: Number(row.cantidad || 1),
  tipoGestion: row.tipo_gestion === 'lote' ? 'lote' : 'individual',
  estado: row.estado || 'Disponible',
  ubicacionActual: row.ubicacion_actual || INVENTORY_BASE_LOCATION,
  obraActualId: row.obra_actual_id,
  responsableActual: row.responsable_actual,
  detalles: row.detalles || {},
  observaciones: row.observaciones,
  activo: row.activo !== false,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const mapMovement = (row: any): InventoryMovement => ({
  responsableId: row.responsable_id || null,
  id: row.id,
  parkId: row.park_id,
  itemId: row.item_id,
  tipo: row.tipo || '',
  origen: row.origen || '',
  destino: row.destino || '',
  obraId: row.obra_id,
  estadoAnterior: row.estado_anterior,
  estadoNuevo: row.estado_nuevo,
  observaciones: row.observaciones,
  latitud: row.latitud == null ? null : Number(row.latitud),
  longitud: row.longitud == null ? null : Number(row.longitud),
  fotoPaths: Array.isArray(row.foto_paths) ? row.foto_paths : [],
  createdBy: row.created_by,
  createdByName: row.created_by_name,
  createdAt: row.created_at,
});

const mapMaintenance = (row: any): InventoryMaintenance => ({
  id: row.id,
  parkId: row.park_id,
  itemId: row.item_id,
  tipo: row.tipo || '',
  fecha: row.fecha || '',
  proximaRevision: row.proxima_revision,
  proveedor: row.proveedor,
  mechanicName: row.mechanic_name,
  coste: row.coste == null ? null : Number(row.coste),
  observaciones: row.observaciones,
  signedDocumentPaths: Array.isArray(row.signed_document_paths) ? row.signed_document_paths : [],
  createdBy: row.created_by,
  createdAt: row.created_at,
});

const mapDocument = (row: any): InventoryDocument => ({
  id: row.id,
  parkId: row.park_id,
  itemId: row.item_id,
  documentType: row.document_type || 'Otro documento',
  title: row.title || row.file_name || 'Documento',
  filePath: row.file_path,
  fileName: row.file_name || 'documento',
  issueDate: row.issue_date,
  expiryDate: row.expiry_date,
  notes: row.notes,
  createdAt: row.created_at,
});

async function currentUserId() {
  const user = await getSessionUser();
  if (!user) throw new Error('Debes iniciar sesión para gestionar el inventario.');
  return user.id;
}

const offlineNow = () => typeof navigator !== 'undefined' && navigator.onLine === false;

async function pendingInventoryOperations(parkId: string) {
  const userId = await currentUserId();
  const operations = await listOfflineOperations(userId);
  return operations.filter(operation => operation.kind === 'rpc' && operation.payload?.meta?.parkId === parkId);
}

const isMissingInventorySharingRpc = (error: any) =>
  error?.code === 'PGRST202' ||
  /could not find the function|does not exist/i.test(String(error?.message || ''));

export async function listInventoryParks(): Promise<InventoryPark[]> {
  const userId = await currentUserId();
  const rows = await supabase.query('inventory_parks', {
    query: 'select=id,nombre,zona,descripcion,coordinator_email,created_by&active=eq.true&order=zona.asc,nombre.asc',
  });
  return (rows || []).map((row: any) => mapPark(row, userId));
}

export async function ensureInventoryReady(): Promise<InventoryPark> {
  const userId = await currentUserId();
  const visible = await listInventoryParks();
  const own = visible.find(p => p.createdBy === userId);
  if (own) {
    // An empty park is intentional. Never restore the old seed on navigation.
    return own;
  }

  const parkId = crypto.randomUUID();
  const created = await supabase.query('inventory_parks', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      id: parkId,
      nombre: INVENTORY_DEFAULT_PARK_NAME,
      zona: INVENTORY_DEFAULT_ZONE,
      descripcion: 'Parque de herramientas y maquinaria del supervisor.',
      created_by: userId,
      active: true,
    },
  });
  const row = created?.[0];
  if (!row?.id) throw new Error('No se pudo crear el parque de inventario.');
  await supabase.query('inventory_park_members', {
    method: 'POST',
    body: { park_id: row.id, user_id: userId, role: 'responsable', active: true, created_by: userId },
  });
  return mapPark(row, userId);
}

export async function updateInventoryPark(parkId: string, data: { nombre: string; zona: string; coordinatorEmail?: string | null }) {
  const userId = await currentUserId();
  const rows = await supabase.query('inventory_parks', {
    method: 'PATCH',
    query: `id=eq.${encodeURIComponent(parkId)}&select=id,nombre,zona,descripcion,coordinator_email,created_by`,
    prefer: 'return=representation',
    body: {
      nombre: data.nombre.trim() || INVENTORY_DEFAULT_PARK_NAME,
      zona: data.zona || INVENTORY_DEFAULT_ZONE,
      coordinator_email: data.coordinatorEmail?.trim().toLowerCase() || null,
      updated_at: new Date().toISOString(),
    },
  });
  return mapPark(rows?.[0], userId);
}

export async function seedInventoryIfEmpty(parkId: string) {
  const countRows = await supabase.query('inventory_items', { query: `select=id&park_id=eq.${encodeURIComponent(parkId)}&limit=1` });
  if (Array.isArray(countRows) && countRows.length) return;
  const parkRows = await supabase.query('inventory_parks', { query: `select=nombre,zona&id=eq.${encodeURIComponent(parkId)}&limit=1` });
  const park = parkRows?.[0];
  if (!park || park.nombre !== 'Nave logística Antonio Ramos' || park.zona !== 'Zona 6') return;
  const userId = await currentUserId();
  const seed = await loadInventoryZona6Seed();
  const baseLocation = `${park.nombre} (${park.zona})`;
  const chunkSize = 40;
  for (let i = 0; i < seed.length; i += chunkSize) {
    const chunk = seed.slice(i, i + chunkSize).map(item => ({
      park_id: parkId,
      codigo: item.codigo,
      categoria: item.categoria,
      nombre: item.nombre,
      marca: item.marca || null,
      modelo: item.modelo || null,
      numero_serie: item.numeroSerie || null,
      matricula: item.matricula || null,
      cantidad: item.cantidad || 1,
      tipo_gestion: item.tipoGestion,
      estado: item.estado || 'Disponible',
      ubicacion_actual: item.ubicacionActual || baseLocation,
      detalles: item.detalles || {},
      observaciones: 'Importado del inventario PROFEA Zona 6 (2025).',
      activo: true,
      created_by: userId,
      updated_by: userId,
    }));
    await supabase.query('inventory_items', { method: 'POST', body: chunk });
  }
}

async function readParkInventoryItems(parkId: string) {
  const rows: any[] = [];
  const size = 500;
  for (let offset = 0; offset <= 100000; offset += size) {
    const page = await supabase.query('inventory_items', {
      query: `select=*&park_id=eq.${encodeURIComponent(parkId)}&order=categoria.asc,nombre.asc,codigo.asc,id.asc&limit=${size}&offset=${offset}`,
    });
    if (!Array.isArray(page)) throw new Error('No se pudo leer el inventario completo.');
    rows.push(...page);
    if (page.length < size) return rows;
  }
  throw new Error('El parque supera el límite seguro de lectura.');
}

export async function listInventoryItems(parkId: string): Promise<InventoryItem[]> {
  const userId=await currentUserId();
  const cacheKey=offlineCacheKey(userId,'inventory-supervisors',parkId);
  const [rows,supervisors]=await Promise.all([
    readParkInventoryItems(parkId),
    offlineNow()?readOfflineCache<any[]>(cacheKey):supabase.rpc('get_inventory_supervisors',{p_park_id:parkId}),
  ]);
  const byItem=new Map<string,{supervisor_id:string;supervisor_name:string}>((supervisors||[]).map((row:any)=>[row.item_id,row]));
  if(!offlineNow())await writeOfflineCache(cacheKey,supervisors||[]).catch(()=>undefined);
  const items:InventoryItem[] = (rows || []).map((row:any)=>({...mapItem(row),supervisorResponsableId:byItem.get(row.id)?.supervisor_id||null,supervisorResponsableNombre:byItem.get(row.id)?.supervisor_name||null}));
  const pending = await pendingInventoryOperations(parkId);
  for (const operation of pending) {
    const meta = operation.payload?.meta || {};
    if (!['inventory_register_movement', 'inventory_register_usage_movement', 'inventory_update_movement'].includes(operation.payload?.name)) continue;
    if (operation.payload?.name === 'inventory_update_movement' && meta.affectsCurrentState !== true) continue;
    const item = items.find(candidate => candidate.id === meta.itemId);
    if (!item) continue;
    if(operation.payload?.name!=='inventory_update_movement'){item.supervisorResponsableId=operation.userId;item.supervisorResponsableNombre=null;}
    if (meta.destino) item.ubicacionActual = meta.destino;
    if (meta.estadoNuevo) item.estado = meta.estadoNuevo;
    if (!inventoryIsInUse(item.estado)) item.responsableActual = null;
    else if (operation.payload?.name === 'inventory_register_usage_movement') item.responsableActual = meta.responsableId || null;
    else if (operation.payload?.name === 'inventory_register_movement') item.responsableActual = operation.userId;
    else if (operation.payload?.name === 'inventory_update_movement') item.responsableActual = meta.responsableId || null;
    item.updatedAt = new Date(operation.createdAt).toISOString();
  }
  return items;
}

export async function saveInventoryItem(parkId: string, item: Partial<InventoryItem> & { nombre: string; categoria: string }, baseLocation?: string) {
  const userId = await currentUserId();
  const id = item.id || crypto.randomUUID();
  const payload = {
    id,
    park_id: parkId,
    codigo: item.codigo || '',
    categoria: item.categoria || 'OTROS',
    nombre: item.nombre,
    marca: item.marca || null,
    modelo: item.modelo || null,
    numero_serie: item.numeroSerie || null,
    matricula: item.matricula || null,
    cantidad: Number(item.cantidad || 1),
    tipo_gestion: item.tipoGestion || 'individual',
    estado: item.estado || 'Disponible',
    ubicacion_actual: item.ubicacionActual || baseLocation || INVENTORY_BASE_LOCATION,
    obra_actual_id: item.obraActualId || null,
    responsable_actual: item.responsableActual || null,
    detalles: item.detalles || {},
    observaciones: item.observaciones || null,
    activo: item.activo !== false,
    updated_by: userId,
  };
  if (item.id) {
    const rows = await supabase.query('inventory_items', { method: 'PATCH', query: `id=eq.${encodeURIComponent(item.id)}&select=*`, prefer: 'return=representation', body: payload });
    return mapItem(rows?.[0] || payload);
  }
  const body = { ...payload, created_by: userId };
  const rows = await supabase.query('inventory_items', { method: 'POST', prefer: 'return=representation', body });
  return mapItem(rows?.[0] || body);
}

export async function softDeleteInventoryItem(itemId: string) {
  const userId = await currentUserId();
  await supabase.query('inventory_items', { method: 'PATCH', query: `id=eq.${encodeURIComponent(itemId)}`, body: { activo: false, estado: 'Baja', updated_by: userId } });
}

// Permanent deletion uses the existing park-scoped DELETE RLS policy (responsable).
// Never queue irreversible mutations or silently treat an empty response as success.
export async function deleteInventoryItems(parkId: string, itemIds: string[], complete = false) {
  const validId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  const ids = [...new Set(itemIds)];
  if (!validId(parkId) || !ids.length || ids.some(id => !validId(id))) throw new Error('Selección de inventario no válida.');
  const userId = await currentUserId();
  if (offlineNow()) throw new Error('La eliminación definitiva requiere conexión.');
  // A queued creation or movement must not resurrect or modify a deleted item.
  if ((await listOfflineOperations(userId)).length) throw new Error('Sincroniza primero los cambios pendientes antes de eliminar equipos.');
  const parkFilter = 'park_id=eq.' + encodeURIComponent(parkId);
  const liveIds: string[] = [];
  if (complete) {
    for (let offset=0; offset<=100000; offset+=500) {
      const page = await supabase.query('inventory_items', {
        query: parkFilter+'&select=id&order=id.asc&limit=500&offset='+offset, networkOnly:true,
      });
      if (!Array.isArray(page)) throw new Error('No se pudo verificar el inventario actual.');
      liveIds.push(...page.map((row:any)=>String(row.id)));
      if (page.length<500) break;
      if (offset===100000) throw new Error('El parque supera el límite seguro de borrado.');
    }
    const selected = new Set(ids);
    if (liveIds.length!==ids.length || liveIds.some(id=>!selected.has(id))) {
      throw new Error('El inventario ha cambiado. Actualiza el parque y confirma de nuevo.');
    }
  }
  let confirmed = 0;
  try {
    for (let offset=0; offset<ids.length; offset+=40) {
      const chunk = ids.slice(offset,offset+40);
      const rows = await supabase.query('inventory_items', {
        method:'DELETE', query:parkFilter+'&id=in.('+chunk.join(',')+')&select=id',
        prefer:'return=representation', networkOnly:true,
      });
      const expected = new Set(chunk);
      const returned = new Set<string>(Array.isArray(rows) ? rows.map((row:any)=>String(row.id)).filter((id:string)=>expected.has(id)) : []);
      confirmed += returned.size;
      if (returned.size!==chunk.length) throw new Error('El servidor no ha confirmado todos los equipos. Comprueba los permisos y el inventario actualizado.');
    }
  } catch (error) {
    throw new Error('Eliminación no completada. '+confirmed+' de '+ids.length+' fichas confirmadas. Actualiza el inventario antes de repetir. '+(error instanceof Error?error.message:''));
  }
  return { deleted:confirmed };
}

export async function listInventoryMovements(parkId: string): Promise<InventoryMovement[]> {
  const rows = await supabase.query('inventory_movements', { query: `select=*&park_id=eq.${encodeURIComponent(parkId)}&order=created_at.desc&limit=2000` });
  let movements = (rows || []).map(mapMovement);
  const pending = await pendingInventoryOperations(parkId);
  for (const operation of pending) {
    const name = operation.payload?.name;
    const meta = operation.payload?.meta || {};
    if (name === 'inventory_register_movement' || name === 'inventory_register_usage_movement') {
      movements = [
        {
          id: meta.movementId || `offline-${operation.id}`,
          parkId,
          itemId: meta.itemId,
          tipo: meta.tipo || '',
          origen: meta.origen || '',
          destino: meta.destino || '',
          obraId: meta.obraId || null,
          estadoAnterior: meta.estadoAnterior || null,
          estadoNuevo: meta.estadoNuevo || null,
          observaciones: meta.observaciones || null,
          latitud: meta.latitud ?? null,
          longitud: meta.longitud ?? null,
          fotoPaths: meta.fotoPaths || [],
          createdBy: operation.userId,
          responsableId: meta.responsableId || null,
          createdByName: meta.createdByName || 'Pendiente de sincronizar',
          createdAt: new Date(operation.createdAt).toISOString(),
        },
        ...movements,
      ];
    } else if (name === 'inventory_update_movement') {
      movements = movements.map(movement =>
        movement.id === meta.movementId
          ? {
              ...movement,
              tipo: meta.tipo ?? movement.tipo,
              destino: meta.destino ?? movement.destino,
              estadoNuevo: meta.estadoNuevo ?? movement.estadoNuevo,
              observaciones: meta.observaciones ?? movement.observaciones,
              latitud: meta.latitud ?? movement.latitud,
              longitud: meta.longitud ?? movement.longitud,
              fotoPaths: meta.fotoPaths ?? movement.fotoPaths,
            }
          : movement,
      );
    } else if (name === 'inventory_delete_movement') {
      movements = movements.filter(movement => movement.id !== meta.movementId);
    }
  }
  for (const movement of movements) {
    if (!movement.fotoPaths.length) continue;
    const signed = await Promise.all(movement.fotoPaths.map(async path => {
      if (offlineNow()) return '';
      try {
        const { data } = await supabase.storage.from('inventory-photos').createSignedUrl(path, 3600);
        return data?.signedUrl || '';
      } catch {
        return '';
      }
    }));
    movement.fotoUrls = signed.filter(Boolean);
  }
  return movements;
}

export async function uploadInventoryPhotos(parkId: string, itemId: string, files: File[]): Promise<string[]> {
  if (!files.length) return [];
  const paths: string[] = [];
  for (const file of files.slice(0, 4)) {
    const ext = (file.name.split('.').pop() || 'jpg').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    const path = `${parkId}/${itemId}/${Date.now()}-${crypto.randomUUID()}.${ext}`;
    if (offlineNow()) {
      await queueOfflineStorageUpload({
        bucket: 'inventory-photos',
        path,
        file,
        options: { cacheControl: '3600', upsert: false, contentType: file.type || undefined },
        label: `Foto pendiente · ${itemId}`,
      });
    } else {
      const { error } = await supabase.storage.from('inventory-photos').upload(path, file, { cacheControl: '3600', upsert: false });
      if (error) throw error;
    }
    paths.push(path);
  }
  return paths;
}

export async function registerInventoryMovement(input: {
  responsableId?: string | null; movementId?: string;
  itemId: string; parkId?: string; origen?: string; estadoAnterior?: string | null;
  tipo: string; destino: string; estadoNuevo: string; obraId?: string | null; observaciones?: string;
  latitud?: number | null; longitud?: number | null; fotoPaths?: string[];
}) {
  if (inventoryIsInUse(input.estadoNuevo) && !input.responsableId) throw new Error('Selecciona quién está usando el equipo.');
  const body = {
    p_responsable_id: inventoryIsInUse(input.estadoNuevo) ? input.responsableId || null : null,
    p_movement_id: input.movementId || crypto.randomUUID(),
    p_item_id: input.itemId,
    p_tipo: input.tipo,
    p_destino: input.destino,
    p_estado_nuevo: input.estadoNuevo,
    p_obra_id: input.obraId || null,
    p_observaciones: input.observaciones || '',
    p_latitud: input.latitud ?? null,
    p_longitud: input.longitud ?? null,
    p_foto_paths: input.fotoPaths || [],
  };
  if (offlineNow()) {
    const movementId = body.p_movement_id;
    await queueOfflineRpc('inventory_register_usage_movement', body, `Movimiento · ${input.destino}`, {
      movementId,
      responsableId: body.p_responsable_id,
      parkId: input.parkId || '',
      itemId: input.itemId,
      tipo: input.tipo,
      origen: input.origen || '',
      destino: input.destino,
      obraId: input.obraId || null,
      estadoAnterior: input.estadoAnterior || null,
      estadoNuevo: input.estadoNuevo,
      observaciones: input.observaciones || '',
      latitud: input.latitud ?? null,
      longitud: input.longitud ?? null,
      fotoPaths: input.fotoPaths || [],
    });
    return movementId;
  }
  return supabase.rpc('inventory_register_usage_movement', body);
}

export async function updateInventoryMovement(input: {
  affectsCurrentState?: boolean; responsableId?: string | null;
  movementId: string;
  itemId?: string;
  parkId?: string;
  tipo: string;
  destino: string;
  estadoNuevo: string;
  observaciones?: string;
  latitud?: number | null;
  longitud?: number | null;
  fotoPaths?: string[];
}) {
  const body = {
    p_movement_id: input.movementId,
    p_tipo: input.tipo,
    p_destino: input.destino,
    p_estado_nuevo: input.estadoNuevo,
    p_observaciones: input.observaciones || '',
    p_latitud: input.latitud ?? null,
    p_longitud: input.longitud ?? null,
    p_foto_paths: input.fotoPaths || [],
  };
  if (offlineNow()) {
    await queueOfflineRpc('inventory_update_movement', body, 'Corrección de movimiento', {
      affectsCurrentState: input.affectsCurrentState === true,
      responsableId: input.responsableId || null,
      parkId: input.parkId || '',
      itemId: input.itemId || '',
      movementId: input.movementId,
      tipo: input.tipo,
      destino: input.destino,
      estadoNuevo: input.estadoNuevo,
      observaciones: input.observaciones || '',
      latitud: input.latitud ?? null,
      longitud: input.longitud ?? null,
      fotoPaths: input.fotoPaths || [],
    });
    return null;
  }
  return supabase.rpc('inventory_update_movement', body);
}

export async function deleteInventoryMovement(movementId: string, meta: { parkId?: string; itemId?: string } = {}) {
  if (offlineNow()) {
    await queueOfflineRpc(
      'inventory_delete_movement',
      { p_movement_id: movementId },
      'Eliminar movimiento',
      { parkId: meta.parkId || '', itemId: meta.itemId || '', movementId },
    );
    return null;
  }
  return supabase.rpc('inventory_delete_movement', { p_movement_id: movementId });
}

async function signDocumentPath(path: string, expiresIn = 3600) {
  if (offlineNow()) return '';
  try {
    const { data, error } = await supabase.storage.from('inventory-documents').createSignedUrl(path, expiresIn);
    if (error) throw error;
    return data?.signedUrl || '';
  } catch {
    return '';
  }
}

export async function uploadInventoryDocuments(parkId: string, itemId: string, files: File[], folder = 'documents'): Promise<string[]> {
  const paths: string[] = [];
  for (const file of files.slice(0, 8)) {
    const ext = (file.name.split('.').pop() || 'pdf').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    const path = `${parkId}/${itemId}/${folder}/${Date.now()}-${crypto.randomUUID()}.${ext}`;
    if (offlineNow()) {
      await queueOfflineStorageUpload({
        bucket: 'inventory-documents',
        path,
        file,
        options: { cacheControl: '3600', upsert: false, contentType: file.type || undefined },
        label: `Documento pendiente · ${file.name}`,
      });
    } else {
      const { error } = await supabase.storage.from('inventory-documents').upload(path, file, { cacheControl: '3600', upsert: false });
      if (error) throw error;
    }
    paths.push(path);
  }
  return paths;
}

export async function listInventoryMaintenance(parkId: string): Promise<InventoryMaintenance[]> {
  const rows = await supabase.query('inventory_maintenance', { query: `select=*&park_id=eq.${encodeURIComponent(parkId)}&order=fecha.desc,created_at.desc&limit=2000` });
  const result = (rows || []).map(mapMaintenance);
  for (const record of result) {
    record.signedDocumentUrls = (await Promise.all(record.signedDocumentPaths.map(async path => ({ path, url: await signDocumentPath(path) })))).filter(x => x.url);
  }
  return result;
}

export async function addInventoryMaintenance(parkId: string, itemId: string, data: Omit<InventoryMaintenance, 'id' | 'parkId' | 'itemId' | 'createdAt' | 'signedDocumentUrls'>) {
  const userId = await currentUserId();
  const id = crypto.randomUUID();
  const body = {
      id,
      park_id: parkId,
      item_id: itemId,
      tipo: data.tipo,
      fecha: data.fecha,
      proxima_revision: data.proximaRevision || null,
      proveedor: data.proveedor || null,
      mechanic_name: data.mechanicName || null,
      coste: data.coste ?? null,
      observaciones: data.observaciones || null,
      signed_document_paths: data.signedDocumentPaths || [],
      created_by: userId,
    };
  const rows = await supabase.query('inventory_maintenance', {
    method: 'POST', prefer: 'return=representation', body,
  });
  return mapMaintenance(rows?.[0] || body);
}

export async function listInventoryDocuments(parkId: string, itemId?: string): Promise<InventoryDocument[]> {
  const filter = itemId ? `&item_id=eq.${encodeURIComponent(itemId)}` : '';
  const rows = await supabase.query('inventory_documents', { query: `select=*&park_id=eq.${encodeURIComponent(parkId)}${filter}&order=created_at.desc` });
  const docs = (rows || []).map(mapDocument);
  for (const doc of docs) doc.downloadUrl = await signDocumentPath(doc.filePath);
  return docs;
}

export async function addInventoryDocument(input: {
  parkId: string; itemId: string; documentType: string; title: string; file: File;
  issueDate?: string | null; expiryDate?: string | null; notes?: string | null;
}) {
  const userId = await currentUserId();
  const [filePath] = await uploadInventoryDocuments(input.parkId, input.itemId, [input.file], 'machine-docs');
  const id = crypto.randomUUID();
  const body = {
      id,
      park_id: input.parkId,
      item_id: input.itemId,
      document_type: input.documentType,
      title: input.title || input.file.name,
      file_path: filePath,
      file_name: input.file.name,
      issue_date: input.issueDate || null,
      expiry_date: input.expiryDate || null,
      notes: input.notes || null,
      created_by: userId,
    };
  const rows = await supabase.query('inventory_documents', {
    method: 'POST', prefer: 'return=representation', body,
  });
  return mapDocument(rows?.[0] || body);
}

export async function deleteInventoryDocument(doc: InventoryDocument) {
  await supabase.query('inventory_documents', { method: 'DELETE', query: `id=eq.${encodeURIComponent(doc.id)}` });
  if (offlineNow()) {
    await queueOfflineStorageRemove('inventory-documents', [doc.filePath]);
    return;
  }
  await supabase.storage.from('inventory-documents').remove([doc.filePath]);
}

export async function createInventoryDocumentMailLinks(docs: InventoryDocument[], minutes = 60) {
  const expiresIn = Math.max(5, minutes) * 60;
  return Promise.all(docs.map(async doc => ({ ...doc, downloadUrl: await signDocumentPath(doc.filePath, expiresIn) })));
}

export async function listInventoryParkShares(parkId: string): Promise<InventoryParkShare[]> {
  if (offlineNow()) return [];
  try {
    const rows = await supabase.rpc('inventory_list_park_shares', { p_park_id: parkId });
    return (rows || []).map((row: any) => ({
      participantKey: row.participant_key,
      userId: row.user_id,
      email: row.email || '',
      displayName: row.display_name || row.email || 'Supervisor',
      status: row.status === 'pending' ? 'pending' : 'accepted',
      role: row.role || 'responsable',
      isOwner: row.is_owner === true,
      acceptedAt: row.accepted_at || null,
    }));
  } catch (error) {
    if (isMissingInventorySharingRpc(error)) return [];
    throw error;
  }
}

export async function listInventoryParkInvitations(): Promise<InventoryParkInvitation[]> {
  if (offlineNow()) return [];
  try {
    const rows = await supabase.rpc('inventory_list_invitations');
    return (rows || []).map((row: any) => ({
      invitationId: row.invitation_id,
      parkId: row.park_id,
      parkName: row.park_name || 'Parque de maquinaria',
      parkZone: row.park_zone || '',
      inviterName: row.inviter_name || row.inviter_email || 'Supervisor',
      inviterEmail: row.inviter_email || null,
      createdAt: row.created_at,
    }));
  } catch (error) {
    if (isMissingInventorySharingRpc(error)) return [];
    throw error;
  }
}

export async function createInventoryParkInvitation(
  parkId: string,
  email: string,
): Promise<InventoryInvitationCreateResult> {
  return supabase.rpc('inventory_create_invitation', {
    p_park_id: parkId,
    p_email: email.trim().toLowerCase(),
  });
}

export async function sendInventoryParkInvitationEmail(invitationId: string) {
  const result = await supabase.edgeFunction('inventory-share-invite', { invitationId });
  if (result?.ok !== true || result?.delivery !== 'sent') {
    throw new Error('No se pudo enviar el correo de invitación.');
  }
  return result;
}

export async function respondInventoryParkInvitation(invitationId: string, accept: boolean) {
  return supabase.rpc('inventory_respond_invitation', {
    p_invitation_id: invitationId,
    p_accept: accept,
  });
}

export async function revokeInventoryParkMember(parkId: string, userId: string) {
  return supabase.rpc('inventory_revoke_member', {
    p_park_id: parkId,
    p_user_id: userId,
  });
}

export { parkBaseLocation };


/**
 * Lectura paginada del parque para exportaciones institucionales.
 * No aplicar los filtros de la pantalla ni el límite operativo de 2.000 registros.
 * La consulta sigue sometida a las políticas RLS de Supabase.
 */
export async function listInventoryExportSnapshot(parkId: string, options: { includeMovements?: boolean } = {}) {
  if (!parkId) throw new Error('Selecciona un parque antes de exportar.');
  const exportedAt = new Date().toISOString();
  const readAll = async (table: string, order: string) => {
    const result: any[] = [];
    const size = 500;
    for (let offset = 0; offset <= 100000; offset += size) {
      const page = await supabase.query(table, {
        query: `select=*&park_id=eq.${encodeURIComponent(parkId)}&order=${order}&limit=${size}&offset=${offset}`,
      });
      if (!Array.isArray(page)) throw new Error(`Respuesta de datos incompleta: ${table}.`);
      result.push(...page);
      if (page.length < size) return result;
    }
    throw new Error(`La exportación de ${table} supera el límite seguro. No se generará un informe incompleto.`);
  };
  const [itemRows, movementRows, maintenanceRows, documentRows, shares] = await Promise.all([
    readAll('inventory_items', 'created_at.asc,id.asc'),
    options.includeMovements === false ? Promise.resolve([]) : readAll('inventory_movements', 'created_at.asc,id.asc'),
    readAll('inventory_maintenance', 'created_at.asc,id.asc'),
    readAll('inventory_documents', 'created_at.asc,id.asc'),
    listInventoryParkShares(parkId),
  ]);
  const supervisors = await supabase.rpc('get_inventory_supervisors', { p_park_id: parkId });
  const byItem = new Map<string, { supervisor_id: string; supervisor_name: string }>(
    (supervisors || []).map((row: any) => [row.item_id, row]),
  );
  return {
    exportedAt,
    items: itemRows.map((row: any) => ({
      ...mapItem(row),
      supervisorResponsableId: byItem.get(row.id)?.supervisor_id || null,
      supervisorResponsableNombre: byItem.get(row.id)?.supervisor_name || null,
    })),
    movements: movementRows.filter((row: any) => !row.created_at || row.created_at <= exportedAt).map(mapMovement),
    maintenance: maintenanceRows.filter((row: any) => !row.created_at || row.created_at <= exportedAt).map(mapMaintenance),
    documents: documentRows.filter((row: any) => !row.created_at || row.created_at <= exportedAt).map(mapDocument),
    shares,
  };
}
