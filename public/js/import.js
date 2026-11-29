// Ventana para importar contactos a la lista actual
import { _supabase } from "./supabase.js";
import { decodeText, parseVCard, openCsv, csvLayout, csvContacts, prepareContacts } from "./import-parsers.js";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_CONTACTS = 500;
const MAX_CONSECUTIVE_ERRORS = 3;
const FIELDS = [
    ['name', 'Nombre *'], ['lastName', 'Apellido'], ['phone', 'Teléfono *'], ['email', 'Email'],
    ['company', 'Empresa'], ['description', 'Descripción'], ['address', 'Dirección']
];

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

    const columnsPanel = byId('importColumns');
    const columnsFields = byId('importColumnsFields');
    const hasHeaderBox = byId('importHasHeader');
    const mapping = byId('importMapping');

    let items = [];
    let csv = null; // { rows, choices } del archivo CSV cargado
    let importing = false;
    let stopRequested = false;

    const showMessage = (text, type = 'info') => {
        message.className = text ? `alert alert-${type} py-2` : 'd-none';
        message.textContent = text;
    };

    const checkboxes = () => [...rows.querySelectorAll('input[type="checkbox"]:not(:disabled)')];

    // Los repetidos solo se marcan a mano: "Seleccionar todos" no los incluye
    const newCheckboxes = () => checkboxes().filter(box => !items[box.value].duplicate);

    function updateSelection() {
        const selected = checkboxes().filter(box => box.checked).length;
        const fresh = newCheckboxes();
        const freshSelected = fresh.filter(box => box.checked).length;
        confirmButton.textContent = selected ? `Importar ${selected}` : 'Importar';
        confirmButton.disabled = importing || selected === 0;
        selectAll.checked = fresh.length > 0 && freshSelected === fresh.length;
        selectAll.indeterminate = !selectAll.checked && selected > 0;
        selectAll.disabled = importing || fresh.length === 0;
    }

    function clearPreview() {
        items = [];
        rows.replaceChildren();
        preview.classList.add('d-none');
        showMessage('');
        updateSelection();
    }

    function clearColumns() {
        csv = null;
        mapping.replaceChildren();
        columnsPanel.classList.add('d-none');
        columnsPanel.open = false;
    }

    function reset() {
        fileInput.value = '';
        clearColumns();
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
        showMessage(summary.join('\n'));
        updateSelection();
    }

    // Un selector por campo: automático, no importar o una columna del archivo
    function buildMapping() {
        const { columns, detected } = csvLayout(csv.rows, hasHeaderBox.checked);
        const short = (text) => (text.length > 30 ? `${text.slice(0, 30)}…` : text);

        mapping.replaceChildren(...FIELDS.map(([field, title]) => {
            const wrapper = element('div', 'col-6');
            const label = element('label', 'form-label small mb-1', title);
            const select = element('select', 'form-select form-select-sm');
            select.id = `importField-${field}`;
            select.dataset.field = field;
            label.htmlFor = select.id;

            const found = detected[field].map(i => columns[i].label);
            if (found.length) select.add(new Option(short(`Automático: ${found.join(', ')}`), 'auto'));
            select.add(new Option('No importar', 'none'));
            columns.forEach((column, i) => {
                const sample = column.sample ? ` (${short(column.sample)})` : '';
                select.add(new Option(`${short(column.label)}${sample}`, i));
            });
            select.value = found.length ? 'auto' : 'none';

            wrapper.append(label, select);
            return wrapper;
        }));
        return detected;
    }

    function showCsvPreview() {
        const { detected } = csvLayout(csv.rows, hasHeaderBox.checked);
        const mapped = (field) => (csv.choices[field] === undefined
            ? detected[field].length > 0
            : csv.choices[field] !== null);

        if (!(mapped('name') || mapped('lastName')) || !mapped('phone')) {
            clearPreview();
            columnsPanel.open = true;
            showMessage('Elige qué columnas tienen el nombre y el teléfono.', 'warning');
            return;
        }
        showPreview(csvContacts(csv.rows, hasHeaderBox.checked, csv.choices));
        // Si ningún contacto sirve, lo más probable es que falte corregir una columna
        if (items.length && items.every(item => item.error)) columnsPanel.open = true;
    }

    function startCsv(table) {
        if (table.rows.length === 0) {
            showPreview([]);
            return;
        }
        csv = { rows: table.rows, choices: {} };
        hasHeaderBox.checked = table.hasHeader;
        buildMapping();
        columnsPanel.classList.remove('d-none');
        showCsvPreview();
    }

    mapping.addEventListener('change', (e) => {
        const { field } = e.target.dataset;
        const { value } = e.target;
        if (value === 'auto') delete csv.choices[field];
        else csv.choices[field] = value === 'none' ? null : Number(value);
        showCsvPreview();
    });

    hasHeaderBox.addEventListener('change', () => {
        csv.choices = {};
        buildMapping();
        showCsvPreview();
    });

    async function readFile(file) {
        if (file.size > MAX_FILE_BYTES) throw new Error('El archivo supera los 10 MB. Divídelo en partes más chicas.');
        const text = decodeText(await file.arrayBuffer());
        if (/BEGIN:VCARD/i.test(text)) return { contacts: parseVCard(text) };
        if (/\.(csv|txt|tsv)$/i.test(file.name)) return { table: openCsv(text) };
        throw new Error('Formato no admitido. Usa un archivo .vcf o .csv.');
    }

    fileInput.addEventListener('change', async () => {
        const file = fileInput.files[0];
        if (!file) return;
        clearColumns();
        try {
            const { contacts, table } = await readFile(file);
            if (table) startCsv(table);
            else showPreview(contacts);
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
                clearColumns();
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
        // Al desmarcar se limpia todo, incluidos los repetidos marcados a mano
        const boxes = selectAll.checked ? newCheckboxes() : checkboxes();
        boxes.forEach(box => { box.checked = selectAll.checked; });
        updateSelection();
    });
    rows.addEventListener('change', updateSelection);

    function setImporting(value) {
        importing = value;
        fileInput.disabled = value;
        columnsFields.disabled = value;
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
        const retry = failed || pending ? 'Vuelve a cargar el archivo para reintentar: los ya importados aparecerán como repetidos.' : '';

        reset();
        showMessage([...summary, retry].filter(Boolean).join('\n'), failed || pending ? 'warning' : 'success');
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
