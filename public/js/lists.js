import { _supabase, getCurrentUser } from "./supabase.js";
import { escapeHtml } from "./escape.js";
let currentUser;


function init(){
    
}

document.addEventListener('DOMContentLoaded', async function() {
    currentUser = await getCurrentUser();

    await fetchLists();

    // Event listeners
    // Toda la cabecera de la tarjeta despliega las acciones (el ícono sigue abriendo la lista)
    document.getElementById('listContainer').addEventListener('click', (e) => {
        const header = e.target.closest('.card-header');
        if (header && !e.target.closest('a, button')) {
            header.querySelector('[data-bs-toggle="collapse"]').click();
        }
    });
    document.getElementById('createList').addEventListener('click', () => showListModal());
    // Guardar con el botón o con Enter, sin recargar la página ni duplicar el envío
    const saveButton = document.getElementById('saveList');
    document.getElementById('listForm').addEventListener('submit', async function(e) {
        e.preventDefault();
        if (saveButton.disabled) return;
        saveButton.disabled = true;
        try {
            await saveList();
        } finally {
            saveButton.disabled = false;
        }
    });

    // Update the share form submission handler
    document.getElementById('shareListForm').addEventListener('submit', async function(e) {
        e.preventDefault();
        await shareList();
    });
});

async function fetchLists() {
    try {
        // Fetch lists owned by the current user
        const { data: ownedLists, error: ownedError } = await _supabase
            .from('contact_lists')
            .select('*')
            .eq('owner_id', currentUser.id);

        if (ownedError) throw ownedError;

        // Fetch lists shared with the current user
        const { data: sharedListsData, error: sharedError } = await _supabase
            .from('shared_lists')
            .select(`
                id,
                list_id,
                permissions,
                contact_lists(*)
            `)
            .eq('shared_with_id', currentUser.id);

        if (sharedError) throw sharedError;

        // Process shared lists to flatten the structure
        const sharedLists = sharedListsData.map(item => ({
            ...item.contact_lists,
            isShared: true,
            shareId: item.id,
            permissions: item.permissions
        }));

        // Combine and deduplicate the results
        const combinedLists = [
            ...ownedLists,
            ...sharedLists
        ];

        const uniqueLists = Array.from(new Map(combinedLists.map(list => [list.id, list])).values());

        displayLists(uniqueLists);
    } catch (error) {
        console.error('Error fetching lists:', error.message);
        Swal.fire('Error', 'Ocurrió un error al cargar las listas.', 'error');
    }
}

