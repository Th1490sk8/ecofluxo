// ==========================================================
// EcoFluxo - Configuração central
// Tudo o que muda de um ambiente para outro (seu computador,
// Render) vem de variáveis de ambiente. Veja o arquivo
// .env.example para a lista completa.
// ==========================================================
require('dotenv').config({ quiet: true });
const crypto = require('crypto');

const e = process.env;
const lista = (valor, padrao = '') =>
  (valor || padrao).split(',').map((s) => s.trim()).filter(Boolean);

const config = {
  PORT: e.PORT || 3000,
  MONGODB_URI: e.MONGODB_URI,

  // Segredo usado para assinar o token de login (JWT).
  JWT_SECRET: e.JWT_SECRET || '',
  JWT_EXPIRA: e.JWT_EXPIRA || '8h',

  // Se preenchido, quem se cadastra precisa informar este código.
  CODIGO_CADASTRO: e.CODIGO_CADASTRO || '',

  // Endereços de sites que podem chamar a API pelo navegador.
  CORS_ORIGIN: lista(e.CORS_ORIGIN, 'https://ecofluxo-1.onrender.com'),

  // true = o ESP32 é obrigado a mandar o cabeçalho x-api-key.
  EXIGIR_CHAVE_API: e.EXIGIR_CHAVE_API === 'true',

  // Se maior que 0, leituras do sensor com mais dias que isso são apagadas
  // automaticamente pelo MongoDB (índice TTL). 0 = guarda tudo.
  RETENCAO_DIAS: parseInt(e.RETENCAO_DIAS, 10) || 0,

  // Código da chaminé que recebe as leituras quando o ESP32 não manda chave.
  CHAMINE_PADRAO_CODIGO: (e.CHAMINE_PADRAO_CODIGO || 'CH-01').toUpperCase(),

  // Administrador criado na primeira execução (se ainda não houver usuários).
  ADMIN_EMAIL: (e.ADMIN_EMAIL || '').toLowerCase(),
  ADMIN_SENHA: e.ADMIN_SENHA || '',
  ADMIN_NOME: e.ADMIN_NOME || 'Administrador',

  // Dados de demonstração (2 operadores, 2 chaminés e 4 medições de exemplo).
  SEED_DEMO: e.SEED_DEMO === 'true',
  SEED_SENHA_DEMO: e.SEED_SENHA_DEMO || '',

  // Tentativas de login/cadastro por IP a cada 15 minutos.
  LIMITE_LOGIN: parseInt(e.LIMITE_LOGIN, 10) || 10,

  // Brasil não tem horário de verão desde 2019.
  FUSO: '-03:00',
};

if (!config.JWT_SECRET) {
  config.JWT_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn(
    '[AVISO] JWT_SECRET não definido: usando um segredo temporário. ' +
      'Todos precisarão entrar de novo a cada reinício. Defina JWT_SECRET no Render.'
  );
}

module.exports = config;
