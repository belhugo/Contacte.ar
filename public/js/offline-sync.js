// offline-sync.js
// Consultas a Supabase compartidas entre las páginas y la sincronización para uso sin conexión.
import { _supabase, withTimeout } from "./supabase.js";
import { putSnapshot, pruneSnapshots, isUnlocked } from "./offline-store.js";

export const LISTS_KEY = 'lists';
export const contactsKey = (listId) => `contacts:${listId}`;

// Sin conexión no se intenta la red, y con red colgada se corta a los pocos segundos:
// el error resultante lo reconoce isNetworkError y la página usa los datos guardados.
async function guardNetwork(run) {
    if (!navigator.onLine) {
        throw Object.assign(new Error('Failed to fetch (offline)'), { name: 'AuthRetryableFetchError' });
    }
    return withTimeout(run());
}

// Listas propias y compartidas conmigo (misma lógica que usaba lists.js).
export const fetchAllLists = (userId) => guardNetwork(() => fetchAllListsRaw(userId));
async function fetchAllListsRaw(userId) {
    const { data: ownedLists, error: ownedError } = await _supabase
        .from('contact_lists')
        .select('*')
        .eq('owner_id', userId);
    if (ownedError) throw ownedError;

    const { data: sharedListsData, error: sharedError } = await _supabase
        .from('shared_lists')
        .select(`
            id,
            list_id,
            permissions,
            contact_lists(*)
        `)
        .eq('shared_with_id', userId);
    if (sharedError) throw sharedError;

    const sharedLists = sharedListsData.map(item => ({
        ...item.contact_lists,
        isShared: true,
        shareId: item.id,
        permissions: item.permissions
    }));

    return Array.from(new Map([...ownedLists, ...sharedLists].map(list => [list.id, list])).values());
}

// Contactos de una lista y permiso del usuario (null si la lista es propia).
export const fetchListContacts = (listId, userId) => guardNetwork(() => fetchListContactsRaw(listId, userId));
async function fetchListContactsRaw(listId, userId) {
    let permissions = null;
    if (listId) {
        const { data: sharedData, error: sharedError } = await _supabase
            .from('shared_lists')
            .select('permissions')
            .eq('list_id', listId)
            .eq('shared_with_id', userId)
            .maybeSingle();
        if (!sharedError && sharedData) permissions = sharedData.permissions;
    }

    let query = _supabase
        .from('contacts')
        .select(`
            *,
            contact_list_items!inner (
                list_id
            )
        `)
        .order('name', { ascending: true });
    if (listId) query = query.eq('contact_list_items.list_id', listId);

    const { data, error } = await query;
    if (error) throw error;
    return { contacts: data, permissions };
}

// Un error de red (sin conexión) se distingue de un error del servidor (RLS, etc.).
export function isNetworkError(error) {
    if (!navigator.onLine) return true;
    const text = `${error?.name || ''} ${error?.message || ''}`;
    return /Failed to fetch|NetworkError|Load failed|fetch failed|AuthRetryableFetchError/i.test(text);
}

let syncing = false;

// Guarda (cifradas) todas las listas y sus contactos para verlos sin conexión.
// No hace nada si el almacén está bloqueado o sin activar.
// Para no repetir tantas consultas, se guarda a lo sumo cada 5 minutos salvo que se fuerce.
const SYNC_INTERVAL_MS = 5 * 60 * 1000;
const LAST_SYNC = 'contacte.offline.lastSync';

export async function syncOfflineData(userId, lists, { force = false } = {}) {
    if (!isUnlocked() || syncing || !navigator.onLine) return;
    const last = Number(sessionStorage.getItem(LAST_SYNC) || 0);
    if (!force && Date.now() - last < SYNC_INTERVAL_MS) return;
    syncing = true;
    try {
        await putSnapshot(LISTS_KEY, lists);
        const keep = [LISTS_KEY];
        for (const list of lists) {
            const key = contactsKey(list.id);
            keep.push(key); // si falla, se conserva lo último que se había guardado
            try {
                await putSnapshot(key, await fetchListContacts(list.id, userId));
            } catch (error) {
                console.warn('No se pudo guardar la lista para uso sin conexión:', error.message);
            }
        }
        // Lo que ya no está en el servidor (lista borrada o dejada de compartir) se borra del dispositivo.
        await pruneSnapshots(keep);
        sessionStorage.setItem(LAST_SYNC, String(Date.now()));
    } finally {
        syncing = false;
    }
}
