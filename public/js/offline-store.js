// offline-store.js
// Almacén local CIFRADO para el modo sin conexión (solo lectura).
//
// - Los datos (listas y contactos) se guardan en IndexedDB cifrados con AES-GCM.
// - La clave de datos (DEK) es aleatoria y se guarda "envuelta" con una clave derivada de:
//     · WebAuthn PRF (huella / rostro / bloqueo del dispositivo), si el navegador lo soporta, o
//     · una clave local (PIN o frase) con PBKDF2, como alternativa.
// - La DEK desbloqueada vive en sessionStorage (se borra al cerrar la pestaña) para no pedir el
//   desbloqueo en cada página. Nunca se guarda en disco sin envolver.
// - Al cerrar sesión, o si cambia el usuario, se borra todo (wipe).

const DB_NAME = 'contacte-offline';
const DB_VERSION = 1;
const META = 'meta';
const SNAP = 'snap';
const KEYRING_ID = 'keyring';
const SESSION_DEK = 'contacte.offline.dek';
const PBKDF2_ITERATIONS = 600000;

const enc = new TextEncoder();
const dec = new TextDecoder();

let dek = null; // CryptoKey AES-GCM desbloqueada

/* ---------- utilidades ---------- */

const b64 = (buf) => {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
};
const unb64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

export function isSupported() {
    return typeof indexedDB !== 'undefined' && !!(window.crypto && crypto.subtle);
}

/* ---------- IndexedDB ---------- */

function openDb() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'id' });
            if (!db.objectStoreNames.contains(SNAP)) db.createObjectStore(SNAP, { keyPath: 'key' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function tx(store, mode, fn) {
    const db = await openDb();
    try {
        return await new Promise((resolve, reject) => {
            const t = db.transaction(store, mode);
            const result = fn(t.objectStore(store));
            t.oncomplete = () => resolve(result && 'result' in result ? result.result : undefined);
            t.onerror = () => reject(t.error);
            t.onabort = () => reject(t.error);
        });
    } finally {
        db.close();
    }
}

const dbGet = (store, key) => tx(store, 'readonly', (s) => s.get(key));
const dbPut = (store, value) => tx(store, 'readwrite', (s) => { s.put(value); });
const dbDelete = (store, key) => tx(store, 'readwrite', (s) => { s.delete(key); });
const dbKeys = (store) => tx(store, 'readonly', (s) => s.getAllKeys());

/* ---------- cifrado ---------- */

async function aesEncrypt(key, bytes) {
    const iv = rand(12);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
    return { iv: b64(iv), ct: b64(ct) };
}

async function aesDecrypt(key, { iv, ct }) {
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(ct));
}

async function kekFromPin(pin, salt, iterations) {
    const base = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
        { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
        base,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
    );
}

async function kekFromPrf(prfOutput) {
    const base = await crypto.subtle.importKey('raw', prfOutput, 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode('contacte-offline-kek-v1') },
        base,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
    );
}

async function wrapDek(kek, key) {
    const raw = await crypto.subtle.exportKey('raw', key);
    return aesEncrypt(kek, raw);
}

