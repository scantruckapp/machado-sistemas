// ─────────────────────────────────────────────────────────────────────────────
// Assistente IA do sistema (chat do dono)
//   POST /api/assistente   body { mensagens: [{role:'user'|'assistant', content}], usuario }
// Lê os dados reais do Supabase (pedidos, CRM, conversas), monta um resumo
// compacto e pergunta ao GPT. Só LÊ dados — não altera nada.
// ─────────────────────────────────────────────────────────────────────────────

const env = (k, p = '') => process.env[k] || p;

const sb = async (path) => {
  const r = await fetch(`${env('SUPABASE_URL')}/rest/v1${path}`, {
    headers: { apikey: env('SUPABASE_SERVICE_KEY'), Authorization: `Bearer ${env('SUPABASE_SERVICE_KEY')}` },
  });
  if (!r.ok) return [];
  return r.json().catch(() => []);
};

const hojeBR = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const n = (v) => Math.round((Number(v) || 0) * 100) / 100;

// horário de Brasília e horário comercial (seg–sex 08–18h, sáb 08–12h)
const brt = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const partesBR = (iso) => {
  const d = new Date(new Date(iso).toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
  return { dia: d.getDay(), h: d.getHours() + d.getMinutes() / 60 };
};
const comercial = (iso) => { const { dia, h } = partesBR(iso); return (dia >= 1 && dia <= 5 && h >= 8 && h < 18) || (dia === 6 && h >= 8 && h < 12); };
const fmtMin = (m) => m == null ? '-' : m < 60 ? `${Math.round(m)} min` : m < 1440 ? `${(m / 60).toFixed(1)} h` : `${(m / 1440).toFixed(1)} dias`;
const mediana = (a) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };

// Métricas de atendimento calculadas no código (exatas)
function metricas(msgs, nomes) {
  const porTel = {};
  msgs.forEach((m) => (porTel[m.telefone] = porTel[m.telefone] || []).push(m));
  const dentro = [], fora = [], piores = [], semResp = [];
  let saidas = 0, entradas = 0;
  for (const [tel, lista] of Object.entries(porTel)) {
    lista.forEach((m) => (m.direcao === 'saida' ? saidas++ : entradas++));
    for (let i = 0; i < lista.length; i++) {
      const m = lista[i];
      if (m.direcao !== 'entrada' || (i > 0 && lista[i - 1].direcao === 'entrada')) continue; // 1ª msg de cada bloco do cliente
      const resp = lista.slice(i + 1).find((x) => x.direcao === 'saida');
      const nome = nomes[tel] || tel;
      if (!resp) {
        const espera = (Date.now() - new Date(m.criado_em)) / 60000;
        if (espera > 30) semResp.push(`${nome}: mandou ${brt(m.criado_em)} ("${(m.texto || '').slice(0, 60)}") — sem resposta há ${fmtMin(espera)}`);
        continue;
      }
      const min = (new Date(resp.criado_em) - new Date(m.criado_em)) / 60000;
      (comercial(m.criado_em) ? dentro : fora).push(min);
      piores.push({ min, txt: `${nome}: cliente ${brt(m.criado_em)} → resposta ${brt(resp.criado_em)} = ${fmtMin(min)} (${comercial(m.criado_em) ? 'DENTRO' : 'fora'} do horário comercial)` });
    }
  }
  piores.sort((a, b) => b.min - a.min);
  const ate = (a, lim) => (a.length ? Math.round((a.filter((x) => x <= lim).length / a.length) * 100) + '%' : '-');
  return `Período: últimos 30 dias. Horário comercial considerado: seg–sex 08h–18h, sáb 08h–12h (horário de Brasília).
Mensagens de clientes: ${entradas} | mensagens da equipe registradas: ${saidas}${saidas === 0 ? ' (ATENÇÃO: nenhuma resposta da equipe está sendo registrada — provavelmente as respostas enviadas pelo celular não estão chegando ao sistema)' : ''}
Tempo de 1ª resposta — DENTRO do horário comercial: ${dentro.length} casos, mediana ${fmtMin(mediana(dentro))}, respondidas em até 5 min: ${ate(dentro, 5)}, até 30 min: ${ate(dentro, 30)}
Tempo de 1ª resposta — FORA do horário comercial: ${fora.length} casos, mediana ${fmtMin(mediana(fora))}
Clientes sem resposta agora (${semResp.length}):
${semResp.slice(0, 15).join('\n') || '(nenhum)'}
Maiores demoras:
${piores.slice(0, 10).map((x) => x.txt).join('\n') || '(nenhuma)'}`;
}

