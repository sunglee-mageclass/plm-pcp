// Medida de peso das setas ao vivo no Plan. Tecido (Deploy E, parte e). Playwright headless, 1 contexto por usuario, contra o vite do Debugger (5199, worktree deploy-e) e a copia local.
// A = dbg-editor-a = "eu" (o medido). B = dbg-editor-b, C = dbg-leitor = as 2 outras pessoas (2 setas, nao 3).
// Duas FASES, que se alternam entre as repeticoes (base->com, com->base, base->com):
//   "com"  = B e C abrem a MESMA colecao que A (canal de setas compartilhado);
//   "base" = B e C abrem a colecao-irma "estacionamento" (mesma forma, outro canal): fazem o MESMO movimento de mouse e a mesma carga de CPU, mas A fica SOZINHO no registro.
// O delta de cada medida = "com" - "base" na mesma repeticao; o relatorio usa a mediana das repeticoes e a dispersao (min-max).
// Uso: node medida-setas.mjs [--rapido]   (rapido = janelas de 2,5 s, 1 repeticao: so para ver se tudo funciona)
import { abrirUsuarios, fechar, errosDe, irPara } from "/Users/sunglee/PLM + Criação/debugger/multiusuario.mjs";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAPIDO = process.argv.includes("--rapido");
const SOMENTE_CAMPOS = process.argv.includes("--campos");   // so as janelas 9 e 6 com o mouse passando pelos CENTROS dos campos marcados (pior caso: toda ancora e de campo)
const DUR = RAPIDO ? 2.5 : 10;      // segundos por janela
const REPS = RAPIDO ? 1 : 3;
const AB = process.env.AB_PREFIX; if (!AB || !/^ab-[a-z0-9-]+$/.test(AB)) throw new Error("defina AB_PREFIX (ex.: ab-1b-r1)");
if (!/^ab-gc-/.test(AB)) throw new Error("esta variante so roda com AB_PREFIX=ab-gc-...");
const SAIDA = path.join(AQUI, RAPIDO ? `${AB}-medida-dados-rapido.json` : SOMENTE_CAMPOS ? `${AB}-medida-dados-campos.json` : `${AB}-medida-dados.json`);
const DB = "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
if (!/@(127\.0\.0\.1|localhost):/.test(DB)) throw new Error("banco nao e local");
const sql = (q) => execSync(`psql "${DB}" -X -At -c "${q.replace(/"/g, '\\"')}"`).toString().trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mediana = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };

const LOJA = sql("select id from tenants where nome like 'Loja Debugger%' order by created_at desc limit 1");
const col = (nome) => sql(`select id from colecoes where tenant_id='${LOJA}' and nome='${nome}'`);
const COL_MAIN = col("Coleção Medida Setas"), COL_PARK = col("Coleção Medida Setas (estacionamento)");
const sub = (c) => sql(`select id from colecao_subcolecoes where colecao_id='${c}' and nome='Sub M3'`);
const URL_MAIN = `/criacao/plan-tecido?colecao=${COL_MAIN}&sub=${sub(COL_MAIN)}`;
const URL_PARK = `/criacao/plan-tecido?colecao=${COL_PARK}&sub=${sub(COL_PARK)}`;
const BASE = "http://localhost:5199";

const dados = {
  gerado_em: new Date().toISOString(), rapido: RAPIDO, dur_janela_s: DUR, reps: REPS, headless: true, viewport: "1440x900",
  loja: sql(`select nome from tenants where id='${LOJA}'`), colecao_medida: COL_MAIN, colecao_estacionamento: COL_PARK,
  navegador: null, janelas: [], gates: [], erros: {},
};
const salvar = () => fs.writeFileSync(SAIDA, JSON.stringify(dados, null, 1));

