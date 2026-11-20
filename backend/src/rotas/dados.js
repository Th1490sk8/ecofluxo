// Leituras contínuas do ESP32 e consultas do painel.
//   POST /api/dados            -> ESP32 (identificado pela chave x-api-key)
//   GET  /api/dados            -> painel (exige login)
//   GET  /api/dados/ultimo     -> painel
//   GET  /api/dados/estatisticas -> painel
const express = require('express');
const mongoose = require('mongoose');
const config = require('../config');
const { Leitura, Chamine, Medicao } = require('../modelos');
const { ah, autenticar, erroValidacao } = require('../middleware');
const { validarLeitura } = require('../validacao');
const { GRAVIDADE } = require('../servicos');
const { ehObjectId, inteiro } = require('../regras');

const router = express.Router();

// Descobre de qual chaminé é a leitura: pela chave do dispositivo ou, se o ESP32
// ainda não manda chave (e ela não é obrigatória), pela chaminé padrão.
async function chamineDoDispositivo(req) {
  const chave = req.get('x-api-key');
  if (chave) {
    const chamine = await Chamine.findOne({ chaveApi: chave });
    return chamine ? { chamine } : { erro: 401, mensagem: 'Chave de API inválida.' };
  }
  if (config.EXIGIR_CHAVE_API) return { erro: 401, mensagem: 'Chave de API obrigatória (cabeçalho x-api-key).' };
  const padrao = await Chamine.findOne({ codigo: config.CHAMINE_PADRAO_CODIGO });
  return padrao ? { chamine: padrao } : { erro: 503, mensagem: 'Chaminé padrão ainda não configurada.' };
}

const ROTULO_STATUS = { normal: 'normal', atencao: 'atenção', critico: 'crítico' };

// Registra um alerta (Medicao de origem "sensor") quando o status piora ou muda para atenção/crítico.
async function registrarAlerta(chamine, leitura, statusAnterior) {
  const medicao = new Medicao({
    chamine: chamine._id,
    chamineCodigo: chamine.codigo,
    chamineNome: chamine.nome,
    poluente: 'Gas MQ-135',
    concentracao: leitura.gas,
    unidade: 'ADC',
    dataHora: leitura.criadoEm,
    responsavel: null,
    responsavelNome: 'Sistema (sensor)',
    origem: 'sensor',
    status: leitura.status,
    gravidade: GRAVIDADE[leitura.status],
    observacao: `Alerta automático: status mudou de ${ROTULO_STATUS[statusAnterior] || 'sem leitura anterior'} ` +
      `para ${ROTULO_STATUS[leitura.status]}. Temperatura ${leitura.temperatura} °C, umidade ${leitura.umidade} %.`,
  });
  await medicao.save();
}

router.post('/', ah(async (req, res) => {
  const origem = await chamineDoDispositivo(req);
  if (origem.erro) return res.status(origem.erro).json({ erro: origem.mensagem });
  const { chamine } = origem;
  if (!chamine.ativa) return res.status(403).json({ erro: 'Chaminé desativada.' });

  const { erros, dados } = validarLeitura(req.body || {});
  if (erros.length) return erroValidacao(res, erros);

  const anterior = await Leitura.findOne({ chamine: chamine._id }).sort({ criadoEm: -1 }).select('status');
  const leitura = await Leitura.create({ ...dados, chamine: chamine._id });

  if (dados.status !== 'normal' && (!anterior || anterior.status !== dados.status)) {
    try {
      await registrarAlerta(chamine, leitura, anterior && anterior.status);
    } catch (erro) {
      console.error('Não foi possível registrar o alerta:', erro.message); // a leitura já foi salva
    }
  }
  res.status(201).json({ mensagem: 'Leitura salva com sucesso.', dados: leitura });
}));

// Daqui para baixo é só para quem está logado.
router.use(autenticar);

function filtroChamine(q) {
  if (q.chamine === undefined || q.chamine === '') return {};
  if (!ehObjectId(q.chamine)) return null;
  return { chamine: new mongoose.Types.ObjectId(q.chamine) };
}

// Últimas N leituras (padrão 50, máximo 500), em ordem cronológica para o gráfico.
router.get('/', ah(async (req, res) => {
  const filtro = filtroChamine(req.query);
  if (!filtro) return res.status(400).json({ erro: 'Filtro "chamine" inválido.' });
  const limite = inteiro(req.query.limite, 50, 1, 500);
  const leituras = await Leitura.find(filtro).sort({ criadoEm: -1 }).limit(limite);
  res.json(leituras.reverse());
}));

router.get('/ultimo', ah(async (req, res) => {
  const filtro = filtroChamine(req.query);
  if (!filtro) return res.status(400).json({ erro: 'Filtro "chamine" inválido.' });
  const ultima = await Leitura.findOne(filtro).sort({ criadoEm: -1 });
  res.json(ultima || {});
}));

router.get('/estatisticas', ah(async (req, res) => {
  const filtro = filtroChamine(req.query);
  if (!filtro) return res.status(400).json({ erro: 'Filtro "chamine" inválido.' });
  const stats = await Leitura.aggregate([
    { $match: filtro },
    { $group: { _id: '$status', total: { $sum: 1 } } },
  ]);
  res.json(stats);
}));

module.exports = router;
