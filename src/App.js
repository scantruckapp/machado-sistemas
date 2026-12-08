import { useState, useEffect, useRef } from "react";

const USUARIOS = {
  felipe: { senha: "felipe123", nome: "Felipe", role: "admin" },
  yasmin: { senha: "yasmin123", nome: "Yasmin", role: "vendedora" },
};

// ── tam:7 = Automação Avulso (R$800) ─────────────────────────────────────────
const PRECOS_KIT = { 1: 1350, 2: 1850, 3: 2350, 4: 2650, 5: 2950, 6: 3250, 7: 800 };

const KIT_LABEL = (n) => n === 7 ? "Automação Avulso" : `Kit ${n} baldinhos`;
const KIT_LABEL_SEL = (n) => n === 7 ? `Automação Avulso — R$ 800,00` : `Kit ${n} — ${fmt(PRECOS_KIT[n])}`;

// ── COPOS E POTES (preço digitado em cada pedido) ───────────────────────────
const PRODUTOS_COPOS = [
  {v:"bb-copo-120", l:"Copo Box.Be 120 ml", forn:"Box.Be"},
  {v:"bb-copo-180", l:"Copo Box.Be 180 ml", forn:"Box.Be"},
  {v:"bb-copo-280", l:"Copo Box.Be 280 ml", forn:"Box.Be"},
  {v:"bb-copo-330", l:"Copo Box.Be 330 ml", forn:"Box.Be"},
  {v:"bb-copo-440", l:"Copo Box.Be 440 ml", forn:"Box.Be"},
  {v:"bb-copo-550", l:"Copo Box.Be 550 ml", forn:"Box.Be"},
  {v:"bb-pote-290", l:"Pote Box.Be 290 ml", forn:"Box.Be"},
  {v:"bb-pote-500", l:"Pote Box.Be 500 ml", forn:"Box.Be"},
  {v:"pr-pote-250", l:"Pote Prática 250 ml", forn:"Prática"},
  {v:"pr-pote-360", l:"Pote Prática 360 ml", forn:"Prática"},
];
const PAPEIS = [{v:"branco",l:"Branco"},{v:"kraft",l:"Kraft"}];
const TAMPAS = [{v:"nenhuma",l:"Sem tampa"},{v:"ps",l:"Tampa PS"},{v:"bagaco",l:"Tampa bagaço de cana"},{v:"plastica",l:"Tampa plástica"},{v:"personalizada",l:"Tampa personalizada"}];
const MIN_COPOS = 2000;
const novoCopo = () => ({cat:"copo", prod:"bb-copo-280", papel:"branco", perso:true, tampa:"nenhuma", qtd:MIN_COPOS, preco:""});
const ehCopos = (p) => (p?.kits||[]).some(k=>k.cat==="copo");
const nomeProd = (v) => (PRODUTOS_COPOS.find(x=>x.v===v)||{}).l || v;
const valorItem = (k) => k.cat==="copo" ? (Number(k.preco)||0)*(Number(k.qtd)||0) : (PRECOS_KIT[k.tam]||0)*(k.qtd||1);
const labelItem = (k) => k.cat==="copo"
  ? `${nomeProd(k.prod)}${k.prod?.startsWith("bb-")?" "+((PAPEIS.find(x=>x.v===k.papel)||{}).l||""):""}${k.perso?" personalizado":" sem personalização"}`
  : KIT_LABEL(k.tam);
const detalheItem = (k) => k.cat==="copo"
  ? `${(Number(k.qtd)||0).toLocaleString("pt-BR")} un × ${fmt(k.preco||0).replace("R$ ","R$ ")}${k.tampa&&k.tampa!=="nenhuma"?" · "+(TAMPAS.find(x=>x.v===k.tampa)||{}).l:""}`
  : `${k.volt} · x${k.qtd}`;
const resumoItens = (p) => (p.kits||[]).map(k=>k.cat==="copo"
  ? `${nomeProd(k.prod)} (${(Number(k.qtd)||0).toLocaleString("pt-BR")} un)`
  : (k.tam===7?"Automação Avulso":`Kit ${k.tam} (${k.volt})`)).join(", ");

// ── RECOMPRA DE COPOS ───────────────────────────────────────────────────────
// Calibrado com as lojas The Best: Farroupilha fatura ~R$170 mil, ticket R$30 (~5.700 vendas)
// e usa ~8.000 copos/mês → ~1,4 copo por venda (família pesa junto numa venda só).
// Novo Hamburgo / Capivari (lojas menores): ~3.000–4.000 copos/mês.
const COPOS_POR_VENDA = 1.4;
const PORTES = [
  {v:"",  l:"— não sei —", mes:0},
  {v:"pequena", l:"Pequena (~1.500 copos/mês)", mes:1500},
  {v:"media",   l:"Média (~3.500 copos/mês)", mes:3500},
  {v:"grande",  l:"Grande (~8.000 copos/mês)", mes:8000},
];
const DIAS_REPOSICAO = 21 + 7 + 5; // produção (15 dias úteis ≈ 21 corridos) + transporte + margem
const addDias = (iso, n) => { const d = new Date(iso+"T12:00:00"); d.setDate(d.getDate()+Math.round(n)); return d.toISOString().split("T")[0]; };
const difDias = (a, b) => Math.round((new Date(a+"T12:00:00") - new Date(b+"T12:00:00"))/864e5);
// Consumo informado (ordem de confiança): copos/dia → faturamento → porte da loja
const consumoInformado = (r) => {
  if(!r) return {mes:0, fonte:""};
  if(Number(r.dia)>0) return {mes:Number(r.dia)*30, fonte:"informado (copos/dia)"};
  if(Number(r.consumo)>0) return {mes:Number(r.consumo), fonte:"informado"};
  if(Number(r.fat)>0) return {mes:Number(r.fat)/(Number(r.ticket)||30)*COPOS_POR_VENDA, fonte:"pelo faturamento"};
  const pt = PORTES.find(x=>x.v===r.porte&&x.mes);
  if(pt) return {mes:pt.mes, fonte:"pelo porte da loja"};
  return {mes:0, fonte:""};
};
const consumoMes = (r) => consumoInformado(r).mes;
const chaveCliente = (p) => String(p.telefone||"").replace(/\D/g,"").slice(-8) || (p.cliente||"").trim().toLowerCase();
const qtdCopos = (p) => (p.kits||[]).filter(k=>k.cat==="copo").reduce((t,k)=>t+(Number(k.qtd)||0),0);
// Consumo REAL: copos comprados antes do último pedido ÷ dias entre o 1º e o último pedido
const consumoReal = (p, todos) => {
  if(!todos) return 0;
  const k = chaveCliente(p);
  const hist = todos.filter(x=>ehCopos(x)&&chaveCliente(x)===k&&(x.dataPedido||"")<=(p.dataPedido||"")).sort((a,b)=>(a.dataPedido||"").localeCompare(b.dataPedido||""));
  if(hist.length<2) return 0;
  const ult = hist.slice(-4);                          // últimos 4 pedidos
  const dias = difDias(ult[ult.length-1].dataPedido, ult[0].dataPedido);
  if(dias<10) return 0;
  const qtd = ult.slice(0,-1).reduce((t,x)=>t+qtdCopos(x),0);
  return qtd/dias*30;
};
const dataEntrega = (p) => {
  const ent = (p.rastreioEventos||[]).slice().reverse().find(e=>/entregue/i.test(e.descricao||"")&&!/n[aã]o/i.test(e.descricao||""));
  if(ent&&ent.data) return String(ent.data).slice(0,10);
  return addDias(p.dataEnvio||p.dataPedido||hoje(), 5);
};
const recompraInfo = (p, todos) => {
  if(!ehCopos(p)) return null;
  const r = (p.kits||[])[0]?.recompra || {};
  const qtd = qtdCopos(p);
  const real = consumoReal(p, todos);
  const inf = consumoInformado(r);
  const mes = real>0 ? real : inf.mes;
  const fonte = real>0 ? "real (histórico de compras)" : inf.fonte;
  const dias = mes>0 ? qtd/(mes/30) : 30;              // sem nada informado: 30 dias
  const entrega = dataEntrega(p);
  const acaba = addDias(entrega, dias);
  const agir = addDias(acaba, -DIAS_REPOSICAO);
  const falta = difDias(agir, hoje());
  const nivel = r.contatado ? "ok" : falta<=0 ? "urgente" : falta<=7 ? "semana" : "ok";
  return {qtd, mes, fonte, real:real>0, dias:Math.round(dias), entrega, acaba, agir, falta, nivel, contatado:r.contatado||"", estimado:!(mes>0)};
};
const msgRecompra = (p, info) => `Oi, ${(p.cliente||"").split(" ")[0]}! Tudo bem? 😊\n\nPelas nossas contas, os copos/potes do seu último pedido devem durar até ${fmtD(info.acaba)}.\n\nComo a produção leva 15 dias úteis, já podemos programar o próximo lote para não faltar nada aí na loja. Quer que eu repita o mesmo pedido?`;

const STATUS_FIN = {
  pendente: { label: "Pendente", cor: "#EF4444" },
  parcial: { label: "Parcial", cor: "#F59E0B" },
  quitado: { label: "Quitado", cor: "#10B981" },
};

const STATUS_ENV = {
  aguardando: { label: "Aguardando envio", cor: "#6B7280" },
  enviado: { label: "Enviado", cor: "#3B82F6" },
  entregue: { label: "Entregue", cor: "#10B981" },
};

// ── SUPABASE CONFIG ───────────────────────────────────────────────────────────
const SUPABASE_URL = "https://vxkqmrsdpjtoduezqocl.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ4a3FtcnNkcGp0b2R1ZXpxb2NsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODU3NTI5MjksImV4cCI6MjEwMTMyODkyOX0.1ni6hBFqJme1mspQ2pY0aBb-vZc_frv4NXkO3Xzvkrk";

