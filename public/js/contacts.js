// contacts.js
import { _supabase, getCurrentUser } from "./supabase.js";
import { showAlert } from "./header.js";
import { escapeHtml } from "./escape.js";
import { initImport } from "./import.js";
import { fetchListContacts, isNetworkError, contactsKey, LISTS_KEY } from "./offline-sync.js";
import { putSnapshot } from "./offline-store.js";
import { initOfflineMode, readOffline, enterOfflineView, isOfflineView } from "./offline-ui.js";

let allContacts = []; // Store all contacts
let currentListId = null;
let currentUser;
let userPermissions = 'write'; // Default to write permission for owner

function applyPermissions() {
    // Hide "Add Contact" button for read-only users
    if (userPermissions === 'read') {
        ['addContact', 'importContacts'].forEach(id => {
            const button = document.getElementById(id);
            if (button) button.style.display = 'none';
        });
    }
}

async function fetchContacts() {
    try {
        const { contacts, permissions } = await fetchListContacts(currentListId, currentUser.id);
        if (permissions) userPermissions = permissions;

        allContacts = contacts;
        displayContacts(allContacts);
        applyPermissions();

        // Copia cifrada para ver sin conexión (si el modo sin conexión está activo y desbloqueado)
        if (currentListId) {
            putSnapshot(contactsKey(currentListId), { contacts, permissions })
                .catch(error => console.warn('Sync offline:', error.message));
        }
    } catch (error) {
        if (isNetworkError(error) && currentListId) {
            const snap = await readOffline(contactsKey(currentListId));
            if (snap) {
                enterOfflineView(snap.savedAt);
                userPermissions = 'read'; // sin conexión no se edita
                allContacts = snap.data.contacts;
                displayContacts(allContacts);
                applyPermissions();
            }
            return;
        }
        console.error('Error fetching contacts:', error.message);
        Swal.fire('Error', 'Ocurrió un error al cargar los contactos.', 'error');
    }
}

// Número para wa.me: solo dígitos y con código de país. Devuelve null si está incompleto.
function whatsappNumber(phone) {
    const value = String(phone ?? '').trim();
    const digits = value.replace(/\D/g, '');
    if (value.startsWith('+')) return digits.length >= 10 ? digits : null;
    if (digits.startsWith('54') && (digits.length === 12 || digits.length === 13)) return digits;
    // Sin código de país se asume un celular argentino: característica + número (10 dígitos)
    const local = digits.replace(/^0/, '');
    return local.length === 10 && !local.startsWith('15') ? `549${local}` : null;
}

function displayContacts(contacts) {
    const contactList = document.getElementById('contactList');
    contactList.innerHTML = '';

    if (contacts.length === 0) {
        const message = allContacts.length === 0
            ? 'Esta lista aún no tiene contactos.'
            : 'No se encontraron contactos para tu búsqueda.';
        contactList.innerHTML = `<p class="col-12 text-center text-muted py-5">${message}</p>`;
        return;
    }

    contacts.forEach(contact => {
        // The edit/delete buttons section with permission check
        const actionButtons = userPermissions === 'read' 
            ? '' 
            : `<div class="mt-4">
                 <button class="btn btn-sm btn-outline-primary me-2 edit-contact" data-id="${escapeHtml(contact.id)}"><i class="fas fa-user-edit"></i> Editar</button>
                 <button class="btn btn-sm btn-outline-danger delete-contact" data-id="${escapeHtml(contact.id)}"><i class="fas fa-trash"></i> Borrar</button>
               </div>`;
               
        const whatsapp = whatsappNumber(contact.phone);

        const contactCard = `
            <div class="col-lg-4">
                <div class="card card-contact">
                    <div class="card-header">
                        <div>
                            <h4 class="card-title">${escapeHtml(contact.name)}</h4>
                            <span>${escapeHtml(contact.description) || '<span class="n_a">Sin descripción<span>'}</span>
                        </div>                    
                        <a class="contact-icon" data-bs-toggle="collapse" href="#collapse${escapeHtml(contact.id)}" role="button" aria-expanded="false" aria-controls="collapse${escapeHtml(contact.id)}">
                            <i class="fa fa-address-card"></i>
                        </a>
                    </div>               
                    <div class="card-body">
                        <div class="collapse pt-3" id="collapse${escapeHtml(contact.id)}">
                            <div class="mb-3">
                                <i class="bi bi-phone me-2"></i>${escapeHtml(contact.phone) || '<span class="n_a">N/A<span>'}
                                ${whatsapp ? `<a href="https://wa.me/${whatsapp}" target="_blank" rel="noopener" aria-label="Enviar WhatsApp"><i class="fab fa-whatsapp fs-4 float-end"></i></a>` : ''}
                            </div>
                            <div class="mb-3">
                                <i class="bi bi-envelope me-2"></i>${escapeHtml(contact.email) || '<span class="n_a">N/A<span>'}
                                ${contact.email ? `<a href="mailto:${escapeHtml(contact.email)}" aria-label="Enviar email"><i class="fa fa-envelope fs-4 float-end"></i></a>` : ''}
                            </div>
                            <div class="mb-3">
                                <i class="bi bi-building me-2"></i>${escapeHtml(contact.company) || '<span class="n_a">N/A<span>'}
                            </div>
                            <div class="mb-3">
                                <i class="bi bi-pin-map me-2"></i>${escapeHtml(contact.address) || '<span class="n_a">N/A<span>'}
                            </div>
                            ${actionButtons}
                        </div>
                    </div>
                </div>
            </div>
        `;
        contactList.innerHTML += contactCard;
    });
}

