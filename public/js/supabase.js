import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { wipe as wipeOfflineData } from './offline-store.js';

// Create a single supabase client for interacting with your database
const _supabase = createClient('https://tvmzfozancbscimjczfs.supabase.co/', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR2bXpmb3phbmNic2NpbWpjemZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3MjY5NTMwMDAsImV4cCI6MjA0MjUyOTAwMH0.m_52B2ahY9poWjCkThtnIuO7hXxGvE8XXXckXw86vZQ')

//console.log('Supabase Instance: ', _supabase)

// Service worker: app shell para uso sin conexión (idempotente si la página ya lo registró)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(new URL('../../sw-offline.js', import.meta.url).href)
      .catch((err) => console.log('Service worker not registered', err));
  });
}

// Al cerrar sesión se borran los datos guardados para uso sin conexión
_supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') wipeOfflineData();
});

// Error de red (sin conexión o servidor inalcanzable), distinto de una sesión rechazada
function isNetworkAuthError(error) {
  return !navigator.onLine || /AuthRetryableFetchError|Failed to fetch|NetworkError|Load failed/i.test(`${error?.name} ${error?.message}`);
}

// Usuario de la sesión guardada en el dispositivo (sin consultar al servidor)
function getStoredUser() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
        const stored = JSON.parse(localStorage.getItem(key));
        if (stored?.user?.id) return stored.user;
      }
    }
  } catch { /* almacenamiento no disponible */ }
  return null;
}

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
    // Primero se borran los datos guardados en el dispositivo
    await wipeOfflineData();
    const { error } = await _supabase.auth.signOut();
    if (error) {
      // Sin conexión no se puede avisar al servidor: igual se cierra la sesión en este dispositivo
      if (!isNetworkAuthError(error)) throw error;
      await _supabase.auth.signOut({ scope: 'local' });
    }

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
    // Sin conexión y con sesión guardada: se entra enseguida, sin esperar a que la red falle
    if (!navigator.onLine && getStoredUser()) {
      document.querySelector("#spinner").style.display = "none";
      document.querySelector(".contenido").style.display = "block";
      return true;
    }
    let result;
    try {
      result = await withTimeout(_supabase.auth.getUser());
    } catch (error) {
      result = { data: { user: null }, error };
    }
    const { data: { user }, error } = result;

    // Sin conexión: se deja entrar con la sesión guardada (solo para ver datos guardados)
    if (error && isNetworkAuthError(error) && getStoredUser()) {
      console.log("Offline: using stored session");
      document.querySelector("#spinner").style.display = "none";
      document.querySelector(".contenido").style.display = "block";
      return true;
    }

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

// Tope de espera para consultas al servidor: con red inestable ("lie-fi") fetch puede colgarse
// mucho tiempo antes de fallar; pasado este tiempo se usa lo guardado en el dispositivo.
const NETWORK_TIMEOUT_MS = 4000;
function withTimeout(promise, ms = NETWORK_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('Failed to fetch (timeout)'), { name: 'AuthRetryableFetchError' })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function getCurrentUser() {
  // Sin conexión: se usa la sesión guardada sin esperar a la red
  if (!navigator.onLine) {
    const stored = getStoredUser();
    if (stored) return stored;
  }
  try {
    const { data: { user }, error } = await withTimeout(_supabase.auth.getUser());
    if (error) {
      if (isNetworkAuthError(error)) return getStoredUser();
      throw error;
    }
    return user;
  } catch (error) {
    if (isNetworkAuthError(error)) return getStoredUser();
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
  withTimeout,
  _supabase
};