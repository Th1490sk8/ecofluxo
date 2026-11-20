// Validação dos campos que chegam do navegador ou do ESP32.
// Cada função devolve { erros, dados }:
//   erros -> lista de { campo, mensagem } (vazia quando está tudo certo)
//   dados -> só os campos aceitos, já limpos (sem espaços, no tipo certo)
// Nenhum campo desconhecido passa adiante.
const {
  PERFIS,
  POLUENTES_VALORES,
  UNIDADES,
  STATUS_LEITURA,
} = require('./constantes');
const { ehObjectId, lerData } = require('./regras');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CODIGO_RE = /^[A-Za-z0-9_-]+$/;

const vazio = (v) => v === undefined || v === null || v === '';

function campoTexto(corpo, campo, rotulo, { min = 0, max = 200, obrigatorio }, erros, dados) {
  const v = corpo[campo];
  if (vazio(v)) {
    if (obrigatorio) erros.push({ campo, mensagem: `${rotulo} é obrigatório.` });
    else if (v === '' && campo in corpo) dados[campo] = '';
    return;
  }
  if (typeof v !== 'string') {
    erros.push({ campo, mensagem: `${rotulo} deve ser um texto.` });
    return;
  }
  const t = v.trim();
  if (t.length < min) erros.push({ campo, mensagem: `${rotulo} deve ter pelo menos ${min} caracteres.` });
  else if (t.length > max) erros.push({ campo, mensagem: `${rotulo} deve ter no máximo ${max} caracteres.` });
  else dados[campo] = t;
}

function campoNumero(corpo, campo, rotulo, { min = -Infinity, max = Infinity, obrigatorio, anulavel }, erros, dados) {
  const v = corpo[campo];
  if (vazio(v)) {
    if (obrigatorio) erros.push({ campo, mensagem: `${rotulo} é obrigatório.` });
    else if (anulavel && campo in corpo) dados[campo] = null;
    return;
  }
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(',', '.')) : NaN;
  if (!Number.isFinite(n)) erros.push({ campo, mensagem: `${rotulo} deve ser um número.` });
  else if (n < min || n > max) erros.push({ campo, mensagem: `${rotulo} deve estar entre ${min} e ${max}.` });
  else dados[campo] = n;
}

function campoLista(corpo, campo, rotulo, opcoes, obrigatorio, erros, dados) {
  const v = corpo[campo];
  if (vazio(v)) {
    if (obrigatorio) erros.push({ campo, mensagem: `${rotulo} é obrigatório.` });
    return;
  }
  if (typeof v !== 'string' || !opcoes.includes(v)) erros.push({ campo, mensagem: `${rotulo} inválido.` });
  else dados[campo] = v;
}

function campoBooleano(corpo, campo, rotulo, erros, dados) {
  const v = corpo[campo];
  if (v === undefined) return;
  if (typeof v !== 'boolean') erros.push({ campo, mensagem: `${rotulo} deve ser verdadeiro ou falso.` });
  else dados[campo] = v;
}

// Regra de senha: 8 a 72 caracteres, com pelo menos uma letra e um número.
// (72 é o limite do bcrypt.)
function erroSenha(senha) {
  if (typeof senha !== 'string') return 'Senha deve ser um texto.';
  if (senha.length < 8) return 'A senha deve ter pelo menos 8 caracteres.';
  if (senha.length > 72) return 'A senha deve ter no máximo 72 caracteres.';
  if (!/[A-Za-z]/.test(senha) || !/\d/.test(senha)) return 'A senha deve ter letras e números.';
  return null;
}

function validarEmail(corpo, erros, dados, obrigatorio) {
  const v = corpo.email;
  if (vazio(v)) {
    if (obrigatorio) erros.push({ campo: 'email', mensagem: 'E-mail é obrigatório.' });
    return;
  }
  if (typeof v !== 'string') return erros.push({ campo: 'email', mensagem: 'E-mail deve ser um texto.' });
  const t = v.trim().toLowerCase();
  if (t.length > 120 || !EMAIL_RE.test(t)) erros.push({ campo: 'email', mensagem: 'E-mail inválido.' });
  else dados.email = t;
}

function validarUsuario(corpo, { parcial = false } = {}) {
  const erros = [];
  const dados = {};
  campoTexto(corpo, 'nome', 'Nome', { min: 2, max: 80, obrigatorio: !parcial }, erros, dados);
  validarEmail(corpo, erros, dados, !parcial);
  if (!vazio(corpo.senha) || !parcial) {
    const e = vazio(corpo.senha) ? 'Senha é obrigatória.' : erroSenha(corpo.senha);
    if (e) erros.push({ campo: 'senha', mensagem: e });
    else dados.senha = corpo.senha;
  }
  campoLista(corpo, 'perfil', 'Perfil', PERFIS, false, erros, dados);
  campoBooleano(corpo, 'ativo', 'Ativo', erros, dados);
  return { erros, dados };
}

