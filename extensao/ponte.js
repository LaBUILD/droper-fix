// Leva as preferências salvas até o conteudo.js, que roda no contexto da página e não acessa chrome.storage.
(() => {
  const PADRAO = { ativo: true, filtroEstado: false, dias: 0 };
  const enviar = () => chrome.storage.local.get(PADRAO, config => {
    document.dispatchEvent(new CustomEvent('droperfix:config', { detail: JSON.stringify(config) }));
  });
  document.addEventListener('droperfix:pedir', enviar);
  chrome.storage.onChanged.addListener(enviar);
  enviar();
})();
