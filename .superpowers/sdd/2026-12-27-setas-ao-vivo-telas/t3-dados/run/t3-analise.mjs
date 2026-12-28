// Analise da medida da tentativa 3 (B = 2, C = 3), lado a lado. So le os dados; nao mede nada. Uso: node t3-analise.mjs [--json]
// Le, para cada rodada (t3-2-r1, t3-3-r1, t3-2-r2, t3-3-r2): <p>-medida-dados-campos.json + <p>-campos.log (6c/9c),
// <p>-perfil-dados.json (+ perfis .cpuprofile.gz) + <p>-8c.log (8c) e o registrador de ambiente (logs/ambiente.log).
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const LOGS = path.join(AQUI, "..", "logs");
const RODADAS = [["2", "r1"], ["3", "r1"], ["2", "r2"], ["3", "r2"]].map(([v, r]) => ({ v, r, p: `t3-${v}-${r}` }));
const med = (a) => { const s = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const f = (x, c = 2) => (Number.isFinite(x) ? x.toFixed(c) : "-");
const faixa = (a) => (a.length ? Math.max(...a) - Math.min(...a) : NaN);
const lista = (a, c = 1) => "[" + a.map((x) => f(x, c)).join("; ") + "]";

// ── ambiente ──
function lerAmbiente() {
  const arq = path.join(LOGS, "ambiente.log"); if (!fs.existsSync(arq)) return [];
  const out = []; let cur = null;
  for (const l of fs.readFileSync(arq, "utf8").split("\n")) {
    const m = l.match(/^== (\d{4}-\d\d-\d\d) (\d\d):(\d\d):(\d\d) load= ([\d.]+)/);
    if (m) { cur = { t: new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}`).getTime(), load1: +m[5], vsc: 0, mine: 0, outro: 0, outros_top: [] }; out.push(cur); continue; }
    const p = l.match(/^\s*([\d.]+)\s+(\d+)\s+(.*)$/); if (!p || !cur) continue;
    const cpu = +p[1], cmd = p[3];
    if (/Visual Studio Code/.test(cmd)) cur.vsc += cpu;
    else if (/ms-playwright|headless|palco-5199|t3-medida|\/t3\/wt-|Chromium/.test(cmd)) cur.mine += cpu;
    else { cur.outro += cpu; cur.outros_top.push(`${cpu.toFixed(0)}% ${cmd.replace(/^.*\//, "").slice(0, 28)}`); }
  }
  return out;
}
const AMB = lerAmbiente();
function ambiente(t0, t1) {
  const s = AMB.filter((x) => x.t >= t0 - 2500 && x.t <= t1 + 2500); if (!s.length) return null;
  const m = (k) => s.reduce((a, x) => a + x[k], 0) / s.length;
  return { load1: m("load1"), vsc: m("vsc"), outro: m("outro"), outro_max: Math.max(...s.map((x) => x.outro)), n: s.length };
}
// "[11:54:20 PM] rep1 base w9c_...:" -> epoch (dia: o de `inicio`, avancando se o relogio voltar)
function tempos(logTexto, inicioMs) {
  const out = []; let dia = new Date(inicioMs); dia.setHours(0, 0, 0, 0); let ult = inicioMs;
  for (const l of logTexto.split("\n")) {
    const m = l.match(/^\[(\d+):(\d\d):(\d\d) (AM|PM)\] rep(\d) (base|com) ([^:]+):/); if (!m) continue;
    let h = +m[1] % 12 + (m[4] === "PM" ? 12 : 0);
    let t = dia.getTime() + ((h * 60 + +m[2]) * 60 + +m[3]) * 1000;
    if (t < ult - 3600e3) { dia = new Date(dia.getTime() + 86400e3); t = dia.getTime() + ((h * 60 + +m[2]) * 60 + +m[3]) * 1000; }
    ult = t; out.push({ fim: t, rep: +m[5], cond: m[6], nome: m[7] });
  }
  return out;
}
const lerJson = (p) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null);

// ── 6c / 9c ──
function campos(r) {
  const d = lerJson(path.join(AQUI, `${r.p}-medida-dados-campos.json`)); if (!d) return null;
  const logp = path.join(LOGS, `${r.p}-campos.log`); const ts = fs.existsSync(logp) ? tempos(fs.readFileSync(logp, "utf8"), Date.parse(d.gerado_em)) : [];
  const J = d.janelas.map((j, i) => ({ ...j, fim: ts[i]?.fim, ini: ts[i] ? ts[i].fim - j.dur_s * 1000 : null }));
  for (const j of J) j.amb = j.ini ? ambiente(j.ini, j.fim) : null;
  const w = (nome, cond, rep) => J.find((j) => j.medida === nome && j.cond === cond && j.rep === rep);
  const por = (nome) => [1, 2, 3].map((rep) => ({ rep, base: w(nome, "base", rep), com: w(nome, "com", rep) }));
  return { d, J, w6: por("w6c_rolar_campos"), w9: por("w9c_grade_campos"), gates: d.gates, erros: d.erros, terminou: d.terminou, falha: d.falha };
}
// ── 8c ──
function gcMsS(arquivoGz, pasta) {
  try {
    const p = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(pasta, arquivoGz))).toString());
    const idGc = new Set(p.nodes.filter((n) => n.callFrame.functionName === "(garbage collector)").map((n) => n.id));
    let gc = 0, tot = 0; for (let i = 0; i < p.samples.length; i++) { const dlt = i + 1 < p.samples.length ? p.timeDeltas[i + 1] : 0; if (dlt <= 0) continue; tot += dlt; if (idGc.has(p.samples[i])) gc += dlt; }
    return { gc_ms_s: gc / 1000 / ((p.endTime - p.startTime) / 1e6) };
  } catch (e) { return null; }
}
function oitoC(r) {
  const d = lerJson(path.join(AQUI, `${r.p}-perfil-dados.json`)); if (!d) return null;
  const logp = path.join(LOGS, `${r.p}-8c.log`);
  const J = d.janelas.map((j) => ({ ...j }));
  // tempos: as linhas do log de 8c tem "rep1 base w9c/sem:" -> casar por ordem
  if (fs.existsSync(logp)) {
    const dia0 = Date.parse(d.gerado_em); let dia = new Date(dia0); dia.setHours(0, 0, 0, 0); let ult = dia0; let k = 0;
    for (const l of fs.readFileSync(logp, "utf8").split("\n")) {
      const m = l.match(/^\[(\d+):(\d\d):(\d\d) (AM|PM)\] rep(\d) (base|com) ([^:]+)\/(\w+):/); if (!m) continue;
      const h = +m[1] % 12 + (m[4] === "PM" ? 12 : 0); let t = dia.getTime() + ((h * 60 + +m[2]) * 60 + +m[3]) * 1000; if (t < ult - 3600e3) { dia = new Date(dia.getTime() + 86400e3); t = dia.getTime() + ((h * 60 + +m[2]) * 60 + +m[3]) * 1000; } ult = t;
      const j = J[k++]; if (j) { j.fim = t; j.ini = t - j.dur_s * 1000; j.amb = ambiente(j.ini, j.fim); }
    }
  }
  const pasta = path.join(AQUI, `${r.p}-perfil-dados`);
  for (const j of J) if (j.arquivo) j.gc = gcMsS(j.arquivo, pasta)?.gc_ms_s ?? null;
  const w = (nome, tipo, cond, rep) => J.find((j) => j.medida === nome && j.tipo === tipo && j.cond === cond && j.rep === rep);
  const por = (nome, tipo) => [1, 2, 3].map((rep) => ({ rep, base: w(nome, tipo, "base", rep), com: w(nome, tipo, "com", rep) }));
  const resumo = lerJson(path.join(AQUI, `${r.p}-perfil-resumo.json`));
  return { d, J, micro_dom: d.micro ? `${d.micro.nos_do_scope} / ${d.micro.nos_data_colab_path}` : "-", w8: por("w8c", "sem"), w9: por("w9c", "sem"), w8p: por("w8c", "perfil"), gates: d.gates, erros: d.erros, terminou: d.terminou, falha: d.falha, resumo };
}