// ── frames de WebSocket (CDP) ──
// O realtime manda o broadcast do usuario em frame BINARIO (opcode 2, base64 no CDP): layout do realtime-js (serializer):
//   enviado (kind 3): [3][joinRefLen][refLen][topicLen][eventLen][metaLen][encoding] joinRef ref topic event meta payload
//   recebido (kind 4): [4][topicLen][eventLen][metaLen][encoding] topic event meta payload
// Os frames de texto (presenca, join, reply, heartbeat) sao JSON de Phoenix (vsn 2: array; vsn 1: objeto).
function decodificarBinario(b64) {
  try {
    const b = Buffer.from(b64, "base64"); let o, tp, ue, md;
    if (b[0] === 3) { o = 7 + b[1] + b[2]; tp = b[3]; ue = b[4]; md = b[5]; }
    else if (b[0] === 4) { o = 5; tp = b[1]; ue = b[2]; md = b[3]; }
    else return null;
    const topic = b.toString("utf8", o, o + tp); o += tp;
    const event = b.toString("utf8", o, o + ue); o += ue + md;
    let payload = null; try { payload = JSON.parse(b.toString("utf8", o)); } catch { /* payload nao JSON */ }
    return { topic, event, payload };
  } catch { return null; }
}
function classificar(data, opcode) {
  let topic, event, payload, k;
  if (opcode === 2) {
    const d = decodificarBinario(data);
    if (!d) return { k: "binario-desconhecido", topic: "", cursor: false };
    ({ topic, event, payload } = d);
    k = event === "cursor" ? (payload?.ancora === null ? "cursor_sai" : "cursor_pos_" + (String(payload?.ancora?.chave).startsWith("c:") ? "campo" : "tela")) : "binario:" + event;
    return { k, topic: String(topic), cursor: String(topic).includes("colab-cursor:plan-tecido:") };
  }
  let m; try { m = JSON.parse(data); } catch { return { k: "nao-json", topic: "", cursor: false }; }
  if (Array.isArray(m)) [, , topic, event, payload] = m; else ({ topic, event, payload } = m);
  if (topic === "phoenix") k = "heartbeat";
  else if (event === "phx_reply") k = "phx_reply";
  else if (event === "phx_join" || event === "phx_leave") k = event;
  else if (event === "broadcast" && payload?.event === "cursor") k = payload?.payload?.ancora === null ? "cursor_sai" : "cursor_pos_" + (String(payload?.payload?.ancora?.chave).startsWith("c:") ? "campo" : "tela");
  else if (event === "presence" || event === "presence_state" || event === "presence_diff") k = event;
  else k = "outro:" + event;
  return { k, topic: String(topic ?? ""), cursor: String(topic ?? "").includes("colab-cursor:plan-tecido:") };
}
async function preparar(page) {
  const cdp = await page.context().newCDPSession(page);
  const pg = { page, cdp, frames: [] };
  cdp.on("Network.webSocketFrameSent", (e) => pg.frames.push({ t: Date.now(), dir: "env", ...classificar(e.response.payloadData, e.response.opcode) }));
  cdp.on("Network.webSocketFrameReceived", (e) => pg.frames.push({ t: Date.now(), dir: "rec", ...classificar(e.response.payloadData, e.response.opcode) }));
  await cdp.send("Network.enable");
  await cdp.send("Performance.enable");
  return pg;
}
const metricas = async (pg) => Object.fromEntries((await pg.cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
function contarFrames(pg, t0, t1, colId) {
  const r = { cursor_topico_da_colecao: { env: {}, rec: {} }, outro_topico_cursor: { env: {}, rec: {} }, fora_do_cursor: { env: 0, rec: 0 } };
  for (const f of pg.frames) {
    if (f.t < t0 || f.t > t1) continue;
    if (!f.cursor) { r.fora_do_cursor[f.dir]++; continue; }
    const alvo = f.topic.includes(colId) ? r.cursor_topico_da_colecao : r.outro_topico_cursor;
    alvo[f.dir][f.k] = (alvo[f.dir][f.k] ?? 0) + 1;
  }
  return r;
}

// ── sonda dentro da pagina: quadros (rAF), tarefas longas (>50 ms), setas desenhadas, tamanho do DOM ──
const SONDA = `(() => {
  const scope = [...document.querySelectorAll('main')].find((m) => m.className.includes('p-3') && m.className.includes('overflow-y-auto'));
  const s = { frames: 0, iv: [], long: [], arrows: [], last: 0, run: true, nos: scope ? scope.querySelectorAll('*').length : -1, paths: scope ? scope.querySelectorAll('[data-colab-path]').length : -1, sh: scope?.scrollHeight, cw: scope?.clientWidth };
  const loop = (t) => { if (!s.run) return; if (s.last) s.iv.push(t - s.last); s.last = t; s.frames++; if (s.frames % 15 === 0) s.arrows.push(document.querySelectorAll('[data-cursores-do-registro] [data-cursor-ao-vivo]').length); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  try { s.po = new PerformanceObserver((l) => { for (const e of l.getEntries()) s.long.push(Math.round(e.duration)); }); s.po.observe({ type: 'longtask' }); } catch {}
  window.__sonda = s; return { nos: s.nos, paths: s.paths };
})()`;
const FIM_SONDA = `(() => { const s = window.__sonda; s.run = false; try { s.po && s.po.disconnect(); } catch {}
  const perdidos = s.iv.filter((x) => x > 25).reduce((a, x) => a + Math.max(0, Math.round(x / (1000 / 60)) - 1), 0);
  return { frames: s.frames, perdidos, iv_max: Math.round(Math.max(0, ...s.iv)), long: s.long, arrows: s.arrows, nos: s.nos, paths: s.paths, sh: s.sh, cw: s.cw }; })()`;

// ── atividades (cada uma devolve quantos eventos mandou) ──
async function laco(dur, passo) {
  const t0 = performance.now(); let i = 0;
  for (;;) {
    const agora = performance.now(); if (agora - t0 >= dur * 1000) break;
    const alvo = t0 + i * (1000 / 60); if (alvo > agora) await sleep(alvo - agora);
    await passo(i); i++;
  }
  return i;
}
const mexer = (page, ph = 0) => (dur) => laco(dur, (i) => page.mouse.move(850 + 480 * Math.sin(i * 0.045 + ph), 470 + 260 * Math.sin(i * 0.031 + ph * 1.3)));
const rolar = (page) => async (dur) => { await page.mouse.move(700, 450); return laco(dur, (i) => page.mouse.wheel(0, (Math.floor(i / 5) % 2 ? -1 : 1) * 40)); };   // 60 rodadas/s, vai-e-vem de ~200 px
const campo = (page) => page.evaluate(() => {   // um campo marcado, no meio da tela, para o ponteiro "parado" de B
  const scope = [...document.querySelectorAll('main')].find((m) => m.className.includes('p-3') && m.className.includes('overflow-y-auto'));
  for (const el of scope.querySelectorAll('[data-colab-path]')) { const r = el.getBoundingClientRect(); if (r.width > 20 && r.height > 12 && r.top > 300 && r.bottom < 620 && r.left > 380 && r.right < 1300) return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), path: el.getAttribute('data-colab-path') }; }
  return null;
});
const jitter = (page, ponto) => async (dur) => { let n = 0; const t0 = performance.now(); let a = 0;
  while (performance.now() - t0 < dur * 1000) { await page.mouse.move(ponto.x + (a++ % 2), ponto.y); n++; await sleep(2000); } return n; };
