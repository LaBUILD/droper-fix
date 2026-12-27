const campo = id => document.getElementById(id);
campo('versao').textContent = `v${chrome.runtime.getManifest().version}`;

chrome.storage.local.get({ ativo: true, filtroEstado: false, dias: 0 }, c => {
  campo('dias').value = c.dias;
  campo('ativo').checked = c.ativo;
  campo('filtroEstado').checked = c.filtroEstado;
});
campo('filtroEstado').onchange = e => chrome.storage.local.set({ filtroEstado: e.target.checked });
campo('dias').onchange = e => chrome.storage.local.set({ dias: Number(e.target.value) });
campo('ativo').onchange = e => chrome.storage.local.set({ ativo: e.target.checked });
campo('ajuda').onclick = e => { const b = e.currentTarget; b.ariaExpanded = String(b.ariaExpanded !== 'true'); };
