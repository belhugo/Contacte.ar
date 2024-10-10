// contacts.js
import { _supabase } from "./supabase.js";
let allContacts = []; // Store all contacts

document.addEventListener('DOMContentLoaded', function() {
    fetchContacts();
});

async function fetchContacts() {
    try {
        const { data, error } = await _supabase
            .from('contacts')
            .select('*')
            .order('name', { ascending: true });

        if (error) throw error;

       return data;
    } catch (error) {
        console.error('Error fetching contacts:', error.message);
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
                                    <span>${contact.description || 'No description'}</span>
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
                                    </div>
                                    <div class="mb-3">
                                        <i class="bi bi-building me-2"></i>${contact.company || 'N/A'}
                                    </div>
                                    <div class="mb-3">
                                        <i class="bi bi-pin-map me-2"></i>${contact.address || 'N/A'}
                                    </div>
                                    <div class="mt-4">
                                        <button class="btn btn-primary me-2 edit-contact" data-id="${contact.id}"><i class="fas fa-edit"></i> Edit</button>
                                        <button class="btn btn-danger delete-contact" data-id="${contact.id}"><i class="fas fa-trash"></i> Delete</button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                `;
                contactList.innerHTML += contactCard;
            });
}

 // Function to filter contacts based on search input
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

// Function to edit a contact
function editContact(id) {
    const contact = allContacts.find(c => c.id.toString() === id);
    if (contact) {
        document.getElementById('editContactId').value = contact.id;
        document.getElementById('editName').value = contact.name || '';
        document.getElementById('editDescription').value = contact.description || '';
        document.getElementById('editPhone').value = contact.phone || '';
        document.getElementById('editEmail').value = contact.email || '';
        document.getElementById('editCompany').value = contact.company || '';
        document.getElementById('editAddress').value = contact.address || '';

        const editModal = new bootstrap.Modal(document.getElementById('editContactModal'));
        editModal.show();
    }
}

// Function to save edited contact
async function saveEditedContact() {
    const id = document.getElementById('editContactId').value;
    const updatedContact = {
        name: document.getElementById('editName').value,
        description: document.getElementById('editDescription').value,
        phone: document.getElementById('editPhone').value,
        email: document.getElementById('editEmail').value,
        company: document.getElementById('editCompany').value,
        address: document.getElementById('editAddress').value
    };

    const { data, error } = await _supabase
        .from('contacts')
        .update(updatedContact)
        .eq('id', id);

    if (error) {
        console.error('Error updating contact:', error);
    } else {
        // Update the contact in allContacts
        const index = allContacts.findIndex(c => c.id.toString() === id);
        if (index !== -1) {
            allContacts[index] = { ...allContacts[index], ...updatedContact };
        }

        // Re-render contacts
        displayContacts(allContacts);

        // Close the modal
        const editModal = bootstrap.Modal.getInstance(document.getElementById('editContactModal'));
        editModal.hide();
    }
}

// Function to delete a contact
async function deleteContact(id) {
    const { error } = await _supabase
        .from('contacts')
        .delete()
        .eq('id', id);

    if (error) {
        console.error('Error deleting contact:', error);
    } else {
        // Remove the deleted contact from allContacts
        allContacts = allContacts.filter(contact => contact.id !== id);
        // Refresh the contact list
        displayContacts(allContacts);
    }
}

// Event listeners
document.addEventListener('DOMContentLoaded', async () => {
    allContacts = await fetchContacts();
    displayContacts(allContacts);

    // Set up search functionality
    const searchInput = document.getElementById('searchInput');
    searchInput.addEventListener('input', (e) => {
        const searchTerm = e.target.value;
        const filteredContacts = filterContacts(searchTerm);
        displayContacts(filteredContacts);
    });

    // Event delegation for edit and delete buttons
    document.getElementById('contactList').addEventListener('click', (e) => {
        if (e.target.closest('.edit-contact')) {
            const id = e.target.closest('.edit-contact').dataset.id;
            editContact(id);
        } else if (e.target.closest('.delete-contact')) {
            const id = e.target.closest('.delete-contact').dataset.id;
            deleteContact(id);
        }
    });

    // Save edited contact
    document.getElementById('saveEditedContact').addEventListener('click', saveEditedContact);
});