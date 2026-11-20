// ==========================================================
// Modelos (coleções) do MongoDB
//   Usuario  -> coleção "usuarios"
//   Chamine  -> coleção "chamines"
//   Medicao  -> coleção "medicoes"   (registros de emissão: manuais e alertas do sensor)
//   Leitura  -> coleção "leituras"   (fluxo contínuo do ESP32, uma a cada 10 s)
// ==========================================================
const mongoose = require('mongoose');
const config = require('./config');
const {
  PERFIS,
  POLUENTES_VALORES,
  UNIDADES,
  STATUS_LEITURA,
  STATUS_MEDICAO,
  ORIGENS,
} = require('./constantes');

const { Schema } = mongoose;
const comDatas = { createdAt: 'criadoEm', updatedAt: 'atualizadoEm' };

function limparJson(doc, ret) {
  delete ret.__v;
  delete ret.senhaHash;
  return ret;
}

// ---------------- USUÁRIO ----------------
const usuarioSchema = new Schema(
  {
    nome: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120 },
    // Nunca guardamos a senha: só o hash (bcrypt). "select: false" impede de vir nas consultas.
    senhaHash: { type: String, required: true, select: false },
    perfil: { type: String, enum: PERFIS, default: 'operador' },
    ativo: { type: Boolean, default: true },
  },
  { timestamps: comDatas, collection: 'usuarios', toJSON: { transform: limparJson } }
);

// ---------------- CHAMINÉ (ponto de emissão) ----------------
const chamineSchema = new Schema(
  {
    nome: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    codigo: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 20 },
    localizacao: { type: String, trim: true, maxlength: 120, default: '' },
    descricao: { type: String, trim: true, maxlength: 300, default: '' },
    // Limites usados para classificar as medições manuais (mesma unidade em "unidadeLimite").
    limiteAtencao: { type: Number, min: 0, default: null },
    limiteCritico: { type: Number, min: 0, default: null },
    unidadeLimite: { type: String, enum: UNIDADES, default: 'ppm' },
    ativa: { type: Boolean, default: true },
    // Chave do dispositivo (ESP32) instalado nesta chaminé. Só o administrador vê.
    chaveApi: { type: String, required: true, unique: true, select: false },
  },
  { timestamps: comDatas, collection: 'chamines', toJSON: { transform: (d, r) => { delete r.__v; delete r.chaveApi; return r; } } }
);

// ---------------- MEDIÇÃO (registro de emissão) ----------------
const medicaoSchema = new Schema(
  {
    chamine: { type: Schema.Types.ObjectId, ref: 'Chamine', required: true },
    // Cópias do nome/código da chaminé e do nome do responsável ("referência estendida"):
    // permitem buscar e ordenar a lista sem precisar de junção entre coleções.
    chamineCodigo: { type: String, default: '' },
    chamineNome: { type: String, default: '' },
    poluente: { type: String, enum: POLUENTES_VALORES, required: true },
    concentracao: { type: Number, required: true, min: 0 },
    unidade: { type: String, enum: UNIDADES, default: 'ppm' },
    dataHora: { type: Date, required: true, default: Date.now },
    responsavel: { type: Schema.Types.ObjectId, ref: 'Usuario', default: null },
    responsavelNome: { type: String, default: 'Sistema (sensor)' },
    origem: { type: String, enum: ORIGENS, default: 'manual' },
    status: { type: String, enum: STATUS_MEDICAO, required: true },
    // Número que acompanha o status (0 sem limite, 1 normal, 2 atenção, 3 crítico): serve para ordenar por gravidade.
    gravidade: { type: Number, default: 0 },
    observacao: { type: String, trim: true, maxlength: 300, default: '' },
  },
  { timestamps: comDatas, collection: 'medicoes', toJSON: { transform: limparJson } }
);
medicaoSchema.index({ chamine: 1, dataHora: -1 });
medicaoSchema.index({ dataHora: -1 });

// ---------------- LEITURA (fluxo do ESP32) ----------------
const leituraSchema = new Schema({
  chamine: { type: Schema.Types.ObjectId, ref: 'Chamine', default: null },
  temperatura: { type: Number, required: true },
  umidade: { type: Number, required: true },
  gas: { type: Number, required: true },
  status: { type: String, enum: STATUS_LEITURA, required: true },
  exaustor: { type: Boolean, default: false }, // true = ventoinha 12 V ligada
  // Estimativas de ppm calculadas no ESP32 (curvas genéricas do datasheet do MQ-135).
  co2: { type: Number },
  nh3: { type: Number },
  alcool: { type: Number },
  tolueno: { type: Number },
  aceton: { type: Number },
  criadoEm: { type: Date, default: Date.now },
}, { collection: 'leituras', toJSON: { transform: limparJson } });

leituraSchema.index({ chamine: 1, criadoEm: -1 });
// Com RETENCAO_DIAS definido, o próprio MongoDB apaga leituras antigas (TTL).
// Sem ele, mantemos o índice comum (necessário para ordenar por data).
if (config.RETENCAO_DIAS > 0) {
  leituraSchema.index({ criadoEm: 1 }, { expireAfterSeconds: config.RETENCAO_DIAS * 86400 });
} else {
  leituraSchema.index({ criadoEm: -1 });
}

module.exports = {
  Usuario: mongoose.model('Usuario', usuarioSchema),
  Chamine: mongoose.model('Chamine', chamineSchema),
  Medicao: mongoose.model('Medicao', medicaoSchema),
  Leitura: mongoose.model('Leitura', leituraSchema),
};