const dados = RODADAS.map((r) => ({ ...r, c: campos(r), o: oitoC(r) }));
const delta = (pares, k) => pares.filter((x) => x.base && x.com).map((x) => x.com[k] - x.base[k]);
const campo = (pares, cond, k) => pares.map((x) => x[cond]?.[k]);
const linhasAmb = (j) => (j?.amb ? `load ${f(j.amb.load1, 1)}, VSCode ${f(j.amb.vsc, 0)}%, outros ${f(j.amb.outro, 0)}% (max ${f(j.amb.outro_max, 0)}%)` : "-");
const V = ["2", "3"];
const ord = ["2-r1", "3-r1", "2-r2", "3-r2"].map((id) => dados.find((x) => `${x.v}-${x.r}` === id));
const juntar = (v, fn) => [].concat(...dados.filter((x) => x.v === v).map((x) => fn(x) ?? []));
const jc = (x) => x.c?.J.filter((j) => j.medida === "w6c_rolar_campos") ?? [];
// contagens por segundo (janelas "conta" da 8c; por janela = contagens / dur_s)
const contaS = (x, medida, cond, chave) => (x.o ? x.o.J.filter((j) => j.medida === medida && j.tipo === "conta" && j.cond === cond && j.contagens).map((j) => j.contagens[chave] / j.dur_s) : []);

