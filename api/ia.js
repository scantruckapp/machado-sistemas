// ─────────────────────────────────────────────────────────────────────────────
// IA do CRM (usa OPENAI_API_KEY que já existe na Vercel)
//
//   POST /api/ia?acao=lead       body { telefone }       → analisa 1 conversa e salva no lead
//   POST /api/ia?acao=relatorio  body { dias }           → objeções, desempenho, coaching
//
// Também é chamada pelo webhook (api/whatsapp.js) quando chega mensagem nova.
// A "base de conhecimento" (produtos, preços, prazos) fica na tabela crm_config,
// chave 'base_ia', e é editada pelo app (CRM → 🤖 IA).
// ─────────────────────────────────────────────────────────────────────────────

const env = (k, p = '') => process.env[k] || p;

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

export const BASE_PADRAO = `EMPRESA: Machado Sistemas (Tubarão-SC). Vende para sorveterias e açaiterias.

PRODUTOS
1) Copos e potes de papel personalizados (com a marca do cliente)
 - Copos Box.Be: 120, 180, 200, 300, 400, 500 e 550 ml
 - Potes Box.Be: 290 e 500 ml | Potes Prática: 250 e 360 ml
 - Pedido mínimo: 2.000 unidades por modelo
 - Prazo de produção: 15 dias úteis após aprovação da arte e pagamento
 - Preço: depende do modelo e da quantidade → a vendedora confirma o valor (NÃO inventar preço)
2) Kits de baldinhos automáticos (sistema patenteado de limpeza/armazenamento para açaí e sorvete)
 - Homologado na rede The Best Açaí
 - Preço e condições: a vendedora confirma

COMO FALAMOS: português do Brasil, simpático, direto, mensagens curtas de WhatsApp, sem textão, no máximo 1 emoji.`;

const soDig = (t) => String(t || '').replace(/\D/g, '');

async function baseIA() {
  try {
    const [c] = (await sb('/crm_config?chave=eq.base_ia&select=valor', { headers: { Prefer: '' } })) || [];
    return c?.valor || BASE_PADRAO;
  } catch { return BASE_PADRAO; }
}

async function gpt(sistema, usuario, { modelo = 'gpt-4o-mini', max = 900 } = {}) {
  if (!env('OPENAI_API_KEY')) throw new Error('Falta OPENAI_API_KEY na Vercel.');
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env('OPENAI_API_KEY')}` },
    body: JSON.stringify({
      model: modelo, max_tokens: max, temperature: 0.3,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: sistema }, { role: 'user', content: usuario }],
    }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error('OpenAI: ' + (d?.error?.message || r.status));
  return JSON.parse(d.choices?.[0]?.message?.content || '{}');
}

const hora = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const linha = (m) => `[${hora(m.criado_em)}] ${m.direcao === 'entrada' ? 'CLIENTE' : 'NÓS' + (m.usuario ? ' (' + m.usuario + ')' : '')}: ${m.texto || ''}`;

// ── 1) Analisar um lead ────────────────────────────────────────────────────
export async function analisarLead(telefone) {
  const tel = soDig(telefone);
  const [lead] = (await sb(`/crm_leads?telefone=eq.${tel}&select=*`, { headers: { Prefer: '' } })) || [];
  if (!lead) throw new Error('Lead não encontrado.');
  const msgs = ((await sb(`/crm_mensagens?telefone=eq.${tel}&select=direcao,usuario,texto,criado_em&order=criado_em.desc&limit=80`, { headers: { Prefer: '' } })) || []).reverse();
  if (!msgs.length) throw new Error('Sem mensagens para analisar.');

  const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const sistema = `Você é o assistente comercial da Machado Sistemas. Analisa conversas de WhatsApp com clientes e ajuda a vendedora a fechar.
Conhecimento da empresa:
${await baseIA()}

