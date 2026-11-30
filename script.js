const modal = document.getElementById('modal');
const loginForm = document.getElementById('login-form');
const signupForm = document.getElementById('signup-form');
const accountButtons = document.getElementById('account-buttons');



function openModal(which) {
    modal.hidden = false;
    loginForm.hidden = which !== 'login';
    signupForm.hidden = which !== 'signup';
    document.getElementById('login-error').textContent = ''
    document.getElementById('signup-error').textContent = ''
}

function closeModal() {
    modal.hidden = true;
}

document.getElementById('open-login').addEventListener('click', () => openModal('login'));
document.getElementById('open-signup').addEventListener('click', () => openModal('signup'));
document.getElementById('modal-close').addEventListener('click', closeModal);
modal.addEventListener('click', e => {if (e.target == modal) closeModal(); });
document.addEventListener('keydown', e => {if (e.key === 'Escape') closeModal(); });
document.getElementById('to-signup').addEventListener('click', e => { e.preventDefault(); openModal('signup'); });
document.getElementById('to-login').addEventListener('click', e => { e.preventDefault(); openModal('login'); });

function getUsers() {
    try { return JSON.parse(localStorage.getItem('users')) || []; }
    catch { return[];}
}

function showLoggedIn(user) {
    accountButtons.innerHTML = 
    `<h2 class = sidebarlink >Welcome, ${user.name} </h2> <button class="tab" id="logout-button">Log Out</button>`;
    document.getElementById('logout-button').addEventListener('click', logout);
}

function logout() {
    localStorage.removeItem('currentUser');
    location.reload();
}

signupForm.addEventListener('submit', e=> {
    e.preventDefault();
    const name = document.getElementById('signup-username').value.trim();
    const email = document.getElementById('signup-email').value.trim().toLowerCase();
    const pass = document.getElementById('signup-password').value;
    const pass2 = document.getElementById('signup-password2').value;
    const error = document.getElementById('signup-error');

    if (pass !== pass2) {
        error.textContent = "Passwords do not match";
        return;
    }
     
    if (pass.includes(" ")) {
        error.textContent = "Passwords should not have spaces";
        return;
    }
    
    const users = getUsers();
    if (users.some( u=> u.email === email)) {
        error.textContent = 'An account has already been registered under that email!';
        return;
    }

    const user = {name, email, pass};
    users.push(user);
    localStorage.setItem('users', JSON.stringify(users));
    localStorage.setItem('currentUser', JSON.stringify(user))
    showLoggedIn(user);
    closeModal();
    signupForm.reset();
});

loginForm.addEventListener( 'submit', e=> {
    e.preventDefault();
    const email= document.getElementById('login-email').value.trim().toLowerCase();
    const pass = document.getElementById('login-password').value;
    const error = document.getElementById('login-error');
    const user = getUsers().find(u =>u.email === email);

    if (!user || user.pass !== pass) {
        error.textContent = 'Incorrect email or password'; return;
    }

    localStorage.setItem('currentUser', JSON.stringify(user));
    showLoggedIn(user);
    closeModal();
    loginForm.reset();
})

try {
    const saved = JSON.parse(localStorage.getItem('currentUser'));
    if (saved) showLoggedIn(saved);
} catch{}