const sbFetch = async (path, opts={}) => {
  const r = await fetch(`${SUPABASE_URL}/rest/v1${path}`, {
    ...opts,
    headers: {
      "apikey": SUPABASE_KEY,
      "Authorization": `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json",
      "Prefer": "return=representation",
      ...(opts.headers||{}),
    },
  });
  if(!r.ok) { const e = await r.text(); throw new Error(e); }
  const txt = await r.text();
  return txt ? JSON.parse(txt) : [];
};

const carregarDados = async () => {
  try {
    const rows = await sbFetch("/pedidos?order=criado_em.desc");
    return rows.map(r => ({
      id: r.id,
      cliente: r.cliente,
      telefone: r.telefone,
      dataPedido: r.data_pedido,
      dataEnvio: r.data_envio,
      kits: r.kits || [],
      desconto: r.desconto,
      subtotal: r.subtotal,
      descVal: r.desc_val,
      totalFinal: r.total_final,
      obs: r.obs,
      vendedor: r.vendedor,
      entradas: r.entradas || [],
      statusEnvio: r.status_envio,
      rastreio: r.rastreio,
      rastreioEventos: r.rastreio_eventos || [],
      rastreioEtapa: r.rastreio_etapa || "",
      rastreioAtualizado: r.rastreio_atualizado || "",
      frete: r.frete,
      criadoEm: r.criado_em,
      clienteRazao: r.cliente_razao,
      clienteCnpj: r.cliente_cnpj,
      clienteEmail: r.cliente_email,
      clienteCep: r.cliente_cep,
      clienteLogradouro: r.cliente_logradouro,
      clienteNumero: r.cliente_numero,
      clienteBairro: r.cliente_bairro,
      clienteCidade: r.cliente_cidade,
      clienteUf: r.cliente_uf,
      clienteIe: r.cliente_ie,
      formaPgto: r.forma_pgto,
      statusNfe: r.status_nfe,
      linkNfe: r.link_nfe,
      nfeRef: r.nfe_ref,
      fretePago: r.frete_pago||false,
    }));
  } catch(e) {
    console.error("Erro ao carregar:", e);
    const b = localStorage.getItem("pedidos_ms");
    return b ? JSON.parse(b) : [];
  }
};

const salvarPedido = async (p) => {
  const row = {
    id: p.id,
    cliente: p.cliente,
    telefone: p.telefone,
    data_pedido: p.dataPedido,
    data_envio: p.dataEnvio,
    kits: p.kits,
    desconto: p.desconto,
    subtotal: p.subtotal,
    desc_val: p.descVal,
    total_final: p.totalFinal,
    obs: p.obs,
    vendedor: p.vendedor,
    entradas: p.entradas,
    status_envio: p.statusEnvio,
    rastreio: p.rastreio,
    frete: p.frete,
    criado_em: p.criadoEm,
    cliente_razao: p.clienteRazao||null,
    cliente_cnpj: p.clienteCnpj||null,
    cliente_email: p.clienteEmail||null,
    cliente_cep: p.clienteCep||null,
    cliente_logradouro: p.clienteLogradouro||null,
    cliente_numero: p.clienteNumero||null,
    cliente_bairro: p.clienteBairro||null,
    cliente_cidade: p.clienteCidade||null,
    cliente_uf: p.clienteUf||null,
    cliente_ie: p.clienteIe||null,
    forma_pgto: p.formaPgto||null,
    status_nfe: p.statusNfe||null,
    link_nfe: p.linkNfe||null,
    nfe_ref: p.nfeRef||null,
    frete_pago: p.fretePago||false,
  };
  // Código de rastreio trocado: limpa o histórico do código antigo
  if (p._novoRastreio) Object.assign(row, { rastreio_eventos: [], rastreio_etapa: null, rastreio_avisado: null, rastreio_etapa_avisada: null });
  const patchResp = await fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=eq.${p.id}`, {
    method: "PATCH",
    headers: {
      "apikey": SUPABASE_KEY,
      "Authorization": `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json",
      "Prefer": "return=representation",
    },
    body: JSON.stringify(row),
  });
  const patchTxt = await patchResp.text();
  const patchData = patchTxt ? JSON.parse(patchTxt) : [];
  if (!patchResp.ok || (Array.isArray(patchData) && patchData.length === 0)) {
    const postResp = await fetch(`${SUPABASE_URL}/rest/v1/pedidos`, {
      method: "POST",
      headers: {
        "apikey": SUPABASE_KEY,
        "Authorization": `Bearer ${SUPABASE_KEY}`,
        "Content-Type": "application/json",
        "Prefer": "return=representation",
      },
      body: JSON.stringify(row),
    });
    if (!postResp.ok) {
      const postErr = await postResp.text();
      throw new Error(`INSERT falhou: ${postErr}`);
    }
  }
};

const salvarDados = async (pedidos) => {
  localStorage.setItem("pedidos_ms", JSON.stringify(pedidos));
  for (const p of pedidos) {
    try {
      await salvarPedido(p);
    } catch(e) {
      console.error("Erro ao salvar pedido", p.id, e);
    }
  }
};

const fmt = (v) => `R$ ${Number(v||0).toLocaleString("pt-BR",{minimumFractionDigits:2})}`;
const fmtD = (d) => d ? new Date(d+"T00:00:00").toLocaleDateString("pt-BR") : "—";
const hoje = () => new Date().toISOString().split("T")[0];
const uid = () => Date.now().toString(36)+Math.random().toString(36).slice(2);

const dias15Uteis = (inicio) => {
  const d = new Date(inicio+"T00:00:00");
  let u = 0;
  while (u < 15) { d.setDate(d.getDate()+1); if(d.getDay()!==0&&d.getDay()!==6) u++; }
  return d.toISOString().split("T")[0];
};

const diasUteis = (inicio, n) => {
  const d = new Date(inicio+"T00:00:00");
  let u = 0;
  while (u < n) { d.setDate(d.getDate()+1); if(d.getDay()!==0&&d.getDay()!==6) u++; }
  return d.toISOString().split("T")[0];
};

const calcKit = (kits, desc) => {
  const sub = kits.reduce((s,k)=>s+valorItem(k),0);
  const dv = sub*((desc||0)/100);
  return {sub, dv, total: sub-dv};
};

const sfin = (p) => {
  const pago = (p.entradas||[]).reduce((s,e)=>s+(e.valor||0),0);
  if(pago<=0) return "pendente";
  if(pago>=p.totalFinal) return "quitado";
  return "parcial";
};

// ESTILOS BASE
// Paleta igual ao site (machadosistemas.com.br)
const S = {
  bg: "#0A1640", card: "#12245E", card2: "#0D1B4F",
  verde: "#1F6BFF",            // cor principal (azul da marca) — nome mantido por compatibilidade
  ciano: "#3FD0FF", rosa: "#FF2E93", laranja: "#FF8A00",
  grad: "linear-gradient(90deg,#1F6BFF,#3FD0FF)",
  txt: "#EEF3FF", sub: "#A9B7DA", dim: "#7C8BB8",
  borda: "#22367A",
};

const Card = ({children, style={}}) => (
  <div style={{background:"linear-gradient(180deg,#14296A,#10225A)", border:"1px solid "+S.borda, borderRadius:16, padding:18, marginBottom:14, ...style}}>{children}</div>
);

const Badge = ({label, cor}) => (
  <span style={{background:cor+"22",color:cor,padding:"4px 10px",borderRadius:20,fontSize:12,fontWeight:700}}>{label}</span>
);

const Btn = ({children, onClick, v="primary", sz="md", full=false, disabled=false}) => {
  const cores = {
    primary:{bg:S.grad,color:"#fff"},
    secondary:{bg:"#1B3277",color:S.txt},
    danger:{bg:"#EF444422",color:"#EF4444"},
    ghost:{bg:"transparent",color:S.sub},
  };
  const sizes = {sm:{p:"7px 14px",fs:13}, md:{p:"11px 22px",fs:14}, lg:{p:"15px 0",fs:16}};
  return (
    <button onClick={onClick} disabled={disabled} style={{
      background:cores[v].bg, color:cores[v].color,
      padding:sizes[sz].p, fontSize:sizes[sz].fs,
      border:"none", borderRadius:12, fontWeight:700,
      cursor:disabled?"not-allowed":"pointer",
      opacity:disabled?0.5:1, width:full?"100%":"auto",
    }}>{children}</button>
  );
};

const Campo = ({label, value, onChange, type="text", placeholder=""}) => (
  <div style={{marginBottom:13}}>
    {label && <div style={{fontSize:12,color:S.sub,marginBottom:5,fontWeight:600,textTransform:"uppercase",letterSpacing:0.5}}>{label}</div>}
    <input type={type} value={value||""} onChange={e=>onChange(e.target.value)} placeholder={placeholder}
      style={{width:"100%",background:S.card2,border:"1px solid "+S.borda,borderRadius:10,padding:"11px 14px",color:S.txt,fontSize:14,boxSizing:"border-box",outline:"none"}}/>
  </div>
);


// ── Telefone com máscara por país ──
const PAISES = [
  {c:"55",  f:"🇧🇷", n:"Brasil",   min:10, max:11, ex:"(48) 99966-8902"},
  {c:"595", f:"🇵🇾", n:"Paraguai", min:9,  max:9,  ex:"981 123 456"},
  {c:"351", f:"🇵🇹", n:"Portugal", min:9,  max:9,  ex:"912 345 678"},
  {c:"54",  f:"🇦🇷", n:"Argentina",min:10, max:11, ex:"9 11 2345-6789"},
  {c:"598", f:"🇺🇾", n:"Uruguai",  min:8,  max:8,  ex:"94 123 456"},
  {c:"1",   f:"🇺🇸", n:"EUA",      min:10, max:10, ex:"(305) 123-4567"},
  {c:"",    f:"🌐", n:"Outro",     min:6,  max:15, ex:"código do país + número"},
];
const mascaraNum = (c, d) => {
  if(c==="55"){ d=d.slice(0,11);
    if(d.length<=2) return d.length?"("+d:"";
    const ddd=d.slice(0,2), r=d.slice(2);
    if(r.length<=4) return `(${ddd}) ${r}`;
    const corte = d.length===11?5:4;
    return `(${ddd}) ${r.slice(0,corte)}${r.length>corte?"-"+r.slice(corte):""}`; }
  if(c==="1"){ d=d.slice(0,10);
    if(d.length<=3) return d; if(d.length<=6) return `(${d.slice(0,3)}) ${d.slice(3)}`;
    return `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}`; }
  return d.slice(0,15).replace(/(\d{3})(?=\d)/g,"$1 ");
};
// "+595 981 123 456" → {c:"595", d:"981123456"}; número antigo sem "+" = Brasil
const lerTel = (t) => {
  t=String(t||"").trim();
  if(!t.startsWith("+")) return {c:"55", d:t.replace(/\D/g,"").replace(/^0+/,"").replace(/^55(?=\d{10,11}$)/,"")};
  const dig=t.replace(/\D/g,"");
  const p=PAISES.filter(x=>x.c).sort((a,b)=>b.c.length-a.c.length).find(x=>dig.startsWith(x.c));
  return p?{c:p.c,d:dig.slice(p.c.length)}:{c:"",d:dig};
};
const montarTel = (c,d) => c==="55" ? `+55 ${mascaraNum("55",d)}` : `+${c}${c?" ":""}${mascaraNum(c,d)}`.replace("+ ","+");
const telValido = (t) => { const {c,d}=lerTel(t); const p=PAISES.find(x=>x.c===c)||PAISES[PAISES.length-1];
  if(c==="55") return d.length===10||d.length===11; return d.length>=p.min && d.length<=p.max; };

const CampoTel = ({value, onChange}) => {
  const ini = lerTel(value);
  const [pais, setPais] = useState(PAISES.find(x=>x.c===ini.c)?ini.c:"");
  const [dig, setDig] = useState(ini.d);
  const p = PAISES.find(x=>x.c===pais) || PAISES[PAISES.length-1];
  const emit = (c,d) => onChange(d ? montarTel(c,d) : "");
  const trocaPais = (c) => { setPais(c); emit(c,dig); };
  const trocaNum = (v) => { let d=v.replace(/\D/g,"");
    if(pais===""){ d=d.slice(0,15); setDig(d); onChange(d?"+"+d:""); return; }
    d=d.slice(0,p.max); setDig(d); emit(pais,d); };
  const ok = dig && (pais==="" ? dig.length>=8 : dig.length>=p.min);
  return (
    <div style={{marginBottom:13}}>
      <div style={{fontSize:12,color:S.sub,marginBottom:5,fontWeight:600,textTransform:"uppercase",letterSpacing:0.5}}>WhatsApp do cliente</div>
      <div style={{display:"flex",gap:8}}>
        <select value={pais} onChange={e=>trocaPais(e.target.value)}
          style={{background:S.card2,border:"1px solid "+S.borda,borderRadius:10,padding:"11px 10px",color:S.txt,fontSize:14,minWidth:150}}>
          {PAISES.map(x=><option key={x.n} value={x.c}>{x.f} {x.n}{x.c?` +${x.c}`:""}</option>)}
        </select>
        <input type="tel" inputMode="numeric" value={pais===""?dig:mascaraNum(pais,dig)} onChange={e=>trocaNum(e.target.value)}
          placeholder={"ex: "+p.ex}
          style={{flex:1,minWidth:0,background:S.card2,border:"1px solid "+(dig&&!ok?"#e0a030":S.borda),borderRadius:10,padding:"11px 14px",color:S.txt,fontSize:14,boxSizing:"border-box",outline:"none"}}/>
      </div>
      <div style={{fontSize:11,marginTop:4,color:!dig?S.dim:ok?"#2ecc71":"#e0a030"}}>
        {!dig ? (pais==="55"?"DDD + número (o 9 do celular entra automático na máscara)":"Digite o número sem o código do país")
          : ok ? "✓ Número completo — recebe os avisos de rastreio" : `Faltam dígitos (${p.n}: ${p.min}${p.max!==p.min?"–"+p.max:""} números)`}
      </div>
    </div>
  );
};

const Sel = ({label, value, onChange, opts}) => (
  <div style={{marginBottom:13}}>
    {label && <div style={{fontSize:12,color:S.sub,marginBottom:5,fontWeight:600,textTransform:"uppercase",letterSpacing:0.5}}>{label}</div>}
    <select value={value||""} onChange={e=>onChange(e.target.value)}
      style={{width:"100%",background:S.card2,border:"1px solid "+S.borda,borderRadius:10,padding:"11px 14px",color:S.txt,fontSize:14,boxSizing:"border-box"}}>
      {opts.map(o=><option key={o.v} value={o.v}>{o.l}</option>)}
    </select>
  </div>
);

// ── TELA LOGIN ────────────────────────────────────────────────────────────────
function Login({onLogin}) {
  const [usr, setUsr] = useState("");
  const [pwd, setPwd] = useState("");
  const [erro, setErro] = useState("");

  const entrar = () => {
    const u = USUARIOS[usr.trim().toLowerCase()];
    if(u && u.senha === pwd.trim()) {
      onLogin({usuario: usr.trim().toLowerCase(), ...u});
    } else {
      setErro("Usuário ou senha incorretos");
    }
  };

  return (
    <div style={{minHeight:"100vh",background:S.bg,display:"flex",alignItems:"center",justifyContent:"center",padding:24}}>
      <div style={{width:"100%",maxWidth:360}}>
        <div style={{textAlign:"center",marginBottom:36}}>
          <div style={{fontSize:52,marginBottom:8}}>🪣</div>
          <div style={{fontSize:26,fontWeight:900,color:S.verde,letterSpacing:-1}}>MACHADO SISTEMAS</div>
          <div style={{fontSize:13,color:S.dim,marginTop:4}}>Gestão de Pedidos</div>
        </div>
        <Card>
          <Campo label="Usuário" value={usr} onChange={setUsr} placeholder="felipe ou yasmin"/>
          <Campo label="Senha" value={pwd} onChange={setPwd} type="password" placeholder="••••••••"/>
          {erro && <div style={{color:"#EF4444",fontSize:13,marginBottom:12,textAlign:"center"}}>{erro}</div>}
          <Btn onClick={entrar} v="primary" sz="lg" full>Entrar</Btn>
        </Card>
        <div style={{textAlign:"center",marginTop:16,fontSize:12,color:S.dim}}>
          Usuário: <b style={{color:S.sub}}>felipe</b> ou <b style={{color:S.sub}}>yasmin</b> (minúsculo)
        </div>
      </div>
    </div>
  );
}

// ── FORM PEDIDO ───────────────────────────────────────────────────────────────
function FormPedido({usuario, pedidoInicial, onSalvar, onCancelar, tipo="baldinhos"}) {
  const ed = pedidoInicial || {};
  const copos = pedidoInicial ? ehCopos(pedidoInicial) : tipo==="copos";
  const prazoDias = 15;
  const prevEnvio = (d) => diasUteis(d, prazoDias);
  const dp = ed.dataPedido || hoje();
  const [cliente, setCliente] = useState(ed.cliente||"");
  const [tel, setTel] = useState(ed.telefone||"");
  const [dataPedido, setDataPedido] = useState(dp);
  const [dataEnvio, setDataEnvio] = useState(ed.dataEnvio||prevEnvio(dp));
  const [kits, setKits] = useState(ed.kits||(copos?[novoCopo()]:[{tam:4,qtd:1,volt:"220v"}]));
  const rc0 = (ed.kits||[])[0]?.recompra || {};
  const [rcFat, setRcFat] = useState(rc0.fat||"");
  const [rcTicket, setRcTicket] = useState(rc0.ticket||"30");
  const [rcDia, setRcDia] = useState(rc0.dia||(rc0.consumo?String(Math.round(rc0.consumo/30)):""));
  const [rcPorte, setRcPorte] = useState(rc0.porte||"");
  const [desc, setDesc] = useState(ed.desconto||0);
  const [obs, setObs] = useState(ed.obs||"");
  const [entradaValor, setEntradaValor] = useState("");
  const [clienteRazao, setClienteRazao] = useState(ed.clienteRazao||"");
  const [clienteCnpj, setClienteCnpj] = useState(ed.clienteCnpj||"");
  const [clienteEmail, setClienteEmail] = useState(ed.clienteEmail||"");
  const [clienteCep, setClienteCep] = useState(ed.clienteCep||"");
  const [clienteLogradouro, setClienteLogradouro] = useState(ed.clienteLogradouro||"");
  const [clienteNumero, setClienteNumero] = useState(ed.clienteNumero||"");
  const [clienteBairro, setClienteBairro] = useState(ed.clienteBairro||"");
  const [clienteCidade, setClienteCidade] = useState(ed.clienteCidade||"");
  const [clienteUf, setClienteUf] = useState(ed.clienteUf||"");
  const [clienteIe, setClienteIe] = useState(ed.clienteIe||"");
  const [formaPgto, setFormaPgto] = useState(ed.formaPgto||"pix");
  const [mostrarFiscal, setMostrarFiscal] = useState(false);
  const [buscandoCepForm, setBuscandoCepForm] = useState(false);

  const buscarCepForm = async (cepRaw) => {
    const cep = cepRaw.replace(/\D/g,'');
    if(cep.length !== 8) return;
    setBuscandoCepForm(true);
    try {
      const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      const d = await r.json();
      if(!d.erro) {
        setClienteLogradouro(d.logradouro||"");
        setClienteBairro(d.bairro||"");
        setClienteCidade(d.localidade||"");
        setClienteUf(d.uf||"");
      }
    } catch(e) { console.error("CEP não encontrado"); }
    setBuscandoCepForm(false);
  };

  const [txtWhatsForm, setTxtWhatsForm] = useState("");
  const [extraindoForm, setExtraindoForm] = useState(false);

  const extrairDadosWhatsForm = async () => {
    if(!txtWhatsForm.trim()) return alert("Cole o texto do WhatsApp primeiro!");
    setExtraindoForm(true);
    try {
      const resp = await fetch("/api/extrair", {
        method: "POST",
        headers: {"Content-Type":"application/json"},
        body: JSON.stringify({ texto: txtWhatsForm })
      });
      const parsed = await resp.json();
      if(parsed.erro) throw new Error(parsed.erro);
      if(parsed.razao)      setClienteRazao(parsed.razao);
      if(parsed.cnpj)       setClienteCnpj(parsed.cnpj);
      if(parsed.email)      setClienteEmail(parsed.email);
      if(parsed.cep)        setClienteCep(parsed.cep);
      if(parsed.logradouro) setClienteLogradouro(parsed.logradouro);
      if(parsed.numero)     setClienteNumero(parsed.numero);
      if(parsed.bairro)     setClienteBairro(parsed.bairro);
      if(parsed.cidade)     setClienteCidade(parsed.cidade);
      if(parsed.uf)         setClienteUf(parsed.uf);
      if(parsed.ie)         setClienteIe(parsed.ie);
      setMostrarFiscal(true);
      setTxtWhatsForm("");
    } catch(e) {
      alert("Erro ao extrair dados. Preencha manualmente.");
    }
    setExtraindoForm(false);
  };

  const [comprovante, setComprovante] = useState(null);
  const [analisando, setAnalisando] = useState(false);

  const toBase64 = (file) => new Promise((res,rej)=>{
    const r = new FileReader();
    r.onload = () => res(r.result.split(",")[1]);
    r.onerror = rej;
    r.readAsDataURL(file);
  });

  const analisarComprovante = async (file) => {
    if(!file) return;
    setAnalisando(true);
    try {
      const b64 = await toBase64(file);
      const resp = await fetch("/api/analisar",{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body: JSON.stringify({image:b64, mediaType:file.type, tipo:"pagamento"})
      });
      const parsed = await resp.json();
      if(parsed.valor) setEntradaValor(String(parsed.valor));
    } catch(e) { alert("Não consegui ler o valor. Digite manualmente."); }
    setAnalisando(false);
  };

  const addKit = () => setKits([...kits, copos?novoCopo():{tam:4,qtd:1,volt:"220v"}]);
  const remKit = (i) => setKits(kits.filter((_,x)=>x!==i));
  const updKit = (i,c,v) => setKits(kits.map((k,x)=>x===i?{...k,[c]:c==="tam"||c==="qtd"?Number(v):v}:k));
  const onDataPedido = (v) => { setDataPedido(v); setDataEnvio(prevEnvio(v)); };

  const {sub, dv, total} = calcKit(kits, desc);

  const salvar = () => {
    if(!cliente.trim()) return alert("Informe o nome do cliente!");
    if(!tel.trim()) return alert("Informe o telefone!");
    if(copos){
      if(kits.some(k=>!(Number(k.preco)>0))) return alert("Informe o preço unitário de todos os itens!");
      const abaixo = kits.filter(k=>(Number(k.qtd)||0)<MIN_COPOS);
      if(abaixo.length && !window.confirm(`Pedido mínimo é ${MIN_COPOS.toLocaleString("pt-BR")} unidades por item.\n\n${abaixo.map(k=>nomeProd(k.prod)+": "+(Number(k.qtd)||0).toLocaleString("pt-BR")+" un").join("\n")}\n\nSalvar assim mesmo?`)) return;
    }
    if(!telValido(tel) && !window.confirm("O telefone está incompleto.\n\nSem ele, o cliente NÃO recebe os avisos de rastreio no WhatsApp.\n\nSalvar assim mesmo?")) return;
    onSalvar({
      id: ed.id||uid(),
      cliente: cliente.trim(), telefone: tel.trim(),
      dataPedido, dataEnvio, desconto: Number(desc),
      kits: copos ? kits.map((k,i)=>i===0?{...k, recompra:{...rc0, fat:rcFat, ticket:rcTicket, dia:rcDia, porte:rcPorte, consumo:""}}:k) : kits,
      subtotal: sub, descVal: dv, totalFinal: total, obs,
      vendedor: ed.vendedor||usuario.nome,
      entradas: entradaValor && parseFloat(entradaValor) > 0
        ? [...(ed.entradas||[]), {id:uid(), valor:parseFloat(entradaValor), data:hoje(), tipo:"Entrada"}]
        : (ed.entradas||[]),
      statusEnvio: ed.statusEnvio||"aguardando",
      rastreio: ed.rastreio||"", frete: ed.frete||0,
      clienteRazao, clienteCnpj, clienteEmail, clienteCep,
      clienteLogradouro, clienteNumero, clienteBairro, clienteCidade,
      clienteUf, clienteIe, formaPgto,
      criadoEm: ed.criadoEm||new Date().toISOString(),
    });
  };

  return (
    <div style={{background:S.bg,minHeight:"100vh",display:"flex",flexDirection:"column"}}>
      <div style={{background:S.card,padding:"14px 18px",display:"flex",alignItems:"center",gap:12,position:"sticky",top:0,zIndex:10}}>
        <button onClick={onCancelar} style={{background:"none",border:"none",color:S.sub,fontSize:22,cursor:"pointer",padding:4}}>←</button>
        <div style={{fontSize:17,fontWeight:700,color:S.txt}}>{ed.id?"Editar Pedido":"Novo Pedido"} {copos?"· 🥤 Copos":"· 🪣 Baldinhos"}</div>
      </div>

      <div style={{flex:1,overflowY:"auto",padding:16,paddingBottom:16}}>
        <Card>
          <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>Cliente</div>
          <Campo label="Nome do cliente" value={cliente} onChange={setCliente} placeholder="Nome completo"/>
          <CampoTel value={tel} onChange={setTel}/>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
            <Campo label="Data do pedido" value={dataPedido} onChange={onDataPedido} type="date"/>
            <Campo label={`Prev. envio (${prazoDias} dias úteis)`} value={dataEnvio} onChange={setDataEnvio} type="date"/>
          </div>
        </Card>

        {copos ? (
        <Card>
          <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>Copos e potes</div>
          {kits.map((k,i)=>(
            <div key={i} style={{background:S.card2,borderRadius:12,padding:14,marginBottom:10,border:"1px solid "+S.borda}}>
              <Sel label="Produto" value={k.prod} onChange={v=>updKit(i,"prod",v)} opts={PRODUTOS_COPOS.map(x=>({v:x.v,l:x.l}))}/>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
                {k.prod.startsWith("bb-")
                  ? <Sel label="Papel" value={k.papel} onChange={v=>updKit(i,"papel",v)} opts={PAPEIS}/>
                  : <div style={{marginBottom:13}}><div style={{fontSize:12,color:S.sub,marginBottom:5,fontWeight:600,textTransform:"uppercase",letterSpacing:0.5}}>Papel</div><div style={{padding:"11px 0",fontSize:13,color:S.dim}}>Suzano 268 g (padrão)</div></div>}
                <Sel label="Personalização" value={k.perso?"sim":"nao"} onChange={v=>updKit(i,"perso",v==="sim")} opts={[{v:"sim",l:"Personalizado"},{v:"nao",l:"Sem personalização"}]}/>
              </div>
              <Sel label="Tampa" value={k.tampa} onChange={v=>updKit(i,"tampa",v)} opts={TAMPAS}/>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
                <Campo label="Quantidade (un)" value={k.qtd} onChange={v=>updKit(i,"qtd",v)} type="number" placeholder="2000"/>
                <Campo label="Preço unitário (R$)" value={k.preco} onChange={v=>updKit(i,"preco",v)} type="number" placeholder="0,00"/>
              </div>
              {(Number(k.qtd)||0)<MIN_COPOS && <div style={{fontSize:12,color:"#F59E0B",marginTop:-6,marginBottom:8}}>⚠️ Abaixo do mínimo de {MIN_COPOS.toLocaleString("pt-BR")} unidades</div>}
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <span style={{fontSize:13,color:S.sub}}>Subtotal: <b style={{color:S.verde}}>{fmt(valorItem(k))}</b></span>
                {kits.length>1&&<button onClick={()=>remKit(i)} style={{background:"#EF444422",border:"none",color:"#EF4444",borderRadius:8,padding:"5px 10px",cursor:"pointer",fontSize:13}}>✕ Remover</button>}
              </div>
            </div>
          ))}
          <Btn onClick={addKit} v="secondary" sz="sm">+ Adicionar produto</Btn>
        </Card>
        ) : null}
        {copos ? (()=>{
          const inf = consumoInformado({fat:rcFat,ticket:rcTicket,dia:rcDia,porte:rcPorte});
          const mes = inf.mes;
          const qtd = kits.reduce((t,k)=>t+(Number(k.qtd)||0),0);
          const dias = mes>0 ? Math.round(qtd/(mes/30)) : null;
          return (
          <Card>
            <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:6,textTransform:"uppercase",letterSpacing:1}}>🔔 Consumo do cliente (recompra)</div>
            <div style={{fontSize:12,color:S.dim,marginBottom:12}}>Preencha <b>o que souber</b> — vale o primeiro preenchido, nesta ordem. A partir do 2º pedido do cliente o sistema usa o <b>consumo real</b> automaticamente.</div>
            <Campo label="1) Copos por dia (pergunte ao lojista)" value={rcDia} onChange={setRcDia} type="number" placeholder="ex: 120"/>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
              <Campo label="2) Faturamento/mês (R$)" value={rcFat} onChange={setRcFat} type="number" placeholder="ex: 80000"/>
              <Campo label="Ticket médio (R$)" value={rcTicket} onChange={setRcTicket} type="number" placeholder="30"/>
            </div>
            <Sel label="3) Porte da loja" value={rcPorte} onChange={setRcPorte} opts={PORTES.map(x=>({v:x.v,l:x.l}))}/>
            <div style={{background:S.card2,borderRadius:10,padding:"10px 12px",fontSize:13,color:S.sub,border:"1px solid "+S.borda}}>
              {mes>0
                ? <>≈ <b style={{color:S.txt}}>{Math.round(mes).toLocaleString("pt-BR")} copos/mês</b> <span style={{color:S.dim}}>({inf.fonte})</span> · este pedido ({qtd.toLocaleString("pt-BR")} un) dura <b style={{color:S.verde}}>~{dias} dias</b>{dias<DIAS_REPOSICAO&&<div style={{color:"#F59E0B",marginTop:4}}>⚠️ Dura menos que o prazo de reposição ({DIAS_REPOSICAO} dias). Já ofereça o próximo lote na entrega!</div>}</>
                : <>Sem consumo informado: o sistema considera que o pedido dura <b>30 dias</b>.</>}
            </div>
          </Card>);
        })() : (
        <Card>
          <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>Kits</div>
          {kits.map((k,i)=>(
            <div key={i} style={{background:S.card2,borderRadius:12,padding:14,marginBottom:10,border:"1px solid "+S.borda}}>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 80px",gap:8,marginBottom:8}}>
                {/* ── SELECT DE KIT: agora inclui tam:7 = Automação Avulso ── */}
                <Sel label="Kit" value={k.tam} onChange={v=>updKit(i,"tam",v)}
                  opts={[1,2,3,4,5,6,7].map(n=>({v:n,l:KIT_LABEL_SEL(n)}))}/>
                <Sel label="Voltagem" value={k.volt} onChange={v=>updKit(i,"volt",v)}
                  opts={[{v:"220v",l:"220v"},{v:"110v",l:"110v"}]}/>
                <Campo label="Qtd" value={k.qtd} onChange={v=>updKit(i,"qtd",v)} type="number"/>
              </div>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <span style={{fontSize:13,color:S.sub}}>Subtotal: <b style={{color:S.verde}}>{fmt(valorItem(k))}</b></span>
                {kits.length>1&&<button onClick={()=>remKit(i)} style={{background:"#EF444422",border:"none",color:"#EF4444",borderRadius:8,padding:"5px 10px",cursor:"pointer",fontSize:13}}>✕ Remover</button>}
              </div>
            </div>
          ))}
          <Btn onClick={addKit} v="secondary" sz="sm">+ Adicionar kit</Btn>
        </Card>
        )}

        <Card>
          <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>Desconto</div>
          <Campo label="Desconto (%)" value={desc} onChange={setDesc} type="number" placeholder="0"/>
          <div style={{background:S.card2,borderRadius:12,padding:14,border:"1px solid "+S.borda}}>
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:7,fontSize:14,color:S.sub}}>
              <span>Subtotal</span><span>{fmt(sub)}</span>
            </div>
            {Number(desc)>0&&(
              <div style={{display:"flex",justifyContent:"space-between",marginBottom:7,fontSize:14,color:"#EF4444"}}>
                <span>Desconto ({desc}%)</span><span>-{fmt(dv)}</span>
              </div>
            )}
            <div style={{display:"flex",justifyContent:"space-between",fontSize:16,fontWeight:800,color:S.verde,borderTop:"1px solid "+S.borda,paddingTop:10,marginTop:4}}>
              <span>Total</span><span>{fmt(total)}</span>
            </div>
          </div>
        </Card>

        <Card>
          <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>Observações</div>
          <textarea value={obs} onChange={e=>setObs(e.target.value)} placeholder="PAC, arcos quadrados, instruções especiais..."
            style={{width:"100%",background:S.card2,border:"1px solid "+S.borda,borderRadius:10,padding:"11px 14px",color:S.txt,fontSize:14,minHeight:90,boxSizing:"border-box",outline:"none",resize:"vertical"}}/>
        </Card>

        <Card>
          <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>{ed.id?"💰 Adicionar novo pagamento":"💰 Entrada (pagamento inicial)"}</div>
          {ed.id&&<div style={{fontSize:12,color:S.dim,marginBottom:10}}>Já recebido: <b style={{color:"#10B981"}}>{fmt((ed.entradas||[]).reduce((t,e)=>t+(e.valor||0),0))}</b>. O valor digitado aqui é <b>somado</b>. Para corrigir ou apagar um pagamento já lançado, use o ✏️ ou 🗑️ na tela do pedido.</div>}
          <label style={{display:"block",background:"#1F6BFF14",border:"2px dashed "+S.verde,borderRadius:10,padding:14,textAlign:"center",cursor:"pointer",marginBottom:10}}>
            <input type="file" accept="image/*" style={{display:"none"}} onChange={e=>{
              const f=e.target.files[0];
              if(f){setComprovante(f);analisarComprovante(f);}
            }}/>
            {analisando?(
              <div style={{color:S.verde,fontSize:13}}>⏳ Lendo comprovante...</div>
            ):comprovante?(
              <div style={{color:S.verde,fontSize:13}}>✅ {comprovante.name}<br/><span style={{color:S.dim,fontSize:11}}>Toque para trocar</span></div>
            ):(
              <div style={{color:S.verde,fontSize:13}}>📷 Subir comprovante de entrada<br/><span style={{color:S.dim,fontSize:11}}>A IA lê o valor automaticamente</span></div>
            )}
          </label>
          <Campo label="Valor da entrada (R$)" value={entradaValor} onChange={setEntradaValor} type="number" placeholder="0,00"/>
          {entradaValor && parseFloat(entradaValor) > 0 && (
            <div style={{background:S.card2,borderRadius:10,padding:12,fontSize:13,color:S.dim}}>
              Saldo restante após entrada: <b style={{color:"#F59E0B"}}>{fmt((calcKit(kits,desc).total) - parseFloat(entradaValor))}</b>
            </div>
          )}
        </Card>

        <Card>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:mostrarFiscal?12:0}}>
            <div style={{fontSize:12,fontWeight:700,color:S.verde,textTransform:"uppercase",letterSpacing:1}}>🧾 Dados fiscais (NF-e)</div>
            <button onClick={()=>setMostrarFiscal(!mostrarFiscal)} style={{background:"none",border:"1px solid "+S.borda,borderRadius:8,padding:"4px 12px",color:S.sub,fontSize:12,cursor:"pointer"}}>
              {mostrarFiscal?"Ocultar":"Preencher"}
            </button>
          </div>
          {mostrarFiscal&&(
            <>
              <div style={{background:"#1F6BFF14",border:"2px dashed "+S.verde,borderRadius:12,padding:14,marginBottom:14}}>
                <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:8,textTransform:"uppercase",letterSpacing:1}}>📋 Colar dados do WhatsApp</div>
                <textarea
                  value={txtWhatsForm}
                  onChange={e=>setTxtWhatsForm(e.target.value)}
                  placeholder={"Cole aqui o texto com os dados do cliente enviado pelo WhatsApp...\nEx: Razão Social: Ama Food Ltda\nCNPJ: 66.020.703/0001-90\nEndereço: Rua dos Aimorés..."}
                  style={{width:"100%",background:S.card2,border:"1px solid "+S.borda,borderRadius:10,padding:"11px 14px",color:S.txt,fontSize:13,minHeight:90,boxSizing:"border-box",outline:"none",resize:"vertical",marginBottom:10}}
                />
                <Btn onClick={extrairDadosWhatsForm} v="primary" full disabled={extraindoForm}>
                  {extraindoForm ? "⏳ Extraindo dados..." : "✨ Preencher automaticamente"}
                </Btn>
                <div style={{fontSize:11,color:S.dim,marginTop:8,textAlign:"center"}}>A IA identifica todos os campos automaticamente</div>
              </div>
              <div style={{fontSize:12,color:S.sub,marginBottom:10,textAlign:"center"}}>— ou preencha manualmente —</div>
              <Campo label="Razão Social / Nome completo" value={clienteRazao} onChange={setClienteRazao} placeholder="Nome ou Razão Social"/>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
                <Campo label="CPF ou CNPJ (só números)" value={clienteCnpj} onChange={setClienteCnpj} placeholder="00000000000"/>
                <Campo label="IE (se tiver)" value={clienteIe} onChange={setClienteIe} placeholder="Opcional"/>
              </div>
              <Campo label="Email" value={clienteEmail} onChange={setClienteEmail} placeholder="email@cliente.com" type="email"/>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
                <div style={{marginBottom:13}}>
                  <div style={{fontSize:12,color:S.sub,marginBottom:5,fontWeight:600,textTransform:"uppercase",letterSpacing:0.5}}>CEP</div>
                  <div style={{display:"flex",gap:8}}>
                    <input value={clienteCep||""} onChange={e=>{setClienteCep(e.target.value);buscarCepForm(e.target.value);}} placeholder="00000-000"
                      style={{flex:1,background:S.card2,border:"1px solid "+S.borda,borderRadius:10,padding:"11px 14px",color:S.txt,fontSize:14,outline:"none"}}/>
                    {buscandoCepForm&&<div style={{display:"flex",alignItems:"center",color:S.verde,fontSize:13,whiteSpace:"nowrap"}}>⏳ Buscando...</div>}
                  </div>
                </div>
                <Campo label="Número" value={clienteNumero} onChange={setClienteNumero} placeholder="123"/>
              </div>
              <Campo label="Logradouro" value={clienteLogradouro} onChange={setClienteLogradouro} placeholder="Rua, Av..."/>
              <Campo label="Bairro" value={clienteBairro} onChange={setClienteBairro} placeholder="Bairro"/>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
                <Campo label="Cidade" value={clienteCidade} onChange={setClienteCidade} placeholder="Cidade"/>
                <Campo label="UF" value={clienteUf} onChange={setClienteUf} placeholder="SC"/>
              </div>
              <Sel label="Forma de pagamento" value={formaPgto} onChange={setFormaPgto}
                opts={[{v:"pix",l:"PIX"},{v:"cartao",l:"Cartão"},{v:"boleto",l:"Boleto"}]}/>
            </>
          )}
        </Card>
      </div>

      <div style={{position:"sticky",bottom:0,marginTop:"auto",background:S.card,borderTop:"1px solid "+S.borda,padding:16,display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,zIndex:100}}>
        <Btn onClick={onCancelar} v="secondary" full>Cancelar</Btn>
        <Btn onClick={salvar} v="primary" full>✓ Salvar Pedido</Btn>
      </div>
    </div>
  );
}

// ── DETALHE PEDIDO ────────────────────────────────────────────────────────────
function DetalhePedido({pedido, onVoltar, onAtualizar, onEditar, onDeletar, usuario, todos}) {
  const [novaEnt, setNovaEnt] = useState("");
  const [comprovante, setComprovante] = useState(null);
  const [analisando, setAnalisando] = useState(false);
  const [frete, setFrete] = useState(pedido.frete||"");
  const [rastreio, setRastreio] = useState(pedido.rastreio||"");
  const [statusEnv, setStatusEnv] = useState(pedido.statusEnvio||"aguardando");
  const [editEnvio, setEditEnvio] = useState(false);
  const [compFrete, setCompFrete] = useState(null);
  const [analisandoFrete, setAnalisandoFrete] = useState(false);
  const [textoRastreio, setTextoRastreio] = useState("");
  const [copiado, setCopiado] = useState(false);
  const [editFiscal, setEditFiscal] = useState(false);
  const [fRazao, setFRazao] = useState(pedido.clienteRazao||"");
  const [fCnpj, setFCnpj] = useState(pedido.clienteCnpj||"");
  const [fEmail, setFEmail] = useState(pedido.clienteEmail||"");
  const [fCep, setFCep] = useState(pedido.clienteCep||"");
  const [fLogradouro, setFLogradouro] = useState(pedido.clienteLogradouro||"");
  const [fNumero, setFNumero] = useState(pedido.clienteNumero||"");
  const [fBairro, setFBairro] = useState(pedido.clienteBairro||"");
  const [fCidade, setFCidade] = useState(pedido.clienteCidade||"");
  const [fUf, setFUf] = useState(pedido.clienteUf||"");
  const [fIe, setFIe] = useState(pedido.clienteIe||"");
  const [fPgto, setFPgto] = useState(pedido.formaPgto||"pix");
  const [salvandoFiscal, setSalvandoFiscal] = useState(false);
  const [buscandoCep, setBuscandoCep] = useState(false);

  const buscarCep = async (cepRaw) => {
    const cep = cepRaw.replace(/\D/g,'');
    if(cep.length !== 8) return;
    setBuscandoCep(true);
    try {
      const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      const d = await r.json();
      if(!d.erro) {
        setFLogradouro(d.logradouro||"");
        setFBairro(d.bairro||"");
        setFCidade(d.localidade||"");
        setFUf(d.uf||"");
      }
    } catch(e) { console.error("CEP não encontrado"); }
    setBuscandoCep(false);
  };

  const [txtWhats, setTxtWhats] = useState("");
  const [extraindo, setExtraindo] = useState(false);
  const [qtd, setQtd] = useState("1");
  const [refAtual, setRefAtual] = useState("");
  // Transporte
  const [comTransp, setComTransp] = useState(false);
  const [listaTransp, setListaTransp] = useState(lerTransportadoras);
  const [transp, setTransp] = useState({...TRANSPORTADORAS_PADRAO[0]});
  const [escolhaTransp, setEscolhaTransp] = useState(TRANSPORTADORAS_PADRAO[0].cnpj);
  const [modFrete, setModFrete] = useState("0");
  const [volQtd, setVolQtd] = useState("1");
  const [volEspecie, setVolEspecie] = useState("");
  const [volMarca, setVolMarca] = useState("");
  const [volNum, setVolNum] = useState("");
  const [pesoBruto, setPesoBruto] = useState("");
  const [pesoLiquido, setPesoLiquido] = useState("");
  const setT = (campo) => (v) => setTransp(t=>({...t,[campo]:v}));
  const escolherTransp = (cnpjEscolhido) => {
    setEscolhaTransp(cnpjEscolhido);
    if(cnpjEscolhido==="nova") setTransp({...TRANSP_VAZIA});
    else { const t = listaTransp.find(x=>x.cnpj===cnpjEscolhido); if(t) setTransp({...t}); }
  };

  const consultar = async () => {
    if(!refAtual) return;
    setEmitindo(true);
    try {
      const resp = await fetch("/api/nfe?ref="+refAtual);
      const data = await resp.json();
      setStatusNfe(data.status||"");
      if(data.caminho_danfe) setLinkNfe(data.caminho_danfe);
      if(data.status==="erro_autorizacao") alert("Recusada pela SEFAZ:\n"+(data.mensagem_sefaz||JSON.stringify(data.erros||data)));
    } catch(e){ alert("Erro: "+e.message); }
    setEmitindo(false);
  };

  const extrairDadosWhats = async () => {
    if(!txtWhats.trim()) return alert("Cole o texto do WhatsApp primeiro!");
    setExtraindo(true);
    try {
      const resp = await fetch("/api/extrair", {
        method: "POST",
        headers: {"Content-Type":"application/json"},
        body: JSON.stringify({ texto: txtWhats })
      });
      const parsed = await resp.json();
      if(parsed.erro) throw new Error(parsed.erro);
      if(parsed.razao)      setFRazao(parsed.razao);
      if(parsed.cnpj)       setFCnpj(parsed.cnpj);
      if(parsed.email)      setFEmail(parsed.email);
      if(parsed.cep)        setFCep(parsed.cep);
      if(parsed.logradouro) setFLogradouro(parsed.logradouro);
      if(parsed.numero)     setFNumero(parsed.numero);
      if(parsed.bairro)     setFBairro(parsed.bairro);
      if(parsed.cidade)     setFCidade(parsed.cidade);
      if(parsed.uf)         setFUf(parsed.uf);
      if(parsed.ie)         setFIe(parsed.ie);
      setTxtWhats("");
    } catch(e) {
      alert("Erro ao extrair dados. Preencha manualmente.");
    }
    setExtraindo(false);
  };

  const salvarFiscal = async () => {
    setSalvandoFiscal(true);
    const atualizado = {
      ...pedido,
      clienteRazao: fRazao, clienteCnpj: fCnpj, clienteEmail: fEmail,
      clienteCep: fCep, clienteLogradouro: fLogradouro, clienteNumero: fNumero,
      clienteBairro: fBairro, clienteCidade: fCidade, clienteUf: fUf,
      clienteIe: fIe, formaPgto: fPgto,
    };
    await onAtualizar(atualizado);
    setSalvandoFiscal(false);
    setEditFiscal(false);
  };

  const totalPago = (pedido.entradas||[]).reduce((s,e)=>s+(e.valor||0),0);
  const editarEntrada = (i) => {
    const e = (pedido.entradas||[])[i]; if(!e) return;
    const v = window.prompt(`Corrigir valor do pagamento (${e.tipo} · ${fmtD(e.data)}):`, String(e.valor).replace(".",","));
    if(v===null) return;
    const valor = parseFloat(String(v).replace(/\./g,"").replace(",","."));
    if(!(valor>0)) return alert("Valor inválido. Para apagar o pagamento use o 🗑️.");
    const d = window.prompt("Data do pagamento (dd/mm/aaaa):", fmtD(e.data));
    if(d===null) return;
    const m = d.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    const data = m ? `${m[3]}-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}` : e.data;
    const entradas = pedido.entradas.map((x,j)=>j===i?{...x,valor,data}:x);
    onAtualizar({...pedido, entradas});
  };
  const removerEntrada = (i) => {
    const e = (pedido.entradas||[])[i]; if(!e) return;
    if(!window.confirm(`Excluir o pagamento de ${fmt(e.valor)} (${e.tipo} · ${fmtD(e.data)})?`)) return;
    onAtualizar({...pedido, entradas: pedido.entradas.filter((_,j)=>j!==i)});
  };
  const saldo = pedido.totalFinal - totalPago;
  const sf = sfin(pedido);

  const toBase64 = (file) => new Promise((res,rej)=>{
    const r = new FileReader();
    r.onload = () => res(r.result.split(",")[1]);
    r.onerror = rej;
    r.readAsDataURL(file);
  });

  const analisarComprovante = async (file) => {
    if(!file) return;
    setAnalisando(true);
    try {
      const b64 = await toBase64(file);
      const resp = await fetch("/api/analisar",{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body: JSON.stringify({image:b64, mediaType:file.type, tipo:"pagamento"})
      });
      const parsed = await resp.json();
      if(parsed.valor) setNovaEnt(String(parsed.valor));
    } catch(e) { alert("Não consegui ler o valor. Digite manualmente."); }
    setAnalisando(false);
  };

  const addPgto = () => {
    const v = parseFloat(novaEnt);
    if(!v||v<=0) return alert("Informe um valor válido!");
    const entradas = [...(pedido.entradas||[]), {id:uid(),valor:v,data:hoje(),tipo:totalPago===0?"Entrada":"Parcela"}];
    onAtualizar({...pedido, entradas});
    setNovaEnt("");
    setComprovante(null);
  };

  const analisarCompFrete = async (file) => {
    if(!file) return;
    setAnalisandoFrete(true);
    try {
      const b64 = await toBase64(file);
      const resp = await fetch("/api/analisar",{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body: JSON.stringify({image:b64, mediaType:file.type, tipo:"frete"})
      });
      const parsed = await resp.json();
      if(parsed.rastreio) setRastreio(parsed.rastreio);
      if(parsed.valor) {
        const comMargem = (parsed.valor * 1.25).toFixed(2);
        setFrete(comMargem);
        const txt2 = `CÓDIGO DE RASTREIO\n\n${parsed.rastreio||""}\n\nVALOR ENVIO ${fmt(parseFloat(comMargem))}`;
        setTextoRastreio(txt2);
      }
    } catch(e) { alert("Não consegui ler o comprovante. Preencha manualmente."); }
    setAnalisandoFrete(false);
  };

  const salvarEnvio = async () => {
    const cod = (rastreio||"").replace(/\s/g,"").toUpperCase();
    if(cod && !/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(cod) && !window.confirm(`"${cod}" não parece um código dos Correios (ex: AA123456789BR).\n\nSalvar assim mesmo?`)) return;
    const mudou = cod !== (pedido.rastreio||"");
    const novo = {...pedido, statusEnvio:statusEnv, rastreio:cod, frete:parseFloat(frete)||0};
    if(mudou){ Object.assign(novo,{rastreioEventos:[],rastreioEtapa:"",rastreioAtualizado:"",_novoRastreio:true}); }
    setRastreio(cod);
    setEditEnvio(false);
    await onAtualizar(novo);
    if(mudou) delete novo._novoRastreio;
  };

  const copiarTexto = () => {
    navigator.clipboard.writeText(textoRastreio).then(()=>{
      setCopiado(true);
      setTimeout(()=>setCopiado(false),2000);
    });
  };

  const gerarTexto = () => {
    if(!rastreio) return alert("Informe o código de rastreio!");
    const txt = `CÓDIGO DE RASTREIO\n\n${rastreio}\n\nVALOR ENVIO ${fmt(parseFloat(frete)||0)}`;
    setTextoRastreio(txt);
  };

  useEffect(() => {
    setFRazao(pedido.clienteRazao||"");
    setFCnpj(pedido.clienteCnpj||"");
    setFEmail(pedido.clienteEmail||"");
    setFCep(pedido.clienteCep||"");
    setFLogradouro(pedido.clienteLogradouro||"");
    setFNumero(pedido.clienteNumero||"");
    setFBairro(pedido.clienteBairro||"");
    setFCidade(pedido.clienteCidade||"");
    setFUf(pedido.clienteUf||"");
    setFIe(pedido.clienteIe||"");
    setFPgto(pedido.formaPgto||"pix");
  }, [pedido.id, pedido.clienteCnpj, pedido.clienteRazao]);

  const temDadosFiscais = !!(pedido.clienteCnpj && pedido.clienteRazao);

  return (
    <div style={{background:S.bg,minHeight:"100vh",paddingBottom:40}}>
      <div style={{background:S.card,padding:"14px 18px",display:"flex",alignItems:"center",gap:12,position:"sticky",top:0,zIndex:10}}>
        <button onClick={onVoltar} style={{background:"none",border:"none",color:S.sub,fontSize:22,cursor:"pointer",padding:4}}>←</button>
        <div style={{flex:1}}>
          <div style={{fontSize:17,fontWeight:700,color:S.txt}}>{pedido.cliente}</div>
          <div style={{fontSize:12,color:S.dim}}>Tel: {pedido.telefone} · {fmtD(pedido.dataPedido)} · {pedido.vendedor}</div>
        </div>
        <button onClick={onEditar} style={{background:"#2D3748",border:"none",color:S.txt,borderRadius:10,padding:"7px 14px",fontSize:13,fontWeight:700,cursor:"pointer"}}>✏️ Editar</button>
        {usuario?.role==="admin"&&<button onClick={()=>onDeletar(pedido.id)} style={{background:"#EF444422",border:"none",color:"#EF4444",borderRadius:10,padding:"7px 14px",fontSize:13,fontWeight:700,cursor:"pointer",marginLeft:6}}>🗑️</button>}
      </div>

      <div style={{padding:16}}>
        <Card>
          <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>{ehCopos(pedido)?"🥤 Copos e potes":"Kits"}</div>
          {pedido.kits.map((k,i)=>(
            <div key={i} style={{display:"flex",justifyContent:"space-between",padding:"8px 0",borderBottom:i<pedido.kits.length-1?"1px solid "+S.borda:"none"}}>
              {/* ── LABEL CORRETO: Automação Avulso para tam:7 ── */}
              <span style={{color:S.txt,fontWeight:600}}>
                {labelItem(k)}
                <span style={{color:S.dim,fontWeight:400}}> · {detalheItem(k)}</span>
              </span>
              <span style={{color:S.verde,fontWeight:700}}>{fmt(valorItem(k))}</span>
            </div>
          ))}
          {pedido.obs&&<div style={{marginTop:14,background:"#F59E0B22",border:"2px solid #F59E0B",borderRadius:12,padding:"12px 14px",display:"flex",gap:10,alignItems:"flex-start"}}><span style={{fontSize:20}}>⚠️</span><div><div style={{fontSize:11,fontWeight:700,color:"#F59E0B",textTransform:"uppercase",letterSpacing:1,marginBottom:4}}>Observações importantes</div><div style={{fontSize:14,color:S.txt,fontWeight:600,lineHeight:1.5}}>{pedido.obs}</div></div></div>}
        </Card>

        <Card>
          <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>Financeiro</div>
          <div style={{display:"flex",justifyContent:"space-between",marginBottom:6,fontSize:14,color:S.sub}}><span>Subtotal</span><span>{fmt(pedido.subtotal)}</span></div>
          {pedido.desconto>0&&<div style={{display:"flex",justifyContent:"space-between",marginBottom:6,fontSize:14,color:"#EF4444"}}><span>Desconto ({pedido.desconto}%)</span><span>-{fmt(pedido.descVal)}</span></div>}
          <div style={{display:"flex",justifyContent:"space-between",fontSize:15,fontWeight:700,color:S.txt,borderTop:"1px solid "+S.borda,paddingTop:8,marginTop:4,marginBottom:16}}>
            <span>{ehCopos(pedido)?"Total":"Total do kit"}</span><span>{fmt(pedido.totalFinal)}</span>
          </div>

          <div style={{fontSize:13,color:S.sub,marginBottom:8,fontWeight:600}}>Pagamentos recebidos:</div>
          {(pedido.entradas||[]).length===0&&<div style={{fontSize:13,color:S.dim,fontStyle:"italic",marginBottom:12}}>Nenhum pagamento ainda</div>}
          {(pedido.entradas||[]).map((e,i)=>(
            <div key={i} style={{display:"flex",justifyContent:"space-between",fontSize:14,padding:"7px 0",borderBottom:"1px solid "+S.borda}}>
              <span style={{color:S.sub}}>{e.tipo} · {fmtD(e.data)}</span>
              <span style={{display:"flex",alignItems:"center",gap:10}}>
                <span style={{color:"#10B981",fontWeight:700}}>{fmt(e.valor)}</span>
                <button onClick={()=>editarEntrada(i)} title="Corrigir pagamento" style={{background:"none",border:"none",cursor:"pointer",fontSize:15,padding:2}}>✏️</button>
                <button onClick={()=>removerEntrada(i)} title="Excluir pagamento" style={{background:"none",border:"none",cursor:"pointer",fontSize:15,padding:2}}>🗑️</button>
              </span>
            </div>
          ))}
          {saldo<0&&<div style={{marginTop:10,background:"#F59E0B22",border:"1px solid #F59E0B",borderRadius:10,padding:"8px 12px",fontSize:13,color:"#F59E0B",fontWeight:600}}>⚠️ Pagamentos somam {fmt(-saldo)} a mais que o total. Confira se algum foi lançado em dobro e corrija no ✏️ ou 🗑️.</div>}

          <div style={{background:S.card2,borderRadius:12,padding:14,border:"1px solid "+S.borda,marginTop:14}}>
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:6,fontSize:14}}>
              <span style={{color:S.sub}}>Total pago</span>
              <span style={{color:"#10B981",fontWeight:700}}>{fmt(totalPago)}</span>
            </div>
            <div style={{display:"flex",justifyContent:"space-between",fontSize:15,fontWeight:800}}>
              <span style={{color:S.sub}}>Saldo restante</span>
              <span style={{color:saldo>0?"#F59E0B":"#10B981"}}>{fmt(saldo)}</span>
            </div>
          </div>

          <div style={{marginTop:16,background:S.card2,borderRadius:12,padding:14,border:"1px solid "+S.borda}}>
            <div style={{fontSize:13,color:S.sub,marginBottom:10,fontWeight:700}}>📎 Registrar pagamento</div>
            <label style={{display:"block",background:"#1F6BFF14",border:"2px dashed "+S.verde,borderRadius:10,padding:14,textAlign:"center",cursor:"pointer",marginBottom:10}}>
              <input type="file" accept="image/*" style={{display:"none"}} onChange={e=>{
                const f=e.target.files[0];
                if(f){setComprovante(f);analisarComprovante(f);}
              }}/>
              {analisando?(<div style={{color:S.verde,fontSize:13}}>⏳ Lendo comprovante...</div>
              ):comprovante?(<div style={{color:S.verde,fontSize:13}}>✅ {comprovante.name}<br/><span style={{color:S.dim,fontSize:11}}>Toque para trocar</span></div>
              ):(<div style={{color:S.verde,fontSize:13}}>📷 Subir comprovante de pagamento<br/><span style={{color:S.dim,fontSize:11}}>A IA lê o valor automaticamente</span></div>)}
            </label>
            <div style={{display:"flex",gap:10,marginBottom:10}}>
              <input value={novaEnt} onChange={e=>setNovaEnt(e.target.value)} type="number" placeholder="Valor recebido (R$)"
                style={{flex:1,background:S.bg,border:"1px solid "+S.borda,borderRadius:10,padding:"11px 14px",color:S.txt,fontSize:14,outline:"none"}}/>
            </div>
            <Btn onClick={addPgto} v="primary" full>✓ Confirmar pagamento</Btn>
          </div>

          <div style={{marginTop:14,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <span style={{fontSize:14,color:S.sub}}>Status financeiro:</span>
            <Badge label={STATUS_FIN[sf].label} cor={STATUS_FIN[sf].cor}/>
          </div>
        </Card>

        <Card>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
            <div style={{fontSize:12,fontWeight:700,color:S.verde,textTransform:"uppercase",letterSpacing:1}}>Envio</div>
            <Btn onClick={()=>setEditEnvio(!editEnvio)} v="ghost" sz="sm">{editEnvio?"Cancelar":"Editar"}</Btn>
          </div>
          {editEnvio?(
            <>
              <Sel label="Status" value={statusEnv} onChange={setStatusEnv}
                opts={Object.entries(STATUS_ENV).map(([v,l])=>({v,l:l.label}))}/>
              <div style={{marginBottom:13}}>
                <div style={{fontSize:12,color:S.sub,marginBottom:5,fontWeight:600,textTransform:"uppercase",letterSpacing:0.5}}>Comprovante de frete</div>
                <label style={{display:"block",background:"#1F6BFF14",border:"2px dashed "+S.verde,borderRadius:10,padding:14,textAlign:"center",cursor:"pointer"}}>
                  <input type="file" accept="image/*" style={{display:"none"}} onChange={e=>{
                    const f=e.target.files[0];
                    if(f){setCompFrete(f);analisarCompFrete(f);}
                  }}/>
                  {analisandoFrete?(<div style={{color:S.verde,fontSize:13}}>⏳ Lendo código e valor...</div>
                  ):compFrete?(<div style={{color:S.verde,fontSize:13}}>✅ {compFrete.name}<br/><span style={{color:S.dim,fontSize:11}}>Rastreio e valor preenchidos automaticamente</span></div>
                  ):(<div style={{color:S.verde,fontSize:13}}>📷 Subir comprovante dos Correios<br/><span style={{color:S.dim,fontSize:11}}>A IA lê código e valor (+25% automático)</span></div>)}
                </label>
              </div>
              <Campo label="Código de rastreio" value={rastreio} onChange={setRastreio} placeholder="AA123456789BR"/>
              <Campo label="Valor frete cobrado (R$) — já com +25%" value={frete} onChange={v=>{setFrete(v);}} type="number" placeholder="0,00"/>
              <Btn onClick={salvarEnvio} v="primary" full>Salvar envio</Btn>
            </>
          ):(
            <>
              <div style={{display:"flex",justifyContent:"space-between",marginBottom:8,fontSize:14}}><span style={{color:S.sub}}>Status</span><Badge label={STATUS_ENV[pedido.statusEnvio||"aguardando"].label} cor={STATUS_ENV[pedido.statusEnvio||"aguardando"].cor}/></div>
              {pedido.rastreio&&<div style={{display:"flex",justifyContent:"space-between",marginBottom:8,fontSize:14}}><span style={{color:S.sub}}>Rastreio</span><span style={{color:S.txt,fontWeight:600,display:"flex",alignItems:"center",gap:8}}>{pedido.rastreio}<button onClick={()=>{setRastreio(pedido.rastreio||"");setEditEnvio(true);}} title="Alterar código de rastreio" style={{background:"none",border:"none",cursor:"pointer",fontSize:14,padding:0}}>✏️</button></span></div>}
              <div style={{display:"flex",justifyContent:"space-between",marginBottom:8,fontSize:14}}><span style={{color:S.sub}}>Frete cobrado</span><span style={{color:S.txt}}>{fmt(pedido.frete||0)}</span></div>
              {pedido.dataEnvio&&<div style={{display:"flex",justifyContent:"space-between",fontSize:14}}><span style={{color:S.sub}}>Prev. envio</span><span style={{color:S.txt}}>{fmtD(pedido.dataEnvio)}</span></div>}
              {pedido.rastreio&&<RastreioTimeline key={pedido.rastreio} pedido={pedido} onAtualizar={onAtualizar}/>}
            </>
          )}
        </Card>

        {ehCopos(pedido)&&(()=>{ const i=recompraInfo(pedido, todos); const cor={urgente:"#EF4444",semana:"#F59E0B",ok:"#10B981"}[i.nivel]; return (
          <Card>
            <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>🔔 Recompra</div>
            {[["Consumo",i.estimado?"não informado (considera 30 dias)":`~${Math.round(i.mes).toLocaleString("pt-BR")} copos/mês · ${i.fonte}`],
              ["Entrega",fmtD(i.entrega)+((pedido.rastreioEventos||[]).some(e=>/entregue/i.test(e.descricao||""))?"":" (prevista)")],
              ["Deve acabar em",`${fmtD(i.acaba)} (~${i.dias} dias)`],
              ["Chamar o cliente até",fmtD(i.agir)]].map(([l,v])=>(
              <div key={l} style={{display:"flex",justifyContent:"space-between",marginBottom:8,fontSize:14,gap:10}}><span style={{color:S.sub}}>{l}</span><span style={{color:S.txt,textAlign:"right"}}>{v}</span></div>
            ))}
            <div style={{marginTop:6,padding:"8px 12px",borderRadius:10,background:cor+"22",border:"1px solid "+cor,color:cor,fontSize:13,fontWeight:700}}>
              {i.contatado?`✓ Cliente contatado em ${fmtD(i.contatado)}`:i.falta<=0?"🔴 Hora de chamar o cliente para o próximo pedido!":i.falta<=7?`🟡 Chamar em ${i.falta} dia(s)`:`🟢 Em dia — chamar em ${i.falta} dias`}
            </div>
            <div style={{fontSize:12,color:S.dim,marginTop:8}}>Para ajustar o consumo, use ✏️ Editar.</div>
          </Card>); })()}

        {(textoRastreio||(pedido.rastreio&&pedido.frete>0))&&(
          <Card>
            <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>📤 Mensagem para o cliente</div>
            <div style={{background:S.card2,borderRadius:12,padding:16,border:"1px solid "+S.borda,marginBottom:12}}>
              <pre style={{color:S.txt,fontSize:14,fontFamily:"monospace",margin:0,whiteSpace:"pre-wrap",lineHeight:1.8}}>
                {textoRastreio||`CÓDIGO DE RASTREIO\n\n${pedido.rastreio}\n\nVALOR ENVIO ${fmt(pedido.frete||0)}`}
              </pre>
            </div>
            <Btn onClick={copiarTexto} v={copiado?"secondary":"primary"} full>
              {copiado?"✅ Copiado!":"📋 Copiar mensagem"}
            </Btn>
            {!textoRastreio&&pedido.rastreio&&(
              <div style={{marginTop:8}}>
                <Btn onClick={gerarTexto} v="ghost" full>🔄 Gerar mensagem</Btn>
              </div>
            )}
          </Card>
        )}

        {(pedido.statusEnvio==="enviado"||pedido.statusEnvio==="entregue")&&(pedido.frete||0)>0&&(
          <Card style={{border:"2px solid "+(pedido.fretePago?"#10B981":"#F59E0B")}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div>
                <div style={{fontSize:12,fontWeight:700,color:pedido.fretePago?"#10B981":"#F59E0B",textTransform:"uppercase",letterSpacing:1,marginBottom:4}}>
                  🚚 Pagamento do Frete
                </div>
                <div style={{fontSize:18,fontWeight:800,color:S.txt}}>{fmt(pedido.frete||0)}</div>
                <div style={{fontSize:12,color:S.dim,marginTop:2}}>
                  {pedido.fretePago ? "✅ Frete recebido" : "⏳ Aguardando pagamento do frete"}
                </div>
              </div>
              <button onClick={()=>onAtualizar({...pedido, fretePago:!pedido.fretePago})}
                style={{
                  background:pedido.fretePago?"#10B98122":"#F59E0B22",
                  color:pedido.fretePago?"#10B981":"#F59E0B",
                  border:"2px solid "+(pedido.fretePago?"#10B981":"#F59E0B"),
                  borderRadius:12,padding:"10px 16px",fontSize:13,fontWeight:700,cursor:"pointer",
                }}>
                {pedido.fretePago?"↩ Desfazer":"✓ Confirmar"}
              </button>
            </div>
          </Card>
        )}

        <Card>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:editFiscal?16:0}}>
            <div style={{display:"flex",alignItems:"center",gap:8}}>
              <div style={{fontSize:12,fontWeight:700,color:S.verde,textTransform:"uppercase",letterSpacing:1}}>🧾 Dados Fiscais (NF-e)</div>
              {!editFiscal && (
                <span style={{
                  background: temDadosFiscais ? "#10B98122" : "#EF444422",
                  color: temDadosFiscais ? "#10B981" : "#EF4444",
                  fontSize:11, fontWeight:700, padding:"2px 8px", borderRadius:10,
                }}>
                  {temDadosFiscais ? "✓ Preenchido" : "⚠ Vazio"}
                </span>
              )}
            </div>
            <Btn onClick={()=>setEditFiscal(!editFiscal)} v="ghost" sz="sm">
              {editFiscal ? "Cancelar" : temDadosFiscais ? "Editar" : "Preencher"}
            </Btn>
          </div>

          {!editFiscal && temDadosFiscais && (
            <div style={{display:"flex",flexDirection:"column",gap:8}}>
              {[
                {l:"Razão Social", v: pedido.clienteRazao},
                {l:"CPF / CNPJ", v: pedido.clienteCnpj},
                {l:"Email", v: pedido.clienteEmail},
                {l:"Endereço", v: [pedido.clienteLogradouro, pedido.clienteNumero, pedido.clienteBairro].filter(Boolean).join(", ")},
                {l:"Cidade / UF", v: [pedido.clienteCidade, pedido.clienteUf].filter(Boolean).join(" — ")},
                {l:"CEP", v: pedido.clienteCep},
                {l:"IE", v: pedido.clienteIe || "Não informada"},
                {l:"Forma de pgto", v: pedido.formaPgto?.toUpperCase()},
              ].filter(x=>x.v).map((x,i)=>(
                <div key={i} style={{display:"flex",justifyContent:"space-between",fontSize:13,padding:"5px 0",borderBottom:"1px solid "+S.borda}}>
                  <span style={{color:S.dim}}>{x.l}</span>
                  <span style={{color:S.txt,fontWeight:500,textAlign:"right",maxWidth:"60%"}}>{x.v}</span>
                </div>
              ))}
            </div>
          )}

          {!editFiscal && !temDadosFiscais && (
            <div style={{background:"#EF444411",border:"1px dashed #EF4444",borderRadius:10,padding:14,textAlign:"center",marginTop:8}}>
              <div style={{fontSize:13,color:"#EF4444",fontWeight:600,marginBottom:4}}>Dados fiscais não preenchidos</div>
              <div style={{fontSize:12,color:S.dim}}>Clique em "Preencher" para adicionar os dados do cliente e habilitar a emissão da NF-e</div>
            </div>
          )}

          {editFiscal && (
            <>
              <div style={{background:"#1F6BFF14",border:"2px dashed "+S.verde,borderRadius:12,padding:14,marginBottom:14}}>
                <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:8,textTransform:"uppercase",letterSpacing:1}}>📋 Colar dados do WhatsApp</div>
                <textarea
                  value={txtWhats}
                  onChange={e=>setTxtWhats(e.target.value)}
                  placeholder={"Cole aqui o texto com os dados do cliente enviado pelo WhatsApp...\nEx: Razão Social: Ama Food Ltda\nCNPJ: 66.020.703/0001-90\nEndereço: Rua dos Aimorés..."}
                  style={{width:"100%",background:S.card2,border:"1px solid "+S.borda,borderRadius:10,padding:"11px 14px",color:S.txt,fontSize:13,minHeight:90,boxSizing:"border-box",outline:"none",resize:"vertical",marginBottom:10}}
                />
                <Btn onClick={extrairDadosWhats} v="primary" full disabled={extraindo}>
                  {extraindo ? "⏳ Extraindo dados..." : "✨ Preencher automaticamente"}
                </Btn>
                <div style={{fontSize:11,color:S.dim,marginTop:8,textAlign:"center"}}>A IA identifica todos os campos automaticamente</div>
              </div>
              <div style={{fontSize:12,color:S.sub,marginBottom:10,textAlign:"center"}}>— ou preencha manualmente —</div>
              <Campo label="Razão Social / Nome completo" value={fRazao} onChange={setFRazao} placeholder="Nome ou Razão Social"/>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
                <Campo label="CPF ou CNPJ (só números)" value={fCnpj} onChange={setFCnpj} placeholder="00000000000"/>
                <Campo label="IE (se tiver)" value={fIe} onChange={setFIe} placeholder="Opcional"/>
              </div>
              <Campo label="Email" value={fEmail} onChange={setFEmail} placeholder="email@cliente.com" type="email"/>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
                <div style={{marginBottom:13}}>
                  <div style={{fontSize:12,color:S.sub,marginBottom:5,fontWeight:600,textTransform:"uppercase",letterSpacing:0.5}}>CEP</div>
                  <div style={{display:"flex",gap:8}}>
                    <input value={fCep||""} onChange={e=>{setFCep(e.target.value);buscarCep(e.target.value);}} placeholder="00000-000"
                      style={{flex:1,background:S.card2,border:"1px solid "+S.borda,borderRadius:10,padding:"11px 14px",color:S.txt,fontSize:14,outline:"none"}}/>
                    {buscandoCep&&<div style={{display:"flex",alignItems:"center",color:S.verde,fontSize:13,whiteSpace:"nowrap"}}>⏳ Buscando...</div>}
                  </div>
                </div>
                <Campo label="Número" value={fNumero} onChange={setFNumero} placeholder="123"/>
              </div>
              <Campo label="Logradouro" value={fLogradouro} onChange={setFLogradouro} placeholder="Rua, Av..."/>
              <Campo label="Bairro" value={fBairro} onChange={setFBairro} placeholder="Bairro"/>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
                <Campo label="Cidade" value={fCidade} onChange={setFCidade} placeholder="Cidade"/>
                <Campo label="UF" value={fUf} onChange={setFUf} placeholder="SC"/>
              </div>
              <Sel label="Forma de pagamento" value={fPgto} onChange={setFPgto}
                opts={[{v:"pix",l:"PIX"},{v:"cartao",l:"Cartão"},{v:"boleto",l:"Boleto"}]}/>
              <Btn onClick={salvarFiscal} v="primary" full disabled={salvandoFiscal}>
                {salvandoFiscal ? "⏳ Salvando..." : "✓ Salvar Dados Fiscais"}
              </Btn>
            </>
          )}
        </Card>
      </div>
      <NfeEmissor pedido={pedido} onAtualizar={onAtualizar}/>
    </div>
  );
}

// ── HELPERS PRAZO ────────────────────────────────────────────────────────────
const diasRestantes = (dataEnvio) => {
  if(!dataEnvio) return null;
  const hoje2 = new Date(); hoje2.setHours(0,0,0,0);
  const env = new Date(dataEnvio+"T00:00:00"); env.setHours(0,0,0,0);
  return Math.ceil((env-hoje2)/(1000*60*60*24));
};

const corPrazo = (dias) => {
  if(dias === null) return S.dim;
  if(dias <= 1) return "#EF4444";
  if(dias <= 5) return "#F59E0B";
  return "#10B981";
};

const labelPrazo = (dias) => {
  if(dias === null) return "";
  if(dias < 0) return `${Math.abs(dias)}d atrasado`;
  if(dias === 0) return "Enviar hoje!";
  if(dias === 1) return "Enviar amanhã!";
  return `${dias}d para envio`;
};

// ── EMISSOR NF-e ──────────────────────────────────────────────────────────────
function NfeEmissor({pedido, onAtualizar}) {
  const [emitindo, setEmitindo] = useState(false);
  const [statusNfe, setStatusNfe] = useState(pedido.statusNfe||"");
  const [linkNfe, setLinkNfe] = useState(pedido.linkNfe||"");
  const [nfeRef, setNfeRef] = useState(pedido.nfeRef||"");

  const emitirNfe = async () => {
    if(!pedido.clienteCnpj) return alert("Preencha os dados fiscais do cliente primeiro!");
    if(!window.confirm("Confirma emissão da NF-e?")) return;
    setEmitindo(true);
    try {
      const resp = await fetch("/api/nfe",{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({pedido:{
          id:pedido.id, kits:pedido.kits, totalFinal:pedido.totalFinal,
          clienteRazao:pedido.clienteRazao,
          clienteCnpj:pedido.clienteCnpj.replace(/\D/g,""),
          clienteEmail:pedido.clienteEmail, clienteCep:pedido.clienteCep,
          clienteLogradouro:pedido.clienteLogradouro, clienteNumero:pedido.clienteNumero,
          clienteBairro:pedido.clienteBairro, clienteCidade:pedido.clienteCidade,
          clienteUf:pedido.clienteUf||"SC", clienteIe:pedido.clienteIe,
          formaPgto:pedido.formaPgto||"pix",
        }})
      });
      const data = await resp.json();
      if(resp.status===200||resp.status===201||resp.status===202) {
        setStatusNfe(data.status||"emitida");
        if(data.caminho_danfe) setLinkNfe(data.caminho_danfe);
        if(data.ref) setNfeRef(data.ref);
        onAtualizar({...pedido,statusNfe:data.status,linkNfe:data.caminho_danfe||"",nfeRef:data.ref||pedido.nfeRef||""});
        const msgStatus = data.status === "processando_autorizacao" ? "✅ NF-e enviada à SEFAZ!\n\nAguarde alguns segundos e clique em 🔄 para consultar o status." : "✅ NF-e enviada! Status: "+(data.status||"processando");
        alert(msgStatus);
      } else {
        const detErros = data.erros && data.erros.length > 0 ? "\n\nDetalhes:\n" + data.erros.map(e => "• " + (e.codigo||"") + ": " + (e.mensagem||JSON.stringify(e))).join("\n") : "";
        alert("Erro: "+(data.mensagem||data.erro||JSON.stringify(data))+detErros);
      }
    } catch(e){ alert("Erro: "+e.message); }
    setEmitindo(false);
  };

  const consultarNfe = async () => {
    setEmitindo(true);
    try {
      const refConsulta = nfeRef || pedido.nfeRef || ("prod_"+pedido.id);
      const resp = await fetch("/api/nfe?ref="+refConsulta);
      const data = await resp.json();
      setStatusNfe(data.status||"");
      if(data.caminho_danfe) setLinkNfe(data.caminho_danfe);
      onAtualizar({...pedido,statusNfe:data.status,linkNfe:data.caminho_danfe||pedido.linkNfe,nfeRef:nfeRef||pedido.nfeRef||""});
    } catch(e){ alert("Erro: "+e.message); }
    setEmitindo(false);
  };

  // ── Cancelar NF-e (SEFAZ aceita até 24 h depois da autorização) ──
  const cancelarNfe = async () => {
    const ref = nfeRef || pedido.nfeRef;
    if(!ref) return alert("Esta nota não tem referência salva. Consulte o status primeiro.");
    const just = window.prompt("Motivo do cancelamento (mínimo 15 letras).\nEx.: Cliente desistiu da compra antes do envio");
    if(just===null) return;
    if(just.trim().length<15) return alert("O motivo precisa ter pelo menos 15 caracteres.");
    if(!window.confirm("Cancelar esta NF-e na SEFAZ?\n\nIsso não pode ser desfeito.")) return;
    setEmitindo(true);
    try {
      const resp = await fetch("/api/nfe",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({ref,justificativa:just.trim()})});
      const data = await resp.json();
      if(resp.ok && data.status==="cancelado"){
        setStatusNfe("cancelado");
        onAtualizar({...pedido,statusNfe:"cancelado",nfeRef:ref});
        alert("✅ NF-e cancelada na SEFAZ.");
      } else {
        const msg = data.mensagem_sefaz || data.mensagem || JSON.stringify(data);
        alert("Não foi possível cancelar: "+msg+"\n\nSe já passaram 24 horas da emissão, use a NF de devolução.");
      }
    } catch(e){ alert("Erro: "+e.message); }
    setEmitindo(false);
  };

  // ── NF de devolução (entrada, referenciando a nota original) ──
  const refDev = "dev_"+pedido.id;
  const [statusDev, setStatusDev] = useState("");
  const [linkDev, setLinkDev] = useState("");

  const consultarDev = async (silencioso) => {
    try {
      const resp = await fetch("/api/nfe?ref="+refDev);
      if(resp.status===404) return;
      const data = await resp.json();
      if(data.status){ setStatusDev(data.status); if(data.caminho_danfe) setLinkDev(data.caminho_danfe); }
      if(!silencioso && data.status==="erro_autorizacao") alert("A devolução foi recusada pela SEFAZ:\n"+(data.mensagem_sefaz||JSON.stringify(data.erros||data)));
    } catch(e){ if(!silencioso) alert("Erro: "+e.message); }
  };
  useEffect(()=>{ if(pedido.statusNfe==="autorizado") consultarDev(true); /* eslint-disable-next-line */ },[]);

  const emitirDevolucao = async () => {
    const ref = nfeRef || pedido.nfeRef;
    if(!ref) return alert("Esta nota não tem referência salva. Consulte o status primeiro.");
    if(!window.confirm("Emitir NF-e de DEVOLUÇÃO desta venda?\n\nUse quando o cliente devolveu o produto e já passou o prazo de cancelamento.\nA nota volta todos os itens da venda original e tem VALOR FISCAL.")) return;
    setEmitindo(true);
    try {
      const resp = await fetch("/api/nfe",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        acao:"devolucao", ref, refDevolucao:refDev,
        pedido:{
          id:pedido.id, kits:pedido.kits, totalFinal:pedido.totalFinal,
          clienteRazao:pedido.clienteRazao, clienteCnpj:(pedido.clienteCnpj||"").replace(/\D/g,""),
          clienteEmail:pedido.clienteEmail, clienteCep:pedido.clienteCep,
          clienteLogradouro:pedido.clienteLogradouro, clienteNumero:pedido.clienteNumero,
          clienteBairro:pedido.clienteBairro, clienteCidade:pedido.clienteCidade,
          clienteUf:pedido.clienteUf||"SC", clienteIe:pedido.clienteIe, formaPgto:pedido.formaPgto||"pix",
        }
      })});
      const data = await resp.json();
      if(resp.ok){
        setStatusDev(data.status||"processando_autorizacao");
        alert("✅ Devolução enviada à SEFAZ!\n\nAguarde alguns segundos e clique em 🔄 na devolução para ver o status.");
      } else {
        const det = data.erros && data.erros.length ? "\n\n"+data.erros.map(e=>"• "+(e.codigo||"")+": "+(e.mensagem||JSON.stringify(e))).join("\n") : "";
        alert("Erro: "+(data.mensagem||data.erro||JSON.stringify(data))+det);
      }
    } catch(e){ alert("Erro: "+e.message); }
    setEmitindo(false);
  };

  // Limpa a nota do pedido (para nota recusada ou cancelada) e libera emitir de novo
  const removerNfe = () => {
    if(!window.confirm("Remover esta nota do pedido?\n\nIsso só limpa o registro aqui no sistema, não mexe na SEFAZ.")) return;
    setStatusNfe(""); setLinkNfe(""); setNfeRef("");
    onAtualizar({...pedido,statusNfe:"",linkNfe:"",nfeRef:""});
  };

  const autorizada = statusNfe==="autorizado";
  const emAndamento = statusNfe==="processando_autorizacao";
  const podeEmitir = !autorizada && !emAndamento;
  const devAtiva = statusDev==="autorizado"||statusDev==="processando_autorizacao";
  const corStatus = {autorizado:"#10B981",cancelado:"#F87171",erro_autorizacao:"#F87171",processando_autorizacao:"#FBBF24"};
  const nomeStatus = {autorizado:"Autorizada",cancelado:"Cancelada",erro_autorizacao:"Recusada pela SEFAZ",processando_autorizacao:"Processando..."};
  const btn = (bg,cor)=>({background:bg,color:cor,border:"none",borderRadius:12,padding:"11px 14px",fontWeight:700,fontSize:13,cursor:emitindo?"not-allowed":"pointer",opacity:emitindo?0.7:1});

  return (
    <div style={{padding:"0 16px 16px"}}>
      <div style={{background:"#1E2530",borderRadius:16,padding:18,border:"1px solid #2D3748"}}>
        <div style={{fontSize:12,fontWeight:700,color:"#10B981",marginBottom:14,textTransform:"uppercase",letterSpacing:1}}>🧾 Nota Fiscal</div>
        {statusNfe&&(
          <div style={{background:(corStatus[statusNfe]||"#10B981")+"11",border:"1px solid "+(corStatus[statusNfe]||"#10B981"),borderRadius:10,padding:12,marginBottom:14}}>
            <div style={{fontSize:13,color:"#9CA3AF",marginBottom:4}}>Status:</div>
            <div style={{fontSize:14,fontWeight:700,color:corStatus[statusNfe]||"#10B981"}}>{nomeStatus[statusNfe]||statusNfe}</div>
            {linkNfe&&<a href={linkNfe} target="_blank" rel="noreferrer" style={{fontSize:13,color:"#3B82F6",display:"block",marginTop:8}}>📄 Ver DANFE</a>}
          </div>
        )}
        <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
          {podeEmitir&&<button onClick={emitirNfe} disabled={emitindo} style={{...btn("#1F6BFF","#fff"),flex:1,padding:"12px 0",fontSize:14}}>{emitindo?"⏳ Aguarde...":"🧾 Emitir NF-e"}</button>}
          {statusNfe&&<button onClick={consultarNfe} disabled={emitindo} style={btn("#2D3748","#F1F5F9")}>🔄</button>}
        </div>
        {autorizada&&(
          <div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:10}}>
            <button onClick={cancelarNfe} disabled={emitindo} style={{...btn("#7F1D1D","#FECACA"),flex:1}}>❌ Cancelar NF-e</button>
            {!devAtiva&&<button onClick={emitirDevolucao} disabled={emitindo} style={{...btn("#1E3A8A","#BFDBFE"),flex:1}}>↩️ NF de devolução</button>}
          </div>
        )}
        {autorizada&&<div style={{fontSize:11,color:"#6B7280",marginTop:8}}>Cancelar: até 24 h depois da emissão. Depois disso, use a NF de devolução.</div>}
        {(statusNfe==="erro_autorizacao"||statusNfe==="cancelado")&&(
          <button onClick={removerNfe} disabled={emitindo} style={{...btn("transparent","#9CA3AF"),border:"1px solid #374151",width:"100%",marginTop:10}}>🗑️ Remover nota do pedido</button>
        )}
        {statusDev&&(
          <div style={{background:"#1E3A8A22",border:"1px solid #3B82F6",borderRadius:10,padding:12,marginTop:14}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div>
                <div style={{fontSize:13,color:"#9CA3AF",marginBottom:4}}>↩️ NF de devolução:</div>
                <div style={{fontSize:14,fontWeight:700,color:corStatus[statusDev]||"#BFDBFE"}}>{nomeStatus[statusDev]||statusDev}</div>
              </div>
              <button onClick={()=>consultarDev(false)} disabled={emitindo} style={btn("#2D3748","#F1F5F9")}>🔄</button>
            </div>
            {linkDev&&<a href={linkDev} target="_blank" rel="noreferrer" style={{fontSize:13,color:"#3B82F6",display:"block",marginTop:8}}>📄 Ver DANFE da devolução</a>}
            {statusDev==="erro_autorizacao"&&<button onClick={emitirDevolucao} disabled={emitindo} style={{...btn("#1E3A8A","#BFDBFE"),width:"100%",marginTop:10}}>↩️ Tentar devolução de novo</button>}
          </div>
        )}
      </div>
    </div>
  );
}

// ── RASTREIO (linha do tempo dos Correios) ───────────────────────────────────
const ETAPA_RASTREIO = {
  postado:{l:"Postado",c:"#60A5FA",i:"📦"}, transito:{l:"Em trânsito",c:"#FBBF24",i:"🚚"},
  saiu_entrega:{l:"Saiu para entrega",c:"#F59E0B",i:"🛵"}, retirada:{l:"Aguardando retirada",c:"#F472B6",i:"📬"},
  entregue:{l:"Entregue",c:"#10B981",i:"✅"}, problema:{l:"Problema na entrega",c:"#F87171",i:"⚠️"},
};
function RastreioTimeline({pedido, onAtualizar}) {
  const [eventos, setEventos] = useState(pedido.rastreioEventos||[]);
  const [etapa, setEtapa] = useState(pedido.rastreioEtapa||"");
  const [quando, setQuando] = useState(pedido.rastreioAtualizado||"");
  const [carregando, setCarregando] = useState(false);
  const [aberto, setAberto] = useState(false);
  // Código novo (sem histórico): busca nos Correios sozinho
  useEffect(()=>{ if(pedido.rastreio && !(pedido.rastreioEventos||[]).length && !pedido.rastreioAtualizado) setTimeout(()=>atualizar(true),2500); // eslint-disable-next-line
  },[]);
  const atualizar = async (silencioso) => {
    setCarregando(true);
    try {
      const r = await fetch("/api/rastreio?id="+encodeURIComponent(pedido.id));
      const d = await r.json();
      if(!r.ok) throw new Error(d.mensagem||r.status);
      setEventos(d.rastreio_eventos||[]); setEtapa(d.rastreio_etapa||""); setQuando(new Date().toISOString());
      if(d.status_envio && d.status_envio!==pedido.statusEnvio) onAtualizar({...pedido,statusEnvio:d.status_envio});
    } catch(e){ if(silencioso!==true) alert("Não consegui consultar os Correios: "+e.message); }
    setCarregando(false);
  };
  const lista = [...eventos].reverse();
  const et = ETAPA_RASTREIO[etapa];
  return (
    <div style={{marginTop:14,borderTop:"1px solid "+S.borda,paddingTop:12}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
        <div>
          <div style={{fontSize:12,color:S.sub,fontWeight:600,textTransform:"uppercase",letterSpacing:0.5}}>Rastreio Correios</div>
          {et?<div style={{fontSize:14,fontWeight:700,color:et.c,marginTop:2}}>{et.i} {et.l}</div>
            :<div style={{fontSize:13,color:S.dim,marginTop:2}}>Ainda não consultado</div>}
          {quando&&<div style={{fontSize:11,color:S.dim}}>Atualizado {new Date(quando).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}</div>}
        </div>
        <button onClick={atualizar} disabled={carregando} style={{background:S.card2,color:S.txt,border:"1px solid "+S.borda,borderRadius:10,padding:"8px 12px",fontSize:13,fontWeight:700,cursor:"pointer"}}>{carregando?"⏳":"🔄 Atualizar"}</button>
      </div>
      {lista.length>0&&(
        <div style={{marginTop:10}}>
          {(aberto?lista:lista.slice(0,3)).map((e,i)=>(
            <div key={i} style={{display:"flex",gap:10,padding:"6px 0",borderLeft:"2px solid "+(i===0?(et?et.c:S.verde):S.borda),paddingLeft:10,marginLeft:4}}>
              <div style={{flex:1}}>
                <div style={{fontSize:13,color:i===0?S.txt:S.sub,fontWeight:i===0?700:400}}>{e.descricao}</div>
                {e.detalhe&&<div style={{fontSize:12,color:S.dim}}>{e.detalhe}</div>}
                <div style={{fontSize:11,color:S.dim}}>{e.data?new Date(e.data).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}):""}{e.cidade?` · ${e.cidade}/${e.uf}`:""}</div>
              </div>
            </div>
          ))}
          {lista.length>3&&<button onClick={()=>setAberto(!aberto)} style={{background:"none",border:"none",color:"#3B82F6",fontSize:12,cursor:"pointer",padding:"4px 0"}}>{aberto?"Ver menos":`Ver todas as ${lista.length} etapas`}</button>}
        </div>
      )}
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// CRM DE VENDAS (WhatsApp 99966-8902 via YCloud)
// ════════════════════════════════════════════════════════════════════════════
const ETAPAS = [
  {v:"novo",       l:"🆕 Novo",              c:"#3B82F6"},
  {v:"orcamento",  l:"📋 Orçamento enviado", c:"#8B5CF6"},
  {v:"negociando", l:"🤝 Negociando",        c:"#F59E0B"},
  {v:"fechado",    l:"✅ Fechado",           c:"#10B981"},
  {v:"perdido",    l:"❌ Perdido",           c:"#EF4444"},
];
const INTERESSES = [{v:"copos",l:"🥤 Copos/potes"},{v:"baldinhos",l:"🪣 Baldinhos"},{v:"ambos",l:"Os dois"}];
const produtoDe = (l) => { const v = l?.interesse || l?.ia?.interesse; return ["copos","baldinhos","ambos"].includes(v) ? v : null; };
const etapaDe = (v) => ETAPAS.find(e=>e.v===v) || ETAPAS[0];
const telBonito = (t) => { const d=String(t||""); return d.startsWith("55") ? montarTel("55", d.slice(2)) : "+"+d; };
const quando = (iso) => {
  if(!iso) return "";
  const d = new Date(iso), h = new Date();
  if(d.toDateString()===h.toDateString()) return d.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"});
  const o = new Date(h); o.setDate(h.getDate()-1);
  if(d.toDateString()===o.toDateString()) return "ontem";
  return d.toLocaleDateString("pt-BR",{day:"2-digit",month:"2-digit"});
};
const janelaAberta = (lead) => lead?.ultima_entrada && (Date.now()-new Date(lead.ultima_entrada).getTime()) < 24*3600e3;

const TEMP = {quente:{c:"#EF4444",l:"🔥 Quente"},morno:{c:"#F59E0B",l:"🌤️ Morno"},frio:{c:"#3B82F6",l:"🧊 Frio"}};
function useLargo(min=1000){
  const [l,setL]=useState(typeof window!=="undefined"&&window.innerWidth>=min);
  useEffect(()=>{ const f=()=>setL(window.innerWidth>=min); window.addEventListener("resize",f); return ()=>window.removeEventListener("resize",f); },[min]);
  return l;
}

function CartaoIA({ia, aberta, setAberta, analisando, onAnalisar, onUsar, onAplicar, etapaAtual}) {
  const t = TEMP[ia?.temperatura];
  return (
    <div style={{background:"#7C3AED14",border:"1px solid #7C3AED66",borderRadius:12,padding:"10px 12px",marginBottom:12}}>
      <div style={{display:"flex",alignItems:"center",gap:8}}>
        <span onClick={()=>setAberta(!aberta)} style={{flex:1,fontWeight:800,color:"#C4B5FD",fontSize:13,cursor:"pointer"}}>
          🤖 IA {t&&<span style={{color:t.c,marginLeft:6}}>{t.l}</span>} <span style={{color:S.dim,fontWeight:400}}>{aberta?"▲":"▼"}</span>
        </span>
        <button onClick={onAnalisar} disabled={analisando} style={{background:"#7C3AED",color:"#fff",border:"none",borderRadius:8,padding:"6px 10px",fontSize:12,fontWeight:700,cursor:"pointer",opacity:analisando?0.6:1}}>{analisando?"Analisando…":ia?"↻ Reanalisar":"Analisar conversa"}</button>
      </div>
      {aberta && !ia && <div style={{fontSize:12,color:S.sub,marginTop:8}}>A IA lê a conversa e mostra resumo, objeções, próxima ação e uma resposta pronta. Ela também roda sozinha quando o cliente manda mensagem.</div>}
      {aberta && ia && (
        <div style={{marginTop:8,fontSize:13,color:S.txt}}>
          <div style={{color:S.sub,marginBottom:8}}>{ia.resumo}</div>
          {ia.objecoes?.length>0 && <div style={{marginBottom:6}}>⚠️ <b>Objeções:</b> {ia.objecoes.join(" · ")}</div>}
          {ia.proxima_acao && <div style={{marginBottom:6}}>➡️ <b>Próxima ação:</b> {ia.proxima_acao}{ia.proxima_data?` (${fmtD(ia.proxima_data)})`:""}</div>}
          {ia.dica && <div style={{marginBottom:6,color:"#FCD34D"}}>💡 {ia.dica}</div>}
          {ia.sugestao_resposta && (
            <div style={{background:S.card,borderRadius:10,padding:"8px 10px",margin:"8px 0",border:"1px solid "+S.borda}}>
              <div style={{fontSize:11,color:S.dim,marginBottom:4}}>RESPOSTA SUGERIDA {ia.simples?"· ✅ simples":""}</div>
              <div style={{whiteSpace:"pre-wrap"}}>{ia.sugestao_resposta}</div>
              <div style={{display:"flex",gap:6,marginTop:8}}>
                <button onClick={()=>onUsar(ia.sugestao_resposta)} style={{background:S.verde,color:"#fff",border:"none",borderRadius:8,padding:"6px 10px",fontSize:12,fontWeight:800,cursor:"pointer"}}>✏️ Usar e editar</button>
                <button onClick={()=>navigator.clipboard?.writeText(ia.sugestao_resposta)} style={{background:"none",color:S.sub,border:"1px solid "+S.borda,borderRadius:8,padding:"6px 10px",fontSize:12,cursor:"pointer"}}>📋 Copiar</button>
              </div>
            </div>
          )}
          {ia.etapa_sugerida && ia.etapa_sugerida!==etapaAtual && (
            <button onClick={onAplicar} style={{background:"none",color:"#C4B5FD",border:"1px solid #7C3AED",borderRadius:8,padding:"6px 10px",fontSize:12,cursor:"pointer"}}>Mover para {etapaDe(ia.etapa_sugerida).l} e preencher dados →</button>
          )}
          <div style={{fontSize:10,color:S.dim,marginTop:6}}>Analisado {ia.analisado_em?quando(ia.analisado_em):""}</div>
        </div>
      )}
    </div>
  );
}

// ── Importar conversas antigas (WhatsApp → Mais → Exportar conversa → Sem mídia) ──
const MIDIA_RE = /(<?(Mídia oculta|Media omitted|arquivo anexado|anexado:|attached)>?|\.(jpg|jpeg|png|webp|opus|mp4|pdf) \(arquivo anexado\))/i;
function lerExportWhats(txt) {
  const linhas = txt.replace(/\r/g,"").replace(/[‎‏‪-‮]/g,"").split("\n");
  // iPhone: [06/12/2026, 00:58:12] Nome: texto   |  Android: 06/12/2026 00:58 - Nome: texto
  const re = /^\[?(\d{1,2})\/(\d{1,2})\/(\d{2,4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\]?(?: -)? ([^:]{1,60}): ([\s\S]*)$/;
  const msgs = [];
  for (const l of linhas) {
    const m = l.match(re);
    if (m) {
      let [,d,mo,a,h,mi,se,nome,texto] = m; if (a.length===2) a="20"+a;
      const dt = new Date(`${a}-${mo.padStart(2,"0")}-${d.padStart(2,"0")}T${h.padStart(2,"0")}:${mi}:${se||"00"}-03:00`);
      msgs.push({nome:nome.trim(), texto, criado_em: isNaN(dt)?null:dt.toISOString()});
    } else if (msgs.length && l.trim()) msgs[msgs.length-1].texto += "\n"+l;
  }
  return msgs.filter(x=>x.criado_em && !/criptografia de ponta|end-to-end encrypted/i.test(x.texto))
    .map(x=>({...x, texto: MIDIA_RE.test(x.texto)?"📎 [mídia]":x.texto}));
}
async function textoDoArquivo(file) {
  if (!/\.zip$/i.test(file.name)) return await file.text();
  if (!window.JSZip) await new Promise((ok,erro)=>{ const sc=document.createElement("script"); sc.src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"; sc.onload=ok; sc.onerror=erro; document.head.appendChild(sc); });
  const zip = await window.JSZip.loadAsync(file);
  const t = Object.values(zip.files).find(f=>/\.txt$/i.test(f.name));
  if (!t) throw new Error("Não achei o .txt da conversa dentro do zip.");
  return await t.async("string");
}
const hashId = (s) => { let h=0; for (let i=0;i<s.length;i++) h=(h*31+s.charCodeAt(i))|0; return "imp_"+(h>>>0).toString(36); };

function ImportarConversas({onFeito}) {
  const [itens, setItens] = useState([]);   // {arquivo, msgs, nomes, nosso, cliente, tel, status}
  const [rodando, setRodando] = useState(false);
  const escolher = async (files) => {
    const novos = [];
    for (const f of files) {
      try {
        const msgs = lerExportWhats(await textoDoArquivo(f));
        const cont = {}; msgs.forEach(m=>cont[m.nome]=(cont[m.nome]||0)+1);
        const nomes = Object.keys(cont).sort((a,b)=>cont[b]-cont[a]);
        const doNome = (f.name.match(/com (.+?)\.(txt|zip)$/i)||[])[1]||"";
        const cliente = nomes.find(n=>doNome && n.toLowerCase().includes(doNome.toLowerCase().slice(0,6))) || nomes.find(n=>/\d{4}/.test(n)) || nomes[1] || nomes[0] || "";
        const nosso = nomes.find(n=>n!==cliente) || "";
        const telNome = (cliente.replace(/\D/g,"").length>=10) ? cliente.replace(/\D/g,"") : "";
        novos.push({arquivo:f.name, msgs, nomes, nosso, cliente, tel: telNome, nomeCli: telNome?"":cliente, status: msgs.length?"":"⚠️ não reconheci mensagens neste arquivo"});
      } catch(e){ novos.push({arquivo:f.name, msgs:[], nomes:[], status:"⚠️ "+e.message}); }
    }
    setItens(x=>[...x,...novos]);
  };
  const upd = (i,k,v) => setItens(x=>x.map((it,j)=>j===i?{...it,[k]:v}:it));
  const importar = async () => {
    setRodando(true);
    for (let i=0;i<itens.length;i++) {
      const it = itens[i]; if (!it.msgs.length || it.status?.startsWith("✅")) continue;
      let tel = String(it.tel||"").replace(/\D/g,""); if (tel.length===10||tel.length===11) tel = "55"+tel;
      if (tel.length<12) { upd(i,"status","⚠️ falta o telefone do cliente (com DDD)"); continue; }
      try {
        upd(i,"status","⏳ importando…");
        const linhas = it.msgs.map(m=>({ msg_id: hashId(tel+m.criado_em+m.nome+m.texto), telefone: tel,
          direcao: m.nome===it.nosso?"saida":"entrada", origem: m.nome===it.nosso?"importado":"cliente",
          usuario: m.nome===it.nosso?"histórico":null, tipo:"text", texto:m.texto, criado_em:m.criado_em }));
        for (let k=0;k<linhas.length;k+=400)
          await sbFetch("/crm_mensagens?on_conflict=msg_id",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify(linhas.slice(k,k+400))});
        const ult = linhas[linhas.length-1], ultEnt = [...linhas].reverse().find(x=>x.direcao==="entrada");
        const ex = await sbFetch(`/crm_leads?telefone=eq.${tel}&select=telefone`,{headers:{Prefer:""}});
        if (!ex?.length) await sbFetch("/crm_leads",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({telefone:tel,nome:it.nomeCli||null,etapa:"novo",
          ultima_msg:(ult.direcao==="saida"?"Você: ":"")+ult.texto, ultima_msg_em:ult.criado_em, ultima_entrada:ultEnt?.criado_em||null, nao_lidas:0})});
        upd(i,"status","🤖 IA analisando…");
        await fetch("/api/ia?acao=lead",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({telefone:tel})}).catch(()=>{});
        upd(i,"status",`✅ ${linhas.length} mensagens importadas e analisadas`);
      } catch(e){ upd(i,"status","⚠️ "+e.message); }
    }
    setRodando(false); onFeito&&onFeito();
  };
  const inp = {background:S.card2,border:"1px solid "+S.borda,borderRadius:8,padding:"7px 9px",color:S.txt,fontSize:13,outline:"none",width:"100%",boxSizing:"border-box"};
  return (
    <Card>
      <div style={{fontWeight:800,color:S.txt,marginBottom:4}}>📥 Importar conversas antigas</div>
      <div style={{fontSize:12,color:S.sub,marginBottom:10}}>No celular do 99966-8902: abra a conversa → nome do contato → <b>Exportar conversa → Sem mídia</b>. Salve/mande os arquivos para o computador e selecione aqui (pode vários de uma vez, .txt ou .zip).</div>
      <input type="file" multiple accept=".txt,.zip" onChange={e=>{escolher([...e.target.files]); e.target.value="";}} style={{color:S.sub,fontSize:13,marginBottom:10}}/>
      {itens.map((it,i)=>(
        <div key={i} style={{borderTop:"1px solid "+S.borda,padding:"10px 0",fontSize:12,color:S.sub}}>
          <div style={{color:S.txt,fontWeight:700,marginBottom:4}}>{it.arquivo} <span style={{color:S.dim,fontWeight:400}}>· {it.msgs.length} msgs{it.msgs.length?` · ${fmtD(it.msgs[0].criado_em.slice(0,10))} a ${fmtD(it.msgs[it.msgs.length-1].criado_em.slice(0,10))}`:""}</span></div>
          {it.nomes?.length>0 && !it.status?.startsWith("✅") && (
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:6}}>
              <label>Quem somos nós?<select value={it.nosso} onChange={e=>upd(i,"nosso",e.target.value)} style={inp}>{it.nomes.map(n=><option key={n}>{n}</option>)}</select></label>
              <label>Telefone do cliente<input value={it.tel} onChange={e=>upd(i,"tel",e.target.value)} placeholder="48 99999-9999" style={inp}/></label>
              <label style={{gridColumn:"1 / 3"}}>Nome do cliente<input value={it.nomeCli||""} onChange={e=>upd(i,"nomeCli",e.target.value)} style={inp}/></label>
            </div>
          )}
          {it.status && <div style={{marginTop:5,color:it.status.startsWith("✅")?S.verde:it.status.startsWith("⚠️")?"#F59E0B":S.txt}}>{it.status}</div>}
        </div>
      ))}
      {itens.some(it=>it.msgs.length && !it.status?.startsWith("✅")) && <Btn full onClick={importar} disabled={rodando}>{rodando?"Importando…":"📥 Importar e analisar"}</Btn>}
    </Card>
  );
}

// ── SDR com IA (modo teste) ──
function PainelSDR() {
  const [cfg, setCfg] = useState({ativo:false, numeros:["5548999471555"]});
  const [nums, setNums] = useState("5548999471555");
  const [salvo, setSalvo] = useState("");
  const [hist, setHist] = useState([]);
  const [txt, setTxt] = useState("");
  const [pensando, setPensando] = useState(false);
  const [info, setInfo] = useState(null);
  useEffect(()=>{ fetch("/api/sdr?acao=config").then(r=>r.json()).then(d=>{ if(d&&d.numeros){ setCfg(d); setNums(d.numeros.join(", ")); } }).catch(()=>{}); },[]);
  const salvar = async (ativo) => {
    const numeros = nums.split(/[,;\s]+/).map(x=>x.replace(/\D/g,"")).filter(x=>x.length>=10).map(x=>x.length<=11?"55"+x:x);
    try {
      await sbFetch("/crm_config?on_conflict=chave",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({chave:"sdr",valor:JSON.stringify({ativo,numeros}),atualizado_em:new Date().toISOString()})});
      for (const n of numeros) await fetch("/api/sdr?acao=reativar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({telefone:n})}).catch(()=>{});
      setCfg({ativo,numeros}); setNums(numeros.join(", ")); setSalvo(ativo?"✅ SDR ligado só para esses números.":"⏸️ SDR desligado."); setTimeout(()=>setSalvo(""),4000);
    } catch(e){ alert("Erro: "+e.message); }
  };
  const enviar = async () => {
    const q = txt.trim(); if(!q||pensando) return;
    const novo = [...hist,{role:"user",content:q}]; setHist(novo); setTxt(""); setPensando(true);
    try {
      const r = await fetch("/api/sdr?acao=simular",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({historico:novo})});
      const d = await r.json().catch(()=>({})); if(!r.ok) throw new Error(d.mensagem||("Erro "+r.status));
      setHist(h=>[...h,{role:"assistant",content:d.resposta}]); setInfo(d);
    } catch(e){ setHist(h=>[...h,{role:"assistant",content:"⚠️ "+e.message}]); }
    setPensando(false);
  };
  return (<>
    <Card>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
        <div><div style={{fontWeight:800,color:S.txt}}>🤖 SDR automático <span style={{fontSize:11,background:"#FF8A0022",color:S.laranja,borderRadius:999,padding:"2px 8px",marginLeft:4}}>MODO TESTE</span></div>
        <div style={{fontSize:12,color:S.sub,marginTop:3}}>Responde sozinho no WhatsApp <b>só</b> os números abaixo. Os clientes continuam com a Yasmin.</div></div>
        <span style={{fontSize:13,fontWeight:800,color:cfg.ativo?"#10B981":S.dim,whiteSpace:"nowrap"}}>{cfg.ativo?"● LIGADO":"○ desligado"}</span>
      </div>
      <div style={{fontSize:12,color:S.sub,margin:"12px 0 4px"}}>Números de teste (com DDD, separados por vírgula)</div>
      <input value={nums} onChange={e=>setNums(e.target.value)} style={{width:"100%",boxSizing:"border-box",background:S.card2,border:"1px solid "+S.borda,borderRadius:10,padding:"10px 12px",color:S.txt,fontSize:14,outline:"none",marginBottom:10}}/>
      <div style={{display:"flex",gap:8}}>
        <Btn full onClick={()=>salvar(true)}>{cfg.ativo?"💾 Salvar números":"▶️ Ligar teste"}</Btn>
        {cfg.ativo&&<Btn v="secondary" onClick={()=>salvar(false)}>⏸️ Desligar</Btn>}
      </div>
      {salvo&&<div style={{color:S.ciano,fontSize:13,marginTop:8}}>{salvo}</div>}
      <div style={{fontSize:11,color:S.dim,marginTop:8}}>Quando o SDR passa o atendimento para a Yasmin, ele para de responder aquele número. Ligar/salvar de novo reativa os números de teste.</div>
    </Card>
    <Card>
      <div style={{fontWeight:800,color:S.txt,marginBottom:4}}>🧪 Simulador</div>
      <div style={{fontSize:12,color:S.sub,marginBottom:10}}>Converse como se fosse um cliente. Nada é enviado no WhatsApp.</div>
      <div style={{maxHeight:380,overflowY:"auto",marginBottom:10}}>
        {hist.length===0&&<div style={{fontSize:13,color:S.dim}}>Ex: "Oi, vi o anúncio dos baldinhos, quanto custa?"</div>}
        {hist.map((m,i)=>(
          <div key={i} style={{display:"flex",justifyContent:m.role==="user"?"flex-start":"flex-end",marginBottom:8}}>
            <div style={{maxWidth:"82%",background:m.role==="user"?S.card2:"linear-gradient(135deg,#1F6BFF,#2F8BFF)",border:"1px solid "+S.borda,borderRadius:14,padding:"8px 12px",color:S.txt,fontSize:14,whiteSpace:"pre-wrap"}}>
              <div style={{fontSize:10,color:m.role==="user"?S.dim:"#DCE6FF",marginBottom:2}}>{m.role==="user"?"Cliente (você)":"🤖 SDR"}</div>{m.content}
            </div>
          </div>
        ))}
        {pensando&&<div style={{fontSize:13,color:S.sub,textAlign:"right"}}>🤖 digitando…</div>}
      </div>
      {info?.passar_para_humano&&<div style={{fontSize:12,background:"#10B98122",color:"#10B981",borderRadius:10,padding:"8px 10px",marginBottom:10}}>👩‍💼 Passaria para a Yasmin: {info.motivo||"qualificação completa"}{info.qualificacao?` · ${Object.entries(info.qualificacao).filter(([k,v])=>v).map(([k,v])=>k+": "+v).join(" · ")}`:""}</div>}
      <div style={{display:"flex",gap:8}}>
        <input value={txt} onChange={e=>setTxt(e.target.value)} onKeyDown={e=>e.key==="Enter"&&enviar()} placeholder="Escreva como cliente…" style={{flex:1,minWidth:0,background:S.card2,border:"1px solid "+S.borda,borderRadius:10,padding:"10px 12px",color:S.txt,fontSize:14,outline:"none"}}/>
        <Btn onClick={enviar} disabled={pensando||!txt.trim()}>Enviar</Btn>
        {hist.length>0&&<Btn v="secondary" onClick={()=>{setHist([]);setInfo(null);}}>🧹</Btn>}
      </div>
    </Card>
  </>);
}

function PainelIA() {
  const [dias, setDias] = useState(7);
  const [rel, setRel] = useState(null);
  const [gerando, setGerando] = useState(false);
  const [base, setBase] = useState("");
  const [editBase, setEditBase] = useState(false);
  const [salvo, setSalvo] = useState("");
  useEffect(()=>{ fetch("/api/ia?acao=base").then(r=>r.json()).then(d=>setBase(d.base||"")).catch(()=>{});
    try{ const c=JSON.parse(localStorage.getItem("crm_rel")||"null"); if(c) setRel(c);}catch(e){} },[]);
  const gerar = async () => {
    setGerando(true);
    try {
      const r = await fetch("/api/ia?acao=relatorio",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({dias})});
      const d = await r.json().catch(()=>({}));
      if(!r.ok) throw new Error(d.mensagem||("Erro "+r.status));
      setRel(d); try{localStorage.setItem("crm_rel",JSON.stringify(d));}catch(e){}
    } catch(e){ alert("IA: "+e.message); }
    setGerando(false);
  };
  const salvarBase = async () => {
    try {
      await sbFetch("/crm_config?on_conflict=chave",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({chave:"base_ia",valor:base,atualizado_em:new Date().toISOString()})});
      setSalvo("✅ Salvo! A IA já usa a versão nova."); setEditBase(false); setTimeout(()=>setSalvo(""),4000);
    } catch(e){ alert("Erro: "+e.message+(/crm_config/.test(e.message)?" (rodar supabase-crm-ia.sql)":"")); }
  };
  const n = rel?.numeros||{};
  const Item = ({children}) => <div style={{padding:"8px 0",borderTop:"1px solid "+S.borda,fontSize:13,color:S.txt}}>{children}</div>;
  return (
    <div>
      <PainelSDR/>
      <ImportarConversas/>
      <Card>
        <div style={{fontWeight:800,color:S.txt,marginBottom:4}}>📈 Relatório da equipe</div>
        <div style={{fontSize:12,color:S.sub,marginBottom:10}}>A IA lê todas as conversas do período: objeções, o que a equipe faz bem, o que melhorar e oportunidades paradas.</div>
        <div style={{display:"flex",gap:6,marginBottom:10}}>
          {[7,15,30].map(d=><button key={d} onClick={()=>setDias(d)} style={{flex:1,background:dias===d?"#7C3AED":S.card2,color:dias===d?"#fff":S.sub,border:"none",borderRadius:8,padding:"8px 0",fontWeight:700,cursor:"pointer"}}>{d} dias</button>)}
        </div>
        <Btn full onClick={gerar} disabled={gerando}>{gerando?"Lendo as conversas… (até 1 min)":"🤖 Gerar relatório"}</Btn>
      </Card>
      {rel && (<>
        <Card>
          <div style={{fontSize:11,color:S.dim,marginBottom:8}}>Últimos {rel.dias} dias · gerado {quando(rel.gerado_em)}</div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:10}}>
            {[["Conversas",n.conversas],["Tempo de resposta (mediana)",n.tempo_resposta_mediano_min!=null?n.tempo_resposta_mediano_min+" min":"—"],["Respondidas em até 5 min",n.respondidas_em_5min!=null?n.respondidas_em_5min+"%":"—"],["Clientes sem resposta",n.clientes_sem_resposta]].map(([l,v])=>(
              <div key={l} style={{background:S.card2,borderRadius:10,padding:"8px 10px"}}><div style={{fontSize:11,color:S.dim}}>{l}</div><div style={{fontSize:18,fontWeight:800,color:S.txt}}>{v??"—"}</div></div>
            ))}
          </div>
          <div style={{fontSize:13,color:S.sub}}>{rel.resumo}</div>
        </Card>
        {rel.objecoes?.length>0&&<Card><div style={{fontWeight:800,color:S.txt,marginBottom:4}}>⚠️ Principais objeções</div>
          {rel.objecoes.map((o,i)=><Item key={i}><b>{o.objecao}</b>{o.vezes?` (${o.vezes}x)`:""}{o.exemplo&&<div style={{color:S.dim,fontStyle:"italic"}}>"{o.exemplo}"</div>}{o.como_responder&&<div style={{color:S.verde}}>💬 {o.como_responder}</div>}</Item>)}</Card>}
        {rel.pontos_fortes?.length>0&&<Card><div style={{fontWeight:800,color:S.txt,marginBottom:4}}>👏 Pontos fortes</div>{rel.pontos_fortes.map((x,i)=><Item key={i}>{x}</Item>)}</Card>}
        {rel.melhorar?.length>0&&<Card><div style={{fontWeight:800,color:S.txt,marginBottom:4}}>🎯 O que melhorar</div>{rel.melhorar.map((x,i)=><Item key={i}>{x}</Item>)}</Card>}
        {rel.oportunidades?.length>0&&<Card><div style={{fontWeight:800,color:S.txt,marginBottom:4}}>💰 Oportunidades paradas</div>{rel.oportunidades.map((o,i)=><Item key={i}><b>{o.cliente}</b> — {o.porque}<div style={{color:S.verde}}>➡️ {o.acao}</div></Item>)}</Card>}
        {rel.perguntas_frequentes?.length>0&&<Card><div style={{fontWeight:800,color:S.txt,marginBottom:4}}>❓ Perguntas frequentes</div>{rel.perguntas_frequentes.map((q,i)=><Item key={i}><b>{q.pergunta}</b><div style={{color:S.sub}}>{q.resposta_sugerida}</div></Item>)}</Card>}
      </>)}
      <Card>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
          <span style={{fontWeight:800,color:S.txt}}>📚 O que a IA sabe</span>
          {!editBase&&<button onClick={()=>setEditBase(true)} style={{background:"none",border:"1px solid "+S.borda,color:S.sub,borderRadius:8,padding:"5px 10px",fontSize:12,cursor:"pointer"}}>✏️ Editar</button>}
        </div>
        <div style={{fontSize:12,color:S.sub,marginBottom:8}}>Produtos, preços, prazos e jeito de falar. A IA só responde com base neste texto. Quanto mais completo (ex: tabela de preços por quantidade), melhores as respostas.</div>
        {editBase ? (<>
          <textarea value={base} onChange={e=>setBase(e.target.value)} rows={16} style={{width:"100%",boxSizing:"border-box",background:S.card2,border:"1px solid "+S.borda,borderRadius:10,padding:10,color:S.txt,fontSize:13,fontFamily:"inherit",outline:"none"}}/>
          <div style={{display:"flex",gap:8,marginTop:8}}><Btn full onClick={salvarBase}>💾 Salvar</Btn><Btn v="secondary" onClick={()=>setEditBase(false)}>Cancelar</Btn></div>
        </>) : <div style={{whiteSpace:"pre-wrap",fontSize:12,color:S.dim,maxHeight:160,overflow:"auto"}}>{base}</div>}
        {salvo&&<div style={{color:S.verde,fontSize:13,marginTop:6}}>{salvo}</div>}
      </Card>
    </div>
  );
}

// ── Assistente IA (chat do dono com os dados do sistema) ──
const SUGESTOES_IA = [
  "Como foram as vendas deste mês comparado ao mês passado?",
  "Quem está me devendo e quanto?",
  "Quais pedidos estão atrasados para envio?",
  "Quais clientes de copos estão perto de recomprar?",
  "Analise o atendimento no WhatsApp: o que a equipe pode melhorar?",
  "Me dê 5 ações para vender mais nesta semana",
];
function renderMd(t) {
  // markdown simples: **negrito**, listas e quebras de linha
  return String(t||"").split("\n").map((l,i)=>{
    const partes = l.split(/(\*\*[^*]+\*\*)/g).map((x,j)=>x.startsWith("**")&&x.endsWith("**")?<b key={j}>{x.slice(2,-2)}</b>:x);
    if(/^#{1,4}\s/.test(l)) return <div key={i} style={{fontWeight:800,fontSize:15,margin:"10px 0 4px"}}>{l.replace(/^#+\s/,"")}</div>;
    if(/^\s*[-•*]\s/.test(l)) return <div key={i} style={{paddingLeft:14,position:"relative",margin:"3px 0"}}><span style={{position:"absolute",left:0,color:S.ciano}}>•</span>{partes.map((x,j)=>typeof x==="string"?x.replace(/^\s*[-•*]\s/,""):x)}</div>;
    return <div key={i} style={{minHeight:l.trim()?undefined:8}}>{partes}</div>;
  });
}
function falar(texto, onFim) {
  try {
    const synth = window.speechSynthesis; if(!synth) { alert("Este aparelho não suporta leitura em voz."); return; }
    synth.cancel();
    const limpo = String(texto||"").replace(/\*\*/g,"").replace(/^#+\s/gm,"").replace(/^\s*[-•*]\s/gm,"").replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu,"").replace(/R\$\s?/g,"R$ ");
    // divide em frases (o iPhone corta falas muito longas)
    const partes = limpo.match(/[^.!?\n]+[.!?\n]*/g) || [limpo];
    const vozes = synth.getVoices();
    const voz = vozes.find(v=>/pt-BR/i.test(v.lang)&&/Luciana|Google|Francisca|Felipe/i.test(v.name)) || vozes.find(v=>/pt-BR/i.test(v.lang)) || vozes.find(v=>/^pt/i.test(v.lang));
    partes.forEach((t,i)=>{ if(!t.trim()) return; const u = new SpeechSynthesisUtterance(t.trim()); u.lang="pt-BR"; if(voz) u.voice=voz; u.rate=1.05;
      if(i===partes.length-1) u.onend=()=>onFim&&onFim(); synth.speak(u); });
  } catch(e){ onFim&&onFim(); }
}
function AssistenteIA({usuario}) {
  const [msgs, setMsgs] = useState(()=>{ try{ return JSON.parse(localStorage.getItem("assistente_msgs")||"[]"); }catch(e){ return []; } });
  const [texto, setTexto] = useState("");
  const [pensando, setPensando] = useState(false);
  const largoA = useLargo();
  const [falando, setFalando] = useState(null);           // índice da msg sendo lida
  const [autoVoz, setAutoVoz] = useState(()=>{ try{return localStorage.getItem("assistente_voz")==="1";}catch(e){return false;} });
  useEffect(()=>{ try{localStorage.setItem("assistente_voz",autoVoz?"1":"0");}catch(e){} },[autoVoz]);
  useEffect(()=>()=>{ try{window.speechSynthesis?.cancel();}catch(e){} },[]);
  const ler = (i,t) => { if(falando===i){ window.speechSynthesis?.cancel(); setFalando(null); return; } setFalando(i); falar(t,()=>setFalando(null)); };
  const fim = useRef(null);
  useEffect(()=>{ try{ localStorage.setItem("assistente_msgs",JSON.stringify(msgs.slice(-40))); }catch(e){} fim.current?.scrollIntoView({behavior:"smooth"}); },[msgs,pensando]);
  const enviar = async (t) => {
    const q = (t??texto).trim(); if(!q||pensando) return;
    const nova = [...msgs,{role:"user",content:q}];
    setMsgs(nova); setTexto(""); setPensando(true);
    try {
      const r = await fetch("/api/assistente",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mensagens:nova,usuario:usuario.nome})});
      const d = await r.json().catch(()=>({}));
      if(!r.ok) throw new Error(d.mensagem||("Erro "+r.status));
      setMsgs(m=>{ const nv=[...m,{role:"assistant",content:d.resposta}]; if(autoVoz){ setFalando(nv.length-1); falar(d.resposta,()=>setFalando(null)); } return nv; });
    } catch(e){ setMsgs(m=>[...m,{role:"assistant",content:"⚠️ Não consegui responder: "+e.message,erro:true}]); }
    setPensando(false);
  };
  return (
    <div style={{padding:"0 16px",display:"flex",flexDirection:"column",minHeight:largoA?"calc(100vh - 36px)":"calc(100vh - 200px)",maxWidth:1000,margin:"0 auto"}}>
      <div style={{display:"flex",alignItems:"center",gap:10,margin:"6px 0 14px"}}>
        <span style={{width:42,height:42,borderRadius:14,background:"linear-gradient(135deg,#7C3AED,#1F6BFF)",display:"grid",placeItems:"center",fontSize:22}}>🤖</span>
        <div style={{flex:1}}><div style={{fontWeight:900,fontSize:18,color:S.txt}}>Assistente IA</div><div style={{fontSize:12,color:S.sub}}>Lê seus pedidos, pagamentos, CRM e conversas. Só consulta, não altera nada.</div></div>
        <button onClick={()=>{ if(autoVoz) window.speechSynthesis?.cancel(); setAutoVoz(!autoVoz); }} title="Ler respostas automaticamente" style={{background:autoVoz?S.grad:"none",border:"1px solid "+(autoVoz?"transparent":S.borda),color:autoVoz?"#fff":S.sub,borderRadius:10,padding:"6px 10px",fontSize:12,cursor:"pointer",marginRight:6}}>{autoVoz?"🔊 Voz ligada":"🔇 Voz"}</button>
        {msgs.length>0&&<button onClick={()=>setMsgs([])} style={{background:"none",border:"1px solid "+S.borda,color:S.sub,borderRadius:10,padding:"6px 10px",fontSize:12,cursor:"pointer"}}>🧹 Nova conversa</button>}
      </div>
      {msgs.length===0&&(
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(240px,1fr))",gap:10,marginBottom:16}}>
          {SUGESTOES_IA.map(q=><button key={q} onClick={()=>enviar(q)} style={{textAlign:"left",background:"linear-gradient(180deg,#14296A,#10225A)",border:"1px solid "+S.borda,borderRadius:14,padding:"14px 16px",color:S.txt,fontSize:14,cursor:"pointer",lineHeight:1.4}}>💡 {q}</button>)}
        </div>
      )}
      <div style={{flex:1}}>
        {msgs.map((m,i)=>(
          <div key={i} style={{display:"flex",justifyContent:m.role==="user"?"flex-end":"flex-start",marginBottom:10}}>
            <div style={{maxWidth:m.role==="user"?"80%":"100%",background:m.role==="user"?"linear-gradient(135deg,#1F6BFF,#2F8BFF)":"linear-gradient(180deg,#14296A,#10225A)",border:"1px solid "+(m.role==="user"?"#1F6BFF":m.erro?"#EF4444":S.borda),borderRadius:16,padding:"11px 15px",color:S.txt,fontSize:14.5,lineHeight:1.5,whiteSpace:m.role==="user"?"pre-wrap":undefined}}>
              {m.role==="user"?m.content:renderMd(m.content)}
              {m.role==="assistant"&&!m.erro&&<div style={{marginTop:8}}>
                <button onClick={()=>ler(i,m.content)} style={{background:falando===i?"#7C3AED":"#ffffff12",border:"none",color:S.txt,borderRadius:8,padding:"5px 10px",fontSize:12,cursor:"pointer"}}>{falando===i?"⏹️ Parar":"🔊 Ouvir"}</button>
              </div>}
            </div>
          </div>
        ))}
        {pensando&&<div style={{color:S.sub,fontSize:14,padding:"6px 2px"}}>🤖 Analisando os dados…</div>}
        <div ref={fim}/>
      </div>
      <div style={{position:"sticky",bottom:largoA?0:96,background:S.bg,padding:"10px 0",display:"flex",gap:8}}>
        <textarea value={texto} onChange={e=>setTexto(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();enviar();}}} rows={2}
          placeholder="Pergunte sobre vendas, clientes, cobranças, atendimento…" style={{flex:1,minWidth:0,background:S.card2,border:"1px solid "+S.borda,borderRadius:14,padding:"11px 14px",color:S.txt,fontSize:14,fontFamily:"inherit",resize:"none",outline:"none"}}/>
        <button onClick={()=>enviar()} disabled={pensando||!texto.trim()} style={{background:S.grad,color:"#fff",border:"none",borderRadius:14,padding:"0 18px",fontWeight:800,cursor:"pointer",opacity:pensando||!texto.trim()?0.5:1}}>Enviar</button>
      </div>
    </div>
  );
}

// ── Prospecção (agente SDR): lista de lojas achadas no Google Maps ──
const SEGMENTOS_PROSP = {
  sorvete: {l:"🍦 Sorveterias e açaí", d:"Baldinhos + copos/potes", termos:["sorveteria","sorvete self-service","açaiteria","açaí self-service","gelateria","paleteria"], padrao:["sorveteria","sorvete self-service","açaiteria"]},
  copos:   {l:"🥤 Restaurantes e lanches", d:"Copos personalizados", termos:["hamburgueria","pizzaria","lanchonete","restaurante","cafeteria","casa de sucos","milkshake","food truck"], padrao:["hamburgueria","pizzaria","lanchonete"]},
};
const msgProsp = (p, usuario) => {
  const eu = usuario?.nome==="Felipe"?"o Felipe":"a "+(usuario?.nome||"Yasmin");
  return p.segmento==="copos"
    ? `Olá, tudo bem? Aqui é ${eu}, da Machado Sistemas 😊 Vi a ${p.nome} no Google e queria te apresentar nossos copos de papel personalizados com a sua marca — ótimos para refrigerante, suco e milkshake no salão e no delivery, e a sua logo vai junto em cada pedido. Posso te mandar fotos e valores?`
    : `Olá, tudo bem? Aqui é ${eu}, da Machado Sistemas 😊 Vi a ${p.nome} no Google e queria te apresentar nossos baldinhos automáticos para açaí e sorvete (homologados na rede The Best Açaí) e também copos e potes personalizados com a sua marca. Posso te mandar umas fotos e valores?`;
};
function Prospeccao({usuario, onVirouLead}) {
  const [cidade, setCidade] = useState(()=>{ try{return localStorage.getItem("prosp_cidade")||"";}catch(e){return "";} });
  const [segmento, setSegmento] = useState("sorvete");
  const [termos, setTermos] = useState(SEGMENTOS_PROSP.sorvete.padrao);
  const [verSeg, setVerSeg] = useState("todos");
  const trocarSeg = (v) => { setSegmento(v); setTermos(SEGMENTOS_PROSP[v].padrao); };
  const [buscando, setBuscando] = useState(false);
  const [aviso, setAviso] = useState("");
  const [lista, setLista] = useState([]);
  const [filtro, setFiltro] = useState("novo");
  const [busca, setBusca] = useState("");
  const carregar = async () => { try { setLista(await sbFetch("/crm_prospects?select=*&order=score.desc,avaliacoes.desc&limit=1000",{headers:{Prefer:""}})); } catch(e){ setAviso("⚠️ "+e.message+(/crm_prospects/.test(e.message)?" (rodar supabase-prospeccao.sql)":"")); } };
  useEffect(()=>{ carregar(); },[]);
  const buscar = async () => {
    if(!cidade.trim()||!termos.length) return;
    try{localStorage.setItem("prosp_cidade",cidade);}catch(e){}
    setBuscando(true); setAviso("");
    try {
      const r = await fetch("/api/prospectar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({cidade,termos,segmento})});
      const d = await r.json().catch(()=>({}));
      if(!r.ok) throw new Error(d.mensagem||("Erro "+r.status));
      setAviso(`✅ ${d.novos} lojas novas na lista na lista · ${d.clientes} já são clientes/leads · ${d.repetidos} já estavam na lista · ${d.descartados} ignoradas (fora do segmento) · ${d.foraCidade} de outras cidades${d.limpos?` · ${d.limpos} removidas da lista antiga`:""}`);
      setFiltro("novo"); await carregar();
    } catch(e){ setAviso("⚠️ "+e.message); }
    setBuscando(false);
  };
  const mudar = async (p, status) => {
    setLista(l=>l.map(x=>x.place_id===p.place_id?{...x,status}:x));
    try { await sbFetch(`/crm_prospects?place_id=eq.${encodeURIComponent(p.place_id)}`,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status,atualizado_em:new Date().toISOString()})}); } catch(e){ alert(e.message); }
  };
  const virarLead = async (p) => {
    const tel = p.telefone_intl || ("55"+String(p.telefone).replace(/\D/g,"").replace(/^0/,""));
    try {
      await sbFetch("/crm_leads?on_conflict=telefone",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify({telefone:tel,nome:p.nome,loja:p.nome,cidade:[p.cidade,p.uf].filter(Boolean).join("-"),etapa:"novo",notas:`Prospecção Google Maps · ${p.motivo||""}\n${p.endereco||""}`,ultima_msg_em:new Date().toISOString()})});
      await mudar(p,"lead"); onVirouLead&&onVirouLead();
    } catch(e){ alert("Erro: "+e.message); }
  };
  const cont = (st) => lista.filter(x=>(x.status||"novo")===st).length;
  const q = busca.trim().toLowerCase();
  const vis = lista.filter(x=>verSeg==="todos"||(x.segmento||"sorvete")===verSeg).filter(x=>(x.status||"novo")===filtro).filter(x=>!q||(x.nome||"").toLowerCase().includes(q)||(x.cidade||"").toLowerCase().includes(q));
  const chip = (on) => ({background:on?S.grad:S.card,color:on?"#fff":S.sub,border:"1px solid "+(on?"transparent":S.borda),borderRadius:999,padding:"6px 12px",fontSize:13,fontWeight:700,cursor:"pointer"});
  return (
    <div>
      <Card>
        <div style={{fontWeight:800,color:S.txt,marginBottom:4}}>🎯 Buscar lojas no Google Maps</div>
        <div style={{fontSize:12,color:S.sub,marginBottom:10}}>O agente busca, tira quem já é cliente ou já está no CRM e ordena pelas melhores oportunidades. Ele não manda mensagem para ninguém.</div>
        <input value={cidade} onChange={e=>setCidade(e.target.value)} placeholder="Cidade e estado (ex: Criciúma SC)" style={{width:"100%",boxSizing:"border-box",background:S.card2,border:"1px solid "+S.borda,borderRadius:10,padding:"11px 14px",color:S.txt,fontSize:14,outline:"none",marginBottom:10}}/>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:10}}>
          {Object.entries(SEGMENTOS_PROSP).map(([v,g])=>(
            <button key={v} onClick={()=>trocarSeg(v)} style={{textAlign:"left",background:segmento===v?"linear-gradient(135deg,#1F6BFF40,#3FD0FF20)":S.card2,border:"1px solid "+(segmento===v?S.ciano:S.borda),borderRadius:12,padding:"10px 12px",cursor:"pointer",color:S.txt}}>
              <div style={{fontWeight:800,fontSize:14}}>{g.l}</div><div style={{fontSize:12,color:S.sub}}>{g.d}</div>
            </button>
          ))}
        </div>
        <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:12}}>
          {SEGMENTOS_PROSP[segmento].termos.map(t=><button key={t} onClick={()=>setTermos(x=>x.includes(t)?x.filter(y=>y!==t):[...x,t])} style={chip(termos.includes(t))}>{termos.includes(t)?"✓ ":""}{t}</button>)}
        </div>
        <Btn full onClick={buscar} disabled={buscando||!cidade.trim()||!termos.length}>{buscando?"Buscando no Google Maps…":"🔎 Buscar lojas"}</Btn>
        {aviso&&<div style={{fontSize:13,marginTop:10,color:aviso.startsWith("✅")?S.ciano:"#F59E0B"}}>{aviso}</div>}
      </Card>
      <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:10}}>
        {[{v:"novo",l:"🆕 Para contatar"},{v:"contatado",l:"📨 Contatados"},{v:"lead",l:"✅ Viraram lead"},{v:"descartado",l:"❌ Descartados"}].map(f=><button key={f.v} onClick={()=>setFiltro(f.v)} style={chip(filtro===f.v)}>{f.l} <span style={{opacity:.75}}>{cont(f.v)}</span></button>)}
      </div>
      <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:10}}>
        {[{v:"todos",l:"Todos os segmentos"},{v:"sorvete",l:"🍦 Sorvete/açaí"},{v:"copos",l:"🥤 Restaurantes"}].map(f=><button key={f.v} onClick={()=>setVerSeg(f.v)} style={chip(verSeg===f.v)}>{f.l}</button>)}
      </div>
      <input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="🔍 Filtrar por nome ou cidade" style={{width:"100%",boxSizing:"border-box",background:S.card,border:"1px solid "+S.borda,borderRadius:10,padding:"10px 14px",color:S.txt,fontSize:14,marginBottom:12,outline:"none"}}/>
      {vis.length===0&&<Card><div style={{color:S.dim,fontSize:13,textAlign:"center"}}>Nada aqui. {filtro==="novo"?"Faça uma busca acima.":""}</div></Card>}
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(330px,1fr))",gap:"0 12px"}}>
      {vis.map(p=>{
        const wa = p.telefone_intl ? `https://wa.me/${p.telefone_intl}?text=${encodeURIComponent(msgProsp(p,usuario))}` : null;
        const bt = {border:"none",borderRadius:8,padding:"7px 10px",fontSize:12,fontWeight:700,cursor:"pointer",textDecoration:"none",display:"inline-block"};
        return (
          <Card key={p.place_id} style={{padding:14}}>
            <div style={{display:"flex",justifyContent:"space-between",gap:8}}>
              <div style={{fontWeight:800,color:S.txt}}>{p.nome}</div>
              <span style={{background:p.score>=60?"#FF2E9322":p.score>=40?"#FF8A0022":"#ffffff14",color:p.score>=60?S.rosa:p.score>=40?S.laranja:S.sub,borderRadius:999,padding:"2px 9px",fontSize:12,fontWeight:800,whiteSpace:"nowrap"}}>{p.score} pts</span>
            </div>
            <div style={{fontSize:12,color:S.sub,margin:"4px 0"}}>{[p.cidade,p.uf].filter(Boolean).join("-")} · {p.telefone||"sem telefone"}{p.nota?` · ⭐ ${p.nota} (${p.avaliacoes})`:""}</div>
            {p.motivo&&<div style={{fontSize:12,color:S.ciano,marginBottom:8}}>{(p.segmento==="copos"?"🥤 ":"🍦 ")}{p.motivo}</div>}
            <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
              {wa&&<a href={wa} target="_blank" rel="noreferrer" onClick={()=>p.status==="novo"&&mudar(p,"contatado")} style={{...bt,background:"#25D366",color:"#062"}}>💬 WhatsApp</a>}
              {p.telefone&&<a href={`tel:${p.telefone_intl?"+"+p.telefone_intl:p.telefone}`} style={{...bt,background:"#ffffff14",color:S.txt}}>📞 Ligar</a>}
              {p.maps_url&&<a href={p.maps_url} target="_blank" rel="noreferrer" style={{...bt,background:"#ffffff14",color:S.txt}}>📍 Maps</a>}
              {p.site&&<a href={p.site} target="_blank" rel="noreferrer" style={{...bt,background:"#ffffff14",color:S.txt}}>🌐 Site</a>}
              {p.status!=="lead"&&<button onClick={()=>virarLead(p)} style={{...bt,background:S.verde,color:"#fff"}}>✅ Virou lead</button>}
              {p.status!=="descartado"&&<button onClick={()=>mudar(p,"descartado")} style={{...bt,background:"#EF444422",color:"#EF4444"}}>❌</button>}
              {p.status==="descartado"&&<button onClick={()=>mudar(p,"novo")} style={{...bt,background:"#ffffff14",color:S.txt}}>↩️ Voltar</button>}
            </div>
          </Card>
        );
      })}
      </div>
    </div>
  );
}