function filterContacts(searchTerm) {
    searchTerm = searchTerm.toLowerCase();
    // En teléfonos se comparan solo los dígitos, sin espacios, guiones ni "+"
    const digits = searchTerm.replace(/[\s()+-]/g, '');
    const isPhoneSearch = /^\d+$/.test(digits);
    return allContacts.filter(contact => 
        contact.name.toLowerCase().includes(searchTerm) ||
        (isPhoneSearch && contact.phone && contact.phone.replace(/\D/g, '').includes(digits)) ||
        (contact.description && contact.description.toLowerCase().includes(searchTerm)) ||
        (contact.email && contact.email.toLowerCase().includes(searchTerm)) ||
        (contact.company && contact.company.toLowerCase().includes(searchTerm)) ||
        (contact.address && contact.address.toLowerCase().includes(searchTerm))
    );
}

function showContactModal(contact = null) {
    document.getElementById('editContactForm').reset();
    document.getElementById('editContactId').value = contact ? contact.id : '';
    document.getElementById('editName').value = contact ? contact.name : '';
    document.getElementById('editDescription').value = contact ? contact.description : '';
    document.getElementById('editPhone').value = contact ? contact.phone : '';
    document.getElementById('editEmail').value = contact ? contact.email : '';
    document.getElementById('editCompany').value = contact ? contact.company : '';
    document.getElementById('editAddress').value = contact ? contact.address : '';

    document.getElementById('editContactModalLabel').innerText = contact ? "Editar Contacto" : "Nuevo Contacto";
    const editModal = new bootstrap.Modal(document.getElementById('editContactModal'));
    editModal.show();
}

// Client-side validation
function validateContact(contactData) {
    const errors = [];

    const form = document.getElementById('editContactForm');
    if (!form.checkValidity()) {
        form.reportValidity();
        return;
    }
    
    // Required field validation
    if (!contactData.name || (contactData.name.length < 2 || contactData.name.length > 30)) {
        errors.push('Nombre debe tener entre 2 y 30 caracteres.');
    }

    // Email format validation (if provided)
    if (contactData.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactData.email)) {
        errors.push('Formato de email no valido.');
    }

    // Phone format validation (if provided)
    if (contactData.phone) {
        // Check for inner whitespaces
        if (/\s/.test(contactData.phone.trim())) {
            errors.push('El teléfono no puede contener espacios.');
        }
        // Check format
        else if (!/^\+?[\d-]{10,}$/.test(contactData.phone)) {
            errors.push('Formato de teléfono no valido.');
        }
    }

    // Description length validation
    if (contactData.description && contactData.description.length > 30) {
        errors.push('Descripción debe tener menos de 30 caracteres.');
    }

    return {
        isValid: errors.length === 0,
        errors
    };
}