// Modify the displayLists function to include the leave option for shared lists
function displayLists(lists) {
    const listContainer = document.getElementById('listContainer');
    listContainer.innerHTML = '';
    document.getElementById('noLists').innerHTML = '';

    if(lists.length == 0){
        document.getElementById('noLists').innerHTML = 'Aún no tiene listas de contactos.';
        return;
    }

    lists.forEach(list => {
        const isReadOnly = list.isShared && list.permissions === 'read';
        const listCard = `
            <div class="col-lg-4">
                <div class="card card-list">
                    <div class="card-header">
                        <div>
                            <a data-bs-toggle="collapse" href="#collapse${escapeHtml(list.id)}" role="button" aria-expanded="false" aria-controls="collapse${escapeHtml(list.id)}">
                                <h4 class="card-title">
                                    ${escapeHtml(list.name)}
                                    ${list.isShared ? 
                                        `<span class="ms-2 fs-6">
                                          <i class="fas ${isReadOnly ? 'fa-eye text-info' : 'fa-edit text-success'}" 
                                             title="${isReadOnly ? 'Solo lectura' : 'Edición permitida'}"></i>
                                         </span>` : ''}
                                </h4>
                            </a>
                            <span>${escapeHtml(list.description) || '<span class="n_a">Sin descripción<span>'}</span>
                        </div>
                        <a href="contacts.html?list=${escapeHtml(list.id)}" class="contact-icon"><i class="fa fa-address-book"></i></a>
                    </div>
                    <div class="card-body">
                        <div class="collapse pt-3" id="collapse${escapeHtml(list.id)}">
                            ${!list.isShared ? `
                                <button class="btn btn-sm btn-outline-info share-list" data-id="${escapeHtml(list.id)}">
                                    <i class="fas fa-share-alt"></i> Compartir
                                </button>
                                <button class="btn btn-sm btn-outline-primary edit-list" data-id="${escapeHtml(list.id)}">
                                    <i class="fas fa-edit"></i> Editar
                                </button>
                                <button class="btn btn-sm btn-outline-danger delete-list" data-id="${escapeHtml(list.id)}">
                                    <i class="fas fa-trash"></i> Borrar
                                </button>
                            ` : `
                                ${!isReadOnly ? `
                                    <button class="btn btn-sm btn-outline-primary edit-shared-list" data-id="${escapeHtml(list.id)}">
                                        <i class="fas fa-edit"></i> Editar
                                    </button>
                                ` : ''}
                                <button class="btn btn-sm btn-outline-danger leave-list" data-id="${escapeHtml(list.id)}" data-share-id="${escapeHtml(list.shareId)}">
                                    <i class="fas fa-sign-out-alt"></i> Abandonar Lista
                                </button>
                            `}
                        </div>
                    </div>
                </div>
            </div>
        `;
        listContainer.innerHTML += listCard;
    });

    // Add event listeners
    document.querySelectorAll('.edit-list').forEach(button => {
        button.addEventListener('click', () => showListModal(button.dataset.id));
    });
    document.querySelectorAll('.edit-shared-list').forEach(button => {
        button.addEventListener('click', () => showListModal(button.dataset.id, true));
    });
    document.querySelectorAll('.share-list').forEach(button => {
        button.addEventListener('click', () => showShareModal(button.dataset.id));
    });
    document.querySelectorAll('.delete-list').forEach(button => {
        button.addEventListener('click', () => deleteList(button.dataset.id));
    });
    document.querySelectorAll('.leave-list').forEach(button => {
        button.addEventListener('click', () => leaveSharedList(button.dataset.id, button.dataset.shareId));
    });
}

// Modify the share modal to show current shared users
function showShareModal(listId) {
    document.getElementById('shareListForm').reset();
    document.getElementById('shareListId').value = listId;

    // Add a container for shared users in the modal
    const modalBody = document.querySelector('#shareListModal .modal-body');
    if (!document.getElementById('sharedUsersContainer')) {
        modalBody.innerHTML += `
            <div class="mt-4">
                <h6>Usuarios con acceso:</h6>
                <div id="sharedUsersContainer"></div>
            </div>
        `;
    }

    // Fetch and display current shared users
    fetchSharedUsers(listId)
        .then(users => displaySharedUsers(users, listId, true))
        .catch(error => console.error('Error loading shared users:', error));

    const shareListModal = new bootstrap.Modal(document.getElementById('shareListModal'));
    shareListModal.show();
}

function showListModal(listId = null) {
    document.getElementById('listForm').reset();
    document.getElementById('listId').value = listId || '';
    document.getElementById('listModalLabel').textContent = listId ? 'Editar Lista' : 'Nueva Lista';

    if (listId) {
        // Fetch list details and populate the form
        fetchListDetails(listId);
    }

    const listModal = new bootstrap.Modal(document.getElementById('listModal'));
    listModal.show();
}

async function fetchListDetails(listId) {
    try {
        const { data, error } = await _supabase
            .from('contact_lists')
            .select('*')
            .eq('id', listId)
            .single();

        if (error) throw error;

        document.getElementById('listName').value = data.name;
        document.getElementById('listDescription').value = data.description || '';
    } catch (error) {
        console.error('Error fetching list details:', error);
        Swal.fire('Error', 'Ocurrió un error al cargar los detalles de la lista.', 'error');
    }
}