function CRM({usuario, onCriarPedido}) {
  const [leads, setLeads] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [modo, setModo] = useState("conversas");
  const [busca, setBusca] = useState("");
  const [prod, setProd] = useState("todos");
  const [classificando, setClassificando] = useState("");
  const [sel, setSel] = useState(null);

  const carregar = async () => {
    try {
      const d = await sbFetch("/crm_leads?select=*&order=ultima_msg_em.desc.nullslast&limit=500",{headers:{Prefer:""}});
      setLeads(d||[]); setErro("");
    } catch(e) { setErro(/crm_leads|relation|does not exist|404/i.test(e.message) ? "Tabelas do CRM ainda não criadas no Supabase (rodar supabase-crm.sql)." : e.message); }
    setCarregando(false);
  };
  useEffect(()=>{ carregar(); const t=setInterval(carregar,15000); return ()=>clearInterval(t); },[]);

  const largo = useLargo();
  const split = largo && modo==="conversas";
  if(sel && !split) return <LeadDetalhe lead={leads.find(l=>l.telefone===sel)||{telefone:sel}} usuario={usuario}
    onVoltar={()=>{setSel(null);carregar();}} onSalvo={carregar} onCriarPedido={onCriarPedido}/>;

  const q = busca.trim().toLowerCase();
  const bateProd = (l,f) => { const p=produtoDe(l); return f==="todos" || (f==="sem"?!p : (p===f||p==="ambos")); };
  const contProd = (f) => leads.filter(l=>bateProd(l,f)).length;
  const lista = leads.filter(l=>bateProd(l,prod)).filter(l=>!q || (l.nome||"").toLowerCase().includes(q) || (l.loja||"").toLowerCase().includes(q) || (l.telefone||"").includes(q.replace(/\D/g,"")||"§"));
  const classificar = async () => {
    const sem = leads.filter(l=>!produtoDe(l));
    for (let i=0;i<sem.length;i++) {
      setClassificando(`${i+1}/${sem.length}`);
      await fetch("/api/ia?acao=lead",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({telefone:sem[i].telefone})}).catch(()=>{});
    }
    setClassificando(""); carregar();
  };
  const naoLidas = leads.reduce((t,l)=>t+(l.nao_lidas||0),0);
  const atrasados = leads.filter(l=>l.proxima_data && l.proxima_data<=hoje() && !["fechado","perdido"].includes(l.etapa));

  return (
    <div style={{padding:16}}>
      <div style={{display:"flex",background:S.card,borderRadius:12,padding:4,marginBottom:12}}>
        {[{v:"conversas",l:`💬 Conversas${naoLidas?` (${naoLidas})`:""}`},{v:"funil",l:"📊 Funil"},{v:"prosp",l:"🎯 Prospecção"},{v:"ia",l:"🤖 IA"}].map(t=>(
          <button key={t.v} onClick={()=>setModo(t.v)} style={{flex:1,background:modo===t.v?S.verde:"none",color:modo===t.v?"#fff":S.sub,border:"none",borderRadius:9,padding:"10px 0",fontSize:14,fontWeight:800,cursor:"pointer"}}>{t.l}</button>
        ))}
      </div>
      {erro&&<Card><div style={{color:"#F59E0B",fontSize:13}}>⚠️ {erro}</div></Card>}
      {atrasados.length>0&&(
        <div style={{background:"#EF444418",border:"1px solid #EF4444",borderRadius:12,padding:"10px 14px",marginBottom:12,fontSize:13,color:S.txt}}>
          ⏰ <b>{atrasados.length}</b> follow-up{atrasados.length>1?"s":""} para hoje ou atrasado{atrasados.length>1?"s":""}: {atrasados.slice(0,4).map(l=>l.nome||telBonito(l.telefone)).join(", ")}{atrasados.length>4?"…":""}
        </div>
      )}
      {modo!=="ia"&&modo!=="prosp"&&<input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="🔍 Buscar nome, loja ou telefone"
        style={{width:"100%",boxSizing:"border-box",background:S.card,border:"1px solid "+S.borda,borderRadius:10,padding:"11px 14px",color:S.txt,fontSize:14,marginBottom:12,outline:"none"}}/>}
      {modo!=="ia"&&modo!=="prosp"&&<div style={{display:"flex",gap:6,marginBottom:12,flexWrap:"wrap",alignItems:"center"}}>
        {[{v:"todos",l:"Todos"},{v:"baldinhos",l:"🪣 Baldinhos"},{v:"copos",l:"🥤 Copos/potes"},{v:"sem",l:"❓ Sem produto"}].map(f=>(
          <button key={f.v} onClick={()=>setProd(f.v)} style={{background:prod===f.v?S.grad:S.card,color:prod===f.v?"#fff":S.sub,border:"1px solid "+(prod===f.v?"transparent":S.borda),borderRadius:999,padding:"6px 12px",fontSize:13,fontWeight:700,cursor:"pointer"}}>{f.l} <span style={{opacity:.75}}>{contProd(f.v)}</span></button>
        ))}
        {contProd("sem")>0&&<button onClick={classificar} disabled={!!classificando} style={{background:"#7C3AED",color:"#fff",border:"none",borderRadius:999,padding:"6px 12px",fontSize:13,fontWeight:700,cursor:"pointer",opacity:classificando?0.7:1}}>{classificando?`🤖 Classificando ${classificando}…`:"🤖 Classificar com IA"}</button>}
      </div>}
      {carregando&&<div style={{textAlign:"center",color:S.dim,padding:30}}>Carregando…</div>}
      {!carregando&&!erro&&leads.length===0&&<Card><div style={{color:S.dim,fontSize:13,textAlign:"center"}}>Nenhuma conversa ainda. Assim que o webhook da YCloud estiver ligado, cada mensagem nova do 99966-8902 aparece aqui sozinha.</div></Card>}

      <div style={split?{display:"grid",gridTemplateColumns:"380px 1fr",gap:16,alignItems:"start"}:{}}>
      <div style={split?{height:"calc(100vh - 190px)",overflowY:"auto",paddingRight:4}:{}}>
      {modo==="conversas" && lista.map(l=>{
        const e = etapaDe(l.etapa);
        return (
          <div key={l.telefone} onClick={()=>setSel(l.telefone)} style={{background:sel===l.telefone?"#1F2937":S.card,borderRadius:12,padding:"12px 14px",marginBottom:8,cursor:"pointer",border:"1px solid "+(sel===l.telefone?"#7C3AED":l.nao_lidas?S.verde:S.borda),display:"flex",gap:12,alignItems:"center"}}>
            <div style={{width:42,height:42,borderRadius:"50%",background:e.c+"33",color:e.c,display:"flex",alignItems:"center",justifyContent:"center",fontWeight:800,fontSize:16,flexShrink:0}}>{(l.nome||"?").trim()[0]?.toUpperCase()||"?"}</div>
            <div style={{flex:1,minWidth:0}}>
              <div style={{display:"flex",justifyContent:"space-between",gap:8}}>
                <span style={{fontWeight:700,color:S.txt,fontSize:14,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{l.nome||telBonito(l.telefone)}{l.loja?<span style={{color:S.dim,fontWeight:400}}> · {l.loja}</span>:null}</span>
                <span style={{fontSize:11,color:l.nao_lidas?S.verde:S.dim,flexShrink:0}}>{quando(l.ultima_msg_em)}</span>
              </div>
              <div style={{display:"flex",justifyContent:"space-between",gap:8,marginTop:3}}>
                <span style={{fontSize:13,color:S.sub,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{l.ultima_msg||"—"}</span>
                {l.nao_lidas>0&&<span style={{background:S.verde,color:"#fff",borderRadius:999,fontSize:11,fontWeight:800,padding:"1px 7px",flexShrink:0}}>{l.nao_lidas}</span>}
              </div>
              <div style={{fontSize:11,color:e.c,marginTop:3}}>{e.l}{l.vendedor?` · ${l.vendedor}`:""}{produtoDe(l)?<span style={{color:S.ciano}}> · {produtoDe(l)==="copos"?"🥤 Copos":produtoDe(l)==="baldinhos"?"🪣 Baldinhos":"🪣🥤 Os dois"}</span>:null}{TEMP[l.ia?.temperatura]?<span style={{color:TEMP[l.ia.temperatura].c}}> · {TEMP[l.ia.temperatura].l}</span>:null}{l.ia?.aguardando==="nos"&&!(l.ultima_msg||"").startsWith("Você:")?<span style={{color:"#F59E0B"}}> · ⏳ esperando resposta</span>:null}</div>
            </div>
          </div>
        );
      })}

      </div>
      {split && (
        <div style={{height:"calc(100vh - 190px)",overflow:"hidden",background:S.bg,border:"1px solid "+S.borda,borderRadius:16,position:"relative"}}>
          {sel ? <LeadDetalhe key={sel} painel lead={leads.find(l=>l.telefone===sel)||{telefone:sel}} usuario={usuario}
                   onVoltar={()=>{setSel(null);carregar();}} onSalvo={carregar} onCriarPedido={onCriarPedido}/>
               : <div style={{height:"100%",display:"flex",alignItems:"center",justifyContent:"center",color:S.dim,fontSize:14}}>👈 Escolha uma conversa</div>}
        </div>
      )}
      </div>
      {modo==="ia" && <PainelIA/>}
      {modo==="prosp" && <Prospeccao usuario={usuario} onVirouLead={carregar}/>}
      {modo==="funil" && ETAPAS.map(e=>{
        const g = lista.filter(l=>(l.etapa||"novo")===e.v);
        const total = g.reduce((t,l)=>t+(Number(l.valor)||0),0);
        return (
          <Card key={e.v}>
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:g.length?10:0}}>
              <span style={{fontWeight:800,color:e.c,fontSize:14}}>{e.l} <span style={{color:S.dim,fontWeight:400}}>({g.length})</span></span>
              {total>0&&<span style={{color:S.sub,fontSize:13}}>{fmt(total)}</span>}
            </div>
            {g.map(l=>(
              <div key={l.telefone} onClick={()=>setSel(l.telefone)} style={{padding:"8px 0",borderTop:"1px solid "+S.borda,cursor:"pointer",display:"flex",justifyContent:"space-between",gap:8}}>
                <div style={{minWidth:0}}>
                  <div style={{color:S.txt,fontSize:14,fontWeight:600}}>{l.nome||telBonito(l.telefone)}{l.nao_lidas?" 🟢":""}</div>
                  <div style={{color:S.dim,fontSize:12}}>{[l.loja,(INTERESSES.find(i=>i.v===l.interesse)||{}).l,l.vendedor].filter(Boolean).join(" · ")}</div>
                  {l.proxima_acao&&<div style={{fontSize:12,color:l.proxima_data&&l.proxima_data<=hoje()?"#EF4444":S.sub}}>➡️ {l.proxima_acao}{l.proxima_data?` · ${fmtD(l.proxima_data)}`:""}</div>}
                </div>
                {Number(l.valor)>0&&<span style={{color:S.verde,fontSize:13,fontWeight:700,flexShrink:0}}>{fmt(l.valor)}</span>}
              </div>
            ))}
          </Card>
        );
      })}
      <div style={{height:40}}/>
    </div>
  );
}

function LeadDetalhe({lead, usuario, onVoltar, onSalvo, onCriarPedido, painel}) {
  const largo3 = useLargo(1300);
  const [f, setF] = useState({nome:lead.nome||"",loja:lead.loja||"",cidade:lead.cidade||"",interesse:lead.interesse||"copos",etapa:lead.etapa||"novo",
    vendedor:lead.vendedor||usuario.nome||"",valor:lead.valor||"",proxima_acao:lead.proxima_acao||"",proxima_data:lead.proxima_data||"",notas:lead.notas||"",motivo_perda:lead.motivo_perda||""});
  const [msgs, setMsgs] = useState([]);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [aba, setAba] = useState("conversa");
  const [salvando, setSalvando] = useState(false);
  const fim = useRef(null);
  const set = (k)=>(v)=>setF(x=>({...x,[k]:v}));
  const [ia, setIa] = useState(lead.ia||null);
  const [analisando, setAnalisando] = useState(false);
  const [iaAberta, setIaAberta] = useState(true);
  const analisar = async () => {
    setAnalisando(true);
    try {
      const r = await fetch("/api/ia?acao=lead",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({telefone:lead.telefone})});
      const d = await r.json().catch(()=>({}));
      if(!r.ok) throw new Error(d.mensagem||("Erro "+r.status));
      setIa(d); onSalvo&&onSalvo();
    } catch(e){ alert("IA: "+e.message); }
    setAnalisando(false);
  };
  const aplicarIa = () => {
    if(!ia) return;
    const d = ia.dados||{};
    setF(x=>({...x,
      etapa: ia.etapa_sugerida||x.etapa,
      interesse: ["copos","baldinhos","ambos"].includes(ia.interesse)?ia.interesse:x.interesse,
      nome: x.nome||d.nome||"", loja: x.loja||d.loja||"", cidade: x.cidade||d.cidade||"",
      proxima_acao: ia.proxima_acao||x.proxima_acao, proxima_data: ia.proxima_data||x.proxima_data,
      notas: x.notas || (ia.resumo||""),
    }));
    setAba("dados");
  };

  const carregarMsgs = async () => {
    try { setMsgs(await sbFetch(`/crm_mensagens?telefone=eq.${lead.telefone}&select=id,direcao,origem,usuario,texto,status,criado_em&order=criado_em.asc&limit=300`,{headers:{Prefer:""}})||[]); } catch(e){}
  };
  useEffect(()=>{
    carregarMsgs();
    if(lead.nao_lidas) sbFetch(`/crm_leads?telefone=eq.${lead.telefone}`,{method:"PATCH",body:JSON.stringify({nao_lidas:0}),headers:{Prefer:"return=minimal"}}).catch(()=>{});
    const t=setInterval(carregarMsgs,8000); return ()=>clearInterval(t); // eslint-disable-next-line
  },[]);
  useEffect(()=>{ fim.current?.scrollIntoView({block:"end"}); },[msgs.length]);

  const salvar = async () => {
    setSalvando(true);
    try {
      await sbFetch(`/crm_leads?telefone=eq.${lead.telefone}`,{method:"PATCH",headers:{Prefer:"return=minimal"},
        body:JSON.stringify({...f, valor:parseFloat(String(f.valor).replace(",","."))||0, proxima_data:f.proxima_data||null})});
      onSalvo&&onSalvo();
    } catch(e){ alert("Erro ao salvar: "+e.message); }
    setSalvando(false);
  };
  const enviar = async () => {
    if(!texto.trim()) return;
    setEnviando(true);
    try {
      const r = await fetch("/api/whatsapp?acao=enviar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({telefone:lead.telefone,texto,usuario:usuario.nome})});
      const d = await r.json().catch(()=>({}));
      if(!r.ok) throw new Error(d.mensagem||("Erro "+r.status));
      setTexto(""); carregarMsgs();
    } catch(e){ alert(e.message); }
    setEnviando(false);
  };
  const aberta = janelaAberta(lead);
  const e = etapaDe(f.etapa);

  const tres = painel && largo3;
  const cartao = <CartaoIA ia={ia} aberta={tres?true:iaAberta} setAberta={setIaAberta} analisando={analisando} onAnalisar={analisar}
            onUsar={(t)=>setTexto(t)} onAplicar={aplicarIa} etapaAtual={f.etapa}/>;
  const conteudo = (
    <div style={painel?{minHeight:"100%",display:"flex",flexDirection:"column"}:{maxWidth:600,margin:"0 auto"}}>
      <div style={{background:S.card,padding:"12px 16px",display:"flex",alignItems:"center",gap:10,position:"sticky",top:0,zIndex:40,borderBottom:"1px solid "+S.borda}}>
        <button onClick={onVoltar} style={{background:"none",border:"none",color:S.txt,fontSize:22,cursor:"pointer"}}>←</button>
        <div style={{flex:1,minWidth:0}}>
          <div style={{fontWeight:800,color:S.txt,fontSize:15}}>{f.nome||telBonito(lead.telefone)}</div>
          <div style={{fontSize:12,color:S.dim}}>{telBonito(lead.telefone)} · <span style={{color:e.c}}>{e.l}</span></div>
        </div>
        <a href={`https://wa.me/${lead.telefone}`} target="_blank" rel="noreferrer" title="Abrir no WhatsApp" style={{textDecoration:"none",fontSize:20}}>💬</a>
      </div>

      <div style={{display:"flex",background:S.card,borderRadius:12,padding:4,margin:"12px 16px"}}>
        {[{v:"conversa",l:"Conversa"},{v:"dados",l:"Dados do lead"}].map(t=>(
          <button key={t.v} onClick={()=>setAba(t.v)} style={{flex:1,background:aba===t.v?S.verde:"none",color:aba===t.v?"#fff":S.sub,border:"none",borderRadius:9,padding:"9px 0",fontSize:13,fontWeight:800,cursor:"pointer"}}>{t.l}</button>
        ))}
      </div>

      {aba==="conversa" ? (
        <div style={{padding:painel?"0 16px 0":"0 16px 150px",flex:painel?1:undefined,display:painel?"flex":undefined,flexDirection:"column"}}>
          {!tres && cartao}
          {msgs.length===0&&<div style={{color:S.dim,textAlign:"center",fontSize:13,padding:30}}>Sem mensagens registradas ainda.</div>}
          {msgs.map(m=>{
            const eu = m.direcao==="saida";
            return (
              <div key={m.id} style={{display:"flex",justifyContent:eu?"flex-end":"flex-start",marginBottom:6}}>
                <div style={{maxWidth:"80%",background:eu?"linear-gradient(135deg,#1F6BFF,#2F8BFF)":S.card,color:S.txt,borderRadius:12,padding:"8px 11px",fontSize:14,whiteSpace:"pre-wrap",wordBreak:"break-word",border:"1px solid "+(eu?"#1F6BFF":S.borda)}}>
                  {m.texto}
                  <div style={{fontSize:10,color:eu?"#DCE6FF":S.dim,textAlign:"right",marginTop:3}}>
                    {eu?(m.origem==="app"?"📱 celular":m.origem==="importado"?"📥 histórico":`🖥️ ${m.usuario||"sistema"}`)+" · ":""}{new Date(m.criado_em).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}{eu&&m.status?` · ${({sent:"✓",delivered:"✓✓",read:"✓✓ lida",failed:"⚠️ falhou"})[m.status]||m.status}`:""}
                  </div>
                </div>
              </div>
            );
          })}
          <div ref={fim}/>
          {painel&&<div style={{flex:1}}/>}
          <div style={painel?{position:"sticky",bottom:0,background:S.bg,padding:"8px 0 12px",borderTop:"1px solid "+S.borda,marginTop:8}:{position:"fixed",bottom:88,left:"50%",transform:"translateX(-50%)",width:"100%",maxWidth:600,background:S.bg,padding:"8px 16px",boxSizing:"border-box",borderTop:"1px solid "+S.borda}}>
            {!aberta&&<div style={{fontSize:11,color:"#F59E0B",marginBottom:6}}>⚠️ O cliente não manda mensagem há mais de 24h. Pela regra do WhatsApp, só dá para responder pelo app do celular (ou esperar ele escrever).</div>}
            <div style={{display:"flex",gap:8}}>
              <textarea value={texto} onChange={ev=>setTexto(ev.target.value)} rows={2} placeholder="Escreva a mensagem…"
                style={{flex:1,background:S.card,border:"1px solid "+S.borda,borderRadius:10,padding:"9px 12px",color:S.txt,fontSize:14,resize:"none",outline:"none",fontFamily:"inherit"}}/>
              <button onClick={enviar} disabled={enviando||!texto.trim()} style={{background:S.verde,color:"#fff",border:"none",borderRadius:10,padding:"0 16px",fontWeight:800,cursor:"pointer",opacity:enviando||!texto.trim()?0.5:1}}>{enviando?"…":"Enviar"}</button>
            </div>
          </div>
        </div>
      ) : (
        <div style={{padding:"0 16px 100px"}}>
          <Card>
            <Sel label="Etapa do funil" value={f.etapa} onChange={set("etapa")} opts={ETAPAS.map(x=>({v:x.v,l:x.l}))}/>
            {f.etapa==="perdido"&&<Campo label="Motivo da perda" value={f.motivo_perda} onChange={set("motivo_perda")} placeholder="ex: preço, prazo, comprou de outro"/>}
            <Campo label="Nome do contato" value={f.nome} onChange={set("nome")}/>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
              <Campo label="Loja" value={f.loja} onChange={set("loja")}/>
              <Campo label="Cidade" value={f.cidade} onChange={set("cidade")}/>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
              <Sel label="Interesse" value={f.interesse} onChange={set("interesse")} opts={INTERESSES}/>
              <Campo label="Valor estimado (R$)" value={f.valor} onChange={set("valor")} type="number"/>
            </div>
            <Campo label="Vendedor responsável" value={f.vendedor} onChange={set("vendedor")}/>
            <Campo label="Próxima ação" value={f.proxima_acao} onChange={set("proxima_acao")} placeholder="ex: mandar orçamento de 4.000 potes"/>
            <Campo label="Data da próxima ação" value={f.proxima_data} onChange={set("proxima_data")} type="date"/>
            <div style={{marginBottom:13}}>
              <div style={{fontSize:12,color:S.sub,marginBottom:5,fontWeight:600,textTransform:"uppercase",letterSpacing:0.5}}>Anotações</div>
              <textarea value={f.notas} onChange={ev=>set("notas")(ev.target.value)} rows={4} style={{width:"100%",boxSizing:"border-box",background:S.card2,border:"1px solid "+S.borda,borderRadius:10,padding:"10px 14px",color:S.txt,fontSize:14,fontFamily:"inherit",outline:"none"}}/>
            </div>
            <Btn onClick={salvar} full disabled={salvando}>{salvando?"Salvando…":"💾 Salvar lead"}</Btn>
          </Card>
          <Card>
            <div style={{fontSize:13,color:S.sub,marginBottom:10}}>Fechou negócio? Crie o pedido já com o nome e o WhatsApp do cliente.</div>
            <Btn v="secondary" full onClick={()=>onCriarPedido({cliente:f.loja||f.nome, telefone:"+"+lead.telefone, interesse:f.interesse})}>➕ Criar pedido para este cliente</Btn>
          </Card>
        </div>
      )}
    </div>
  );
  if(!painel) return conteudo;
  return (
    <div style={{display:"grid",gridTemplateColumns:tres?"1fr 340px":"1fr",height:"100%"}}>
      <div style={{overflowY:"auto",height:"100%"}}>{conteudo}</div>
      {tres&&<aside style={{borderLeft:"1px solid "+S.borda,overflowY:"auto",height:"100%",padding:14,background:"#0B1748",boxSizing:"border-box"}}>
        <div style={{fontSize:11,letterSpacing:1,textTransform:"uppercase",color:S.ciano,fontWeight:800,marginBottom:10}}>🤖 Assistente IA</div>
        {cartao}
      </aside>}
    </div>
  );
}

// ── Painel de recompra (aba Copos) ──
function PainelRecompra({pedidos, onAtualizar, onSelecionar, onRepetir}) {
  const [aberto, setAberto] = useState(true);
  // só o pedido de copos mais recente de cada cliente
  const ult = {};
  pedidos.filter(ehCopos).forEach(p=>{
    const k = (String(p.telefone||"").replace(/\D/g,"").slice(-8)) || (p.cliente||"").trim().toLowerCase();
    if(!ult[k] || (p.dataPedido||"") > (ult[k].dataPedido||"")) ult[k]=p;
  });
  const itens = Object.values(ult).map(p=>({p, i:recompraInfo(p, pedidos)})).filter(x=>x.i)
    .sort((a,b)=>a.i.falta-b.i.falta);
  const urg = itens.filter(x=>x.i.nivel==="urgente"), sem = itens.filter(x=>x.i.nivel==="semana");
  if(!itens.length) return null;
  const cor = {urgente:"#EF4444", semana:"#F59E0B", ok:"#10B981"};
  const marcar = (p) => {
    const k0 = {...p.kits[0], recompra:{...(p.kits[0].recompra||{}), contatado: p.kits[0].recompra?.contatado ? "" : hoje()}};
    onAtualizar({...p, kits:[k0, ...p.kits.slice(1)]});
  };
  const zap = (p,i) => {
    const n = String(p.telefone||"").replace(/\D/g,""); const num = n.startsWith("55")||String(p.telefone).startsWith("+") ? n : "55"+n;
    window.open(`https://wa.me/${num}?text=${encodeURIComponent(msgRecompra(p,i))}`,"_blank");
  };
  return (
    <div style={{margin:"0 16px 12px",background:S.card,borderRadius:14,border:"1px solid "+(urg.length?"#EF4444":S.borda),overflow:"hidden"}}>
      <button onClick={()=>setAberto(!aberto)} style={{width:"100%",background:"none",border:"none",padding:"12px 14px",display:"flex",justifyContent:"space-between",alignItems:"center",cursor:"pointer",color:S.txt}}>
        <span style={{fontWeight:800,fontSize:14}}>🔔 Recompra {urg.length>0&&<span style={{background:"#EF4444",color:"#fff",borderRadius:999,padding:"2px 8px",fontSize:12,marginLeft:6}}>{urg.length} ligar hoje</span>}{sem.length>0&&<span style={{background:"#F59E0B",color:"#fff",borderRadius:999,padding:"2px 8px",fontSize:12,marginLeft:6}}>{sem.length} esta semana</span>}</span>
        <span style={{color:S.dim}}>{aberto?"▲":"▼"}</span>
      </button>
      {aberto&&itens.map(({p,i})=>(
        <div key={p.id} style={{padding:"10px 14px",borderTop:"1px solid "+S.borda,opacity:i.contatado?0.55:1}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
            <div onClick={()=>onSelecionar(p)} style={{cursor:"pointer",flex:1}}>
              <div style={{fontWeight:700,fontSize:14,color:S.txt}}><span style={{color:cor[i.nivel]}}>●</span> {p.cliente}</div>
              <div style={{fontSize:12,color:S.dim}}>
                {i.contatado ? `✓ Contatado em ${fmtD(i.contatado)}` :
                 i.falta<=0 ? `Chamar já · era para ${fmtD(i.agir)}` : `Chamar em ${i.falta} dia${i.falta>1?"s":""} (${fmtD(i.agir)})`}
                {" · acaba ~"}{fmtD(i.acaba)}{i.estimado?" (estimado 30 dias)":` · ${Math.round(i.mes).toLocaleString("pt-BR")}/mês${i.real?" ✓ real":""}`}
              </div>
            </div>
            <div style={{display:"flex",gap:6}}>
              <button onClick={()=>zap(p,i)} title="Chamar no WhatsApp" style={{background:"#25D36622",border:"1px solid #25D366",color:"#25D366",borderRadius:8,padding:"6px 9px",cursor:"pointer",fontSize:13,fontWeight:700}}>💬</button>
              <button onClick={()=>onRepetir(p)} title="Novo pedido igual" style={{background:S.card2,border:"1px solid "+S.borda,color:S.txt,borderRadius:8,padding:"6px 9px",cursor:"pointer",fontSize:13}}>🔁</button>
              <button onClick={()=>marcar(p)} title={i.contatado?"Desfazer":"Marcar como contatado"} style={{background:i.contatado?S.card2:"#10B98122",border:"1px solid #10B981",color:"#10B981",borderRadius:8,padding:"6px 9px",cursor:"pointer",fontSize:13,fontWeight:700}}>{i.contatado?"↺":"✓"}</button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ── LISTA PEDIDOS ─────────────────────────────────────────────────────────────
function ListaPedidos({pedidos: todos, usuario, onSelecionar, tipo="baldinhos"}) {
  const largoL = useLargo();
  const pedidos = todos.filter(p=>tipo==="copos"?ehCopos(p):!ehCopos(p));
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState("producao");

  const base = pedidos
    .filter(p=> p.cliente.toLowerCase().includes(busca.toLowerCase())||p.telefone.includes(busca));

  const lista = base.filter(p=>{
    if(filtro==="producao") return (p.statusEnvio||"aguardando")==="aguardando";
    if(filtro==="enviados") return p.statusEnvio==="enviado"||p.statusEnvio==="entregue";
    if(filtro==="pendentes") return sfin(p)==="pendente"||sfin(p)==="parcial";
    return true;
  }).sort((a,b)=>{
    if(filtro==="producao") {
      const da = diasRestantes(a.dataEnvio)||999;
      const db = diasRestantes(b.dataEnvio)||999;
      return da-db;
    }
    return new Date(b.criadoEm)-new Date(a.criadoEm);
  });

  const totalProducao = base.filter(p=>(p.statusEnvio||"aguardando")==="aguardando").length;
  const totalPendentes = base.filter(p=>sfin(p)==="pendente"||sfin(p)==="parcial").length;

  const filtros = [
    {v:"producao",l:"🔧 Em Produção", badge: totalProducao},
    {v:"enviados",l:"🚚 Enviados"},
    {v:"pendentes",l:"⚠️ Pendentes", badge: totalPendentes},
    {v:"todos",l:"📋 Todos"},
  ];

  return (
    <div>
      <div style={{padding:"0 16px 12px"}}>
        <input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="🔍 Buscar cliente ou telefone..."
          style={{width:"100%",background:S.card,border:"none",borderRadius:12,padding:"12px 16px",color:S.txt,fontSize:14,boxSizing:"border-box",outline:"none"}}/>
      </div>

      <div style={{display:"flex",gap:8,padding:"0 16px 14px",overflowX:"auto",scrollbarWidth:"none"}}>
        {filtros.map(f=>(
          <button key={f.v} onClick={()=>setFiltro(f.v)} style={{
            background:filtro===f.v?S.verde:S.card, color:filtro===f.v?"#fff":S.sub,
            border:"none",borderRadius:20,padding:"7px 14px",fontSize:12,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap",flexShrink:0,
            display:"flex",alignItems:"center",gap:5,
          }}>
            {f.l}
            {f.badge>0 && <span style={{background:filtro===f.v?"#ffffff33":"#EF444422",color:filtro===f.v?"#fff":"#EF4444",borderRadius:10,padding:"1px 6px",fontSize:11}}>{f.badge}</span>}
          </button>
        ))}
      </div>

      {lista.length===0&&(
        <div style={{textAlign:"center",padding:50,color:S.dim}}>
          <div style={{fontSize:44,marginBottom:12}}>📦</div>
          <div style={{fontWeight:600}}>Nenhum pedido encontrado</div>
          <div style={{fontSize:13,marginTop:6}}>Clique em "+ Novo" para adicionar</div>
        </div>
      )}

      <div style={largoL?{padding:"0 16px",display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(360px,1fr))",gap:"0 14px",alignItems:"start"}:{padding:"0 16px"}}>
        {lista.map(p=>{
          const sf2 = sfin(p);
          const totalPago = (p.entradas||[]).reduce((s,e)=>s+(e.valor||0),0);
          const dias = diasRestantes(p.dataEnvio);
          const cor = filtro==="producao" ? corPrazo(dias) : STATUS_FIN[sf2].cor;
          const pgtoFaltando = (sfin(p)==="pendente"||sfin(p)==="parcial") && (p.statusEnvio==="enviado"||p.statusEnvio==="entregue");
          return (
            <div key={p.id} onClick={()=>onSelecionar(p)}
              style={{background:S.card,borderRadius:16,padding:16,marginBottom:12,cursor:"pointer",borderLeft:`4px solid ${cor}`}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:6}}>
                <div style={{fontSize:16,fontWeight:700,color:S.txt}}>{p.cliente}</div>
                {filtro==="producao" && dias!==null ? (
                  <span style={{background:corPrazo(dias)+"22",color:corPrazo(dias),padding:"4px 10px",borderRadius:20,fontSize:12,fontWeight:700}}>
                    {labelPrazo(dias)}
                  </span>
                ) : (
                  <Badge label={STATUS_FIN[sf2].label} cor={STATUS_FIN[sf2].cor}/>
                )}
              </div>
              {/* ── LABEL CORRETO NA LISTA: Automação Avulso para tam:7 ── */}
              <div style={{fontSize:13,color:S.sub,marginBottom:8}}>
                {resumoItens(p)}
              </div>
              {pgtoFaltando && (
                <div style={{background:"#EF444422",borderRadius:8,padding:"6px 10px",marginBottom:8,fontSize:12,color:"#EF4444",fontWeight:600}}>
                  ⚠️ Pagamento pendente — {fmt(p.totalFinal - totalPago)} a receber
                </div>
              )}
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <div style={{fontSize:13}}>
                  <span style={{color:S.dim}}>Pago: </span>
                  <span style={{color:"#10B981",fontWeight:700}}>{fmt(totalPago)}</span>
                  <span style={{color:S.dim}}> / {fmt(p.totalFinal)}</span>
                </div>
                {filtro!=="producao" && <Badge label={STATUS_ENV[p.statusEnvio||"aguardando"].label} cor={STATUS_ENV[p.statusEnvio||"aguardando"].cor}/>}
                {filtro==="producao" && p.dataEnvio && <span style={{fontSize:12,color:S.dim}}>Prev: {fmtD(p.dataEnvio)}</span>}
              </div>
              <div style={{fontSize:12,color:S.dim,marginTop:8}}>
                {fmtD(p.dataPedido)} · Tel: {p.telefone} · {p.vendedor}
              </div>
            </div>
          );
        })}
      </div>
      <div style={{height:100}}/>
    </div>
  );
}

// ── DASHBOARD ─────────────────────────────────────────────────────────────────
function Dashboard({pedidos: todos, usuario}) {
  const [tipoRel, setTipoRel] = useState("baldinhos");
  const pedidos = todos.filter(p=>tipoRel==="todos"?true:tipoRel==="copos"?ehCopos(p):!ehCopos(p));
  const [periodo, setPeriodo] = useState("mes");
  const [dataInicio, setDataInicio] = useState("");
  const [dataFim, setDataFim] = useState("");
  const agora = new Date();

  // ── FILTRO POR data_pedido (corrigido — antes usava criadoEm) ────────────
  const filtrar = (p) => {
    const d = new Date((p.dataPedido||p.criadoEm)+"T00:00:00");
    if(periodo==="personalizado") {
      const ini = dataInicio ? new Date(dataInicio+"T00:00:00") : null;
      const fim = dataFim   ? new Date(dataFim+"T23:59:59")    : null;
      if(ini && d < ini) return false;
      if(fim && d > fim) return false;
      return true;
    }
    if(periodo==="mes") return d.getMonth()===agora.getMonth()&&d.getFullYear()===agora.getFullYear();
    if(periodo==="ano") return d.getFullYear()===agora.getFullYear();
    return true;
  };

  const lista = (usuario.role==="admin"?pedidos:pedidos.filter(p=>p.vendedor===usuario.nome)).filter(filtrar);
  const fat = lista.reduce((s,p)=>s+p.totalFinal,0);
  const recebido = lista.reduce((s,p)=>s+(p.entradas||[]).reduce((ss,e)=>ss+e.valor,0),0);
  const aReceber = fat-recebido;
  const totalKits = lista.reduce((s,p)=>s+p.kits.filter(k=>k.cat!=="copo").reduce((ss,k)=>ss+k.qtd,0),0);
  const totalCopos = lista.reduce((s,p)=>s+p.kits.filter(k=>k.cat==="copo").reduce((ss,k)=>ss+(Number(k.qtd)||0),0),0);
  const porCopo = PRODUTOS_COPOS.map(x=>({
    l:x.l,
    qtd: lista.reduce((s,p)=>s+p.kits.filter(k=>k.cat==="copo"&&k.prod===x.v).reduce((ss,k)=>ss+(Number(k.qtd)||0),0),0),
    fat: lista.reduce((s,p)=>s+p.kits.filter(k=>k.cat==="copo"&&k.prod===x.v).reduce((ss,k)=>ss+valorItem(k),0),0),
  })).filter(x=>x.qtd>0);
  const descTotal = lista.reduce((s,p)=>s+(p.descVal||0),0);
  const agEnvio = lista.filter(p=>(p.statusEnvio||"aguardando")==="aguardando").length;
  const agPgto = lista.filter(p=>sfin(p)==="parcial").length;

  // ── POR KIT: agora inclui tam:7 (Automação Avulso) ───────────────────────
  const porKit = [1,2,3,4,5,6,7].map(n=>({
    n,
    qtd: lista.reduce((s,p)=>s+p.kits.filter(k=>k.tam===n).reduce((ss,k)=>ss+k.qtd,0),0),
    fat: lista.reduce((s,p)=>s+p.kits.filter(k=>k.tam===n).reduce((ss,k)=>ss+(PRECOS_KIT[n]||0)*k.qtd,0),0),
  })).filter(k=>k.qtd>0);

  const porVendedor = usuario.role==="admin"
    ? Object.values(USUARIOS).map(u=>({
        nome:u.nome,
        kits:lista.filter(p=>p.vendedor===u.nome).reduce((s,p)=>s+p.kits.filter(k=>k.cat!=="copo").reduce((ss,k)=>ss+k.qtd,0),0),
        copos:lista.filter(p=>p.vendedor===u.nome).reduce((s,p)=>s+p.kits.filter(k=>k.cat==="copo").reduce((ss,k)=>ss+(Number(k.qtd)||0),0),0),
        fat:lista.filter(p=>p.vendedor===u.nome).reduce((s,p)=>s+p.totalFinal,0),
      })).filter(v=>v.fat>0)
    : [];

  return (
    <div style={{padding:16}}>
      <div style={{display:"flex",background:S.card,borderRadius:12,padding:4,marginBottom:12}}>
        {[{v:"baldinhos",l:"🪣 Baldinhos"},{v:"copos",l:"🥤 Copos"},{v:"todos",l:"Σ Tudo"}].map(t=>(
          <button key={t.v} onClick={()=>setTipoRel(t.v)} style={{flex:1,background:tipoRel===t.v?S.verde:"none",color:tipoRel===t.v?"#fff":S.sub,border:"none",borderRadius:9,padding:"9px 0",fontSize:13,fontWeight:700,cursor:"pointer"}}>{t.l}</button>
        ))}
      </div>
      <div style={{display:"flex",gap:8,marginBottom:12,flexWrap:"wrap"}}>
        {[{v:"mes",l:"Este mês"},{v:"ano",l:"Este ano"},{v:"tudo",l:"Tudo"},{v:"personalizado",l:"📅 Período"}].map(f=>(
          <button key={f.v} onClick={()=>setPeriodo(f.v)} style={{
            background:periodo===f.v?S.verde:S.card,color:periodo===f.v?"#fff":S.sub,
            border:"none",borderRadius:20,padding:"8px 18px",fontSize:13,fontWeight:700,cursor:"pointer",
          }}>{f.l}</button>
        ))}
      </div>
      {periodo==="personalizado"&&(
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:16}}>
          <div>
            <div style={{fontSize:11,color:S.dim,marginBottom:4,fontWeight:600,textTransform:"uppercase"}}>De</div>
            <input type="date" value={dataInicio} onChange={e=>setDataInicio(e.target.value)}
              style={{width:"100%",background:S.card,border:"1px solid "+S.borda,borderRadius:10,padding:"10px 12px",color:S.txt,fontSize:14,boxSizing:"border-box"}}/>
          </div>
          <div>
            <div style={{fontSize:11,color:S.dim,marginBottom:4,fontWeight:600,textTransform:"uppercase"}}>Até</div>
            <input type="date" value={dataFim} onChange={e=>setDataFim(e.target.value)}
              style={{width:"100%",background:S.card,border:"1px solid "+S.borda,borderRadius:10,padding:"10px 12px",color:S.txt,fontSize:14,boxSizing:"border-box"}}/>
          </div>
        </div>
      )}

      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(200px,1fr))",gap:12,marginBottom:14}}>
        {[
          {l:"Faturamento",v:fmt(fat),c:S.verde},
          {l:"Recebido",v:fmt(recebido),c:"#10B981"},
          {l:"A receber",v:fmt(aReceber),c:"#F59E0B"},
          tipoRel==="copos" ? {l:"Copos vendidos",v:totalCopos.toLocaleString("pt-BR"),c:"#3B82F6"}
            : tipoRel==="todos" ? {l:"Kits · Copos",v:`${totalKits} · ${totalCopos.toLocaleString("pt-BR")}`,c:"#3B82F6"}
            : {l:"Kits vendidos",v:totalKits,c:"#3B82F6"},
        ].map((c,i)=>(
          <div key={i} style={{background:S.card,borderRadius:16,padding:16}}>
            <div style={{fontSize:12,color:S.dim,marginBottom:6}}>{c.l}</div>
            <div style={{fontSize:20,fontWeight:800,color:c.c}}>{c.v}</div>
          </div>
        ))}
      </div>

      {usuario.role==="admin"&&(
        <>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(200px,1fr))",gap:12,marginBottom:14}}>
            <div style={{background:S.card,borderRadius:16,padding:16}}>
              <div style={{fontSize:12,color:S.dim,marginBottom:6}}>Ag. envio</div>
              <div style={{fontSize:26,fontWeight:800,color:"#EF4444"}}>{agEnvio}</div>
            </div>
            <div style={{background:S.card,borderRadius:16,padding:16}}>
              <div style={{fontSize:12,color:S.dim,marginBottom:6}}>Ag. 2ª parcela</div>
              <div style={{fontSize:26,fontWeight:800,color:"#F59E0B"}}>{agPgto}</div>
            </div>
          </div>

          <Card>
            <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:10,textTransform:"uppercase",letterSpacing:1}}>Descontos dados</div>
            <div style={{fontSize:22,fontWeight:800,color:"#EF4444"}}>{fmt(descTotal)}</div>
            <div style={{fontSize:13,color:S.dim,marginTop:4}}>{fat>0?((descTotal/(fat+descTotal))*100).toFixed(1):0}% do faturamento bruto</div>
          </Card>

          <Card>
            <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>🚚 Fretes</div>
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:8,fontSize:14}}>
              <span style={{color:S.sub}}>Total cobrado</span>
              <span style={{color:S.txt,fontWeight:700}}>{fmt(lista.reduce((s,p)=>s+(p.frete||0),0))}</span>
            </div>
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:8,fontSize:14}}>
              <span style={{color:S.sub}}>Já recebido</span>
              <span style={{color:"#10B981",fontWeight:700}}>{fmt(lista.filter(p=>p.fretePago).reduce((s,p)=>s+(p.frete||0),0))}</span>
            </div>
            <div style={{display:"flex",justifyContent:"space-between",fontSize:14,borderTop:"1px solid "+S.borda,paddingTop:8}}>
              <span style={{color:S.sub}}>A receber</span>
              <span style={{color:"#F59E0B",fontWeight:700}}>{fmt(lista.filter(p=>!p.fretePago&&(p.statusEnvio==="enviado"||p.statusEnvio==="entregue")&&(p.frete||0)>0).reduce((s,p)=>s+(p.frete||0),0))}</span>
            </div>
          </Card>

          <Card>
            <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>Por vendedor</div>
            {porVendedor.length===0&&<div style={{fontSize:13,color:S.dim}}>Sem dados</div>}
            {porVendedor.map((v,i)=>(
              <div key={i} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"9px 0",borderBottom:i<porVendedor.length-1?"1px solid "+S.borda:"none"}}>
                <div>
                  <div style={{fontSize:14,fontWeight:600,color:S.txt}}>{v.nome}</div>
                  <div style={{fontSize:12,color:S.dim}}>{[v.kits?v.kits+" kits":"",v.copos?v.copos.toLocaleString("pt-BR")+" copos":""].filter(Boolean).join(" · ")}</div>
                </div>
                <div style={{fontSize:15,fontWeight:700,color:S.verde}}>{fmt(v.fat)}</div>
              </div>
            ))}
          </Card>
        </>
      )}

      {tipoRel!=="baldinhos"&&(
      <Card>
        <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>Por produto (copos e potes)</div>
        {porCopo.length===0&&<div style={{fontSize:13,color:S.dim}}>Sem dados no período</div>}
        {porCopo.map((k,i)=>(
          <div key={i} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"9px 0",borderBottom:i<porCopo.length-1?"1px solid "+S.borda:"none"}}>
            <div>
              <div style={{fontSize:14,fontWeight:600,color:S.txt}}>{k.l}</div>
              <div style={{fontSize:12,color:S.dim}}>{k.qtd.toLocaleString("pt-BR")} unidades · média {fmt(k.qtd?k.fat/k.qtd:0)}/un</div>
            </div>
            <div style={{fontSize:15,fontWeight:700,color:S.verde}}>{fmt(k.fat)}</div>
          </div>
        ))}
      </Card>
      )}
      {tipoRel!=="copos"&&
      <Card>
        <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>Por tipo de kit</div>
        {porKit.length===0&&<div style={{fontSize:13,color:S.dim}}>Sem dados no período</div>}
        {porKit.map((k,i)=>(
          <div key={i} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"9px 0",borderBottom:i<porKit.length-1?"1px solid "+S.borda:"none"}}>
            <div>
              {/* ── LABEL CORRETO NO RELATÓRIO ── */}
              <div style={{fontSize:14,fontWeight:600,color:S.txt}}>{KIT_LABEL(k.n)}</div>
              <div style={{fontSize:12,color:S.dim}}>{k.qtd} unidades</div>
            </div>
            <div style={{fontSize:15,fontWeight:700,color:S.verde}}>{fmt(k.fat)}</div>
          </div>
        ))}
      </Card>}
      <div style={{height:100}}/>
    </div>
  );
}

