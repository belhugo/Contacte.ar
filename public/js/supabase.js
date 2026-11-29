import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

// Create a single supabase client for interacting with your database
const _supabase = createClient('https://tvmzfozancbscimjczfs.supabase.co/', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR2bXpmb3phbmNic2NpbWpjemZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3MjY5NTMwMDAsImV4cCI6MjA0MjUyOTAwMH0.m_52B2ahY9poWjCkThtnIuO7hXxGvE8XXXckXw86vZQ')

//console.log('Supabase Instance: ', _supabase)

// Enhanced signup with better error handling
async function signUp(email, pass, fullName) {
  try {
    const { data, error } = await _supabase.auth.signUp({
      email,
      password: pass,
      options: {
        data: { full_name: fullName }
      }
    });

    if (error) throw error;

    return {
      success: true,
      message: 'Usuario registrado correctamente!',
      user: data.user
    };
  } catch (error) {
    console.error('Error signing up:', error);
    return {
      success: false,
      message: 'Ocurrió un error durante el registro!'
    };
  }
}

// Enhanced login with better error handling
async function logIn(email, pass) {
  try {
    const { data, error } = await _supabase.auth.signInWithPassword({
      email,
      password: pass
    });

    if (error) throw error;

    return {
      success: true,
      message: 'Ingreso exitoso!',
      user: data.user
    };
  } catch (error) {
    console.error('Error logging in:', error);
    return {
      success: false,
      message: 'Email o contraseña no validos!'
    };
  }
}

// Enhanced logout with better error handling
async function logOut() {
  try {
    const { error } = await _supabase.auth.signOut();
    if (error) throw error;

    window.location.href = './auth/auth-login.html';
    return {
      success: true,
      message: 'Logged out successfully'
    };
  } catch (error) {
    console.error('Error logging out:', error);
    return {
      success: false,
      message: error.message || 'Error during logout'
    };
  }
}

// Enhanced password reset flow
async function resetPass(email) {
  try {
    const { error } = await _supabase.auth.resetPasswordForEmail(email, {
      // Relativo a este archivo, para que funcione en cualquier dominio o carpeta
      redirectTo: new URL('../../auth/auth-update-password.html', import.meta.url).href
    });

    if (error) throw error;

    return {
      success: true,
      message: 'Correo enviado!'
    };
  } catch (error) {
    console.error('Error resetting password:', error);
    return {
      success: false,
      message: 'Error al enviar el correo de recuperación!'
    };
  }
}

// New function to handle password update
async function updatePassword(newPassword) {
  try {
    const { error } = await _supabase.auth.updateUser({
      password: newPassword
    });

    if (error) throw error;

    return {
      success: true,
      message: 'Contraseña actualizada correctamente!'
    };
  } catch (error) {
    console.error('Error updating password:', error);
    return {
      success: false,
      message: 'Error actualizando contraseña!'
    };
  }
}

// Enhanced auth check
const checkAuth = async () => {
  try {
    const { data: { user }, error } = await _supabase.auth.getUser();
    
    if (error || !user) {
      window.location.href = './auth/auth-login.html';
      return false;
    }
    console.log("User is authenticated");
    document.querySelector("#spinner").style.display = "none";
    document.querySelector(".contenido").style.display = "block";
    return true;
  } catch (error) {
    console.error('Auth check error:', error);
    window.location.href = './auth/auth-login.html';
    return false;
  }
};

async function getCurrentUser() {
  try {
    const { data: { user }, error } = await _supabase.auth.getUser();
    if (error) throw error;
    return user;
  } catch (error) {
    console.error('Error getting current user:', error);
    return null;
  }
}

// Initialize auth listeners
const initializeAuth = () => {

  // Las páginas de autenticación no tienen spinner
  const spinner = document.querySelector("#spinner");
  if (spinner) spinner.style.display = "block";

  // // Listen for auth state changes
  // _supabase.auth.onAuthStateChange((event, session) => {
  //   if (event === 'SIGNED_IN') {
  //     console.log('User signed in:', session?.user?.email);
  //   } else if (event === 'SIGNED_OUT') {
  //     console.log('User signed out');
  //   } else if (event === 'PASSWORD_RECOVERY') {
  //     // Redirect to password update page
  //     //window.location.href = './auth/auth-update-password.html';
  //   }
  // });

  // Setup auth check for protected pages
  if (!window.location.pathname.includes('auth')) {
    checkAuth();
    
    const logOutButton = document.getElementById('logOut');
    if (logOutButton) {
      logOutButton.addEventListener('click', logOut);
    }
  }
};

document.addEventListener('DOMContentLoaded', initializeAuth);

export {
  signUp,
  logIn,
  logOut,
  checkAuth,
  getCurrentUser,
  resetPass,
  updatePassword,
  _supabase
};