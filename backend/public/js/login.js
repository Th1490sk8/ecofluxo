// Tela de login e de cadastro de usuário (com validação dos campos).
(function () {
  'use strict';
  const { api, aviso, Sessao, limparErros, limparAoEditar, erroNoCampo, erroGeral, mostrarErroApi, erroSenha, EMAIL_RE } = window.EF;

  const formLogin = document.getElementById('form-login');
  const formCadastro = document.getElementById('form-cadastro');
  const abaEntrar = document.getElementById('aba-entrar');
  const abaCriar = document.getElementById('aba-criar');
  limparAoEditar(formLogin);
  limparAoEditar(formCadastro);

  if (Sessao.token() && Sessao.usuario()) location.replace('index.html');
  if (new URLSearchParams(location.search).has('expirou')) {
    erroGeral(formLogin, 'Sua sessão expirou. Entre novamente.');
  }

  function mostrarAba(entrar) {
    formLogin.hidden = !entrar;
    formCadastro.hidden = entrar;
    abaEntrar.classList.toggle('ativo', entrar);
    abaCriar.classList.toggle('ativo', !entrar);
  }
  abaEntrar.addEventListener('click', () => mostrarAba(true));
  abaCriar.addEventListener('click', () => mostrarAba(false));

  async function entrar(email, senha, form) {
    const r = await api('/api/auth/login', { metodo: 'POST', corpo: { email, senha }, publico: true });
    Sessao.salvar(r.token, r.usuario);
    location.href = 'index.html';
  }

  formLogin.addEventListener('submit', async (e) => {
    e.preventDefault();
    limparErros(formLogin);
    const { email, senha } = Object.fromEntries(new FormData(formLogin));
    let ok = true;
    if (!EMAIL_RE.test(email.trim())) { erroNoCampo(formLogin, 'email', 'Informe um e-mail válido.'); ok = false; }
    if (!senha) { erroNoCampo(formLogin, 'senha', 'Informe a senha.'); ok = false; }
    if (!ok) return;
    const botao = document.getElementById('btn-entrar');
    botao.disabled = true;
    try {
      await entrar(email.trim(), senha, formLogin);
    } catch (erro) {
      mostrarErroApi(formLogin, erro);
      botao.disabled = false;
    }
  });

  formCadastro.addEventListener('submit', async (e) => {
    e.preventDefault();
    limparErros(formCadastro);
    const d = Object.fromEntries(new FormData(formCadastro));
    let ok = true;
    if (d.nome.trim().length < 2) { erroNoCampo(formCadastro, 'nome', 'Informe o nome (mínimo 2 letras).'); ok = false; }
    if (!EMAIL_RE.test(d.email.trim())) { erroNoCampo(formCadastro, 'email', 'Informe um e-mail válido.'); ok = false; }
    const es = erroSenha(d.senha);
    if (es) { erroNoCampo(formCadastro, 'senha', es); ok = false; }
    else if (d.senha !== d.confirma) { erroNoCampo(formCadastro, 'confirma', 'As senhas não são iguais.'); ok = false; }
    if (!ok) return;
    const botao = document.getElementById('btn-cadastrar');
    botao.disabled = true;
    try {
      await api('/api/auth/registro', {
        metodo: 'POST', publico: true,
        corpo: { nome: d.nome.trim(), email: d.email.trim(), senha: d.senha, codigo: d.codigo || undefined },
      });
      aviso('Cadastro realizado! Entrando...');
      await entrar(d.email.trim(), d.senha, formCadastro);
    } catch (erro) {
      mostrarErroApi(formCadastro, erro);
      botao.disabled = false;
    }
  });
})();
