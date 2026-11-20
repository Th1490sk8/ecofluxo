// Middlewares compartilhados: autenticação (token JWT), perfis e erros.
const jwt = require('jsonwebtoken');
const config = require('./config');
const { Usuario } = require('./modelos');

// Permite usar async/await nas rotas sem try/catch em todas.
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function gerarToken(usuario) {
  return jwt.sign({ sub: String(usuario._id), perfil: usuario.perfil }, config.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: config.JWT_EXPIRA,
  });
}

// Exige "Authorization: Bearer <token>" válido e usuário ainda ativo.
// O perfil é lido do banco (não do token), então mudar o perfil vale na hora.
const autenticar = ah(async (req, res, next) => {
  const [tipo, token] = (req.headers.authorization || '').split(' ');
  if (tipo !== 'Bearer' || !token) {
    return res.status(401).json({ erro: 'Faça login para continuar.' });
  }
  let payload;
  try {
    payload = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return res.status(401).json({ erro: 'Sessão inválida ou expirada. Entre novamente.' });
  }
  const usuario = await Usuario.findById(payload.sub);
  if (!usuario || !usuario.ativo) {
    return res.status(401).json({ erro: 'Usuário inexistente ou desativado.' });
  }
  req.usuario = usuario;
  next();
});

const exigirPerfil = (...perfis) => (req, res, next) => {
  if (!perfis.includes(req.usuario.perfil)) {
    return res.status(403).json({ erro: 'Você não tem permissão para esta ação.' });
  }
  next();
};

// Resposta padrão para campos inválidos.
const erroValidacao = (res, erros) =>
  res.status(400).json({ erro: 'Dados inválidos.', detalhes: erros });

// eslint-disable-next-line no-unused-vars
function tratarErros(err, req, res, next) {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ erro: 'JSON inválido.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ erro: 'Requisição grande demais.' });
  if (err.name === 'CastError') return res.status(400).json({ erro: 'Identificador ou valor inválido.' });
  if (err.name === 'ValidationError') return res.status(400).json({ erro: 'Dados inválidos.', detalhes: Object.values(err.errors).map((e) => ({ campo: e.path, mensagem: e.message })) });
  if (err.code === 11000) return res.status(409).json({ erro: 'Já existe um registro com esse valor único.' });
  console.error(err);
  res.status(500).json({ erro: 'Erro interno do servidor.' });
}

module.exports = { ah, gerarToken, autenticar, exigirPerfil, erroValidacao, tratarErros };
