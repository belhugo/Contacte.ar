const { createClient } = supabase  

// Create a single supabase client for interacting with your database
const _supabase = createClient('https://tvmzfozancbscimjczfs.supabase.co/', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR2bXpmb3phbmNic2NpbWpjemZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3MjY5NTMwMDAsImV4cCI6MjA0MjUyOTAwMH0.m_52B2ahY9poWjCkThtnIuO7hXxGvE8XXXckXw86vZQ')

//console.log('Supabase Instance: ', _supabase)

async function signUp(email, pass, fullName){
  await _supabase.auth.signUp({
    email: email,
    password: pass,
    options: {
      data: {
        full_name: fullName,
      }
    }
  })
  .then(user => {
    console.log('User signed up: ', user);
  })
  .catch(error => {
    console.error('Error signing up: ', error);
  });
}

async function logIn(email, pass) {
  await _supabase.auth.signInWithPassword({
    email: email,
    password: pass
  })
  .then(user => {
    console.log('User logged in: ', user);
    window.location.href = '../lists.html';
  })
  .catch(error => {
    console.error('Error logging in: ', error);

  });
}

async function logOut() {
  await _supabase.auth.signOut()
    .then(() => {
      console.log('User logged out successfully');
      // Remove only the Supabase auth token
      localStorage.removeItem('sb-tvmzfozancbscimjczfs-auth-token');
      // Redirect to login page after successful logout
      window.location.href = './auth/auth-login.html';
    })
    .catch(error => {
      console.error('Error logging out: ', error);
    });
}

const checkAuth = () => {
  // Check if user is logged in (e.g., by checking for a token in localStorage)
  const token = localStorage.getItem('sb-tvmzfozancbscimjczfs-auth-token');
  if (!token) {
      // If no token found, redirect to login page
      window.location.href = './auth/auth-login.html';
  }
  console.log("Auth")
  return true;
};

async function getCurrentUser() {
  const { data: { user } } = await _supabase.auth.getUser();
  //console.table(user);
  return user;
}

// Apply this check to protected pages
document.addEventListener('DOMContentLoaded', () => {
  if (!window.location.pathname.includes('auth')) {
      checkAuth();

      document.getElementById('logOut').addEventListener('click', async () => {
        await logOut();
      });
  }
});

export {signUp, logIn, logOut, checkAuth, getCurrentUser, _supabase}