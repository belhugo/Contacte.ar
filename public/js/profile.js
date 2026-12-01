import { _supabase, getCurrentUser } from "./supabase.js";
import { showAlert } from "./header.js";
let currentUser;

// DOM Elements
const elements = {
    profileCard: {
        avatar: document.querySelector('.avatar-2xl img'),
        name: document.querySelector('.avatar-2xl + h3'),
        initialsContainer: document.querySelector('#divAvatar'),
        email: document.querySelector('#userEmail'),
        editButton: document.querySelector('#editarBtn'),
        deleteButton: document.querySelector('#borrarBtn')
    },
    passwordForm: {
        newPassword: document.querySelector('#password'),
        confirmPassword: document.querySelector('#confirm_password'),
        updateButton: document.querySelector('#updatePassBtn')
    }
};

// Update elements object with modal elements
elements.modal = {
    container: document.getElementById('editProfileModal'),
    nameInput: document.getElementById('modalNameInput'),
    emailInput: document.getElementById('modalEmailInput'),
    saveButton: document.getElementById('saveProfileBtn')
};

// File input for avatar upload
const fileInput = createFileInput();

// Avatar Management Functions
function updateAvatar(fullName, avatarUrl) {
    const profileImage = document.getElementById('profileImage');
    const initialsContent = document.getElementById('initialsContent');
    const userAvatar = document.getElementById('userAvatar');
    
    if (avatarUrl) {
        profileImage.src = avatarUrl;
        profileImage.style.display = 'flex';
        initialsContent.style.display = 'none';
        
        profileImage.onerror = () => {
            profileImage.style.display = 'none';
            userAvatar.classList.add("bg-primary");
            initialsContent.style.display = 'flex';
            initialsContent.textContent = getInitials(fullName);
        };
    } else {
        profileImage.style.display = 'none';
        userAvatar.classList.add("bg-primary");
        initialsContent.style.display = 'flex';
        initialsContent.textContent = getInitials(fullName);
    }
}

function getInitials(fullName) {
    return fullName
        .split(' ')
        .map(word => word[0])
        .join('')
        .toUpperCase()
        .slice(0, 2);
}

function updateProfileCard(fullName, avatarUrl) {
    if (elements.profileCard.name) {
        elements.profileCard.name.textContent = fullName;
    }

    if (elements.profileCard.avatar) {
        if (avatarUrl) {
            elements.profileCard.avatar.src = avatarUrl;
            elements.profileCard.avatar.style.display = 'block';
            elements.profileCard.avatar.onerror = () => showInitials(fullName);
        } else {
            showInitials(fullName);
        }
    }
}

function showInitials(fullName) {
    if (!elements.profileCard.initialsContainer) return;

    elements.profileCard.avatar.style.display = 'none';
    
    const existingInitials = elements.profileCard.initialsContainer.querySelector('.avatar-initials');
    if (existingInitials) {
        existingInitials.remove();
    }

    const initialsDiv = document.createElement('div');
    initialsDiv.className = 'avatar-initials';
    initialsDiv.textContent = getInitials(fullName);
    elements.profileCard.initialsContainer.appendChild(initialsDiv);
}

// Profile Loading and Update Functions
async function loadProfile(userID) {
    try {
        const { data, error } = await _supabase
            .from('profiles')
            .select('full_name, avatar_url, email')
            .eq('id', userID)
            .single();
        
        if (error) throw error;
        
        if (data) {
            // Update modal form
            elements.modal.nameInput.value = data.full_name;
            
            // Update profile display
            elements.profileCard.name.textContent = data.full_name;
            elements.profileCard.email.textContent = data.email;
            
            updateAvatar(data.full_name, data.avatar_url);
            updateProfileCard(data.full_name, data.avatar_url);
        }
    } catch (error) {
        console.error('Error loading profile:', error);
        showAlert('Error loading profile data', 'error');
    }
}

async function handleProfileSave() {
    const fullName = elements.modal.nameInput.value;

    if(!fullName || fullName.length < 2 || fullName.length > 30){
        Swal.fire('Atención!','Su nombre debe tener entre 2 y 30 caracteres.', 'warning');
        return;
    }

    try {               
        const updates = {
            full_name: elements.modal.nameInput.value,
            //email: elements.modal.emailInput.value,
            updated_at: new Date()
        };

        const { error } = await _supabase
            .from('profiles')
            .update(updates)
            .eq('id', currentUser.id);

        if (error) throw error;
        
        // Update displays
        elements.profileCard.name.textContent = updates.full_name;
        //elements.profileCard.email.textContent = updates.email;
        
        // Close modal
        const modal = bootstrap.Modal.getInstance(elements.modal.container);
        modal.hide();
        
        showAlert('Perfil actualizado correctamente!', 'success');
        
    } catch (error) {
        console.error('Error updating profile:', error);
        showAlert('Error actualizando el perfil!', 'error');
    } finally {
        loadProfile(currentUser.id);
    }
}