// ── NF-e AVULSA ──────────────────────────────────────────────────────────────
// Transportadoras já cadastradas (dados tirados das notas anteriores)
const TRANSPORTADORAS_PADRAO = [
  { nome:"EXPRESSO SAO MIGUEL S/A", cnpj:"00428307000198", ie:"252936787", endereco:"AC PLINIO ARLINDO DE NES", municipio:"Chapeco", uf:"SC" },
];
const lerTransportadoras = () => {
  try { const extra = JSON.parse(localStorage.getItem("transportadoras_ms")||"[]");
    const todas = [...TRANSPORTADORAS_PADRAO];
    extra.forEach(t=>{ if(!todas.some(x=>x.cnpj===t.cnpj)) todas.push(t); });
    return todas;
  } catch(e){ return [...TRANSPORTADORAS_PADRAO]; }
};
const salvarTransportadora = (t) => {
  try { if(!t.cnpj || TRANSPORTADORAS_PADRAO.some(x=>x.cnpj===t.cnpj)) return;
    const extra = JSON.parse(localStorage.getItem("transportadoras_ms")||"[]").filter(x=>x.cnpj!==t.cnpj);
    extra.push(t); localStorage.setItem("transportadoras_ms", JSON.stringify(extra));
  } catch(e){}
};
const TRANSP_VAZIA = { nome:"", cnpj:"", ie:"", endereco:"", municipio:"", uf:"" };

