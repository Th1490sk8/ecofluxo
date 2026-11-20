# EcoFluxo — Modelo de dados (MongoDB)

Banco **não relacional** (MongoDB Atlas). Em vez de tabelas, os dados ficam em **coleções** de documentos JSON.
O documento equivalente ao DER, nesse caso, é formado por quatro peças, todas neste arquivo:

1. **DER conceitual** — entidades e relacionamentos (vale para qualquer banco);
2. **Mapeamento para coleções** — como cada entidade virou uma coleção e como os relacionamentos são guardados;
3. **Dicionário de dados** — campo a campo: tipo, obrigatório, regra;
4. **Exemplos de documentos** — o que de fato é gravado.

A folha técnica **EF-06** (pacote de desenho técnico) mostra o mesmo modelo em formato de desenho.
O código-fonte dos esquemas está em `src/modelos.js`.

## 1. DER conceitual

```mermaid
erDiagram
    USUARIO ||--o{ MEDICAO : "registra"
    CHAMINE ||--o{ MEDICAO : "possui"
    CHAMINE ||--o{ LEITURA : "recebe"

    USUARIO {
        ObjectId _id PK
        string nome
        string email UK
        string senhaHash
        string perfil "admin | operador"
        boolean ativo
    }
    CHAMINE {
        ObjectId _id PK
        string nome
        string codigo UK
        string localizacao
        string descricao
        number limiteAtencao
        number limiteCritico
        string unidadeLimite "ppm | mg/Nm3 | ADC"
        boolean ativa
        string chaveApi UK "identifica o ESP32"
    }
    MEDICAO {
        ObjectId _id PK
        ObjectId chamine FK
        ObjectId responsavel FK "nulo nos alertas do sensor"
        string poluente
        number concentracao
        string unidade
        date dataHora
        string origem "manual | sensor"
        string status "normal | atencao | critico | sem_limite"
        number gravidade "0 a 3"
        string observacao
    }
    LEITURA {
        ObjectId _id PK
        ObjectId chamine FK
        number temperatura
        number umidade
        number gas
        string status "normal | atencao | critico"
        boolean exaustor
        number co2
        number nh3
        number alcool
        number tolueno
        number aceton
        date criadoEm
    }
```

| Relacionamento | Cardinalidade | Significado |
|---|---|---|
| Usuário → Medição | 1 : N | um usuário registra várias medições manuais (alertas do sensor não têm responsável) |
| Chaminé → Medição | 1 : N | uma chaminé tem várias medições de emissão |
| Chaminé → Leitura | 1 : N | o ESP32 instalado na chaminé envia várias leituras |

A **Chaminé** também representa o **dispositivo**: a `chaveApi` (cabeçalho `x-api-key`) identifica qual ESP32 está
enviando. Por isso não existe uma entidade "Dispositivo" separada (o desenho anterior, proposto antes da implementação,
tinha uma; foi simplificada porque cada chaminé tem exatamente um dispositivo no protótipo).

## 2. Mapeamento: entidade → coleção

| Entidade | Coleção | Papel | Índices |
|---|---|---|---|
| Usuário | `usuarios` | quem acessa o sistema | `email` (único) |
| Chaminé | `chamines` | ponto de emissão + dispositivo | `codigo` (único), `chaveApi` (único) |
| Medição | `medicoes` | registro de emissão, manual ou alerta automático | `{chamine, dataHora}`, `{dataHora}` |
| Leitura | `leituras` | fluxo contínuo do ESP32 (uma a cada 10 s) | `{chamine, criadoEm}` e `{criadoEm}` (ou TTL, com `RETENCAO_DIAS`) |

**Como o relacionamento é guardado.** Num banco relacional seria uma chave estrangeira. No MongoDB é uma
**referência**: o campo `chamine` (ou `responsavel`) guarda o `_id` do documento da outra coleção.

**Referência estendida.** Em `medicoes` repetimos `chamineCodigo`, `chamineNome` e `responsavelNome`. É uma cópia
deliberada: a lista de medições pode ser **buscada e ordenada por esses textos** sem fazer junção entre coleções.
Como a chaminé não pode ser excluída se tiver medições, a cópia não fica "órfã".

