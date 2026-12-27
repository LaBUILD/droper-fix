(() => {
  const API = 'https://service.cataloko.com/api/search/v4';
  const ANUNCIOS_POR_PAGINA = 200;
  const MAX_PAGINAS = 150;
  const CARDS_POR_VEZ = 120;
  const API_ANUNCIO = 'https://service.cataloko.com/api/produtos/v2/';
  const INTERVALO_CONSULTAS = 600; // uma consulta de local por vez, com esta pausa entre elas (ms)
  const MAX_ANUNCIOS_ESTADO = 500; // acima disso o filtro de Estado não roda
  const ESPERA_MOUSE = 500; // tempo com o mouse parado no card para consultar o Estado (ms)
  const MAX_POR_VEZ = 200; // ao filtrar por Estado, quantos anúncios novos consultar por clique
  const PAUSA_RECUSA = 30 * 60000; // se o site recusar uma consulta, a extensão para por este tempo
  const MAX_LOCAIS_GUARDADOS = 30000;
  const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA',
    'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];

  // Guarda a última busca feita pelo próprio site, para respeitar os filtros marcados nele.
  let buscaDoSite = null;
  // Preferências do painel da extensão (chegam pelo ponte.js).
  let config = { ativo: true, filtroEstado: false, dias: 0 };
  let aoMudarConfig = () => {};
  let aoBuscar = () => {};
  const idPorFoto = new Map(); // foto do anúncio -> id, para montar links nos cards do site
  document.addEventListener('droperfix:config', e => {
    try { config = { ...config, ...JSON.parse(e.detail) }; } catch { return; }
    aoMudarConfig();
  });
  const abrirOriginal = XMLHttpRequest.prototype.open;
  const enviarOriginal = XMLHttpRequest.prototype.send;
  // Correção do filtro "Condição": ao escolher Novo ou Usado, a Droper devolve só a opção escolhida
  // e a outra some. Aqui as duas são repostas na resposta antes de o site ler.
  const CONDICOES = [{ id: 'novo', titulo: 'Novo' }, { id: 'usado', titulo: 'Usado' }];

  function reporCondicoes(texto, condicaoPedida) {
    const dados = JSON.parse(texto);
    if (!Array.isArray(dados.contextoV2)) return texto;
    let grupo = dados.contextoV2.find(g => g && g.chave === 'condicao');
    if (!grupo || !grupo.opcoes?.length) {
      if (!condicaoPedida) return texto; // busca em que "Condição" não se aplica
      if (!grupo) dados.contextoV2.push(grupo = { chave: 'condicao', titulo: 'Condição', tipo: 'lista' });
    }
    const atuais = grupo.opcoes || [];
    grupo.opcoes = CONDICOES.map(c => atuais.find(o => o.id === c.id) || c);
    grupo.exibir = true;
    return JSON.stringify(dados);
  }

  function corrigirResposta(xhr, condicaoPedida) {
    xhr.addEventListener('readystatechange', () => {
      if (!config.ativo || xhr.readyState !== 4 || xhr.status !== 200 || !['', 'text'].includes(xhr.responseType)) return;
      try {
        for (const a of JSON.parse(xhr.responseText).produtos || []) idPorFoto.set(a.linkfoto, a.id);
        const novo = reporCondicoes(xhr.responseText, condicaoPedida);
        for (const campo of ['response', 'responseText']) {
          Object.defineProperty(xhr, campo, { configurable: true, get: () => novo });
        }
      } catch {} // se o formato mudar, o site segue com a resposta original
    });
  }

  XMLHttpRequest.prototype.open = function (metodo, url, ...resto) {
    this.__urlDroper = String(url);
    return abrirOriginal.call(this, metodo, url, ...resto);
  };
  XMLHttpRequest.prototype.send = function (corpo) {
    if (this.__urlDroper === API && typeof corpo === 'string') {
      try {
        buscaDoSite = JSON.parse(corpo);
        corrigirResposta(this, buscaDoSite.condicao);
        if (!buscaDoSite.page) aoBuscar(); // nova busca ou filtro (não é "carregar mais")
      } catch {}
    }
    return enviarOriginal.call(this, corpo);
  };

  // Só os anúncios (o que há à venda agora), com os mesmos filtros e ordenação da página.
  function filtrosDaPagina() {
    if (!location.pathname.startsWith('/buscar') || !buscaDoSite) return null;
    return { ...buscaDoSite };
  }

  async function consultar(caminho, corpo, sinal) {
    const resposta = await fetch(API + caminho, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
      signal: sinal,
    });
    if (!resposta.ok) throw new Error(`erro ${resposta.status}`);
    return resposta.json();
  }

  async function buscarAnuncios(filtros, sinal, progresso, limite, dias) {
    const hoje = new Date();
    const desde = dias ? new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - dias) : null;
    const porId = new Map();
    let pagina = 0;
    let temMais = true;
    while (temMais && pagina < MAX_PAGINAS) {
      const dados = await consultar('', { ...filtros, page: pagina, amount: ANUNCIOS_POR_PAGINA }, sinal);
      const recebidos = dados.produtos || [];
      for (const a of recebidos) if (!desde || dataDoAnuncio(a) >= desde) porId.set(a.id, a);
      // Descobre logo no começo se a lista é grande demais, sem carregar o resto.
      const total = desde ? porId.size : Math.max(Number(dados.totalProdutos) || 0, porId.size);
      if (limite && total > limite) throw Object.assign(new Error('lista grande'), { total });
      temMais = Boolean(dados.temMaisProdutos) && recebidos.length > 0;
      // Sem "Ordenar por" marcado, o site devolve do mais novo ao mais antigo: passou do período, acabou.
      if (desde && !filtros.ordenacao && recebidos.length && dataDoAnuncio(recebidos.at(-1)) < desde) temMais = false;
      pagina++;
      progresso(porId.size);
    }
    return { anuncios: [...porId.values()], incompleto: temMais };
  }

  // Data em que o anúncio foi criado ("dd/mm/aaaa hh:mm:ss"). A hora vem em formato de 12 h
  // sem indicar manhã/tarde, então só o dia é usado.
  function dataDoAnuncio(a) {
    const m = String(a.dataHoraCriacaoText || '').match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : null;
  }

  // Grupos: Hoje, Ontem, Últimos 7 dias e depois mês a mês. "peso" maior = mais recente.
  function grupoDe(data) {
    if (!data) return { peso: 0, nome: 'Sem data' };
    const agora = new Date();
    const dias = Math.round((new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()) - data) / 86400000);
    if (dias <= 0) return { peso: 1e6 + 2, nome: 'Anunciados hoje' };
    if (dias === 1) return { peso: 1e6 + 1, nome: 'Anunciados ontem' };
    if (dias < 7) return { peso: 1e6, nome: 'Últimos 7 dias' };
    return { peso: data.getFullYear() * 12 + data.getMonth(), nome: data.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) };
  }

  // A busca não informa de onde é o vendedor: só a página de cada anúncio. Por isso o local é consultado
  // anúncio por anúncio e guardado no navegador para não repetir.
  const lerGuardado = (chave, padrao) => {
    try { return JSON.parse(localStorage.getItem(chave)) ?? padrao; } catch { return padrao; }
  };
  const guardar = (chave, valor) => {
    try { localStorage.setItem(chave, JSON.stringify(valor)); } catch {} // sem espaço: vale só nesta visita
  };
  const locais = new Map(lerGuardado('droperfix:locais', [])); // id -> "Cidade|UF" ('' = não informado)
  const salvarLocais = () => guardar('droperfix:locais', [...locais].filter(l => l[1]).slice(-MAX_LOCAIS_GUARDADOS));
  const localDe = id => {
    const [cidade, uf] = (locais.get(id) || '').split('|');
    return uf ? { cidade, uf } : null;
  };

  async function consultarLocal(id) {
    const resposta = await fetch(API_ANUNCIO + id);
    if (resposta.status === 404) return locais.set(id, '');
    if (!resposta.ok) throw Object.assign(new Error(`erro ${resposta.status}`), { status: resposta.status });
    // Texto no formato "O vendedor é de Cidade, UF".
    const texto = (await resposta.json()).produto?.Vendedor?.local || '';
    const m = texto.match(/vendedor é de\s+(.+),\s*([a-z]{2})\s*$/i);
    locais.set(id, m ? `${m[1].trim()}|${m[2].toUpperCase()}` : '');
  }

  // Fila única: poucas consultas por vez, para não atrapalhar o próprio site.
  const pendentes = new Map(); // id -> pedido
  const filaLocais = [];
  let ocupado = false;
  let salvarDepois = null;
  const pausado = () => Date.now() < lerGuardado('droperfix:pausa', 0); // vale mesmo recarregando a página

  function pedirLocal(id, urgente) {
    if (locais.has(id)) return Promise.resolve();
    if (pausado()) return Promise.reject(new Error('consultas pausadas'));
    let p = pendentes.get(id);
    if (!p) {
      p = { id };
      p.promessa = new Promise((ok, falha) => Object.assign(p, { ok, falha }));
      pendentes.set(id, p);
      filaLocais[urgente ? 'unshift' : 'push'](p);
    } else if (urgente && filaLocais.includes(p)) {
      filaLocais.splice(filaLocais.indexOf(p), 1);
      filaLocais.unshift(p);
    }
    atenderFila();
    return p.promessa;
  }

  async function atenderFila() {
    if (ocupado) return;
    ocupado = true;
    while (filaLocais.length) {
      const p = filaLocais.shift();
      try {
        await consultarLocal(p.id);
        p.ok();
      } catch (erro) {
        p.falha(erro);
        // Recusa, sobrecarga ou conexão cortada: para tudo em vez de insistir.
        if ([403, 429].includes(erro.status) || erro.status >= 500 || erro instanceof TypeError) {
          guardar('droperfix:pausa', Date.now() + PAUSA_RECUSA);
          for (const resto of filaLocais.splice(0)) {
            pendentes.delete(resto.id);
            resto.falha(erro);
          }
        }
      }
      pendentes.delete(p.id);
      salvarDepois ||= setTimeout(() => { salvarDepois = null; salvarLocais(); }, 2000);
      await new Promise(r => setTimeout(r, INTERVALO_CONSULTAS));
    }
    ocupado = false;
  }

  function el(tag, props = {}, ...filhos) {
    const no = Object.assign(document.createElement(tag), props);
    no.append(...filhos);
    return no;
  }

  const numero = texto => Number(String(texto ?? '').replace(/\./g, '').replace(',', '.'));

  // Abre o anúncio na janela do próprio site; devolve false se não for possível.
  function abrirNoSite(evento, id) {
    try {
      const raiz = window.angular.element(document.body).injector().get('$rootScope');
      raiz.$apply(() => raiz.showProduto(evento, id));
      return true;
    } catch {
      return false;
    }
  }

  // Link por cima da foto dos cards do site: o clique do meio e o Ctrl+clique abrem em outra aba.
  // O clique normal continua abrindo o anúncio como antes.
  function colocarLinks() {
    for (const img of document.querySelectorAll('ck-anuncio img[ck-lazy-load]')) {
      const foto = img.parentElement;
      let link = foto.querySelector(':scope > .droper-fix-link');
      const id = config.ativo ? idPorFoto.get(img.getAttribute('ck-lazy-load')) : null;
      if (!id) {
        link?.remove();
        continue;
      }
      if (!link) {
        link = el('a', { className: 'droper-fix-link', ariaLabel: img.alt });
        link.style.cssText = 'position:absolute;inset:0;z-index:2';
        link.onclick = e => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) e.stopPropagation();
          else e.preventDefault(); // o clique segue para o site, que abre o anúncio
        };
        foto.append(link);
      }
      const destino = `/produto/${id}`;
      if (link.getAttribute('href') !== destino) link.setAttribute('href', destino);
    }
  }

  // Selo com o Estado do vendedor ao lado do preço, nos cards do próprio site.
  const ESTILO_SELO = 'display:inline-block;margin-left:8px;padding:3px 5px;border-radius:4px;background:#8883;' +
    'font-size:12px;line-height:1.2;font-weight:700;vertical-align:middle';
  // O Estado só é consultado quando o mouse para sobre o card.
  const comEspera = new WeakSet();
  function aoPararOMouse(card, acao) {
    if (comEspera.has(card)) return;
    comEspera.add(card);
    let espera = null;
    card.addEventListener('mouseenter', () => { espera = setTimeout(acao, ESPERA_MOUSE); });
    card.addEventListener('mouseleave', () => clearTimeout(espera));
  }

  function colocarSelos() {
    for (const img of document.querySelectorAll('ck-anuncio img[ck-lazy-load]')) {
      const card = img.closest('ck-anuncio');
      // O site não dá classe própria ao preço: ele é o bloco que começa pelo "R$".
      const preco = [...card.querySelectorAll('button span > span')].find(s => s.textContent.trim() === 'R$')?.parentElement;
      if (!preco) continue;
      const id = config.ativo ? idPorFoto.get(img.getAttribute('ck-lazy-load')) : null;
      const l = id ? localDe(id) : null;
      let selo = preco.querySelector('.droper-fix-uf');
      if (!l) selo?.remove();
      else {
        if (!selo) preco.append(selo = el('span', { className: 'droper-fix-uf' }));
        if (selo.textContent !== l.uf) {
          selo.textContent = l.uf;
          selo.title = `Vendedor de ${l.cidade}, ${l.uf}`;
          selo.style.cssText = ESTILO_SELO;
        }
      }
      aoPararOMouse(card, () => {
        // O site reaproveita cards: o anúncio é identificado na hora.
        const atual = config.ativo && idPorFoto.get(card.querySelector('img[ck-lazy-load]')?.getAttribute('ck-lazy-load'));
        if (atual && !locais.has(atual)) pedirLocal(atual, true).then(colocarSelos, () => {});
      });
    }
  }

  const CSS = `
    :host { display: contents; }
    * { box-sizing: border-box; font-family: Roboto, Arial, sans-serif; }
    .faixa { position: sticky; top: 72px; z-index: 20; flex: none; width: 100%; padding: 8px 4px; }
    .barra { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; min-height: 56px; padding: 6px 12px; border-radius: 20px; background: var(--fundo); color: var(--texto); }
    button { border: 0; background: none; color: inherit; cursor: pointer; }
    .filtro { position: relative; display: flex; align-items: center; }
    .titulo { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 12px; font-size: 14px; font-weight: 700; text-transform: uppercase; }
    .continuar { font-size: 12px; color: var(--destaque); }
    .continuar::after { display: none; }
    .titulo::after { content: ''; width: 7px; height: 7px; border: solid currentColor; border-width: 0 2px 2px 0; transform: translateY(-2px) rotate(45deg); }
    .titulo[aria-expanded=true]::after { transform: translateY(2px) rotate(225deg); }
    .titulo:hover, .item:hover { background: #8882; }
    .chip { display: flex; align-items: center; gap: 6px; height: 32px; margin: 0 12px 0 -4px; padding: 0 10px 0 12px; border-radius: 16px; background: color-mix(in srgb, var(--destaque) 18%, transparent); color: color-mix(in srgb, var(--destaque) 55%, var(--texto)); font-size: 14px; font-weight: 500; white-space: nowrap; }
    .chip:hover { background: color-mix(in srgb, var(--destaque) 30%, transparent); }
    .menu { position: absolute; top: calc(100% + 6px); left: 0; z-index: 5; min-width: 210px; padding: 8px; border: 1px solid #8883; border-radius: 16px; background: var(--fundo); box-shadow: 0 8px 24px #0006; }
    .item { display: flex; align-items: center; gap: 10px; width: 100%; padding: 9px 10px; border-radius: 8px; font-size: 15px; text-align: left; white-space: nowrap; }
    .item::before { content: ''; flex: none; width: 18px; height: 18px; border: 2px solid #8888; border-radius: 50%; }
    .item[aria-checked=true]::before { border-color: var(--destaque); background: radial-gradient(var(--destaque) 0 4px, transparent 5px); }
    .ufs { display: grid; grid-template-columns: repeat(6, 44px); gap: 6px; padding: 6px 4px 2px; }
    .ufs button { height: 32px; border-radius: 4px; background: #8883; font-size: 12px; font-weight: 700; }
    .ufs button[aria-checked=true] { background: var(--destaque); color: #fff; }
    .status { margin-left: auto; padding: 0 8px; font-size: 13px; opacity: .7; }
    .limpar { padding: 8px 10px; border-radius: 8px; font-size: 13px; color: color-mix(in srgb, var(--destaque) 55%, var(--texto)); }
    .limpar:hover { background: #8882; }
    .lista { flex: none; width: 100%; padding: 0 4px; color: var(--texto); }
    h3 { margin: 16px 0 10px; font-size: 15px; text-transform: uppercase; }
    .grade { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(250px, 45%), 1fr)); gap: 8px; margin-bottom: 8px; }
    a { color: inherit; text-decoration: none; display: flex; flex-direction: column; gap: 6px; padding-bottom: 16px; min-width: 0; }
    img { width: 100%; aspect-ratio: 3 / 4; object-fit: cover; border-radius: 10px; background: #8882; }
    .marca { font-size: 12px; font-weight: 600; opacity: .7; padding: 6px 8px 0; }
    .nome, .preco, .info, .tamanhos { padding: 0 8px; }
    .nome { font-size: 14px; font-weight: 600; }
    .preco { font-size: 20px; font-weight: 700; }
    .preco small { font-size: 12px; margin-right: 3px; }
    .preco .uf { display: inline-block; margin-left: 8px; padding: 3px 5px; border-radius: 4px; background: #8883; font-size: 12px; vertical-align: middle; }
    .info { font-size: 12px; opacity: .7; }
    .tamanhos { display: flex; flex-wrap: wrap; gap: 4px; }
    .tamanhos b { font-size: 12px; font-weight: 500; background: #8883; border-radius: 4px; padding: 3px 5px; }
    .mais { display: block; margin: 12px auto 24px; padding: 10px 18px; border-radius: 12px; background: var(--fundo); font-weight: 700; text-transform: uppercase; }
    [hidden] { display: none !important; }
  `;

  function montar() {
    // Enquanto a lista da extensão está em uso, o conteúdo original da coluna fica escondido.
    document.head.append(el('style', { textContent: 'html.droper-fix-ordenando #droper-lancamento ~ * { display: none !important; }' }));

    const raiz = el('div', { id: 'droper-lancamento' });
    const sombra = raiz.attachShadow({ mode: 'open' });
    const escolha = { uf: '', data: '', preco: '' };
    const escolhido = () => Boolean(escolha.uf || escolha.data || escolha.preco); // filtros da barra
    const filtrando = () => escolhido() || config.dias > 0; // o Período do painel também usa a nossa lista

    let anuncios = [];
    let incompleto = false;
    let controle = null;
    let assinatura = ''; // busca do site a que a lista atual corresponde ('' = nada carregado)
    let observadorFim = null;
    let carregando = false;
    let buscaLocal = null; // consulta de locais em andamento
    let progressoLocal = '';
    let recusada = ''; // busca grande demais a que se refere o aviso do Estado
    let mostrados = 0;

    const status = el('div', { className: 'status' });
    const lista = el('div', { className: 'lista' });
    const menus = [];
    const fecharMenus = menos => {
      for (const m of menus) {
        if (m === menos) continue;
        m.menu.hidden = true;
        m.titulo.ariaExpanded = 'false';
      }
    };

    // Um filtro no estilo das seções do site: título em maiúsculas que abre as opções.
    function criarFiltro(campo, nome, opcoes, aoEscolher) {
      const titulo = el('button', { type: 'button', className: 'titulo', ariaExpanded: 'false', textContent: nome });
      const menu = el('div', { className: 'menu', hidden: true });
      const escolher = valor => {
        fecharMenus();
        if (escolha[campo] === valor) return;
        escolha[campo] = valor;
        mostrados = 0;
        pintar();
        aplicar(aoEscolher);
      };
      const botoes = opcoes.map(([valor, texto]) => {
        const b = el('button', { type: 'button', role: 'radio', textContent: texto, value: valor });
        b.onclick = () => escolher(valor);
        return b;
      });
      // Filtro ligado: etiqueta que tira só ele.
      const chip = el('button', { type: 'button', className: 'chip' });
      chip.onclick = () => { escolher(''); titulo.focus(); };
      if (campo === 'uf') {
        botoes[0].className = 'item';
        menu.append(botoes[0], el('div', { className: 'ufs' }, ...botoes.slice(1)));
      } else {
        for (const b of botoes) b.className = 'item';
        menu.append(...botoes);
      }
      const m = {
        menu, titulo,
        pintar() {
          const atual = opcoes.find(o => o[0] === escolha[campo]);
          chip.hidden = !escolha[campo];
          chip.innerHTML = `${atual[1]}<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
          chip.ariaLabel = `Tirar o filtro ${nome}: ${atual[1]}`;
          for (const b of botoes) b.ariaChecked = String(b.value === escolha[campo]);
        },
      };
      titulo.onclick = () => {
        fecharMenus(m);
        menu.hidden = !menu.hidden;
        titulo.ariaExpanded = String(!menu.hidden);
      };
      menus.push(m);
      return el('div', { className: 'filtro' }, titulo, chip, menu);
    }

    const filtroUf = criarFiltro('uf', 'Estado', [['', 'Todos os estados'], ...UFS.map(uf => [uf, uf])], 'uf');
    const filtroData = criarFiltro('data', 'Data do anúncio',
      [['', 'Ordem do site'], ['novos', 'Mais recentes'], ['antigos', 'Mais antigos']]);
    const filtroPreco = criarFiltro('preco', 'Preço',
      [['', 'Ordem do site'], ['menor', 'Menor preço'], ['maior', 'Maior preço']]);
    const limpar = el('button', { type: 'button', className: 'limpar', textContent: 'Limpar filtros' });
    const continuar = el('button', { type: 'button', className: 'titulo continuar', hidden: true, textContent: `Verificar mais ${MAX_POR_VEZ}` });
    continuar.onclick = () => buscarLocais();
    const pintar = () => {
      for (const m of menus) m.pintar();
      limpar.hidden = !escolhido();
    };
    const faixa = el('div', { className: 'faixa' },
      el('div', { className: 'barra' }, filtroUf, filtroData, filtroPreco, status, continuar, limpar));
    sombra.append(el('style', { textContent: CSS }), faixa, lista);

    document.addEventListener('click', e => { if (!e.composedPath().includes(faixa)) fecharMenus(); }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharMenus(); });

    function noEstado(a) {
      return !escolha.uf || localDe(a.id)?.uf === escolha.uf;
    }

    // Sem filtro de data nem de preço, vale a ordem em que o site devolveu os anúncios.
    function comparar(a, b) {
      const porPreco = escolha.preco ? (numero(a.preco2) - numero(b.preco2)) * (escolha.preco === 'menor' ? 1 : -1) : 0;
      if (!escolha.data) return porPreco;
      if (!a.data || !b.data) return !a.data - !b.data;
      const sentido = escolha.data === 'antigos' ? 1 : -1;
      // Escolhendo preço, ele ordena dentro do grupo; senão vale o dia e, no mesmo dia, o número do anúncio.
      return (a.grupo.peso - b.grupo.peso) * sentido || (escolha.preco ? porPreco : (a.data - b.data || a.id - b.id) * sentido);
    }

    async function buscarLocais() {
      buscaLocal?.abort();
      const atual = buscaLocal = new AbortController();
      progressoLocal = '';
      continuar.hidden = true;
      if (carregando) return; // carregar() chama de novo ao terminar
      const semLocal = escolha.uf ? anuncios.filter(a => !locais.has(a.id)).sort(comparar) : [];
      const fila = semLocal.slice(0, MAX_POR_VEZ);
      desenhar();
      if (!fila.length) return;
      let feitos = 0;
      let ultimoDesenho = Date.now();
      for (const a of fila) {
        try {
          await pedirLocal(a.id);
        } catch {
          if (pausado()) break;
        }
        if (atual.signal.aborted) return;
        progressoLocal = ` · verificando ${++feitos} de ${fila.length}`;
        if (Date.now() - ultimoDesenho > 3000 && mostrados < CARDS_POR_VEZ) {
          ultimoDesenho = Date.now();
          desenhar();
        } else escreverStatus();
      }
      if (atual.signal.aborted) return;
      const faltam = anuncios.filter(a => !locais.has(a.id)).length;
      if (pausado()) {
        const volta = new Date(lerGuardado('droperfix:pausa', 0)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        progressoLocal = ` · a Droper recusou a consulta; pausado até ${volta}`;
      } else {
        progressoLocal = faltam ? ` · ${faltam} sem verificar` : '';
        continuar.hidden = !faltam;
      }
      desenhar();
    }

    function escreverStatus() {
      const plural = n => (n === 1 ? 'anúncio' : 'anúncios');
      const contagem = escolha.uf
        ? `${anuncios.filter(noEstado).length} de ${anuncios.length} ${plural(anuncios.length)}`
        : `${anuncios.length} ${plural(anuncios.length)}`;
      const periodo = config.dias ? ` · últimos ${config.dias} dias` : '';
      status.textContent = contagem + periodo + progressoLocal + (incompleto ? ' (lista INCOMPLETA: use mais filtros)' : '');
    }

    function desenhar() {
      if (carregando || !filtrando()) return;
      const jaMostrados = mostrados; // mantém a posição da rolagem ao redesenhar
      const visiveis = anuncios.filter(noEstado).sort(comparar);
      observadorFim?.disconnect();
      lista.replaceChildren();
      let grupoAtual = null;
      let grade = null;
      mostrados = 0;
      const mais = el('button', { className: 'mais', textContent: 'Mostrar mais' });

      function acrescentar() {
        for (const a of visiveis.slice(mostrados, mostrados + CARDS_POR_VEZ)) {
          const grupo = escolha.data ? a.grupo.nome : '';
          if (!grade || grupo !== grupoAtual) {
            grupoAtual = grupo;
            grade = el('div', { className: 'grade' });
            if (grupo) lista.insertBefore(el('h3', { textContent: grupo }), mais);
            lista.insertBefore(grade, mais);
          }
          const precoDoCard = el('span', { className: 'preco' }, el('small', { textContent: a.moeda || 'R$' }), String(a.preco2));
          const seloUf = () => {
            const l = localDe(a.id);
            if (!l) return;
            precoDoCard.title = `Vendedor de ${l.cidade}, ${l.uf}`;
            // com o filtro de Estado ligado, todos são do mesmo: a etiqueta só repetiria
            if (!escolha.uf) precoDoCard.append(el('span', { className: 'uf', textContent: l.uf }));
          };
          const card = el('a', { href: `/produto/${a.id}` },
            el('img', { src: a.linkfoto || '', loading: 'lazy', alt: '' }),
            el('span', { className: 'marca', textContent: a.nomeMarca || '' }),
            el('span', { className: 'nome', textContent: a.nome }),
            precoDoCard,
            el('span', { className: 'tamanhos' }, ...(a.TamanhoProdutoSelecao || []).map(t => el('b', { textContent: t }))),
            el('span', { className: 'info', textContent: a.data ? `Anunciado em ${a.data.toLocaleDateString('pt-BR')}` : 'Sem data' }));
          if (locais.has(a.id)) seloUf();
          else aoPararOMouse(card, () => {
            if (!precoDoCard.querySelector('.uf')) pedirLocal(a.id, true).then(() => {
              if (!precoDoCard.querySelector('.uf')) seloUf();
            }, () => {});
          });
          // Clique normal abre como no site; clique do meio e Ctrl+clique abrem em outra aba.
          card.onclick = e => {
            e.stopPropagation();
            if (e.ctrlKey || e.metaKey || e.shiftKey) return;
            if (abrirNoSite(e, a.id)) e.preventDefault();
          };
          grade.append(card);
        }
        mostrados = Math.min(mostrados + CARDS_POR_VEZ, visiveis.length);
        mais.hidden = mostrados >= visiveis.length;
      }

      mais.onclick = acrescentar;
      lista.append(mais);
      acrescentar();
      while (mostrados < Math.min(jaMostrados, visiveis.length)) acrescentar();
      observadorFim = new IntersectionObserver(entradas => {
        if (entradas.some(e => e.isIntersecting) && !mais.hidden) acrescentar();
      }, { rootMargin: '800px' });
      observadorFim.observe(mais);
      escreverStatus();
    }

    // Para tudo e devolve a página ao site.
    function parar() {
      controle?.abort();
      buscaLocal?.abort();
      observadorFim?.disconnect();
      lista.replaceChildren();
      continuar.hidden = true;
      document.documentElement.classList.remove('droper-fix-ordenando');
      anuncios = [];
      assinatura = '';
      carregando = false;
      progressoLocal = '';
      status.textContent = '';
    }

    async function carregar() {
      parar();
      const filtros = filtrosDaPagina();
      if (!filtros) {
        status.textContent = 'Recarregue a página de busca.';
        return;
      }
      const atual = controle = new AbortController();
      assinatura = assinar();
      carregando = true;
      mostrados = 0;
      document.documentElement.classList.add('droper-fix-ordenando');
      status.textContent = 'Carregando anúncios…';
      try {
        const r = await buscarAnuncios(filtros, atual.signal, n => { status.textContent = `Carregando anúncios… ${n}`; },
          escolha.uf ? MAX_ANUNCIOS_ESTADO : 0, config.dias);
        if (atual !== controle) return;
        anuncios = r.anuncios.map(a => {
          const data = dataDoAnuncio(a);
          return { ...a, data, grupo: grupoDe(data) };
        });
        incompleto = r.incompleto;
        carregando = false;
        buscarLocais();
      } catch (erro) {
        if (atual.signal.aborted) return;
        if (erro.total) return recusarEstado(erro.total);
        assinatura = '';
        status.textContent = `Não foi possível carregar (${erro.message}). Limpe os filtros e tente de novo.`;
      }
    }

    // Lista grande demais: desmarca o Estado, mantém os outros filtros e explica.
    async function recusarEstado(total) {
      escolha.uf = '';
      pintar();
      if (filtrando()) await carregar();
      else parar();
      const quantos = config.dias ? 'mais no período' : total; // com período a contagem para no limite
      progressoLocal = ` · Estado só com até ${MAX_ANUNCIOS_ESTADO} anúncios (há ${quantos}); use os filtros do site`;
      if (filtrando()) escreverStatus();
      else {
        recusada = assinar();
        status.textContent = progressoLocal.slice(3);
      }
    }

    function aplicar(mudou) {
      if (escolha.uf && assinatura === assinar() && anuncios.length > MAX_ANUNCIOS_ESTADO) recusarEstado(anuncios.length);
      else if (!filtrando()) parar();
      else if (!assinatura || assinatura !== assinar()) carregar();
      else if (mudou === 'uf') buscarLocais();
      else desenhar();
    }

    function assinar() {
      const { page, pageDrops, amount, amountDrops, ...resto } = buscaDoSite || {};
      return JSON.stringify([resto, config.dias]);
    }

    limpar.onclick = () => {
      Object.assign(escolha, { uf: '', data: '', preco: '' });
      pintar();
      if (filtrando()) aplicar('uf'); // o Período continua valendo
      else parar();
    };

    // A barra fica acima dos anúncios, só na aba "Anúncios" da busca (a aba "Drops" lista modelos).
    function encaixar() {
      // Primeiro elemento da aba "Anúncios" (a contagem); a grade vem depois dele.
      const topo = config.ativo && location.pathname.startsWith('/buscar') &&
        document.querySelector('#buscarv4-main [ng-if*="abas.ativa === \'anuncios\'"]');
      if (topo) {
        if (topo.previousElementSibling !== raiz) {
          const entrou = !raiz.isConnected;
          topo.before(raiz);
          tema();
          if (entrou && filtrando() && buscaDoSite) carregar();
        }
      } else if (raiz.isConnected) {
        parar();
        raiz.remove();
      }
    }

    // Copia as cores do campo de busca do site, para acompanhar o tema claro ou escuro.
    function tema() {
      const painel = document.querySelector('#buscarv4-main form[role=search]');
      const pagina = getComputedStyle(document.body).backgroundColor;
      const [r, g, b] = (pagina.match(/\d+/g) || [255, 255, 255]).map(Number);
      const escuro = r + g + b < 380;
      const cores = painel && getComputedStyle(painel);
      raiz.style.setProperty('--fundo', cores && !/, 0\)$/.test(cores.backgroundColor) ? cores.backgroundColor : escuro ? '#1d1c20' : '#fff');
      raiz.style.setProperty('--texto', cores ? cores.color : escuro ? '#ddd' : '#111');
      raiz.style.setProperty('--destaque', escuro ? '#8c93f8' : '#4a5fd9');
    }

    // O usuário mudou um filtro do site: a nossa lista acompanha.
    let espera = null;
    aoBuscar = () => {
      clearTimeout(espera);
      espera = setTimeout(() => {
        revisar();
        if (!filtrando()) {
          if (assinar() !== recusada) status.textContent = ''; // o aviso era de outra busca
        } else if (raiz.isConnected && assinar() !== assinatura) carregar();
      }, 300);
    };

    let agendado = false;
    function revisar() {
      agendado = false;
      encaixar();
      colocarLinks();
      colocarSelos();
    }
    new MutationObserver(() => {
      if (!agendado) {
        agendado = true;
        requestAnimationFrame(revisar);
      }
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['ck-lazy-load'] });
    // Troca de tema claro/escuro no próprio site.
    new MutationObserver(() => setTimeout(tema, 300)).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver(() => setTimeout(tema, 300)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    let diasAplicados = 0;
    aoMudarConfig = () => {
      const mudouPeriodo = diasAplicados !== config.dias;
      diasAplicados = config.dias;
      filtroUf.hidden = !config.filtroEstado;
      const desligou = !config.filtroEstado && escolha.uf;
      if (desligou) {
        escolha.uf = '';
        pintar();
      }
      revisar();
      if ((desligou || mudouPeriodo) && raiz.isConnected) aplicar('uf');
    };
    pintar();
    aoMudarConfig();
    document.dispatchEvent(new CustomEvent('droperfix:pedir'));
  }

  if (document.body) montar();
  else document.addEventListener('DOMContentLoaded', montar);
})();
