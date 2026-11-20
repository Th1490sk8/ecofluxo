// Testes da API do EcoFluxo. Rodam contra um MongoDB de teste (nunca o de produção).
//   MONGODB_URI_TESTE=mongodb://127.0.0.1:27017/ecofluxo_teste npm test
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'segredo-de-teste';
process.env.MONGODB_URI = process.env.MONGODB_URI_TESTE || 'mongodb://127.0.0.1:27017/ecofluxo_teste';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const config = require('../src/config');
const { criarApp } = require('../src/app');
const { prepararDados } = require('../src/db');
const { Usuario, Chamine, Medicao, Leitura } = require('../src/modelos');
const { gerarToken } = require('../src/middleware');

const app = criarApp({ limiteLogin: 1000 });
const SENHA = 'Senha1234';

let admin, operador1, operador2, tAdmin, tOp1, tOp2, chPadrao, ch2;
const auth = (t) => ({ Authorization: `Bearer ${t}` });

async function novoUsuario(nome, email, perfil) {
  const u = await Usuario.create({ nome, email, perfil, senhaHash: await bcrypt.hash(SENHA, 10) });
  return { u, token: gerarToken(u) };
}

before(async () => {
  await mongoose.connect(config.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await prepararDados();
  ({ u: admin, token: tAdmin } = await novoUsuario('Admin Teste', 'admin@teste.com', 'admin'));
  ({ u: operador1, token: tOp1 } = await novoUsuario('Operador Um', 'op1@teste.com', 'operador'));
  ({ u: operador2, token: tOp2 } = await novoUsuario('Operador Dois', 'op2@teste.com', 'operador'));
  chPadrao = await Chamine.findOne({ codigo: 'CH-01' });
});

after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

describe('Inicialização', () => {
  it('cria a chaminé padrão do protótipo com limites do firmware', () => {
    assert.ok(chPadrao);
    assert.equal(chPadrao.limiteAtencao, 1500);
    assert.equal(chPadrao.limiteCritico, 2800);
    assert.equal(chPadrao.unidadeLimite, 'ADC');
  });

  it('liga leituras antigas (sem chaminé) à chaminé padrão', async () => {
    await Leitura.collection.insertOne({ temperatura: 30, umidade: 60, gas: 900, status: 'normal', criadoEm: new Date() });
    const { prepararDados: preparar } = require('../src/db');
    await preparar();
    const sem = await Leitura.countDocuments({ chamine: null });
    assert.equal(sem, 0);
    await Leitura.deleteMany({});
  });

  it('GET /api/saude responde sem login', async () => {
    const r = await request(app).get('/api/saude');
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
  });
});

describe('Cadastro de usuário (validação de campos)', () => {
  it('rejeita nome curto, e-mail inválido e senha fraca com mensagens por campo', async () => {
    const r = await request(app).post('/api/auth/registro').send({ nome: 'A', email: 'sem-arroba', senha: '123' });
    assert.equal(r.status, 400);
    const campos = r.body.detalhes.map((d) => d.campo).sort();
    assert.deepEqual(campos, ['email', 'nome', 'senha']);
  });

  it('rejeita senha sem número ou sem letra', async () => {
    for (const senha of ['somenteletras', '1234567890']) {
      const r = await request(app).post('/api/auth/registro').send({ nome: 'Fulano', email: 'f@teste.com', senha });
      assert.equal(r.status, 400, senha);
    }
  });

  it('cadastra operador (e ignora tentativa de se declarar admin)', async () => {
    const r = await request(app).post('/api/auth/registro')
      .send({ nome: 'Maria Silva', email: 'MARIA@teste.com', senha: SENHA, perfil: 'admin' });
    assert.equal(r.status, 201);
    assert.equal(r.body.usuario.perfil, 'operador');
    assert.equal(r.body.usuario.email, 'maria@teste.com');
    assert.equal(r.body.usuario.senhaHash, undefined);
  });

  it('guarda só o hash da senha, nunca a senha', async () => {
    const u = await Usuario.findOne({ email: 'maria@teste.com' }).select('+senhaHash');
    assert.notEqual(u.senhaHash, SENHA);
    assert.ok(u.senhaHash.startsWith('$2'));
  });

  it('rejeita e-mail repetido (409)', async () => {
    const r = await request(app).post('/api/auth/registro').send({ nome: 'Outra Maria', email: 'maria@teste.com', senha: SENHA });
    assert.equal(r.status, 409);
  });

  it('exige o código de cadastro quando configurado', async () => {
    config.CODIGO_CADASTRO = 'segredo-turma';
    try {
      const sem = await request(app).post('/api/auth/registro').send({ nome: 'Joao Pedro', email: 'jp@teste.com', senha: SENHA });
      assert.equal(sem.status, 403);
      const com = await request(app).post('/api/auth/registro').send({ nome: 'Joao Pedro', email: 'jp@teste.com', senha: SENHA, codigo: 'segredo-turma' });
      assert.equal(com.status, 201);
    } finally {
      config.CODIGO_CADASTRO = '';
    }
  });
});

describe('Login', () => {
  it('entra com e-mail e senha corretos e devolve token + usuário', async () => {
    const r = await request(app).post('/api/auth/login').send({ email: 'ADMIN@teste.com', senha: SENHA });
    assert.equal(r.status, 200);
    assert.ok(r.body.token);
    assert.equal(r.body.usuario.perfil, 'admin');
    assert.equal(r.body.usuario.senhaHash, undefined);
  });

  it('recusa senha errada e e-mail inexistente com a mesma mensagem (401)', async () => {
    const a = await request(app).post('/api/auth/login').send({ email: 'admin@teste.com', senha: 'Errada123' });
    const b = await request(app).post('/api/auth/login').send({ email: 'nao@existe.com', senha: SENHA });
    assert.equal(a.status, 401);
    assert.equal(b.status, 401);
    assert.equal(a.body.erro, b.body.erro);
  });

  it('valida campos vazios (400) e recusa injeção de operador do MongoDB', async () => {
    const vazio = await request(app).post('/api/auth/login').send({});
    assert.equal(vazio.status, 400);
    const inj = await request(app).post('/api/auth/login').send({ email: { $gt: '' }, senha: { $gt: '' } });
    assert.equal(inj.status, 400);
  });

  it('bloqueia usuário desativado (403)', async () => {
    const { u } = await novoUsuario('Inativo', 'inativo@teste.com', 'operador');
    u.ativo = false;
    await u.save();
    const r = await request(app).post('/api/auth/login').send({ email: 'inativo@teste.com', senha: SENHA });
    assert.equal(r.status, 403);
  });

  it('limita tentativas de login por IP (429)', async () => {
    const limitado = criarApp({ limiteLogin: 3 });
    let ultimo;
    for (let i = 0; i < 5; i++) {
      ultimo = await request(limitado).post('/api/auth/login').send({ email: 'x@x.com', senha: 'Errada123' });
    }
    assert.equal(ultimo.status, 429);
  });

  it('GET /api/auth/me devolve o usuário logado', async () => {
    const r = await request(app).get('/api/auth/me').set(auth(tOp1));
    assert.equal(r.status, 200);
    assert.equal(r.body.usuario.email, 'op1@teste.com');
  });

  it('troca a própria senha exigindo a senha atual', async () => {
    const { token } = await novoUsuario('Troca Senha', 'troca@teste.com', 'operador');
    const errada = await request(app).put('/api/auth/senha').set(auth(token)).send({ senhaAtual: 'Outra1234', novaSenha: 'NovaSenha99' });
    assert.equal(errada.status, 400);
    const fraca = await request(app).put('/api/auth/senha').set(auth(token)).send({ senhaAtual: SENHA, novaSenha: 'abc' });
    assert.equal(fraca.status, 400);
    const ok = await request(app).put('/api/auth/senha').set(auth(token)).send({ senhaAtual: SENHA, novaSenha: 'NovaSenha99' });
    assert.equal(ok.status, 200);
    const login = await request(app).post('/api/auth/login').send({ email: 'troca@teste.com', senha: 'NovaSenha99' });
    assert.equal(login.status, 200);
  });
});

describe('Proteção das rotas', () => {
  it('rotas protegidas recusam acesso sem token (401)', async () => {
    for (const rota of ['/api/chamines', '/api/medicoes', '/api/usuarios', '/api/dados', '/api/dados/ultimo', '/api/auth/me']) {
      const r = await request(app).get(rota);
      assert.equal(r.status, 401, rota);
    }
  });

  it('recusa token adulterado, token com outro segredo e token expirado', async () => {
    const valido = tAdmin;
    const adulterado = valido.slice(0, -3) + 'abc';
    const outroSegredo = jwt.sign({ sub: String(admin._id) }, 'outro-segredo');
    const expirado = jwt.sign({ sub: String(admin._id) }, config.JWT_SECRET, { expiresIn: -10 });
    for (const t of [adulterado, outroSegredo, expirado]) {
      const r = await request(app).get('/api/chamines').set(auth(t));
      assert.equal(r.status, 401);
    }
  });

  it('usuário desativado perde o acesso mesmo com token ainda válido', async () => {
    const { u, token } = await novoUsuario('Vai Sair', 'saiu@teste.com', 'operador');
    assert.equal((await request(app).get('/api/chamines').set(auth(token))).status, 200);
    u.ativo = false;
    await u.save();
    assert.equal((await request(app).get('/api/chamines').set(auth(token))).status, 401);
  });

  it('operador não acessa a gestão de usuários (403)', async () => {
    const r = await request(app).get('/api/usuarios').set(auth(tOp1));
    assert.equal(r.status, 403);
  });

  it('CORS só libera os sites da lista', async () => {
    const ok = await request(app).get('/api/saude').set('Origin', 'https://ecofluxo-1.onrender.com');
    assert.equal(ok.headers['access-control-allow-origin'], 'https://ecofluxo-1.onrender.com');
    const ruim = await request(app).get('/api/saude').set('Origin', 'https://site-malicioso.example');
    assert.equal(ruim.headers['access-control-allow-origin'], undefined);
  });

  it('envia cabeçalhos de segurança (helmet/CSP) e não revela o Express', async () => {
    const r = await request(app).get('/api/saude');
    assert.ok(r.headers['content-security-policy'].includes("script-src 'self'"));
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(r.headers['x-powered-by'], undefined);
  });

  it('JSON malformado devolve 400 e corpo grande demais devolve 413', async () => {
    const ruim = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": ');
    assert.equal(ruim.status, 400);
    const grande = await request(app).post('/api/auth/login').send({ email: 'a@a.com', senha: 'x'.repeat(30000) });
    assert.equal(grande.status, 413);
  });
});

describe('CRUD de usuários (admin)', () => {
  let criado;

  it('cria usuário com perfil escolhido', async () => {
    const r = await request(app).post('/api/usuarios').set(auth(tAdmin))
      .send({ nome: 'Carlos Operador', email: 'carlos@teste.com', senha: SENHA, perfil: 'operador' });
    assert.equal(r.status, 201);
    criado = r.body;
  });

  it('lista com busca e ordenação', async () => {
    const r = await request(app).get('/api/usuarios?busca=carlos&ordenar=nome&dir=asc').set(auth(tAdmin));
    assert.equal(r.status, 200);
    assert.equal(r.body.length, 1);
    const todos = await request(app).get('/api/usuarios?ordenar=nome&dir=desc').set(auth(tAdmin));
    const nomes = todos.body.map((u) => u.nome);
    assert.deepEqual(nomes, [...nomes].sort().reverse());
  });

  it('edita nome, perfil e ativo; troca de nome atualiza as medições dele', async () => {
    const op = await novoUsuario('Antes Nome', 'antes@teste.com', 'operador');
    const m = await request(app).post('/api/medicoes').set(auth(op.token))
      .send({ chamine: String(chPadrao._id), poluente: 'CO2', concentracao: 400, unidade: 'ppm' });
    assert.equal(m.status, 201);
    const r = await request(app).put(`/api/usuarios/${op.u._id}`).set(auth(tAdmin)).send({ nome: 'Depois Nome' });
    assert.equal(r.status, 200);
    const med = await Medicao.findById(m.body._id);
    assert.equal(med.responsavelNome, 'Depois Nome');
  });

  it('não deixa o admin se rebaixar, se desativar ou se excluir', async () => {
    assert.equal((await request(app).put(`/api/usuarios/${admin._id}`).set(auth(tAdmin)).send({ perfil: 'operador' })).status, 400);
    assert.equal((await request(app).put(`/api/usuarios/${admin._id}`).set(auth(tAdmin)).send({ ativo: false })).status, 400);
    assert.equal((await request(app).delete(`/api/usuarios/${admin._id}`).set(auth(tAdmin))).status, 400);
  });

  it('bloqueia e-mail repetido na edição (409) e identificador inválido (400)', async () => {
    assert.equal((await request(app).put(`/api/usuarios/${criado._id}`).set(auth(tAdmin)).send({ email: 'admin@teste.com' })).status, 409);
    assert.equal((await request(app).put('/api/usuarios/123').set(auth(tAdmin)).send({ nome: 'Xx' })).status, 400);
  });

  it('não exclui usuário que tem medições (409) e exclui quem não tem', async () => {
    const comMedicao = await novoUsuario('Tem Medicao', 'tem@teste.com', 'operador');
    await request(app).post('/api/medicoes').set(auth(comMedicao.token)).send({ chamine: String(chPadrao._id), poluente: 'CO', concentracao: 10 });
    assert.equal((await request(app).delete(`/api/usuarios/${comMedicao.u._id}`).set(auth(tAdmin))).status, 409);
    assert.equal((await request(app).delete(`/api/usuarios/${criado._id}`).set(auth(tAdmin))).status, 200);
  });
});

describe('CRUD de chaminés', () => {
  let nova;

  it('operador consulta mas não cria, edita nem exclui (403)', async () => {
    assert.equal((await request(app).get('/api/chamines').set(auth(tOp1))).status, 200);
    assert.equal((await request(app).post('/api/chamines').set(auth(tOp1)).send({ nome: 'X Chaminé', codigo: 'X-1' })).status, 403);
    assert.equal((await request(app).put(`/api/chamines/${chPadrao._id}`).set(auth(tOp1)).send({ nome: 'Novo Nome' })).status, 403);
    assert.equal((await request(app).delete(`/api/chamines/${chPadrao._id}`).set(auth(tOp1))).status, 403);
  });

  it('admin cria chaminé; código vira maiúsculo e a chave de API aparece só na criação', async () => {
    const r = await request(app).post('/api/chamines').set(auth(tAdmin))
      .send({ nome: 'Chaminé Norte', codigo: 'ch-10', localizacao: 'Setor Norte', limiteAtencao: 80, limiteCritico: 120, unidadeLimite: 'ppm' });
    assert.equal(r.status, 201);
    assert.equal(r.body.codigo, 'CH-10');
    assert.ok(r.body.chaveApi.startsWith('ef_'));
    nova = r.body;
    const lista = await request(app).get('/api/chamines').set(auth(tAdmin));
    assert.ok(lista.body.every((c) => c.chaveApi === undefined));
  });

  it('valida campos: código com caracteres inválidos, limite crítico menor que o de atenção', async () => {
    const a = await request(app).post('/api/chamines').set(auth(tAdmin)).send({ nome: 'Chaminé Z', codigo: 'a b!' });
    assert.equal(a.status, 400);
    const b = await request(app).post('/api/chamines').set(auth(tAdmin)).send({ nome: 'Chaminé Z', codigo: 'CH-Z', limiteAtencao: 100, limiteCritico: 50 });
    assert.equal(b.status, 400);
    assert.equal(b.body.detalhes[0].campo, 'limiteCritico');
  });

  it('recusa código repetido (409)', async () => {
    const r = await request(app).post('/api/chamines').set(auth(tAdmin)).send({ nome: 'Outra', codigo: 'CH-10' });
    assert.equal(r.status, 409);
  });

  it('lista com busca e ordenação', async () => {
    const r = await request(app).get('/api/chamines?busca=norte').set(auth(tOp1));
    assert.equal(r.body.length, 1);
    const ord = await request(app).get('/api/chamines?ordenar=codigo&dir=desc').set(auth(tOp1));
    const codigos = ord.body.map((c) => c.codigo);
    assert.deepEqual(codigos, [...codigos].sort().reverse());
  });

  it('edita e propaga nome/código para as medições da chaminé', async () => {
    const m = await request(app).post('/api/medicoes').set(auth(tOp1))
      .send({ chamine: nova._id, poluente: 'SO2', concentracao: 90, unidade: 'ppm' });
    assert.equal(m.status, 201);
    const r = await request(app).put(`/api/chamines/${nova._id}`).set(auth(tAdmin)).send({ nome: 'Chaminé Norte 2', codigo: 'CH-11' });
    assert.equal(r.status, 200);
    const med = await Medicao.findById(m.body._id);
    assert.equal(med.chamineNome, 'Chaminé Norte 2');
    assert.equal(med.chamineCodigo, 'CH-11');
  });

  it('não exclui chaminé com medições (409); exclui quando está vazia', async () => {
    assert.equal((await request(app).delete(`/api/chamines/${nova._id}`).set(auth(tAdmin))).status, 409);
    const vazia = await request(app).post('/api/chamines').set(auth(tAdmin)).send({ nome: 'Vazia', codigo: 'VAZ-1' });
    assert.equal((await request(app).delete(`/api/chamines/${vazia.body._id}`).set(auth(tAdmin))).status, 200);
    assert.equal((await request(app).get(`/api/chamines/${vazia.body._id}`).set(auth(tAdmin))).status, 404);
  });

  it('admin vê e regenera a chave de API; a antiga deixa de valer', async () => {
    const antiga = (await request(app).get(`/api/chamines/${nova._id}/chave`).set(auth(tAdmin))).body.chaveApi;
    assert.equal(antiga, nova.chaveApi);
    assert.equal((await request(app).get(`/api/chamines/${nova._id}/chave`).set(auth(tOp1))).status, 403);
    const novaChave = (await request(app).post(`/api/chamines/${nova._id}/chave`).set(auth(tAdmin))).body.chaveApi;
    assert.notEqual(novaChave, antiga);
    const leitura = { temperatura: 25, umidade: 50, gas: 800, status: 'normal', exaustor: false };
    assert.equal((await request(app).post('/api/dados').set('x-api-key', antiga).send(leitura)).status, 401);
    assert.equal((await request(app).post('/api/dados').set('x-api-key', novaChave).send(leitura)).status, 201);
    ch2 = await Chamine.findById(nova._id);
  });
});

describe('CRUD de medições', () => {
  let minha;

  it('valida: concentração negativa ou textual, poluente fora da lista, data no futuro, chaminé inexistente', async () => {
    const base = { chamine: String(chPadrao._id), poluente: 'CO2', concentracao: 100, unidade: 'ppm' };
    const casos = [
      [{ concentracao: -5 }, 'concentracao'],
      [{ concentracao: 'abc' }, 'concentracao'],
      [{ poluente: 'Ouro' }, 'poluente'],
      [{ unidade: 'kg' }, 'unidade'],
      [{ dataHora: new Date(Date.now() + 86400000).toISOString() }, 'dataHora'],
      [{ dataHora: 'ontem' }, 'dataHora'],
      [{ chamine: 'abc' }, 'chamine'],
    ];
    for (const [alteracao, campo] of casos) {
      const r = await request(app).post('/api/medicoes').set(auth(tOp1)).send({ ...base, ...alteracao });
      assert.equal(r.status, 400, campo);
      assert.ok(r.body.detalhes.some((d) => d.campo === campo), campo);
    }
    const inexistente = await request(app).post('/api/medicoes').set(auth(tOp1)).send({ ...base, chamine: '507f1f77bcf86cd799439011' });
    assert.equal(inexistente.status, 400);
  });

  it('cria medição: responsável é quem está logado e o status vem dos limites da chaminé', async () => {
    const r = await request(app).post('/api/medicoes').set(auth(tOp1))
      .send({ chamine: String(ch2._id), poluente: 'NOx', concentracao: 95, unidade: 'ppm', observacao: 'coleta de rotina', responsavel: String(operador2._id) });
    assert.equal(r.status, 201);
    assert.equal(r.body.status, 'atencao');
    assert.equal(r.body.origem, 'manual');
    assert.equal(r.body.responsavelNome, 'Operador Um');
    assert.equal(String(r.body.responsavel), String(operador1._id));
    assert.equal(r.body.chamineCodigo, 'CH-11');
    minha = r.body;
  });

  it('classifica normal, atenção, crítico e sem limite (unidade diferente)', async () => {
    const casos = [[10, 'ppm', 'normal'], [80, 'ppm', 'atencao'], [120, 'ppm', 'critico'], [500, 'mg/Nm3', 'sem_limite']];
    for (const [concentracao, unidade, esperado] of casos) {
      const r = await request(app).post('/api/medicoes').set(auth(tOp1)).send({ chamine: String(ch2._id), poluente: 'SO2', concentracao, unidade });
      assert.equal(r.body.status, esperado, `${concentracao} ${unidade}`);
    }
  });

  it('não registra medição em chaminé desativada', async () => {
    const off = await request(app).post('/api/chamines').set(auth(tAdmin)).send({ nome: 'Desligada', codigo: 'OFF-1', ativa: false });
    const r = await request(app).post('/api/medicoes').set(auth(tOp1)).send({ chamine: off.body._id, poluente: 'CO', concentracao: 1 });
    assert.equal(r.status, 400);
  });

  it('edita a própria medição e recalcula o status', async () => {
    const r = await request(app).put(`/api/medicoes/${minha._id}`).set(auth(tOp1)).send({ concentracao: 130 });
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'critico');
    assert.equal(r.body.poluente, 'NOx');
  });

  it('outro operador não edita nem exclui; admin pode', async () => {
    assert.equal((await request(app).put(`/api/medicoes/${minha._id}`).set(auth(tOp2)).send({ concentracao: 1 })).status, 403);
    assert.equal((await request(app).delete(`/api/medicoes/${minha._id}`).set(auth(tOp2))).status, 403);
    assert.equal((await request(app).put(`/api/medicoes/${minha._id}`).set(auth(tAdmin)).send({ observacao: 'revisada pelo admin' })).status, 200);
    assert.equal((await request(app).delete(`/api/medicoes/${minha._id}`).set(auth(tAdmin))).status, 200);
    assert.equal((await request(app).get(`/api/medicoes/${minha._id}`).set(auth(tAdmin))).status, 404);
  });

  it('autor exclui a própria medição', async () => {
    const m = await request(app).post('/api/medicoes').set(auth(tOp2)).send({ chamine: String(chPadrao._id), poluente: 'CO', concentracao: 5 });
    assert.equal((await request(app).delete(`/api/medicoes/${m.body._id}`).set(auth(tOp2))).status, 200);
  });

  it('GET /api/medicoes/meta traz as listas para os selects', async () => {
    const r = await request(app).get('/api/medicoes/meta').set(auth(tOp1));
    assert.ok(r.body.poluentes.length >= 5);
    assert.deepEqual(r.body.status, ['normal', 'atencao', 'critico', 'sem_limite']);
  });
});

