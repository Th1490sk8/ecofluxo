// Teste de interface (roda o site de verdade num Chrome sem tela).
// Sobe o servidor sozinho, usa um banco de TESTE (nunca o de produção), cria os dados de
// demonstração, simula o ESP32 e percorre login, cadastro, os CRUDs, ordenação, filtros e permissões.
//   npm i -D puppeteer-core
//   CHROME_PATH=/caminho/do/chrome MONGODB_URI_TESTE=mongodb://127.0.0.1:27017/ecofluxo_e2e npm run test:e2e
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'segredo-e2e';
process.env.MONGODB_URI = process.env.MONGODB_URI_TESTE || 'mongodb://127.0.0.1:27017/ecofluxo_e2e';

const puppeteer = require('puppeteer-core');
const mongoose = require('mongoose');
const config = require('../src/config');
const { criarApp } = require('../src/app');
const { prepararDados } = require('../src/db');

const PORTA = 3055;
const BASE = `http://localhost:${PORTA}`;
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const PASTA_PRINTS = process.env.PRINTS_DIR || '';

async function prepararAmbiente() {
  await mongoose.connect(config.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  Object.assign(config, { ADMIN_EMAIL: 'admin@ecofluxo.local', ADMIN_SENHA: 'Admin12345', SEED_DEMO: true, SEED_SENHA_DEMO: 'Demo12345' });
  await prepararDados();
  const servidor = criarApp({ limiteLogin: 100 }).listen(PORTA);
  // Simula o ESP32: 30 leituras com status normal -> atenção -> crítico -> normal.
  for (let i = 1; i <= 30; i++) {
    const status = i < 12 ? 'normal' : i < 20 ? 'atencao' : i < 24 ? 'critico' : 'normal';
    const gas = i < 12 ? 850 + i * 5 : i < 20 ? 1550 + i * 10 : i < 24 ? 2850 + i : 900 + i;
    await fetch(`${BASE}/api/dados`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ temperatura: 30 + (i % 9) / 10, umidade: 70 + (i % 7) / 10, gas, status, exaustor: status !== 'normal',
        co2: i / 3, nh3: 4 + i / 100, alcool: 1 + i / 100, tolueno: i / 100, aceton: (i % 9) / 10 }),
    });
  }
  return servidor;
}

