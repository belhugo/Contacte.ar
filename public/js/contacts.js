// contacts.js
import { _supabase } from "./supabase.js";
import { showAlert } from "./header.js";

let allContacts = []; // Store all contacts
let currentListId = null;
let currentUser;

async function fetchContacts() {
    try {
        let query = _supabase
            .from('contacts')
            .select(`
                *,
                contact_list_items!inner (
                    list_id
                )
            `)
            .order('name', { ascending: true });

        if (currentListId) {
            query = query.eq('contact_list_items.list_id', currentListId);
        }

        const { data, error } = await query;

        if (error) throw error;

        allContacts = data;
        displayContacts(allContacts);
    } catch (error) {
        console.error('Error fetching contacts:', error.message);
        Swal.fire('Error', 'Ocurrió un error al cargar los contactos.', 'error');
    }
}

function displayContacts(contacts) {
    const contactList = document.getElementById('contactList');
    contactList.innerHTML = '';

    contacts.forEach(contact => {
        const contactCard = `
            <div class="col-lg-4">
                <div class="card card-contact">
                    <div class="card-header">
                        <div>
                            <h4 class="card-title">${contact.name}</h4>
                            <span>${contact.description || '<span class="n_a">Sin descripción<span>'}</span>
                        </div>                    
                        <a class="contact-icon" data-bs-toggle="collapse" href="#collapse${contact.id}" role="button" aria-expanded="false" aria-controls="collapse${contact.id}">
                            <i class="fa fa-address-card"></i>
                        </a>
                    </div>               
                    <div class="card-body">
                        <div class="collapse pt-3" id="collapse${contact.id}">
                            <div class="mb-3">
                                <i class="bi bi-phone me-2"></i>${contact.phone || '<span class="n_a">N/A<span>'}
                                <a href="https://wa.me/${contact.phone}" target="_blank"><i class="fab fa-whatsapp fs-4 float-end"></i></a>
                            </div>
                            <div class="mb-3">
                                <i class="bi bi-envelope me-2"></i>${contact.email || '<span class="n_a">N/A<span>'}
                                ${contact.email ? '<a href="mailto:${contact.email}" target="_blank"><i class="fa fa-envelope fs-4 float-end"></i></a>' : ''}
            
                            </div>
                            <div class="mb-3">
                                <i class="bi bi-building me-2"></i>${contact.company || '<span class="n_a">N/A<span>'}
                            </div>
                            <div class="mb-3">
                                <i class="bi bi-pin-map me-2"></i>${contact.address || '<span class="n_a">N/A<span>'}
                            </div>
                            <div class="mt-4">
                                <button class="btn btn-sm btn-outline-primary me-2 edit-contact" data-id="${contact.id}"><i class="fas fa-user-edit"></i> Editar</button>
                                <button class="btn btn-sm btn-outline-danger delete-contact" data-id="${contact.id}"><i class="fas fa-trash"></i> Borrar</button>
                            </div>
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
    return allContacts.filter(contact => 
        contact.name.toLowerCase().includes(searchTerm) ||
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

    // Validate the contact data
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
            // Add new contact
            result = await _supabase
                .from('contacts')
                .insert([contactData])
                .select();

            // Handle contact list association
            if (result.data && result.data.length > 0 && currentListId) {
                const newContactId = result.data[0].id;
                const listItemResult = await _supabase
                    .from('contact_list_items')
                    .insert([{ contact_id: newContactId, list_id: currentListId }]);
                
                if (listItemResult.error) throw listItemResult.error;
            }
        }

        if (result.error) throw result.error;

        // Close modal and show success message
        const editModal = bootstrap.Modal.getInstance(document.getElementById('editContactModal'));
        editModal.hide();
        showAlert(id ? 'Contacto actualizado.' : 'Contacto creado.', 'success');
        //Swal.fire('Success', id ? 'Contact updated successfully.' : 'Contact created successfully.', 'success');
        
        // Refresh contacts list
        await fetchContacts();
    } catch (error) {
        console.error('Error saving contact:', error);
        showAlert('Error al guardar el contacto.', 'error');
        //Swal.fire('Error', 'An error occurred while saving the contact.', 'error');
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
            element.innerHTML = data[0].name;
          });
      } else {
        console.error(`No contact list found with ID ${listID}`);
      }
    } catch (err) {
      console.error('Error in getListName():', err);
    }
  }

document.addEventListener('DOMContentLoaded', async () => {
    // Get the list ID from the URL parameter
    const urlParams = new URLSearchParams(window.location.search);
    currentListId = urlParams.get('list');

    if (!currentListId) {
        window.location.href = 'lists.html';
    } else {
        getListName(currentListId);
    }

    await fetchContacts();

    const searchInput = document.getElementById('searchInput');
    searchInput.addEventListener('input', (e) => {
        const searchTerm = e.target.value;
        const filteredContacts = filterContacts(searchTerm);
        displayContacts(filteredContacts);
    });

    document.getElementById('contactList').addEventListener('click', (e) => {
        if (e.target.closest('.edit-contact')) {
            const id = e.target.closest('.edit-contact').dataset.id;
            const contact = allContacts.find(c => c.id.toString() === id);
            showContactModal(contact);
        } else if (e.target.closest('.delete-contact')) {
            const id = e.target.closest('.delete-contact').dataset.id;
            
            deleteContact(id);            
        }
    });

    document.getElementById('saveEditedContact').addEventListener('click', saveContact);

    document.getElementById('addContact').addEventListener('click', () => {
        showContactModal();
    });
});