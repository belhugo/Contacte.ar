// Lectura de archivos de contactos (vCard y CSV) y adaptación a las reglas de la app.
// No depende del navegador ni de Supabase.

const MAX_TEXT = 30; // máximo de nombre y descripción en los formularios

// ---------- Texto ----------

// UTF-8 y, si no es válido (típico de CSV de Excel u Outlook), Windows-1252
export function decodeText(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes);
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder('windows-1252').decode(bytes);
    }
}

const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

// ---------- vCard ----------

// Divide por un separador, ignorando los escapados con "\", y resuelve los escapes
function splitValue(value, separator) {
    const parts = [''];
    for (let i = 0; i < value.length; i++) {
        const char = value[i];
        if (char === '\\' && i + 1 < value.length) {
            const next = value[++i];
            parts[parts.length - 1] += next === 'n' || next === 'N' ? ' ' : next;
        } else if (char === separator) {
            parts.push('');
        } else {
            parts[parts.length - 1] += char;
        }
    }
    return parts;
}

const unescapeValue = (value) => splitValue(value, null)[0];

function decodeQuotedPrintable(value, charset) {
    const bytes = [];
    for (let i = 0; i < value.length; i++) {
        const hex = value.slice(i + 1, i + 3);
        if (value[i] === '=' && /^[0-9a-f]{2}$/i.test(hex)) {
            bytes.push(parseInt(hex, 16));
            i += 2;
        } else {
            bytes.push(...new TextEncoder().encode(value[i]));
        }
    }
    try {
        return new TextDecoder(charset || 'utf-8').decode(new Uint8Array(bytes));
    } catch {
        return new TextDecoder().decode(new Uint8Array(bytes));
    }
}

// Une las líneas partidas: continuación con espacio, o "=" final en quoted-printable (vCard 2.1)
function unfold(text) {
    const lines = [];
    for (const line of text.split(/\r\n|\r|\n/)) {
        const last = lines.length - 1;
        if (last >= 0 && /ENCODING=QUOTED-PRINTABLE/i.test(lines[last]) && lines[last].endsWith('=')) {
            lines[last] = lines[last].slice(0, -1) + line;
        } else if (last >= 0 && /^[ \t]/.test(line)) {
            lines[last] += line.slice(1);
        } else {
            lines.push(line);
        }
    }
    return lines;
}

function parseLine(line) {
    // El valor empieza en el primer ":" que no esté entre comillas
    let quoted = false;
    let colon = -1;
    for (let i = 0; i < line.length; i++) {
        if (line[i] === '"') quoted = !quoted;
        else if (line[i] === ':' && !quoted) { colon = i; break; }
    }
    if (colon < 0) return null;

    const [rawName, ...params] = line.slice(0, colon).split(';');
    const name = rawName.split('.').pop().toUpperCase(); // "item1.TEL" -> "TEL"
    const paramText = params.join(';').toUpperCase();
    let value = line.slice(colon + 1);

    if (paramText.includes('QUOTED-PRINTABLE')) {
        const charset = /CHARSET=([^;]+)/.exec(paramText)?.[1];
        value = decodeQuotedPrintable(value, charset?.toLowerCase());
    }
    return { name, params: paramText, value };
}

export function parseVCard(text) {
    const contacts = [];
    let card = null;
    let depth = 0;

    for (const line of unfold(text)) {
        const property = parseLine(line);
        if (!property) continue;
        const { name, params, value } = property;

        if (name === 'BEGIN' && value.trim().toUpperCase() === 'VCARD') {
            if (depth++ === 0) card = {};
        } else if (name === 'END' && value.trim().toUpperCase() === 'VCARD') {
            if (depth > 0 && --depth === 0) {
                contacts.push(toContact(card));
                card = null;
            }
        } else if (card && depth === 1) {
            (card[name] ||= []).push({ params, value });
        }
    }
    return contacts;
}

function toContact(card) {
    const first = (name) => card[name]?.[0]?.value ?? '';
    // Primero los celulares y los marcados como preferidos
    const ranked = (name) => [...(card[name] || [])]
        .sort((a, b) => score(b.params) - score(a.params))
        .map(item => unescapeValue(item.value));
    const score = (params) => (/CELL|MOBILE|IPHONE/.test(params) ? 2 : 0) + (/PREF/.test(params) ? 1 : 0);

    // N: apellido; nombre; segundo nombre; prefijo; sufijo
    const [family = '', given = '', middle = ''] = splitValue(first('N'), ';');
    // ADR: casilla; complemento; calle; ciudad; provincia; código postal; país
    const address = splitValue(first('ADR'), ';').map(clean).filter(Boolean).join(', ');

    return {
        name: unescapeValue(first('FN')) || [given, middle, family].filter(Boolean).join(' '),
        description: unescapeValue(first('TITLE')),
        phones: ranked('TEL'),
        emails: ranked('EMAIL'),
        company: splitValue(first('ORG'), ';')[0],
        address
    };
}

