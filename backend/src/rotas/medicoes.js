// CRUD de medições (registros de emissão) com busca, filtros, ordenação e paginação.
// - Operador e administrador podem registrar medições manuais.
// - Editar/excluir uma medição manual: o autor ou um administrador.
// - Alertas automáticos do sensor (origem "sensor") não podem ser editados;
//   só o administrador pode excluí-los.
const express = require('express');
const { Medicao, Chamine } = require('../modelos');
const { ah, autenticar, erroValidacao } = require('../middleware');
const { validarMedicao } = require('../validacao');
const { preencherMedicao } = require('../servicos');
const config = require('../config');
const {
  POLUENTES,
  UNIDADES,
  STATUS_MEDICAO,
  ORIGENS,
  POLUENTES_VALORES,
} = require('../constantes');
const { escaparRegex, ehObjectId, intervaloDatas, inteiro } = require('../regras');

const router = express.Router();
router.use(autenticar);

// Campo de ordenação aceito -> campo real no banco ("status" ordena por gravidade).
const ORDENAVEIS = {
  dataHora: 'dataHora',
  concentracao: 'concentracao',
  poluente: 'poluente',
  status: 'gravidade',
  chamine: 'chamineNome',
  responsavel: 'responsavelNome',
  origem: 'origem',
};

const podeAlterar = (usuario, medicao) =>
  usuario.perfil === 'admin' ||
  (medicao.responsavel && String(medicao.responsavel) === String(usuario._id));

// GET /api/medicoes/meta -> listas para montar os selects das telas
router.get('/meta', (req, res) => {
  res.json({ poluentes: POLUENTES, unidades: UNIDADES, status: STATUS_MEDICAO, origens: ORIGENS });
});

// GET /api/medicoes?busca=&chamine=&poluente=&status=&origem=&de=&ate=&ordenar=&dir=&pagina=&limite=
router.get('/', ah(async (req, res) => {
  const q = req.query;
  const filtro = {};

  for (const [chave, validos] of [['poluente', POLUENTES_VALORES], ['status', STATUS_MEDICAO], ['origem', ORIGENS]]) {
    if (q[chave] === undefined || q[chave] === '') continue;
    if (typeof q[chave] !== 'string' || !validos.includes(q[chave])) {
      return res.status(400).json({ erro: `Filtro "${chave}" inválido.` });
    }
    filtro[chave] = q[chave];
  }
  if (q.chamine !== undefined && q.chamine !== '') {
    if (!ehObjectId(q.chamine)) return res.status(400).json({ erro: 'Filtro "chamine" inválido.' });
    filtro.chamine = q.chamine;
  }
  const periodo = intervaloDatas(
    typeof q.de === 'string' ? q.de : '',
    typeof q.ate === 'string' ? q.ate : '',
    config.FUSO
  );
  if (periodo) filtro.dataHora = periodo;
  if (typeof q.busca === 'string' && q.busca.trim()) {
    const rx = escaparRegex(q.busca.trim().slice(0, 60));
    filtro.$or = ['chamineNome', 'chamineCodigo', 'poluente', 'responsavelNome', 'observacao']
      .map((c) => ({ [c]: { $regex: rx, $options: 'i' } }));
  }

  const campo = ORDENAVEIS[q.ordenar] || 'dataHora';
  const dir = q.dir === 'asc' ? 1 : -1;
  const limite = inteiro(q.limite, 10, 1, 100);
  const total = await Medicao.countDocuments(filtro);
  const paginas = Math.max(1, Math.ceil(total / limite));
  const pagina = inteiro(q.pagina, 1, 1, paginas);

  const itens = await Medicao.find(filtro)
    .sort({ [campo]: dir, _id: dir })
    .skip((pagina - 1) * limite)
    .limit(limite);

  res.json({ itens, total, pagina, paginas, limite });
}));

// GET /api/medicoes/:id
router.get('/:id', ah(async (req, res) => {
  if (!ehObjectId(req.params.id)) return res.status(400).json({ erro: 'Identificador inválido.' });
  const medicao = await Medicao.findById(req.params.id);
  if (!medicao) return res.status(404).json({ erro: 'Medição não encontrada.' });
  res.json(medicao);
}));

// POST /api/medicoes
router.post('/', ah(async (req, res) => {
  const { erros, dados } = validarMedicao(req.body || {});
  if (erros.length) return erroValidacao(res, erros);
  const chamine = await Chamine.findById(dados.chamine);
  if (!chamine) return res.status(400).json({ erro: 'Chaminé não encontrada.' });
  if (!chamine.ativa) return res.status(400).json({ erro: 'Esta chaminé está desativada.' });

  const medicao = new Medicao({
    ...dados,
    unidade: dados.unidade || 'ppm',
    responsavel: req.usuario._id,
    responsavelNome: req.usuario.nome,
    origem: 'manual',
  });
  preencherMedicao(medicao, chamine);
  await medicao.save();
  res.status(201).json(medicao);
}));

// PUT /api/medicoes/:id
router.put('/:id', ah(async (req, res) => {
  if (!ehObjectId(req.params.id)) return res.status(400).json({ erro: 'Identificador inválido.' });
  const medicao = await Medicao.findById(req.params.id);
  if (!medicao) return res.status(404).json({ erro: 'Medição não encontrada.' });
  if (medicao.origem === 'sensor') {
    return res.status(403).json({ erro: 'Alertas automáticos do sensor não podem ser editados.' });
  }
  if (!podeAlterar(req.usuario, medicao)) {
    return res.status(403).json({ erro: 'Só o responsável pela medição ou um administrador pode editá-la.' });
  }
  const { erros, dados } = validarMedicao(req.body || {}, { parcial: true });
  if (erros.length) return erroValidacao(res, erros);

  let chamine;
  if (dados.chamine && dados.chamine !== String(medicao.chamine)) {
    chamine = await Chamine.findById(dados.chamine);
    if (!chamine) return res.status(400).json({ erro: 'Chaminé não encontrada.' });
    if (!chamine.ativa) return res.status(400).json({ erro: 'Esta chaminé está desativada.' });
  } else {
    chamine = await Chamine.findById(medicao.chamine);
  }
  delete dados.chamine;
  Object.assign(medicao, dados);
  preencherMedicao(medicao, chamine);
  await medicao.save();
  res.json(medicao);
}));

// DELETE /api/medicoes/:id
router.delete('/:id', ah(async (req, res) => {
  if (!ehObjectId(req.params.id)) return res.status(400).json({ erro: 'Identificador inválido.' });
  const medicao = await Medicao.findById(req.params.id);
  if (!medicao) return res.status(404).json({ erro: 'Medição não encontrada.' });
  const permitido = medicao.origem === 'sensor'
    ? req.usuario.perfil === 'admin'
    : podeAlterar(req.usuario, medicao);
  if (!permitido) {
    return res.status(403).json({ erro: 'Você não tem permissão para excluir esta medição.' });
  }
  await medicao.deleteOne();
  res.json({ mensagem: 'Medição excluída.' });
}));

module.exports = router;
