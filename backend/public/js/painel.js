// Painel de monitoramento: cards, gráficos e tabelas da chaminé escolhida.
(function () {
  'use strict';
  if (!window.EF.exigirLogin()) return;
  const { api, el, fmtHora, fmtDataHora, seloStatus, montarMenu, aviso } = window.EF;
  montarMenu('index.html');

  const INTERVALO_ATUALIZACAO_MS = 5000;
  const textoPorStatus = { normal: 'NORMAL', atencao: 'ATENÇÃO', critico: 'CRÍTICO' };
  const $ = (id) => document.getElementById(id);

  const opcoes = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { labels: { color: '#8b9bab' } } },
    scales: {
      x: { ticks: { color: '#8b9bab' }, grid: { color: '#26384a' } },
      y: { ticks: { color: '#8b9bab' }, grid: { color: '#26384a' } },
    },
  };
  function criarGrafico(id, label, cor, fundo) {
    return new Chart($(id), {
      type: 'line',
      data: { labels: [], datasets: [{ label, data: [], borderColor: cor, backgroundColor: fundo, fill: true, tension: 0.3 }] },
      options: opcoes,
    });
  }
  const graficos = {
    temperatura: criarGrafico('graficoTemperatura', 'Temperatura (°C)', '#3498db', 'rgba(52,152,219,0.15)'),
    gas: criarGrafico('graficoGas', 'Gás (leitura ADC)', '#e67e22', 'rgba(230,126,34,0.15)'),
    co2: criarGrafico('graficoCO2', 'CO₂ (ppm estimado)', '#2ecc71', 'rgba(46,204,113,0.15)'),
    nh3: criarGrafico('graficoNH3', 'NH₃ (ppm estimado)', '#9b59b6', 'rgba(155,89,182,0.15)'),
    alcool: criarGrafico('graficoAlcool', 'Álcool (ppm estimado)', '#3498db', 'rgba(52,152,219,0.15)'),
    tolueno: criarGrafico('graficoTolueno', 'Tolueno (ppm estimado)', '#e74c3c', 'rgba(231,76,60,0.15)'),
    aceton: criarGrafico('graficoAcetona', 'Acetona (ppm estimado)', '#f1c40f', 'rgba(241,196,15,0.15)'),
  };

  function atualizarGrafico(grafico, rotulos, valores) {
    grafico.data.labels = rotulos;
    grafico.data.datasets[0].data = valores;
    grafico.update();
  }

  function semLeituras(texto) {
    $('ultima-atualizacao').textContent = texto;
    $('valor-temp').textContent = $('valor-umidade').textContent = $('valor-gas').textContent = '--';
    $('valor-status').textContent = '--';
    $('bolinha-status').className = 'bolinha';
    $('valor-exaustor').textContent = '--';
    $('icone-exaustor').className = 'icone-exaustor';
    for (const g of Object.values(graficos)) atualizarGrafico(g, [], []);
    $('tabela-corpo').replaceChildren();
  }

  let ocupado = false;
  async function atualizar() {
    const chamine = $('sel-chamine').value;
    if (ocupado || document.hidden || !chamine) return;
    ocupado = true;
    try {
      const leituras = await api('/api/dados', { params: { limite: 30, chamine } });
      if (!leituras.length) {
        semLeituras('Esta chaminé ainda não tem leituras do sensor.');
      } else {
        const ultima = leituras[leituras.length - 1];
        $('valor-temp').textContent = ultima.temperatura.toFixed(1);
        $('valor-umidade').textContent = ultima.umidade.toFixed(1);
        $('valor-gas').textContent = ultima.gas;
        $('valor-status').textContent = textoPorStatus[ultima.status] || '--';
        $('bolinha-status').className = 'bolinha ' + ultima.status;
        $('ultima-atualizacao').textContent = 'Última leitura: ' + fmtHora(ultima.criadoEm);
        const ligado = Boolean(ultima.exaustor);
        $('valor-exaustor').textContent = ligado ? 'LIGADO' : 'Desligado';
        $('icone-exaustor').className = 'icone-exaustor' + (ligado ? ' ligado' : '');

        const rotulos = leituras.map((l) => fmtHora(l.criadoEm));
        atualizarGrafico(graficos.temperatura, rotulos, leituras.map((l) => l.temperatura));
        atualizarGrafico(graficos.gas, rotulos, leituras.map((l) => l.gas));
        for (const gas of ['co2', 'nh3', 'alcool', 'tolueno', 'aceton']) {
          atualizarGrafico(graficos[gas], rotulos, leituras.map((l) => l[gas]));
        }

        $('tabela-corpo').replaceChildren(...leituras.slice(-10).reverse().map((l) => el('tr', {},
          el('td', { texto: fmtHora(l.criadoEm) }),
          el('td', { texto: l.temperatura.toFixed(1) }),
          el('td', { texto: l.umidade.toFixed(1) }),
          el('td', { texto: l.gas }),
          el('td', {}, seloStatus(l.status)),
          el('td', {}, el('span', { classe: 'selo ' + (l.exaustor ? 'ligado' : ''), texto: l.exaustor ? 'Ligado' : 'Desligado' })))));
      }
      await atualizarAlertas(chamine);
    } catch (erro) {
      $('ultima-atualizacao').textContent = 'Erro ao conectar com o servidor.';
    } finally {
      ocupado = false;
    }
  }

  async function atualizarAlertas(chamine) {
    const r = await api('/api/medicoes', { params: { origem: 'sensor', limite: 5, ordenar: 'dataHora', dir: 'desc', chamine } });
    const corpo = $('tabela-alertas');
    if (!r.itens.length) {
      corpo.replaceChildren(el('tr', {}, el('td', { classe: 'vazio', colspan: 4, texto: 'Nenhum alerta registrado para esta chaminé.' })));
      return;
    }
    corpo.replaceChildren(...r.itens.map((m) => el('tr', {},
      el('td', { texto: fmtDataHora(m.dataHora) }),
      el('td', {}, seloStatus(m.status)),
      el('td', { texto: m.concentracao }),
      el('td', { classe: 'quebra', texto: m.observacao }))));
  }

  async function iniciar() {
    try {
      const chamines = await api('/api/chamines', { params: { ativa: 'true' } });
      const sel = $('sel-chamine');
      sel.replaceChildren(...chamines.map((c) => el('option', { value: c._id, texto: `${c.codigo} — ${c.nome}` })));
      let guardada = null;
      try { guardada = sessionStorage.getItem('ef_chamine'); } catch (e) { /* sem armazenamento */ }
      const padrao = chamines.find((c) => c._id === guardada) || chamines[0];
      if (padrao) sel.value = padrao._id;
      sel.addEventListener('change', () => {
        try { sessionStorage.setItem('ef_chamine', sel.value); } catch (e) { /* ignora */ }
        atualizar();
      });
      if (!chamines.length) { semLeituras('Cadastre uma chaminé para começar.'); return; }
      atualizar();
      setInterval(atualizar, INTERVALO_ATUALIZACAO_MS);
    } catch (erro) {
      aviso(erro.message, 'erro');
    }
  }
  iniciar();
})();
