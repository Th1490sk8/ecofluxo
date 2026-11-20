// Tela de usuários (somente administrador): lista com busca/ordenação e CRUD.
(function () {
  'use strict';
  const eu = window.EF.exigirLogin({ soAdmin: true });
  if (!eu) return;
  const { api, el, aviso, confirmar, montarMenu, limparErros, limparAoEditar, erroNoCampo, mostrarErroApi, erroSenha, EMAIL_RE, fmtDataHora } = window.EF;
  montarMenu('usuarios.html');
  const $ = (id) => document.getElementById(id);

  const estado = { busca: '', perfil: '', ordenar: 'nome', dir: 'asc' };
  let editandoId = null;

  async function carregar() {
    try {
      const usuarios = await api('/api/usuarios', { params: estado });
      desenhar(usuarios);
    } catch (erro) { aviso(erro.message, 'erro'); }
  }

  function botao(texto, tipo, aoClicar) {
    const b = el('button', { classe: 'btn mini ' + tipo, type: 'button', texto });
    b.addEventListener('click', aoClicar);
    return b;
  }

  function desenhar(usuarios) {
    document.querySelectorAll('th.ordenavel').forEach((th) => {
      th.querySelector('.seta').textContent = th.dataset.campo === estado.ordenar ? (estado.dir === 'asc' ? '▲' : '▼') : '';
    });
    if (!usuarios.length) {
      $('corpo').replaceChildren(el('tr', {}, el('td', { classe: 'vazio', colspan: 6, texto: 'Nenhum usuário encontrado.' })));
      return;
    }
    $('corpo').replaceChildren(...usuarios.map((u) => {
      const proprio = u._id === eu._id;
      return el('tr', {},
        el('td', { classe: 'quebra' }, el('strong', { texto: u.nome }), proprio ? ' (você)' : ''),
        el('td', { texto: u.email }),
        el('td', {}, el('span', { classe: 'selo ' + (u.perfil === 'admin' ? 'admin' : ''), texto: u.perfil === 'admin' ? 'Administrador' : 'Operador' })),
        el('td', {}, el('span', { classe: 'selo ' + (u.ativo ? 'ativa' : 'inativa'), texto: u.ativo ? 'Ativo' : 'Desativado' })),
        el('td', { texto: fmtDataHora(u.criadoEm) }),
        el('td', {}, el('div', { classe: 'acoes-linha' },
          botao('Editar', 'sec', () => abrirForm(u)),
          proprio ? null : botao('Excluir', 'perigo', () => excluir(u)))));
    }));
  }

  document.querySelectorAll('th.ordenavel').forEach((th) => th.addEventListener('click', () => {
    if (estado.ordenar === th.dataset.campo) estado.dir = estado.dir === 'asc' ? 'desc' : 'asc';
    else { estado.ordenar = th.dataset.campo; estado.dir = 'asc'; }
    carregar();
  }));
  let atraso;
  $('f-busca').addEventListener('input', (e) => {
    clearTimeout(atraso);
    atraso = setTimeout(() => { estado.busca = e.target.value.trim(); carregar(); }, 250);
  });
  $('f-perfil').addEventListener('change', (e) => { estado.perfil = e.target.value; carregar(); });

  // ---------- formulário ----------
  const form = $('form-usuario');
  const dlg = $('dlg-usuario');
  limparAoEditar(form);

  function abrirForm(u) {
    limparErros(form);
    form.reset();
    editandoId = u ? u._id : null;
    $('titulo-form').textContent = u ? 'Editar usuário' : 'Novo usuário';
    $('rotulo-senha').textContent = u ? 'Nova senha (opcional)' : 'Senha *';
    $('dica-senha').textContent = u ? 'Deixe em branco para manter a senha atual.' : 'Mínimo de 8 caracteres, com letras e números.';
    if (u) {
      form.nome.value = u.nome;
      form.email.value = u.email;
      form.perfil.value = u.perfil;
      form.ativo.checked = u.ativo;
    }
    dlg.showModal();
    form.nome.focus();
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    limparErros(form);
    const f = form;
    let ok = true;
    if (f.nome.value.trim().length < 2) { erroNoCampo(f, 'nome', 'Informe o nome (mínimo 2 letras).'); ok = false; }
    if (!EMAIL_RE.test(f.email.value.trim())) { erroNoCampo(f, 'email', 'Informe um e-mail válido.'); ok = false; }
    if (!editandoId || f.senha.value) {
      const es = erroSenha(f.senha.value);
      if (es) { erroNoCampo(f, 'senha', es); ok = false; }
    }
    if (!ok) return;

    const corpo = { nome: f.nome.value.trim(), email: f.email.value.trim(), perfil: f.perfil.value, ativo: f.ativo.checked };
    if (f.senha.value) corpo.senha = f.senha.value;
    $('btn-salvar').disabled = true;
    try {
      if (editandoId) await api(`/api/usuarios/${editandoId}`, { metodo: 'PUT', corpo });
      else await api('/api/usuarios', { metodo: 'POST', corpo });
      dlg.close();
      aviso(`Usuário ${editandoId ? 'atualizado' : 'criado'}.`);
      carregar();
    } catch (erro) { mostrarErroApi(form, erro); }
    finally { $('btn-salvar').disabled = false; }
  });
  $('btn-novo').addEventListener('click', () => abrirForm(null));
  $('btn-cancelar').addEventListener('click', () => dlg.close());

  async function excluir(u) {
    const sim = await confirmar('Excluir usuário', `Excluir "${u.nome}" (${u.email})? Esta ação não pode ser desfeita.`);
    if (!sim) return;
    try {
      await api(`/api/usuarios/${u._id}`, { metodo: 'DELETE' });
      aviso('Usuário excluído.');
      carregar();
    } catch (erro) { aviso(erro.message, 'erro'); }
  }

  carregar();
})();
