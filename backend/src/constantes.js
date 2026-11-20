// Listas fixas usadas pelo backend (validação) e pelas telas (selects).
// Os valores são guardados sem acento; "rotulo" é o texto mostrado ao usuário.

const PERFIS = ['admin', 'operador'];

const POLUENTES = [
  { valor: 'CO2', rotulo: 'CO₂' },
  { valor: 'CO', rotulo: 'CO' },
  { valor: 'SO2', rotulo: 'SO₂' },
  { valor: 'NOx', rotulo: 'NOx' },
  { valor: 'NH3', rotulo: 'NH₃ (amônia)' },
  { valor: 'MP', rotulo: 'MP (material particulado)' },
  { valor: 'Alcool', rotulo: 'Álcool' },
  { valor: 'Tolueno', rotulo: 'Tolueno' },
  { valor: 'Acetona', rotulo: 'Acetona' },
  { valor: 'Gas MQ-135', rotulo: 'Gás (índice MQ-135)' },
];

const UNIDADES = ['ppm', 'mg/Nm3', 'ADC'];

const STATUS_LEITURA = ['normal', 'atencao', 'critico'];
// Medição manual pode ficar "sem_limite" quando a chaminé não tem limite na mesma unidade.
const STATUS_MEDICAO = ['normal', 'atencao', 'critico', 'sem_limite'];

const ORIGENS = ['manual', 'sensor'];

module.exports = {
  PERFIS,
  POLUENTES,
  POLUENTES_VALORES: POLUENTES.map((p) => p.valor),
  UNIDADES,
  STATUS_LEITURA,
  STATUS_MEDICAO,
  ORIGENS,
};
