# PV Corretora - Configuração do VPS (145.223.30.216)

## Arquitetura Geral

- **Traefik** (proxy reverso + SSL): portas 80/443
- **Chatwoot**: https://ads.pvcorretor01.com.br (container `chatwoot`, porta interna 3000)
- **n8n**: https://n8n.srv1115446.hstgr.cloud (container `n8n-n8n-1`, porta interna 5678)
- **Bridge Z-API ↔ Chatwoot**: PM2 `chatwoot-bridge`, porta 4000, código em `/opt/chatwoot-zapi/bridge.js`

## Chatwoot

- **URL**: https://ads.pvcorretor01.com.br
- **Account ID**: 1
- **API Token**: 5PaLRMqS6WZinwQD6dhSZyB4
- **DB**: PostgreSQL `chatwoot:ChAtW00t_PV_2026@chatwoot-postgres:5432/chatwoot`
- **Docker Compose**: `/docker/chatwoot/docker-compose.yml`

### Inboxes

| ID | Nome | Tipo | Canal |
|----|------|------|-------|
| 1 | WhatsApp PV Corretora | Channel::Api | Z-API via bridge (instância 1) |
| 3 | WhatsApp Corretor Daniel | Channel::Whatsapp | API oficial Meta |
| 4 | WhatsApp Nio Fibra | Channel::Api | Z-API via bridge (instância 2) |

### Webhooks do Chatwoot

| ID | URL | Eventos |
|----|-----|---------|
| 2 | http://172.18.0.1:4000/webhook/chatwoot-outgoing | message_created |
| 3 | https://n8n.srv1115446.hstgr.cloud/webhook/vendas-whatsapp | message_created |

## Bridge Z-API ↔ Chatwoot

- **Código**: `/opt/chatwoot-zapi/bridge.js`
- **Gerenciado por**: PM2 (`chatwoot-bridge`)
- **Porta**: 4000
- **HTTPS via Traefik**: `https://ads.pvcorretor01.com.br/bridge/*`
- **Config Traefik**: `/docker/n8n/traefik-dynamic/chatwoot-bridge.yml`

### Instâncias Z-API

#### Instância 1 - PV Corretora (Inbox 1)
- **ID**: 3EF47A29C3407180CF13C22309410E11
- **Token**: 3F58BF302142429BA7FAD499
- **Client-Token**: F986fce42e250445fb74cc9ec87593732S
- **URL base**: https://api.z-api.io/instances/3EF47A29C3407180CF13C22309410E11/token/3F58BF302142429BA7FAD499
- **Webhook incoming**: https://ads.pvcorretor01.com.br/bridge/webhook/zapi-incoming
- **Inbox Chatwoot**: 1

#### Instância 2 - Z-API 2 / Meu número (Inbox 4)
- **ID**: 3EF0C35F954E125E4E4222AE5A1F45E7
- **Token**: 67AD6E98CDD2C99383F9F5AF
- **Client-Token**: F986fce42e250445fb74cc9ec87593732S
- **URL base**: https://api.z-api.io/instances/3EF0C35F954E125E4E4222AE5A1F45E7/token/67AD6E98CDD2C99383F9F5AF
- **Webhook incoming**: https://ads.pvcorretor01.com.br/bridge/webhook/zapi2-incoming
- **Inbox Chatwoot**: 4
- **Adicionada em**: 2026-03-30

### Fluxo de Mensagens

1. **Recebimento (Z-API → Chatwoot)**:
   - Z-API envia webhook para `/bridge/webhook/zapi-incoming` (inst 1) ou `/bridge/webhook/zapi2-incoming` (inst 2)
   - Bridge cria/busca contato no Chatwoot
   - Bridge cria mensagem na conversa da inbox correspondente
   - Inst 1: forward para n8n/Safira (se bot ligado)

2. **Envio (Chatwoot → Z-API)**:
   - Chatwoot envia webhook `message_created` para `/bridge/webhook/chatwoot-outgoing`
   - Bridge identifica inbox → mapeia para instância Z-API correta via `ZAPI_INSTANCES`
   - Envia mensagem/mídia pela API da Z-API correspondente

### Anti-loop
- `sentByBridge`: Set com messageIds enviados pelo bridge (TTL 30s)
- `recentOutgoing`: Map de phone:content criados no Chatwoot (TTL 30s)
- Mensagens `fromMe` do Z-API com messageId no Set são ignoradas

## n8n

- **URL**: https://n8n.srv1115446.hstgr.cloud
- **Docker Compose**: `/docker/n8n/docker-compose.yml`
- **Safira (bot IA)**: webhook em n8n recebe mensagens repassadas pelo bridge (inst 1)

## Traefik

- **Docker Compose**: `/docker/n8n/docker-compose.yml` (junto com n8n)
- **Config dinâmica**: `/docker/n8n/traefik-dynamic/`
  - `chatwoot-bridge.yml`: rota `/bridge/*` → porta 4000
  - `n8n-pvcorretor.yml`: rota `n8n.pvcorretor01.com.br` → n8n

## Arquivos Importantes

- `/docker/chatwoot/docker-compose.yml` — Chatwoot + Sidekiq + Postgres + Redis
- `/docker/n8n/docker-compose.yml` — n8n + Traefik + Postgres + Redis
- `/docker/n8n/traefik-dynamic/` — Rotas dinâmicas do Traefik
- `/opt/chatwoot-zapi/bridge.js` — Bridge Z-API ↔ Chatwoot (multi-instância)
- `/opt/chatwoot-zapi/custom.css` — CSS customizado do Chatwoot
- `/opt/chatwoot-zapi/custom.js` — JS customizado do Chatwoot
- `/opt/chatwoot-zapi/bot-state.json` — Estado on/off da Safira

---

## Histórico de mudanças

### 2026-04-26 — restauração do pipeline Z-API → bridge → Chatwoot + Safira
- Z-API webhook estava direto no n8n; reapontado de volta pro bridge (todos os callbacks: received, delivery, message-status, presence, connected, disconnected, received-delivery).
- Forward bridge → n8n Safira reativado em `bridge.js` (estava comentado).
- Forward bridge → Clow desativado (Safira é o único bot ativo no inbox 1).
- Adicionada rota `location /bridge/` no nginx vhost `ads.pvcorretor01.com.br` apontando pra `127.0.0.1:4000` (Traefik não roda mais nessa VPS, então a rota /bridge/* foi migrada pro nginx).
- Removido webhook id=3 do Chatwoot (apontava pra n8n path antigo `vendas-whatsapp` que não existe mais).
