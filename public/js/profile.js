import { _supabase, getCurrentUser } from "./supabase.js";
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
            elements.modal.emailInput.value = data.email;
            
            // Update profile display
            elements.profileCard.name.textContent = data.full_name;
            elements.profileCard.email.textContent = data.email;
            
            updateAvatar(data.full_name, data.avatar_url);
            updateProfileCard(data.full_name, data.avatar_url);
        }
    } catch (error) {
        console.error('Error loading profile:', error);
        showNotification('Error loading profile data', 'error');
    }
}

async function handleProfileSave() {
    try {        
        const updates = {
            full_name: elements.modal.nameInput.value,
            email: elements.modal.emailInput.value,
            updated_at: new Date()
        };

        const { error } = await _supabase
            .from('profiles')
            .update(updates)
            .eq('id', currentUser.id);

        if (error) throw error;
        
        // Update displays
        elements.profileCard.name.textContent = updates.full_name;
        elements.profileCard.email.textContent = updates.email;
        
        // Close modal
        const modal = bootstrap.Modal.getInstance(elements.modal.container);
        modal.hide();
        
        showNotification('Perfil actualizado correctamente!', 'success');
        
    } catch (error) {
        console.error('Error updating profile:', error);
        showNotification('Error actualizando el perfil!', 'error');
    } finally {
        loadProfile(currentUser.id);
    }
}

// Password Management
async function handlePasswordUpdate(event) {
    event.preventDefault();
    
    const newPassword = elements.passwordForm.newPassword.value;
    const confirmPassword = elements.passwordForm.confirmPassword.value;
    
    if (newPassword !== confirmPassword) {
        showNotification('Las contraseñas no coinciden!', 'error');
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
        
        showNotification('Contraseña actualizada correctamente!');
        
    } catch (error) {
        console.error('Error updating password:', error);
        showNotification('Error actualizando contraseña', 'error');
    } finally {
        
    }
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

    try {

        const fileExt = file.name.split('.').pop();
        const fileName = `${Date.now()}.${fileExt}`;
        const filePath = `avatars/${user.id}/${fileName}`;

        const { error: uploadError } = await _supabase.storage
            .from('avatars')
            .upload(filePath, file, { upsert: true });

        if (uploadError) throw uploadError;

        const { data: { publicUrl } } = _supabase.storage
            .from('avatars')
            .getPublicUrl(filePath);

        const { error: updateError } = await _supabase
            .from('profiles')
            .update({ avatar_url: publicUrl })
            .eq('id', user.id);

        if (updateError) throw updateError;

        updateAvatar(elements.modal.nameInput.value, publicUrl);
        updateProfileCard(elements.modal.nameInput.value, publicUrl);
        showNotification('Avatar updated successfully');

    } catch (error) {
        console.error('Error uploading avatar:', error);
        showNotification('Error uploading avatar', 'error');
    } finally {
        
    }
}

// Utility Functions


function showNotification(message, type = 'default') {
    Toastify({
        text: message,
        duration: 3000,
        gravity: "top",
        position: "center",
        backgroundColor: (type === 'success' ? '#4fbe87' : "#f3616d") ,
    }).showToast()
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
    elements.modal.saveButton.addEventListener('click', handleProfileSave);    

    // Password update
    elements.passwordForm.updateButton.addEventListener('click', handlePasswordUpdate);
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