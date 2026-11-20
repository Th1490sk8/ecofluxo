// Cadastro, login e troca de senha.
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const config = require('../config');
const { Usuario } = require('../modelos');
const { ah, gerarToken, autenticar, erroValidacao } = require('../middleware');
const { validarUsuario, erroSenha } = require('../validacao');

const router = express.Router();

// Hash de mentira: quando o e-mail não existe, comparamos com ele para o tempo de
// resposta ser parecido e ninguém descobrir quais e-mails estão cadastrados.
const HASH_FALSO = bcrypt.hashSync('senha-falsa-para-tempo-constante', 10);

function codigoConfere(informado) {
  if (!config.CODIGO_CADASTRO) return true;
  if (typeof informado !== 'string') return false;
  const a = Buffer.from(informado);
  const b = Buffer.from(config.CODIGO_CADASTRO);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// POST /api/auth/registro  -> cria um operador (o perfil NUNCA vem do corpo da requisição)
router.post('/registro', ah(async (req, res) => {
  const corpo = req.body || {};
  const { erros, dados } = validarUsuario(corpo);
  if (erros.length) return erroValidacao(res, erros);
  if (!codigoConfere(corpo.codigo)) {
    return res.status(403).json({ erro: 'Código de cadastro incorreto.' });
  }
  if (await Usuario.exists({ email: dados.email })) {
    return res.status(409).json({ erro: 'Este e-mail já está cadastrado.' });
  }
  // Se o banco estiver sem usuários, o primeiro cadastro vira administrador.
  const primeiro = (await Usuario.estimatedDocumentCount()) === 0;
  const usuario = await Usuario.create({
    nome: dados.nome,
    email: dados.email,
    senhaHash: await bcrypt.hash(dados.senha, 10),
    perfil: primeiro ? 'admin' : 'operador',
  });
  res.status(201).json({ mensagem: 'Cadastro realizado com sucesso.', usuario });
}));

// POST /api/auth/login
router.post('/login', ah(async (req, res) => {
  const { email, senha } = req.body || {};
  if (typeof email !== 'string' || typeof senha !== 'string' || !email.trim() || !senha) {
    return erroValidacao(res, [{ campo: 'email', mensagem: 'Informe e-mail e senha.' }]);
  }
  const usuario = await Usuario.findOne({ email: email.trim().toLowerCase() }).select('+senhaHash');
  const confere = await bcrypt.compare(senha, usuario ? usuario.senhaHash : HASH_FALSO);
  if (!usuario || !confere) {
    return res.status(401).json({ erro: 'E-mail ou senha inválidos.' });
  }
  if (!usuario.ativo) {
    return res.status(403).json({ erro: 'Usuário desativado. Procure o administrador.' });
  }
  res.json({ token: gerarToken(usuario), usuario });
}));

// GET /api/auth/me
router.get('/me', autenticar, (req, res) => res.json({ usuario: req.usuario }));

// PUT /api/auth/senha  { senhaAtual, novaSenha }
router.put('/senha', autenticar, ah(async (req, res) => {
  const { senhaAtual, novaSenha } = req.body || {};
  const erro = erroSenha(novaSenha);
  if (erro) return erroValidacao(res, [{ campo: 'novaSenha', mensagem: erro }]);
  const usuario = await Usuario.findById(req.usuario._id).select('+senhaHash');
  if (typeof senhaAtual !== 'string' || !(await bcrypt.compare(senhaAtual, usuario.senhaHash))) {
    return res.status(400).json({ erro: 'Senha atual incorreta.' });
  }
  usuario.senhaHash = await bcrypt.hash(novaSenha, 10);
  await usuario.save();
  res.json({ mensagem: 'Senha alterada com sucesso.' });
}));

module.exports = router;
