const express = require('express');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const app = express();
app.use(express.json({ limit: '50mb' }));

// CORS for bot API (called from browser)
app.use('/api/bot', (req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

// === CONFIG ===
const CHATWOOT_URL = 'http://localhost:3000';
const CHATWOOT_TOKEN = '5PaLRMqS6WZinwQD6dhSZyB4';
const ACCOUNT_ID = '1';
const INBOX_ID = '1';
const ZAPI_INBOX_ID = 1; // Inbox da PV Corretora (Z-API) — só essa inbox deve ser repassada ao Z-API
const OFFICIAL_API_INBOX_IDS = [3]; // Inboxes da API oficial Meta — NÃO repassar ao Z-API

// === SEGUNDA INSTÂNCIA Z-API ===
const ZAPI2_URL = 'https://api.z-api.io/instances/3EF0C35F954E125E4E4222AE5A1F45E7/token/67AD6E98CDD2C99383F9F5AF';
const ZAPI2_CLIENT_TOKEN = 'F986fce42e250445fb74cc9ec87593732S'; // Preencher se/quando tiver Client-Token
const ZAPI2_INBOX_ID = 4; // Inbox "WhatsApp Z-API 2"

const ZAPI_URL = 'https://api.z-api.io/instances/3EF47A29C3407180CF13C22309410E11/token/3F58BF302142429BA7FAD499';
const ZAPI_CLIENT_TOKEN = 'F986fce42e250445fb74cc9ec87593732S';

// Mapeamento de instâncias Z-API por inbox
const ZAPI_INSTANCES = {
  1: { url: ZAPI_URL, clientToken: ZAPI_CLIENT_TOKEN, name: 'PV Corretora' },
  4: { url: ZAPI2_URL, clientToken: ZAPI2_CLIENT_TOKEN, name: 'Nio Fibra' }
};

const N8N_WEBHOOK_URL = 'https://n8n.srv1115446.hstgr.cloud/webhook/7f94d930-9941-4f3e-9f8d-ad5050335b69';
const N8N_NIO_WEBHOOK_URL = 'https://n8n.srv1115446.hstgr.cloud/webhook/a80fb144-302e-4aa9-ba97-69a2439b1fad';

const CHATWOOT_PUBLIC_URL = 'https://ads.pvcorretor01.com.br';

// === BOT ON/OFF STATE (persistido em arquivo) ===
const BOT_STATE_FILE = '/opt/chatwoot-zapi/bot-state.json';
let botEnabled = true;
try {
  const state = JSON.parse(fs.readFileSync(BOT_STATE_FILE, 'utf8'));
  botEnabled = state.enabled !== false;
} catch(e) { botEnabled = true; }

function saveBotState() {
  fs.writeFileSync(BOT_STATE_FILE, JSON.stringify({ enabled: botEnabled }));
}

// Anti-loop: rastrear o que foi enviado pelo bridge para nao duplicar
const sentByBridge = new Set(); // messageIds do Z-API
const recentOutgoing = new Map(); // phone -> {content, ts} de mensagens criadas no Chatwoot
const SENT_TTL = 30000; // 30 segundos

function markSentByBridge(msgId) {
  if (!msgId) return;
  sentByBridge.add(msgId);
  setTimeout(() => sentByBridge.delete(msgId), SENT_TTL);
}

// Marcar que uma msg outgoing foi criada no Chatwoot (para evitar reenvio pelo webhook)
function markOutgoingCreated(phone, content) {
  const key = `${phone}:${(content || '').substring(0, 100)}`;
  recentOutgoing.set(key, Date.now());
  setTimeout(() => recentOutgoing.delete(key), SENT_TTL);
}

// Checar se essa msg outgoing ja foi criada no Chatwoot recentemente
function wasRecentlyCreated(phone, content) {
  const key = `${phone}:${(content || '').substring(0, 100)}`;
  return recentOutgoing.has(key);
}

// === BOT API ENDPOINTS ===
app.get('/api/bot/status', (req, res) => {
  res.json({ enabled: botEnabled });
});

app.post('/api/bot/toggle', (req, res) => {
  botEnabled = !botEnabled;
  saveBotState();
  console.log(`[BOT] Safira ${botEnabled ? 'LIGADA' : 'DESLIGADA'}`);
  res.json({ enabled: botEnabled });
});

app.post('/api/bot/on', (req, res) => {
  botEnabled = true;
  saveBotState();
  console.log('[BOT] Safira LIGADA');
  res.json({ enabled: true });
});

app.post('/api/bot/off', (req, res) => {
  botEnabled = false;
  saveBotState();
  console.log('[BOT] Safira DESLIGADA');
  res.json({ enabled: false });
});

// === LOGGING ===
const LOG_DIR = '/opt/chatwoot-zapi/logs';
try { fs.mkdirSync(LOG_DIR, { recursive: true }); } catch (e) {}

function logPayload(prefix, data) {
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  fs.writeFileSync(`${LOG_DIR}/${prefix}_${ts}.json`, JSON.stringify(data, null, 2));
  // Manter so ultimos 100
  try {
    const files = fs.readdirSync(LOG_DIR).filter(f => f.startsWith(prefix)).sort();
    while (files.length > 100) fs.unlinkSync(`${LOG_DIR}/${files.shift()}`);
  } catch (e) {}
}

// === HEALTH ===
app.get('/health', (req, res) => res.json({ status: 'ok', uptime: process.uptime() }));

// === HELPERS: TELEFONE ===
function extractPhone(msg) {
  let phone = msg.phone || '';
  if (!phone && msg.from) phone = msg.from.split('@')[0];
  if (!phone && msg.chatId) phone = msg.chatId.split('@')[0];
  return phone.replace(/\D/g, '');
}

function toE164(phone) {
  if (phone.startsWith('55') && phone.length >= 12) return '+' + phone;
  if (phone.length >= 10 && phone.length <= 11) return '+55' + phone;
  return '+' + phone;
}

// =====================================================
// INCOMING: Z-API → CHATWOOT
// =====================================================
app.post('/webhook/zapi-incoming', async (req, res) => {
  try {
    const msg = req.body;
    logPayload('zapi-in', msg);

    // Forward para n8n Safira (workflow PV_Corretora_2026)
    if (N8N_WEBHOOK_URL && !msg.fromMe && botEnabled) {
      axios.post(N8N_WEBHOOK_URL, msg).catch(err =>
        console.error('[FORWARD N8N]', err.message)
      );
    }

    // Filtrar eventos que nao sao mensagem
    const skipTypes = [
      'MessageStatusCallback', 'DeliveryCallback',
      'DisconnectedCallback', 'ConnectedCallback',
      'PresenceChatCallback', 'ChatPresenceCallback'
    ];
    if (skipTypes.includes(msg.type)) return res.json({ ok: true });

    // Ignorar grupos
    if (msg.isGroup) return res.json({ ok: true });

    // ── Forward to Clow AI Bot — DESATIVADO 2026-04-26 ──
    // A Safira (n8n) é o único bot ativo neste inbox. Clow desligado
    // pra evitar duplicidade de resposta.
    // ────────────────────────────────────────────────────

    const phone = extractPhone(msg);
    if (!phone || phone.length < 10) return res.json({ ok: true });

    const isFromMe = msg.fromMe === true;

    // Anti-loop: se fromMe e o messageId foi enviado pelo bridge, ignorar
    if (isFromMe && msg.messageId && sentByBridge.has(msg.messageId)) {
      console.log(`[ANTI-LOOP] Ignorando messageId ${msg.messageId} (enviado pelo bridge)`);
      return res.json({ ok: true });
    }

    const contactName = msg.senderName || msg.chatName || msg.pushName || msg.notifyName || phone;

    // Extrair conteudo e midia
    const { content, mediaUrl, mediaType, fileName } = extractIncoming(msg);

    if (!content && !mediaUrl) {
      console.log(`[SKIP] ${phone}: keys=${Object.keys(msg).join(',')}`);
      return res.json({ ok: true });
    }

    // Buscar/criar contato e conversa
    const contactId = await findOrCreateContact(phone, contactName);
    const conversationId = await findOrCreateConversation(contactId);

    // fromMe = mensagem enviada (bot Safira ou agente via WhatsApp direto)
    // Registrar no Chatwoot como outgoing para aparecer na timeline
    const chatwootMsgType = isFromMe ? 'outgoing' : 'incoming';

    // Se fromMe e veio da API do Z-API (bot), nao repassar pro n8n
    // (o n8n ja sabe, ele que enviou)

    // Se fromMe, marcar anti-loop ANTES de criar no Chatwoot
    // (o webhook do Chatwoot vai disparar e o bridge nao deve reenviar)
    if (isFromMe) {
      markOutgoingCreated(phone, content);
    }

    if (mediaUrl) {
      await sendMediaToChatwoot(conversationId, content, mediaUrl, mediaType, fileName, chatwootMsgType);
    } else {
      await axios.post(
        `${CHATWOOT_URL}/api/v1/accounts/${ACCOUNT_ID}/conversations/${conversationId}/messages`,
        { content, message_type: chatwootMsgType, private: false },
        { headers: { api_access_token: CHATWOOT_TOKEN } }
      );
    }

    const direction = isFromMe ? 'OUT-BOT' : 'IN';
    console.log(`[${direction}] ${phone} (${contactName}): ${(content || mediaType || '').substring(0, 80)}`);
    res.json({ ok: true });
  } catch (err) {
    console.error('[ERROR IN]', err.response ? err.response.data : err.message);
    res.json({ ok: true });
  }
});

// Extrair conteudo + midia de mensagem Z-API
function extractIncoming(msg) {
  let content = '';
  let mediaUrl = '';
  let mediaType = '';
  let fileName = '';

  // Texto
  if (msg.text && typeof msg.text === 'object' && msg.text.message) {
    return { content: msg.text.message, mediaUrl: '', mediaType: '', fileName: '' };
  }
  if (msg.text && typeof msg.text === 'string') {
    return { content: msg.text, mediaUrl: '', mediaType: '', fileName: '' };
  }
  if (typeof msg.body === 'string' && msg.body && !msg.image && !msg.audio && !msg.video && !msg.document) {
    return { content: msg.body, mediaUrl: '', mediaType: '', fileName: '' };
  }
  if (typeof msg.message === 'string' && msg.message && !msg.image && !msg.audio && !msg.video && !msg.document) {
    return { content: msg.message, mediaUrl: '', mediaType: '', fileName: '' };
  }

  // Imagem
  if (msg.image) {
    mediaUrl = msg.image.imageUrl || msg.image.url || '';
    mediaType = msg.image.mimeType || 'image/jpeg';
    content = msg.image.caption || '';
    return { content, mediaUrl, mediaType, fileName: '' };
  }

  // Audio
  if (msg.audio) {
    mediaUrl = msg.audio.audioUrl || msg.audio.url || '';
    mediaType = msg.audio.mimeType || 'audio/ogg';
    return { content: '', mediaUrl, mediaType, fileName: 'audio.ogg' };
  }

  // Video
  if (msg.video) {
    mediaUrl = msg.video.videoUrl || msg.video.url || '';
    mediaType = msg.video.mimeType || 'video/mp4';
    content = msg.video.caption || '';
    return { content, mediaUrl, mediaType, fileName: 'video.mp4' };
  }

  // Documento / PDF
  if (msg.document) {
    mediaUrl = msg.document.documentUrl || msg.document.url || '';
    mediaType = msg.document.mimeType || 'application/pdf';
    fileName = msg.document.fileName || msg.document.title || 'documento';
    content = msg.document.caption || '';
    return { content, mediaUrl, mediaType, fileName };
  }

  // Sticker
  if (msg.sticker) {
    mediaUrl = msg.sticker.stickerUrl || msg.sticker.url || '';
    if (mediaUrl) {
      return { content: '', mediaUrl, mediaType: 'image/webp', fileName: 'sticker.webp' };
    }
    return { content: '[Sticker]', mediaUrl: '', mediaType: '', fileName: '' };
  }

  // Localizacao
  if (msg.location) {
    const lat = msg.location.latitude || msg.location.lat || '';
    const lng = msg.location.longitude || msg.location.lng || '';
    const name = msg.location.name || '';
    content = name ? `📍 ${name}` : '📍 Localização';
    if (lat && lng) content += `\nhttps://maps.google.com/?q=${lat},${lng}`;
    return { content, mediaUrl: '', mediaType: '', fileName: '' };
  }

  // Contato compartilhado
  if (msg.contact || msg.contactMessage) {
    const c = msg.contact || msg.contactMessage || {};
    const name = c.displayName || c.name || '';
    const phone = (c.phones && c.phones[0]) || c.phone || '';
    content = `👤 Contato: ${name}`;
    if (phone) content += ` (${phone})`;
    return { content, mediaUrl: '', mediaType: '', fileName: '' };
  }

  // Reacao - ignorar
  if (msg.reactionMessage || msg.reaction) {
    return { content: '', mediaUrl: '', mediaType: '', fileName: '' };
  }

  // Botoes / Lista
  if (msg.listResponseMessage) {
    content = msg.listResponseMessage.title || msg.listResponseMessage.description || '[Resposta de lista]';
    return { content, mediaUrl: '', mediaType: '', fileName: '' };
  }
  if (msg.buttonsResponseMessage) {
    content = msg.buttonsResponseMessage.selectedDisplayText || '[Resposta de botão]';
    return { content, mediaUrl: '', mediaType: '', fileName: '' };
  }

  // Fallback: tentar achar texto em qualquer campo
  for (const key of Object.keys(msg)) {
    const val = msg[key];
    if (typeof val === 'object' && val) {
      if (val.message && typeof val.message === 'string') {
        return { content: val.message, mediaUrl: '', mediaType: '', fileName: '' };
      }
      if (val.caption && typeof val.caption === 'string') {
        return { content: val.caption, mediaUrl: '', mediaType: '', fileName: '' };
      }
    }
  }

  return { content: '', mediaUrl: '', mediaType: '', fileName: '' };
}

// Enviar midia ao Chatwoot via multipart
async function sendMediaToChatwoot(conversationId, caption, mediaUrl, mimeType, fileName, messageType) {
  messageType = messageType || 'incoming';
  const FormData = require('form-data');

  // Baixar o arquivo da URL do Z-API
  const response = await axios.get(mediaUrl, {
    responseType: 'arraybuffer',
    timeout: 30000,
    headers: { 'User-Agent': 'ChatwootBridge/1.0' }
  });
  const buffer = Buffer.from(response.data);

  // Determinar extensao
  if (!fileName) {
    const ext = mimeTypeToExt(mimeType);
    fileName = `file_${Date.now()}.${ext}`;
  }

  const form = new FormData();
  form.append('content', caption || '');
  form.append('message_type', messageType);
  form.append('private', 'false');
  form.append('attachments[]', buffer, {
    filename: fileName,
    contentType: mimeType
  });

  await axios.post(
    `${CHATWOOT_URL}/api/v1/accounts/${ACCOUNT_ID}/conversations/${conversationId}/messages`,
    form,
    {
      headers: {
        ...form.getHeaders(),
        api_access_token: CHATWOOT_TOKEN
      },
      maxContentLength: 50 * 1024 * 1024,
      maxBodyLength: 50 * 1024 * 1024
    }
  );
}

function mimeTypeToExt(mime) {
  const map = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
    'audio/ogg': 'ogg', 'audio/ogg; codecs=opus': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a',
    'video/mp4': 'mp4', 'video/3gpp': '3gp',
    'application/pdf': 'pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/msword': 'doc', 'application/vnd.ms-excel': 'xls',
    'text/plain': 'txt', 'text/csv': 'csv'
  };
  return map[mime] || 'bin';
}


// =====================================================
// INCOMING: Z-API INSTANCE 2 -> CHATWOOT
// =====================================================
app.post('/webhook/zapi2-incoming', async (req, res) => {
  try {
    const msg = req.body;
    logPayload('zapi2-in', msg);

    // Forward NIO para n8n DESABILITADO — evita spam de erros
    // if (N8N_NIO_WEBHOOK_URL && !msg.fromMe) {
    //   axios.post(N8N_NIO_WEBHOOK_URL, msg).catch(err =>
    //     console.error('[FORWARD N8N NIO]', err.message)
    //   );
    // }

    const skipTypes = [
      'MessageStatusCallback', 'DeliveryCallback',
      'DisconnectedCallback', 'ConnectedCallback',
      'PresenceChatCallback', 'ChatPresenceCallback'
    ];
    if (skipTypes.includes(msg.type)) return res.json({ ok: true });
    if (msg.isGroup) return res.json({ ok: true });

    const phone = extractPhone(msg);
    if (!phone || phone.length < 10) return res.json({ ok: true });

    const isFromMe = msg.fromMe === true;

    if (isFromMe && msg.messageId && sentByBridge.has(msg.messageId)) {
      console.log('[ANTI-LOOP Z2] Ignorando messageId ' + msg.messageId);
      return res.json({ ok: true });
    }

    const contactName = msg.senderName || msg.chatName || msg.pushName || msg.notifyName || phone;
    const { content, mediaUrl, mediaType, fileName } = extractIncoming(msg);

    if (!content && !mediaUrl) return res.json({ ok: true });

    const contactId = await findOrCreateContact(phone, contactName);
    const conversationId = await findOrCreateConversationForInbox(contactId, ZAPI2_INBOX_ID);

    const chatwootMsgType = isFromMe ? 'outgoing' : 'incoming';
    if (isFromMe) markOutgoingCreated(phone, content);

    if (mediaUrl) {
      await sendMediaToChatwoot(conversationId, content, mediaUrl, mediaType, fileName, chatwootMsgType);
    } else {
      await axios.post(
        CHATWOOT_URL + '/api/v1/accounts/' + ACCOUNT_ID + '/conversations/' + conversationId + '/messages',
        { content, message_type: chatwootMsgType, private: false },
        { headers: { api_access_token: CHATWOOT_TOKEN } }
      );
    }

    const direction = isFromMe ? 'OUT-BOT' : 'IN';
    console.log('[Z2 ' + direction + '] ' + phone + ' (' + contactName + '): ' + (content || mediaType || '').substring(0, 80));
    res.json({ ok: true });
  } catch (err) {
    console.error('[ERROR Z2 IN]', err.response ? err.response.data : err.message);
    res.json({ ok: true });
  }
});

// =====================================================
// OUTGOING: CHATWOOT → Z-API
// =====================================================
app.post('/webhook/chatwoot-outgoing', async (req, res) => {
  try {
    const event = req.body;
    logPayload('chatwoot-out', event);

    if (event.event !== 'message_created') return res.json({ ok: true });

    // === AUTO-REMOVER ETIQUETA "sem-resposta" quando agente responde ===
    if (event.message_type === 'outgoing' && !event.private) {
      const convId = event.conversation && event.conversation.id;
      if (convId) {
        removeLabel(convId, 'sem-resposta').catch(err =>
          console.error('[LABEL]', err.message)
        );
      }
    }

    if (event.message_type !== 'outgoing') return res.json({ ok: true });
    if (event.private) return res.json({ ok: true });
    if (event.content_type === 'input_csat') return res.json({ ok: true });

    // So enviar mensagens de agentes (nao contatos)
    const senderType = event.sender && event.sender.type;
    if (senderType === 'contact') return res.json({ ok: true });

    // FILTRO DE INBOX: só repassar ao Z-API mensagens das inboxes Z-API
    const inboxId = event.inbox && event.inbox.id;
    const zapiInstance = ZAPI_INSTANCES[inboxId];
    if (!zapiInstance) {
      console.log(`[OUT SKIP] Inbox ${inboxId} (${event.inbox && event.inbox.name}) não é Z-API, ignorando`);
      return res.json({ ok: true });
    }
    const activeZapiUrl = zapiInstance.url;
    const activeClientToken = zapiInstance.clientToken;

    // Extrair telefone
    const phone = extractOutgoingPhone(event);
    if (!phone || phone.length < 10) {
      console.log(`[OUT SKIP] no phone found`);
      return res.json({ ok: true });
    }

    // Anti-loop: se essa mensagem foi criada pelo bridge (fromMe do bot/Z-API), nao reenviar
    const content_check = event.content || '';
    if (wasRecentlyCreated(phone, content_check)) {
      console.log(`[ANTI-LOOP] Outgoing já registrado pelo bridge, ignorando: ${phone}`);
      return res.json({ ok: true });
    }

    const content = event.content || '';
    const attachments = event.attachments || [];

    // Enviar attachments
    if (attachments.length > 0) {
      for (const att of attachments) {
        await sendAttachmentToZAPI(phone, att, content, activeZapiUrl, activeClientToken);
      }
      // Se tinha caption junto com attachment, ja foi enviado no sendAttachmentToZAPI
      // Se tinha texto extra sem attachment, enviar como texto separado
      if (content && attachments.length === 1) {
        // caption ja foi enviado junto com a midia
      } else if (content && attachments.length > 1) {
        // caption foi enviado so no primeiro, o texto ta coberto
      }
      // Se nao tinha content, so attachments - ok, ja enviou
      if (!content && attachments.length > 0) {
        console.log(`[OUT] ${phone}: ${attachments.length} arquivo(s)`);
      } else {
        console.log(`[OUT] ${phone}: ${content.substring(0, 50)} + ${attachments.length} arquivo(s)`);
      }
    } else if (content) {
      // So texto
      const resp = await axios.post(activeZapiUrl + '/send-text', {
        phone, message: content
      }, { headers: { 'Client-Token': activeClientToken } });
      // Anti-loop: marcar messageId como enviado pelo bridge
      if (resp.data && resp.data.messageId) {
        markSentByBridge(resp.data.messageId);
      }
      console.log(`[OUT] ${phone}: ${content.substring(0, 80)}`);
    }

    res.json({ ok: true });
  } catch (err) {
    const errData = err.response ? err.response.data : err.message;
    const errStr = typeof errData === 'object' ? JSON.stringify(errData) : String(errData);
    // Suprimir erros conhecidos do Z-API (audio conversion, timeout)
    if (errStr.includes('ConvertMedia') || errStr.includes('timeout')) {
      console.log('[WARN OUT] Z-API media error (ignorado):', errStr.substring(0, 80));
    } else {
      console.error('[ERROR OUT]', errData);
    }
    res.json({ ok: true });
  }
});

function extractOutgoingPhone(event) {
  let phone = '';
  if (event.conversation) {
    const conv = event.conversation;
    if (conv.meta && conv.meta.sender && conv.meta.sender.phone_number)
      phone = conv.meta.sender.phone_number;
    if (!phone && conv.contact_inbox && conv.contact_inbox.source_id)
      phone = conv.contact_inbox.source_id;
    if (!phone && conv.contact && conv.contact.phone_number)
      phone = conv.contact.phone_number;
    if (!phone && conv.contact && conv.contact.identifier)
      phone = conv.contact.identifier;
  }
  if (!phone && event.contact && event.contact.phone_number)
    phone = event.contact.phone_number;
  if (!phone && event.contact && event.contact.identifier)
    phone = event.contact.identifier;
  return phone.replace(/\D/g, '');
}

async function sendAttachmentToZAPI(phone, attachment, caption, zapiUrl, clientToken) {
  zapiUrl = zapiUrl || ZAPI_URL;
  clientToken = clientToken || ZAPI_CLIENT_TOKEN;
  const fileUrl = attachment.data_url || attachment.url || '';
  const fileType = attachment.file_type || '';
  const contentType = attachment.content_type || '';
  const fileName = attachment.file_name || attachment.name || '';

  // Construir URL completa se for relativa
  let fullUrl = fileUrl;
  if (fileUrl && !fileUrl.startsWith('http')) {
    fullUrl = `${CHATWOOT_PUBLIC_URL}${fileUrl}`;
  }

  if (!fullUrl) {
    console.log(`[OUT SKIP] attachment sem URL: ${JSON.stringify(attachment)}`);
    return;
  }

  // Helper para marcar messageId no anti-loop
  function markResponse(resp) {
    if (resp && resp.data && resp.data.messageId) {
      markSentByBridge(resp.data.messageId);
    }
  }

  // Determinar tipo e enviar pela API correta do Z-API
  if (fileType === 'image' || contentType.startsWith('image/')) {
    const resp = await axios.post(zapiUrl + '/send-image', {
      phone, image: fullUrl, caption: caption || ''
    }, { headers: { 'Client-Token': clientToken } });
    markResponse(resp);

  } else if (fileType === 'audio' || contentType.startsWith('audio/')) {
    const resp = await axios.post(zapiUrl + '/send-audio', {
      phone, audio: fullUrl
    }, { headers: { 'Client-Token': clientToken } });
    markResponse(resp);
    if (caption) {
      const r2 = await axios.post(zapiUrl + '/send-text', {
        phone, message: caption
      }, { headers: { 'Client-Token': clientToken } });
      markResponse(r2);
    }

  } else if (fileType === 'video' || contentType.startsWith('video/')) {
    const resp = await axios.post(zapiUrl + '/send-video', {
      phone, video: fullUrl, caption: caption || ''
    }, { headers: { 'Client-Token': clientToken } });
    markResponse(resp);

  } else {
    const ext = fileName.split('.').pop() || 'pdf';
    const resp = await axios.post(zapiUrl + '/send-document/' + ext, {
      phone, document: fullUrl, fileName: fileName || `arquivo.${ext}`
    }, { headers: { 'Client-Token': clientToken } });
    markResponse(resp);
    if (caption) {
      const r2 = await axios.post(zapiUrl + '/send-text', {
        phone, message: caption
      }, { headers: { 'Client-Token': clientToken } });
      markResponse(r2);
    }
  }
}

// =====================================================
// AUTO-REMOVER ETIQUETA
// =====================================================
async function removeLabel(conversationId, labelToRemove) {
  const headers = { api_access_token: CHATWOOT_TOKEN };
  const res = await axios.get(
    `${CHATWOOT_URL}/api/v1/accounts/${ACCOUNT_ID}/conversations/${conversationId}/labels`,
    { headers }
  );
  const current = res.data.payload || [];
  if (!current.includes(labelToRemove)) return;
  const updated = current.filter(l => l !== labelToRemove);
  await axios.post(
    `${CHATWOOT_URL}/api/v1/accounts/${ACCOUNT_ID}/conversations/${conversationId}/labels`,
    { labels: updated },
    { headers }
  );
  console.log(`[LABEL] Removida "${labelToRemove}" da conversa #${conversationId}`);
}

// =====================================================
// CONTATOS E CONVERSAS
// =====================================================
async function findOrCreateContact(phone, name) {
  const headers = { api_access_token: CHATWOOT_TOKEN };
  const e164 = toE164(phone);

  try {
    const search = await axios.get(
      `${CHATWOOT_URL}/api/v1/accounts/${ACCOUNT_ID}/contacts/search?q=${phone}`,
      { headers }
    );
    if (search.data.payload && search.data.payload.length > 0)
      return search.data.payload[0].id;
  } catch (e) {}

  try {
    const create = await axios.post(
      `${CHATWOOT_URL}/api/v1/accounts/${ACCOUNT_ID}/contacts`,
      { name: name || phone, phone_number: e164, identifier: phone },
      { headers }
    );
    return create.data.payload.contact.id;
  } catch (e) {
    if (e.response && e.response.status === 422) {
      try {
        const search = await axios.get(
          `${CHATWOOT_URL}/api/v1/accounts/${ACCOUNT_ID}/contacts/search?q=${phone}`,
          { headers }
        );
        if (search.data.payload && search.data.payload.length > 0)
          return search.data.payload[0].id;
      } catch (e2) {}
    }
    throw e;
  }
}

async function findOrCreateConversation(contactId) {
  const headers = { api_access_token: CHATWOOT_TOKEN };
  const targetInboxId = parseInt(INBOX_ID);

  try {
    const convs = await axios.get(
      `${CHATWOOT_URL}/api/v1/accounts/${ACCOUNT_ID}/contacts/${contactId}/conversations`,
      { headers }
    );
    // IMPORTANTE: filtrar SOMENTE conversas da inbox Z-API (inbox 1)
    // Sem este filtro, msgs da Safira podem cair na inbox da API oficial (inbox 3)
    // e o Chatwoot envia automaticamente pela API Meta, duplicando a resposta
    const open = convs.data.payload && convs.data.payload.find(c =>
      (c.status === 'open' || c.status === 'pending') && c.inbox_id === targetInboxId
    );
    if (open) return open.id;
  } catch (e) {}

  const create = await axios.post(
    `${CHATWOOT_URL}/api/v1/accounts/${ACCOUNT_ID}/conversations`,
    { contact_id: contactId, inbox_id: targetInboxId, status: 'open' },
    { headers }
  );
  return create.data.id;
}

// =====================================================
// Find or create conversation for a specific inbox
async function findOrCreateConversationForInbox(contactId, inboxId) {
  const headers = { api_access_token: CHATWOOT_TOKEN };

  try {
    const convs = await axios.get(
      CHATWOOT_URL + '/api/v1/accounts/' + ACCOUNT_ID + '/contacts/' + contactId + '/conversations',
      { headers }
    );
    const open = convs.data.payload && convs.data.payload.find(c =>
      (c.status === 'open' || c.status === 'pending') && c.inbox_id === inboxId
    );
    if (open) return open.id;
  } catch (e) {}

  const create = await axios.post(
    CHATWOOT_URL + '/api/v1/accounts/' + ACCOUNT_ID + '/conversations',
    { contact_id: contactId, inbox_id: inboxId, status: 'open' },
    { headers }
  );
  return create.data.id;
}

const PORT = 4000;
app.listen(PORT, () => {
  console.log(`[BRIDGE] Z-API <-> Chatwoot MULTI-INSTANCE rodando na porta ${PORT}`);
  console.log(`[BRIDGE] Chatwoot: ${CHATWOOT_URL} | Account: ${ACCOUNT_ID}`);
  console.log(`[BRIDGE] Instance 1 (PV Corretora): Inbox ${ZAPI_INBOX_ID}`);
  console.log(`[BRIDGE] Instance 2 (Nio Fibra): Inbox ${ZAPI2_INBOX_ID}`);
  console.log(`[BRIDGE] N8N forward: ${N8N_WEBHOOK_URL}`);
});