**Regras de integridade** (o MongoDB não impõe chave estrangeira, então o servidor garante):
- chaminé com medições ou leituras **não pode ser excluída** (resposta 409) — apenas desativada;
- usuário com medições **não pode ser excluído** — apenas desativado;
- o administrador não pode rebaixar, desativar ou excluir a si mesmo;
- medição de origem `sensor` (alerta automático) **não pode ser editada**.

## 3. Dicionário de dados

### 3.1 `usuarios`

| Campo | Tipo | Obrig. | Regra / descrição |
|---|---|---|---|
| `_id` | ObjectId | sim | chave primária, gerada pelo MongoDB |
| `nome` | String | sim | 2 a 80 caracteres |
| `email` | String | sim | único, minúsculas, até 120 caracteres, formato de e-mail |
| `senhaHash` | String | sim | hash **bcrypt** da senha; a senha em si nunca é gravada; não sai nas consultas |
| `perfil` | String | sim | `admin` ou `operador` (padrão `operador`) |
| `ativo` | Boolean | sim | `false` impede o login (padrão `true`) |
| `criadoEm`, `atualizadoEm` | Date | auto | gerados pelo sistema |

### 3.2 `chamines`

| Campo | Tipo | Obrig. | Regra / descrição |
|---|---|---|---|
| `_id` | ObjectId | sim | chave primária |
| `nome` | String | sim | 2 a 80 caracteres |
| `codigo` | String | sim | único, maiúsculas, até 20 caracteres (ex.: `CH-01`) |
| `localizacao` | String | não | até 120 caracteres |
| `descricao` | String | não | até 300 caracteres |
| `limiteAtencao` | Number | não | ≥ 0; acima dele a medição vira "atenção" |
| `limiteCritico` | Number | não | ≥ 0 e maior ou igual ao de atenção; acima dele vira "crítico" |
| `unidadeLimite` | String | sim | `ppm`, `mg/Nm3` ou `ADC` — unidade em que os limites foram definidos |
| `ativa` | Boolean | sim | `false` bloqueia o envio de dados do ESP32 (403) |
| `chaveApi` | String | sim | única, `ef_` + 48 hex; só o administrador vê |
| `criadoEm`, `atualizadoEm` | Date | auto | |

### 3.3 `medicoes`

| Campo | Tipo | Obrig. | Regra / descrição |
|---|---|---|---|
| `_id` | ObjectId | sim | chave primária |
| `chamine` | ObjectId | sim | referência a `chamines._id` |
| `chamineCodigo`, `chamineNome` | String | auto | cópia da chaminé (referência estendida) |
| `poluente` | String | sim | `CO2`, `CO`, `SO2`, `NOx`, `NH3`, `MP`, `Alcool`, `Tolueno`, `Acetona` ou `Gas MQ-135` |
| `concentracao` | Number | sim | ≥ 0 |
| `unidade` | String | sim | `ppm`, `mg/Nm3` ou `ADC` |
| `dataHora` | Date | sim | momento da medição (não pode estar no futuro) |
| `responsavel` | ObjectId | não | referência a `usuarios._id`; nulo nos alertas do sensor |
| `responsavelNome` | String | auto | cópia do nome (`Sistema (sensor)` nos alertas) |
| `origem` | String | sim | `manual` ou `sensor` |
| `status` | String | auto | `normal`, `atencao`, `critico` ou `sem_limite` — calculado pelo servidor comparando com os limites da chaminé |
| `gravidade` | Number | auto | 0 = sem limite, 1 = normal, 2 = atenção, 3 = crítico (serve para ordenar por status) |
| `observacao` | String | não | até 300 caracteres |
| `criadoEm`, `atualizadoEm` | Date | auto | |

`status` fica `sem_limite` quando a chaminé não tem limites ou quando a unidade da medição é diferente de `unidadeLimite`.

### 3.4 `leituras`

