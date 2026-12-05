// ─────────────────────────────────────────────────────────────────────────────
// Rastreio automático: consulta os Correios e avisa o cliente no WhatsApp
// a cada nova etapa do envio.
//
// Chamadas:
//   GET /api/rastreio?chave=CRON_SECRET          → roda todos os pedidos em trânsito
//   GET /api/rastreio?chave=CRON_SECRET&teste=1  → mostra o que faria, sem mandar nada
//   GET /api/rastreio?id=123                     → atualiza só um pedido (botão no app;
//                                                  não manda WhatsApp)
//
// Variáveis de ambiente (Vercel → Settings → Environments → Production):
//   CORREIOS_USUARIO, CORREIOS_CODIGO_ACESSO, CORREIOS_CONTRATO
//   WHATSAPP_TOKEN, WHATSAPP_PHONE_ID
//   WHATSAPP_TEMPLATE (opcional, padrão: atualizacao_envio)
//   SUPABASE_URL, SUPABASE_SERVICE_KEY
//   CRON_SECRET (qualquer senha longa, a mesma usada no agendamento do Supabase)
// ─────────────────────────────────────────────────────────────────────────────

const env = (k, padrao = '') => process.env[k] || padrao;
// A senha do agendamento pode estar como CRON_SECRET ou CRON_SECRET_KEY
const SENHA_CRON = () => env('CRON_SECRET') || env('CRON_SECRET_KEY');
const CORREIOS = 'https://api.correios.com.br';
const GRAPH = 'https://graph.facebook.com/v21.0';
const TEMPLATE = () => env('WHATSAPP_TEMPLATE', 'atualizacao_envio');

// ── Supabase ────────────────────────────────────────────────────────────────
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

