// PERFIL (CDP Profiler) do custo das setas ao vivo no Plan. Tecido (Deploy E, parte e). So mede; nao muda codigo do app.
// Janelas (10 s cada), sempre na pagina de A (dbg-editor-a) com B e C (dbg-editor-b, dbg-leitor) em duas FASES alternadas entre as repeticoes:
//   "com"  = B e C abrem a MESMA colecao que A;  "base" = B e C abrem a colecao-irma "(estacionamento)" e fazem o MESMO movimento (A fica sozinho no registro).
//   w9c = A passa o ponteiro pelos CENTROS dos campos marcados, B e C parados fora da area (QUEM ENVIA).
//   w8c = A parado, B e C passam pelos centros dos campos marcados sem parar (QUEM RECEBE; ancoras de campo).
// Cada janela existe em 3 tipos (nesta ordem): "perfil" (Profiler ligado, amostragem de 100 us), "sem" (sem Profiler: e daqui que sai o delta de ScriptDuration) e
// "conta" (contadores nas chamadas nativas do DOM, so contagem). Mais: micro-medida das funcoes reais de ancora-dom.ts (import dinamico, so leitura) uma vez por execucao.
// Uso: node medida-perfil.mjs [--rapido]   |   node medida-perfil.mjs --resumir   (so reagrega os .cpuprofile.gz ja salvos)
import { abrirUsuarios, fechar, errosDe } from "/Users/sunglee/PLM + Criação/debugger/multiusuario.mjs";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAPIDO = process.argv.includes("--rapido");
const RESUMIR = process.argv.includes("--resumir");
const DUR = RAPIDO ? 3 : 10;
const REPS = RAPIDO ? 1 : 3;
const AB = process.env.AB_PREFIX; if (!AB || !/^ab-[a-z0-9-]+$/.test(AB)) throw new Error("defina AB_PREFIX (ex.: ab-1b-r1)");
const PASTA = path.join(AQUI, RAPIDO ? `${AB}-perfil-dados-rapido` : `${AB}-perfil-dados`);
const SAIDA = path.join(AQUI, RAPIDO ? `${AB}-perfil-dados-rapido.json` : `${AB}-perfil-dados.json`);
const RESUMO = path.join(AQUI, RAPIDO ? `${AB}-perfil-resumo-rapido.json` : `${AB}-perfil-resumo.json`);
const DB = "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
if (!/@(127\.0\.0\.1|localhost):/.test(DB)) throw new Error("banco nao e local");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mediana = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const media = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const arred = (n, d = 2) => (n == null || !Number.isFinite(n) ? null : +n.toFixed(d));