describe('Lista de medições: busca, filtros, ordenação e paginação', () => {
  const hojeBR = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); // data de hoje no Brasil
  const diaBR = (dias) => new Date(new Date(`${hojeBR}T12:00:00-03:00`).getTime() - dias * 86400000 - 3 * 3600e3).toISOString().slice(0, 10);
  before(async () => {
    await Medicao.deleteMany({});
    const meioDia = (dias) => new Date(new Date(`${hojeBR}T12:00:00-03:00`).getTime() - dias * 86400000);
    const lote = [
      [chPadrao, 'CO2', 400, 'ppm', 1, tOp1], [chPadrao, 'NH3', 25, 'ppm', 2, tOp1],
      [ch2, 'SO2', 50, 'ppm', 3, tOp2], [ch2, 'NOx', 95, 'ppm', 4, tOp2],
      [ch2, 'MP', 300, 'mg/Nm3', 5, tOp1], [chPadrao, 'Tolueno', 12, 'ppm', 6, tOp2],
      [ch2, 'CO', 130, 'ppm', 7, tOp1], [chPadrao, 'Alcool', 33, 'ppm', 8, tOp2],
      [ch2, 'SO2', 85, 'ppm', 9, tOp1], [chPadrao, 'CO2', 450, 'ppm', 10, tOp2],
      [ch2, 'NOx', 20, 'ppm', 11, tOp1], [chPadrao, 'Acetona', 7, 'ppm', 12, tOp2],
    ];
    for (const [ch, poluente, concentracao, unidade, dias, token] of lote) {
      const r = await request(app).post('/api/medicoes').set(auth(token))
        .send({ chamine: String(ch._id), poluente, concentracao, unidade, dataHora: meioDia(dias).toISOString() });
      assert.equal(r.status, 201);
    }
  });

  const lista = (qs) => request(app).get(`/api/medicoes?${qs}`).set(auth(tOp1));

  it('pagina: 12 registros, 5 por página -> 3 páginas, e a última tem 2', async () => {
    const p1 = (await lista('limite=5&pagina=1')).body;
    assert.equal(p1.total, 12);
    assert.equal(p1.paginas, 3);
    assert.equal(p1.itens.length, 5);
    const p3 = (await lista('limite=5&pagina=3')).body;
    assert.equal(p3.itens.length, 2);
    const fora = (await lista('limite=5&pagina=99')).body;
    assert.equal(fora.pagina, 3);
  });

  it('ordena por data (padrão: mais recente primeiro) e inverte com dir=asc', async () => {
    const desc = (await lista('limite=100')).body.itens.map((m) => new Date(m.dataHora).getTime());
    assert.deepEqual(desc, [...desc].sort((a, b) => b - a));
    const asc = (await lista('limite=100&ordenar=dataHora&dir=asc')).body.itens.map((m) => new Date(m.dataHora).getTime());
    assert.deepEqual(asc, [...asc].sort((a, b) => a - b));
  });

  it('ordena por concentração, poluente, chaminé e status (por gravidade)', async () => {
    const conc = (await lista('limite=100&ordenar=concentracao&dir=asc')).body.itens.map((m) => m.concentracao);
    assert.deepEqual(conc, [...conc].sort((a, b) => a - b));
    const pol = (await lista('limite=100&ordenar=poluente&dir=asc')).body.itens.map((m) => m.poluente);
    assert.deepEqual(pol, [...pol].sort());
    const cham = (await lista('limite=100&ordenar=chamine&dir=asc')).body.itens.map((m) => m.chamineNome);
    assert.deepEqual(cham, [...cham].sort());
    const grav = (await lista('limite=100&ordenar=status&dir=desc')).body.itens.map((m) => m.gravidade);
    assert.deepEqual(grav, [...grav].sort((a, b) => b - a));
    assert.equal((await lista('limite=100&ordenar=status&dir=desc')).body.itens[0].status, 'critico');
  });

  it('filtra por chaminé, poluente, status e origem', async () => {
    assert.equal((await lista(`chamine=${ch2._id}&limite=100`)).body.total, 6);
    assert.equal((await lista('poluente=CO2')).body.total, 2);
    assert.equal((await lista('status=critico')).body.total, 1);
    assert.equal((await lista('origem=sensor')).body.total, 0);
  });

  it('filtra por período (datas no fuso do Brasil)', async () => {
    assert.equal((await lista(`de=${diaBR(4)}&limite=100`)).body.total, 4);
    assert.equal((await lista(`de=${diaBR(10)}&ate=${diaBR(7)}&limite=100`)).body.total, 4);
    assert.equal((await lista(`ate=${diaBR(11)}&limite=100`)).body.total, 2);
  });

  it('busca por texto em chaminé, poluente e responsável', async () => {
    assert.equal((await lista('busca=tolueno')).body.total, 1);
    assert.equal((await lista('busca=operador%20dois&limite=100')).body.total, 6);
    assert.equal((await lista('busca=NORTE&limite=100')).body.total, 6); // nome da CH-11: "Chaminé Norte 2"
  });

  it('trata a busca como texto, não como expressão regular', async () => {
    assert.equal((await lista('busca=.*')).body.total, 0); // como regex casaria com tudo
    const quebrada = await lista('busca=' + encodeURIComponent('[a-z')); // como regex daria erro 500
    assert.equal(quebrada.status, 200);
    assert.equal(quebrada.body.total, 0);
    assert.equal((await lista('busca=' + encodeURIComponent('(ESP32)') + '&limite=100')).body.total, 6); // parênteses literais
  });

  it('recusa filtros inválidos e objetos na query (400)', async () => {
    assert.equal((await lista('poluente=Ouro')).status, 400);
    assert.equal((await lista('status=zzz')).status, 400);
    assert.equal((await lista('chamine=abc')).status, 400);
    assert.equal((await lista('poluente[$ne]=CO2')).status, 400);
  });

  it('limita o tamanho da página a 100', async () => {
    assert.equal((await lista('limite=100000')).body.limite, 100);
  });
});