async function saveContact() {
    const contactData = {
        name: document.getElementById('editName').value.trim(),
        description: document.getElementById('editDescription').value.trim(),
        phone: document.getElementById('editPhone').value.trim(),
        email: document.getElementById('editEmail').value.trim(),
        company: document.getElementById('editCompany').value.trim(),
        address: document.getElementById('editAddress').value.trim()
    };

    const validation = validateContact(contactData);
    if (!validation.isValid) {
        Swal.fire('Atención!', validation.errors.join('<br>'), 'warning');
        return;
    }

    try {
        const id = document.getElementById('editContactId').value;
        let result;

        if (id) {
            // Update existing contact
            result = await _supabase
                .from('contacts')
                .update(contactData)
                .eq('id', id);
        } else {
            // Create new contact using the secure function
            if (!currentListId) {
                throw new Error('No list selected');
            }
            
            result = await _supabase
                .rpc('create_contact_in_list', {
                    contact_data: contactData,
                    target_list_id: Number(currentListId)
                });
        }

        if (result.error) throw result.error;

        const editModal = bootstrap.Modal.getInstance(document.getElementById('editContactModal'));
        editModal.hide();
        showAlert(id ? 'Contacto actualizado.' : 'Contacto creado.', 'success');
        await fetchContacts();
    } catch (error) {
        console.error('Error saving contact:', error);
        showAlert('Error al guardar el contacto.', 'error');
    }
}

async function deleteContact(id) {
    try {
        const result = await Swal.fire({
            title: '¿Deseas borrar este contacto?',
            text: "No podrás revertir esta acción",
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#d33',
            cancelButtonColor: '#3085d6',
            confirmButtonText: 'Sí, borrar',
            cancelButtonText: 'Cancelar'
        });

        if (result.isConfirmed) {
            const { error } = await _supabase
                .from('contacts')
                .delete()
                .eq('id', id);

            if (error) throw error;

            await fetchContacts();

            showAlert('Contacto borrado.', 'success');
        }
    } catch (error) {
        console.error('Error deleting contact:', error);
        showAlert('Error al borrar el contacto.', 'error');
    }
}

async function getListName(listID) {
    try {
        if (isOfflineView() || !navigator.onLine) {
            const snap = await readOffline(LISTS_KEY, { silent: true });
            const list = snap?.data?.find(l => String(l.id) === String(listID));
            if (list) {
                document.querySelectorAll(".breadcrumb-item.active").forEach(el => { el.textContent = list.name; });
            }
            return;
        }
      const { data, error } = await _supabase
        .from('contact_lists')
        .select('name')
        .eq('id', listID);
  
      if (error) {
        console.error('Error fetching contact list name:', error);
        return;
      }
  
      if (data.length > 0) {
        document.querySelectorAll(".breadcrumb-item.active").forEach(element => {
            element.textContent = data[0].name;
          });
      } else {
        console.error(`No contact list found with ID ${listID}`);
      }
    } catch (err) {
      console.error('Error in getListName():', err);
    }
  }

document.addEventListener('DOMContentLoaded', async () => {
    currentUser = await getCurrentUser();
    // Get the list ID from the URL parameter
    const urlParams = new URLSearchParams(window.location.search);
    currentListId = urlParams.get('list');

    if (!currentListId) {
        window.location.href = 'lists.html';
    }

    await initOfflineMode(currentUser, () => fetchContacts());
    await fetchContacts();
    if (currentListId) getListName(currentListId);

    const searchInput = document.getElementById('searchInput');
    searchInput.addEventListener('input', (e) => {
        const searchTerm = e.target.value;
        const filteredContacts = filterContacts(searchTerm);
        displayContacts(filteredContacts);
    });

    document.getElementById('contactList').addEventListener('click', (e) => {
        // Toda la cabecera de la tarjeta despliega los datos
        const header = e.target.closest('.card-header');
        if (header && !e.target.closest('a, button')) {
            header.querySelector('[data-bs-toggle="collapse"]').click();
            return;
        }

        // Ignore edit/delete clicks if user has read-only access
        if (userPermissions === 'read' && 
            (e.target.closest('.edit-contact') || e.target.closest('.delete-contact'))) {
            e.preventDefault();
            return;
        }
        
        if (e.target.closest('.edit-contact')) {
            const id = e.target.closest('.edit-contact').dataset.id;
            const contact = allContacts.find(c => c.id.toString() === id);
            showContactModal(contact);
        } else if (e.target.closest('.delete-contact')) {
            const id = e.target.closest('.delete-contact').dataset.id;
            deleteContact(id);            
        }
    });

    // Guardar con el botón o con Enter, sin recargar la página ni duplicar el envío
    const saveButton = document.getElementById('saveEditedContact');
    document.getElementById('editContactForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (saveButton.disabled) return;
        saveButton.disabled = true;
        try {
            await saveContact();
        } finally {
            saveButton.disabled = false;
        }
    });

    initImport({
        listId: currentListId,
        getContacts: () => allContacts,
        refresh: async () => {
            await fetchContacts();
            document.getElementById('searchInput').value = '';
        }
    });

    document.getElementById('addContact').addEventListener('click', () => {
        showContactModal();
    });
});