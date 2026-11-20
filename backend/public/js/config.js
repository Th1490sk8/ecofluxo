// Endereço da API.
// - Aberto no servidor do próprio EcoFluxo (ou em localhost), as telas falam com o mesmo endereço.
// - Se as telas forem publicadas em OUTRO site (ex.: site estático do Render), elas usam o endereço abaixo
//   e esse site precisa estar na lista CORS_ORIGIN do servidor.
window.EF_CONFIG = {
  API_BASE: 'https://ecofluxo.onrender.com',
};
if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
  window.EF_CONFIG.API_BASE = ''; // desenvolvimento local: mesmo servidor
}