describe('Leituras do ESP32 (POST /api/dados) e consultas do painel', () => {
  const leitura = { temperatura: 30.5, umidade: 70.7, gas: 870, status: 'normal', exaustor: false };

  it('aceita leitura sem chave (chaminé padrão) enquanto a chave não é obrigatória', async () => {
    const r = await request(app).post('/api/dados').send(leitura);
    assert.equal(r.status, 201);
    assert.equal(String(r.body.dados.chamine), String(chPadrao._id));
  });

  it('aceita o JSON exato do firmware v2 com os 5 ppm', async () => {
    const r = await request(app).post('/api/dados').send({ ...leitura, co2: 2.8, nh3: 4.3, alcool: 1.3, tolueno: 0.5, aceton: 0.5 });
    assert.equal(r.status, 201);
    assert.equal(r.body.dados.co2, 2.8);
  });

  it('recusa leitura inválida com 400 (e não 500): status, faixas e campos faltando', async () => {
    for (const ruim of [{ status: 'perigo' }, { gas: 99999 }, { umidade: 150 }, { temperatura: 'quente' }, { gas: undefined }]) {
      const r = await request(app).post('/api/dados').send({ ...leitura, ...ruim });
      assert.equal(r.status, 400, JSON.stringify(ruim));
    }
  });

  it('chave inválida (401); chave válida identifica a chaminé', async () => {
    assert.equal((await request(app).post('/api/dados').set('x-api-key', 'ef_errada').send(leitura)).status, 401);
    const chave = (await Chamine.findById(chPadrao._id).select('+chaveApi')).chaveApi;
    const r = await request(app).post('/api/dados').set('x-api-key', chave).send(leitura);
    assert.equal(r.status, 201);
  });

  it('com EXIGIR_CHAVE_API ligado, a leitura sem chave é recusada (401)', async () => {
    config.EXIGIR_CHAVE_API = true;
    try {
      assert.equal((await request(app).post('/api/dados').send(leitura)).status, 401);
    } finally {
      config.EXIGIR_CHAVE_API = false;
    }
  });

  it('chaminé desativada não recebe leituras (403)', async () => {
    const off = await Chamine.findOne({ codigo: 'OFF-1' }).select('+chaveApi');
    const r = await request(app).post('/api/dados').set('x-api-key', off.chaveApi).send(leitura);
    assert.equal(r.status, 403);
  });

  it('gera alerta automático quando o status muda para atenção/crítico (sem repetir enquanto não muda)', async () => {
    await Leitura.deleteMany({});
    await Medicao.deleteMany({ origem: 'sensor' });
    const enviar = (status, gas) => request(app).post('/api/dados').send({ ...leitura, status, gas });
    await enviar('normal', 800);
    await enviar('atencao', 1600);
    await enviar('atencao', 1700); // continua em atenção: não gera outro
    await enviar('critico', 2900);
    const alertas = await Medicao.find({ origem: 'sensor' }).sort({ dataHora: 1 });
    assert.equal(alertas.length, 2);
    assert.equal(alertas[0].status, 'atencao');
    assert.equal(alertas[1].status, 'critico');
    assert.equal(alertas[1].responsavel, null);
    assert.match(alertas[1].observacao, /atenção para crítico/);
  });

  it('alerta do sensor não pode ser editado; só o admin exclui', async () => {
    const alerta = await Medicao.findOne({ origem: 'sensor' });
    assert.equal((await request(app).put(`/api/medicoes/${alerta._id}`).set(auth(tAdmin)).send({ concentracao: 1 })).status, 403);
    assert.equal((await request(app).delete(`/api/medicoes/${alerta._id}`).set(auth(tOp1))).status, 403);
    assert.equal((await request(app).delete(`/api/medicoes/${alerta._id}`).set(auth(tAdmin))).status, 200);
  });

  it('GET /api/dados devolve as últimas N em ordem cronológica e respeita o teto de 500', async () => {
    await Leitura.deleteMany({});
    for (let i = 0; i < 6; i++) {
      await request(app).post('/api/dados').send({ ...leitura, gas: 800 + i });
    }
    const r = await request(app).get('/api/dados?limite=4').set(auth(tOp1));
    assert.equal(r.body.length, 4);
    assert.deepEqual(r.body.map((l) => l.gas), [802, 803, 804, 805]);
    assert.equal((await request(app).get('/api/dados?limite=999999').set(auth(tOp1))).body.length, 6);
  });

  it('filtra por chaminé, devolve a última leitura e as estatísticas por status', async () => {
    const outra = await request(app).get(`/api/dados?chamine=${ch2._id}`).set(auth(tOp1));
    assert.equal(outra.status, 200);
    const ult = await request(app).get(`/api/dados/ultimo?chamine=${chPadrao._id}`).set(auth(tOp1));
    assert.equal(ult.body.gas, 805);
    const est = await request(app).get('/api/dados/estatisticas').set(auth(tOp1));
    assert.equal(est.body.find((s) => s._id === 'normal').total, 6);
    assert.equal((await request(app).get('/api/dados?chamine=abc').set(auth(tOp1))).status, 400);
  });
});

