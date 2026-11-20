// ==========================================================
// PROJETO ECOFLUXO - Servidor Backend (v2)
// Recebe os dados do ESP32, grava no MongoDB Atlas e oferece
// o site com login, cadastro de usuários, CRUD de chaminés e
// medições, e o painel de monitoramento.
// ==========================================================
const config = require('./src/config');
const { criarApp } = require('./src/app');
const { conectar } = require('./src/db');

if (require.main === module) {
  const app = criarApp();
  app.listen(config.PORT, () => console.log(`Servidor EcoFluxo rodando na porta ${config.PORT}`));
  // O servidor já atende enquanto conecta ao banco; falha de conexão fica registrada no log.
  conectar().catch((erro) => console.error('Erro ao conectar no MongoDB:', erro.message));
}

module.exports = { criarApp };
