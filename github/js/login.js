import * as store from './store.js';

const setupPanel = document.getElementById('setup-panel');
const loginPanel = document.getElementById('login-panel');
const setupForm = document.getElementById('setup-form');
const loginForm = document.getElementById('login-form');
const setupError = document.getElementById('setup-error');
const loginError = document.getElementById('login-error');
const setupSubmit = document.getElementById('setup-submit');
const loginSubmit = document.getElementById('login-submit');
const configInfo = document.getElementById('config-info');

function show(element, visible) {
  element.classList.toggle('hidden', !visible);
}

function showError(box, message) {
  box.textContent = message || '';
  box.classList.toggle('show', Boolean(message));
}

function showSetup() {
  show(setupPanel, true);
  show(loginPanel, false);
  showError(setupError, '');
  showError(loginError, '');
  document.getElementById('setup-repo').focus();
}

function showLogin() {
  const config = store.getConfig();
  if (!config) {
    showSetup();
    return;
  }
  show(setupPanel, false);
  show(loginPanel, true);
  showError(setupError, '');
  showError(loginError, '');
  configInfo.textContent = `Datos: ${config.owner}/${config.repo} · rama ${config.branch}`;
  const savedUser = (() => {
    try {
      return localStorage.getItem('economato.github.lastUser') || '';
    } catch {
      return '';
    }
  })();
  const username = document.getElementById('username');
  if (!username.value && savedUser) username.value = savedUser;
  (username.value ? document.getElementById('password') : username).focus();
}

async function init() {
  if (await store.hasSession()) {
    try {
      await store.getMe();
      window.location.replace('index.html');
      return;
    } catch {
      store.logout();
    }
  }
  if (store.getConfig()) showLogin();
  else showSetup();
}

setupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  showError(setupError, '');

  const repoValue = document.getElementById('setup-repo').value.trim();
  const branch = document.getElementById('setup-branch').value.trim();
  const token = document.getElementById('setup-token').value.trim();
  const parts = repoValue.split('/').filter(Boolean);

  if (parts.length !== 2) {
    showError(setupError, 'Escribe el repositorio como usuario/repositorio, por ejemplo srcorsario/economato-data.');
    return;
  }
  if (!token) {
    showError(setupError, 'Falta la clave de GitHub.');
    return;
  }

  setupSubmit.disabled = true;
  const original = setupSubmit.textContent;
  setupSubmit.textContent = 'Conectando…';

  try {
    await store.connect({
      owner: parts[0],
      repo: parts[1],
      branch,
      token,
    });
    document.getElementById('setup-token').value = '';
    showLogin();
  } catch (error) {
    showError(setupError, error.message || 'No se ha podido conectar.');
  } finally {
    setupSubmit.disabled = false;
    setupSubmit.textContent = original;
  }
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  showError(loginError, '');

  loginSubmit.disabled = true;
  const original = loginSubmit.textContent;
  loginSubmit.textContent = 'Entrando…';

  try {
    await store.login(
      document.getElementById('username').value.trim(),
      document.getElementById('password').value,
    );
    try {
      localStorage.setItem('economato.github.lastUser', document.getElementById('username').value.trim());
    } catch {
      /* noop */
    }
    window.location.replace('index.html');
  } catch (error) {
    showError(loginError, error.message || 'No se ha podido entrar.');
    document.getElementById('password').value = '';
    document.getElementById('password').focus();
    loginSubmit.disabled = false;
    loginSubmit.textContent = original;
  }
});

document.getElementById('change-config').addEventListener('click', () => {
  if (!window.confirm('Se borrará la clave de GitHub guardada en este navegador. ¿Continuar?')) return;
  store.disconnect();
  setupForm.reset();
  document.getElementById('setup-repo').value = 'srcorsario/economato-data';
  showSetup();
});

init();