// Password Management
async function handlePasswordUpdate(event) {
    event.preventDefault();
    
    const newPassword = elements.passwordForm.newPassword.value;
    const confirmPassword = elements.passwordForm.confirmPassword.value;

    if (newPassword.length < 8) {
        showAlert('Ingrese al menos 8 caracteres!');
        return;
    }
    
    if (newPassword !== confirmPassword) {
        showAlert('Las contraseñas no coinciden!');
        return;
    }
    
    try {
        
        const { error } = await _supabase.auth.updateUser({
            password: newPassword
        });
        
        if (error) throw error;
        
        // Clear form
        elements.passwordForm.newPassword.value = '';
        elements.passwordForm.confirmPassword.value = '';
        
        showAlert('Contraseña actualizada correctamente!', 'success');
        
    } catch (error) {
        console.error('Error updating password:', error);
        showAlert('Error actualizando contraseña', 'error');
    } finally {
        
    }
}

// Borra todas las fotos que el usuario subió, no solo la que usa ahora
async function deleteAvatarFiles(userId) {
    const avatars = _supabase.storage.from('avatars');

    // La foto actual se borra aunque el almacenamiento no permita listar la carpeta
    const { data: profile } = await _supabase
        .from('profiles')
        .select('avatar_url')
        .eq('id', userId)
        .single();
    const current = profile?.avatar_url?.split('/').pop();
    if (current) {
        const { error } = await avatars.remove([`${userId}/${current}`]);
        if (error) throw error;
    }

    // La lista llega por tandas: se repite hasta que no quede nada por borrar
    let removed;
    do {
        const { data: files, error: listError } = await avatars.list(userId, { limit: 100 });
        if (listError) throw listError;
        if (!files.length) return;

        const { data, error } = await avatars.remove(files.map(file => `${userId}/${file.name}`));
        if (error) throw error;
        removed = data.length;
    } while (removed > 0);
}

// Avatar Upload Functions
function createFileInput() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.display = 'none';
    document.body.appendChild(input);
    return input;
}

async function handleAvatarUpload(event) {
    const file = event.target.files[0];
    if (!file) return;

    // Validate file type
    if (!file.type.match('image.*')) {
        showAlert('Please upload an image file', 'error');
        return;
    }
    
    // Validate file size (e.g., 5MB limit)
    if (file.size > 5 * 1024 * 1024) {
        showAlert('File size must be less than 5MB', 'error');
        return;
    }

    // First, let's check the current user and session
    const { data: { session }, error: sessionError } = await _supabase.auth.getSession();
    console.log('Current session:', session);
    console.log('Current user:', currentUser);

    try {
        const fileExt = file.name.split('.').pop();
        const fileName = `${Date.now()}.${fileExt}`;
        const filePath = `${currentUser.id}/${fileName}`;

        console.log('Attempting to upload file to path:', filePath);

        // Try to upload the file
        const { error: uploadError } = await _supabase.storage
            .from('avatars')
            .upload(filePath, file, { upsert: true });

        if (uploadError) {
            console.log('Upload error:', uploadError);
            throw uploadError;
        }

        console.log('File uploaded successfully');

        // Get public URL
        const { data: { publicUrl } } = _supabase.storage
            .from('avatars')
            .getPublicUrl(filePath);

        console.log('Public URL:', publicUrl);

        // Try to update profile
        const updateResult = await _supabase
            .from('profiles')
            .update({ avatar_url: publicUrl })
            .eq('id', currentUser.id);

        console.log('Update result:', updateResult);

        if (updateResult.error) throw updateResult.error;

        updateAvatar(elements.modal.nameInput.value, publicUrl);
        updateProfileCard(elements.modal.nameInput.value, publicUrl);
        showAlert('Avatar updated successfully', 'success');

    } catch (error) {
        console.error('Error uploading avatar:', error);
        console.error('Error details:', error.message);
        showAlert('Error uploading avatar', 'error');
    }
}