// ═════════════ agregacao do perfil (sem navegador) ═════════════
const FIXOS = { "(idle)": "idle", "(program)": "program", "(garbage collector)": "gc", "(root)": "root" };
function categoria(cf) {
  const fn = cf.functionName, url = cf.url || "";
  if (FIXOS[fn] && !url) return FIXOS[fn];
  if (!url) return "nativo";
  if (/\/lib\/colab\/ancora-dom/.test(url)) return "ancora-dom.ts";
  if (/\/shared\/CursoresDoRegistro/.test(url)) return "CursoresDoRegistro.tsx";
  if (/\/shared\/CursoresAoVivo/.test(url)) return "CursoresAoVivo.tsx";
  if (/\/hooks\/useCursoresAoVivo/.test(url)) return "useCursoresAoVivo.ts";
  if (/\/lib\/mural\//.test(url)) return "lib/mural (cursor.ts, ancora.ts)";
  if (/react-dom|react_dom|scheduler/.test(url)) return "react-dom";
  if (/react_jsx|\/deps\/react\.js/.test(url)) return "react (jsxDEV, hooks)";
  if (/react-query|react_query/.test(url)) return "tanstack-query";
  if (/@supabase|supabase-js|realtime/.test(url)) return "supabase/realtime";
  if (/\/src\//.test(url)) return "app (outros arquivos de src)";
  return "outros (node_modules/chunks)";
}
const ARQUIVOS = ["ancora-dom.ts", "CursoresDoRegistro.tsx", "CursoresAoVivo.tsx", "useCursoresAoVivo.ts", "lib/mural (cursor.ts, ancora.ts)", "react-dom", "react (jsxDEV, hooks)", "tanstack-query", "supabase/realtime", "app (outros arquivos de src)", "outros (node_modules/chunks)", "nativo", "program", "gc", "idle"];
const NATIVAS = ["querySelectorAll", "querySelector", "getAttribute", "getComputedStyle", "getBoundingClientRect", "elementFromPoint", "contains", "closest", "get parentElement", "get scrollHeight", "get clientWidth", "get scrollTop", "get scrollLeft", "get scrollWidth", "get clientHeight", "get position", "get overflowX", "get overflowY", "getPropertyValue"];
const nomeCurto = (u) => (u || "").replace(/^https?:\/\/[^/]+/, "").replace(/\?.*$/, "").replace(/^\/node_modules\/\.vite\/deps\//, "deps/");

function analisar(profile) {
  const nodes = profile.nodes, parent = new Map(), porId = new Map();
  for (const n of nodes) { porId.set(n.id, n); for (const c of n.children ?? []) parent.set(c, n.id); }
  const chaveDe = new Map(), catDe = new Map();
  for (const n of nodes) { const f = n.callFrame; chaveDe.set(n.id, `${f.functionName || "(anonymous)"}|${f.url || ""}|${f.lineNumber}`); catDe.set(n.id, categoria(f)); }
  const cadeiaChaves = new Map(), cadeiaCats = new Map(), sinais = new Map();
  const cadeia = (id) => {
    if (cadeiaChaves.has(id)) return;
    const ks = new Set(), cs = new Set();
    for (let x = id; x !== undefined; x = parent.get(x)) { ks.add(chaveDe.get(x)); cs.add(catDe.get(x)); }
    const nomes = [...ks].map((k) => k.split("|")[0]);
    sinais.set(id, { ponto: nomes.includes("pontoDaAncora"), strict: nomes.includes("setIsStrictModeForDevtools") });
    cadeiaChaves.set(id, [...ks]); cadeiaCats.set(id, [...cs]);
  };
  const strictInfo = { ponto_us: 0, ponto_dentro_do_strict_us: 0 };
  const S = profile.samples, D = profile.timeDeltas, n = S.length;
  const durProf_us = profile.endTime - profile.startTime;
  const self = new Map(), total = new Map(), catSelf = new Map(), catTotal = new Map();
  const somar = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v);
  let soma_us = 0;
  for (let i = 0; i < n; i++) {
    const d = i + 1 < n ? D[i + 1] : 0;   // a amostra vale ate a proxima (convencao do DevTools)
    if (d <= 0) continue;
    soma_us += d;
    const id = S[i];
    cadeia(id);
    const sg = sinais.get(id); if (sg.ponto) { strictInfo.ponto_us += d; if (sg.strict) strictInfo.ponto_dentro_do_strict_us += d; }
    somar(self, chaveDe.get(id), d); somar(catSelf, catDe.get(id), d);
    for (const k of cadeiaChaves.get(id)) somar(total, k, d);
    for (const c of cadeiaCats.get(id)) somar(catTotal, c, d);
  }
  const urlsSelf = new Map();
  for (const [k, v] of self) { const u = nomeCurto(k.split("|")[1]); somar(urlsSelf, u || "(nativo)", v); }
  return { strictInfo, dur_s: durProf_us / 1e6, amostras: n, soma_us, self: Object.fromEntries(self), total: Object.fromEntries(total), catSelf: Object.fromEntries(catSelf), catTotal: Object.fromEntries(catTotal), urlsSelf: Object.fromEntries(urlsSelf) };
}
// junta varias repeticoes: media em ms/s (cada repeticao dividida pela propria duracao)
function mediaMsS(analises, campo) {
  const acc = new Map();
  for (const a of analises) for (const [k, v] of Object.entries(a[campo])) { const e = acc.get(k) ?? []; e.push(v / 1000 / a.dur_s); acc.set(k, e); }
  const out = {};
  for (const [k, arr] of acc) { while (arr.length < analises.length) arr.push(0); out[k] = { ms_s: media(arr), min: Math.min(...arr), max: Math.max(...arr) }; }
  return out;
}
const rotulo = (k) => { const [fn, url, linha] = k.split("|"); const u = nomeCurto(url); return u ? `${fn} (${u}:${+linha + 1})` : `${fn} (nativo)`; };
const ignorarNoTop = (k) => /^\((idle|program|garbage collector|root)\)\|\|/.test(k);
function topo(mapa, base, n = 20) {
  const ks = new Set([...Object.keys(mapa), ...(base ? Object.keys(base) : [])]);
  return [...ks].filter((k) => !ignorarNoTop(k)).map((k) => ({ funcao: rotulo(k), com_ms_s: arred(mapa[k]?.ms_s ?? 0), base_ms_s: base ? arred(base[k]?.ms_s ?? 0) : undefined, delta_ms_s: base ? arred((mapa[k]?.ms_s ?? 0) - (base[k]?.ms_s ?? 0)) : undefined, min: arred(mapa[k]?.min ?? 0), max: arred(mapa[k]?.max ?? 0) }))
    .sort((a, b) => (base ? b.delta_ms_s - a.delta_ms_s : b.com_ms_s - a.com_ms_s)).slice(0, n);
}
function porNome(mapa, nomes) {   // soma por nome de funcao NATIVA (url vazia)
  const out = {};
  for (const nome of nomes) { let s = 0; for (const [k, v] of Object.entries(mapa)) { const [fn, url] = k.split("|"); if (!url && fn === nome) s += v.ms_s; } out[nome] = s; }
  return out;
}
function cenario(profs) {   // profs = { com: [analise...], base: [analise...] }
  const r = {};
  for (const cond of ["com", "base"]) {
    const L = profs[cond]; if (!L.length) continue;
    r[cond] = { reps: L.length, dur_s: arred(media(L.map((a) => a.dur_s))), self: mediaMsS(L, "self"), total: mediaMsS(L, "total"), catSelf: mediaMsS(L, "catSelf"), catTotal: mediaMsS(L, "catTotal"), urlsSelf: mediaMsS(L, "urlsSelf") };
  }
  return r;
}
function tabelaMd(linhas, cols) {
  const cab = `| ${cols.map((c) => c[0]).join(" | ")} |\n|${cols.map(() => "---").join("|")}|`;
  return cab + "\n" + linhas.map((l) => `| ${cols.map((c) => l[c[1]] ?? "").join(" | ")} |`).join("\n");
}
function resumirTudo() {
  const dados = JSON.parse(fs.readFileSync(SAIDA, "utf8"));
  const lerPerfil = (f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(PASTA, f))).toString());
  const resumo = { gerado_em: new Date().toISOString(), fonte: path.basename(SAIDA), cenarios: {} };
  for (const w of ["w9c", "w8c"]) {
    const profs = { com: [], base: [] };
    for (const j of dados.janelas.filter((x) => x.medida === w && x.tipo === "perfil")) profs[j.cond].push(analisar(lerPerfil(j.arquivo)));
    const c = cenario(profs); const cs = c.com, bs = c.base;
    const out = { reps: { com: profs.com.length, base: profs.base.length } };
    if (cs) {
      out.com = {
        dur_s: cs.dur_s,
        busy_ms_s: arred(Object.entries(cs.catSelf).filter(([k]) => k !== "idle" && k !== "root").reduce((a, [, v]) => a + v.ms_s, 0)),
        idle_ms_s: arred(cs.catSelf.idle?.ms_s ?? 0),
        top20_self: topo(cs.self, null), top20_total: topo(cs.total, null),
        por_arquivo_self: Object.fromEntries(ARQUIVOS.map((a) => [a, arred(cs.catSelf[a]?.ms_s ?? 0)])),
        por_arquivo_total: Object.fromEntries(ARQUIVOS.filter((a) => !["nativo", "program", "gc", "idle"].includes(a)).map((a) => [a, arred(cs.catTotal[a]?.ms_s ?? 0)])),
        nativas_self: Object.fromEntries(Object.entries(porNome(cs.self, NATIVAS)).map(([k, v]) => [k, arred(v)])),
        nativas_total: Object.fromEntries(Object.entries(porNome(cs.total, NATIVAS)).map(([k, v]) => [k, arred(v)])),
        urls_top_self: Object.entries(cs.urlsSelf).sort((a, b) => b[1].ms_s - a[1].ms_s).slice(0, 14).map(([u, v]) => [u, arred(v.ms_s)]),
      };
    }
    if (cs && bs) {
      out.base = { busy_ms_s: arred(Object.entries(bs.catSelf).filter(([k]) => k !== "idle" && k !== "root").reduce((a, [, v]) => a + v.ms_s, 0)), idle_ms_s: arred(bs.catSelf.idle?.ms_s ?? 0), top20_self: topo(bs.self, null, 10) };
      out.delta = {
        top20_self: topo(cs.self, bs.self), top20_total: topo(cs.total, bs.total),
        por_arquivo_self: Object.fromEntries(ARQUIVOS.map((a) => [a, arred((cs.catSelf[a]?.ms_s ?? 0) - (bs.catSelf[a]?.ms_s ?? 0))])),
        por_arquivo_total: Object.fromEntries(ARQUIVOS.filter((a) => !["nativo", "program", "gc", "idle"].includes(a)).map((a) => [a, arred((cs.catTotal[a]?.ms_s ?? 0) - (bs.catTotal[a]?.ms_s ?? 0))])),
        nativas_self: Object.fromEntries(NATIVAS.map((k) => [k, arred((porNome(cs.self, [k])[k]) - (porNome(bs.self, [k])[k]))])),
        nativas_total: Object.fromEntries(NATIVAS.map((k) => [k, arred((porNome(cs.total, [k])[k]) - (porNome(bs.total, [k])[k]))])),
      };
    }
    out.strict_mode = Object.fromEntries(["com", "base"].map((cd) => [cd, (() => { const L = profs[cd]; const t = L.reduce((a, x) => a + x.strictInfo.ponto_us, 0), e = L.reduce((a, x) => a + x.strictInfo.ponto_dentro_do_strict_us, 0); return { pontoDaAncora_ms_s: arred(t / 1000 / L.reduce((a, x) => a + x.dur_s, 0)), dentro_do_setIsStrictModeForDevtools_ms_s: arred(e / 1000 / L.reduce((a, x) => a + x.dur_s, 0)), fracao: t ? arred(e / t, 3) : null }; })()]));
    resumo.cenarios[w] = out;
  }
  // medidas sem perfil (ScriptDuration etc.): delta com - base por repeticao
  resumo.sem_perfil = {};
  for (const tipo of ["sem", "perfil"]) for (const w of ["w9c", "w8c"]) {
    const porRep = {};
    for (const j of dados.janelas.filter((x) => x.medida === w && x.tipo === tipo)) { porRep[j.rep] ??= {}; porRep[j.rep][j.cond] = j; }
    const reps = Object.entries(porRep).filter(([, v]) => v.com && v.base).map(([rep, v]) => ({ rep: +rep, com: v.com, base: v.base }));
    const campo = (k) => { const d = reps.map((r) => r.com[k] - r.base[k]); return { base: arred(mediana(reps.map((r) => r.base[k]))), com: arred(mediana(reps.map((r) => r.com[k]))), delta_mediana: arred(mediana(d)), delta_min: arred(Math.min(...d)), delta_max: arred(Math.max(...d)), deltas: d.map((x) => arred(x)) }; };
    resumo.sem_perfil[`${w}_${tipo}`] = { reps: reps.length, script_ms_s: campo("script_ms_s"), tarefa_ms_s: campo("tarefa_ms_s"), layout_ms_s: campo("layout_ms_s"), estilo_ms_s: campo("estilo_ms_s"), script_ms_quadro: campo("script_ms_quadro"), commits_s: campo("commits_s"), msgs_recebidas_s: campo("msgs_rec_s"), msgs_enviadas_s: campo("msgs_env_s") };
  }
  // contagens das chamadas nativas (janelas "conta"): por segundo, com e base
  resumo.contagens_por_s = {};
  for (const w of ["w9c", "w8c"]) {
    const o = {};
    for (const cond of ["com", "base"]) {
      const L = dados.janelas.filter((x) => x.medida === w && x.tipo === "conta" && x.cond === cond && x.contagens);
      if (!L.length) continue;
      const chaves = Object.keys(L[0].contagens);
      o[cond] = Object.fromEntries(chaves.map((k) => [k, arred(mediana(L.map((j) => j.contagens[k] / j.dur_s)), 1)]));
      o[cond].commits_s = arred(mediana(L.map((j) => j.commits_s)), 2);
    }
    resumo.contagens_por_s[w] = o;
    // custo por chamada: (ms/s do perfil, com - base) / (chamadas/s, com - base); o perfil esta inflado pelo proprio Profiler
    const cs = resumo.cenarios[w]?.com, bs = resumo.cenarios[w]?.base;
    if (cs && bs && o.com && o.base) {
      const dc = (k) => (o.com[k] ?? 0) - (o.base[k] ?? 0);
      const dn = (nome, campoPerfil) => (resumo.cenarios[w].delta.nativas_self[nome] ?? 0);
      resumo.cenarios[w].por_chamada = {
        querySelectorAll_us_por_chamada_self: arred((dn("querySelectorAll") / Math.max(1e-9, dc("qsa_data_colab_path"))) * 1000, 0),
        getAttribute_ns_por_chamada_self: arred((dn("getAttribute") / Math.max(1e-9, dc("getAttribute"))) * 1e6, 0),
        elementFromPoint_us_por_chamada_self: dc("elementFromPoint") > 1 ? arred((dn("elementFromPoint") / dc("elementFromPoint")) * 1000, 0) : null,
        getComputedStyle_ns_por_chamada_self: dc("getComputedStyle") > 1 ? arred((dn("getComputedStyle") / dc("getComputedStyle")) * 1e6, 0) : null,
        getBoundingClientRect_ns_por_chamada_self: dc("getBoundingClientRect") > 1 ? arred((dn("getBoundingClientRect") / dc("getBoundingClientRect")) * 1e6, 0) : null,
        chamadas_por_s_delta: { campoDoPath_qsa: arred(dc("qsa_data_colab_path"), 1), getAttribute: arred(dc("getAttribute"), 0), getComputedStyle: arred(dc("getComputedStyle"), 0), getBoundingClientRect: arred(dc("getBoundingClientRect"), 0), elementFromPoint: arred(dc("elementFromPoint"), 1), contains: arred(dc("contains"), 1), closest: arred(dc("closest"), 1), commits: arred((o.com.commits_s ?? 0) - (o.base.commits_s ?? 0), 2), nos_do_qsa: arred(dc("nos_devolvidos_pelo_qsa_data_colab_path"), 0) },
      };
    }
  }
  resumo.micro = dados.micro ?? null;
  resumo.micro_conteiner = dados.micro_conteiner ?? null;
  fs.writeFileSync(RESUMO, JSON.stringify(resumo, null, 1));
  // saida legivel
  const L = [];
  for (const w of ["w9c", "w8c"]) {
    const c = resumo.cenarios[w]; if (!c.com) continue;
    L.push(`\n######## ${w} (com companhia; ${c.reps.com} reps; janela de ${c.com.dur_s} s do perfil; ocupado ${c.com.busy_ms_s} ms/s, ocioso ${c.com.idle_ms_s} ms/s)`);
    L.push("-- top 20 SELF (ms/s, media das reps)\n" + tabelaMd(c.com.top20_self, [["funcao", "funcao"], ["com ms/s", "com_ms_s"], ["min", "min"], ["max", "max"]]));
    L.push("-- top 20 TOTAL (inclusivo)\n" + tabelaMd(c.com.top20_total, [["funcao", "funcao"], ["com ms/s", "com_ms_s"], ["min", "min"], ["max", "max"]]));
    L.push("-- por arquivo (self | total)\n" + JSON.stringify({ self: c.com.por_arquivo_self, total: c.com.por_arquivo_total }));
    L.push("-- nativas (self | total)\n" + JSON.stringify({ self: c.com.nativas_self, total: c.com.nativas_total }));
    L.push("-- urls com mais self: " + JSON.stringify(c.com.urls_top_self));
    if (c.delta) {
      L.push(`-- base: ocupado ${c.base.busy_ms_s} ms/s, ocioso ${c.base.idle_ms_s} ms/s`);
      L.push("-- top 20 DELTA SELF (com - base)\n" + tabelaMd(c.delta.top20_self, [["funcao", "funcao"], ["com", "com_ms_s"], ["base", "base_ms_s"], ["delta", "delta_ms_s"]]));
      L.push("-- top 20 DELTA TOTAL\n" + tabelaMd(c.delta.top20_total, [["funcao", "funcao"], ["com", "com_ms_s"], ["base", "base_ms_s"], ["delta", "delta_ms_s"]]));
      L.push("-- delta por arquivo " + JSON.stringify({ self: c.delta.por_arquivo_self, total: c.delta.por_arquivo_total }));
      L.push("-- delta nativas " + JSON.stringify({ self: c.delta.nativas_self, total: c.delta.nativas_total }));
    }
  }
  L.push("\n######## sem perfil\n" + JSON.stringify(resumo.sem_perfil, null, 1));
  L.push("\n######## contagens/s\n" + JSON.stringify(resumo.contagens_por_s, null, 1));
  L.push("\n######## micro\n" + JSON.stringify(resumo.micro, null, 1));
  console.log(L.join("\n"));
}
if (RESUMIR) { resumirTudo(); process.exit(0); }

