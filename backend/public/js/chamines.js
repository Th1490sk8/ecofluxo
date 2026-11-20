// Tela de chaminés: lista com busca/ordenação e CRUD (edição só para administrador).
(function () {
  'use strict';
  const usuario = window.EF.exigirLogin();
  if (!usuario) return;
  const { api, el, aviso, confirmar, montarMenu, limparErros, limparAoEditar, erroNoCampo, mostrarErroApi, fmtNumero } = window.EF;
  montarMenu('chamines.html');
  const ehAdmin = usuario.perfil === 'admin';
  const $ = (id) => document.getElementById(id);

  const estado = { busca: '', ativa: '', ordenar: 'codigo', dir: 'asc' };
  let editandoId = null;
  let chaveDaChamine = null;

  // ---------- lista ----------
  async function carregar() {
    try {
      const chamines = await api('/api/chamines', { params: estado });
      desenharTabela(chamines);
    } catch (erro) { aviso(erro.message, 'erro'); }
  }

  function desenharTabela(chamines) {
    document.querySelectorAll('th.ordenavel').forEach((th) => {
      th.querySelector('.seta').textContent = th.dataset.campo === estado.ordenar ? (estado.dir === 'asc' ? '▲' : '▼') : '';
    });
    if (!chamines.length) {
      $('corpo').replaceChildren(el('tr', {}, el('td', { classe: 'vazio', colspan: 6, texto: 'Nenhuma chaminé encontrada.' })));
      return;
    }
    $('corpo').replaceChildren(...chamines.map((c) => {
      const limites = (c.limiteAtencao == null && c.limiteCritico == null)
        ? '—'
        : `${fmtNumero(c.limiteAtencao)} / ${fmtNumero(c.limiteCritico)} ${c.unidadeLimite}`;
      const acoes = ehAdmin
        ? el('div', { classe: 'acoes-linha' },
            botao('Editar', 'sec', () => abrirForm(c)),
            botao('Chave', 'sec', () => abrirChave(c)),
            botao('Excluir', 'perigo', () => excluir(c)))
        : '—';
      return el('tr', {},
        el('td', {}, el('strong', { texto: c.codigo })),
        el('td', { classe: 'quebra', texto: c.nome }),
        el('td', { classe: 'quebra', texto: c.localizacao || '—' }),
        el('td', { texto: limites }),
        el('td', {}, el('span', { classe: 'selo ' + (c.ativa ? 'ativa' : 'inativa'), texto: c.ativa ? 'Ativa' : 'Inativa' })),
        el('td', {}, acoes));
    }));
  }

  function botao(texto, tipo, aoClicar) {
    const b = el('button', { classe: 'btn mini ' + tipo, type: 'button', texto });
    b.addEventListener('click', aoClicar);
    return b;
  }

  document.querySelectorAll('th.ordenavel').forEach((th) => th.addEventListener('click', () => {
    if (estado.ordenar === th.dataset.campo) estado.dir = estado.dir === 'asc' ? 'desc' : 'asc';
    else { estado.ordenar = th.dataset.campo; estado.dir = 'asc'; }
    carregar();
  }));
  let atraso;
  $('filtro-busca').addEventListener('input', (e) => {
    clearTimeout(atraso);
    atraso = setTimeout(() => { estado.busca = e.target.value.trim(); carregar(); }, 250);
  });
  $('filtro-ativa').addEventListener('change', (e) => { estado.ativa = e.target.value; carregar(); });

  // ---------- formulário (criar / editar) ----------
  const form = $('form-chamine');
  const dlg = $('dlg-chamine');
  limparAoEditar(form);

  function abrirForm(c) {
    limparErros(form);
    form.reset();
    editandoId = c ? c._id : null;
    $('titulo-form').textContent = c ? 'Editar chaminé' : 'Nova chaminé';
    if (c) {
      form.codigo.value = c.codigo;
      form.nome.value = c.nome;
      form.localizacao.value = c.localizacao || '';
      form.descricao.value = c.descricao || '';
      form.limiteAtencao.value = c.limiteAtencao ?? '';
      form.limiteCritico.value = c.limiteCritico ?? '';
      form.unidadeLimite.value = c.unidadeLimite;
      form.ativa.checked = c.ativa;
    }
    dlg.showModal();
    form.codigo.focus();
  }

  function lerNumero(texto) {
    const t = String(texto).trim().replace(',', '.');
    if (t === '') return { valor: null };
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 ? { valor: n } : { erro: true };
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    limparErros(form);
    const f = form;
    let ok = true;
    const codigo = f.codigo.value.trim();
    const nome = f.nome.value.trim();
    if (!/^[A-Za-z0-9_-]{2,20}$/.test(codigo)) { erroNoCampo(f, 'codigo', 'Use 2 a 20 letras, números, hífen ou sublinhado.'); ok = false; }
    if (nome.length < 2) { erroNoCampo(f, 'nome', 'Informe o nome (mínimo 2 letras).'); ok = false; }
    const aten = lerNumero(f.limiteAtencao.value);
    const crit = lerNumero(f.limiteCritico.value);
    if (aten.erro) { erroNoCampo(f, 'limiteAtencao', 'Informe um número maior ou igual a zero.'); ok = false; }
    if (crit.erro) { erroNoCampo(f, 'limiteCritico', 'Informe um número maior ou igual a zero.'); ok = false; }
    if (!aten.erro && !crit.erro && aten.valor !== null && crit.valor !== null && crit.valor < aten.valor) {
      erroNoCampo(f, 'limiteCritico', 'O limite crítico deve ser maior ou igual ao de atenção.'); ok = false;
    }
    if (!ok) return;

    const corpo = {
      codigo, nome,
      localizacao: f.localizacao.value.trim(),
      descricao: f.descricao.value.trim(),
      limiteAtencao: aten.valor,
      limiteCritico: crit.valor,
      unidadeLimite: f.unidadeLimite.value,
      ativa: f.ativa.checked,
    };
    $('btn-salvar').disabled = true;
    try {
      if (editandoId) {
        await api(`/api/chamines/${editandoId}`, { metodo: 'PUT', corpo });
        aviso('Chaminé atualizada.');
        dlg.close();
      } else {
        const nova = await api('/api/chamines', { metodo: 'POST', corpo });
        aviso('Chaminé criada.');
        dlg.close();
        mostrarChave(nova.chaveApi, 'Chaminé criada. Use esta chave no firmware do ESP32 desta chaminé (cabeçalho x-api-key).', nova._id);
      }
      carregar();
    } catch (erro) { mostrarErroApi(form, erro); }
    finally { $('btn-salvar').disabled = false; }
  });
  $('btn-nova').addEventListener('click', () => abrirForm(null));
  $('btn-cancelar').addEventListener('click', () => dlg.close());
  if (ehAdmin) $('btn-nova').hidden = false;

  // ---------- excluir ----------
  async function excluir(c) {
    const sim = await confirmar('Excluir chaminé', `Excluir "${c.codigo} — ${c.nome}"? Esta ação não pode ser desfeita.`);
    if (!sim) return;
    try {
      await api(`/api/chamines/${c._id}`, { metodo: 'DELETE' });
      aviso('Chaminé excluída.');
      carregar();
    } catch (erro) { aviso(erro.message, 'erro'); }
  }

  // ---------- chave de API ----------
  const dlgChave = $('dlg-chave');
  function mostrarChave(chave, descricao, id) {
    chaveDaChamine = id;
    $('chave-valor').textContent = chave;
    if (descricao) $('chave-descricao').textContent = descricao;
    if (!dlgChave.open) dlgChave.showModal();
  }
  async function abrirChave(c) {
    try {
      const r = await api(`/api/chamines/${c._id}/chave`);
      mostrarChave(r.chaveApi, `Chave de ${c.codigo}. Use no firmware do ESP32 (cabeçalho x-api-key). Quem tiver esta chave pode enviar leituras para esta chaminé.`, c._id);
    } catch (erro) { aviso(erro.message, 'erro'); }
  }
  $('btn-nova-chave').addEventListener('click', async () => {
    const sim = await confirmar('Gerar nova chave', 'A chave atual deixará de valer e o ESP32 precisará receber a nova.', 'Gerar nova');
    if (!sim || !chaveDaChamine) return;
    try {
      const r = await api(`/api/chamines/${chaveDaChamine}/chave`, { metodo: 'POST' });
      $('chave-valor').textContent = r.chaveApi;
      aviso('Nova chave gerada.');
    } catch (erro) { aviso(erro.message, 'erro'); }
  });
  $('btn-copiar').addEventListener('click', async () => {
    const texto = $('chave-valor').textContent;
    try { await navigator.clipboard.writeText(texto); aviso('Chave copiada.'); }
    catch (e) {
      const faixa = document.createRange();
      faixa.selectNodeContents($('chave-valor'));
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(faixa);
      aviso('Selecione e copie a chave (Ctrl+C).', 'ok');
    }
  });
  $('btn-fechar-chave').addEventListener('click', () => { dlgChave.close(); $('chave-valor').textContent = ''; });

  carregar();
})();