function resumoPedido(p) {
  const pago = (p.entradas || []).reduce((s, e) => s + (Number(e.valor) || 0), 0);
  const itens = (p.kits || []).map((k) => {
    if (k.cat === 'copo') {
      const rc = k.recompra ? ` [consumo informado: ${JSON.stringify(k.recompra)}]` : '';
      return `${k.qtd || ''} un ${k.prod || 'copo'} papel ${k.papel || '-'}${k.perso ? ' personalizado' : ''}${k.tampa && k.tampa !== 'nenhuma' ? ' tampa ' + k.tampa : ''} R$${k.preco || '?'}/un${rc}`;
    }
    return `${k.qtd || 1}x Kit ${k.tam || k.tamanho || ''} ${k.volt || ''}`.trim();
  }).join('; ');
  return [
    p.data_pedido || (p.criado_em || '').slice(0, 10),
    p.cliente,
    p.cliente_cidade ? `${p.cliente_cidade}-${p.cliente_uf || ''}` : '',
    itens,
    `total R$${n(p.total_final)}`,
    `pago R$${n(pago)}`,
    pago < n(p.total_final) - 0.5 ? `FALTA R$${n(p.total_final - pago)}` : 'quitado',
    `envio:${p.status_envio || '-'}`,
    p.data_envio ? `prev.envio ${p.data_envio}` : '',
    p.rastreio_etapa ? `rastreio:${p.rastreio_etapa}` : '',
    p.frete ? `frete R$${n(p.frete)}` : '',
    p.desconto ? `desc ${p.desconto}%` : '',
    p.vendedor ? `vend:${p.vendedor}` : '',
    p.status_nfe ? `NF:${p.status_nfe}` : '',
    p.obs ? `obs:${String(p.obs).slice(0, 80)}` : '',
  ].filter(Boolean).join(' | ');
}

