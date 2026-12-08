// ─────────────────────────────────────────────────────────────────────────────
// SDR com IA (MODO TESTE)
//   POST /api/sdr?acao=simular   body { historico:[{role:'user'|'assistant', content}] } → { resposta, ... }
//   GET  /api/sdr?acao=config                                                         → config atual
// Config fica em crm_config, chave 'sdr':  {"ativo":false,"numeros":["5548999471555"]}
// O SDR SÓ responde automaticamente os números da lista "numeros". Nenhum outro cliente.
// ─────────────────────────────────────────────────────────────────────────────
import { BASE_PADRAO } from './ia.js';

const env = (k, p = '') => process.env[k] || p;
const soDig = (t) => String(t || '').replace(/\D/g, '');
// compara números ignorando o 9º dígito (o WhatsApp às vezes entrega 5548 9947-1555 em vez de 5548 99947-1555)
const chaveTel = (t) => { let d = soDig(t); if (d.length >= 12 && d.startsWith('55')) d = d.slice(2); return d.slice(0, 2) + d.slice(-8); };

const sb = async (path, opts = {}) => {
  const r = await fetch(`${env('SUPABASE_URL')}/rest/v1${path}`, {
    ...opts,
    headers: { apikey: env('SUPABASE_SERVICE_KEY'), Authorization: `Bearer ${env('SUPABASE_SERVICE_KEY')}`, 'Content-Type': 'application/json', Prefer: 'return=minimal', ...(opts.headers || {}) },
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
  return r.status === 204 ? null : r.json().catch(() => null);
};

export async function configSDR() {
  try {
    const [c] = (await sb('/crm_config?chave=eq.sdr&select=valor', { headers: { Prefer: '' } })) || [];
    const v = c?.valor ? JSON.parse(c.valor) : {};
    return { ativo: !!v.ativo, numeros: (v.numeros || ['5548999471555']).map(soDig).filter(Boolean) };
  } catch { return { ativo: false, numeros: [] }; }
}

async function baseIA() {
  try { const [c] = (await sb('/crm_config?chave=eq.base_ia&select=valor', { headers: { Prefer: '' } })) || []; return c?.valor || BASE_PADRAO; }
  catch { return BASE_PADRAO; }
}

// historico: [{role:'user'|'assistant', content}] — user = cliente, assistant = nós
export async function gerarRespostaSDR(historico) {
  if (!env('OPENAI_API_KEY')) throw new Error('Falta OPENAI_API_KEY na Vercel.');
  const hoje = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', hour: '2-digit', minute: '2-digit' });
  const sistema = `Você é o SDR (pré-vendedor) da Machado Sistemas no WhatsApp. Agora: ${hoje}.
CONHECIMENTO DA EMPRESA:
${await baseIA()}

SEU OBJETIVO: atender rápido, entender o que o cliente precisa (qualificar) e passar para a vendedora Yasmin com tudo anotado.
COMO FALAR: WhatsApp, português do Brasil, simpático e direto. Mensagens CURTAS (1 a 3 frases), no máximo 1 emoji, UMA pergunta por vez. Nunca textão.
QUALIFICAÇÃO (pergunte aos poucos, só o que ainda não sabe):
- qual produto interessa: kits de baldinhos automáticos, copos/potes personalizados, ou os dois
- nome da loja e cidade
- baldinhos: quantos sabores trabalha / se é self-service
- copos/potes: tamanhos (ml), quantidade por mês, se quer com a marca da loja
REGRAS:
- NUNCA invente preço, prazo, desconto ou condição que não esteja no conhecimento acima. Se pedirem preço, diga que já vai passar para a Yasmin enviar o orçamento certinho.
- Se o cliente pedir para falar com uma pessoa, reclamar, negociar valor, ou quando a qualificação estiver completa: avise com simpatia que a Yasmin vai continuar o atendimento e marque passar_para_humano = true.
- Se for assunto fora de vendas (suporte, pedido já feito, rastreio, financeiro), passe para humano.
- Se perguntarem, diga que é o assistente virtual da Machado Sistemas.
Responda SOMENTE em JSON: {"resposta":"mensagem para o cliente","passar_para_humano":true|false,"motivo":"por que passou (ou null)","qualificacao":{"produto":null,"loja":null,"cidade":null,"detalhes":null}}`;

  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env('OPENAI_API_KEY')}` },
    body: JSON.stringify({ model: 'gpt-4o', temperature: 0.4, max_tokens: 500, response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: sistema }, ...historico.slice(-30)] }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error('OpenAI: ' + (d?.error?.message || r.status));
  return JSON.parse(d.choices?.[0]?.message?.content || '{}');
}

// Chamado pelo webhook quando chega mensagem. Retorna o texto a enviar, ou null se não deve responder.
export async function sdrDeveResponder(telefone) {
  const cfg = await configSDR();
  const tel = soDig(telefone);
  if (!cfg.ativo || !cfg.numeros.some((n) => chaveTel(n) === chaveTel(tel))) return null; // SÓ números da lista de teste
  const [pausa] = (await sb(`/crm_config?chave=eq.sdr_humano_${tel}&select=valor`, { headers: { Prefer: '' } })) || [];
  if (pausa?.valor === '1') return null;                              // já passou para a Yasmin
  const msgs = ((await sb(`/crm_mensagens?telefone=eq.${tel}&select=direcao,texto,criado_em&order=criado_em.desc&limit=30`, { headers: { Prefer: '' } })) || []).reverse();
  const hist = msgs.filter((m) => m.texto).map((m) => ({ role: m.direcao === 'entrada' ? 'user' : 'assistant', content: m.texto }));
  const ia = await gerarRespostaSDR(hist);
  if (ia.passar_para_humano) {
    await sb('/crm_config?on_conflict=chave', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ chave: `sdr_humano_${tel}`, valor: '1' }) });
    const q = ia.qualificacao || {};
    await sb(`/crm_leads?telefone=eq.${tel}`, { method: 'PATCH', body: JSON.stringify({
      proxima_acao: `🤖 SDR passou para humano: ${ia.motivo || 'qualificação completa'}`, proxima_data: new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }),
      ...(q.loja ? { loja: q.loja } : {}), ...(q.cidade ? { cidade: q.cidade } : {}),
    }) }).catch(() => {});
  }
  return ia.resposta || null;
}

export default async function handler(req, res) {
  try {
    if (req.query.acao === 'config') return res.status(200).json(await configSDR());
    if (req.query.acao === 'simular') {
      if (req.method !== 'POST') return res.status(405).json({ mensagem: 'Use POST.' });
      const hist = (req.body?.historico || []).filter((m) => m && m.content && ['user', 'assistant'].includes(m.role));
      if (!hist.length) throw new Error('Mande pelo menos uma mensagem.');
      return res.status(200).json(await gerarRespostaSDR(hist));
    }
    if (req.query.acao === 'reativar') { // volta o SDR a responder um número de teste
      const tel = soDig(req.body?.telefone);
      const sem9 = tel.length === 13 ? tel.slice(0, 4) + tel.slice(5) : tel;
      for (const t of new Set([tel, sem9])) await sb(`/crm_config?chave=eq.sdr_humano_${t}`, { method: 'DELETE' });
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ mensagem: 'Ação inválida.' });
  } catch (e) {
    return res.status(500).json({ mensagem: e.message });
  }
}