// ═════════════ medida no navegador ═════════════
const sql = (q) => execSync(`psql "${DB}" -X -At -c "${q.replace(/"/g, '\\"')}"`).toString().trim();
const LOJA = sql("select id from tenants where nome like 'Loja Debugger 2026%' order by created_at desc limit 1");
const col = (nome) => sql(`select id from colecoes where tenant_id='${LOJA}' and nome='${nome}'`);
const COL_MAIN = col("Coleção Medida Setas"), COL_PARK = col("Coleção Medida Setas (estacionamento)");
const sub = (c) => sql(`select id from colecao_subcolecoes where colecao_id='${c}' and nome='Sub M3'`);
const URL_MAIN = `/criacao/plan-tecido?colecao=${COL_MAIN}&sub=${sub(COL_MAIN)}`;
const URL_PARK = `/criacao/plan-tecido?colecao=${COL_PARK}&sub=${sub(COL_PARK)}`;
const BASE = "http://localhost:5199";
fs.mkdirSync(PASTA, { recursive: true });
const dados = { gerado_em: new Date().toISOString(), rapido: RAPIDO, dur_janela_s: DUR, reps: REPS, headless: true, viewport: "1440x900", sampling_us: 100, loja: sql(`select nome from tenants where id='${LOJA}'`), colecao_medida: COL_MAIN, colecao_estacionamento: COL_PARK, navegador: null, janelas: [], gates: [], micro: null, erros: {} };
const MICRO_SO = process.argv.includes("--micro");   // so refaz a micro-medida das ancoras de conteiner (A sozinho); recarrega e preserva o resto de perfil-dados.json
if (MICRO_SO) Object.assign(dados, JSON.parse(fs.readFileSync(SAIDA, "utf8")));
const salvar = () => fs.writeFileSync(SAIDA, JSON.stringify(dados, null, 1));