// ---------- CSV ----------

export function parseCsvRows(text) {
    const source = text.replace(/^﻿/, '');
    // El separador es el más frecuente en la fila de encabezados
    const header = source.split(/\r\n|\r|\n/, 1)[0];
    const separator = [',', ';', '\t']
        .map(s => [s, header.split(s).length])
        .sort((a, b) => b[1] - a[1])[0][0];

    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;

    for (let i = 0; i < source.length; i++) {
        const char = source[i];
        if (quoted) {
            if (char === '"' && source[i + 1] === '"') { field += '"'; i++; }
            else if (char === '"') quoted = false;
            else field += char;
        } else if (char === '"' && field === '') {
            quoted = true;
        } else if (char === separator) {
            row.push(field); field = '';
        } else if (char === '\n' || char === '\r') {
            if (char === '\r' && source[i + 1] === '\n') i++;
            row.push(field); rows.push(row);
            row = []; field = '';
        } else {
            field += char;
        }
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(r => r.some(value => value.trim() !== ''));
}

// "Teléfono móvil" -> "telefono movil"
const normalizeHeader = (value) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Encabezados de Google Contacts, Outlook y planillas propias, en orden de preferencia
const COLUMNS = {
    fullName: ['name', 'full name', 'display name', 'nombre completo', 'nombre y apellido', 'contacto'],
    first: ['first name', 'given name', 'nombre', 'first'],
    middle: ['middle name', 'additional name', 'segundo nombre'],
    last: ['last name', 'family name', 'apellido', 'apellidos', 'last'],
    description: ['organization title', 'organization 1 title', 'job title', 'puesto', 'cargo', 'descripcion', 'description'],
    phones: ['mobile phone', 'telefono movil', 'celular', 'movil', 'phone 1 value', 'phone 2 value', 'phone 3 value',
        'primary phone', 'telefono principal', 'telefono', 'phone', 'whatsapp', 'home phone', 'telefono particular',
        'mobile number', 'mobile', 'phone number', 'numero de telefono', 'business phone', 'work phone',
        'telefono del trabajo', 'other phone', 'numero'],
    emails: ['e mail 1 value', 'e mail 2 value', 'e mail address', 'email address', 'primary email', 'secondary email',
        'email', 'e mail', 'mail',
        'correo', 'correo electronico', 'direccion de correo electronico'],
    company: ['organization name', 'organization 1 name', 'company', 'empresa', 'compania', 'organizacion'],
    address: ['address 1 formatted', 'address', 'direccion', 'domicilio'],
    street: ['home street', 'business street', 'calle', 'calle particular', 'calle del trabajo'],
    city: ['home city', 'business city', 'ciudad', 'localidad', 'ciudad particular']
};

const KNOWN_HEADERS = Object.values(COLUMNS).flat();
const looksLikeEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

// Lee la tabla y deduce si la primera fila son encabezados o ya es un contacto
export function openCsv(text) {
    const rows = parseCsvRows(text);
    const first = rows[0] || [];
    const recognized = first.some(value => KNOWN_HEADERS.includes(normalizeHeader(value)));
    const looksLikeData = first.some(value => normalizePhone(value) || looksLikeEmail(value.trim()));
    return { rows, hasHeader: recognized || !looksLikeData };
}

// Columnas del archivo y las que se reconocen solas para cada campo
export function csvLayout(rows, hasHeader) {
    const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
    const headers = Array.from({ length: width }, (_, i) => (hasHeader ? clean(rows[0]?.[i]) : ''));
    const data = hasHeader ? rows.slice(1) : rows;
    const normalized = headers.map(normalizeHeader);
    const matches = (key) => COLUMNS[key]
        .flatMap(alias => normalized.flatMap((header, i) => (header === alias ? [i] : [])));

    const columns = headers.map((header, i) => ({
        label: header || `Columna ${i + 1}`,
        sample: clean(data.find(row => clean(row[i]))?.[i])
    }));
    const fullName = matches('fullName');
    const address = matches('address');
    const detected = {
        name: fullName.length ? fullName : [...matches('first'), ...matches('middle')],
        lastName: fullName.length ? [] : matches('last'),
        phone: matches('phones'),
        email: matches('emails'),
        company: matches('company'),
        description: matches('description'),
        address: address.length ? address : [...matches('street'), ...matches('city')]
    };
    return { columns, data, detected };
}

/**
 * Convierte las filas en contactos. Para cada campo, choices indica:
 *   sin definir: detección automática; null: no importar; un número: esa columna.
 */
export function csvContacts(rows, hasHeader, choices = {}) {
    const { data, detected } = csvLayout(rows, hasHeader);
    const headers = hasHeader ? (rows[0] || []).map(normalizeHeader) : [];
    const matches = (row, key) => COLUMNS[key]
        .flatMap(alias => headers.flatMap((header, i) => (header === alias ? [row[i]] : [])));

    return data.map(row => {
        // Google separa varios valores de una misma columna con ":::"
        const split = (values) => values
            .flatMap(value => String(value || '').split(':::'))
            .map(clean).filter(Boolean);
        const isAuto = (field) => choices[field] === undefined;
        const all = (field) => {
            if (!isAuto(field)) return choices[field] === null ? [] : split([row[choices[field]]]);
            return split(detected[field].map(i => row[i]));
        };
        const one = (field) => all(field)[0] || '';

        // En automático se prefiere el nombre completo; si está vacío, se arma por partes
        const fullName = split(matches(row, 'fullName'))[0];
        const parts = (...keys) => keys.map(key => split(matches(row, key))[0]).filter(Boolean).join(' ');
        const name = isAuto('name') ? fullName || parts('first', 'middle') : one('name');
        const lastName = isAuto('lastName') ? (isAuto('name') && fullName ? '' : parts('last')) : one('lastName');

        let address = one('address');
        if (isAuto('address')) {
            address = split(matches(row, 'address'))[0]
                || [split(matches(row, 'street'))[0], split(matches(row, 'city'))[0]].filter(Boolean).join(', ');
        }

        return {
            name: [name, lastName].filter(Boolean).join(' '),
            description: one('description'),
            phones: all('phone'),
            emails: all('email'),
            company: one('company'),
            address
        };
    });
}

// ---------- Reglas de la app ----------

// Deja solo dígitos y el "+" inicial. Devuelve '' si no es un teléfono válido.
export function normalizePhone(value) {
    const phone = String(value ?? '').trim()
        .replace(/^tel:/i, '')
        .replace(/[\s().\- ‐-―‪-‮⁦-⁩]/g, '')
        .replace(/^00/, '+');
    return /^\+?\d{10,15}$/.test(phone) ? phone : '';
}

// Dos números son el mismo si coinciden sus últimos 10 dígitos
export const phoneKey = (value) => String(value ?? '').replace(/\D/g, '').slice(-10);

const shorten = (value) => Array.from(value).slice(0, MAX_TEXT).join('').trim();

/**
 * Valida y adapta los contactos leídos. Cada resultado indica:
 *   data: lo que se guardaría; error: por qué no se puede importar;
 *   notes: ajustes hechos; duplicate: si el teléfono ya existe.
 */
export function prepareContacts(contacts, existing = []) {
    const inList = new Set(existing.map(c => phoneKey(c.phone)).filter(Boolean));
    const inFile = new Set();

    return contacts.map(contact => {
        const notes = [];
        const fullName = clean(contact.name);
        const phone = (contact.phones || []).map(normalizePhone).find(Boolean) || '';
        const email = (contact.emails || []).map(clean).find(looksLikeEmail) || '';
        const description = clean(contact.description);

        const data = {
            name: shorten(fullName),
            description: shorten(description),
            phone,
            email,
            company: clean(contact.company),
            address: clean(contact.address)
        };

        let error = '';
        if (data.name.length < 2) error = 'Sin nombre';
        else if (!phone) {
            error = (contact.phones || []).some(p => clean(p))
                ? 'Teléfono incompleto o no válido (mínimo 10 dígitos)'
                : 'Sin teléfono';
        }

        if (!error) {
            if (data.name !== fullName) notes.push('Nombre acortado');
            if (data.description !== description) notes.push('Descripción acortada');
            if (!email && (contact.emails || []).some(e => clean(e))) notes.push('Email no válido, se omite');
        }

        let duplicate = '';
        if (!error) {
            const key = phoneKey(phone);
            if (inList.has(key)) duplicate = 'Ya está en la lista';
            else if (inFile.has(key)) duplicate = 'Repetido en el archivo';
            inFile.add(key);
        }

        return { data, error, notes, duplicate };
    });
}