async function saveList() {

    const listId = document.getElementById('listId').value;
    const listData = {
        name: document.getElementById('listName').value.trim(),
        description: document.getElementById('listDescription').value.trim()
    };

    // Validate the contact data
    const validation = validateList(listData);
    if (!validation.isValid) {
        Swal.fire('Atención!', validation.errors.join('<br>'), 'warning');
        return;
    }

    // Show loading state
    Swal.fire({
        title: 'Guardando...',
        text: 'Por favor, espera.',
        allowOutsideClick: false,
        showConfirmButton: false,
        didOpen: () => {
            Swal.showLoading();
        }
    });

    try {
        let result;
        console.log('List ID:', listId);
        console.log('List Data:', listData);

        if (listId) {
            result = await _supabase
                .from('contact_lists')
                .update(listData)
                .eq('id', listId);
            
            console.log('Update Result:', result);
        } else {
            listData.owner_id = currentUser.id;
            result = await _supabase
                .from('contact_lists')
                .insert([listData]);
            
            console.log('Insert Result:', result);
        }

        if (result.error) throw result.error;

        await fetchLists();
        const listModal = bootstrap.Modal.getInstance(document.getElementById('listModal'));
        listModal.hide();

        Swal.fire('Completado!', listId ? 'Lista actualizada correctamente.' : 'Lista creada correctamente.', 'success');
    } catch (error) {
        console.error('Error saving list:', error);
        Swal.fire({ title: 'Error', text: error.message || 'Ocurrió un error al guardar la lista.', icon: 'error' });
    } finally {
        // Close loading state
        // Swal.close();
    }
}

// Client-side validation
function validateList(listData) {
    const errors = [];

    const form = document.getElementById('listForm');
    if (!form.checkValidity()) {
        form.reportValidity();
        return;
    }
    
    // Required field validation
    if (!listData.name || (listData.name.length < 2 || listData.name.length > 30)) {
        errors.push('Nombre debe tener entre 2 y 30 caracteres.');
    }

    // Description length validation
    if (listData.description && listData.description.length > 30) {
        errors.push('Descripción debe tener menos de 30 caracteres.');
    }

    return {
        isValid: errors.length === 0,
        errors
    };
}


async function shareList() {
    const form = document.getElementById('shareListForm');
    if (!form.checkValidity()) {
        form.reportValidity();
        return;
    }

    const shareData = {
        list_id: document.getElementById('shareListId').value,
        shared_with_email: document.getElementById('shareEmail').value.trim(),
        permissions: document.getElementById('sharePermissions').value,
    };

    try {
        // First, verify if the user exists in your profiles table
        const { data: userData, error: userError } = await _supabase
            .from('profiles')
            .select('id')
            .eq('email', shareData.shared_with_email)
            .single();

        if (userError || !userData) {
            throw new Error('Usuario no encontrado. Debe estar registrado en la aplicación.');
        }

        // Then proceed with sharing
        const { error: shareError } = await _supabase
            .from('shared_lists')
            .insert([{
                list_id: shareData.list_id,
                shared_with_id: userData.id,
                permissions: shareData.permissions
            }]);

        if (shareError) throw shareError;

        // Refresh the shared users list
        const sharedUsers = await fetchSharedUsers(shareData.list_id);
        displaySharedUsers(sharedUsers, shareData.list_id, true);

        // Clear the form
        form.reset();

        Swal.fire('Completado!', 'Lista compartida correctamente.', 'success');
    } catch (error) {
        console.error('Error sharing list:', error);
        Swal.fire({ title: 'Error', text: error.message || 'Ocurrió un error al compartir la lista.', icon: 'error' });
    }
}

async function deleteList(listId) {
    const result = await Swal.fire({
        title: '¿Deseas borrar esta lista?',
        text: "No podrás revertir esta acción",
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#d33',
        cancelButtonColor: '#3085d6',
        confirmButtonText: 'Sí, borrar!',
        cancelButtonText: 'Cancelar'
    });

    if (result.isConfirmed) {
        try {
            const { error } = await _supabase
                .from('contact_lists')
                .delete()
                .eq('id', listId);

            if (error) throw error;

            await fetchLists();
            Swal.fire('Completado!', 'La lista ha sido borrada.', 'success');
        } catch (error) {
            console.error('Error deleting list:', error);
            Swal.fire('Error', 'Ocurrió un error al eliminar la lista.', 'error');
        }
    }
}

// Add these functions to your lists.js file

async function fetchSharedUsers(listId) {
    try {
        const { data, error } = await _supabase
            .from('shared_lists')
            .select(`
                id,
                shared_with_id,
                permissions,
                profiles:shared_with_id (
                    id,
                    email,
                    full_name,
                    avatar_url
                )
            `)
            .eq('list_id', listId);

        if (error) throw error;
        return data;
    } catch (error) {
        console.error('Error fetching shared users:', error);
        throw error;
    }
}