const resultados = [];
const errosConsole = [];
const ok = (nome, cond, extra) => { resultados.push({ nome, ok: !!cond }); console.log((cond ? '✔ ' : '✘ ') + nome + (extra ? ' — ' + extra : '')); };
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const servidor = await prepararAmbiente();
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1360, height: 900 });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errosConsole.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => errosConsole.push('pageerror: ' + e.message));
  const shot = (nome, cheia = false) => (PASTA_PRINTS ? page.screenshot({ path: `${PASTA_PRINTS}/${nome}.png`, fullPage: cheia }) : null);
  const url = () => new URL(page.url()).pathname;
  const aguardarNav = async (acao) => { await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), acao()]); };
  const texto = (sel) => page.$eval(sel, (e) => e.textContent.trim());
  const linhas = () => page.$$eval('#corpo tr', (trs) => trs.filter((t) => !t.querySelector('.vazio')).length);
  const botaoNaLinha = (tl, tb) => page.evaluate((tl, tb) => {
    const tr = [...document.querySelectorAll('#corpo tr')].find((r) => r.textContent.includes(tl));
    if (!tr) return 'sem-linha';
    const b = [...tr.querySelectorAll('button')].find((x) => x.textContent.trim() === tb);
    if (!b) return 'sem-botao';
    b.click(); return 'ok';
  }, tl, tb);
  const confirmarDialogo = () => page.evaluate(() => {
    const b = [...document.querySelectorAll('dialog[open] button')].find((x) => /Excluir|Gerar nova/.test(x.textContent));
    b.click();
  });
  const limpar = async (sel) => { await page.$eval(sel, (e) => { e.value = ''; }); };
  const digitar = async (sel, t) => { await limpar(sel); await page.type(sel, t); };

  // ---------- 1. proteção de página e login ----------
  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle0' });
  ok('Painel sem login redireciona para login.html', url() === '/login.html', url());
  await shot('01-login');
  await page.click('#btn-entrar');
  ok('Login vazio mostra erros por campo', (await texto('[data-erro=email]')) !== '' && (await texto('[data-erro=senha]')) !== '');
  await digitar('#login-email', 'admin@ecofluxo.local');
  await digitar('#login-senha', 'SenhaErrada1');
  await page.click('#btn-entrar');
  await page.waitForFunction(() => { const a = document.querySelector('#form-login .aviso-form'); return a && !a.hidden && a.textContent.length > 3; });
  ok('Senha errada mostra mensagem do servidor', (await texto('#form-login .aviso-form')).includes('E-mail ou senha inválidos'));
  await digitar('#login-senha', 'Admin12345');
  await aguardarNav(() => page.click('#btn-entrar'));
  ok('Login correto leva ao painel', url() === '/index.html', url());

  // ---------- 2. painel ----------
  await page.waitForFunction(() => document.getElementById('valor-temp').textContent !== '--', { timeout: 10000 });
  await esperar(800);
  const painel = await page.evaluate(() => ({
    status: document.getElementById('valor-status').textContent,
    pontos: Chart.getChart(document.getElementById('graficoGas')).data.datasets[0].data.length,
    pontosCO2: Chart.getChart(document.getElementById('graficoCO2')).data.datasets[0].data.filter((v) => v !== undefined).length,
    alertas: document.querySelectorAll('#tabela-alertas tr').length,
    leituras: document.querySelectorAll('#tabela-corpo tr').length,
    seletor: document.getElementById('sel-chamine').selectedOptions[0].textContent,
    menu: [...document.querySelectorAll('.menu a')].map((a) => a.textContent),
  }));
  ok('Painel mostra o status atual', ['NORMAL', 'ATENÇÃO', 'CRÍTICO'].includes(painel.status), painel.status);
  ok('Gráfico de gás recebeu 30 pontos e o de CO2 também', painel.pontos === 30 && painel.pontosCO2 === 30, `${painel.pontos}/${painel.pontosCO2}`);
  ok('Painel lista 10 últimas leituras e 2 alertas automáticos', painel.leituras === 10 && painel.alertas === 2, `${painel.leituras}/${painel.alertas}`);
  ok('Chaminé padrão selecionada', painel.seletor.startsWith('CH-01'), painel.seletor);
  ok('Admin vê o menu Usuários', painel.menu.includes('Usuários'), painel.menu.join(','));
  await shot('02-painel', true);

  // chaminé sem leituras
  await page.select('#sel-chamine', await page.$eval('#sel-chamine option:nth-child(2)', (o) => o.value));
  await page.waitForFunction(() => document.getElementById('ultima-atualizacao').textContent.includes('ainda não tem leituras'));
  ok('Chaminé sem leituras mostra aviso em vez de erro', true);

  // ---------- 3. chaminés ----------
  await aguardarNav(() => page.click('a[href="chamines.html"]'));
  await page.waitForSelector('#corpo tr td strong');
  ok('Lista de chaminés tem as 3 do cadastro', (await linhas()) === 3, String(await linhas()));
  await shot('03-chamines');
  await page.click('#btn-nova');
  await page.waitForSelector('dialog[open]');
  await page.click('#btn-salvar');
  ok('Nova chaminé vazia: erros em código e nome', (await texto('[data-erro=codigo]')) !== '' && (await texto('[data-erro=nome]')) !== '');
  await digitar('#c-codigo', 'a b!'); await digitar('#c-nome', 'Chaminé E2E');
  await page.click('#btn-salvar');
  ok('Código com espaço/símbolo é recusado', (await texto('[data-erro=codigo]')).includes('letras'));
  await digitar('#c-codigo', 'CH-99'); await digitar('#c-atencao', '100'); await digitar('#c-critico', '50');
  await page.click('#btn-salvar');
  ok('Limite crítico menor que o de atenção é recusado', (await texto('[data-erro=limiteCritico]')).includes('maior ou igual'));
  await digitar('#c-critico', '150'); await digitar('#c-local', 'Setor de testes');
  await shot('04-chamine-form');
  await page.click('#btn-salvar');
  await page.waitForSelector('#dlg-chave[open]');
  const chave = await texto('#chave-valor');
  ok('Criou chaminé e mostrou a chave de API (ef_...)', /^ef_[a-f0-9]{48}$/.test(chave), chave.slice(0, 10) + '…');
  await page.click('#btn-fechar-chave');
  await page.waitForFunction(() => document.querySelectorAll('#corpo tr').length === 4);
  ok('Lista passou a ter 4 chaminés', (await linhas()) === 4);
  await botaoNaLinha('CH-99', 'Editar');
  await page.waitForSelector('#dlg-chamine[open]');
  await digitar('#c-nome', 'Chaminé E2E Editada');
  await page.click('#btn-salvar');
  await page.waitForFunction(() => document.body.textContent.includes('Chaminé E2E Editada'));
  ok('Editou o nome da chaminé', true);
  await botaoNaLinha('CH-01', 'Excluir');
  await page.waitForSelector('dialog[open]');
  await confirmarDialogo();
  await page.waitForSelector('.aviso.erro');
  ok('Excluir chaminé com leituras é bloqueado com mensagem clara', (await texto('.aviso.erro')).includes('Desative-a'), await texto('.aviso.erro'));
  await botaoNaLinha('CH-99', 'Excluir');
  await page.waitForSelector('dialog[open]');
  await confirmarDialogo();
  await page.waitForFunction(() => document.querySelectorAll('#corpo tr').length === 3);
  ok('Excluiu a chaminé vazia', (await linhas()) === 3);
  await digitar('#filtro-busca', 'caldeira');
  await page.waitForFunction(() => document.querySelectorAll('#corpo tr').length === 1);
  ok('Busca por "caldeira" encontra só a CH-03', (await texto('#corpo')).includes('CH-03'));
  await limpar('#filtro-busca'); await page.$eval('#filtro-busca', (e) => e.dispatchEvent(new Event('input')));
  await page.click('th[data-campo=nome]');
  await page.waitForFunction(() => document.querySelector('th[data-campo=nome] .seta').textContent === '▲');
  ok('Ordenação por nome (▲) aplicada', true);

  // ---------- 4. medições ----------
  await aguardarNav(() => page.click('a[href="medicoes.html"]'));
  await page.waitForFunction(() => document.getElementById('info-pagina').textContent.includes('de 6'));
  ok('Lista mostra 4 de exemplo + 2 alertas do sensor', (await texto('#info-pagina')).includes('de 6'), await texto('#info-pagina'));
  await shot('05-medicoes', true);
  await page.click('th[data-campo=concentracao]');
  await page.waitForFunction(() => document.querySelector('th[data-campo=concentracao] .seta').textContent === '▲');
  const primeiraAsc = await page.$eval('#corpo tr td:nth-child(4)', (e) => e.textContent.trim());
  await page.click('th[data-campo=concentracao]');
  await page.waitForFunction(() => document.querySelector('th[data-campo=concentracao] .seta').textContent === '▼');
  await esperar(300);
  const primeiraDesc = await page.$eval('#corpo tr td:nth-child(4)', (e) => e.textContent.trim());
  ok('Ordenar por concentração: menor primeiro (▲) e maior primeiro (▼)', primeiraAsc.startsWith('40') && primeiraDesc.startsWith('2.8'), `${primeiraAsc} | ${primeiraDesc}`);
  await page.select('#f-status', 'critico');
  await page.waitForFunction(() => document.getElementById('info-pagina').textContent.includes('de 2'));
  ok('Filtro status=Crítico retorna 2', true);
  await page.select('#f-origem', 'sensor');
  await page.waitForFunction(() => document.getElementById('info-pagina').textContent.includes('de 1 '));
  ok('Filtro origem=Sensor + crítico retorna 1', true);
  await page.click('#btn-limpar');
  await page.waitForFunction(() => document.getElementById('info-pagina').textContent.includes('de 6'));
  await digitar('#f-busca', 'caldeira');
  await page.waitForFunction(() => document.getElementById('info-pagina').textContent.includes('de 2'));
  ok('Busca por texto "caldeira" retorna as 2 medições da CH-03', true);
  await page.click('#btn-limpar');
  await page.waitForFunction(() => document.getElementById('info-pagina').textContent.includes('de 6'));

  // nova medição: erros
  await page.click('#btn-nova');
  await page.waitForSelector('#dlg-medicao[open]');
  await page.click('#btn-salvar');
  ok('Medição vazia: erros em chaminé, gás e concentração', (await texto('[data-erro=chamine]')) !== '' && (await texto('[data-erro=poluente]')) !== '' && (await texto('[data-erro=concentracao]')) !== '');
  await digitar('#m-conc', '-3');
  await page.click('#btn-salvar');
  ok('Concentração negativa é recusada', (await texto('[data-erro=concentracao]')).includes('negativa'));
  const ch2 = await page.$$eval('#m-chamine option', (os) => os.find((o) => o.textContent.startsWith('CH-02')).value);
  await page.select('#m-chamine', ch2); await page.select('#m-poluente', 'SO2');
  await digitar('#m-conc', '130,5'); await digitar('#m-obs', 'Teste E2E');
  await shot('06-medicao-form');
  await page.click('#btn-salvar');
  await page.waitForFunction(() => document.getElementById('info-pagina').textContent.includes('de 7'));
  await page.waitForSelector('.aviso.ok');
  ok('Registrou medição 130,5 ppm em CH-02 e o servidor classificou como Crítico', (await texto('.aviso.ok')).includes('Crítico'), await texto('.aviso.ok'));
  ok('Responsável gravado é o administrador logado', (await texto('#corpo')).includes('Administrador'));
  await botaoNaLinha('130,5', 'Editar');
  await page.waitForSelector('#dlg-medicao[open]');
  await digitar('#m-conc', '10');
  await page.click('#btn-salvar');
  await page.waitForFunction(() => [...document.querySelectorAll('#corpo tr')].some((r) => r.textContent.includes('10 ppm') && r.textContent.includes('Normal')));
  ok('Editou a concentração para 10 ppm e o status foi recalculado para Normal', true);
  await botaoNaLinha('10 ppm', 'Excluir');
  await page.waitForSelector('dialog[open]');
  await confirmarDialogo();
  await page.waitForFunction(() => document.getElementById('info-pagina').textContent.includes('de 6'));
  ok('Excluiu a medição', true);

  // paginação: cria mais 6 pela API e confere 2 páginas
  await page.evaluate(async (ch) => {
    for (let i = 1; i <= 6; i++) await EF.api('/api/medicoes', { metodo: 'POST', corpo: { chamine: ch, poluente: 'CO', concentracao: i, unidade: 'ppm' } });
  }, ch2);
  await page.click('#btn-limpar');
  await page.waitForFunction(() => document.getElementById('info-pagina').textContent.includes('de 12'));
  ok('Paginação: 12 registros -> "Página 1 de 2"', (await texto('#pagina-atual')) === 'Página 1 de 2', await texto('#pagina-atual'));
  await page.click('#btn-proxima');
  await page.waitForFunction(() => document.getElementById('pagina-atual').textContent === 'Página 2 de 2');
  ok('Próxima página mostra os 2 últimos (11–12)', (await texto('#info-pagina')).includes('11–12'), await texto('#info-pagina'));
  await page.select('#f-limite', '25');
  await page.waitForFunction(() => document.getElementById('pagina-atual').textContent === 'Página 1 de 1');
  ok('Mudar para 25 por página volta para 1 de 1', true);

  // ---------- 5. usuários ----------
  await aguardarNav(() => page.click('a[href="usuarios.html"]'));
  await page.waitForSelector('#corpo tr td strong');
  ok('Lista de usuários tem 3 (admin + 2 operadores)', (await linhas()) === 3, String(await linhas()));
  await shot('07-usuarios');
  await page.click('#btn-novo');
  await page.waitForSelector('#dlg-usuario[open]');
  await digitar('#u-nome', 'Teste E2E'); await digitar('#u-email', 'e2e@teste.com'); await digitar('#u-senha', 'abc');
  await page.click('#btn-salvar');
  ok('Senha fraca é recusada na criação', (await texto('[data-erro=senha]')).includes('8 caracteres'));
  await digitar('#u-senha', 'Senha1234');
  await page.click('#btn-salvar');
  await page.waitForFunction(() => document.querySelectorAll('#corpo tr').length === 4);
  ok('Criou usuário (4 na lista)', true);
  await botaoNaLinha('e2e@teste.com', 'Editar');
  await page.waitForSelector('#dlg-usuario[open]');
  await page.click('#u-ativo');
  await page.click('#btn-salvar');
  await page.waitForFunction(() => [...document.querySelectorAll('#corpo tr')].some((r) => r.textContent.includes('e2e@teste.com') && r.textContent.includes('Desativado')));
  ok('Desativou o usuário', true);
  const proprio = await botaoNaLinha('admin@ecofluxo.local', 'Excluir');
  ok('Administrador não tem botão Excluir na própria linha', proprio === 'sem-botao', proprio);
  await botaoNaLinha('e2e@teste.com', 'Excluir');
  await page.waitForSelector('dialog[open]');
  await confirmarDialogo();
  await page.waitForFunction(() => document.querySelectorAll('#corpo tr').length === 3);
  ok('Excluiu o usuário de teste', true);
  const comMed = await botaoNaLinha('operador1@ecofluxo.local', 'Excluir');
  await page.waitForSelector('dialog[open]');
  await confirmarDialogo();
  await page.waitForSelector('.aviso.erro');
  ok('Excluir operador que já tem medições é bloqueado', (await texto('.aviso.erro')).includes('Desative'), await texto('.aviso.erro'));

  // ---------- 6. operador: permissões ----------
  await page.evaluate(() => { EF.Sessao.limpar(); });
  await page.goto(BASE + '/login.html', { waitUntil: 'networkidle0' });
  await digitar('#login-email', 'operador1@ecofluxo.local'); await digitar('#login-senha', 'Demo12345');
  await aguardarNav(() => page.click('#btn-entrar'));
  ok('Operador entra no painel', url() === '/index.html');
  const menuOp = await page.$$eval('.menu a', (as) => as.map((a) => a.textContent));
  ok('Operador NÃO vê o menu Usuários', !menuOp.includes('Usuários'), menuOp.join(','));
  await page.goto(BASE + '/usuarios.html', { waitUntil: 'networkidle0' });
  ok('Operador digitando /usuarios.html é mandado de volta ao painel', url() === '/index.html', url());
  await page.goto(BASE + '/chamines.html', { waitUntil: 'networkidle0' });
  await page.waitForSelector('#corpo tr td strong');
  ok('Operador vê as chaminés mas sem "Nova chaminé" nem botões de edição', (await page.$eval('#btn-nova', (b) => b.hidden)) && !(await page.$('#corpo button')));
  await page.goto(BASE + '/medicoes.html', { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.getElementById('info-pagina').textContent.includes('de 12'));
  await page.select('#f-limite', '25');
  await page.waitForFunction(() => document.getElementById('pagina-atual').textContent === 'Página 1 de 1');
  const editarOp = await page.$$eval('#corpo button', (bs) => bs.filter((b) => b.textContent === 'Editar').length);
  const excluirOp = await page.$$eval('#corpo button', (bs) => bs.filter((b) => b.textContent === 'Excluir').length);
  ok('Operador edita/exclui só as próprias medições (2 de exemplo dele)', editarOp === 2 && excluirOp === 2, `${editarOp} editar / ${excluirOp} excluir`);

  // ---------- 7. cadastro e sessão expirada ----------
  await page.evaluate(() => { EF.Sessao.limpar(); });
  await page.goto(BASE + '/login.html', { waitUntil: 'networkidle0' });
  await page.click('#aba-criar');
  await digitar('#cad-nome', 'Maria E2E'); await digitar('#cad-email', 'maria.e2e@teste.com');
  await digitar('#cad-senha', 'somenteletras'); await digitar('#cad-confirma', 'somenteletras');
  await page.click('#btn-cadastrar');
  ok('Cadastro: senha sem número é recusada', (await texto('#form-cadastro [data-erro=senha]')).includes('letras e números'));
  await digitar('#cad-senha', 'Senha1234'); await digitar('#cad-confirma', 'Outra1234');
  await page.click('#btn-cadastrar');
  ok('Cadastro: confirmação diferente é recusada', (await texto('#form-cadastro [data-erro=confirma]')).includes('não são iguais'));
  await shot('08-cadastro');
  await digitar('#cad-confirma', 'Senha1234');
  await aguardarNav(() => page.click('#btn-cadastrar'));
  ok('Cadastro correto entra direto no painel', url() === '/index.html');
  const perfilNovo = await texto('.usuario .selo');
  ok('Quem se cadastra pelo site vira "operador"', perfilNovo === 'operador', perfilNovo);
  await page.evaluate(() => { localStorage.setItem('ef_token', 'token.invalido.aqui'); });
  await page.goto(BASE + '/medicoes.html', { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => location.pathname === '/login.html');
  ok('Token inválido: volta ao login com aviso de sessão expirada', (await texto('#form-login .aviso-form')).includes('expirou'));

  await browser.close();
  servidor.close();
  await mongoose.disconnect();

  const csp = errosConsole.filter((e) => /Content Security Policy|Refused to/i.test(e));
  const esperados = (e) => /Failed to load resource: the server responded with a status of (401|400|409|403)/.test(e);
  const outros = errosConsole.filter((e) => !esperados(e) && !csp.includes(e));
  ok('Nenhuma violação da política de segurança (CSP) no navegador', csp.length === 0, csp.join(' | '));
  ok('Nenhum erro de JavaScript no console', outros.length === 0, outros.join(' | '));
  const falhas = resultados.filter((r) => !r.ok);
  console.log(`\n${resultados.length - falhas.length}/${resultados.length} verificações passaram`);
  process.exit(falhas.length ? 1 : 0);
})().catch((e) => { console.error('ERRO NO SCRIPT:', e.message); process.exit(2); });
