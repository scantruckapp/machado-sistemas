// ─────────────────────────────────────────────────────────────────────────────
// Agente SDR — busca estabelecimentos no Google Maps (Places API oficial)
//   POST /api/prospectar  body { cidade: "Tubarão SC", termos: ["sorveteria", ...] }
// Precisa da variável GOOGLE_PLACES_KEY na Vercel.
// Só BUSCA e salva a lista. Não envia mensagem para ninguém.
// ─────────────────────────────────────────────────────────────────────────────
const env = (k, p = '') => process.env[k] || p;
const soDig = (t) => String(t || '').replace(/\D/g, '');

const sb = async (path, opts = {}) => {
  const r = await fetch(`${env('SUPABASE_URL')}/rest/v1${path}`, {
    ...opts,
    headers: { apikey: env('SUPABASE_SERVICE_KEY'), Authorization: `Bearer ${env('SUPABASE_SERVICE_KEY')}`, 'Content-Type': 'application/json', Prefer: 'return=minimal', ...(opts.headers || {}) },
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
  return r.status === 204 ? null : r.json().catch(() => null);
};

// ── Filtros de relevância por segmento ──
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const FORA_SEMPRE = /supermerc|mercado|atacad|hipermerc|farmac|drogar|posto |combustiv|hotel|motel|shopping|distribuid|academia|clinica|escola/i;
const SEG = {
  sorvete: {
    tipos: ['ice_cream_shop', 'dessert_shop', 'dessert_restaurant', 'acai_shop', 'confectionery', 'frozen_yogurt_shop'],
    nome: /sorvet|gelat|gelad|acai|paleta|picol|frozen|yogurt|iogurt|casquinha|sundae|ice ?cream|cremos/i,
    fora: /padaria|panific|pizzar|restaurante|lanchon|hamburg|burger|kalzone/i,
  },
  copos: {
    tipos: ['restaurant', 'hamburger_restaurant', 'pizza_restaurant', 'fast_food_restaurant', 'sandwich_shop', 'brazilian_restaurant', 'cafe', 'coffee_shop', 'juice_shop', 'snack_bar', 'meal_takeaway', 'meal_delivery', 'barbecue_restaurant', 'japanese_restaurant', 'bakery'],
    nome: /burg|hamburg|pizz|lanch|restaurant|cafe|cafeteria|suco|smoothie|milk ?shake|bistro|grill|churras|pastel|crepe|marmit|sushi|temaki|food|espetinho|dog|xis|tapioca|padaria/i,
    fora: /sorvet|gelat|acai/i, // esses ficam no segmento sorvete
  },
};
function relevante(p, seg = 'sorvete') {
  const R = SEG[seg] || SEG.sorvete;
  const nome = semAcento(p.displayName?.text || p.nome);
  const tipos = p.types || String(p.tipos || '').split(',');
  if (FORA_SEMPRE.test(nome)) return false;
  if (R.fora.test(nome) && !R.nome.test(nome)) return false;
  return R.nome.test(nome) || tipos.some((t) => R.tipos.includes(t));
}
// cidade digitada ("Tubarão SC", "Tubarão - SC", "Tubarão, Santa Catarina") → "tubarao"
const cidadeBase = (c) => semAcento(String(c).split(/[,\-–]/)[0].replace(/\s+(sc|rs|pr|sp|rj|mg|es|go|ms|mt|ba|pe|ce)$/i, ''));

const CAMPOS = ['id', 'displayName', 'formattedAddress', 'addressComponents', 'nationalPhoneNumber', 'internationalPhoneNumber', 'rating', 'userRatingCount', 'websiteUri', 'googleMapsUri', 'businessStatus', 'types']
  .map((c) => 'places.' + c).join(',') + ',nextPageToken';

async function buscar(texto, maxPaginas = 3) {
  const out = []; let token;
  for (let i = 0; i < maxPaginas; i++) {
    const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': env('GOOGLE_PLACES_KEY'), 'X-Goog-FieldMask': CAMPOS },
      body: JSON.stringify({ textQuery: texto, languageCode: 'pt-BR', regionCode: 'BR', pageSize: 20, ...(token ? { pageToken: token } : {}) }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error('Google: ' + (d?.error?.message || r.status));
    out.push(...(d.places || []));
    token = d.nextPageToken; if (!token) break;
  }
  return out;
}

function pontuar(p, seg) {
  const nome = semAcento(p.displayName?.text);
  const tel = soDig(p.nationalPhoneNumber);
  const celular = /^\d{2}9\d{8}$/.test(tel.replace(/^0/, ''));
  let s = 20; const m = [];
  if (seg === 'copos') {
    if (/milk ?shake|suco|smoothie|cafe|cafeteria/.test(nome)) { s += 25; m.push('bebidas no copo (shake/suco/café)'); }
    if (/burg|hamburg|lanch|dog|xis|food/.test(nome)) { s += 15; m.push('lanches/delivery'); }
    if (/pizz/.test(nome)) { s += 10; m.push('pizzaria'); }
    if ((p.types || []).some((t) => ['meal_takeaway', 'meal_delivery', 'fast_food_restaurant'].includes(t))) { s += 10; m.push('faz delivery/retirada'); }
  } else {
    if (/self|kilo|quilo|buffet/.test(nome)) { s += 30; m.push('self-service'); }
    if (/acai/.test(nome)) { s += 10; m.push('açaí'); }
    if (/sorvet|gelat|gelad/.test(nome)) { s += 10; m.push('sorvete'); }
  }
  const n = p.userRatingCount || 0;
  if (n >= 300) { s += 20; m.push(`${n} avaliações (movimentada)`); } else if (n >= 80) { s += 12; m.push(`${n} avaliações`); } else if (n >= 20) s += 5;
  if (celular) { s += 15; m.push('celular (provável WhatsApp)'); }
  if (p.websiteUri) { s += 5; m.push(/instagram/.test(p.websiteUri) ? 'tem Instagram' : 'tem site'); }
  if (!tel) { s -= 40; m.push('sem telefone'); }
  return { score: Math.max(0, Math.min(100, s)), motivo: m.join(' · '), celular };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ mensagem: 'Use POST.' });
  try {
    if (!env('GOOGLE_PLACES_KEY')) throw new Error('Falta a chave GOOGLE_PLACES_KEY na Vercel.');
    const { cidade = '', termos = [], segmento = 'sorvete' } = req.body || {};
    const seg = SEG[segmento] ? segmento : 'sorvete';
    if (!cidade.trim() || !termos.length) throw new Error('Informe a cidade e pelo menos um tipo de loja.');

    // quem já é cliente ou já está no CRM (compara pelos 8 últimos dígitos do telefone)
    const [peds, leads, jaTem] = await Promise.all([
      sb('/pedidos?select=telefone', { headers: { Prefer: '' } }),
      sb('/crm_leads?select=telefone', { headers: { Prefer: '' } }),
      sb('/crm_prospects?select=place_id', { headers: { Prefer: '' } }),
    ]);
    const conhecidos = new Set([...(peds || []), ...(leads || [])].map((x) => soDig(x.telefone).slice(-8)).filter((x) => x.length === 8));
    const existentes = new Set((jaTem || []).map((x) => x.place_id));

    const vistos = new Map();
    const alvo = cidadeBase(cidade);
    let descartados = 0, foraCidade = 0;

    // limpa da lista o que entrou antes e não é sorveteria/açaí (só os ainda não trabalhados)
    const antigos = (await sb("/crm_prospects?select=place_id,nome,tipos,segmento&status=eq.novo", { headers: { Prefer: '' } })) || [];
    const lixo = antigos.filter((x) => !relevante(x, x.segmento || 'sorvete')).map((x) => x.place_id);
    for (let i = 0; i < lixo.length; i += 50) {
      const ids = lixo.slice(i, i + 50).map((x) => `"${x}"`).join(',');
      await sb(`/crm_prospects?place_id=in.(${encodeURIComponent(ids)})`, { method: 'DELETE' });
    }
    lixo.forEach((id) => existentes.delete(id));
    for (const termo of termos.slice(0, 8)) {
      for (const p of await buscar(`${termo} em ${cidade}, Brasil`)) {
        if (!p.id || vistos.has(p.id) || p.businessStatus === 'CLOSED_PERMANENTLY') continue;
        if (!relevante(p, seg)) { descartados++; continue; }
        const cid = semAcento((p.addressComponents || []).find((c) => c.types?.includes('administrative_area_level_2'))?.longText);
        if (alvo && cid && cid !== alvo) { foraCidade++; continue; }
        vistos.set(p.id, { p, termo });
      }
    }

    let novos = 0, clientes = 0, repetidos = 0;
    const linhas = [];
    for (const { p, termo } of vistos.values()) {
      const tel = soDig(p.nationalPhoneNumber).replace(/^0/, '');
      if (tel && conhecidos.has(tel.slice(-8))) { clientes++; continue; }
      if (existentes.has(p.id)) { repetidos++; continue; }
      const comp = p.addressComponents || [];
      const cid = comp.find((c) => c.types?.includes('administrative_area_level_2'))?.longText || '';
      const uf = comp.find((c) => c.types?.includes('administrative_area_level_1'))?.shortText || '';
      const { score, motivo, celular } = pontuar(p, seg);
      linhas.push({
        place_id: p.id, nome: p.displayName?.text || '', telefone: p.nationalPhoneNumber || '', telefone_intl: soDig(p.internationalPhoneNumber),
        celular, endereco: p.formattedAddress || '', cidade: cid, uf, nota: p.rating || null, avaliacoes: p.userRatingCount || 0,
        site: p.websiteUri || '', maps_url: p.googleMapsUri || '', tipos: (p.types || []).slice(0, 5).join(','),
        busca: `${termo} · ${cidade}`, score, motivo, status: 'novo', segmento: seg,
      });
      novos++;
    }
    if (linhas.length) await sb('/crm_prospects?on_conflict=place_id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(linhas) });
    return res.status(200).json({ encontrados: vistos.size, novos, clientes, repetidos, descartados, foraCidade, limpos: lixo.length });
  } catch (e) {
    return res.status(500).json({ mensagem: e.message });
  }
}