function displaySharedUsers(users, listId, isOwner) {
    const sharedUsersContainer = document.getElementById('sharedUsersContainer');
    const noSharedUsers = document.getElementById('noSharedUsers');
    
    if (!users || users.length === 0) {
        sharedUsersContainer.innerHTML = '';
        noSharedUsers.style.display = 'block';
        return;
    }

    noSharedUsers.style.display = 'none';
    sharedUsersContainer.innerHTML = '';

    users.forEach(user => {
        console.table(user);
        // Handle different possible data structures
        const email = user.profiles?.email || user.user?.email || 'email';
        const name = user.profiles?.full_name || user.user?.full_name || 'Usuario';
        
        const userElement = `
            <div class="shared-user-item d-flex justify-content-between align-items-center mb-2">
                <div class="d-flex align-items-center">
                    <span class="badge ${user.permissions === 'write' ? 'bg-success' : 'bg-info'}" style="height: fit-content;">
                        ${user.permissions === 'write' ? '<i class="fas fa-edit"></i> Editor' : '<i class="fas fa-eye"></i> Lector'}
                    </span>
                    <div>                                       
                    ${name ? `<span class="ms-2">${escapeHtml(name)}</span>` : ''}
                    <small class="text-muted ms-2">(${escapeHtml(email)})</small>    
                    </div>
                </div>
                <div class="actions">
                    ${isOwner ? `
                        <button class="btn btn-sm btn-outline-danger remove-shared-user" 
                                data-share-id="${escapeHtml(user.id)}">
                            <i class="fas fa-user-minus"></i> Eliminar
                        </button>
                    ` : ''}
                </div>
            </div>
        `;
        sharedUsersContainer.innerHTML += userElement;
    });

    // Add event listeners for remove buttons
    document.querySelectorAll('.remove-shared-user').forEach(button => {
        button.addEventListener('click', () => removeSharedUser(button.dataset.shareId));
    });
}

async function removeSharedUser(shareId) {
    const result = await Swal.fire({
        title: '¿Deseas eliminar este usuario compartido?',
        text: "El usuario ya no tendrá acceso a esta lista",
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#d33',
        cancelButtonColor: '#3085d6',
        confirmButtonText: 'Sí, eliminar',
        cancelButtonText: 'Cancelar'
    });

    if (result.isConfirmed) {
        try {
            const { error } = await _supabase
                .from('shared_lists')
                .delete()
                .eq('id', shareId);

            if (error) throw error;

            // Refresh the shared users list
            const listId = document.getElementById('shareListId').value;
            const sharedUsers = await fetchSharedUsers(listId);
            displaySharedUsers(sharedUsers, listId, true);

            Swal.fire('Completado!', 'Usuario eliminado de la lista compartida.', 'success');
        } catch (error) {
            console.error('Error removing shared user:', error);
            Swal.fire('Error', 'Ocurrió un error al eliminar el usuario.', 'error');
        }
    }
}

async function leaveSharedList(listId, shareId) {
    const result = await Swal.fire({
        title: '¿Deseas abandonar esta lista?',
        text: "Perderás el acceso a esta lista compartida",
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#d33',
        cancelButtonColor: '#3085d6',
        confirmButtonText: 'Sí, abandonar',
        cancelButtonText: 'Cancelar'
    });

    if (result.isConfirmed) {
        try {
            // If we have a specific shareId, use it
            let query = _supabase.from('shared_lists').delete();
            
            if (shareId) {
                query = query.eq('id', shareId);
            } else {
                // Fallback to the old way
                query = query.eq('list_id', listId).eq('shared_with_id', currentUser.id);
            }
            
            const { error } = await query;

            if (error) throw error;

            await fetchLists(); // Refresh the lists view
            Swal.fire('Completado!', 'Has abandonado la lista compartida.', 'success');
        } catch (error) {
            console.error('Error leaving shared list:', error);
            Swal.fire('Error', 'Ocurrió un error al abandonar la lista.', 'error');
        }
    }
}

init();