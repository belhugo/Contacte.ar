// offline-ui.js
// Interfaz del modo sin conexión: activar, desbloquear, avisos y control de lectura offline.
import {
    isSupported, getKeyring, isUnlocked, restoreSession, lock, wipe,
    setupWithPrf, setupWithPin, unlockWithPrf, unlockWithPin, getSnapshot
} from "./offline-store.js";

const MIN_PIN_LENGTH = 6;
let offlineView = false; // true cuando lo que se ve viene del dispositivo y no del servidor
let pill = null;
let ctx = { user: null, onChange: () => {} };

export const isOfflineView = () => offlineView;

const fmtDate = (ts) => new Date(ts).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });

/* ---------- inicio ---------- */

// Llamar una vez por página, con el usuario actual. onChange se ejecuta cuando se activa o desbloquea
// el almacén y la página debería volver a cargar sus datos.
export async function initOfflineMode(user, onChange = () => {}) {
    ctx = { user, onChange };
    if (!isSupported() || !user) return false;

    const ring = await getKeyring();
    if (ring && ring.userId !== user.id) {
        // Datos de otro usuario en este dispositivo: se borran.
        await wipe();
    } else if (ring) {
        await restoreSession();
    }
    await renderPill();
    window.addEventListener('online', () => { if (offlineView) location.reload(); });
    return true;
}

// Aplica el aspecto "solo lectura" y avisa desde cuándo son los datos.
export function enterOfflineView(savedAt) {
    offlineView = true;
    document.body.classList.add('is-offline-mode');
    let banner = document.getElementById('offlineBanner');
    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'offlineBanner';
        banner.className = 'alert alert-warning text-center mb-0 rounded-0';
        banner.setAttribute('role', 'status');
        document.body.prepend(banner);
    }
    banner.textContent = savedAt
        ? `Sin conexión. Estás viendo los datos guardados el ${fmtDate(savedAt)} (solo lectura).`
        : 'Sin conexión.';
}

/* ---------- control flotante ---------- */

async function renderPill() {
    if (!ctx.user) return;
    if (!pill) {
        pill = document.createElement('button');
        pill.type = 'button';
        pill.id = 'offlineControl';
        pill.className = 'btn btn-sm btn-light shadow-sm border';
        pill.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:1030;';
        pill.addEventListener('click', openMenu);
        document.body.appendChild(pill);
    }
    const ring = await getKeyring();
    if (!ring) {
        pill.innerHTML = '<i class="fas fa-cloud-download-alt me-1"></i> Activar modo sin conexión';
    } else if (!isUnlocked()) {
        pill.innerHTML = '<i class="fas fa-lock me-1"></i> Desbloquear datos sin conexión';
    } else {
        pill.innerHTML = '<i class="fas fa-check-circle text-success me-1"></i> Disponible sin conexión';
    }
}

async function openMenu() {
    const ring = await getKeyring();
    if (!ring) return enableFlow();
    if (!isUnlocked()) {
        if (await unlockFlow()) ctx.onChange();
        return;
    }
    const result = await Swal.fire({
        title: 'Modo sin conexión',
        text: 'Tus listas y contactos están guardados cifrados en este dispositivo y se pueden ver sin conexión (solo lectura).',
        showDenyButton: true,
        showCancelButton: true,
        confirmButtonText: 'Actualizar ahora',
        denyButtonText: 'Borrar datos del dispositivo',
        cancelButtonText: 'Cerrar'
    });
    if (result.isConfirmed) {
        ctx.onChange();
    } else if (result.isDenied) {
        await wipe();
        await renderPill();
        Swal.fire('Listo', 'Se borraron los datos guardados en este dispositivo.', 'success');
    }
}

/* ---------- activar ---------- */

async function enableFlow() {
    const prfAvailable = !!window.PublicKeyCredential;
    const intro = 'Se guardará una copia cifrada de tus listas y contactos en este dispositivo para verlos sin conexión. ' +
        'Para abrirla vas a necesitar ' + (prfAvailable ? 'tu huella, rostro o bloqueo del dispositivo, o una clave propia.' : 'una clave propia.') +
        ' Se borra al cerrar sesión.';

    const choice = await Swal.fire({
        title: 'Activar modo sin conexión',
        text: intro,
        showCancelButton: true,
        showDenyButton: prfAvailable,
        confirmButtonText: prfAvailable ? 'Usar huella / bloqueo del dispositivo' : 'Crear una clave',
        denyButtonText: 'Usar una clave (PIN)',
        cancelButtonText: 'Cancelar'
    });
    if (choice.isDismissed) return;

    const label = ctx.user.email || 'usuario';
    let done = false;
    if (prfAvailable && choice.isConfirmed) {
        try {
            done = await setupWithPrf(ctx.user.id, label);
        } catch (error) {
            console.warn('PRF no disponible:', error.message);
            const fallback = await Swal.fire({
                title: 'No se pudo usar el bloqueo del dispositivo',
                text: 'Este navegador o dispositivo no lo permite. ¿Querés usar una clave (PIN) en su lugar?',
                showCancelButton: true,
                confirmButtonText: 'Usar una clave',
                cancelButtonText: 'Cancelar'
            });
            if (fallback.isDismissed) return;
        }
    }
    if (!done) done = await pinSetupDialog();
    if (!done) return;

    await renderPill();
    ctx.onChange();
}