REGRAS: nunca invente preço, prazo ou condição que não esteja no conhecimento acima. Se o cliente pedir preço que você não sabe, a sugestão de resposta deve pedir as informações que faltam (modelo, tamanho, quantidade, cidade) e dizer que já envia o valor.
Hoje é ${hoje}. Responda SOMENTE em JSON.`;

  const usuario = `Dados atuais do lead: ${JSON.stringify({ nome: lead.nome, loja: lead.loja, cidade: lead.cidade, interesse: lead.interesse, etapa: lead.etapa })}

Conversa (mais antiga → mais recente):
${msgs.map(linha).join('\n')}

Devolva este JSON:
{
 "resumo": "2-3 frases do que aconteceu e onde está a negociação",
 "temperatura": "quente | morno | frio",
 "etapa_sugerida": "novo | orcamento | negociando | fechado | perdido",
 "interesse": "copos | baldinhos | ambos | null (copos = copos/potes de papel personalizados; baldinhos = kits de baldinhos automáticos; só null se a conversa não der nenhuma pista)",
 "dados": {"nome": null, "loja": null, "cidade": null, "produto": null, "quantidade": null},
 "objecoes": ["objeções ou dúvidas do cliente, curtas (ex: preço alto, prazo, pedido mínimo)"],
 "aguardando": "cliente | nos | ninguem",
 "proxima_acao": "o que a vendedora deve fazer agora, 1 frase",
 "proxima_data": "AAAA-MM-DD",
 "sugestao_resposta": "mensagem pronta para mandar ao cliente agora (ou null se não precisa responder)",
 "simples": true/false (true só se a última msg do cliente é saudação/dúvida simples que o conhecimento acima responde 100%),
 "dica": "1 dica curta para a vendedora melhorar nesta conversa (ou null)"
}`;
  const ia = await gpt(sistema, usuario);
  ia.analisado_em = new Date().toISOString();

  // preenche dados vazios do lead automaticamente (nunca sobrescreve o que a equipe digitou)
  const upd = { ia, ia_em: ia.analisado_em };
  const d = ia.dados || {};
  if (!lead.loja && d.loja) upd.loja = d.loja;
  if (!lead.cidade && d.cidade) upd.cidade = d.cidade;
  if (!lead.interesse && ['copos', 'baldinhos', 'ambos'].includes(ia.interesse)) upd.interesse = ia.interesse;
  if (!lead.proxima_acao && ia.proxima_acao) { upd.proxima_acao = ia.proxima_acao; if (ia.proxima_data) upd.proxima_data = ia.proxima_data; }
  // etapa só avança automaticamente de "novo"; o resto a equipe confirma
  if ((lead.etapa || 'novo') === 'novo' && ['orcamento', 'negociando'].includes(ia.etapa_sugerida)) upd.etapa = ia.etapa_sugerida;
  await sb(`/crm_leads?telefone=eq.${tel}`, { method: 'PATCH', body: JSON.stringify(upd) });
  return ia;
}

// ── 2) Relatório: objeções + desempenho ────────────────────────────────────
async function relatorio(dias = 7) {
  const desde = new Date(Date.now() - dias * 864e5).toISOString();
  const msgs = (await sb(`/crm_mensagens?criado_em=gte.${desde}&select=telefone,direcao,origem,usuario,texto,criado_em&order=criado_em.asc&limit=5000`, { headers: { Prefer: '' } })) || [];
  const leads = (await sb('/crm_leads?select=telefone,nome,loja,etapa,vendedor,motivo_perda,ia', { headers: { Prefer: '' } })) || [];

  // números calculados no código (exatos, não pela IA)
  const porTel = {};
  msgs.forEach((m) => (porTel[m.telefone] = porTel[m.telefone] || []).push(m));
  const tempos = []; let semResposta = 0;
  Object.values(porTel).forEach((lista) => {
    for (let i = 0; i < lista.length; i++) {
      if (lista[i].direcao !== 'entrada' || (i > 0 && lista[i - 1].direcao === 'entrada')) continue; // 1ª msg de um bloco do cliente
      const resp = lista.slice(i + 1).find((x) => x.direcao === 'saida');
      if (resp) tempos.push((new Date(resp.criado_em) - new Date(lista[i].criado_em)) / 60000);
      else if (Date.now() - new Date(lista[i].criado_em) > 3600e3) semResposta++;
    }
  });
  tempos.sort((a, b) => a - b);
  const mediana = tempos.length ? Math.round(tempos[Math.floor(tempos.length / 2)]) : null;
  const ativos = Object.keys(porTel);
  const contEtapa = {};
  leads.filter((l) => ativos.includes(l.telefone)).forEach((l) => (contEtapa[l.etapa || 'novo'] = (contEtapa[l.etapa || 'novo'] || 0) + 1));
  const numeros = {
    conversas: ativos.length,
    msgs_clientes: msgs.filter((m) => m.direcao === 'entrada').length,
    msgs_nossas: msgs.filter((m) => m.direcao === 'saida').length,
    tempo_resposta_mediano_min: mediana,
    respondidas_em_5min: tempos.length ? Math.round((tempos.filter((t) => t <= 5).length / tempos.length) * 100) : null,
    clientes_sem_resposta: semResposta,
    por_etapa: contEtapa,
  };
  if (!ativos.length) return { numeros, objecoes: [], pontos_fortes: [], melhorar: [], resumo: 'Sem conversas no período.' };

  // texto das conversas (limitado para caber)
  const nomes = Object.fromEntries(leads.map((l) => [l.telefone, l.nome || l.loja || l.telefone]));
  let corpus = '';
  for (const [tel, lista] of Object.entries(porTel)) {
    const bloco = `\n### ${nomes[tel] || tel}\n` + lista.slice(-40).map(linha).join('\n');
    if (corpus.length + bloco.length > 60000) break;
    corpus += bloco;
  }
  const perdas = leads.filter((l) => l.motivo_perda).map((l) => l.motivo_perda);

  const ia = await gpt(
    `Você é um gerente comercial experiente analisando as conversas de WhatsApp da equipe de vendas da Machado Sistemas (copos/potes personalizados e kits de baldinhos para sorveterias e açaiterias). Seja específico, cite exemplos reais das conversas, português do Brasil. Responda SOMENTE em JSON.\nConhecimento da empresa:\n${await baseIA()}`,
    `Últimos ${dias} dias. Números exatos: ${JSON.stringify(numeros)}. Motivos de perda anotados: ${JSON.stringify(perdas)}.
Conversas:${corpus}

JSON:
{
 "resumo": "3-4 frases sobre a semana comercial",
 "objecoes": [{"objecao":"...", "vezes": n, "exemplo":"frase real do cliente", "como_responder":"resposta sugerida curta"}],
 "pontos_fortes": ["o que a equipe fez bem, com exemplo"],
 "melhorar": ["o que melhorar, específico, com exemplo da conversa e como fazer"],
 "oportunidades": [{"cliente":"nome", "porque":"...", "acao":"..."}],
 "perguntas_frequentes": [{"pergunta":"...", "resposta_sugerida":"..."}]
}`,
    { modelo: 'gpt-4o', max: 2500 }
  );
  return { numeros, ...ia, gerado_em: new Date().toISOString(), dias };
}

export default async function handler(req, res) {
  try {
    if (req.query.acao === 'base') return res.status(200).json({ base: await baseIA() });
    if (req.method !== 'POST') return res.status(405).json({ mensagem: 'Use POST.' });
    const b = req.body || {};
    if (req.query.acao === 'lead') return res.status(200).json(await analisarLead(b.telefone));
    if (req.query.acao === 'relatorio') return res.status(200).json(await relatorio(Number(b.dias) || 7));
    return res.status(400).json({ mensagem: 'Ação inválida.' });
  } catch (e) {
    return res.status(500).json({ mensagem: e.message });
  }
}