// frames de WebSocket (so a contagem do tópico de setas, para msgs/s): mesmo decodificador binario da medida-setas.mjs
function decodificarBinario(b64) {
  try {
    const b = Buffer.from(b64, "base64"); let o, tp, ue, md;
    if (b[0] === 3) { o = 7 + b[1] + b[2]; tp = b[3]; ue = b[4]; md = b[5]; } else if (b[0] === 4) { o = 5; tp = b[1]; ue = b[2]; md = b[3]; } else return null;
    const topic = b.toString("utf8", o, o + tp); o += tp; const event = b.toString("utf8", o, o + ue); o += ue + md;
    let payload = null; try { payload = JSON.parse(b.toString("utf8", o)); } catch { /* nao JSON */ }
    return { topic, event, payload };
  } catch { return null; }
}
function classificar(data, opcode) {
  if (opcode !== 2) return { k: "texto", cursor: false };
  const d = decodificarBinario(data); if (!d) return { k: "bin?", cursor: false };
  const cursor = String(d.topic).includes("colab-cursor:plan-tecido:") && d.event === "cursor";
  const k = !cursor ? "outro" : d.payload?.ancora === null ? "sai" : String(d.payload?.ancora?.chave).startsWith("c:") ? "campo" : "tela";
  return { k, cursor };
}
async function preparar(page) {
  const cdp = await page.context().newCDPSession(page);
  const pg = { page, cdp, frames: [] };
  cdp.on("Network.webSocketFrameSent", (e) => pg.frames.push({ t: Date.now(), dir: "env", ...classificar(e.response.payloadData, e.response.opcode) }));
  cdp.on("Network.webSocketFrameReceived", (e) => pg.frames.push({ t: Date.now(), dir: "rec", ...classificar(e.response.payloadData, e.response.opcode) }));
  await cdp.send("Network.enable"); await cdp.send("Performance.enable");
  return pg;
}
const metricas = async (pg) => Object.fromEntries((await pg.cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
const contar = (pg, t0, t1) => { const r = { env: {}, rec: {} }; for (const f of pg.frames) if (f.cursor && f.t >= t0 && f.t <= t1) r[f.dir][f.k] = (r[f.dir][f.k] ?? 0) + 1; return r; };

// contador de commits do React (DevTools hook minimo, so conta; instalado ANTES do app carregar na pagina de A)
const HOOK_REACT = `(() => { if (window.__REACT_DEVTOOLS_GLOBAL_HOOK__) return; window.__perfCommits = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, isDisabled: false, renderers: new Map(), inject() { return 1; }, checkDCE() {}, onScheduleFiberRoot() {}, onCommitFiberRoot() { window.__perfCommits++; }, onPostCommitFiberRoot() {}, onCommitFiberUnmount() {} }; })();`;
// sonda: quadros (rAF), tarefas longas, setas desenhadas, tamanho do DOM, commits do React
const SONDA = `(() => {
  const scope = [...document.querySelectorAll('main')].find((m) => m.className.includes('p-3') && m.className.includes('overflow-y-auto'));
  const s = { frames: 0, iv: [], long: [], arrows: [], last: 0, run: true, c0: window.__perfCommits ?? -1 };
  const loop = (t) => { if (!s.run) return; if (s.last) s.iv.push(t - s.last); s.last = t; s.frames++; if (s.frames % 15 === 0) s.arrows.push(document.querySelectorAll('[data-cursores-do-registro] [data-cursor-ao-vivo]').length); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  try { s.po = new PerformanceObserver((l) => { for (const e of l.getEntries()) s.long.push(Math.round(e.duration)); }); s.po.observe({ type: 'longtask' }); } catch {}
  window.__sonda = s; return { nos: scope ? scope.querySelectorAll('*').length : -1, paths: scope ? scope.querySelectorAll('[data-colab-path]').length : -1 };
})()`;
const FIM_SONDA = `(() => { const s = window.__sonda; s.run = false; try { s.po && s.po.disconnect(); } catch {}
  const perdidos = s.iv.filter((x) => x > 25).reduce((a, x) => a + Math.max(0, Math.round(x / (1000 / 60)) - 1), 0);
  return { frames: s.frames, perdidos, iv_max: Math.round(Math.max(0, ...s.iv)), long: s.long, arrows: s.arrows, commits: (window.__perfCommits ?? -1) - s.c0 }; })()`;
// contadores nas chamadas nativas do DOM (so durante as janelas "conta"; restaurados no fim)
const CONTAR_ON = `(() => {
  const c = window.__cnt = { querySelectorAll: 0, qsa_data_colab_path: 0, nos_devolvidos_pelo_qsa_data_colab_path: 0, getAttribute: 0, getComputedStyle: 0, getBoundingClientRect: 0, elementFromPoint: 0, contains: 0, closest: 0 };
  const o = window.__orig = {};
  const w = (obj, nome, fab) => { o[nome] = [obj, obj[nome]]; obj[nome] = fab(obj[nome]); };
  w(Element.prototype, 'querySelectorAll', (f) => function (s) { const r = f.call(this, s); c.querySelectorAll++; if (String(s).includes('data-colab-path')) { c.qsa_data_colab_path++; c.nos_devolvidos_pelo_qsa_data_colab_path += r.length; } return r; });
  w(Element.prototype, 'getAttribute', (f) => function (a) { c.getAttribute++; return f.call(this, a); });
  w(Element.prototype, 'getBoundingClientRect', (f) => function () { c.getBoundingClientRect++; return f.call(this); });
  w(Element.prototype, 'closest', (f) => function (s) { c.closest++; return f.call(this, s); });
  w(Node.prototype, 'contains', (f) => function (n) { c.contains++; return f.call(this, n); });
  w(Document.prototype, 'elementFromPoint', (f) => function (x, y) { c.elementFromPoint++; return f.call(this, x, y); });
  w(window, 'getComputedStyle', (f) => function (e, p) { c.getComputedStyle++; return f.call(this, e, p); });
  return true; })()`;
const CONTAR_OFF = `(() => { for (const [nome, [obj, f]] of Object.entries(window.__orig)) obj[nome] = f; const c = window.__cnt; window.__orig = null; window.__cnt = null; return c; })()`;
// micro-medida: as funcoes REAIS de ancora-dom.ts (import dinamico: so le), no DOM real, em laco apertado (DOM limpo = piso do custo por chamada)
const MICRO = `(async () => {
  const mod = await import('/src/lib/colab/ancora-dom.ts');
  const scope = [...document.querySelectorAll('main')].find((m) => m.className.includes('p-3') && m.className.includes('overflow-y-auto'));
  const campos = [];
  for (const el of scope.querySelectorAll('[data-colab-path]')) { const r = el.getBoundingClientRect(); if (r.width > 16 && r.height > 10 && r.left > 380 && r.right < 1400 && r.top > 140 && r.bottom < 820) campos.push({ el, path: el.getAttribute('data-colab-path'), x: r.left + r.width / 2, y: r.top + r.height / 2 }); }
  const n = campos.length;
  const prof = (el) => { let d = 0; for (let e = el; e && e !== scope; e = e.parentElement) d++; return d; };
  const ds = campos.map((c) => prof(c.el)).sort((a, b) => a - b);
  const T = (fn, reps) => { for (let i = 0; i < 40; i++) fn(i); const t0 = performance.now(); for (let i = 0; i < reps; i++) fn(i); return +(((performance.now() - t0) / reps) * 1000).toFixed(1); };   // microssegundos por chamada
  const tela = 'tela:' + scope.clientWidth + ':' + scope.scrollHeight;
  const r = { campos_visiveis: n, profundidade_ancestrais_campo_ate_scope: { min: ds[0], mediana: ds[Math.floor(n / 2)], max: ds[n - 1] }, nos_data_colab_path: scope.querySelectorAll('[data-colab-path]').length, nos_do_scope: scope.querySelectorAll('*').length };
  r.pontoDaAncora_campo_us = T((i) => mod.pontoDaAncora(scope, { chave: 'c:' + campos[i % n].path, dx: 0.5, dy: 0.5 }), 400);
  r.pontoDaAncora_tela_us = T((i) => mod.pontoDaAncora(scope, { chave: tela, dx: 500 + (i % 50), dy: 900 + (i % 70) }), 400);
  r.ancoraDoPonteiro_campo_us = T((i) => { const c = campos[i % n]; return mod.ancoraDoPonteiro(scope, c.el, c.x, c.y); }, 400);
  r.ancoraDoPonteiro_tela_us = T((i) => mod.ancoraDoPonteiro(scope, scope, 600 + (i % 50), 400 + (i % 30)), 400);
  r.qsa_data_colab_path_us = T(() => scope.querySelectorAll('[data-colab-path]'), 400);
  r.qsa_mais_laco_getAttribute_us = T((i) => { const p = campos[i % n].path; let a = null; for (const el of Array.from(scope.querySelectorAll('[data-colab-path]'))) { if (el.getAttribute('data-colab-path') !== p) continue; if (a) break; a = el; } return a; }, 400);
  r.getComputedStyle_1x_us = T((i) => { const e = getComputedStyle(campos[i % n].el); return e.overflowX + e.position; }, 4000);
  r.subir_ancestrais_getComputedStyle_us = T((i) => { let s = 0; for (let e = campos[i % n].el.parentElement; e && e !== scope; e = e.parentElement) { const st = getComputedStyle(e); s += st.overflowX.length + st.overflowY.length + st.position.length; } return s; }, 400);
  r.getBoundingClientRect_1x_us = T((i) => campos[i % n].el.getBoundingClientRect(), 4000);
  r.elementFromPoint_1x_us = T((i) => document.elementFromPoint(campos[i % n].x, campos[i % n].y), 4000);
  return r; })()`;

// micro-medida das ancoras de CONTEINER (sem campo marcado), com alvos reais dentro da caixa visivel: ancoraDoPonteiro (envio) e pontoDaAncora (recebimento) sobre a ancora que o envio gerou
const MICRO2 = `(async () => {
  const mod = await import('/src/lib/colab/ancora-dom.ts');
  const scope = [...document.querySelectorAll('main')].find((m) => m.className.includes('p-3') && m.className.includes('overflow-y-auto'));
  const cx = scope.getBoundingClientRect(); const cands = [];
  for (let gy = 0; gy < 14; gy++) for (let gx = 0; gx < 20; gx++) {
    const x = cx.left + 10 + (gx + 0.5) * ((cx.width - 20) / 20), y = cx.top + 10 + (gy + 0.5) * ((cx.height - 20) / 14);
    const el = document.elementFromPoint(x, y);
    if (el && el !== scope && scope.contains(el) && !el.closest('[data-colab-path]')) cands.push({ el, x, y });
  }
  const profundidade = (el) => { let d = 0; for (let e = el; e && e !== scope; e = e.parentElement) d++; return d; };
  const validos = []; for (const c of cands) { const a = mod.ancoraDoPonteiro(scope, c.el, c.x, c.y); if (a && a.chave.startsWith('tela:')) validos.push({ ...c, a }); }
  const res = []; for (const v of validos) { const q = mod.pontoDaAncora(scope, v.a); if (q) res.push(v); }
  const T = (fn, reps) => { for (let i = 0; i < 40; i++) fn(i); const t0 = performance.now(); for (let i = 0; i < reps; i++) fn(i); return +(((performance.now() - t0) / reps) * 1000).toFixed(1); };
  const ds = validos.map((v) => profundidade(v.el)).sort((a, b) => a - b);
  const r = { pontos_testados: 280, alvos_fora_de_campo: cands.length, ancoras_de_conteiner_validas: validos.length, resolvem_no_recebimento: res.length, profundidade_alvo_ate_scope: ds.length ? { min: ds[0], mediana: ds[Math.floor(ds.length / 2)], max: ds[ds.length - 1] } : null };
  if (validos.length) {
    r.ancoraDoPonteiro_conteiner_us = T((i) => { const v = validos[i % validos.length]; return mod.ancoraDoPonteiro(scope, v.el, v.x, v.y); }, 400);
    if (res.length) r.pontoDaAncora_conteiner_us = T((i) => mod.pontoDaAncora(scope, res[i % res.length].a), 400);
  }
  return r; })()`;

// ═════════════ atividades ═════════════
async function laco(dur, passo) {
  const t0 = performance.now(); let i = 0;
  for (;;) { const agora = performance.now(); if (agora - t0 >= dur * 1000) break; const alvo = t0 + i * (1000 / 60); if (alvo > agora) await sleep(alvo - agora); await passo(i); i++; }
  return i;
}
const campo = (page) => page.evaluate(() => {
  const scope = [...document.querySelectorAll('main')].find((m) => m.className.includes('p-3') && m.className.includes('overflow-y-auto'));
  for (const el of scope.querySelectorAll('[data-colab-path]')) { const r = el.getBoundingClientRect(); if (r.width > 20 && r.height > 12 && r.top > 300 && r.bottom < 620 && r.left > 380 && r.right < 1300) return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), path: el.getAttribute('data-colab-path') }; }
  return null;
});
const varrerCampos = (page, inverso = false) => async (dur) => {
  const pts = await page.evaluate(() => { const scope = [...document.querySelectorAll('main')].find((m) => m.className.includes('p-3') && m.className.includes('overflow-y-auto')); const out = [];
    for (const el of scope.querySelectorAll('[data-colab-path]')) { const r = el.getBoundingClientRect(); if (r.width > 16 && r.height > 10 && r.left > 380 && r.right < 1400 && r.top > 140 && r.bottom < 820) out.push({ x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }); }
    return out.sort((p, q) => p.y - q.y || p.x - q.x); });
  if (pts.length < 5) throw new Error("poucos campos visiveis: " + pts.length);
  const n = pts.length, i0 = inverso ? Math.floor(n / 2) : 0;
  return laco(dur, (i) => { const k = Math.floor(i / 2) + i0, f = k % (2 * (n - 1)), idx = f < n - 1 ? f : 2 * (n - 1) - f; return page.mouse.move(pts[idx].x + (i % 2), pts[idx].y); });
};
const parado = () => async (dur) => { await sleep(dur * 1000); return 0; };
async function zerar(pgs, esperarSemSetas = false) {
  for (const pg of pgs) { await pg.page.evaluate(() => { const s = [...document.querySelectorAll('main')].find((m) => m.className.includes('p-3') && m.className.includes('overflow-y-auto')); if (s) s.scrollTop = 0; }); await pg.page.mouse.move(30, 885); }
  await sleep(1200);
  if (esperarSemSetas) { const A = pgs[0].page; const t0 = Date.now(); while (Date.now() - t0 < 7000 && (await A.evaluate(() => document.querySelectorAll('[data-cursores-do-registro] [data-cursor-ao-vivo]').length)) > 0) await sleep(250); }
}
async function janela(nome, tipo, cond, rep, A, atA, atB, atC, durS) {
  await A.page.evaluate(SONDA);
  if (tipo === "conta") await A.page.evaluate(CONTAR_ON);
  if (tipo === "perfil") { await A.cdp.send("Profiler.enable"); await A.cdp.send("Profiler.setSamplingInterval", { interval: 100 }); await A.cdp.send("Profiler.start"); }
  const m0 = await metricas(A); const t0 = Date.now();
  const [nA, nB, nC] = await Promise.all([atA(durS), atB(durS), atC(durS)]);
  const m1 = await metricas(A); const t1 = Date.now();
  let arquivo = null, perfil_kb = null;
  if (tipo === "perfil") {
    const { profile } = await A.cdp.send("Profiler.stop"); await A.cdp.send("Profiler.disable");
    arquivo = `${cond}-rep${rep}-${nome}.cpuprofile.gz`;
    const buf = zlib.gzipSync(JSON.stringify(profile)); fs.writeFileSync(path.join(PASTA, arquivo), buf); perfil_kb = Math.round(buf.length / 1024);
  }
  const contagens = tipo === "conta" ? await A.page.evaluate(CONTAR_OFF) : null;
  const sonda = await A.page.evaluate(FIM_SONDA);
  const dt = m1.Timestamp - m0.Timestamp; const ms = (k) => +(((m1[k] - m0[k]) * 1000) / dt).toFixed(2);
  const fr = contar(A, t0, t1); const soma = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  const j = {
    medida: nome, tipo, cond, rep, dur_s: +dt.toFixed(2), script_ms_s: ms("ScriptDuration"), tarefa_ms_s: ms("TaskDuration"), layout_ms_s: ms("LayoutDuration"), estilo_ms_s: ms("RecalcStyleDuration"),
    quadros: sonda.frames, script_ms_quadro: sonda.frames ? +(((m1.ScriptDuration - m0.ScriptDuration) * 1000) / sonda.frames).toFixed(2) : null,
    tarefas_longas: sonda.long.length, tarefa_longa_max_ms: Math.max(0, ...sonda.long), quadros_perdidos: sonda.perdidos,
    setas_amostras: sonda.arrows.length, setas_amostras_com_seta: sonda.arrows.filter((x) => x > 0).length, setas_max: Math.max(0, ...sonda.arrows),
    commits: sonda.commits, commits_s: +(sonda.commits / dt).toFixed(2), eventos_mouse: { A: nA, B: nB, C: nC },
    ws_A: fr, msgs_rec_s: +(soma(fr.rec) / dt).toFixed(2), msgs_env_s: +(soma(fr.env) / dt).toFixed(2), arquivo, perfil_kb, contagens,
  };
  dados.janelas.push(j); salvar();
  console.log(`[${new Date().toLocaleTimeString()}] rep${rep} ${cond} ${nome}/${tipo}: script ${j.script_ms_s} ms/s, ${j.script_ms_quadro} ms/quadro, commits ${j.commits_s}/s, msgs rec ${j.msgs_rec_s}/s env ${j.msgs_env_s}/s, setas ${j.setas_amostras_com_seta}/${j.setas_amostras}, long ${j.tarefas_longas}${arquivo ? ", perfil " + perfil_kb + " KB" : ""}`);
  return j;
}
async function entrar(pg, url) {
  await pg.page.goto(BASE + url, { waitUntil: "domcontentloaded" });
  await pg.page.waitForFunction(() => { const m = [...document.querySelectorAll('main')].find((x) => x.className.includes('p-3') && x.className.includes('overflow-y-auto')); return m && m.querySelectorAll('[data-colab-path]').length > 300; }, null, { timeout: 120000 });
}
async function fase(cond, rep, A, B, C) {
  const alvo = cond === "com" ? URL_MAIN : URL_PARK;
  await Promise.all([entrar(B, alvo), entrar(C, alvo)]); await sleep(5000); await zerar([A, B, C]);
  const pb = await campo(B.page); if (!pb) throw new Error("sem campo marcado visivel em B");
  await B.page.mouse.move(pb.x, pb.y); await sleep(1500); await B.page.mouse.move(pb.x + 3, pb.y + 1); await sleep(1500);
  const setas = await A.page.evaluate(() => document.querySelectorAll('[data-cursores-do-registro] [data-cursor-ao-vivo]').length);
  dados.gates.push({ rep, cond, setas_desenhadas_em_A: setas, ok: cond === "com" ? setas > 0 : setas === 0 });
  console.log(`gate rep${rep} ${cond}: setas em A = ${setas} (${dados.gates.at(-1).ok ? "ok" : "FALHOU"})`); salvar();
  if (!dados.gates.at(-1).ok) throw new Error(`portao da fase ${cond} falhou: setas em A = ${setas}`);
  await B.page.mouse.move(30, 885); await sleep(1500);
  await zerar([A, B, C], true); await janela("aquecimento_descartar", "sem", cond, rep, A, parado(), parado(), parado(), 4);
  const cenarios = [
    ["w9c", varrerCampos(A.page), parado(), parado(), true],
    ["w8c", parado(), varrerCampos(B.page), varrerCampos(C.page, true), false],
  ];
  const ORDENS = [["perfil", "sem", "conta"], ["sem", "conta", "perfil"], ["conta", "perfil", "sem"]];   // a ordem dos tipos gira entre as repeticoes (nao deixa a 1a janela sempre fria)
  for (const [nome, atA, atB, atC, esperar] of cenarios) {
    await zerar([A, B, C], esperar); await janela(nome + "_aquecer", "sem", cond, rep, A, atA, atB, atC, 3);   // descartada: esquenta o JIT da mesma atividade
    for (const tipo of ORDENS[(rep - 1) % 3]) { await zerar([A, B, C], esperar); await janela(nome, tipo, cond, rep, A, atA, atB, atC, DUR); }
  }
}

