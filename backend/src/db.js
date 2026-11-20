// Conexão com o MongoDB Atlas e preparação dos dados iniciais.
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const config = require('./config');
const { Usuario, Chamine, Medicao, Leitura } = require('./modelos');
const { gerarChaveApi } = require('./regras');
const { erroSenha } = require('./validacao');
const { preencherMedicao } = require('./servicos');

const DIA = 24 * 60 * 60 * 1000;

// Cria os índices das coleções. Se um índice conflitar com um já existente
// (ex.: ligar RETENCAO_DIAS depois), avisa em vez de derrubar o servidor.
async function criarIndices() {
  for (const modelo of [Usuario, Chamine, Medicao, Leitura]) {
    try {
      await modelo.init();
    } catch (erro) {
      console.warn(`[AVISO] Índice de ${modelo.modelName}: ${erro.message}`);
    }
  }
}

// 1) Garante a chaminé padrão (a do protótipo) e liga a ela as leituras antigas.
async function garantirChaminePadrao() {
  let padrao = await Chamine.findOne({ codigo: config.CHAMINE_PADRAO_CODIGO });
  if (!padrao) {
    padrao = await Chamine.create({
      nome: 'Chaminé do protótipo (ESP32)',
      codigo: config.CHAMINE_PADRAO_CODIGO,
      localizacao: 'Bancada do protótipo - SENAI',
      descricao: 'Protótipo em escala reduzida com ESP32, DHT11, MQ-135 e exaustor de 12 V.',
      limiteAtencao: 1500, // mesmos limites do firmware (leitura bruta do MQ-135)
      limiteCritico: 2800,
      unidadeLimite: 'ADC',
      chaveApi: gerarChaveApi(),
    });
    console.log(`Chaminé padrão criada: ${padrao.codigo}`);
  }
  const r = await Leitura.updateMany(
    { $or: [{ chamine: { $exists: false } }, { chamine: null }] },
    { $set: { chamine: padrao._id } }
  );
  if (r.modifiedCount) console.log(`${r.modifiedCount} leituras antigas ligadas à chaminé ${padrao.codigo}.`);
  return padrao;
}

// 2) Cria o administrador na primeira execução (variáveis ADMIN_EMAIL e ADMIN_SENHA).
async function garantirAdministrador() {
  if ((await Usuario.estimatedDocumentCount()) > 0) return;
  if (!config.ADMIN_EMAIL || !config.ADMIN_SENHA) {
    console.warn('[AVISO] Não há usuários. Defina ADMIN_EMAIL e ADMIN_SENHA, ou o primeiro cadastro feito no site será o administrador.');
    return;
  }
  const erro = erroSenha(config.ADMIN_SENHA);
  if (erro) {
    console.warn(`[AVISO] ADMIN_SENHA não atende à regra de senha: ${erro}`);
    return;
  }
  await Usuario.create({
    nome: config.ADMIN_NOME,
    email: config.ADMIN_EMAIL,
    senhaHash: await bcrypt.hash(config.ADMIN_SENHA, 10),
    perfil: 'admin',
  });
  console.log(`Administrador criado: ${config.ADMIN_EMAIL}`);
}

// 3) Dados de demonstração (SEED_DEMO=true): garante ao menos 3 usuários, 3 chaminés e 4 medições.
async function criarDadosDemo() {
  const admin = await Usuario.findOne({ perfil: 'admin' });

  const operadores = [
    { nome: 'Operador Demonstração 1', email: 'operador1@ecofluxo.local' },
    { nome: 'Operador Demonstração 2', email: 'operador2@ecofluxo.local' },
  ];
  const erroDemo = !config.SEED_SENHA_DEMO ? 'defina SEED_SENHA_DEMO' : erroSenha(config.SEED_SENHA_DEMO);
  if (erroDemo) {
    console.warn(`[AVISO] Operadores de demonstração não criados: ${erroDemo}.`);
  } else {
    for (const op of operadores) {
      if (!(await Usuario.exists({ email: op.email }))) {
        await Usuario.create({ ...op, senhaHash: await bcrypt.hash(config.SEED_SENHA_DEMO, 10), perfil: 'operador' });
      }
    }
  }

  const exemplos = [
    { codigo: 'CH-02', nome: 'Chaminé do secador (exemplo)', localizacao: 'Unidade industrial - setor de secagem',
      descricao: 'Chaminé fictícia para demonstração.', limiteAtencao: 80, limiteCritico: 120, unidadeLimite: 'ppm' },
    { codigo: 'CH-03', nome: 'Chaminé da caldeira (exemplo)', localizacao: 'Unidade industrial - casa de caldeiras',
      descricao: 'Chaminé fictícia para demonstração.', limiteAtencao: 150, limiteCritico: 250, unidadeLimite: 'mg/Nm3' },
  ];
  for (const ex of exemplos) {
    if (!(await Chamine.exists({ codigo: ex.codigo }))) await Chamine.create({ ...ex, chaveApi: gerarChaveApi() });
  }

  if (admin && (await Medicao.countDocuments({ origem: 'manual' })) < 3) {
    const operador = (await Usuario.findOne({ email: operadores[0].email })) || admin;
    const ch2 = await Chamine.findOne({ codigo: 'CH-02' });
    const ch3 = await Chamine.findOne({ codigo: 'CH-03' });
    const nota = 'Dado de exemplo para demonstração.';
    const manuais = [
      { chamine: ch2, poluente: 'SO2', concentracao: 55, unidade: 'ppm', dias: 1, responsavel: operador },
      { chamine: ch2, poluente: 'NOx', concentracao: 95, unidade: 'ppm', dias: 3, responsavel: operador },
      { chamine: ch3, poluente: 'MP', concentracao: 310, unidade: 'mg/Nm3', dias: 7, responsavel: admin },
      // unidade diferente da unidade do limite da chaminé -> fica "sem limite"
      { chamine: ch3, poluente: 'CO', concentracao: 40, unidade: 'ppm', dias: 15, responsavel: admin },
    ];
    for (const m of manuais) {
      const medicao = new Medicao({
        poluente: m.poluente,
        concentracao: m.concentracao,
        unidade: m.unidade,
        dataHora: new Date(Date.now() - m.dias * DIA),
        responsavel: m.responsavel._id,
        responsavelNome: m.responsavel.nome,
        origem: 'manual',
        observacao: nota,
      });
      preencherMedicao(medicao, m.chamine);
      await medicao.save();
    }
    console.log('Medições de demonstração criadas.');
  }
}

async function prepararDados() {
  await criarIndices();
  await garantirChaminePadrao();
  await garantirAdministrador();
  if (config.SEED_DEMO) await criarDadosDemo();
}

async function conectar() {
  if (!config.MONGODB_URI) throw new Error('MONGODB_URI não definido.');
  await mongoose.connect(config.MONGODB_URI);
  console.log('Conectado ao MongoDB Atlas com sucesso!');
  await prepararDados();
}

module.exports = { conectar, prepararDados };