// passa pelos CENTROS dos [data-colab-path] visiveis (2 quadros por campo, ~30 campos/s): todo movimento cai sobre campo marcado
const varrerCampos = (page, inverso = false) => async (dur) => {
  const pts = await page.evaluate(() => { const scope = [...document.querySelectorAll('main')].find((m) => m.className.includes('p-3') && m.className.includes('overflow-y-auto')); const out = [];
    for (const el of scope.querySelectorAll('[data-colab-path]')) { const r = el.getBoundingClientRect(); if (r.width > 16 && r.height > 10 && r.left > 380 && r.right < 1400 && r.top > 140 && r.bottom < 820) out.push({ x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }); }
    return out.sort((p, q) => p.y - q.y || p.x - q.x); });
  if (pts.length < 5) throw new Error("poucos campos visiveis: " + pts.length);
  const n = pts.length, i0 = inverso ? Math.floor(n / 2) : 0;
  return laco(dur, (i) => { const k = Math.floor(i / 2) + i0, f = k % (2 * (n - 1)), idx = f < n - 1 ? f : 2 * (n - 1) - f; return page.mouse.move(pts[idx].x + (i % 2), pts[idx].y); });
};
const parado = () => async (dur) => { await sleep(dur * 1000); return 0; };

async function zerar(pgs, esperarSemSetas = false) {   // topo da tela, mouse FORA do scope (rodape: "saiu" => as setas de quem estava dentro somem na hora), rede assentada
  for (const pg of pgs) { await pg.page.evaluate(() => { const s = [...document.querySelectorAll('main')].find((m) => m.className.includes('p-3') && m.className.includes('overflow-y-auto')); if (s) s.scrollTop = 0; }); await pg.page.mouse.move(30, 885); }
  await sleep(1200);
  if (esperarSemSetas) {   // nenhuma seta antiga em A (posicao de 5 s expira sozinha; o "saiu" a tira na hora)
    const A = pgs[0].page; const t0 = Date.now();
    while (Date.now() - t0 < 7000 && (await A.evaluate(() => document.querySelectorAll('[data-cursores-do-registro] [data-cursor-ao-vivo]').length)) > 0) await sleep(250);
  }
}
async function janela(nome, cond, rep, A, atA, atB, atC, durS, extra = {}) {
  await A.page.evaluate(SONDA);
  const hp = []; const hpTimer = setInterval(() => { metricas(A).then((m) => hp.push(m.JSHeapUsedSize)).catch(() => {}); }, 50);   // PISTA DE GC: so a passada ab-gc; amostra o heap a cada 50 ms (Node, fora da pagina)
  const m0 = await metricas(A); const t0 = Date.now();
  const [nA, nB, nC] = await Promise.all([atA(durS), atB.fn(durS), atC.fn(durS)]);
  const m1 = await metricas(A); const t1 = Date.now();
  clearInterval(hpTimer);
  const heap = (() => { let quedas = 0, queda_b = 0, cresc_b = 0; for (let i = 1; i < hp.length; i++) { const d = hp[i] - hp[i - 1]; if (d < -100000) { quedas++; queda_b += -d; } else if (d > 0) cresc_b += d; } return { amostras: hp.length, quedas, quedas_por_s: +(quedas / ((t1 - t0) / 1000)).toFixed(2), queda_mb_s: +(queda_b / 1e6 / ((t1 - t0) / 1000)).toFixed(2), cresc_mb_s: +(cresc_b / 1e6 / ((t1 - t0) / 1000)).toFixed(2), media_queda_kb: quedas ? Math.round(queda_b / quedas / 1000) : 0, heap_ini_mb: +(hp[0] / 1e6).toFixed(1), heap_fim_mb: +(hp.at(-1) / 1e6).toFixed(1) }; })();
  const sonda = await A.page.evaluate(FIM_SONDA);
  const dt = m1.Timestamp - m0.Timestamp;
  const ms = (k) => +(((m1[k] - m0[k]) * 1000) / dt).toFixed(2);
  const j = {
    medida: nome, cond, rep, dur_s: +dt.toFixed(2), script_ms_s: ms("ScriptDuration"), tarefa_ms_s: ms("TaskDuration"), layout_ms_s: ms("LayoutDuration"), estilo_ms_s: ms("RecalcStyleDuration"),
    quadros: sonda.frames, script_ms_quadro: sonda.frames ? +(((m1.ScriptDuration - m0.ScriptDuration) * 1000) / sonda.frames).toFixed(2) : null,
    tarefas_longas: { n: sonda.long.length, max_ms: Math.max(0, ...sonda.long), lista: sonda.long }, quadros_perdidos: sonda.perdidos, intervalo_max_ms: sonda.iv_max,
    setas_amostras: sonda.arrows.length, setas_amostras_com_seta: sonda.arrows.filter((x) => x > 0).length, setas_max: Math.max(0, ...sonda.arrows),
    dom: { nos_do_scope: sonda.nos, data_colab_path_do_scope: sonda.paths, scrollHeight: sonda.sh, clientWidth: sonda.cw },
    eventos_de_mouse_ou_roda: { A: nA, B: nB, C: nC },
    ws: { A: contarFrames(A, t0, t1, COL_MAIN), B: contarFrames(atB.pg, t0, t1, atB.col), C: contarFrames(atC.pg, t0, t1, atC.col) },
    heap,
    ...extra,
  };
  dados.janelas.push(j); salvar();
  console.log(`[${new Date().toLocaleTimeString()}] rep${rep} ${cond} ${nome}: script ${j.script_ms_s} ms/s, ${j.script_ms_quadro} ms/quadro, long ${j.tarefas_longas.n} (max ${j.tarefas_longas.max_ms}), perdidos ${j.quadros_perdidos}, setas ${j.setas_amostras_com_seta}/${j.setas_amostras}`);
  return j;
}