| Campo | Tipo | Obrig. | Regra / descrição |
|---|---|---|---|
| `_id` | ObjectId | sim | chave primária |
| `chamine` | ObjectId | não* | referência a `chamines._id` (*leituras antigas, anteriores à v2, são ligadas à CH-01 na primeira subida) |
| `temperatura` | Number | sim | °C (DHT11) |
| `umidade` | Number | sim | % (DHT11) |
| `gas` | Number | sim | leitura bruta do ADC do MQ-135 (média móvel) |
| `status` | String | sim | `normal`, `atencao` ou `critico` (decidido no ESP32) |
| `exaustor` | Boolean | sim | `true` = ventoinha de 12 V ligada |
| `co2`, `nh3`, `alcool`, `tolueno`, `aceton` | Number | não | estimativas em ppm calculadas no ESP32 (curvas genéricas do datasheet; didáticas, não certificadas) |
| `criadoEm` | Date | sim | momento em que o servidor recebeu a leitura |

## 4. Exemplos de documentos

Os dados de demonstração (`SEED_DEMO=true`) criam pelo menos 3 documentos em cada coleção.

**usuarios**
```json
{
  "_id": "6b0059d1b9caaf469bf3d133",
  "nome": "Operador Demonstração 1",
  "email": "operador1@ecofluxo.local",
  "senhaHash": "$2a$10$jBrZPnE0HT5d1xSie3dV4eP63QPVgSevfDCmcE4rjZlCqVuh4o8",
  "perfil": "operador",
  "ativo": true,
  "criadoEm": "2026-11-20T14:31:45.067Z",
  "atualizadoEm": "2026-11-20T14:31:45.067Z"
}
```

**chamines**
```json
{
  "_id": "6b0059d1b9caaf469bf3d139",
  "nome": "Chaminé do secador (exemplo)",
  "codigo": "CH-02",
  "localizacao": "Unidade industrial - setor de secagem",
  "descricao": "Chaminé fictícia para demonstração.",
  "limiteAtencao": 80,
  "limiteCritico": 120,
  "unidadeLimite": "ppm",
  "ativa": true,
  "chaveApi": "ef_…(48 caracteres hexadecimais)"
}
```

**medicoes** (manual, status calculado)
```json
{
  "_id": "6b0059d1b9caaf469bf3d144",
  "chamine": "6b0059d1b9caaf469bf3d139",
  "chamineCodigo": "CH-02",
  "chamineNome": "Chaminé do secador (exemplo)",
  "poluente": "NOx",
  "concentracao": 95,
  "unidade": "ppm",
  "dataHora": "2026-11-17T14:31:45.193Z",
  "responsavel": "6b0059d1b9caaf469bf3d133",
  "responsavelNome": "Operador Demonstração 1",
  "origem": "manual",
  "status": "atencao",
  "gravidade": 2,
  "observacao": "Dado de exemplo para demonstração."
}
```

**medicoes** (alerta automático gerado quando o ESP32 muda de status)
```json
{
  "chamine": "<_id da CH-01>",
  "chamineCodigo": "CH-01",
  "poluente": "Gas MQ-135",
  "concentracao": 1562,
  "unidade": "ADC",
  "responsavel": null,
  "responsavelNome": "Sistema (sensor)",
  "origem": "sensor",
  "status": "atencao",
  "gravidade": 2,
  "observacao": "Alerta automático: status mudou de normal para atenção. Temperatura 30.2 °C, umidade 70.3 %."
}
```

**leituras**
```json
{
  "_id": "6b0059d1b9caaf469bf3d14c",
  "chamine": "6b0059d0b9caaf469bf3d12b",
  "temperatura": 30.1,
  "umidade": 70.1,
  "gas": 855,
  "status": "normal",
  "exaustor": false,
  "co2": 0.33,
  "nh3": 4.01,
  "alcool": 1.01,
  "tolueno": 0.01,
  "aceton": 0.1,
  "criadoEm": "2026-11-20T14:31:44.900Z"
}
```

## 5. E se a banca exigir "tabelas" (modelo relacional)?

O Caderno Técnico traz, no Anexo D, o mesmo modelo em SQL (tabelas `usuario`, `chamine`, `dispositivo`, `leitura`). Hoje o
protótipo roda em MongoDB; a conversão é direta porque o desenho conceitual (seção 1) é o mesmo — muda só a forma
de guardar: cada coleção vira uma tabela e cada referência (`chamine`, `responsavel`) vira chave estrangeira.
Confirme com o orientador qual formato a banca espera antes da apresentação.
