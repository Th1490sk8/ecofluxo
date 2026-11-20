// Tela de medições: lista com busca, filtros, ordenação, paginação e CRUD.
(function () {
  'use strict';
  const usuario = window.EF.exigirLogin();
  if (!usuario) return;
  const {
    api, el, aviso, confirmar, montarMenu, preencherSelect, limparErros, limparAoEditar, erroNoCampo, mostrarErroApi,
    fmtDataHora, fmtNumero, seloStatus, paraDatetimeLocal, ROTULO_STATUS,
  } = window.EF;
  montarMenu('medicoes.html');
  const ehAdmin = usuario.perfil === 'admin';
  const $ = (id) => document.getElementById(id);

  const estado = { busca: '', chamine: '', poluente: '', status: '', origem: '', de: '', ate: '', ordenar: 'dataHora', dir: 'desc', pagina: 1, limite: 10 };
  let meta = { poluentes: [], unidades: [], status: [], origens: [] };
  let chamines = [];
  let editandoId = null;
  const rotuloPoluente = (v) => (meta.poluentes.find((p) => p.valor === v) || {}).rotulo || v;

  // ---------- lista ----------
  async function carregar() {
    try {
      const r = await api('/api/medicoes', { params: estado });
      estado.pagina = r.pagina;
      desenhar(r);
    } catch (erro) { aviso(erro.message, 'erro'); }
  }

  const podeAlterar = (m) => m.origem === 'manual' && (ehAdmin || m.responsavel === usuario._id);
  const podeExcluir = (m) => (m.origem === 'sensor' ? ehAdmin : podeAlterar(m));

  function botao(texto, tipo, aoClicar) {
    const b = el('button', { classe: 'btn mini ' + tipo, type: 'button', texto });
    b.addEventListener('click', aoClicar);
    return b;
  }

  function desenhar(r) {
    document.querySelectorAll('th.ordenavel').forEach((th) => {
      th.querySelector('.seta').textContent = th.dataset.campo === estado.ordenar ? (estado.dir === 'asc' ? '▲' : '▼') : '';
    });
    if (!r.itens.length) {
      $('corpo').replaceChildren(el('tr', {}, el('td', { classe: 'vazio', colspan: 8, texto: 'Nenhuma medição encontrada com estes filtros.' })));
    } else {
      $('corpo').replaceChildren(...r.itens.map((m) => {
        const acoes = [];
        if (podeAlterar(m)) acoes.push(botao('Editar', 'sec', () => abrirForm(m)));
        if (podeExcluir(m)) acoes.push(botao('Excluir', 'perigo', () => excluir(m)));
        return el('tr', { 'data-id': m._id },
          el('td', { texto: fmtDataHora(m.dataHora) }),
          el('td', { classe: 'quebra', title: m.chamineNome, texto: m.chamineCodigo }),
          el('td', { texto: rotuloPoluente(m.poluente) }),
          el('td', { texto: `${fmtNumero(m.concentracao)} ${m.unidade}` }),
          el('td', {}, seloStatus(m.status)),
          el('td', {}, el('span', { classe: 'selo ' + (m.origem === 'sensor' ? 'sensor' : ''), texto: m.origem === 'sensor' ? 'Sensor' : 'Manual' })),
          el('td', { texto: m.responsavelNome }),
          el('td', {}, acoes.length ? el('div', { classe: 'acoes-linha' }, acoes) : '—'));
      }));
    }
    const inicio = r.total ? (r.pagina - 1) * r.limite + 1 : 0;
    const fim = Math.min(r.pagina * r.limite, r.total);
    $('info-pagina').textContent = `Mostrando ${inicio}–${fim} de ${r.total} registro(s)`;
    $('pagina-atual').textContent = `Página ${r.pagina} de ${r.paginas}`;
    $('btn-anterior').disabled = r.pagina <= 1;
    $('btn-proxima').disabled = r.pagina >= r.paginas;
  }

  // ---------- filtros e ordenação ----------
  document.querySelectorAll('th.ordenavel').forEach((th) => th.addEventListener('click', () => {
    if (estado.ordenar === th.dataset.campo) estado.dir = estado.dir === 'asc' ? 'desc' : 'asc';
    else { estado.ordenar = th.dataset.campo; estado.dir = th.dataset.campo === 'dataHora' ? 'desc' : 'asc'; }
    estado.pagina = 1;
    carregar();
  }));
  const ligar = [['f-chamine', 'chamine'], ['f-poluente', 'poluente'], ['f-status', 'status'], ['f-origem', 'origem'], ['f-de', 'de'], ['f-ate', 'ate']];
  for (const [id, chave] of ligar) {
    $(id).addEventListener('change', (e) => { estado[chave] = e.target.value; estado.pagina = 1; carregar(); });
  }
  let atraso;
  $('f-busca').addEventListener('input', (e) => {
    clearTimeout(atraso);
    atraso = setTimeout(() => { estado.busca = e.target.value.trim(); estado.pagina = 1; carregar(); }, 250);
  });
  $('f-limite').addEventListener('change', (e) => { estado.limite = Number(e.target.value); estado.pagina = 1; carregar(); });
  $('btn-anterior').addEventListener('click', () => { estado.pagina -= 1; carregar(); });
  $('btn-proxima').addEventListener('click', () => { estado.pagina += 1; carregar(); });
  $('btn-limpar').addEventListener('click', () => {
    Object.assign(estado, { busca: '', chamine: '', poluente: '', status: '', origem: '', de: '', ate: '', pagina: 1 });
    $('f-busca').value = '';
    for (const [id] of ligar) $(id).value = '';
    carregar();
  });

  // ---------- formulário ----------
  const form = $('form-medicao');
  const dlg = $('dlg-medicao');
  limparAoEditar(form);

  function abrirForm(m) {
    limparErros(form);
    form.reset();
    editandoId = m ? m._id : null;
    $('titulo-form').textContent = m ? 'Editar medição' : 'Nova medição';
    const ativas = chamines.filter((c) => c.ativa || (m && c._id === m.chamine));
    preencherSelect(form.chamine, ativas.map((c) => ({ valor: c._id, rotulo: `${c.codigo} — ${c.nome}` })), 'Selecione...');
    preencherSelect(form.poluente, meta.poluentes, 'Selecione...');
    preencherSelect(form.unidade, meta.unidades.map((u) => ({ valor: u, rotulo: u === 'mg/Nm3' ? 'mg/Nm³' : u })));
    if (m) {
      form.chamine.value = m.chamine;
      form.poluente.value = m.poluente;
      form.concentracao.value = m.concentracao;
      form.unidade.value = m.unidade;
      form.dataHora.value = paraDatetimeLocal(m.dataHora);
      form.observacao.value = m.observacao || '';
      $('dica-responsavel').textContent = `Responsável: ${m.responsavelNome}`;
    } else {
      form.dataHora.value = paraDatetimeLocal(new Date().toISOString());
      $('dica-responsavel').textContent = `Responsável pela leitura: ${usuario.nome} (você).`;
    }
    dlg.showModal();
    form.chamine.focus();
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    limparErros(form);
    const f = form;
    let ok = true;
    if (!f.chamine.value) { erroNoCampo(f, 'chamine', 'Selecione a chaminé.'); ok = false; }
    if (!f.poluente.value) { erroNoCampo(f, 'poluente', 'Selecione o gás ou poluente.'); ok = false; }
    const texto = f.concentracao.value.trim().replace(',', '.');
    const conc = Number(texto);
    if (texto === '' || !Number.isFinite(conc)) { erroNoCampo(f, 'concentracao', 'Informe um número.'); ok = false; }
    else if (conc < 0) { erroNoCampo(f, 'concentracao', 'A concentração não pode ser negativa.'); ok = false; }
    if (!f.dataHora.value) { erroNoCampo(f, 'dataHora', 'Informe a data e a hora.'); ok = false; }
    else if (new Date(f.dataHora.value).getTime() > Date.now() + 5 * 60 * 1000) { erroNoCampo(f, 'dataHora', 'A data e hora não pode estar no futuro.'); ok = false; }
    if (!ok) return;

    const corpo = {
      chamine: f.chamine.value,
      poluente: f.poluente.value,
      concentracao: conc,
      unidade: f.unidade.value,
      dataHora: new Date(f.dataHora.value).toISOString(),
      observacao: f.observacao.value.trim(),
    };
    $('btn-salvar').disabled = true;
    try {
      const salva = editandoId
        ? await api(`/api/medicoes/${editandoId}`, { metodo: 'PUT', corpo })
        : await api('/api/medicoes', { metodo: 'POST', corpo });
      dlg.close();
      aviso(`Medição ${editandoId ? 'atualizada' : 'registrada'}: status ${ROTULO_STATUS[salva.status] || salva.status}.`);
      carregar();
    } catch (erro) { mostrarErroApi(form, erro); }
    finally { $('btn-salvar').disabled = false; }
  });
  $('btn-nova').addEventListener('click', () => abrirForm(null));
  $('btn-cancelar').addEventListener('click', () => dlg.close());

  async function excluir(m) {
    const sim = await confirmar('Excluir medição', `Excluir a medição de ${rotuloPoluente(m.poluente)} em ${m.chamineCodigo} (${fmtDataHora(m.dataHora)})?`);
    if (!sim) return;
    try {
      await api(`/api/medicoes/${m._id}`, { metodo: 'DELETE' });
      aviso('Medição excluída.');
      carregar();
    } catch (erro) { aviso(erro.message, 'erro'); }
  }

  // ---------- início ----------
  async function iniciar() {
    try {
      [meta, chamines] = await Promise.all([api('/api/medicoes/meta'), api('/api/chamines')]);
      preencherSelect($('f-chamine'), chamines.map((c) => ({ valor: c._id, rotulo: `${c.codigo} — ${c.nome}` })), 'Todas');
      preencherSelect($('f-poluente'), meta.poluentes, 'Todos');
      preencherSelect($('f-status'), meta.status.map((s) => ({ valor: s, rotulo: ROTULO_STATUS[s] })), 'Todos');
      preencherSelect($('f-origem'), meta.origens.map((o) => ({ valor: o, rotulo: o === 'sensor' ? 'Sensor (alerta automático)' : 'Manual' })), 'Todas');
      carregar();
    } catch (erro) { aviso(erro.message, 'erro'); }
  }
  iniciar();
})();
