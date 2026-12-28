// Le medida-dados.json e imprime as tabelas (markdown) com mediana, delta (com - base, repeticao a repeticao) e dispersao. Nao mede nada.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const d = JSON.parse(fs.readFileSync(path.join(AQUI, process.argv[2] ?? "medida-dados.json"), "utf8"));
const med = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const f = (x, c = 2) => (Number.isFinite(x) ? x.toFixed(c) : "-");
const J = d.janelas.filter((j) => j.medida !== "aquecimento_descartar");
const reps = [...new Set(J.map((j) => j.rep))];
// agrega as tentativas de w7 de uma repeticao: soma de script / soma de tempo
function agregar(medida, cond, rep) {
  const js = J.filter((j) => j.medida.startsWith(medida) && j.cond === cond && j.rep === rep);
  if (!js.length) return null;
  const dur = js.reduce((a, j) => a + j.dur_s, 0), soma = (k) => js.reduce((a, j) => a + j[k] * j.dur_s, 0) / dur;
  const quadros = js.reduce((a, j) => a + j.quadros, 0);
  return {
    dur, script_ms_s: soma("script_ms_s"), tarefa_ms_s: soma("tarefa_ms_s"), layout_ms_s: soma("layout_ms_s"), estilo_ms_s: soma("estilo_ms_s"), quadros,
    script_ms_quadro: quadros ? (soma("script_ms_s") * dur) / quadros : NaN,
    long_n: js.reduce((a, j) => a + j.tarefas_longas.n, 0), long_max: Math.max(0, ...js.map((j) => j.tarefas_longas.max_ms)), perdidos: js.reduce((a, j) => a + j.quadros_perdidos, 0),
    setas_com: js.reduce((a, j) => a + j.setas_amostras_com_seta, 0), setas_n: js.reduce((a, j) => a + j.setas_amostras, 0),
    nos: js[0].dom.nos_do_scope, paths: js[0].dom.data_colab_path_do_scope, js,
  };
}
function par(medida, chave) {
  const base = [], com = [], delta = [];
  for (const r of reps) { const b = agregar(medida, "base", r), c = agregar(medida, "com", r); if (b) base.push(b[chave]); if (c) com.push(c[chave]); if (b && c) delta.push(c[chave] - b[chave]); }
  return { base, com, delta, mb: med(base), mc: med(com), md: med(delta), dmin: Math.min(...delta), dmax: Math.max(...delta), dispersao_base: Math.max(...base) - Math.min(...base) };
}
const veredito = (p) => (!p.delta.length ? "-" : Math.abs(p.md) <= Math.max(p.dispersao_base, 0) && p.dmin <= 0 && p.dmax >= 0 ? "sem diferenca mensuravel" : "diferenca real");
const linhas = [];
const MED = [["w0_ocioso", "0. ocioso (referencia: ninguem mexe)"], ["w8_rajada_recebida", "8. rajada recebida (B e C mexem sem parar; A parado)"], ["w4_tres_mexendo", "4. 10 s de movimento (A, B e C mexem)"], ["w9_grade_so_eu_mexo", "9. ponteiro sobre a grade (so A mexe)"], ["w5_rolar_com_1_seta_quase_parada", "5. rolar com 1 seta desenhada"], ["w6_rolar_com_2_mexendo", "6. 2 pessoas mexendo + eu rolando"], ["w7_seta_parada", "7. 1 seta parada (so o relogio de 250 ms)"], ["w9c_grade_campos", "9c. ponteiro varrendo os CENTROS dos campos (so A mexe)"], ["w6c_rolar_campos", "6c. eu rolando + B e C varrendo os campos"]];
linhas.push("| medida | base script ms/s | com setas script ms/s | delta ms/s (mediana; min a max) | com: ms/quadro | tarefas > 50 ms (com) | quadros perdidos (base / com) | setas desenhadas (amostras com seta) | leitura |", "|---|---|---|---|---|---|---|---|---|");
MED.splice(0, MED.length, ...MED.filter(([k]) => J.some((j) => j.medida.startsWith(k))));
for (const [k, nome] of MED) {
  const p = par(k, "script_ms_s"), q = par(k, "script_ms_quadro"), lg = reps.map((r) => agregar(k, "com", r)).filter(Boolean), pb = reps.map((r) => agregar(k, "base", r)).filter(Boolean);
  linhas.push(`| ${nome} | ${f(p.mb)} | ${f(p.mc)} | ${f(p.md)} (${f(p.dmin)} a ${f(p.dmax)}) | ${f(q.mc)} (base ${f(q.mb)}) | ${lg.reduce((a, x) => a + x.long_n, 0)} (max ${Math.max(0, ...lg.map((x) => x.long_max))} ms) | ${pb.reduce((a, x) => a + x.perdidos, 0)} / ${lg.reduce((a, x) => a + x.perdidos, 0)} | ${lg.reduce((a, x) => a + x.setas_com, 0)}/${lg.reduce((a, x) => a + x.setas_n, 0)} | ${veredito(p)} |`);
}
linhas.push("", "Por repeticao (script ms/s base -> com):");
for (const [k] of MED) { const p = par(k, "script_ms_s"); linhas.push(`- ${k}: base [${p.base.map((x) => f(x)).join("; ")}] com [${p.com.map((x) => f(x)).join("; ")}] delta [${p.delta.map((x) => f(x)).join("; ")}]`); }
// mensagens por segundo no WebSocket
const soma = (o) => Object.entries(o ?? {}).filter(([k]) => k.startsWith("cursor_pos") || k === "cursor_sai").reduce((a, [, v]) => a + v, 0);
const det = (o) => JSON.stringify(o ?? {});
linhas.push("", "Mensagens do canal de setas (so o topico do cursor da colecao; sem presenca nem heartbeat):", "| janela | quem | enviadas/s (pos + sai) | recebidas/s | detalhe enviadas | detalhe recebidas |", "|---|---|---|---|---|---|");
for (const [m, cond, quem] of [["w8_rajada_recebida", "com", "A"], ["w8_rajada_recebida", "com", "B"], ["w8_rajada_recebida", "com", "C"], ["w8_rajada_recebida", "base", "A"], ["w4_tres_mexendo", "com", "A"], ["w9_grade_so_eu_mexo", "base", "A"], ["w9_grade_so_eu_mexo", "com", "A"], ["w3_aba_escondida_eu_mexo", "com", "A"], ["w5_rolar_com_1_seta_quase_parada", "com", "B"], ["w0_ocioso", "com", "A"], ["w9c_grade_campos", "base", "A"], ["w9c_grade_campos", "com", "A"], ["w6c_rolar_campos", "com", "B"], ["w6c_rolar_campos", "com", "C"], ["w6c_rolar_campos", "com", "A"]]) {
  const js = J.filter((j) => j.medida === m && j.cond === cond); if (!js.length) continue;
  const alvo = (j) => (quem === "A" ? j.ws.A.cursor_topico_da_colecao : j.ws[quem].cursor_topico_da_colecao);
  const dur = js.reduce((a, j) => a + j.dur_s, 0);
  const env = js.reduce((a, j) => a + soma(alvo(j).env), 0), rec = js.reduce((a, j) => a + soma(alvo(j).rec), 0);
  const agg = (dir) => { const o = {}; for (const j of js) for (const [k, v] of Object.entries(alvo(j)[dir])) o[k] = (o[k] ?? 0) + v; return o; };
  linhas.push(`| ${m} (${cond}, ${js.length} jan.) | ${quem} | ${f(env / dur)} | ${f(rec / dur)} | ${det(agg("env"))} | ${det(agg("rec"))} |`);
}
if (d.fracao_do_laco_original_sobre_campo_marcado) linhas.push("", "Fracao do laco de mouse ORIGINAL (janelas 4, 6, 8, 9) que cai sobre campo marcado (estimativa por elementFromPoint, topo da tela): " + JSON.stringify(d.fracao_do_laco_original_sobre_campo_marcado));
const dom = J[0]?.dom; linhas.push("", `DOM do scope (<main> que rola): ${dom?.nos_do_scope} nos, ${dom?.data_colab_path_do_scope} [data-colab-path], scrollHeight ${dom?.scrollHeight}, clientWidth ${dom?.clientWidth}.`);
linhas.push(`Portoes: ${d.gates.map((g) => `rep${g.rep}/${g.cond}: ${g.setas_desenhadas_em_A} seta(s) em A ${g.ok ? "ok" : "FALHOU"}`).join("; ")}`);
linhas.push(`Eventos reais por janela (A/B/C), media: ` + ["w4_tres_mexendo", "w6_rolar_com_2_mexendo"].map((m) => { const js = J.filter((j) => j.medida === m); return `${m} ${["A", "B", "C"].map((x) => f(med(js.map((j) => j.eventos_de_mouse_ou_roda[x] / j.dur_s)), 0)).join("/")} por s`; }).join("; "));
linhas.push(`Erros de console/rede (fase de uso): ${JSON.stringify(Object.fromEntries(Object.entries(d.erros).map(([k, v]) => [k, { console: v.console, pageerror: v.pageerror, rede4xx5xx: v.rede4xx5xx, falhas: v.falhas.length }])))}`);
console.log(linhas.join("\n"));