function NfeAvulsa() {
  const [razao, setRazao] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [ie, setIe] = useState("");
  const [email, setEmail] = useState("");
  const [cep, setCep] = useState("");
  const [logradouro, setLogradouro] = useState("");
  const [numero, setNumero] = useState("");
  const [bairro, setBairro] = useState("");
  const [cidade, setCidade] = useState("");
  const [uf, setUf] = useState("");
  const [valor, setValor] = useState("");
  const [descricao, setDescricao] = useState("Kit Automatico");
  const [formaPgto, setFormaPgto] = useState("pix");
  const [emitindo, setEmitindo] = useState(false);
  const [statusNfe, setStatusNfe] = useState("");
  const [linkNfe, setLinkNfe] = useState("");
  const [txtWhats, setTxtWhats] = useState("");
  const [extraindo, setExtraindo] = useState(false);
  const [qtd, setQtd] = useState("1");
  const [refAtual, setRefAtual] = useState("");
  // Transporte
  const [comTransp, setComTransp] = useState(false);
  const [listaTransp, setListaTransp] = useState(lerTransportadoras);
  const [transp, setTransp] = useState({...TRANSPORTADORAS_PADRAO[0]});
  const [escolhaTransp, setEscolhaTransp] = useState(TRANSPORTADORAS_PADRAO[0].cnpj);
  const [modFrete, setModFrete] = useState("0");
  const [volQtd, setVolQtd] = useState("1");
  const [volEspecie, setVolEspecie] = useState("");
  const [volMarca, setVolMarca] = useState("");
  const [volNum, setVolNum] = useState("");
  const [pesoBruto, setPesoBruto] = useState("");
  const [pesoLiquido, setPesoLiquido] = useState("");
  const setT = (campo) => (v) => setTransp(t=>({...t,[campo]:v}));
  const escolherTransp = (cnpjEscolhido) => {
    setEscolhaTransp(cnpjEscolhido);
    if(cnpjEscolhido==="nova") setTransp({...TRANSP_VAZIA});
    else { const t = listaTransp.find(x=>x.cnpj===cnpjEscolhido); if(t) setTransp({...t}); }
  };

  const consultar = async () => {
    if(!refAtual) return;
    setEmitindo(true);
    try {
      const resp = await fetch("/api/nfe?ref="+refAtual);
      const data = await resp.json();
      setStatusNfe(data.status||"");
      if(data.caminho_danfe) setLinkNfe(data.caminho_danfe);
      if(data.status==="erro_autorizacao") alert("Recusada pela SEFAZ:\n"+(data.mensagem_sefaz||JSON.stringify(data.erros||data)));
    } catch(e){ alert("Erro: "+e.message); }
    setEmitindo(false);
  };

  const extrairDados = async () => {
    if(!txtWhats.trim()) return alert("Cole o texto primeiro!");
    setExtraindo(true);
    try {
      const resp = await fetch("/api/extrair", {
        method: "POST",
        headers: {"Content-Type":"application/json"},
        body: JSON.stringify({ texto: txtWhats })
      });
      const parsed = await resp.json();
      if(parsed.erro) throw new Error(parsed.erro);
      if(parsed.razao)      setRazao(parsed.razao);
      if(parsed.cnpj)       setCnpj(parsed.cnpj);
      if(parsed.email)      setEmail(parsed.email);
      if(parsed.cep)        setCep(parsed.cep);
      if(parsed.logradouro) setLogradouro(parsed.logradouro);
      if(parsed.numero)     setNumero(parsed.numero);
      if(parsed.bairro)     setBairro(parsed.bairro);
      if(parsed.cidade)     setCidade(parsed.cidade);
      if(parsed.uf)         setUf(parsed.uf);
      if(parsed.ie)         setIe(parsed.ie);
      setTxtWhats("");
    } catch(e) { alert("Erro ao extrair. Preencha manualmente."); }
    setExtraindo(false);
  };

  const emitir = async () => {
    if(!cnpj || !razao) return alert("Preencha pelo menos Razão Social e CPF/CNPJ!");
    if(!valor || parseFloat(valor) <= 0) return alert("Informe o valor da nota!");
    if(comTransp){
      if(!transp.nome || transp.cnpj.replace(/\D/g,"").length!==14) return alert("Preencha o nome e o CNPJ (14 números) da transportadora!");
      if(!pesoBruto || !volQtd) return alert("Informe a quantidade de volumes e o peso bruto!");
    }
    const resumoTransp = comTransp ? `\nTransportadora: ${transp.nome}\nVolumes: ${volQtd} · Peso bruto: ${pesoBruto} kg` : "";
    if(!window.confirm(`Confirma emissão de NF-e avulsa\n\nDestinatário: ${razao}\nValor: R$ ${parseFloat(valor).toLocaleString("pt-BR", {minimumFractionDigits:2})}${resumoTransp}\n\nEsta nota terá VALOR FISCAL.`)) return;
    setEmitindo(true);
    setStatusNfe("");
    setLinkNfe("");
    try {
      const refAvulsa = `avulsa_${Date.now()}`;
      const resp = await fetch("/api/nfe", {
        method: "POST",
        headers: {"Content-Type":"application/json"},
        body: JSON.stringify({pedido:{
          id: refAvulsa,
          kits: [{tam: 1, qtd: 1, volt: "220v"}],
          totalFinal: parseFloat(valor),
          descricaoCustom: descricao,
          clienteRazao: razao,
          clienteCnpj: cnpj.replace(/\D/g,""),
          clienteEmail: email,
          clienteCep: cep,
          clienteLogradouro: logradouro,
          clienteNumero: numero,
          clienteBairro: bairro,
          clienteCidade: cidade,
          clienteUf: uf || "SC",
          clienteIe: ie,
          formaPgto: formaPgto,
          avulsa: true,
          valorAvulso: parseFloat(valor),
          descricaoAvulsa: descricao,
          qtdAvulsa: parseInt(qtd)||1,
          ...(comTransp ? { transporte: {
            ...transp, modalidade: modFrete,
            quantidade: volQtd, especie: volEspecie, marca: volMarca, numeracao: volNum,
            pesoBruto, pesoLiquido: pesoLiquido || pesoBruto,
          }} : {}),
        }})
      });
      const data = await resp.json();
      if(resp.status===200||resp.status===201||resp.status===202) {
        setStatusNfe(data.status||"processando");
        if(data.caminho_danfe) setLinkNfe(data.caminho_danfe);
        setRefAtual(data.ref||"");
        if(comTransp){ salvarTransportadora({...transp, cnpj:transp.cnpj.replace(/\D/g,"")}); setListaTransp(lerTransportadoras()); }
        alert("✅ NF-e enviada à SEFAZ!\n\nAguarde alguns segundos e clique em 🔄 Consultar status.");
      } else {
        const detErros = data.erros&&data.erros.length>0 ? "\n\nDetalhes:\n"+data.erros.map(e=>"• "+(e.codigo||"")+": "+(e.mensagem||JSON.stringify(e))).join("\n") : "";
        alert("Erro: "+(data.mensagem||data.erro||JSON.stringify(data))+detErros);
      }
    } catch(e){ alert("Erro: "+e.message); }
    setEmitindo(false);
  };

  return (
    <div style={{padding:16,paddingBottom:100}}>
      <div style={{fontSize:16,fontWeight:800,color:S.verde,marginBottom:16,textTransform:"uppercase",letterSpacing:1}}>🧾 Emissão Avulsa de NF-e</div>

      <Card>
        <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:10,textTransform:"uppercase",letterSpacing:1}}>📋 Colar dados do WhatsApp</div>
        <textarea value={txtWhats} onChange={e=>setTxtWhats(e.target.value)}
          placeholder={"Cole aqui os dados do cliente enviados pelo WhatsApp..."}
          style={{width:"100%",background:S.card2,border:"1px solid "+S.borda,borderRadius:10,padding:"11px 14px",color:S.txt,fontSize:13,minHeight:80,boxSizing:"border-box",outline:"none",resize:"vertical",marginBottom:10}}/>
        <Btn onClick={extrairDados} v="primary" full disabled={extraindo}>
          {extraindo?"⏳ Extraindo...":"✨ Preencher automaticamente"}
        </Btn>
      </Card>

      <Card>
        <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>Destinatário</div>
        <Campo label="Razão Social / Nome completo" value={razao} onChange={setRazao} placeholder="Nome ou Razão Social"/>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
          <Campo label="CPF ou CNPJ (só números)" value={cnpj} onChange={setCnpj} placeholder="00000000000"/>
          <Campo label="IE (se tiver)" value={ie} onChange={setIe} placeholder="Opcional"/>
        </div>
        <Campo label="Email" value={email} onChange={setEmail} placeholder="email@cliente.com" type="email"/>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
          <div style={{marginBottom:13}}>
            <div style={{fontSize:12,color:S.sub,marginBottom:5,fontWeight:600,textTransform:"uppercase",letterSpacing:0.5}}>CEP</div>
            <div style={{display:"flex",gap:8}}>
              <input value={cep||""} onChange={async e=>{
                setCep(e.target.value);
                const c = e.target.value.replace(/\D/g,'');
                if(c.length===8){
                  try{const r=await fetch(`https://viacep.com.br/ws/${c}/json/`);const d=await r.json();
                  if(!d.erro){setLogradouro(d.logradouro||"");setBairro(d.bairro||"");setCidade(d.localidade||"");setUf(d.uf||"");}}catch(e){}
                }
              }} placeholder="00000-000"
                style={{flex:1,background:S.card2,border:"1px solid "+S.borda,borderRadius:10,padding:"11px 14px",color:S.txt,fontSize:14,outline:"none"}}/>
            </div>
          </div>
          <Campo label="Número" value={numero} onChange={setNumero} placeholder="123"/>
        </div>
        <Campo label="Logradouro" value={logradouro} onChange={setLogradouro} placeholder="Rua, Av..."/>
        <Campo label="Bairro" value={bairro} onChange={setBairro} placeholder="Bairro"/>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
          <Campo label="Cidade" value={cidade} onChange={setCidade} placeholder="Cidade"/>
          <Campo label="UF" value={uf} onChange={setUf} placeholder="SC"/>
        </div>
      </Card>

      <Card>
        <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:12,textTransform:"uppercase",letterSpacing:1}}>Nota Fiscal</div>
        <Campo label="Descrição do produto/serviço" value={descricao} onChange={setDescricao} placeholder="Kit 4 Baldes Automatico 220v"/>
        <div style={{display:"grid",gridTemplateColumns:"1fr 2fr",gap:10}}>
          <Campo label="Quantidade" value={qtd} onChange={setQtd} type="number" placeholder="1"/>
          <Campo label="Valor TOTAL da nota (R$)" value={valor} onChange={setValor} type="number" placeholder="0,00"/>
        </div>
        <Sel label="Forma de pagamento" value={formaPgto} onChange={setFormaPgto}
          opts={[{v:"pix",l:"PIX"},{v:"cartao",l:"Cartão"},{v:"boleto",l:"Boleto"}]}/>
      </Card>

      <Card>
        <label style={{display:"flex",alignItems:"center",gap:10,cursor:"pointer"}}>
          <input type="checkbox" checked={comTransp} onChange={e=>setComTransp(e.target.checked)} style={{width:20,height:20,accentColor:S.verde}}/>
          <span style={{fontSize:12,fontWeight:700,color:S.verde,textTransform:"uppercase",letterSpacing:1}}>🚚 Enviar por transportadora</span>
        </label>
        {comTransp&&(
          <div style={{marginTop:14}}>
            <Sel label="Transportadora" value={escolhaTransp} onChange={escolherTransp}
              opts={[...listaTransp.map(t=>({v:t.cnpj,l:t.nome})),{v:"nova",l:"➕ Outra transportadora"}]}/>
            <Campo label="Razão social" value={transp.nome} onChange={setT("nome")} placeholder="Nome da transportadora"/>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
              <Campo label="CNPJ (só números)" value={transp.cnpj} onChange={setT("cnpj")} placeholder="00000000000000"/>
              <Campo label="Inscrição estadual" value={transp.ie} onChange={setT("ie")} placeholder="Opcional"/>
            </div>
            <Campo label="Endereço" value={transp.endereco} onChange={setT("endereco")} placeholder="Rua, número"/>
            <div style={{display:"grid",gridTemplateColumns:"2fr 1fr",gap:10}}>
              <Campo label="Município" value={transp.municipio} onChange={setT("municipio")} placeholder="Cidade"/>
              <Campo label="UF" value={transp.uf} onChange={setT("uf")} placeholder="SC"/>
            </div>
            <Sel label="Frete por conta" value={modFrete} onChange={setModFrete}
              opts={[{v:"0",l:"0 - Remetente (CIF) — a Machado paga"},{v:"1",l:"1 - Destinatário (FOB) — o cliente paga"},{v:"2",l:"2 - Terceiros"},{v:"9",l:"9 - Sem frete"}]}/>
            <div style={{fontSize:12,fontWeight:700,color:S.verde,margin:"6px 0 10px",textTransform:"uppercase",letterSpacing:1}}>📦 Volumes</div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
              <Campo label="Quantidade de volumes" value={volQtd} onChange={setVolQtd} type="number" placeholder="1"/>
              <Campo label="Espécie" value={volEspecie} onChange={setVolEspecie} placeholder="Ex.: CAIXA"/>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
              <Campo label="Peso bruto (kg)" value={pesoBruto} onChange={setPesoBruto} type="number" placeholder="5,000"/>
              <Campo label="Peso líquido (kg)" value={pesoLiquido} onChange={setPesoLiquido} type="number" placeholder="Igual ao bruto"/>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
              <Campo label="Marca" value={volMarca} onChange={setVolMarca} placeholder="Opcional"/>
              <Campo label="Numeração" value={volNum} onChange={setVolNum} placeholder="Opcional"/>
            </div>
          </div>
        )}
      </Card>

      {statusNfe&&(
        <Card>
          <div style={{fontSize:12,fontWeight:700,color:S.verde,marginBottom:8,textTransform:"uppercase",letterSpacing:1}}>Status</div>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}>
            <div style={{fontSize:14,fontWeight:700,color:statusNfe==="autorizado"?S.verde:statusNfe==="erro_autorizacao"?"#F87171":"#FBBF24"}}>
              {({autorizado:"Autorizada",erro_autorizacao:"Recusada pela SEFAZ",processando_autorizacao:"Processando..."})[statusNfe]||statusNfe}
            </div>
            {refAtual&&<Btn onClick={consultar} disabled={emitindo}>🔄 Consultar status</Btn>}
          </div>
          {linkNfe&&<a href={linkNfe} target="_blank" rel="noreferrer" style={{fontSize:13,color:"#3B82F6",display:"block",marginTop:8}}>📄 Ver DANFE</a>}
        </Card>
      )}

      <Btn onClick={emitir} v="primary" sz="lg" full disabled={emitindo}>
        {emitindo?"⏳ Emitindo...":"🧾 Emitir NF-e"}
      </Btn>
    </div>
  );
}

