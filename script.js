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