function relatorio() {
  const L = [];
  L.push("## Tabela B x C (2 x 3), por rodada (3 repeticoes cada) e juntando as 2 rodadas (6 repeticoes)\n");
  L.push("| medida | 2 r1 | 3 r1 | 2 r2 | 3 r2 | 2 (6 reps) | 3 (6 reps) |\n|---|---|---|---|---|---|---|");
  const linha = (nome, fn, fmt = (a) => `${f(med(a))} (${f(Math.min(...a))} a ${f(Math.max(...a))})`) => {
    const cel = (x) => { const a = fn(x); return a && a.length ? fmt(a) : "-"; };
    L.push(`| ${nome} | ${ord.map(cel).join(" | ")} | ${fmt(juntar("2", fn))} | ${fmt(juntar("3", fn))} |`);
  };
  linha("**8c** delta ms/s (sem Profiler; mediana, min a max)", (x) => x.o && delta(x.o.w8, "script_ms_s"));
  linha("8c com ms/s", (x) => x.o && campo(x.o.w8, "com", "script_ms_s"));
  linha("8c base ms/s", (x) => x.o && campo(x.o.w8, "base", "script_ms_s"));
  linha("8c com ms/quadro", (x) => x.o && campo(x.o.w8, "com", "script_ms_quadro"));
  linha("8c commits/s (com)", (x) => x.o && campo(x.o.w8, "com", "commits_s"));
  linha("8c msgs rec/s (com)", (x) => x.o && campo(x.o.w8, "com", "msgs_rec_s"));
  linha("**6c** delta ms/s", (x) => x.c && delta(x.c.w6, "script_ms_s"));
  linha("6c com ms/s", (x) => x.c && campo(x.c.w6, "com", "script_ms_s"));
  linha("6c base ms/s", (x) => x.c && campo(x.c.w6, "base", "script_ms_s"));
  linha("**6c** com ms/quadro", (x) => x.c && campo(x.c.w6, "com", "script_ms_quadro"));
  linha("6c base ms/quadro", (x) => x.c && campo(x.c.w6, "base", "script_ms_quadro"));
  linha("**9c** delta ms/s (corrida do 6c: OFICIAL)", (x) => x.c && delta(x.c.w9, "script_ms_s"));
  linha("9c delta ms/s (corrida da 8c, 'sem': conferencia)", (x) => x.o && delta(x.o.w9, "script_ms_s"));
  L.push("");
  L.push("| contagem | " + ord.map((x) => `${x.v} ${x.r}`).join(" | ") + " | 2 (soma) | 3 (soma) |\n|---|---|---|---|---|---|---|");
  const cnt = (nome, fn) => { const v = ord.map(fn); const s = (vv) => dados.filter((x) => x.v === vv).map(fn).reduce((a, b) => a + (b ?? 0), 0); L.push(`| ${nome} | ${v.map((x) => x ?? "-").join(" | ")} | ${s("2")} | ${s("3")} |`); };
  cnt("6c: janelas 'com' com ms/quadro > 4 (de 3)", (x) => (x.c ? jc(x).filter((j) => j.cond === "com" && j.script_ms_quadro > 4).length : null));
  cnt("6c: tarefas > 50 ms (soma 6 janelas)", (x) => (x.c ? jc(x).reduce((a, j) => a + j.tarefas_longas.n, 0) : null));
  cnt("9c: tarefas > 50 ms (soma 6 janelas)", (x) => (x.c ? x.c.J.filter((j) => j.medida === "w9c_grade_campos").reduce((a, j) => a + j.tarefas_longas.n, 0) : null));
  cnt("8c/9c(corrida da 8c): tarefas > 50 ms (janelas 'sem', soma)", (x) => (x.o ? x.o.J.filter((j) => (j.medida === "w8c" || j.medida === "w9c") && j.tipo === "sem").reduce((a, j) => a + j.tarefas_longas, 0) : null));
  cnt("8c: tarefas > 50 ms (todas as janelas w8c, todos os tipos)", (x) => (x.o ? x.o.J.filter((j) => j.medida === "w8c").reduce((a, j) => a + j.tarefas_longas, 0) : null));
  cnt("6c: quadros perdidos (soma 'com')", (x) => (x.c ? jc(x).filter((j) => j.cond === "com").reduce((a, j) => a + j.quadros_perdidos, 0) : null));
  cnt("6c: quadros perdidos (soma 'base')", (x) => (x.c ? jc(x).filter((j) => j.cond === "base").reduce((a, j) => a + j.quadros_perdidos, 0) : null));
  L.push("");

  // chamadas por segundo (8c, janelas "conta")
  L.push("## Chamadas por segundo em quem RECEBE (8c, janelas 'conta', fase 'com'; mediana das 3 repeticoes por rodada; cada `elementFromPoint` = 1 `pontoDaAncora` que chegou ao fim)\n");
  L.push("| contagem/s | 2 r1 | 3 r1 | 2 r2 | 3 r2 | 2 (6 reps) | 3 (6 reps) |\n|---|---|---|---|---|---|---|");
  for (const [nome, k] of [["**elementFromPoint/s** (= `pontoDaAncora`/s, proxy)", "elementFromPoint"], ["querySelectorAll('[data-colab-path]')/s (varreduras)", "qsa_data_colab_path"], ["getComputedStyle/s", "getComputedStyle"], ["getBoundingClientRect/s", "getBoundingClientRect"], ["contains/s", "contains"], ["commits do React/s (janela 'conta')", "commits_s"]]) {
    const g = k === "commits_s" ? (x) => (x.o ? x.o.J.filter((j) => j.medida === "w8c" && j.tipo === "conta" && j.cond === "com").map((j) => j.commits_s) : []) : (x) => contaS(x, "w8c", "com", k);
    const cel = (x) => { const a = g(x); return a.length ? `${f(med(a), 1)} (${lista(a, 1).slice(1, -1)})` : "-"; };
    L.push(`| ${nome} | ${ord.map(cel).join(" | ")} | ${f(med(juntar("2", g)), 1)} | ${f(med(juntar("3", g)), 1)} |`);
  }
  L.push("");
  L.push("Base (fase 'base', 8c 'conta'): elementFromPoint/s por versao = " + V.map((v) => `${v}: ${f(med(juntar(v, (x) => contaS(x, "w8c", "base", "elementFromPoint"))), 1)}`).join("; ") + ". 9c 'conta' com (quem envia; deve ser ~0): elementFromPoint/s = " + V.map((v) => `${v}: ${f(med(juntar(v, (x) => contaS(x, "w9c", "com", "elementFromPoint"))), 1)}`).join("; ") + "\n");

  // dispersao 6c
  L.push("## Dispersao do 6c por versao (janela a janela; script ms/s; rep 2 = unica na ordem com->base)\n");
  L.push("| rodada | rep | ordem | base ms/s | com ms/s | delta | com ms/quadro | base quadros perdidos | com quadros perdidos | ambiente (janela 'com') | ambiente (janela 'base') |\n|---|---|---|---|---|---|---|---|---|---|---|");
  for (const x of ord) if (x.c) for (const p of x.c.w6) {
    const b = p.base, c = p.com; if (!b || !c) continue;
    L.push(`| ${x.v} ${x.r} | ${p.rep} | ${p.rep === 2 ? "com->base" : "base->com"} | ${f(b.script_ms_s)} | ${f(c.script_ms_s)} | ${f(c.script_ms_s - b.script_ms_s)} | ${f(c.script_ms_quadro)} | ${b.quadros_perdidos} | ${c.quadros_perdidos} | ${linhasAmb(c)} | ${linhasAmb(b)} |`);
  }
  L.push("");
  L.push("| rodada | faixa do delta 6c (max-min) | classe | faixa do 6c 'com' ms/s | faixa do 6c ms/quadro | faixa da base 6c |\n|---|---|---|---|---|---|");
  const classe = (x) => (x <= 15 ? "estreita" : x >= 40 ? "LARGA" : "intermediaria");
  for (const x of ord) if (x.c) { const dl = delta(x.c.w6, "script_ms_s"); L.push(`| ${x.v} ${x.r} | ${f(faixa(dl))} (${lista(dl)}) | ${classe(faixa(dl))} | ${f(faixa(campo(x.c.w6, "com", "script_ms_s")))} | ${f(faixa(campo(x.c.w6, "com", "script_ms_quadro")))} | ${f(faixa(campo(x.c.w6, "base", "script_ms_s")))} |`); }
  for (const v of V) { const dl = juntar(v, (x) => (x.c ? delta(x.c.w6, "script_ms_s") : [])); L.push(`| ${v} (6 reps juntas) | ${f(faixa(dl))} (${lista(dl)}) | ${classe(faixa(dl))} | - | - | - |`); }
  L.push("");
  // 8c janela a janela
  L.push("## 8c (w8c, 'sem' Profiler), janela a janela\n");
  L.push("| rodada | rep | base ms/s | com ms/s | delta | com ms/quadro | commits/s (com) | msgs rec/s (com) | ambiente (com) | ambiente (base) |\n|---|---|---|---|---|---|---|---|---|---|");
  for (const x of ord) if (x.o) for (const p of x.o.w8) {
    const b = p.base, c = p.com; if (!b || !c) continue;
    L.push(`| ${x.v} ${x.r} | ${p.rep} | ${f(b.script_ms_s)} | ${f(c.script_ms_s)} | ${f(c.script_ms_s - b.script_ms_s)} | ${f(c.script_ms_quadro)} | ${f(c.commits_s)} | ${f(c.msgs_rec_s)} | ${linhasAmb(c)} | ${linhasAmb(b)} |`);
  }
  L.push("");
  L.push("## 9c (w9c; corrida do 6c = oficial), janela a janela\n");
  L.push("| rodada | rep | base ms/s | com ms/s | delta | com ms/quadro | tarefas>50ms (com) |\n|---|---|---|---|---|---|---|");
  for (const x of ord) if (x.c) for (const p of x.c.w9) { const b = p.base, c = p.com; if (!b || !c) continue; L.push(`| ${x.v} ${x.r} | ${p.rep} | ${f(b.script_ms_s)} | ${f(c.script_ms_s)} | ${f(c.script_ms_s - b.script_ms_s)} | ${f(c.script_ms_quadro)} | ${c.tarefas_longas.n} |`); }
  L.push("");
  L.push("## 9c (corrida da 8c, janelas 'sem'; conferencia), janela a janela\n");
  L.push("| rodada | rep | base ms/s | com ms/s | delta |\n|---|---|---|---|---|");
  for (const x of ord) if (x.o) for (const p of x.o.w9) { const b = p.base, c = p.com; if (!b || !c) continue; L.push(`| ${x.v} ${x.r} | ${p.rep} | ${f(b.script_ms_s)} | ${f(c.script_ms_s)} | ${f(c.script_ms_s - b.script_ms_s)} |`); }
  L.push("");
  // integridade
  L.push("## Integridade\n");
  L.push("| rodada | portoes 8c | portoes 6c/9c | DOM (nos / paths) 8c | DOM 6c | pageerror / rede 4xx-5xx (A, B, C) 8c | idem 6c | terminou 8c / 6c | falha |\n|---|---|---|---|---|---|---|---|---|");
  for (const x of ord) {
    const g = (a) => (a ? `${a.filter((q) => q.ok).length}/${a.length}` : "-");
    const dom = (J) => { const j = J?.find((q) => q.dom); return j ? `${j.dom.nos_do_scope} / ${j.dom.data_colab_path_do_scope}` : "-"; };
    const er = (e) => (e ? ["A", "B", "C"].map((k) => `${e[k]?.pageerror ?? "?"}/${e[k]?.rede4xx5xx ?? "?"}`).join(", ") : "-");
    L.push(`| ${x.v} ${x.r} | ${g(x.o?.gates)} | ${g(x.c?.gates)} | ${x.o ? (x.o.micro_dom ?? "ver nota") : "-"} | ${dom(x.c?.J)} | ${er(x.o?.erros)} | ${er(x.c?.erros)} | ${x.o?.terminou ?? "-"} / ${x.c?.terminou ?? "-"} | ${(x.o?.falha || x.c?.falha || "-").toString().slice(0, 80)} |`);
  }
  L.push("");

  // veredito pela regra escrita (melhoria-peso.md)
  const d8 = (v) => juntar(v, (x) => (x.o ? delta(x.o.w8, "script_ms_s") : []));
  const b2 = d8("2"), c3 = d8("3");
  const com6_3 = juntar("3", (x) => (x.c ? campo(x.c.w6, "com", "script_ms_quadro") : []));
  const longas3 = dados.filter((x) => x.v === "3").reduce((a, x) => a + (x.c ? x.c.J.filter((j) => j.tarefas_longas && j.tarefas_longas.n != null).reduce((s, j) => s + j.tarefas_longas.n, 0) : 0) + (x.o ? x.o.J.filter((j) => typeof j.tarefas_longas === "number").reduce((s, j) => s + j.tarefas_longas, 0) : 0), 0);
  const longas2 = dados.filter((x) => x.v === "2").reduce((a, x) => a + (x.c ? x.c.J.filter((j) => j.tarefas_longas && j.tarefas_longas.n != null).reduce((s, j) => s + j.tarefas_longas.n, 0) : 0) + (x.o ? x.o.J.filter((j) => typeof j.tarefas_longas === "number").reduce((s, j) => s + j.tarefas_longas, 0) : 0), 0);
  const o9_2 = juntar("2", (x) => (x.c ? delta(x.c.w9, "script_ms_s") : [])), o9_3 = juntar("3", (x) => (x.c ? delta(x.c.w9, "script_ms_s") : []));
  const a_ok = med(c3) < med(b2) && Math.max(...c3) < Math.min(...b2);
  const b_ok = com6_3.length === 6 && Math.max(...com6_3) <= 4;
  const c_ok = longas3 === 0;
  const d_ok = med(o9_3) - med(o9_2) <= 15;
  L.push("## Veredito pela regra escrita (melhoria-peso.md, 'Regra do veredito da tentativa 3')\n");
  L.push(`- (a) 8c: mediana 3 = ${f(med(c3))} vs mediana 2 = ${f(med(b2))}; faixa 3 = ${f(Math.min(...c3))} a ${f(Math.max(...c3))}; faixa 2 = ${f(Math.min(...b2))} a ${f(Math.max(...b2))}; exige max(3) < min(2): **${a_ok ? "PASSA" : "FALHA"}**`);
  L.push(`- (b) 6c com ms/quadro da 3 (6 janelas): ${lista(com6_3, 2)}; max ${f(Math.max(...com6_3), 2)} <= 4: **${b_ok ? "PASSA" : "FALHA"}**`);
  L.push(`- (c) tarefas > 50 ms da 3 (6c + 9c + 8c): ${longas3} (da 2: ${longas2}): **${c_ok ? "PASSA" : "FALHA"}**`);
  L.push(`- (d) 9c da 3 (corrida do 6c): mediana ${f(med(o9_3))} (${f(Math.min(...o9_3))} a ${f(Math.max(...o9_3))}) vs 2: ${f(med(o9_2))} (${f(Math.min(...o9_2))} a ${f(Math.max(...o9_2))}); diferenca ${f(med(o9_3) - med(o9_2))} <= 15: **${d_ok ? "PASSA" : "FALHA"}**`);
  L.push(`- **Conjunto: ${a_ok && b_ok && c_ok && d_ok ? "ACEITA a 3" : "DESCARTA a 3"}**`);
  L.push(`- Linha '8c <= +75': 3 = ${f(med(c3))} (${med(c3) <= 75 ? "BATEU" : "nao bateu"}); 2 = ${f(med(b2))}. Estimativa na escala de ontem (razao 3/2 x 85,78) = ${f((med(c3) / med(b2)) * 85.78)} (ESTIMATIVA, nao medida).`);
  return L.join("\n");
}
if (process.argv.includes("--json")) fs.writeFileSync(path.join(AQUI, "t3-analise.json"), JSON.stringify(dados.map((x) => ({ v: x.v, r: x.r, c: x.c && { w6: x.c.w6, w9: x.c.w9 }, o: x.o && { w8: x.o.w8, w9: x.o.w9, w8p: x.o.w8p } })), null, 1));
console.log(relatorio());