async function contexto() {
  const [pedidos, leads, msgs] = await Promise.all([
    sb('/pedidos?select=*&order=data_pedido.desc&limit=400'),
    sb('/crm_leads?select=telefone,nome,loja,cidade,interesse,etapa,vendedor,valor,proxima_acao,proxima_data,motivo_perda,ultima_msg,ultima_msg_em,ultima_entrada,ia&order=ultima_msg_em.desc.nullslast&limit=150'),
    sb(`/crm_mensagens?select=telefone,direcao,origem,texto,criado_em&criado_em=gte.${new Date(Date.now() - 30 * 864e5).toISOString()}&order=criado_em.asc&limit=4000`),
  ]);

  const linhasPed = pedidos.map(resumoPedido).join('\n');
  const linhasLeads = leads.map((l) => [
    l.nome || l.telefone, l.loja, l.cidade, `etapa:${l.etapa || 'novo'}`, `produto:${l.interesse || l.ia?.interesse || 'não identificado'}`, l.valor ? `R$${l.valor}` : '',
    l.ia?.temperatura, l.ia?.resumo ? `resumo:${l.ia.resumo}` : '', l.ia?.objecoes?.length ? `objeções:${l.ia.objecoes.join(',')}` : '',
    l.proxima_acao ? `próx:${l.proxima_acao} ${l.proxima_data || ''}` : '', l.motivo_perda ? `perdido:${l.motivo_perda}` : '',
    l.ultima_msg_em ? `última msg ${l.ultima_msg_em.slice(0, 16)}` : '',
  ].filter(Boolean).join(' | ')).join('\n');

  // conversas recentes (texto), limitado
  const porTel = {};
  msgs.forEach((m) => (porTel[m.telefone] = porTel[m.telefone] || []).push(m));
  const nomes = Object.fromEntries(leads.map((l) => [l.telefone, l.nome || l.loja || l.telefone]));
  let conversas = '';
  for (const [tel, lista] of Object.entries(porTel)) {
    const b = `\n# ${nomes[tel] || tel}\n` + lista.slice(-25).map((m) => `${brt(m.criado_em)} ${m.direcao === 'entrada' ? 'CLIENTE' : 'NÓS'}: ${(m.texto || '').slice(0, 300)}`).join('\n');
    if (conversas.length + b.length > 40000) break;
    conversas += b;
  }

  let base = '';
  try { const [c] = await sb('/crm_config?chave=eq.base_ia&select=valor'); base = c?.valor || ''; } catch {}

  const atendimento = metricas(msgs, nomes);
  return { linhasPed, linhasLeads, conversas, base, atendimento, qtdPed: pedidos.length, qtdLeads: leads.length };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ mensagem: 'Use POST.' });
  try {
    if (!env('OPENAI_API_KEY')) throw new Error('Falta OPENAI_API_KEY na Vercel.');
    const { mensagens = [], usuario = '' } = req.body || {};
    const hist = mensagens.slice(-16).filter((m) => m && m.content && ['user', 'assistant'].includes(m.role));
    if (!hist.length) throw new Error('Mensagem vazia.');
    const c = await contexto();

    const sistema = `Você é o assistente de gestão da Machado Sistemas (Tubarão-SC), conversando com ${usuario || 'o dono'} dentro do sistema interno.
A empresa vende kits de baldinhos automáticos para açaiterias/sorveterias e copos/potes de papel personalizados. Vendedora: Yasmin. Hoje é ${hojeBR()} (horário de Brasília).

COMO RESPONDER
- Português do Brasil, direto, como um gerente/consultor experiente. Use listas e números.
- Baseie TUDO nos dados abaixo. Faça as contas com cuidado (somas, médias, comparações por mês). Se um dado não existir, diga que não tem essa informação no sistema — nunca invente.
- Quando pedirem "o que melhorar", dê recomendações práticas e específicas, citando clientes, valores e conversas reais.
- Você só consulta; não consegue alterar pedidos. Se pedirem para alterar, explique onde fazer no sistema.

CONHECIMENTO DA EMPRESA
${c.base || '(sem base cadastrada)'}

PEDIDOS (${c.qtdPed}, mais recentes primeiro) — data | cliente | cidade | itens | total | pago | situação | envio | ...
${c.linhasPed || '(nenhum)'}

LEADS DO CRM (${c.qtdLeads}) — o campo 'produto' diz se o lead é de baldinhos, copos ou os dois; use-o para separar as conversas por produto
${c.linhasLeads || '(nenhum)'}

MÉTRICAS DE ATENDIMENTO NO WHATSAPP (calculadas pelo sistema — números exatos, use-os para responder sobre tempo de resposta e horário)
${c.atendimento}

CONVERSAS DO WHATSAPP COMERCIAL (últimos 30 dias; horários já em Brasília; CLIENTE = cliente, NÓS = equipe)
${c.conversas || '(nenhuma)'}`;

    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env('OPENAI_API_KEY')}` },
      body: JSON.stringify({ model: 'gpt-4o', temperature: 0.3, max_tokens: 1500, messages: [{ role: 'system', content: sistema }, ...hist] }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error('OpenAI: ' + (d?.error?.message || r.status));
    return res.status(200).json({ resposta: d.choices?.[0]?.message?.content || '' });
  } catch (e) {
    return res.status(500).json({ mensagem: e.message });
  }
}
