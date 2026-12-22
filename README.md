# EcoFluxo

Protótipo que monitora os gases de uma chaminé. Um ESP32 mede gás, temperatura e umidade, liga um exaustor quando o ar piora e envia as leituras para um site com painel, alertas e histórico.

**Site:** [ecofluxo.onrender.com](https://ecofluxo.onrender.com) (exige login; a primeira abertura pode demorar)

![Painel do EcoFluxo com status, temperatura, umidade, nível de gás e exaustor](docs/painel.png)

*Imagens feitas com dados de demonstração.*

## O que ele faz

- Lê os sensores e envia os dados a cada 10 segundos.
- Classifica cada leitura como normal, atenção ou crítico, e acende o LED da cor certa.
- Liga o exaustor sozinho a partir do nível de atenção.
- Continua controlando LEDs e exaustor mesmo sem Wi-Fi.
- Mostra gráficos no site e registra um alerta quando o status muda para atenção ou crítico.
- Permite cadastrar chaminés e medições manuais, com busca, filtros e dois perfis de acesso (administrador e operador).

![Lista de medições com filtros, status e origem](docs/medicoes.png)

## Como funciona

```mermaid
flowchart LR
    S[DHT11 e MQ-135] --> E[ESP32]
    E --> L[LEDs e exaustor]
    E -- HTTPS / JSON --> A[API Node.js + Express]
    A --> M[(MongoDB)]
    A --> P[Site com painel]
```

| Parte | Tecnologias |
|---|---|
| Dispositivo | ESP32, C++ (Arduino), DHT11, MQ-135 |
| Servidor | Node.js, Express, Mongoose, JWT |
| Banco de dados | MongoDB |
| Site | HTML, CSS, JavaScript, Chart.js |

## Rodar o site no computador

Você precisa do Node.js 18 ou mais novo e de um banco MongoDB (o plano gratuito do Atlas serve).

```bash
cd backend
npm install
cp .env.example .env
```

Preencha o `.env`. As três últimas linhas não estão no arquivo de exemplo, então acrescente:

```ini
MONGODB_URI=sua_string_de_conexao
PORT=3000
JWT_SECRET=um_texto_longo_e_aleatorio
ADMIN_EMAIL=seu_email
ADMIN_SENHA=uma_senha_forte
```

Depois rode `npm start` e abra `http://localhost:3000`.

## Montar o dispositivo

| Peça | Ligação no ESP32 |
|---|---|
| DHT11 (dados) | GPIO 5 |
| MQ-135 (A0) | GPIO 34, com o sensor alimentado em **3V3** |
| LED verde | GPIO 25 |
| LED amarelo | GPIO 27 |
| LED vermelho | GPIO 33 |
| Módulo relé (IN1), que aciona a ventoinha de 12 V | GPIO 26 |

Use um resistor em cada LED. A ventoinha usa uma fonte de 12 V separada, com o GND ligado ao do ESP32. O motivo de cada escolha está explicado no começo de [`esp32/ecofluxo_esp32.ino`](esp32/ecofluxo_esp32.ino).

1. Na Arduino IDE, instale as bibliotecas `DHT sensor library`, `Adafruit Unified Sensor` e `ArduinoJson`.
2. Abra o arquivo `.ino` e preencha `WIFI_SSID`, `WIFI_PASSWORD` e `SERVER_URL`. Não publique o arquivo com a sua senha.
3. Grave no ESP32 e acompanhe pelo Monitor Serial, em 115200.
4. Com o sensor já aquecido, ajuste os limites `GAS_LIMITE_ATENCAO` e `GAS_LIMITE_CRITICO`.

Para enviar a um servidor no seu computador, use `http://IP_DO_PC:3000/api/dados`, troque `WiFiClientSecure` por `WiFiClient` e apague a linha do `setInsecure()`.

## Testes

Precisam de um MongoDB só para testes, porque **apagam o banco ao começar**. São 66 testes da API e 54 verificações das telas.

```bash
cd backend
MONGODB_URI_TESTE=mongodb://127.0.0.1:27017/ecofluxo_teste npm test
```

## Limitações

- O MQ-135 não separa um gás do outro. Os valores em ppm são estimativas para estudo e não servem para medição oficial.
- O ESP32 não confere o certificado do servidor (`setInsecure()`), o que é aceitável só em protótipo.

## Mais detalhes

- [Servidor: API, permissões, segurança e publicação no Render](backend/README.md)
- [Modelo de dados](backend/docs/modelo-de-dados.md)
