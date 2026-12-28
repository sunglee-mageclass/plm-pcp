// Tentativa 1: conta quantas vezes querySelectorAll roda por segundo na pagina de A durante uma janela 9c (A passa o ponteiro pelos CENTROS dos campos marcados,
// B e C parados fora da area, "com" companhia). So conta (contador no prototipo, restaurado no fim); nao muda codigo do app. NAO e a medida de tempo (o contador custa um pouco).
// Mesma loja, mesma colecao, mesma subcolecao e mesmo varrerCampos de medida-perfil.mjs. Dados: tentativa-1-conta-qsa.json
import { abrirUsuarios, fechar } from "/Users/sunglee/PLM + Criação/debugger/multiusuario.mjs";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const DUR = 10, REPS = 3;
const DB = "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
if (!/@(127\.0\.0\.1|localhost):/.test(DB)) throw new Error("banco nao e local");
const sql = (q) => execSync(`psql "${DB}" -X -At -c "${q.replace(/"/g, '\\"')}"`).toString().trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOJA = sql("select id from tenants where nome like 'Loja Debugger%' order by created_at desc limit 1");
const COL_MAIN = sql(`select id from colecoes where tenant_id='${LOJA}' and nome='Coleção Medida Setas'`);
const SUB = sql(`select id from colecao_subcolecoes where colecao_id='${COL_MAIN}' and nome='Sub M3'`);
const URL_MAIN = `/criacao/plan-tecido?colecao=${COL_MAIN}&sub=${SUB}`;
const BASE = "http://localhost:5199";
const SAIDA = path.join(AQUI, "tentativa-1-conta-qsa.json");
const dados = { gerado_em: new Date().toISOString(), loja: sql(`select nome from tenants where id='${LOJA}'`), colecao: COL_MAIN, sub: SUB, janelas: [] };

const CONTAR_ON = `(() => {
  const c = window.__cnt = { querySelectorAll: 0, qsa_data_colab_path: 0, nos_devolvidos_pelo_qsa_data_colab_path: 0, elementFromPoint: 0, getBoundingClientRect: 0 };
  const o = window.__orig = {};
  const w = (obj, nome, fab) => { o[nome] = [obj, obj[nome]]; obj[nome] = fab(obj[nome]); };
  w(Element.prototype, 'querySelectorAll', (f) => function (s) { const r = f.call(this, s); c.querySelectorAll++; if (String(s).includes('data-colab-path')) { c.qsa_data_colab_path++; c.nos_devolvidos_pelo_qsa_data_colab_path += r.length; } return r; });
  w(Document.prototype, 'querySelectorAll', (f) => function (s) { const r = f.call(this, s); c.querySelectorAll++; if (String(s).includes('data-colab-path')) { c.qsa_data_colab_path++; c.nos_devolvidos_pelo_qsa_data_colab_path += r.length; } return r; });
  w(Element.prototype, 'getBoundingClientRect', (f) => function () { c.getBoundingClientRect++; return f.call(this); });
  w(Document.prototype, 'elementFromPoint', (f) => function (x, y) { c.elementFromPoint++; return f.call(this, x, y); });
  return true; })()`;
const CONTAR_OFF = `(() => { for (const [nome, [obj, f]] of Object.entries(window.__orig)) obj[nome] = f; const c = window.__cnt; window.__orig = null; window.__cnt = null; return c; })()`;

async function laco(dur, passo) {
  const t0 = performance.now(); let i = 0;
  for (;;) { const agora = performance.now(); if (agora - t0 >= dur * 1000) break; const alvo = t0 + i * (1000 / 60); if (alvo > agora) await sleep(alvo - agora); await passo(i); i++; }
  return i;
}
const varrerCampos = (page) => async (dur) => {
  const pts = await page.evaluate(() => { const scope = [...document.querySelectorAll('main')].find((m) => m.className.includes('p-3') && m.className.includes('overflow-y-auto')); const out = [];
    for (const el of scope.querySelectorAll('[data-colab-path]')) { const r = el.getBoundingClientRect(); if (r.width > 16 && r.height > 10 && r.left > 380 && r.right < 1400 && r.top > 140 && r.bottom < 820) out.push({ x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }); }
    return out.sort((p, q) => p.y - q.y || p.x - q.x); });
  if (pts.length < 5) throw new Error("poucos campos visiveis: " + pts.length);
  const n = pts.length;
  const movs = await laco(dur, (i) => { const k = Math.floor(i / 2), f = k % (2 * (n - 1)), idx = f < n - 1 ? f : 2 * (n - 1) - f; return page.mouse.move(pts[idx].x + (i % 2), pts[idx].y); });
  return { movs, campos_visiveis: n };
};
async function zerar(pages) {
  for (const p of pages) { await p.evaluate(() => { const s = [...document.querySelectorAll('main')].find((m) => m.className.includes('p-3') && m.className.includes('overflow-y-auto')); if (s) s.scrollTop = 0; }); await p.mouse.move(30, 885); }
  await sleep(1200);
  const t0 = Date.now(); while (Date.now() - t0 < 7000 && (await pages[0].evaluate(() => document.querySelectorAll('[data-cursores-do-registro] [data-cursor-ao-vivo]').length)) > 0) await sleep(250);
}
async function entrar(page, url) {
  await page.goto(BASE + url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => { const m = [...document.querySelectorAll('main')].find((x) => x.className.includes('p-3') && x.className.includes('overflow-y-auto')); return m && m.querySelectorAll('[data-colab-path]').length > 300; }, null, { timeout: 120000 });
}

