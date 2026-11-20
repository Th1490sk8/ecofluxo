// Código compartilhado pelas telas: sessão, chamadas à API, menu, avisos e janelas.
(function () {
  'use strict';

  // ---------- sessão (token guardado no navegador) ----------
  let memoria = { token: null, usuario: null }; // reserva, caso o navegador bloqueie o armazenamento
  function guardar(chave, valor) {
    for (const loja of ['localStorage', 'sessionStorage']) {
      try { window[loja].setItem(chave, valor); return; } catch (e) { /* tenta a próxima */ }
    }
  }
  function ler(chave) {
    for (const loja of ['localStorage', 'sessionStorage']) {
      try { const v = window[loja].getItem(chave); if (v !== null) return v; } catch (e) { /* ignora */ }
    }
    return null;
  }
  function apagar(chave) {
    for (const loja of ['localStorage', 'sessionStorage']) {
      try { window[loja].removeItem(chave); } catch (e) { /* ignora */ }
    }
  }
  const Sessao = {
    token() { return ler('ef_token') || memoria.token; },
    usuario() {
      try { return JSON.parse(ler('ef_usuario')) || memoria.usuario; } catch (e) { return memoria.usuario; }
    },
    salvar(token, usuario) {
      memoria = { token, usuario };
      guardar('ef_token', token);
      guardar('ef_usuario', JSON.stringify(usuario));
    },
    limpar() { memoria = { token: null, usuario: null }; apagar('ef_token'); apagar('ef_usuario'); },
  };

  // ---------- chamadas à API ----------
  class ErroApi extends Error {
    constructor(mensagem, status, detalhes) {
      super(mensagem);
      this.status = status;
      this.detalhes = detalhes || [];
    }
  }

  async function api(caminho, { metodo = 'GET', corpo, params, publico = false } = {}) {
    const base = window.EF_CONFIG.API_BASE || location.origin;
    const url = new URL(caminho, base);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
      }
    }
    const cabecalhos = {};
    if (corpo !== undefined) cabecalhos['Content-Type'] = 'application/json';
    const token = Sessao.token();
    if (token && !publico) cabecalhos.Authorization = 'Bearer ' + token;

    let resposta;
    try {
      resposta = await fetch(url, { method: metodo, headers: cabecalhos, body: corpo !== undefined ? JSON.stringify(corpo) : undefined });
    } catch (e) {
      throw new ErroApi('Não foi possível falar com o servidor. Verifique a conexão e tente de novo.', 0);
    }
    let dados = null;
    try { dados = await resposta.json(); } catch (e) { /* resposta sem corpo */ }
    if (!resposta.ok) {
      if (resposta.status === 401 && !publico) {
        Sessao.limpar();
        location.href = 'login.html?expirou=1';
      }
      throw new ErroApi((dados && dados.erro) || 'Erro ao processar a requisição.', resposta.status, dados && dados.detalhes);
    }
    return dados;
  }

  // ---------- pequenas utilidades ----------
  // Cria elementos sem usar innerHTML (texto sempre entra como texto, nunca como HTML).
  function el(tag, atributos, ...filhos) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(atributos || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'classe') n.className = v;
      else if (k === 'texto') n.textContent = v;
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const f of filhos.flat()) {
      if (f === undefined || f === null || f === false) continue;
      n.append(f.nodeType ? f : document.createTextNode(String(f)));
    }
    return n;
  }

  const fmtDataHora = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const fmtHora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const fmtNumero = (n) => (typeof n === 'number' ? n.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : '—');

  // Valor de <input type="datetime-local"> para uma data (no horário do navegador).
  function paraDatetimeLocal(iso) {
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  const ROTULO_STATUS = { normal: 'Normal', atencao: 'Atenção', critico: 'Crítico', sem_limite: 'Sem limite' };
  const seloStatus = (s) => el('span', { classe: 'selo ' + s, texto: ROTULO_STATUS[s] || s });

  // ---------- avisos (toast) ----------
  function aviso(texto, tipo = 'ok') {
    let area = document.getElementById('avisos');
    if (!area) { area = el('div', { id: 'avisos', 'aria-live': 'polite' }); document.body.append(area); }
    const n = el('div', { classe: 'aviso ' + tipo, texto });
    area.append(n);
    setTimeout(() => n.remove(), tipo === 'erro' ? 7000 : 4000);
  }

  // ---------- janela de confirmação (no lugar do confirm() do navegador) ----------
  function confirmar(titulo, texto, rotuloBotao = 'Excluir') {
    return new Promise((resolve) => {
      const dlg = el('dialog', { 'aria-label': titulo });
      const ok = el('button', { classe: 'btn perigo', type: 'button', texto: rotuloBotao });
      const cancelar = el('button', { classe: 'btn sec', type: 'button', texto: 'Cancelar' });
      dlg.append(el('div', { classe: 'corpo' }, el('h2', { texto: titulo }), el('p', { texto, classe: 'sub' }),
        el('div', { classe: 'rodape-dialog' }, cancelar, ok)));
      document.body.append(dlg);
      const fechar = (valor) => { dlg.close(); dlg.remove(); resolve(valor); };
      ok.addEventListener('click', () => fechar(true));
      cancelar.addEventListener('click', () => fechar(false));
      dlg.addEventListener('cancel', (e) => { e.preventDefault(); fechar(false); });
      dlg.showModal();
      cancelar.focus();
    });
  }

  // ---------- erros nos formulários ----------
  function limparErros(form) {
    form.querySelectorAll('.erro-campo').forEach((n) => { n.textContent = ''; });
    form.querySelectorAll('.invalido').forEach((n) => n.classList.remove('invalido'));
    const geral = form.querySelector('.aviso-form');
    if (geral) { geral.hidden = true; geral.textContent = ''; }
  }
  function erroNoCampo(form, campo, mensagem) {
    const entrada = form.querySelector(`[name="${campo}"]`);
    const alvo = form.querySelector(`[data-erro="${campo}"]`);
    if (entrada) entrada.classList.add('invalido');
    if (alvo) { alvo.textContent = mensagem; return true; }
    return false;
  }
  function erroGeral(form, mensagem) {
    const geral = form.querySelector('.aviso-form');
    if (geral) { geral.textContent = mensagem; geral.hidden = false; }
  }
  // Some com a mensagem de erro de um campo assim que a pessoa mexe nele.
  function limparAoEditar(form) {
    const limpar = (e) => {
      const campo = e.target;
      if (!campo.name) return;
      campo.classList.remove('invalido');
      const alvo = form.querySelector(`[data-erro="${campo.name}"]`);
      if (alvo) alvo.textContent = '';
    };
    form.addEventListener('input', limpar);
    form.addEventListener('change', limpar);
  }

  // Mostra os erros devolvidos pelo servidor junto de cada campo.
  function mostrarErroApi(form, erro) {
    let semCampo = !erro.detalhes || !erro.detalhes.length;
    for (const d of erro.detalhes || []) {
      if (!erroNoCampo(form, d.campo, d.mensagem)) semCampo = true;
    }
    if (semCampo) erroGeral(form, erro.message);
  }

  // Regras iguais às do servidor, para avisar antes de enviar.
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  function erroSenha(s) {
    if (!s || s.length < 8) return 'A senha deve ter pelo menos 8 caracteres.';
    if (s.length > 72) return 'A senha deve ter no máximo 72 caracteres.';
    if (!/[A-Za-z]/.test(s) || !/\d/.test(s)) return 'A senha deve ter letras e números.';
    return null;
  }

  // ---------- menu do topo ----------
  const PAGINAS = [
    { href: 'index.html', rotulo: 'Painel' },
    { href: 'chamines.html', rotulo: 'Chaminés' },
    { href: 'medicoes.html', rotulo: 'Medições' },
    { href: 'usuarios.html', rotulo: 'Usuários', soAdmin: true },
  ];

  function dialogoSenha() {
    const form = el('form', { novalidate: true },
      el('h2', { texto: 'Trocar senha' }),
      el('div', { classe: 'aviso-form', hidden: true }),
      el('div', { classe: 'campo' }, el('label', { for: 'sa', texto: 'Senha atual' }),
        el('input', { id: 'sa', name: 'senhaAtual', type: 'password', autocomplete: 'current-password' }),
        el('small', { classe: 'erro-campo', 'data-erro': 'senhaAtual' })),
      el('div', { classe: 'campo' }, el('label', { for: 'ns', texto: 'Nova senha' }),
        el('input', { id: 'ns', name: 'novaSenha', type: 'password', autocomplete: 'new-password' }),
        el('small', { classe: 'dica', texto: 'Mínimo 8 caracteres, com letras e números.' }),
        el('small', { classe: 'erro-campo', 'data-erro': 'novaSenha' })),
      el('div', { classe: 'rodape-dialog' },
        el('button', { classe: 'btn sec', type: 'button', 'data-fechar': true, texto: 'Cancelar' }),
        el('button', { classe: 'btn', type: 'submit', texto: 'Salvar' })));
    const dlg = el('dialog', { 'aria-label': 'Trocar senha' }, form);
    document.body.append(dlg);
    limparAoEditar(form);
    form.querySelector('[data-fechar]').addEventListener('click', () => dlg.close());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      limparErros(form);
      const dados = Object.fromEntries(new FormData(form));
      const e1 = erroSenha(dados.novaSenha);
      if (!dados.senhaAtual) return erroNoCampo(form, 'senhaAtual', 'Informe a senha atual.');
      if (e1) return erroNoCampo(form, 'novaSenha', e1);
      try {
        await api('/api/auth/senha', { metodo: 'PUT', corpo: dados });
        aviso('Senha alterada com sucesso.');
        form.reset();
        dlg.close();
      } catch (erro) { mostrarErroApi(form, erro); }
    });
    return dlg;
  }

  // Garante que há alguém logado; senão manda para a tela de login.
  function exigirLogin({ soAdmin = false } = {}) {
    const usuario = Sessao.usuario();
    if (!Sessao.token() || !usuario) { location.replace('login.html'); return null; }
    if (soAdmin && usuario.perfil !== 'admin') { location.replace('index.html'); return null; }
    return usuario;
  }

  function montarMenu(paginaAtual) {
    const usuario = Sessao.usuario();
    const raiz = document.getElementById('menu');
    if (!raiz || !usuario) return;
    const sair = el('button', { classe: 'btn sec mini', type: 'button', texto: 'Sair' });
    const senha = el('button', { classe: 'btn sec mini', type: 'button', texto: 'Trocar senha' });
    let dlgSenha;
    senha.addEventListener('click', () => { dlgSenha = dlgSenha || dialogoSenha(); dlgSenha.showModal(); });
    sair.addEventListener('click', () => { Sessao.limpar(); location.href = 'login.html'; });
    raiz.replaceChildren(
      el('div', { classe: 'marca' }, 'Eco', el('span', { texto: 'Fluxo' })),
      el('nav', { classe: 'menu', 'aria-label': 'Principal' },
        PAGINAS.filter((p) => !p.soAdmin || usuario.perfil === 'admin')
          .map((p) => el('a', { href: p.href, classe: p.href === paginaAtual ? 'ativo' : '', texto: p.rotulo }))),
      el('div', { classe: 'usuario' }, el('span', {}, el('strong', { texto: usuario.nome }), ' · ',
        el('span', { classe: 'selo ' + (usuario.perfil === 'admin' ? 'admin' : ''), texto: usuario.perfil })), senha, sair));
  }

  // Preenche um <select> com opções [{valor, rotulo}], mantendo a primeira opção fixa.
  function preencherSelect(select, opcoes, primeiro) {
    select.replaceChildren(...(primeiro ? [el('option', { value: '', texto: primeiro })] : []),
      ...opcoes.map((o) => el('option', { value: o.valor, texto: o.rotulo })));
  }

  window.EF = {
    Sessao, api, ErroApi, el, aviso, confirmar, exigirLogin, montarMenu, preencherSelect,
    limparErros, limparAoEditar, erroNoCampo, erroGeral, mostrarErroApi, erroSenha, EMAIL_RE,
    fmtDataHora, fmtHora, fmtNumero, paraDatetimeLocal, seloStatus, ROTULO_STATUS,
  };
})();
