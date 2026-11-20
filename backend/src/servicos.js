// Regras que mexem com várias coleções ao mesmo tempo.
const { classificar } = require('./regras');

const GRAVIDADE = { sem_limite: 0, normal: 1, atencao: 2, critico: 3 };

// Preenche status e as cópias do nome/código da chaminé numa medição.
function preencherMedicao(medicao, chamine) {
  medicao.chamine = chamine._id;
  medicao.chamineCodigo = chamine.codigo;
  medicao.chamineNome = chamine.nome;
  medicao.status = classificar(medicao.concentracao, medicao.unidade, chamine);
  medicao.gravidade = GRAVIDADE[medicao.status];
  return medicao;
}

module.exports = { GRAVIDADE, preencherMedicao };