describe('Dados de demonstração (SEED_DEMO)', () => {
  it('cria ao menos 3 usuários, 3 chaminés e 3 medições manuais, sem duplicar ao rodar de novo', async () => {
    await mongoose.connection.dropDatabase();
    config.SEED_DEMO = true;
    config.SEED_SENHA_DEMO = 'Demo12345';
    config.ADMIN_EMAIL = 'admin@ecofluxo.local';
    config.ADMIN_SENHA = 'Admin12345';
    try {
      await prepararDados();
      const antes = [await Usuario.countDocuments(), await Chamine.countDocuments(), await Medicao.countDocuments()];
      assert.deepEqual(antes, [3, 3, 4]);
      await prepararDados();
      const depois = [await Usuario.countDocuments(), await Chamine.countDocuments(), await Medicao.countDocuments()];
      assert.deepEqual(depois, antes);
      const status = (await Medicao.find({})).map((m) => m.status).sort();
      assert.deepEqual(status, ['atencao', 'critico', 'normal', 'sem_limite']);
      const login = await request(app).post('/api/auth/login').send({ email: 'admin@ecofluxo.local', senha: 'Admin12345' });
      assert.equal(login.status, 200);
    } finally {
      config.SEED_DEMO = false;
      config.SEED_SENHA_DEMO = '';
      config.ADMIN_EMAIL = '';
      config.ADMIN_SENHA = '';
    }
  });

  it('sem administrador configurado, o primeiro cadastro vira admin', async () => {
    await mongoose.connection.dropDatabase();
    await prepararDados();
    const a = await request(app).post('/api/auth/registro').send({ nome: 'Primeira Pessoa', email: 'primeira@teste.com', senha: SENHA });
    assert.equal(a.body.usuario.perfil, 'admin');
    const b = await request(app).post('/api/auth/registro').send({ nome: 'Segunda Pessoa', email: 'segunda@teste.com', senha: SENHA });
    assert.equal(b.body.usuario.perfil, 'operador');
  });
});