async function pinSetupDialog() {
    const first = await Swal.fire({
        title: 'Crear clave',
        text: `Mínimo ${MIN_PIN_LENGTH} caracteres. Mientras más larga, más protegidos quedan tus contactos. Si la olvidás, hay que volver a activar el modo sin conexión.`,
        input: 'password',
        inputAttributes: { autocomplete: 'new-password' },
        showCancelButton: true,
        confirmButtonText: 'Siguiente',
        cancelButtonText: 'Cancelar',
        inputValidator: (v) => (!v || v.length < MIN_PIN_LENGTH ? `Usá al menos ${MIN_PIN_LENGTH} caracteres.` : undefined)
    });
    if (!first.isConfirmed) return false;
    const second = await Swal.fire({
        title: 'Repetí la clave',
        input: 'password',
        inputAttributes: { autocomplete: 'new-password' },
        showCancelButton: true,
        confirmButtonText: 'Activar',
        cancelButtonText: 'Cancelar',
        inputValidator: (v) => (v !== first.value ? 'Las claves no coinciden.' : undefined)
    });
    if (!second.isConfirmed) return false;
    await setupWithPin(ctx.user.id, first.value);
    return true;
}

/* ---------- desbloquear ---------- */

// Devuelve true si el almacén quedó desbloqueado.
export async function unlockFlow() {
    if (isUnlocked()) return true;
    const ring = await getKeyring();
    if (!ring) return false;

    if (ring.method === 'prf') {
        const ask = await Swal.fire({
            title: 'Datos sin conexión',
            text: 'Confirmá con tu huella, rostro o bloqueo del dispositivo para ver tus contactos guardados.',
            showCancelButton: true,
            confirmButtonText: 'Desbloquear',
            cancelButtonText: 'Ahora no'
        });
        if (!ask.isConfirmed) return false;
        try {
            await unlockWithPrf();
        } catch (error) {
            console.warn('No se pudo desbloquear:', error.message);
            await Swal.fire('No se pudo desbloquear', 'No se confirmó la identidad en este dispositivo.', 'error');
            return false;
        }
    } else {
        for (;;) {
            const ask = await Swal.fire({
                title: 'Datos sin conexión',
                text: 'Ingresá tu clave para ver tus contactos guardados.',
                input: 'password',
                inputAttributes: { autocomplete: 'current-password' },
                showCancelButton: true,
                confirmButtonText: 'Desbloquear',
                cancelButtonText: 'Ahora no'
            });
            if (!ask.isConfirmed) return false;
            try {
                await unlockWithPin(ask.value || '');
                break;
            } catch {
                await Swal.fire('Clave incorrecta', 'Probá de nuevo.', 'error');
            }
        }
    }
    await renderPill();
    return true;
}

/* ---------- lectura sin conexión ---------- */

// Lee un dato guardado, pidiendo el desbloqueo si hace falta. Devuelve { data, savedAt } o null.
// Con { silent: true } no pregunta ni avisa: solo lee si ya está desbloqueado.
export async function readOffline(key, { silent = false } = {}) {
    if (silent) return isUnlocked() ? getSnapshot(key) : null;
    const ring = await getKeyring();
    if (!ring) {
        showNoData('No hay datos guardados para uso sin conexión. Activá el modo sin conexión cuando tengas internet.');
        return null;
    }
    if (!(await unlockFlow())) {
        showNoData('Datos bloqueados. Recargá la página para desbloquearlos.');
        return null;
    }
    const snap = await getSnapshot(key);
    if (!snap) showNoData('Esta lista todavía no se guardó para uso sin conexión.');
    return snap;
}

function showNoData(message) {
    if (typeof Swal !== 'undefined') Swal.fire('Sin conexión', message, 'info');
}

export function lockOfflineData() {
    lock();
    return renderPill();
}
