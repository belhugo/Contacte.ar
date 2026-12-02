import { _supabase, getCurrentUser } from "./supabase.js";
let currentUser;


function updateAvatar(fullName, avatarUrl) {
    const profileImage = document.getElementById('profileImage');
    const initialsContent = document.getElementById('initialsContent');
    const userAvatar = document.getElementById('userAvatar');
    
    // Handle profile image
    if (avatarUrl) {
        profileImage.src = avatarUrl;
        profileImage.style.display = 'flex';
        initialsContent.style.display = 'none';
        
        // Handle image load error
        profileImage.onerror = () => {
            profileImage.style.display = 'none';
            userAvatar.classList.add("bg-primary");
            initialsContent.style.display = 'flex';
            initialsContent.textContent = getInitials(fullName);
        };
    } else {
        // Show initials if no avatar URL
        profileImage.style.display = 'none';
        userAvatar.classList.add("bg-primary");
        initialsContent.style.display = 'flex';
        initialsContent.textContent = getInitials(fullName);
    }
}

function getInitials(fullName) {
    return fullName
        .split(' ')
        .filter(Boolean)
        .map(word => word[0])
        .join('')
        .toUpperCase()
        .slice(0, 2);
}

// Example usage with Supabase
async function loadUserProfile(userID) {
    const { data, error } = await _supabase
        .from('profiles')
        .select('full_name, avatar_url')
        .eq('id', userID)
        .single();
    
    if (error) console.error('Error cargando el perfil:', error.message);
    if (data) {
        updateAvatar(data.full_name || '', data.avatar_url);
    }
}

function showAlert(message, type = 'default') {
    Toastify({
        text: message,
        duration: 3000,
        gravity: "top",
        position: "center",
        backgroundColor: (type === 'success' ? '#4fbe87' : "#f3616d") ,
    }).showToast()
}

// Call this when your page loads
document.addEventListener('DOMContentLoaded', async () => {
    currentUser = await getCurrentUser();
    if (!currentUser) return; // sin sesión: no hay perfil que cargar
    loadUserProfile(currentUser.id);

});

export {currentUser, showAlert}