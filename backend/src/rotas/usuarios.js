// CRUD de usuários (somente administrador).
const express = require('express');
const bcrypt = require('bcryptjs');
const { Usuario, Medicao } = require('../modelos');
const { ah, autenticar, exigirPerfil, erroValidacao } = require('../middleware');
const { validarUsuario } = require('../validacao');
const { escaparRegex, ehObjectId, inteiro } = require('../regras');

const router = express.Router();
router.use(autenticar, exigirPerfil('admin'));

const ORDENAVEIS = ['nome', 'email', 'perfil', 'ativo', 'criadoEm'];

// GET /api/usuarios?busca=&perfil=&ordenar=&dir=
router.get('/', ah(async (req, res) => {
  const q = req.query;
  const filtro = {};
  if (typeof q.perfil === 'string' && q.perfil) filtro.perfil = q.perfil;
  if (typeof q.busca === 'string' && q.busca.trim()) {
    const rx = escaparRegex(q.busca.trim().slice(0, 60));
    filtro.$or = [{ nome: { $regex: rx, $options: 'i' } }, { email: { $regex: rx, $options: 'i' } }];
  }
  const campo = ORDENAVEIS.includes(q.ordenar) ? q.ordenar : 'nome';
  const dir = q.dir === 'desc' ? -1 : 1;
  const usuarios = await Usuario.find(filtro).sort({ [campo]: dir, _id: 1 }).limit(inteiro(q.limite, 200, 1, 200));
  res.json(usuarios);
}));

// POST /api/usuarios
router.post('/', ah(async (req, res) => {
  const { erros, dados } = validarUsuario(req.body || {});
  if (erros.length) return erroValidacao(res, erros);
  if (await Usuario.exists({ email: dados.email })) {
    return res.status(409).json({ erro: 'Este e-mail já está cadastrado.' });
  }
  const usuario = await Usuario.create({
    nome: dados.nome,
    email: dados.email,
    senhaHash: await bcrypt.hash(dados.senha, 10),
    perfil: dados.perfil || 'operador',
    ativo: dados.ativo !== false,
  });
  res.status(201).json(usuario);
}));

// PUT /api/usuarios/:id  (só os campos enviados são alterados)
router.put('/:id', ah(async (req, res) => {
  if (!ehObjectId(req.params.id)) return res.status(400).json({ erro: 'Identificador inválido.' });
  const { erros, dados } = validarUsuario(req.body || {}, { parcial: true });
  if (erros.length) return erroValidacao(res, erros);
  const usuario = await Usuario.findById(req.params.id);
  if (!usuario) return res.status(404).json({ erro: 'Usuário não encontrado.' });

  const ehOProprio = String(usuario._id) === String(req.usuario._id);
  if (ehOProprio && ((dados.perfil && dados.perfil !== 'admin') || dados.ativo === false)) {
    return res.status(400).json({ erro: 'Você não pode remover o seu próprio acesso de administrador.' });
  }
  if (dados.email && dados.email !== usuario.email && (await Usuario.exists({ email: dados.email }))) {
    return res.status(409).json({ erro: 'Este e-mail já está cadastrado.' });
  }

  if (dados.nome !== undefined) usuario.nome = dados.nome;
  if (dados.email !== undefined) usuario.email = dados.email;
  if (dados.perfil !== undefined) usuario.perfil = dados.perfil;
  if (dados.ativo !== undefined) usuario.ativo = dados.ativo;
  if (dados.senha !== undefined) usuario.senhaHash = await bcrypt.hash(dados.senha, 10);
  await usuario.save();

  if (dados.nome !== undefined) {
    await Medicao.updateMany({ responsavel: usuario._id }, { $set: { responsavelNome: usuario.nome } });
  }
  res.json(usuario);
}));

// DELETE /api/usuarios/:id
router.delete('/:id', ah(async (req, res) => {
  if (!ehObjectId(req.params.id)) return res.status(400).json({ erro: 'Identificador inválido.' });
  if (String(req.usuario._id) === req.params.id) {
    return res.status(400).json({ erro: 'Você não pode excluir a sua própria conta.' });
  }
  const usuario = await Usuario.findById(req.params.id);
  if (!usuario) return res.status(404).json({ erro: 'Usuário não encontrado.' });
  if (await Medicao.exists({ responsavel: usuario._id })) {
    return res.status(409).json({ erro: 'Este usuário tem medições registradas. Desative-o em vez de excluir.' });
  }
  await usuario.deleteOne();
  res.json({ mensagem: 'Usuário excluído.' });
}));

module.exports = router;
