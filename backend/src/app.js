// Monta o aplicativo Express: segurança, rotas da API e arquivos do site.
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const config = require('./config');
const { tratarErros } = require('./middleware');

function criarApp({ limiteLogin } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // o Render coloca um proxy na frente; sem isso o limite de requisições erra o IP

  // Cabeçalhos de segurança. A política de conteúdo só deixa carregar scripts do próprio site.
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }));

  // CORS: só os sites da lista CORS_ORIGIN podem chamar a API pelo navegador.
  // (O ESP32 e o próprio site do servidor não são afetados.)
  app.use('/api', cors({
    origin: (origem, cb) => cb(null, !origem || config.CORS_ORIGIN.includes(origem)),
    allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    maxAge: 600,
  }));

  app.use(express.json({ limit: '20kb' }));

  // Limite de tentativas de login/cadastro por IP (barra tentativa de adivinhar senha).
  const limitarAuth = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: limiteLogin || config.LIMITE_LOGIN,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { erro: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' },
  });
  app.use('/api/auth/login', limitarAuth);
  app.use('/api/auth/registro', limitarAuth);

  // Limite geral da API (o envio do ESP32 fica de fora: ele já é identificado pela chave).
  app.use('/api', rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 2000,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: (req) => req.method === 'POST' && req.path === '/dados',
    message: { erro: 'Muitas requisições. Aguarde um pouco.' },
  }));

  app.get('/api/saude', (req, res) => {
    res.json({ ok: true, banco: mongoose.connection.readyState === 1 });
  });
  app.use('/api/auth', require('./rotas/auth'));
  app.use('/api/usuarios', require('./rotas/usuarios'));
  app.use('/api/chamines', require('./rotas/chamines'));
  app.use('/api/medicoes', require('./rotas/medicoes'));
  app.use('/api/dados', require('./rotas/dados'));
  app.use('/api', (req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));

  // Site (telas HTML/JS)
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use(tratarErros);
  return app;
}

module.exports = { criarApp };
