// contacts.js
import { _supabase, checkAuth } from "./supabase.js";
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
                            <span>${contact.description || 'Sin descripción'}</span>
                        </div>                    
                        <a class="contact-icon" data-bs-toggle="collapse" href="#collapse${contact.id}" role="button" aria-expanded="false" aria-controls="collapse${contact.id}">
                            <i class="fa fa-address-card"></i>
                        </a>
                    </div>               
                    <div class="card-body">
                        <div class="collapse pt-3" id="collapse${contact.id}">
                            <div class="mb-3">
                                <i class="bi bi-phone me-2"></i>${contact.phone || 'N/A'}
                                <a href="https://wa.me/${contact.phone}" target="_blank"><i class="fab fa-whatsapp fs-4 float-end"></i></a>
                            </div>
                            <div class="mb-3">
                                <i class="bi bi-envelope me-2"></i>${contact.email || 'N/A'}
                                <a href="mailto:${contact.email}" target="_blank"><i class="fa fa-envelope fs-4 float-end"></i></a>
                            </div>
                            <div class="mb-3">
                                <i class="bi bi-building me-2"></i>${contact.company || 'N/A'}
                            </div>
                            <div class="mb-3">
                                <i class="bi bi-pin-map me-2"></i>${contact.address || 'N/A'}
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

async function saveContact() {
    const form = document.getElementById('editContactForm');
    if (!form.checkValidity()) {
        form.reportValidity();
        return;
    }

    const id = document.getElementById('editContactId').value;
    const contactData = {
        name: document.getElementById('editName').value.trim(),
        description: document.getElementById('editDescription').value.trim(),
        phone: document.getElementById('editPhone').value.trim(),
        email: document.getElementById('editEmail').value.trim(),
        company: document.getElementById('editCompany').value.trim(),
        address: document.getElementById('editAddress').value.trim()
    };

    try {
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

            console.table(result);

            // If a new contact was created and there's a current list, add the contact to that list
            if (result.data && result.data.length > 0 && currentListId) {
                const newContactId = result.data[0].id;
                const listItemResult = await _supabase
                    .from('contact_list_items')
                    .insert([{ contact_id: newContactId, list_id: currentListId }]);
                
                if (listItemResult.error) throw listItemResult.error;
            }
        }

        if (result.error) throw result.error;



        // Refresh contacts
        await fetchContacts();

        // Close the modal
        const editModal = bootstrap.Modal.getInstance(document.getElementById('editContactModal'));
        editModal.hide();
        Swal.fire('Completado!', id ? 'Contacto actualizado correctamente.' : 'Contacto creado correctamente.', 'success');
    } catch (error) {
        console.error('Error saving contact:', error);
        Swal.fire(
            'Error!',
            'Ocurrió un error al guardar el contacto.',
            'error'
        );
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

            Swal.fire(
                'Completado!',
                'Se borró el contacto.',
                'success'
            );
        }
    } catch (error) {
        console.error('Error deleting contact:', error);
        Swal.fire(
            'Error',
            'Ocurrió un error al borrar el contacto.',
            'error'
        );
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
        document.querySelector(".breadcrumb-item.active").innerHTML = data[0].name;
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
        Swal.fire('Error', 'No se ha seleccionado ninguna lista.', 'error');
        return;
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