// ── Correios: token (vale algumas horas; um por execução já basta) ─────────
let tokenCorreios = null;
let erroToken = null;
// O número cadastrado pode ser o do CONTRATO ou o do CARTÃO DE POSTAGEM.
// Tenta os dois jeitos (e por último só usuário + código de acesso).
async function obterToken() {
  if (tokenCorreios) return tokenCorreios;
  if (erroToken) throw erroToken;
  const basic = Buffer.from(`${env('CORREIOS_USUARIO')}:${env('CORREIOS_CODIGO_ACESSO')}`).toString('base64');
  // Cartão Correios Fácil 0079584047 · Contrato 9912718046 · SE/SC (DR 68)
  const cartao = String(env('CORREIOS_CARTAO') || env('CORREIOS_CONTRATO') || '0079584047').replace(/\D/g, '');
  const contrato = String(env('CORREIOS_NUMERO_CONTRATO', '9912718046')).replace(/\D/g, '');
  const dr = Number(env('CORREIOS_DR', '68'));
  const tentativas = [
    ['cartaopostagem', { numero: cartao }],
    ['contrato', { numero: contrato, dr }],
    ['', null],
  ];
  const msgs = [];
  for (const [tipo, corpo] of tentativas) {
    const r = await fetch(`${CORREIOS}/token/v1/autentica${tipo ? '/' + tipo : ''}`, {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/json' },
      ...(corpo ? { body: JSON.stringify(corpo) } : {}),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.token) { tokenCorreios = d.token; return tokenCorreios; }
    msgs.push(`${tipo || 'usuario'}: ${(d.msgs || [d.message || r.status]).join ? (d.msgs || [d.message || r.status]).join(' ') : d.msgs}`);
    await new Promise((ok) => setTimeout(ok, 400)); // limite de 3 pedidos de token por segundo
  }
  erroToken = new Error('Correios (token): ' + msgs.join(' | '));
  throw erroToken;
}

async function consultarCorreios(codigo) {
  const token = await obterToken();
  const r = await fetch(`${CORREIOS}/srorastro/v1/objetos/${encodeURIComponent(codigo)}?resultado=T`, {
    headers: { Authorization: `Bearer ${token}`, 'Accept-Language': 'pt-BR', Accept: 'application/json' },
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Correios (rastro): ' + (d.msgs || d.message || r.status));
  const obj = (d.objetos || [])[0] || {};
  if (obj.mensagem && !obj.eventos) throw new Error('Correios: ' + obj.mensagem);
  // Eventos vêm do mais novo para o mais antigo; deixamos do mais antigo para o mais novo
  return (obj.eventos || []).map((e) => ({
    codigo: e.codigo || '',
    tipo: String(e.tipo || ''),
    descricao: e.descricao || '',
    detalhe: e.detalhe || '',
    data: e.dtHrCriado || '',
    cidade: e.unidade?.endereco?.cidade || '',
    uf: e.unidade?.endereco?.uf || '',
    destinoCidade: e.unidadeDestino?.endereco?.cidade || '',
    destinoUf: e.unidadeDestino?.endereco?.uf || '',
  })).reverse();
}

// ── Classifica cada evento numa etapa que vale avisar ──────────────────────
export function classificar(e) {
  const d = `${e.descricao} ${e.detalhe}`.toLowerCase();
  const bd = /^BD[EIR]$/.test(e.codigo);
  if ((bd && e.tipo.padStart(2, '0') === '01') || /entregue ao destinat/.test(d)) return 'entregue';
  if (/saiu para entrega/.test(d) || e.codigo === 'OEC') return 'saiu_entrega';
  if (/aguardando retirada|dispon[ií]vel para retirada/.test(d) || e.codigo === 'LDI') return 'retirada';
  if (bd || /n[aã]o entregue|ausente|endere[cç]o (incorreto|insuficiente|n[aã]o)|devolvid|recusad|extraviad|roubad|n[aã]o procurado/.test(d)) return 'problema';
  if (e.codigo === 'PO' || /postado/.test(d)) return 'postado';
  return 'transito';
}

const local = (e) => [e.cidade, e.uf].filter(Boolean).join('/') || 'Correios';
const TEXTO = {
  postado:      () => 'Seu pedido foi postado nos Correios ✅',
  transito:     (e) => `Seu pedido está a caminho 🚚${e.destinoCidade ? ` (indo para ${e.destinoCidade}/${e.destinoUf})` : ''}`,
  saiu_entrega: () => 'Seu pedido saiu para entrega hoje 🛵 Fique de olho!',
  retirada:     (e) => `Seu pedido está aguardando retirada na agência dos Correios 📬 ${e.detalhe || ''}`.trim(),
  entregue:     () => 'Seu pedido foi entregue! 🎉 Obrigado por comprar com a Machado Sistemas.',
  problema:     (e) => `Atenção: houve um problema na entrega ⚠️ ${e.descricao}${e.detalhe ? ' – ' + e.detalhe : ''}. Fale com a gente pelo WhatsApp (48) 99966-8902 que a gente te ajuda.`,
};
const chaveEvento = (e) => `${e.data}|${e.codigo}|${e.tipo}`;

// Telefone no formato do WhatsApp: 55 + DDD + número
export function telefoneWhats(tel) {
  const t = String(tel || '').trim();
  // Internacional salvo com "+" (ex: +595 981 123 456, +351 912 345 678)
  if (t.startsWith('+') && !t.startsWith('+55')) {
    const d = t.replace(/\D/g, '');
    return d.length >= 8 && d.length <= 15 ? d : null;
  }
  let n = t.replace(/\D/g, '');
  if (n.startsWith('55') && (n.length === 12 || n.length === 13)) return n;
  if (n.startsWith('0')) n = n.replace(/^0+/, '');
  if (n.length === 10 || n.length === 11) n = '55' + n;
  return /^55\d{10,11}$/.test(n) ? n : null;
}

async function enviarWhats(numero, params) {
  const r = await fetch(`${GRAPH}/${env('WHATSAPP_PHONE_ID')}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('WHATSAPP_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: numero,
      type: 'template',
      template: {
        name: TEMPLATE(),
        language: { code: 'pt_BR' },
        components: [{ type: 'body', parameters: params.map((t) => ({ type: 'text', text: String(t).slice(0, 900) })) }],
      },
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('WhatsApp: ' + (d.error?.message || r.status));
  return d.messages?.[0]?.id || '';
}

// ── Processa um pedido ─────────────────────────────────────────────────────
async function processar(p, { avisar, teste }) {
  const eventos = await consultarCorreios(p.rastreio.trim().toUpperCase());
  const res = { id: p.id, cliente: p.cliente, rastreio: p.rastreio, eventos: eventos.length, avisos: [] };
  const patch = { rastreio_eventos: eventos, rastreio_atualizado: new Date().toISOString() };

  const ultimo = eventos[eventos.length - 1];
  if (ultimo) {
    const etapaAtual = classificar(ultimo);
    patch.rastreio_etapa = etapaAtual;
    if (etapaAtual === 'entregue') patch.status_envio = 'entregue';
    else if (!p.status_envio || p.status_envio === 'aguardando') patch.status_envio = 'enviado';
  }

  if (avisar && eventos.length) {
    // Só eventos depois do último já avisado
    const ja = p.rastreio_avisado || '';
    let i = ja ? eventos.findIndex((e) => chaveEvento(e) === ja) + 1 : 0;
    if (i < 0) i = 0;
    const novos = eventos.slice(i);
    // Avisa TODA nova movimentação dos Correios (passo a passo).
    const paraAvisar = novos;
    // Se ficaram vários pendentes (ex.: primeiro dia do robô), manda só o mais recente,
    // e só se for recente (até 48 h). Evento antigo é marcado como avisado, sem mandar.
    const recente = (e) => !e.data || (Date.now() - new Date(e.data).getTime()) < 48 * 3600e3;
    const ultimoPendente = paraAvisar[paraAvisar.length - 1];
    const envio = ultimoPendente && recente(ultimoPendente) ? [ultimoPendente] : [];
    if (ultimoPendente && !envio.length) res.avisos.push({ etapa: classificar(ultimoPendente), ignorado: 'etapa antiga (mais de 48 h), não avisado' });
    const numero = telefoneWhats(p.telefone);
    for (const e of envio) {
      const et = classificar(e);
      const params = [(p.cliente || 'cliente').split(' ')[0], TEXTO[et](e), local(e), p.rastreio];
      if (!numero) { res.avisos.push({ etapa: et, erro: `telefone inválido: "${p.telefone}"` }); continue; }
      if (teste) { res.avisos.push({ etapa: et, para: numero, mensagem: params }); continue; }
      try {
        const msgId = await enviarWhats(numero, params);
        res.avisos.push({ etapa: et, para: numero, ok: true, msgId });
      } catch (err) { res.avisos.push({ etapa: et, para: numero, erro: err.message }); }
    }
    const enviados = res.avisos.filter((a) => a.ok).length;
    if (!teste && (enviados || (novos.length && !envio.length))) {
      patch.rastreio_avisado = chaveEvento(novos[novos.length - 1]);
      patch.rastreio_etapa_avisada = classificar(novos[novos.length - 1]);
    }
  }

  if (!teste) await sb(`/pedidos?id=eq.${encodeURIComponent(p.id)}`, { method: 'PATCH', body: JSON.stringify(patch) });
  res.etapa = patch.rastreio_etapa || '';
  return res;
}

// ── Handler ────────────────────────────────────────────────────────────────
// ── Lembrete diário de recompra de copos (para o dono) ─────────────────────
// Mesma conta do app: consumo/mês → quando acaba → avisar 33 dias antes.
const DIAS_REPOSICAO = 33;
const dia = (d) => new Date(String(d).slice(0, 10) + 'T12:00:00');
const addD = (iso, n) => { const d = dia(iso); d.setDate(d.getDate() + Math.round(n)); return d.toISOString().slice(0, 10); };
const PORTE_MES = { pequena: 1500, media: 3500, grande: 8000 };
const chaveCli = (p) => String(p.telefone || '').replace(/\D/g, '').slice(-8) || String(p.cliente || '').trim().toLowerCase();
const qtdCopos = (p) => (p.kits || []).filter((k) => k.cat === 'copo').reduce((t, k) => t + (Number(k.qtd) || 0), 0);
function infoRecompra(p, hojeIso, hist) {
  const kits = p.kits || [];
  if (!kits.some((k) => k.cat === 'copo')) return null;
  const r = kits[0].recompra || {};
  if (r.contatado) return null;
  const qtd = qtdCopos(p);
  // consumo real pelo histórico (últimos 4 pedidos), senão o informado
  let mes = 0;
  const h = (hist || []).slice(-4);
  if (h.length >= 2) {
    const d = (dia(h[h.length - 1].data_pedido) - dia(h[0].data_pedido)) / 864e5;
    if (d >= 10) mes = h.slice(0, -1).reduce((t, x) => t + qtdCopos(x), 0) / d * 30;
  }
  if (!mes) mes = Number(r.dia) > 0 ? Number(r.dia) * 30 : Number(r.consumo) > 0 ? Number(r.consumo)
    : Number(r.fat) > 0 ? Number(r.fat) / (Number(r.ticket) || 30) * 1.4 : PORTE_MES[r.porte] || 0;
  const dias = mes > 0 ? qtd / (mes / 30) : 30;
  const ent = (p.rastreio_eventos || []).slice().reverse().find((e) => /entregue/i.test(e.descricao || '') && !/n[aã]o/i.test(e.descricao || ''));
  const entrega = ent?.data ? String(ent.data).slice(0, 10) : addD(p.data_envio || p.data_pedido || hojeIso, 5);
  const acaba = addD(entrega, dias);
  const agir = addD(acaba, -DIAS_REPOSICAO);
  return { agir, acaba };
}
async function lembreteRecompra(teste) {
  const destino = String(env('WHATSAPP_DONO') || '5548999471555').replace(/\D/g, '');
  const hojeIso = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  const desde = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  const lista = await sb(`/pedidos?select=id,cliente,telefone,kits,data_pedido,data_envio,rastreio_eventos&data_pedido=gte.${desde}`, { headers: { Prefer: '' } }) || [];
  const grupos = {};
  for (const p of lista) {
    if (!(p.kits || []).some((k) => k.cat === 'copo')) continue;
    (grupos[chaveCli(p)] = grupos[chaveCli(p)] || []).push(p);
  }
  // Avisa 3 vezes por cliente: 1 dia antes do prazo, no dia e 1 dia depois
  const fmt = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
  const chamar = Object.values(grupos).map((g) => { g.sort((a, b) => String(a.data_pedido).localeCompare(String(b.data_pedido))); const p = g[g.length - 1]; return { p, i: infoRecompra(p, hojeIso, g) }; })
    .filter((x) => x.i)
    .map((x) => ({ ...x, d: Math.round((dia(x.i.agir) - dia(hojeIso)) / 864e5) }))
    .filter((x) => x.d >= -1 && x.d <= 1)
    .sort((a, b) => a.d - b.d);
  if (!chamar.length) return { recompra: 'nenhum cliente no prazo de aviso hoje' };
  const quando = { 1: 'prazo AMANHÃ', 0: 'prazo HOJE', '-1': 'prazo venceu ONTEM, ligue já' };
  const listaTxt = chamar.map((x) => `${x.p.cliente} (${quando[x.d]}; copos acabam ~${fmt(x.i.acaba)})`).join('; ');
  const params = ['Felipe', `Recompra de copos: ${listaTxt}`];
  if (teste) return { recompra: params[1], para: destino, teste: true };
  const r = await fetch(`${GRAPH}/${env('WHATSAPP_PHONE_ID')}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('WHATSAPP_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: destino, type: 'template',
      template: { name: env('WHATSAPP_TEMPLATE_RECOMPRA') || 'lembrete_recompra', language: { code: 'pt_BR' },
        components: [{ type: 'body', parameters: params.map((t) => ({ type: 'text', text: t.slice(0, 900) })) }] } }),
  });
  const d = await r.json().catch(() => ({}));
  return r.ok ? { recompra: params[1], para: destino, ok: true } : { recompra: params[1], erro: 'WhatsApp: ' + (d.error?.message || r.status) };
}

export default async function handler(req, res) {
  const faltando = ['CORREIOS_USUARIO', 'CORREIOS_CODIGO_ACESSO', 'CORREIOS_CONTRATO', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY'].filter((k) => !env(k));
  if (faltando.length) return res.status(500).json({ mensagem: 'Faltam variáveis na Vercel: ' + faltando.join(', ') });

  const campos = 'id,cliente,telefone,rastreio,status_envio,rastreio_avisado,rastreio_etapa_avisada';
  try {
    // Um pedido só (botão "Atualizar rastreio" no app) — não manda WhatsApp
    if (req.query.id) {
      const [p] = await sb(`/pedidos?id=eq.${encodeURIComponent(req.query.id)}&select=${campos}`, { headers: { Prefer: '' } }) || [];
      if (!p || !p.rastreio) return res.status(404).json({ mensagem: 'Pedido sem código de rastreio.' });
      const r = await processar(p, { avisar: false, teste: false });
      const [atual] = await sb(`/pedidos?id=eq.${encodeURIComponent(req.query.id)}&select=rastreio_eventos,rastreio_etapa,status_envio`, { headers: { Prefer: '' } });
      return res.status(200).json({ ...r, ...atual });
    }

    // Rodada completa (agendada) — protegida por senha
    if (!SENHA_CRON() || req.query.chave !== SENHA_CRON()) return res.status(401).json({ mensagem: 'Chave inválida.' });
    // Mensagem avulsa de teste: ?chave=...&numero=5548999999999 (&modelo=hello_world)
    if (req.query.numero) {
      const numero = String(req.query.numero).replace(/\D/g, '');
      const modelo = req.query.modelo || TEMPLATE();
      const template = modelo === 'hello_world'
        ? { name: 'hello_world', language: { code: 'en_US' } }
        : { name: modelo, language: { code: 'pt_BR' }, components: [{ type: 'body', parameters:
            ['Felipe', 'Seu pedido está a caminho (TESTE)', 'Tubarão/SC', 'AE000000000BR'].map((t) => ({ type: 'text', text: t })) }] };
      const r = await fetch(`${GRAPH}/${env('WHATSAPP_PHONE_ID')}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env('WHATSAPP_TOKEN')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: numero, type: 'template', template }),
      });
      const resposta = await r.json().catch(() => ({}));
      // Dados do número remetente (status, nome aprovado, qualidade)
      const remetente = await fetch(`${GRAPH}/${env('WHATSAPP_PHONE_ID')}?fields=display_phone_number,verified_name,name_status,status,quality_rating,code_verification_status,platform_type,account_mode`,
        { headers: { Authorization: `Bearer ${env('WHATSAPP_TOKEN')}` } }).then((x) => x.json()).catch((e) => ({ erro: e.message }));
      return res.status(200).json({ enviado_para: numero, modelo, http: r.status, resposta, remetente });
    }

    const teste = req.query.teste === '1';
    // Lembrete de recompra: ?recompra=1 força; senão sai sozinho na rodada das 8h (Brasília)
    const horaBR = (new Date().getUTCHours() + 21) % 24;
    if (req.query.recompra === '1') return res.status(200).json(await lembreteRecompra(teste));
    let recompra = null;
    if (horaBR === 8) { try { recompra = await lembreteRecompra(teste); } catch (e) { recompra = { erro: e.message }; } }
    if (!teste && (!env('WHATSAPP_TOKEN') || !env('WHATSAPP_PHONE_ID'))) return res.status(500).json({ mensagem: 'Faltam WHATSAPP_TOKEN e WHATSAPP_PHONE_ID na Vercel.' });

    const desde = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10);
    const lista = await sb(`/pedidos?select=${campos}&rastreio=neq.&or=(status_envio.is.null,status_envio.neq.entregue)&data_pedido=gte.${desde}&order=id.asc`, { headers: { Prefer: '' } }) || [];
    const resultados = [];
    for (const p of lista) {
      if (!p.rastreio || p.rastreio.trim().length < 13) continue;
      try { resultados.push(await processar(p, { avisar: true, teste })); }
      catch (err) { resultados.push({ id: p.id, cliente: p.cliente, rastreio: p.rastreio, erro: err.message }); }
    }
    return res.status(200).json({ teste, recompra, pedidos: resultados.length, resultados });
  } catch (err) {
    return res.status(500).json({ mensagem: err.message });
  }
}
