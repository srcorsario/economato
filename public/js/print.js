const button = document.getElementById('btn-imprimir');
if (button) {
  button.addEventListener('click', () => window.print());
}

const auto = new URLSearchParams(window.location.search).get('auto');
if (auto === '1') {
  window.addEventListener('load', () => {
    setTimeout(() => window.print(), 250);
  });
}