let pA, pB, pC;
try {
  const p = await abrirUsuarios(["dbg-editor-a", "dbg-editor-b", "dbg-leitor"], { viewport: { width: 1440, height: 900 } });
  [pA, pB, pC] = [p["dbg-editor-a"], p["dbg-editor-b"], p["dbg-leitor"]];
  await Promise.all([entrar(pA, URL_MAIN), entrar(pB, URL_MAIN), entrar(pC, URL_MAIN)]); await sleep(5000);
  await zerar([pA, pB, pC]);
  // portao: a seta de B aparece em A (companhia presente)
  const pt = await pB.evaluate(() => { const scope = [...document.querySelectorAll('main')].find((m) => m.className.includes('p-3') && m.className.includes('overflow-y-auto'));
    for (const el of scope.querySelectorAll('[data-colab-path]')) { const r = el.getBoundingClientRect(); if (r.width > 20 && r.height > 12 && r.top > 300 && r.bottom < 620 && r.left > 380 && r.right < 1300) return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; } return null; });
  await pB.mouse.move(pt.x, pt.y); await sleep(1500); await pB.mouse.move(pt.x + 3, pt.y + 1); await sleep(1500);
  dados.gate_setas_em_A = await pA.evaluate(() => document.querySelectorAll('[data-cursores-do-registro] [data-cursor-ao-vivo]').length);
  console.log("gate: setas em A =", dados.gate_setas_em_A);
  if (!(dados.gate_setas_em_A > 0)) throw new Error("portao falhou: B nao aparece em A");
  await pB.mouse.move(30, 885); await sleep(1500);
  await zerar([pA, pB, pC]);
  // aquecimento descartado (3 s) sem contador, depois 3 janelas de 10 s com contador
  await varrerCampos(pA)(3);
  for (let rep = 1; rep <= REPS; rep++) {
    await zerar([pA, pB, pC]);
    await pA.evaluate(CONTAR_ON); const t0 = Date.now();
    const r = await varrerCampos(pA)(DUR);
    const dt = (Date.now() - t0) / 1000; const c = await pA.evaluate(CONTAR_OFF);
    const j = { rep, dur_s: +dt.toFixed(2), ...r, contagens: c, qsa_por_s: +(c.querySelectorAll / dt).toFixed(2), qsa_data_colab_path_por_s: +(c.qsa_data_colab_path / dt).toFixed(2), nos_por_s: Math.round(c.nos_devolvidos_pelo_qsa_data_colab_path / dt), elementFromPoint_por_s: +(c.elementFromPoint / dt).toFixed(2), getBoundingClientRect_por_s: +(c.getBoundingClientRect / dt).toFixed(1) };
    dados.janelas.push(j); fs.writeFileSync(SAIDA, JSON.stringify(dados, null, 1));
    console.log(`rep${rep}: ${dt.toFixed(2)} s, qsa ${c.querySelectorAll} (${j.qsa_por_s}/s), qsa[data-colab-path] ${c.qsa_data_colab_path} (${j.qsa_data_colab_path_por_s}/s), nos devolvidos ${c.nos_devolvidos_pelo_qsa_data_colab_path} (${j.nos_por_s}/s), elementFromPoint ${j.elementFromPoint_por_s}/s, movimentos ${r.movs}, campos ${r.campos_visiveis}`);
  }
  dados.terminou = true;
} catch (e) { dados.falha = String(e?.stack ?? e).slice(0, 1500); console.error("FALHOU:", e); }
finally { fs.writeFileSync(SAIDA, JSON.stringify(dados, null, 1)); await fechar(); console.log("fim; dados em", SAIDA); }