function validarChamine(corpo, { parcial = false } = {}) {
  const erros = [];
  const dados = {};
  campoTexto(corpo, 'nome', 'Nome', { min: 2, max: 80, obrigatorio: !parcial }, erros, dados);
  campoTexto(corpo, 'codigo', 'Código', { min: 2, max: 20, obrigatorio: !parcial }, erros, dados);
  if (dados.codigo !== undefined) {
    if (!CODIGO_RE.test(dados.codigo)) {
      erros.push({ campo: 'codigo', mensagem: 'Código só pode ter letras, números, hífen e sublinhado.' });
    } else {
      dados.codigo = dados.codigo.toUpperCase();
    }
  }
  campoTexto(corpo, 'localizacao', 'Localização', { max: 120 }, erros, dados);
  campoTexto(corpo, 'descricao', 'Descrição', { max: 300 }, erros, dados);
  campoNumero(corpo, 'limiteAtencao', 'Limite de atenção', { min: 0, max: 1e7, anulavel: true }, erros, dados);
  campoNumero(corpo, 'limiteCritico', 'Limite crítico', { min: 0, max: 1e7, anulavel: true }, erros, dados);
  campoLista(corpo, 'unidadeLimite', 'Unidade do limite', UNIDADES, false, erros, dados);
  campoBooleano(corpo, 'ativa', 'Ativa', erros, dados);
  if (typeof dados.limiteAtencao === 'number' && typeof dados.limiteCritico === 'number' &&
      dados.limiteCritico < dados.limiteAtencao) {
    erros.push({ campo: 'limiteCritico', mensagem: 'O limite crítico deve ser maior ou igual ao de atenção.' });
  }
  return { erros, dados };
}

function validarMedicao(corpo, { parcial = false } = {}) {
  const erros = [];
  const dados = {};
  if (vazio(corpo.chamine)) {
    if (!parcial) erros.push({ campo: 'chamine', mensagem: 'Chaminé é obrigatória.' });
  } else if (!ehObjectId(corpo.chamine)) {
    erros.push({ campo: 'chamine', mensagem: 'Chaminé inválida.' });
  } else {
    dados.chamine = corpo.chamine;
  }
  campoLista(corpo, 'poluente', 'Poluente', POLUENTES_VALORES, !parcial, erros, dados);
  campoNumero(corpo, 'concentracao', 'Concentração', { min: 0, max: 1e7, obrigatorio: !parcial }, erros, dados);
  campoLista(corpo, 'unidade', 'Unidade', UNIDADES, false, erros, dados);
  campoTexto(corpo, 'observacao', 'Observação', { max: 300 }, erros, dados);
  if (!vazio(corpo.dataHora)) {
    const d = lerData(corpo.dataHora);
    if (!d) erros.push({ campo: 'dataHora', mensagem: 'Data e hora inválidas.' });
    else if (d.getTime() > Date.now() + 5 * 60 * 1000) {
      erros.push({ campo: 'dataHora', mensagem: 'A data e hora não pode estar no futuro.' });
    } else dados.dataHora = d;
  } else if (!parcial) {
    dados.dataHora = new Date();
  }
  return { erros, dados };
}

// Leitura enviada pelo ESP32. Faixas físicas dos sensores (DHT11 e ADC de 12 bits).
function validarLeitura(corpo) {
  const erros = [];
  const dados = {};
  campoNumero(corpo, 'temperatura', 'temperatura', { min: -40, max: 125, obrigatorio: true }, erros, dados);
  campoNumero(corpo, 'umidade', 'umidade', { min: 0, max: 100, obrigatorio: true }, erros, dados);
  campoNumero(corpo, 'gas', 'gas', { min: 0, max: 4095, obrigatorio: true }, erros, dados);
  campoLista(corpo, 'status', 'status', STATUS_LEITURA, true, erros, dados);
  for (const gas of ['co2', 'nh3', 'alcool', 'tolueno', 'aceton']) {
    campoNumero(corpo, gas, gas, { min: 0, max: 1e6 }, erros, dados);
  }
  dados.exaustor = corpo.exaustor === true || corpo.exaustor === 'true' || corpo.exaustor === 1;
  return { erros, dados };
}

module.exports = {
  erroSenha,
  validarUsuario,
  validarChamine,
  validarMedicao,
  validarLeitura,
};
