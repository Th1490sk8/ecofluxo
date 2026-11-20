// Funções pequenas de regra de negócio, sem acesso ao banco.
const crypto = require('crypto');

// Compara a concentração com os limites da chaminé e devolve o status.
// Só compara se a unidade da medição for a mesma unidade dos limites.
function classificar(concentracao, unidade, chamine) {
  const { limiteAtencao, limiteCritico, unidadeLimite } = chamine;
  const temAtencao = typeof limiteAtencao === 'number';
  const temCritico = typeof limiteCritico === 'number';
  if (!temAtencao && !temCritico) return 'sem_limite';
  if (unidadeLimite && unidade !== unidadeLimite) return 'sem_limite';
  if (temCritico && concentracao >= limiteCritico) return 'critico';
  if (temAtencao && concentracao >= limiteAtencao) return 'atencao';
  return 'normal';
}

// Transforma texto digitado pelo usuário em um padrão seguro de busca
// (sem isso, "a.*" ou "(" seriam tratados como expressão regular).
function escaparRegex(texto) {
  return String(texto).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const gerarChaveApi = () => 'ef_' + crypto.randomBytes(24).toString('hex');

const ehObjectId = (v) => typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v);

// Converte "2026-11-20" (ou data ISO) em Date. Devolve null se for inválida.
function lerData(valor) {
  if (typeof valor !== 'string' || !valor.trim()) return null;
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Intervalo de datas do filtro: "de" começa à meia-noite e "ate" termina às 23:59:59
// no fuso do Brasil quando só a data é informada.
function intervaloDatas(de, ate, fuso) {
  const intervalo = {};
  const soData = /^\d{4}-\d{2}-\d{2}$/;
  if (de) {
    const d = lerData(soData.test(de) ? `${de}T00:00:00.000${fuso}` : de);
    if (d) intervalo.$gte = d;
  }
  if (ate) {
    const d = lerData(soData.test(ate) ? `${ate}T23:59:59.999${fuso}` : ate);
    if (d) intervalo.$lte = d;
  }
  return Object.keys(intervalo).length ? intervalo : null;
}

// Lê um número inteiro de uma query string dentro de limites.
function inteiro(valor, padrao, minimo, maximo) {
  const n = parseInt(valor, 10);
  if (!Number.isFinite(n)) return padrao;
  return Math.min(Math.max(n, minimo), maximo);
}

module.exports = {
  classificar,
  escaparRegex,
  gerarChaveApi,
  ehObjectId,
  lerData,
  intervaloDatas,
  inteiro,
};
