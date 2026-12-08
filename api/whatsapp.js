// ─────────────────────────────────────────────────────────────────────────────
// CRM WhatsApp (99966-8902 via YCloud)
//
//   POST /api/whatsapp?chave=CRON_SECRET          ← Webhook da YCloud (mensagens)
//   POST /api/whatsapp?acao=enviar                ← App envia mensagem
//        body: { telefone, texto, usuario }
//
// Variáveis na Vercel:
//   YCLOUD_API_KEY   (YCloud → Developers → API Keys)
//   YCLOUD_NUMERO    (+554899668902)
//   SUPABASE_URL, SUPABASE_SERVICE_KEY, CRON_SECRET (já existem)
// ─────────────────────────────────────────────────────────────────────────────

import { analisarLead } from './ia.js';
import { sdrDeveResponder } from './sdr.js';

const env = (k, padrao = '') => process.env[k] || padrao;
const SENHA = () => env('CRON_SECRET') || env('CRON_SECRET_KEY');

const sb = async (path, opts = {}) => {
  const r = await fetch(`${env('SUPABASE_URL')}/rest/v1${path}`, {
    ...opts,
    headers: {
      apikey: env('SUPABASE_SERVICE_KEY'),
      Authorization: `Bearer ${env('SUPABASE_SERVICE_KEY')}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
      ...(opts.headers || {}),
    },
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
  return r.status === 204 ? null : r.json().catch(() => null);
};

const soDig = (t) => String(t || '').replace(/\D/g, '');

// Texto legível de qualquer tipo de mensagem
function textoDe(m = {}) {
  const t = m.type;
  if (t === 'text') return m.text?.body || '';
  if (t === 'image') return '📷 Imagem' + (m.image?.caption ? ': ' + m.image.caption : '');
  if (t === 'video') return '🎬 Vídeo' + (m.video?.caption ? ': ' + m.video.caption : '');
  if (t === 'audio') return '🎤 Áudio';
  if (t === 'document') return '📄 ' + (m.document?.filename || 'Documento') + (m.document?.caption ? ': ' + m.document.caption : '');
  if (t === 'sticker') return '🟢 Figurinha';
  if (t === 'location') return '📍 Localização' + (m.location?.name ? ': ' + m.location.name : '');
  if (t === 'contacts') return '👤 Contato';
  if (t === 'reaction') return 'Reagiu ' + (m.reaction?.emoji || '');
  if (t === 'button') return m.button?.text || '[botão]';
  if (t === 'interactive') return m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || '[resposta]';
  if (t === 'template') return '[modelo] ' + (m.template?.name || '');
  return m.text?.body || `[${t || 'mensagem'}]`;
}

async function registrar({ msgId, telefone, nome, direcao, origem, usuario, tipo, texto, status, quando, raw }) {
  const tel = soDig(telefone);
  if (!tel) return;
  // 1) mensagem (ignora duplicada)
  await sb('/crm_mensagens?on_conflict=msg_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({ msg_id: msgId || null, telefone: tel, direcao, origem, usuario: usuario || null, tipo, texto, status: status || null, criado_em: quando || new Date().toISOString(), raw }),
  });
  // 2) lead
  const [lead] = await sb(`/crm_leads?telefone=eq.${tel}&select=telefone,nome,nao_lidas`, { headers: { Prefer: '' } }) || [];
  const agora = quando || new Date().toISOString();
  if (!lead) {
    await sb('/crm_leads', {
      method: 'POST',
      body: JSON.stringify({ telefone: tel, nome: nome || null, etapa: 'novo', ultima_msg: texto, ultima_msg_em: agora,
        ultima_entrada: direcao === 'entrada' ? agora : null, nao_lidas: direcao === 'entrada' ? 1 : 0 }),
    });
  } else {
    const upd = { ultima_msg: (direcao === 'saida' ? 'Você: ' : '') + texto, ultima_msg_em: agora };
    if (direcao === 'entrada') { upd.ultima_entrada = agora; upd.nao_lidas = (lead.nao_lidas || 0) + 1; }
    else upd.nao_lidas = 0; // respondeu (pelo app ou sistema) = lido
    if (!lead.nome && nome) upd.nome = nome;
    await sb(`/crm_leads?telefone=eq.${tel}`, { method: 'PATCH', body: JSON.stringify(upd) });
  }
}

// ── Webhook da YCloud ──────────────────────────────────────────────────────
// ── Transcrição de áudio (OpenAI) ──
// Baixa o áudio do YCloud e transcreve. Se der qualquer erro, fica só "🎤 Áudio" (nunca derruba o webhook).
async function baixarMidia(link) {
  for (const h of [{ 'X-API-Key': env('YCLOUD_API_KEY') }, {}]) {
    const r = await fetch(link, { headers: h }).catch(() => null);
    if (r && r.ok) return { buf: await r.arrayBuffer(), mime: r.headers.get('content-type') || 'audio/ogg' };
  }
  throw new Error('não consegui baixar o áudio');
}
async function transcrever(m) {
  const a = m.audio || m.voice || {};
  const link = a.link || a.url;
  if (!link || !env('OPENAI_API_KEY')) return null;
  const { buf, mime } = await baixarMidia(link);
  if (buf.byteLength > 24e6) return null; // limite da OpenAI (25 MB)
  const ext = /mpeg|mp3/.test(mime) ? 'mp3' : /mp4|m4a|aac/.test(mime) ? 'm4a' : /wav/.test(mime) ? 'wav' : 'ogg';
  for (const modelo of ['gpt-4o-mini-transcribe', 'whisper-1']) {
    const fd = new FormData();
    fd.append('file', new Blob([buf], { type: mime }), `audio.${ext}`);
    fd.append('model', modelo);
    fd.append('language', 'pt');
    const r = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${env('OPENAI_API_KEY')}` }, body: fd });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.text) return d.text.trim();
  }
  return null;
}
async function textoComAudio(m) {
  const base = textoDe(m);
  if (m.type !== 'audio') return base;
  try { const t = await transcrever(m); return t ? `🎤 Áudio: "${t}"` : base; }
  catch (e) { console.log('Transcrição:', e.message); return base; }
}