async function handleAccountDeletion() {
    // Confirm deletion with user using SweetAlert2
    const result = await Swal.fire({
        title: '¿Estás seguro?',
        text: "Esta acción eliminará permanentemente tu cuenta y todos tus datos. No podrás revertir esto.",
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#d33',
        cancelButtonColor: '#3085d6',
        confirmButtonText: 'Sí, eliminar cuenta',
        cancelButtonText: 'Cancelar'
    });

    if (!result.isConfirmed) return;

    // Ask for password confirmation for extra security
    const passwordResult = await Swal.fire({
        title: 'Confirmar con contraseña',
        text: 'Por favor ingresa tu contraseña para confirmar',
        input: 'password',
        inputPlaceholder: 'Contraseña',
        showCancelButton: true,
        confirmButtonText: 'Confirmar',
        cancelButtonText: 'Cancelar',
        inputValidator: (value) => {
            if (!value) {
                return 'Debes ingresar tu contraseña';
            }
        }
    });

    if (!passwordResult.isConfirmed) return;

    try {
        // Show loading indicator
        Swal.fire({
            title: 'Eliminando cuenta...',
            text: 'Por favor espera mientras eliminamos tus datos',
            allowOutsideClick: false,
            didOpen: () => {
                Swal.showLoading();
            }
        });

        // Verify password by signing in
        const { error: signInError } = await _supabase.auth.signInWithPassword({
            email: currentUser.email,
            password: passwordResult.value
        });

        if (signInError) {
            throw new Error('Contraseña incorrecta');
        }

        // 1. Get all user's contact lists
        const { data: userLists, error: listsError } = await _supabase
            .from('contact_lists')
            .select('id')
            .eq('owner_id', currentUser.id);
            
        if (listsError) throw listsError;
        
        const userListIds = userLists ? userLists.map(list => list.id) : [];
        
        // 2. Delete all avatar files from storage
        await deleteAvatarFiles(currentUser.id);
        
        // 3. Delete shared lists where user is shared_with_id
        const { error: sharedListsError } = await _supabase
            .from('shared_lists')
            .delete()
            .eq('shared_with_id', currentUser.id);
            
        if (sharedListsError) throw sharedListsError;

        // 4. Delete shared lists owned by the user
        if (userListIds.length > 0) {
            const { error: ownedSharedListsError } = await _supabase
                .from('shared_lists')
                .delete()
                .in('list_id', userListIds);
                
            if (ownedSharedListsError) throw ownedSharedListsError;
        }
        
        // 5. Get contact IDs from user's lists
        let contactIdsToDelete = [];
        if (userListIds.length > 0) {
            const { data: listItems, error: listItemsQueryError } = await _supabase
                .from('contact_list_items')
                .select('contact_id')
                .in('list_id', userListIds);
                
            if (listItemsQueryError) throw listItemsQueryError;
            
            contactIdsToDelete = listItems ? [...new Set(listItems.map(item => item.contact_id))] : [];
        }
        
        // 6. Delete contact_list_items for user's lists
        if (userListIds.length > 0) {
            const { error: listItemsError } = await _supabase
                .from('contact_list_items')
                .delete()
                .in('list_id', userListIds);
                
            if (listItemsError) throw listItemsError;
        }
        
        // 7. Delete contacts that were in user's lists
        if (contactIdsToDelete.length > 0) {
            const { error: contactsDeleteError } = await _supabase
                .from('contacts')
                .delete()
                .in('id', contactIdsToDelete);
                
            if (contactsDeleteError) throw contactsDeleteError;
        }
        
        // 8. Delete contact lists
        const { error: contactListsError } = await _supabase
            .from('contact_lists')
            .delete()
            .eq('owner_id', currentUser.id);
            
        if (contactListsError) throw contactListsError;

        // 9. Delete profile record
        const { error: profileDeleteError } = await _supabase
            .from('profiles')
            .delete()
            .eq('id', currentUser.id);
            
        if (profileDeleteError) throw profileDeleteError;

        // 10. Delete auth user account using RPC function
        const { error: userDeleteError } = await _supabase.rpc('delete_user');
        if (userDeleteError) throw userDeleteError;

        // Show success message and redirect to login
        await Swal.fire({
            title: 'Cuenta eliminada',
            text: 'Tu cuenta ha sido eliminada exitosamente',
            icon: 'success',
            confirmButtonText: 'Aceptar'
        });

        // Sign out and redirect to login page
        await _supabase.auth.signOut();
        window.location.href = '../../auth/auth-login.html';
        
    } catch (error) {
        console.error('Error deleting account:', error);
        Swal.fire({
            title: 'Error',
            text: error.message || 'Ha ocurrido un error al eliminar la cuenta',
            icon: 'error'
        });
    }
}

// Event Listeners
function setupEventListeners() {
    // Edit button opens modal
    elements.profileCard.editButton.addEventListener('click', () => {
        const modal = new bootstrap.Modal(elements.modal.container);
        modal.show();
    });

    // Avatar upload
    elements.profileCard.initialsContainer.addEventListener('click', () => {
        fileInput.click();
    });
    fileInput.addEventListener('change', handleAvatarUpload);

    // Save button in modal
    document.getElementById('editProfileForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const saveButton = elements.modal.saveButton;
        if (saveButton.disabled) return;
        saveButton.disabled = true;
        try {
            await handleProfileSave();
        } finally {
            saveButton.disabled = false;
        }
    });

    // Password update
    elements.passwordForm.updateButton.addEventListener('click', handlePasswordUpdate);

    // Delete account button
    elements.profileCard.deleteButton.addEventListener('click', handleAccountDeletion);
}

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
    setupEventListeners();
    currentUser = await getCurrentUser();
    loadProfile(currentUser.id);
});

// Export functions that might be needed elsewhere
export {
    updateAvatar,
    updateProfileCard,
    loadProfile,
    handleProfileSave,
    handleAvatarUpload
};