let A, B, C;
try {
  const p = await abrirUsuarios(MICRO_SO ? ["dbg-editor-a"] : ["dbg-editor-a", "dbg-editor-b", "dbg-leitor"], { viewport: { width: 1440, height: 900 } });
  dados.navegador = p["dbg-editor-a"].context().browser().version();
  A = await preparar(p["dbg-editor-a"]); if (!MICRO_SO) { B = await preparar(p["dbg-editor-b"]); C = await preparar(p["dbg-leitor"]); }
  await p["dbg-editor-a"].context().addInitScript(HOOK_REACT);   // so conta commits; vale para as navegacoes seguintes de A
  if (MICRO_SO) {
    await entrar(A, URL_MAIN); await sleep(4000);
    dados.micro_conteiner = await A.page.evaluate(MICRO2); salvar();
    console.log("micro conteiner:", JSON.stringify(dados.micro_conteiner)); throw new Error("micro-so: fim normal");
  }
  await entrar(A, URL_MAIN); await sleep(4000);
  dados.hook_react_ativo = await A.page.evaluate(() => typeof window.__perfCommits === "number");
  dados.micro = await A.page.evaluate(MICRO); salvar();
  console.log("micro:", JSON.stringify(dados.micro));
  const ordem = []; for (let r = 1; r <= REPS; r++) ordem.push(r % 2 ? ["base", "com"] : ["com", "base"]);
  for (let r = 1; r <= REPS; r++) for (const cond of ordem[r - 1]) { console.log(`== rep ${r}: fase ${cond} ==`); await fase(cond, r, A, B, C); }
  dados.erros = Object.fromEntries(Object.entries({ A, B, C }).map(([k, v]) => { const e = errosDe(v.page, { fase: "uso" }); return [k, { console: e.console.length, pageerror: e.pageerror.length, rede4xx5xx: e.rede.length, pageerror_txt: e.pageerror.map((x) => x.texto.slice(0, 200)), rede_txt: e.rede.map((x) => x.status + " " + x.url.slice(0, 120)) }]; }));
  dados.terminou = true;
} catch (e) { if (!/micro-so: fim normal/.test(String(e))) { dados.falha = String(e?.stack ?? e).slice(0, 2000); console.error("FALHOU:", e); } }
finally { salvar(); await fechar(); console.log("fim; dados em", SAIDA); }
if (dados.terminou && !MICRO_SO) resumirTudo();
