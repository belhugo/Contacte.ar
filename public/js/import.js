// Ventana para importar contactos a la lista actual
import { _supabase } from "./supabase.js";
import { decodeText, parseVCard, parseCsv, prepareContacts } from "./import-parsers.js";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_CONTACTS = 500;
const MAX_CONSECUTIVE_ERRORS = 3;

export function initImport({ listId, getContacts, refresh }) {
    const byId = (id) => document.getElementById(id);
    const modalElement = byId('importModal');
    const fileInput = byId('importFile');
    const pickerButton = byId('importPicker');
    const message = byId('importMessage');
    const preview = byId('importPreview');
    const rows = byId('importRows');
    const selectAll = byId('importSelectAll');
    const confirmButton = byId('importConfirm');
    const stopButton = byId('importStop');
    const closeButtons = modalElement.querySelectorAll('[data-bs-dismiss="modal"]');

    let items = [];
    let importing = false;
    let stopRequested = false;

    const showMessage = (text, type = 'info') => {
        message.className = text ? `alert alert-${type} py-2` : 'd-none';
        message.textContent = text;
    };

    const checkboxes = () => [...rows.querySelectorAll('input[type="checkbox"]:not(:disabled)')];

    function updateSelection() {
        const boxes = checkboxes();
        const selected = boxes.filter(box => box.checked).length;
        confirmButton.textContent = selected ? `Importar ${selected}` : 'Importar';
        confirmButton.disabled = importing || selected === 0;
        selectAll.checked = boxes.length > 0 && selected === boxes.length;
        selectAll.indeterminate = selected > 0 && selected < boxes.length;
        selectAll.disabled = importing || boxes.length === 0;
    }

    function clearPreview() {
        items = [];
        rows.replaceChildren();
        preview.classList.add('d-none');
        showMessage('');
        updateSelection();
    }

    function reset() {
        fileInput.value = '';
        clearPreview();
    }

    // El contenido de los archivos se inserta siempre como texto, nunca como HTML
    function element(tag, className, text) {
        const node = document.createElement(tag);
        node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function showPreview(contacts) {
        clearPreview();
        if (contacts.length === 0) {
            showMessage('No se encontraron contactos.', 'warning');
            return;
        }
        items = prepareContacts(contacts.slice(0, MAX_CONTACTS), getContacts());

        items.forEach((item, index) => {
            const row = element('label', 'list-group-item d-flex gap-2 align-items-start');
            const box = element('input', 'form-check-input flex-shrink-0');
            box.type = 'checkbox';
            box.value = index;
            box.disabled = Boolean(item.error);
            box.checked = !item.error && !item.duplicate;

            const info = element('div', 'text-break');
            info.append(
                element('div', 'fw-bold', item.data.name || '(sin nombre)'),
                element('div', 'small', [item.data.phone, item.data.email].filter(Boolean).join(' · '))
            );
            const warnings = [item.error, item.duplicate, ...item.notes].filter(Boolean).join(' · ');
            if (warnings) info.append(element('div', `small ${item.error ? 'text-danger' : 'text-muted fst-italic'}`, warnings));

            row.append(box, info);
            rows.append(row);
        });

        preview.classList.remove('d-none');

        const invalid = items.filter(i => i.error).length;
        const duplicated = items.filter(i => i.duplicate).length;
        const summary = [`Contactos encontrados: ${items.length}.`];
        if (invalid) summary.push(`No se pueden importar: ${invalid}.`);
        if (duplicated) summary.push(`Repetidos sin marcar: ${duplicated}.`);
        if (contacts.length > MAX_CONTACTS) {
            summary.push(`Se muestran solo los primeros ${MAX_CONTACTS} de ${contacts.length}.`);
        }
        showMessage(summary.join(' '));
        updateSelection();
    }

    async function readFile(file) {
        if (file.size > MAX_FILE_BYTES) throw new Error('El archivo supera los 10 MB. Divídelo en partes más chicas.');
        const text = decodeText(await file.arrayBuffer());
        if (/BEGIN:VCARD/i.test(text)) return parseVCard(text);
        if (/\.(csv|txt|tsv)$/i.test(file.name)) return parseCsv(text);
        throw new Error('Formato no admitido. Usa un archivo .vcf o .csv.');
    }

    fileInput.addEventListener('change', async () => {
        const file = fileInput.files[0];
        if (!file) return;
        try {
            showPreview(await readFile(file));
        } catch (error) {
            console.error('Error reading contacts file:', error);
            reset();
            showMessage(error.message || 'No se pudo leer el archivo.', 'danger');
        }
    });

    // Selector de la agenda: solo en algunos navegadores, como Chrome para Android
    if ('contacts' in navigator && 'ContactsManager' in window) {
        pickerButton.classList.remove('d-none');
        pickerButton.addEventListener('click', async () => {
            try {
                let properties = ['name', 'tel', 'email'];
                const supported = await navigator.contacts.getProperties();
                if (supported.includes('address')) properties.push('address');
                const picked = await navigator.contacts.select(properties, { multiple: true });
                if (!picked.length) return;
                fileInput.value = '';
                showPreview(picked.map(contact => {
                    const address = contact.address?.[0];
                    return {
                        name: contact.name?.[0] || '',
                        phones: contact.tel || [],
                        emails: contact.email || [],
                        address: address
                            ? [...(address.addressLine || []), address.city, address.region, address.country]
                                .filter(Boolean).join(', ')
                            : ''
                    };
                }));
            } catch (error) {
                console.error('Error picking contacts:', error);
                showMessage('No se pudo abrir la agenda. Puedes cargar un archivo.', 'warning');
            }
        });
    }

    selectAll.addEventListener('change', () => {
        checkboxes().forEach(box => { box.checked = selectAll.checked; });
        updateSelection();
    });
    rows.addEventListener('change', updateSelection);

    function setImporting(value) {
        importing = value;
        fileInput.disabled = value;
        pickerButton.disabled = value;
        closeButtons.forEach(button => { button.disabled = value; });
        stopButton.classList.toggle('d-none', !value);
        stopButton.disabled = false;
    }

    confirmButton.addEventListener('click', async () => {
        const selected = checkboxes().filter(box => box.checked);
        if (importing || selected.length === 0) return;

        stopRequested = false;
        setImporting(true);
        checkboxes().forEach(box => { box.disabled = true; });
        confirmButton.disabled = true;
        selectAll.disabled = true;

        let saved = 0;
        let failed = 0;
        let consecutive = 0;

        for (const box of selected) {
            if (stopRequested || consecutive >= MAX_CONSECUTIVE_ERRORS) break;
            showMessage(`Importando ${saved + failed + 1} de ${selected.length}...`);
            let error;
            try {
                ({ error } = await _supabase.rpc('create_contact_in_list', {
                    contact_data: items[box.value].data,
                    target_list_id: Number(listId)
                }));
            } catch (exception) {
                error = exception;
            }
            if (error) {
                console.error('Error importing contact:', error);
                failed++;
                consecutive++;
            } else {
                saved++;
                consecutive = 0;
            }
        }

        await refresh();
        setImporting(false);

        const pending = selected.length - saved - failed;
        const summary = [`Contactos importados: ${saved} de ${selected.length}.`];
        if (failed) summary.push(`Con error: ${failed}.`);
        if (pending) summary.push(`Sin procesar: ${pending}.`);
        const retry = failed || pending ? ' Vuelve a cargar el archivo para reintentar: los ya importados aparecerán como repetidos.' : '';

        reset();
        showMessage(`${summary.join(' ')}${retry}`, failed || pending ? 'warning' : 'success');
    });

    stopButton.addEventListener('click', () => {
        stopRequested = true;
        stopButton.disabled = true;
    });

    // No cerrar la ventana (Escape o clic afuera) mientras se importa
    modalElement.addEventListener('hide.bs.modal', (e) => {
        if (importing) e.preventDefault();
    });
    window.addEventListener('beforeunload', (e) => {
        if (importing) e.preventDefault();
    });

    byId('importContacts').addEventListener('click', (e) => {
        e.preventDefault();
        reset();
        bootstrap.Modal.getOrCreateInstance(modalElement).show();
    });
}
