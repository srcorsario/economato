import { api } from './api.js';

const form = document.getElementById('login-form');
const errorBox = document.getElementById('login-error');
const submit = document.getElementById('login-submit');
const username = document.getElementById('username');
const password = document.getElementById('password');

const params = new URLSearchParams(window.location.search);
const next = params.get('next');
const target = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';

username.focus();

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorBox.classList.remove('show');
  submit.disabled = true;
  submit.textContent = 'Entrando…';

  try {
    await api.post('/api/login', {
      username: username.value.trim(),
      password: password.value,
    });
    window.location.replace(target);
  } catch (error) {
    errorBox.textContent = error.message;
    errorBox.classList.add('show');
    password.value = '';
    password.focus();
    submit.disabled = false;
    submit.textContent = 'Entrar';
  }
});
