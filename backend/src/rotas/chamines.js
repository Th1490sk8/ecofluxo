// CRUD de chaminés (pontos de emissão).
// Todos os usuários logados podem consultar; só o administrador altera.
const express = require('express');
const { Chamine, Medicao, Leitura } = require('../modelos');
const { ah, autenticar, exigirPerfil, erroValidacao } = require('../middleware');
const { validarChamine } = require('../validacao');
const { escaparRegex, ehObjectId, gerarChaveApi, inteiro } = require('../regras');

const router = express.Router();
router.use(autenticar);

const ORDENAVEIS = ['nome', 'codigo', 'localizacao', 'ativa', 'criadoEm'];
const soAdmin = exigirPerfil('admin');

// GET /api/chamines?busca=&ativa=true|false&ordenar=&dir=
router.get('/', ah(async (req, res) => {
  const q = req.query;
  const filtro = {};
  if (q.ativa === 'true' || q.ativa === 'false') filtro.ativa = q.ativa === 'true';
  if (typeof q.busca === 'string' && q.busca.trim()) {
    const rx = escaparRegex(q.busca.trim().slice(0, 60));
    filtro.$or = ['nome', 'codigo', 'localizacao'].map((c) => ({ [c]: { $regex: rx, $options: 'i' } }));
  }
  const campo = ORDENAVEIS.includes(q.ordenar) ? q.ordenar : 'codigo';
  const dir = q.dir === 'desc' ? -1 : 1;
  const chamines = await Chamine.find(filtro).sort({ [campo]: dir, _id: 1 }).limit(inteiro(q.limite, 200, 1, 200));
  res.json(chamines);
}));

// GET /api/chamines/:id
router.get('/:id', ah(async (req, res) => {
  if (!ehObjectId(req.params.id)) return res.status(400).json({ erro: 'Identificador inválido.' });
  const chamine = await Chamine.findById(req.params.id);
  if (!chamine) return res.status(404).json({ erro: 'Chaminé não encontrada.' });
  res.json(chamine);
}));

// POST /api/chamines  (admin) -> devolve também a chave de API, que só aparece agora
router.post('/', soAdmin, ah(async (req, res) => {
  const { erros, dados } = validarChamine(req.body || {});
  if (erros.length) return erroValidacao(res, erros);
  if (await Chamine.exists({ codigo: dados.codigo })) {
    return res.status(409).json({ erro: 'Já existe uma chaminé com este código.' });
  }
  const chaveApi = gerarChaveApi();
  const chamine = await Chamine.create({ ...dados, chaveApi });
  res.status(201).json({ ...chamine.toJSON(), chaveApi });
}));

// PUT /api/chamines/:id  (admin)
router.put('/:id', soAdmin, ah(async (req, res) => {
  if (!ehObjectId(req.params.id)) return res.status(400).json({ erro: 'Identificador inválido.' });
  const { erros, dados } = validarChamine(req.body || {}, { parcial: true });
  if (erros.length) return erroValidacao(res, erros);
  const chamine = await Chamine.findById(req.params.id);
  if (!chamine) return res.status(404).json({ erro: 'Chaminé não encontrada.' });
  if (dados.codigo && dados.codigo !== chamine.codigo && (await Chamine.exists({ codigo: dados.codigo }))) {
    return res.status(409).json({ erro: 'Já existe uma chaminé com este código.' });
  }
  const mudouIdentificacao = (dados.nome !== undefined && dados.nome !== chamine.nome) ||
    (dados.codigo !== undefined && dados.codigo !== chamine.codigo);
  Object.assign(chamine, dados);
  await chamine.save();
  if (mudouIdentificacao) {
    // Mantém as cópias de nome/código nas medições em dia.
    await Medicao.updateMany({ chamine: chamine._id }, { $set: { chamineNome: chamine.nome, chamineCodigo: chamine.codigo } });
  }
  res.json(chamine);
}));

// DELETE /api/chamines/:id  (admin) -> só se não houver registros ligados a ela
router.delete('/:id', soAdmin, ah(async (req, res) => {
  if (!ehObjectId(req.params.id)) return res.status(400).json({ erro: 'Identificador inválido.' });
  const chamine = await Chamine.findById(req.params.id);
  if (!chamine) return res.status(404).json({ erro: 'Chaminé não encontrada.' });
  const [temMedicoes, temLeituras] = await Promise.all([
    Medicao.exists({ chamine: chamine._id }),
    Leitura.exists({ chamine: chamine._id }),
  ]);
  if (temMedicoes || temLeituras) {
    return res.status(409).json({ erro: 'Esta chaminé tem medições ou leituras registradas. Desative-a em vez de excluir.' });
  }
  await chamine.deleteOne();
  res.json({ mensagem: 'Chaminé excluída.' });
}));

// GET /api/chamines/:id/chave  (admin) -> chave de API do dispositivo
router.get('/:id/chave', soAdmin, ah(async (req, res) => {
  if (!ehObjectId(req.params.id)) return res.status(400).json({ erro: 'Identificador inválido.' });
  const chamine = await Chamine.findById(req.params.id).select('+chaveApi');
  if (!chamine) return res.status(404).json({ erro: 'Chaminé não encontrada.' });
  res.json({ chaveApi: chamine.chaveApi });
}));

// POST /api/chamines/:id/chave  (admin) -> gera uma chave nova (a antiga deixa de valer)
router.post('/:id/chave', soAdmin, ah(async (req, res) => {
  if (!ehObjectId(req.params.id)) return res.status(400).json({ erro: 'Identificador inválido.' });
  const chamine = await Chamine.findById(req.params.id).select('+chaveApi');
  if (!chamine) return res.status(404).json({ erro: 'Chaminé não encontrada.' });
  chamine.chaveApi = gerarChaveApi();
  await chamine.save();
  res.json({ chaveApi: chamine.chaveApi });
}));

module.exports = router;