async function entrar(pg, url) {
  await pg.page.goto(BASE + url, { waitUntil: "domcontentloaded" });
  await pg.page.waitForFunction(() => { const m = [...document.querySelectorAll('main')].find((x) => x.className.includes('p-3') && x.className.includes('overflow-y-auto')); return m && m.querySelectorAll('[data-colab-path]').length > 300; }, null, { timeout: 120000 });
}
async function fase(cond, rep, A, B, C) {
  const alvo = cond === "com" ? URL_MAIN : URL_PARK, colAlvo = cond === "com" ? COL_MAIN : COL_PARK;
  await Promise.all([entrar(B, alvo), entrar(C, alvo)]);
  await sleep(5000);
  await zerar([A, B, C]);
  const b = (fn) => ({ fn, pg: B, col: colAlvo }), c = (fn) => ({ fn, pg: C, col: colAlvo });
  // portao: a seta de B/C aparece (ou nao) em A, conforme a fase
  const pb = await campo(B.page);
  if (!pb) throw new Error("sem campo marcado visivel em B");
  await B.page.mouse.move(pb.x, pb.y); await sleep(1500); await B.page.mouse.move(pb.x + 3, pb.y + 1); await sleep(1500);
  const setas = await A.page.evaluate(() => document.querySelectorAll('[data-cursores-do-registro] [data-cursor-ao-vivo]').length);
  dados.gates.push({ rep, cond, setas_desenhadas_em_A: setas, campo_de_B: pb.path, ok: cond === "com" ? setas > 0 : setas === 0 });
  console.log(`gate rep${rep} ${cond}: setas em A = ${setas} (${dados.gates.at(-1).ok ? "ok" : "FALHOU"})`); salvar();
  if (!dados.gates.at(-1).ok) throw new Error(`portao da fase ${cond} falhou: setas em A = ${setas}`);
  await B.page.mouse.move(30, 885); await sleep(1500);   // B sai da tela: a seta some

  await zerar([A, B, C], true); await janela("aquecimento_descartar", cond, rep, A, parado(), b(parado()), c(parado()), 4);
  if (SOMENTE_CAMPOS) {
    await zerar([A, B, C], true); await janela("w9c_grade_campos", cond, rep, A, varrerCampos(A.page), b(parado()), c(parado()), DUR);
    await zerar([A, B, C]); await janela("w6c_rolar_campos", cond, rep, A, rolar(A.page), b(varrerCampos(B.page)), c(varrerCampos(C.page, true)), DUR);
    return;
  }
  await zerar([A, B, C], true); await janela("w0_ocioso", cond, rep, A, parado(), b(parado()), c(parado()), RAPIDO ? 3 : 6);
  await zerar([A, B, C]); await janela("w8_rajada_recebida", cond, rep, A, parado(), b(mexer(B.page, 0)), c(mexer(C.page, 2)), DUR);
  await zerar([A, B, C]); await janela("w4_tres_mexendo", cond, rep, A, mexer(A.page, 1), b(mexer(B.page, 0)), c(mexer(C.page, 2)), DUR);
  await zerar([A, B, C]); await janela("w9_grade_so_eu_mexo", cond, rep, A, mexer(A.page, 1), b(parado()), c(parado()), DUR);
  if (cond === "com") {   // aba escondida: so o ramo do codigo (visibilityState sobrescrito; o rAF continua rodando)
    await zerar([A, B, C]);
    await A.page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
    await sleep(800);
    await janela("w3_aba_escondida_eu_mexo", cond, rep, A, mexer(A.page, 1), b(parado()), c(parado()), DUR);
    await A.page.evaluate(() => { delete document.visibilityState; document.dispatchEvent(new Event("visibilitychange")); });
    await sleep(500);
  }
  await zerar([A, B, C]);
  const pb2 = await campo(B.page);
  await B.page.mouse.move(pb2.x, pb2.y);   // a seta de B aparece; o jitter de 1 px a cada 2 s a mantem viva (a posicao expira em 5 s)
  await sleep(800);
  await janela("w5_rolar_com_1_seta_quase_parada", cond, rep, A, rolar(A.page), b(jitter(B.page, pb2)), c(parado()), DUR);
  await zerar([A, B, C]);
  await janela("w6_rolar_com_2_mexendo", cond, rep, A, rolar(A.page), b(mexer(B.page, 0)), c(mexer(C.page, 2)), DUR);
  // w7: seta PARADA de verdade, so dentro da validade de 5 s: B mexe 1 vez, A mede de +0,8 s a +4,3 s (3,5 s), B sai; repete
  const tentativas = RAPIDO ? 2 : 6; const parciais = [];
  for (let k = 0; k < tentativas; k++) {
    await zerar([A, B, C], true); const p = await campo(B.page);
    await B.page.mouse.move(p.x, p.y); await sleep(800);
    parciais.push(await janela("w7_seta_parada_3,5s", cond, rep, A, async () => { await sleep(3500); return 0; }, b(parado()), c(parado()), 3.5, { tentativa: k + 1 }));
    await B.page.mouse.move(30, 885); await sleep(1500);
  }
}

