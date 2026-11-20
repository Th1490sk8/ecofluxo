# EcoFluxo — backend e site (v2)

Sistema de monitoramento contínuo de emissões atmosféricas de chaminés industriais.
Um protótipo com **ESP32** (DHT11 + MQ-135 + exaustor) envia leituras para este servidor, que grava no
**MongoDB Atlas** e oferece um site com login, cadastro de usuários, CRUD de chaminés e de medições,
lista com busca/ordenação e painel com gráficos.

Stack: Node.js + Express + Mongoose (MongoDB Atlas) · HTML/CSS/JavaScript puro · Chart.js.

## O que o protótipo entrega (Situação de Aprendizagem)

| # | Exigência | Onde está |
|---|---|---|
| 1 | Planilha de requisitos | planilha "EcoFluxo — Requisitos" (entregue junto; cópia em `docs/` se quiserem versionar) |
| 2 | Planilha de plano de teste | planilha "EcoFluxo — Plano de teste" e `test/` (testes automatizados: API e telas) |
| 3 | Cadastro de usuário | `login.html` (aba "Criar conta"), `src/rotas/auth.js`, `usuarios.html` (admin) |
| 4 | Login com validação de campos | `login.html` + `js/login.js` (navegador) e `src/validacao.js` (servidor) |
| 5 | CRUD de chaminés e de medições | `chamines.html`, `medicoes.html`, `src/rotas/chamines.js`, `src/rotas/medicoes.js` |
| 6 | Lista com pesquisa e ordenação | `medicoes.html`: busca, filtros (chaminé, gás, status, origem, período), ordenação por coluna e paginação |
| 7 | DER | `docs/modelo-de-dados.md` (DER conceitual, coleções, dicionário de dados, exemplos) e folha EF-06 do desenho técnico |
| 8 | Banco criado com 3+ itens por coleção | `src/db.js` (`SEED_DEMO=true`): 3 usuários, 3 chaminés, 4 medições + leituras do sensor |
| 9 | Alertas automáticos (opcional) | `src/rotas/dados.js`: quando o status da chaminé muda para atenção/crítico, o servidor registra um alerta |

## Estrutura

```
server.js            inicia o servidor
src/
  app.js             segurança (helmet, CORS, limite de requisições) e rotas
  config.js          variáveis de ambiente
  modelos.js         coleções do MongoDB (Usuario, Chamine, Medicao, Leitura)
  validacao.js       validação dos campos
  regras.js          classificação de status, busca segura, datas
  middleware.js      login (JWT), perfis e tratamento de erros
  db.js              conexão, índices e dados iniciais/demonstração
  rotas/             auth, usuarios, chamines, medicoes, dados
public/              telas (login, painel, chaminés, medições, usuários)
test/                api.test.js (API) e e2e.js (telas no navegador)
```

## Rodar no seu computador

```bash
npm install
cp .env.example .env        # preencha MONGODB_URI, JWT_SECRET, ADMIN_EMAIL e ADMIN_SENHA
npm start                   # http://localhost:3000
```

## Variáveis de ambiente

Veja o `.env.example`. As obrigatórias são `MONGODB_URI` e `JWT_SECRET`. Para o primeiro acesso, `ADMIN_EMAIL`
e `ADMIN_SENHA` criam o administrador. Se não houver nenhum usuário e essas duas não estiverem definidas, o
**primeiro cadastro feito no site vira administrador** (feche essa janela definindo as variáveis).

## Colocar no Render (passo a passo)

1. No repositório do GitHub, substitua o conteúdo da pasta `backend/` por esta pasta (mantenha o `.gitignore`).
2. No Render, abra o serviço `ecofluxo` > **Environment** e adicione:
   - `JWT_SECRET` (texto longo e aleatório)
   - `ADMIN_EMAIL` e `ADMIN_SENHA` (primeiro administrador)
   - `CORS_ORIGIN` = `https://ecofluxo-1.onrender.com` (só necessário se o site também ficar nesse endereço)
   - para a apresentação, uma vez só: `SEED_DEMO=true` e `SEED_SENHA_DEMO` (senha dos 2 operadores de exemplo)
   - a `MONGODB_URI` que já existe continua como está.
3. Faça o deploy (**Manual Deploy > Deploy latest commit**). No log aparecem "Chaminé padrão criada: CH-01" e
   "Administrador criado".
4. Abra `https://ecofluxo.onrender.com`, entre com o administrador. As leituras antigas (25 mil+) ficam ligadas
   à chaminé CH-01 automaticamente.
5. O ESP32 **continua enviando sem mudar nada**: sem chave, o servidor usa a chaminé CH-01.
6. (Recomendado) Ligue a chave de API: em **Chaminés > Chave** copie a chave da CH-01, tire as barras da linha
   `// #define API_KEY_ESP32 ...` no `secrets.h`, cole a chave, grave o firmware e só então defina
   `EXIGIR_CHAVE_API=true` no Render.