async function webhook(ev) {
  const tipo = ev?.type || '';
  if (tipo === 'whatsapp.inbound_message.received') {
    const m = ev.whatsappInboundMessage || {};
    await registrar({ msgId: m.wamid || m.id, telefone: m.from, nome: m.customerProfile?.name, direcao: 'entrada',
      origem: 'cliente', tipo: m.type, texto: await textoComAudio(m), quando: m.sendTime || ev.createTime, raw: m });
    // SDR com IA — MODO TESTE: só responde números da lista de teste (CRM → IA → SDR)
    try {
      const resp = await sdrDeveResponder(m.from);
      if (resp) await enviar({ telefone: m.from, texto: resp, usuario: '🤖 SDR IA' });
    } catch (e) { await sb('/crm_eventos', { method: 'POST', body: JSON.stringify({ tipo: 'sdr-erro', raw: { erro: e.message, de: m.from } }) }).catch(() => {}); }
    // IA analisa a conversa (no máx. 1x a cada 2 min por cliente, para não gastar à toa)
    try {
      const tel = soDig(m.from);
      const [l] = (await sb(`/crm_leads?telefone=eq.${tel}&select=ia_em`, { headers: { Prefer: '' } })) || [];
      if (!l?.ia_em || Date.now() - new Date(l.ia_em).getTime() > 120e3) await analisarLead(tel);
    } catch (e) { console.log('IA:', e.message); }
    return 'entrada';
  }
  if (tipo.startsWith('whatsapp.echo_message') || tipo === 'whatsapp.smb.message.echoes') {
    // mensagem enviada pelo app WhatsApp Business do celular (coexistência)
    // o YCloud manda o objeto da mensagem com nomes diferentes conforme o evento: pega o primeiro que pareça mensagem
    const achar = (o) => (o && typeof o === 'object' && (o.to || o.wamid) ? o : null);
    let m = ev.whatsappMessage || ev.whatsappSmbMessageEchoes || ev.whatsappMessageEcho || ev.whatsappInboundMessage;
    if (!achar(m)) m = Object.values(ev).map((v) => (Array.isArray(v) ? v[0] : v)).find(achar) || {};
    if (Array.isArray(m.messageEchoes)) m = m.messageEchoes[0] || m;
    if (tipo === 'whatsapp.smb.message.echoes') await sb('/crm_eventos', { method: 'POST', body: JSON.stringify({ tipo, raw: ev }) }).catch(() => {}); // cópia p/ conferência
    if (!m.to) return 'eco-sem-destino';
    if (tipo.endsWith('.updated')) {
      if (m.wamid || m.id) await sb(`/crm_mensagens?msg_id=eq.${encodeURIComponent(m.wamid || m.id)}`, { method: 'PATCH', body: JSON.stringify({ status: m.status }) }).catch(() => {});
      return 'eco-status';
    }
    await registrar({ msgId: m.wamid || m.id, telefone: m.to, direcao: 'saida', origem: 'app', tipo: m.type,
      texto: await textoComAudio(m), status: m.status, quando: m.sendTime || m.createTime || ev.createTime, raw: m });
    // IA também reavalia quando a equipe responde pelo celular (só analisa, não envia nada)
    try {
      const tel = soDig(m.to);
      const [l] = (await sb(`/crm_leads?telefone=eq.${tel}&select=ia_em`, { headers: { Prefer: '' } })) || [];
      if (!l?.ia_em || Date.now() - new Date(l.ia_em).getTime() > 120e3) await analisarLead(tel);
    } catch (e) { console.log('IA:', e.message); }
    return 'eco';
  }
  if (tipo === 'whatsapp.message.updated') {
    const m = ev.whatsappMessage || {};
    const ids = [m.wamid, m.id].filter(Boolean);
    for (const id of ids) await sb(`/crm_mensagens?msg_id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status: m.status }) }).catch(() => {});
    return 'status';
  }
  // Qualquer outro evento (ex: histórico da coexistência) é guardado inteiro para não perder nada
  await sb('/crm_eventos', { method: 'POST', body: JSON.stringify({ tipo, raw: ev }) }).catch(() => {});
  return 'guardado:' + tipo;
}

// ── Envio pelo sistema ─────────────────────────────────────────────────────
async function enviar({ telefone, texto, usuario }) {
  const tel = soDig(telefone);
  if (!tel || !String(texto || '').trim()) throw new Error('Telefone e texto são obrigatórios.');
  if (!env('YCLOUD_API_KEY')) throw new Error('Falta YCLOUD_API_KEY na Vercel.');
  const r = await fetch('https://api.ycloud.com/v2/whatsapp/messages/sendDirectly', {
    method: 'POST',
    headers: { 'X-API-Key': env('YCLOUD_API_KEY'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env('YCLOUD_NUMERO', '+554899668902'), to: '+' + tel, type: 'text', text: { body: String(texto) } }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = d?.error?.message || d?.message || r.status;
    throw new Error(/24|window|re-engage|131047/i.test(JSON.stringify(d))
      ? 'Fora da janela de 24h: o cliente não fala com vocês há mais de 24 horas. Responda pelo app do celular ou espere ele mandar mensagem.'
      : 'YCloud: ' + msg);
  }
  await registrar({ msgId: d.wamid || d.id, telefone: tel, direcao: 'saida', origem: 'sistema', usuario, tipo: 'text', texto: String(texto), status: d.status || 'sent', raw: d });
  return { ok: true, id: d.id, status: d.status };
}

export default async function handler(req, res) {
  try {
    if (req.query.acao === 'enviar') {
      if (req.method !== 'POST') return res.status(405).json({ mensagem: 'Use POST.' });
      return res.status(200).json(await enviar(req.body || {}));
    }
    // Webhook (protegido pela chave na URL)
    if (!SENHA() || req.query.chave !== SENHA()) return res.status(401).json({ mensagem: 'Chave inválida.' });
    if (req.method !== 'POST') return res.status(200).json({ ok: true, info: 'Webhook do CRM ativo.' });
    const ev = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    let r;
    try { r = await webhook(ev); }
    catch (e) { await sb('/crm_eventos', { method: 'POST', body: JSON.stringify({ tipo: 'erro:' + (ev?.type || ''), raw: { erro: e.message, ev } }) }).catch(() => {}); throw e; }
    return res.status(200).json({ ok: true, r });
  } catch (err) {
    return res.status(500).json({ mensagem: err.message });
  }
}