// ── APP ───────────────────────────────────────────────────────────────────────
export default function App() {
  const largoApp = useLargo();
  useEffect(()=>{ document.body.style.margin="0"; document.body.style.background=S.bg; document.body.style.fontFamily="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif"; },[]);
  const [usuario, setUsuario] = useState(null);
  const [pedidos, setPedidos] = useState([]);
  const [tela, setTela] = useState("pedidos");
  const [subTela, setSubTela] = useState(null);
  const [pedSel, setPedSel] = useState(null);
  const [loading, setLoading] = useState(true);
  const [aba, setAba] = useState("baldinhos");
  const [repetir, setRepetir] = useState(null);
  const repetirPedido = (p) => {
    const {id, entradas, rastreio, rastreioEventos, rastreioEtapa, rastreioAtualizado, statusEnvio, frete, criadoEm, nfe, nfeRef, nfeStatus, ...resto} = p;
    const kits = p.kits.map((k,i)=>i===0?{...k, recompra:{...(k.recompra||{}), contatado:""}}:k);
    setRepetir({...resto, kits, dataPedido:hoje(), dataEnvio:"", entradas:[], statusEnvio:"aguardando"});
    setAba("copos"); setTela("pedidos"); setSubTela("novo");
  };
  const pedSelRef = useRef(null);

  useEffect(()=>{ carregarDados().then(p=>{setPedidos(p);setLoading(false);}); },[]);

  const salvar = async (lista) => { setPedidos(lista); await salvarDados(lista); };

  const onSalvarPedido = async (p) => {
    const lista = pedidos.find(x=>x.id===p.id) ? pedidos.map(x=>x.id===p.id?p:x) : [p,...pedidos];
    setPedidos(lista);
    localStorage.setItem("pedidos_ms", JSON.stringify(lista));
    setSubTela(null);
    setPedSel(null);
    pedSelRef.current = null;
    let tentativas = 0;
    while (tentativas < 3) {
      try {
        await salvarPedido(p);
        break;
      } catch(e) {
        tentativas++;
        console.error(`Tentativa ${tentativas} salvar pedido:`, e);
        if (tentativas < 3) await new Promise(r => setTimeout(r, 1000 * tentativas));
      }
    }
  };

  const deletarPedido = async (id) => {
    if(!window.confirm("Tem certeza que deseja excluir este pedido? Esta ação não pode ser desfeita.")) return;
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=eq.${id}`, {
        method: "DELETE",
        headers: {
          "apikey": SUPABASE_KEY,
          "Authorization": `Bearer ${SUPABASE_KEY}`,
        },
      });
    } catch(e) { console.error("Erro ao deletar:", e); }
    const lista = pedidos.filter(x => x.id !== id);
    setPedidos(lista);
    localStorage.setItem("pedidos_ms", JSON.stringify(lista));
    setSubTela(null);
    setPedSel(null);
    pedSelRef.current = null;
  };

  const onAtualizar = async (p) => {
    pedSelRef.current = p;
    setPedSel(p);
    setPedidos(prev => {
      const lista = prev.map(x => x.id===p.id ? p : x);
      localStorage.setItem("pedidos_ms", JSON.stringify(lista));
      return lista;
    });
    let tentativas = 0;
    let salvoOk = false;
    while (tentativas < 3) {
      try {
        await salvarPedido(p);
        salvoOk = true;
        break;
      } catch(e) {
        tentativas++;
        console.error(`Tentativa ${tentativas} falhou:`, e.message);
        if (tentativas < 3) await new Promise(r => setTimeout(r, 1500));
      }
    }
    if (!salvoOk) {
      alert("⚠️ ATENÇÃO: Não foi possível salvar no servidor.\n\nOs dados estão salvos localmente neste dispositivo, mas podem ser perdidos se você limpar o cache ou acessar de outro aparelho.\n\nTente novamente em alguns segundos.");
    }
  };

  if(!usuario) return <Login onLogin={setUsuario}/>;

  const pedidoAtivo = pedSel || pedSelRef.current;

  const sub = subTela==="novo" ? <FormPedido usuario={usuario} tipo={aba} onSalvar={(p)=>{setRepetir(null);onSalvarPedido(p);}} onCancelar={()=>{setRepetir(null);setSubTela(null);}} pedidoInicial={repetir||undefined}/>
    : (subTela==="editar"&&pedidoAtivo) ? <FormPedido usuario={usuario} pedidoInicial={pedidoAtivo} onSalvar={onSalvarPedido} onCancelar={()=>setSubTela(null)}/>
    : (subTela==="detalhe"&&pedidoAtivo) ? <DetalhePedido pedido={pedidoAtivo} onVoltar={()=>{setSubTela(null);setPedSel(null);pedSelRef.current=null;}} onAtualizar={onAtualizar} onEditar={()=>setSubTela("editar")} onDeletar={deletarPedido} usuario={usuario} todos={pedidos}/>
    : null;
  if(sub && !largoApp) return sub;

  const NAV = [
          {id:"pedidos",icon:"📦",l:"Pedidos"},
          {id:"crm",icon:"💬",l:"CRM"},
          ...(usuario.role==="admin"?[{id:"assistente",icon:"🤖",l:"Assistente"}]:[]),
          ...(usuario.role==="admin"?[{id:"dashboard",icon:"📊",l:"Relatórios"}]:[]),
          ...(usuario.role==="admin"?[{id:"nfeavulsa",icon:"🧾",l:"NF-e"}]:[]),
        ];
  const conteudo = (
      <div style={{paddingBottom:96}}>
        {loading ? (
          <div style={{textAlign:"center",padding:60,color:S.dim}}>
            <div style={{fontSize:40,marginBottom:12}}>⏳</div>
            <div>Carregando...</div>
          </div>
        ) : (
          <>
            {tela==="pedidos"&&(
              <>
                <div style={{display:"flex",background:S.card,borderRadius:12,padding:4,margin:"12px 16px"}}>
                  {[{v:"baldinhos",l:"🪣 Baldinhos"},{v:"copos",l:"🥤 Copos"}].map(t=>{
                    const n = pedidos.filter(p=>(t.v==="copos"?ehCopos(p):!ehCopos(p))&&(p.statusEnvio||"aguardando")==="aguardando").length;
                    return <button key={t.v} onClick={()=>setAba(t.v)} style={{flex:1,background:aba===t.v?S.verde:"none",color:aba===t.v?"#fff":S.sub,border:"none",borderRadius:9,padding:"10px 0",fontSize:14,fontWeight:800,cursor:"pointer"}}>{t.l}{n>0&&<span style={{fontSize:11,marginLeft:6,opacity:0.8}}>({n})</span>}</button>;
                  })}
                </div>
                {aba==="copos"&&<PainelRecompra pedidos={pedidos} onAtualizar={onAtualizar} onSelecionar={p=>{setPedSel(p);setSubTela("detalhe");}} onRepetir={repetirPedido}/>}
                <ListaPedidos key={aba} tipo={aba} pedidos={pedidos} usuario={usuario} onSelecionar={p=>{setPedSel(p);setSubTela("detalhe");}}/>
              </>
            )}
            {tela==="crm"&&<CRM usuario={usuario} onCriarPedido={(d)=>{
              const copos = d.interesse!=="baldinhos";
              setRepetir({cliente:d.cliente, telefone:d.telefone, dataPedido:hoje(), dataEnvio:"", entradas:[], statusEnvio:"aguardando",
                kits: copos?[novoCopo()]:[{tam:4,qtd:1,volt:"220v"}]});
              setAba(copos?"copos":"baldinhos"); setTela("pedidos"); setSubTela("novo");
            }}/>}
            {tela==="assistente"&&usuario.role==="admin"&&<AssistenteIA usuario={usuario}/>}
            {tela==="dashboard"&&<Dashboard pedidos={pedidos} usuario={usuario}/>}
            {tela==="nfeavulsa"&&usuario.role==="admin"&&<NfeAvulsa/>}
          </>
        )}
      </div>
  );
  if(largoApp) return (
    <div style={{background:"radial-gradient(1100px 600px at 85% -10%,#1b3a9e66,transparent),"+S.bg,minHeight:"100vh",fontFamily:"-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif"}}>
      <aside style={{position:"fixed",top:0,left:0,bottom:0,width:240,background:"#08123A",borderRight:"1px solid "+S.borda,padding:"22px 16px",display:"flex",flexDirection:"column",gap:6,boxSizing:"border-box",zIndex:60}}>
        <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:22}}>
          <span style={{width:40,height:40,borderRadius:12,background:S.grad,display:"grid",placeItems:"center",fontSize:22}}>🪣</span>
          <div><div style={{fontWeight:900,fontSize:15,color:S.txt,lineHeight:1.1}}>Machado<br/>Sistemas</div></div>
        </div>
        <button onClick={()=>{setTela("pedidos");setSubTela("novo");}} style={{background:S.grad,color:"#fff",border:"none",borderRadius:12,padding:"11px 0",fontWeight:800,fontSize:14,cursor:"pointer",boxShadow:"0 6px 18px #1F6BFF55",marginBottom:14}}>+ Novo pedido {aba==="copos"?"🥤":"🪣"}</button>
        {NAV.map(n=>(
          <button key={n.id} onClick={()=>{setTela(n.id);setSubTela(null);}} style={{display:"flex",alignItems:"center",gap:10,padding:"11px 12px",borderRadius:12,border:"none",cursor:"pointer",textAlign:"left",fontSize:14,fontWeight:700,
            background:tela===n.id&&!sub?"linear-gradient(90deg,#1F6BFF40,transparent)":"none",color:tela===n.id&&!sub?"#fff":S.sub,borderLeft:"3px solid "+(tela===n.id&&!sub?S.ciano:"transparent")}}>
            <span style={{fontSize:18}}>{n.icon}</span>{n.l}
          </button>
        ))}
        <div style={{flex:1}}/>
        <div style={{borderTop:"1px solid "+S.borda,paddingTop:12,display:"flex",alignItems:"center",gap:10}}>
          <span style={{width:34,height:34,borderRadius:"50%",background:S.grad,display:"grid",placeItems:"center",fontWeight:900,color:"#fff"}}>{(usuario.nome||"?")[0]}</span>
          <div style={{flex:1,fontSize:13,color:S.txt,fontWeight:700}}>{usuario.nome}<div style={{fontSize:11,color:S.dim,fontWeight:400}}>v2.2</div></div>
          <button onClick={()=>setUsuario(null)} title="Sair" style={{background:"none",border:"none",color:S.dim,fontSize:18,cursor:"pointer"}}>⎋</button>
        </div>
      </aside>
      <main style={{marginLeft:240,padding:"18px 28px 30px",minWidth:0}}>
        {sub ? <div style={{maxWidth:1000,margin:"0 auto"}}>{sub}</div> : conteudo}
      </main>
    </div>
  );
  return (
    <div style={{background:"radial-gradient(900px 500px at 85% -10%,#1b3a9e66,transparent),"+S.bg,minHeight:"100vh",maxWidth:largoApp&&tela==="crm"?1400:600,margin:"0 auto",fontFamily:"-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif"}}>
      <div style={{background:"#0A1640ee",backdropFilter:"blur(10px)",padding:"14px 20px",display:"flex",justifyContent:"space-between",alignItems:"center",position:"sticky",top:0,zIndex:50,borderBottom:"1px solid "+S.borda}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <span style={{fontSize:26}}>🪣</span>
          <div>
            <div style={{fontSize:15,fontWeight:900,letterSpacing:-0.3,whiteSpace:"nowrap",background:S.grad,WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent"}}>MACHADO SISTEMAS</div>
            <div style={{fontSize:9,color:S.dim,letterSpacing:0}}>v2.2</div>
            <div style={{fontSize:11,color:S.dim}}>Olá, {usuario.nome}! 👋</div>
          </div>
        </div>
        <div style={{display:"flex",gap:8,alignItems:"center"}}>
          <button onClick={()=>{setTela("pedidos");setSubTela("novo");}} style={{background:S.grad,color:"#fff",border:"none",borderRadius:12,padding:"9px 14px",fontWeight:800,fontSize:14,whiteSpace:"nowrap",cursor:"pointer",boxShadow:"0 6px 18px #1F6BFF55"}}>+ Novo {aba==="copos"?"🥤":"🪣"}</button>
          <button onClick={()=>setUsuario(null)} style={{background:"none",border:"none",color:S.dim,fontSize:20,cursor:"pointer",padding:4}}>⎋</button>
        </div>
      </div>

      {conteudo}
      <div style={{position:"fixed",bottom:12,left:"50%",transform:"translateX(-50%)",width:"calc(100% - 24px)",maxWidth:largoApp&&tela==="crm"?1376:576,background:"#0D1B52f2",backdropFilter:"blur(12px)",border:"1px solid "+S.borda,borderRadius:22,boxShadow:"0 10px 30px #00000066",display:"flex",zIndex:50,padding:"4px 0"}}>
        {NAV.map(n=>(
          <button key={n.id} onClick={()=>setTela(n.id)} style={{
            flex:1,background:"none",border:"none",padding:"8px 0",cursor:"pointer",
            color:tela===n.id?"#fff":S.dim,display:"flex",flexDirection:"column",alignItems:"center",gap:3,
          }}>
            <span style={{fontSize:21,padding:"2px 14px",borderRadius:12,background:tela===n.id?S.grad:"none",boxShadow:tela===n.id?"0 4px 14px #1F6BFF66":"none"}}>{n.icon}</span>
            <span style={{fontSize:11,fontWeight:700}}>{n.l}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