7. Depois da apresentação, remova `SEED_DEMO` e `SEED_SENHA_DEMO`.

O painel antigo (site estático `ecofluxo-1`) para de funcionar de propósito: agora a API exige login. Use o
endereço do backend, que já serve o site, ou publique nele o conteúdo de `public/`.

## Perfis e permissões

| Ação | Administrador | Operador |
|---|---|---|
| Ver painel, chaminés e medições | sim | sim |
| Registrar medição manual | sim | sim |
| Editar/excluir medição manual | todas | só as próprias |
| Excluir alerta automático do sensor | sim | não (e ninguém edita) |
| Criar/editar/excluir chaminé, ver chave de API | sim | não |
| Gerenciar usuários | sim | não |

Leituras do sensor não são editáveis, para preservar a integridade dos dados.

## API

Tudo em `/api`, JSON. Exceto `saude`, `auth/login`, `auth/registro` e o `POST /dados` do ESP32, todas as rotas
exigem `Authorization: Bearer <token>`.

| Método e rota | Quem | O que faz |
|---|---|---|
| `GET /saude` | público | estado do servidor e do banco |
| `POST /auth/registro` | público | cadastra operador |
| `POST /auth/login` | público | devolve o token |
| `GET /auth/me` · `PUT /auth/senha` | logado | dados do usuário · troca de senha |
| `GET/POST /usuarios` · `PUT/DELETE /usuarios/:id` | admin | CRUD de usuários |
| `GET /chamines` · `GET /chamines/:id` | logado | lista (busca, ordenação) e detalhe |
| `POST/PUT/DELETE /chamines` | admin | CRUD de chaminés |
| `GET/POST /chamines/:id/chave` | admin | ver / gerar chave de API |
| `GET /medicoes` | logado | lista com `busca`, `chamine`, `poluente`, `status`, `origem`, `de`, `ate`, `ordenar`, `dir`, `pagina`, `limite` |
| `GET /medicoes/meta` | logado | listas para os selects |
| `POST /medicoes` · `PUT/DELETE /medicoes/:id` | logado (regras acima) | CRUD de medições |
| `POST /dados` | ESP32 (`x-api-key`) | grava a leitura do sensor |
| `GET /dados` · `/dados/ultimo` · `/dados/estatisticas` | logado | leituras para o painel (`?chamine=`) |

## Segurança aplicada

- Senhas guardadas só como hash **bcrypt**; regra de senha (8+ caracteres, letras e números) no navegador e no servidor.
- Login por **JWT** (8 h); o perfil é conferido no banco a cada requisição, então desativar um usuário vale na hora.
- Mensagem igual para "e-mail inexistente" e "senha errada"; limite de **10 tentativas por IP a cada 15 min** no login/cadastro.
- Rotas protegidas por perfil (administrador/operador). `POST /api/dados` exige a **chave da chaminé** quando `EXIGIR_CHAVE_API=true`.
- Validação de todos os campos (tipos, faixas, listas); entrada que não seja texto é recusada (barra injeção de operadores do MongoDB); busca tratada como texto, não como expressão regular; teto de 100 registros por página e 500 leituras por consulta.
- **helmet** (cabeçalhos de segurança e política de conteúdo que só aceita scripts do próprio site), **CORS** só para os endereços da lista, corpo da requisição limitado a 20 KB.
- Segredos (banco, JWT, Wi-Fi do ESP32) ficam fora do código: variáveis de ambiente e `secrets.h` (ignorados pelo Git).
- Integridade: chaminé com medições/leituras e usuário com medições não podem ser excluídos (desative-os).

## Testes

```bash
MONGODB_URI_TESTE=mongodb://127.0.0.1:27017/ecofluxo_teste npm test        # 66 testes da API
npm i -D puppeteer-core && CHROME_PATH=... npm run test:e2e              # 54 verificações nas telas (Chrome sem tela)
```

Use sempre um banco de teste: os testes apagam o banco ao começar. Os testes foram escritos para o protocolo do
MongoDB e rodados num servidor local compatível; rode-os também contra um banco de teste no seu Atlas.

## Limitações conhecidas

- O token de login fica no `localStorage` do navegador (padrão de projetos escolares); em produção real o ideal é cookie `HttpOnly`.
- A chave de API da chaminé é guardada em texto no banco (visível ao administrador, para poder copiá-la de novo).
- O ESP32 usa `setInsecure()` no HTTPS (não confere o certificado do servidor), aceitável para o protótipo.
- Não há recuperação de senha por e-mail: o administrador redefine a senha em Usuários > Editar.
- Leituras guardadas na fila do ESP32 (Wi-Fi fora do ar) são gravadas com a hora em que chegam ao servidor.
- As estimativas de ppm vêm de curvas genéricas do datasheet do MQ-135: servem para comparação didática, não para
  medição certificada nem para licenciamento ambiental.