const pgs = {};
let A, B, C;
try {
  const p = await abrirUsuarios(["dbg-editor-a", "dbg-editor-b", "dbg-leitor"], { viewport: { width: 1440, height: 900 } });
  dados.navegador = p["dbg-editor-a"].context().browser().version();
  A = await preparar(p["dbg-editor-a"]); B = await preparar(p["dbg-editor-b"]); C = await preparar(p["dbg-leitor"]);
  await entrar(A, URL_MAIN); await sleep(4000);
  if (SOMENTE_CAMPOS) dados.fracao_do_laco_original_sobre_campo_marcado = await A.page.evaluate(() => {
    const scope = [...document.querySelectorAll('main')].find((m) => m.className.includes('p-3') && m.className.includes('overflow-y-auto')); let dentro = 0, campo = 0, total = 0;
    for (const ph of [0, 1, 2]) for (let i = 0; i < 1200; i++) { const x = 850 + 480 * Math.sin(i * 0.045 + ph), y = 470 + 260 * Math.sin(i * 0.031 + ph * 1.3); total++; const el = document.elementFromPoint(x, y); if (el && scope.contains(el)) { dentro++; if (el.closest('[data-colab-path]')) campo++; } }
    return { pontos: total, sobre_o_scope: dentro, sobre_campo_marcado: campo, fracao_campo: +(campo / total).toFixed(3) };
  });
  const ordem = [];
  for (let r = 1; r <= REPS; r++) ordem.push(r % 2 ? ["base", "com"] : ["com", "base"]);
  for (let r = 1; r <= REPS; r++) for (const cond of ordem[r - 1]) { console.log(`== rep ${r}: fase ${cond} ==`); await fase(cond, r, A, B, C); }
  dados.erros = Object.fromEntries(Object.entries({ A, B, C }).map(([k, v]) => { const e = errosDe(v.page, { fase: "uso" }); return [k, { console: e.console.length, pageerror: e.pageerror.length, rede4xx5xx: e.rede.length, falhas: e.falhas.map((x) => x.url.slice(0, 90) + " " + x.erro), pageerror_txt: e.pageerror.map((x) => x.texto.slice(0, 200)), rede_txt: e.rede.map((x) => x.status + " " + x.url.slice(0, 120)) }]; }));
  dados.terminou = true;
} catch (e) { dados.falha = String(e?.stack ?? e).slice(0, 2000); console.error("FALHOU:", e); }
finally { salvar(); await fechar(); console.log("fim; dados em", SAIDA); }