async function unwrapDek(kek, wrapped) {
    const raw = await aesDecrypt(kek, wrapped); // lanza si la clave es incorrecta
    return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

async function newDek() {
    return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

async function rememberForSession(key) {
    const raw = await crypto.subtle.exportKey('raw', key);
    sessionStorage.setItem(SESSION_DEK, b64(raw));
}

async function setUnlocked(key) {
    dek = key;
    await rememberForSession(key);
}

/* ---------- estado ---------- */

export async function getKeyring() {
    if (!isSupported()) return null;
    return (await dbGet(META, KEYRING_ID)) || null;
}

export function isUnlocked() {
    return !!dek;
}

// Recupera la clave desbloqueada de esta pestaña (navegación entre páginas de la app).
export async function restoreSession() {
    if (dek) return true;
    const saved = sessionStorage.getItem(SESSION_DEK);
    if (!saved) return false;
    try {
        dek = await crypto.subtle.importKey('raw', unb64(saved), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
        return true;
    } catch {
        sessionStorage.removeItem(SESSION_DEK);
        return false;
    }
}

export function lock() {
    dek = null;
    sessionStorage.removeItem(SESSION_DEK);
}

/* ---------- alta del modo sin conexión ---------- */

// Intenta crear una credencial con PRF. Devuelve true si quedó activado.
export async function setupWithPrf(userId, userLabel) {
    if (!window.PublicKeyCredential || !navigator.credentials) throw new Error('prf-unsupported');
    const prfSalt = rand(32);
    const cred = await navigator.credentials.create({
        publicKey: {
            rp: { name: 'Contacte.ar' },
            user: { id: enc.encode(userId), name: userLabel || 'usuario', displayName: userLabel || 'usuario' },
            challenge: rand(32),
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
            authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' },
            extensions: { prf: { eval: { first: prfSalt } } }
        }
    });
    const ext = cred.getClientExtensionResults();
    if (!ext.prf || !ext.prf.enabled) throw new Error('prf-unsupported');

    // Algunos navegadores solo devuelven el resultado en una autenticación (get).
    let first = ext.prf.results && ext.prf.results.first;
    if (!first) first = await prfAssert(cred.rawId, prfSalt);
    if (!first) throw new Error('prf-unsupported');

    const kek = await kekFromPrf(first);
    const key = await newDek();
    await dbPut(META, {
        id: KEYRING_ID,
        userId,
        method: 'prf',
        credId: b64(cred.rawId),
        prfSalt: b64(prfSalt),
        wrapped: await wrapDek(kek, key),
        createdAt: Date.now()
    });
    await setUnlocked(key);
    return true;
}

async function prfAssert(credId, prfSalt) {
    const assertion = await navigator.credentials.get({
        publicKey: {
            challenge: rand(32),
            allowCredentials: [{ type: 'public-key', id: credId }],
            userVerification: 'required',
            extensions: { prf: { eval: { first: prfSalt } } }
        }
    });
    const res = assertion.getClientExtensionResults();
    return res.prf && res.prf.results ? res.prf.results.first : null;
}

export async function setupWithPin(userId, pin) {
    const salt = rand(16);
    const kek = await kekFromPin(pin, salt, PBKDF2_ITERATIONS);
    const key = await newDek();
    await dbPut(META, {
        id: KEYRING_ID,
        userId,
        method: 'pin',
        salt: b64(salt),
        iterations: PBKDF2_ITERATIONS,
        wrapped: await wrapDek(kek, key),
        createdAt: Date.now()
    });
    await setUnlocked(key);
}

/* ---------- desbloqueo ---------- */

export async function unlockWithPrf() {
    const ring = await getKeyring();
    if (!ring || ring.method !== 'prf') throw new Error('no-prf-keyring');
    const first = await prfAssert(unb64(ring.credId), unb64(ring.prfSalt));
    if (!first) throw new Error('prf-unsupported');
    await setUnlocked(await unwrapDek(await kekFromPrf(first), ring.wrapped));
}

export async function unlockWithPin(pin) {
    const ring = await getKeyring();
    if (!ring || ring.method !== 'pin') throw new Error('no-pin-keyring');
    const kek = await kekFromPin(pin, unb64(ring.salt), ring.iterations);
    await setUnlocked(await unwrapDek(kek, ring.wrapped));
}

/* ---------- datos ---------- */

export async function putSnapshot(key, data) {
    if (!dek) return false;
    const payload = await aesEncrypt(dek, enc.encode(JSON.stringify(data)));
    await dbPut(SNAP, { key, ...payload, savedAt: Date.now() });
    return true;
}

// Devuelve { data, savedAt } o null si no hay datos (o no se puede descifrar).
export async function getSnapshot(key) {
    if (!dek) return null;
    const row = await dbGet(SNAP, key);
    if (!row) return null;
    try {
        const data = JSON.parse(dec.decode(await aesDecrypt(dek, row)));
        return { data, savedAt: row.savedAt };
    } catch {
        return null;
    }
}

// Borra los datos guardados cuyas claves no estén en keepKeys (p. ej. listas que ya no te comparten).
export async function pruneSnapshots(keepKeys) {
    const keep = new Set(keepKeys);
    const keys = await dbKeys(SNAP);
    await Promise.all(keys.filter((k) => !keep.has(k)).map((k) => dbDelete(SNAP, k)));
}

/* ---------- borrado total ---------- */

export async function wipe() {
    lock();
    if (typeof indexedDB !== 'undefined') {
        await new Promise((resolve) => {
            const req = indexedDB.deleteDatabase(DB_NAME);
            req.onsuccess = req.onerror = req.onblocked = () => resolve();
        });
    }
}
