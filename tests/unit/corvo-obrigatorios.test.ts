/**
 * Campos obrigatórios em 2 níveis (Deploy E, Task 10C) — o corvo avisa o campo obrigatório que falta para o card seguir (R4(b)).
 * O corvo só ORIENTA: tudo o que ele mostra de obrigatório vem de `destinoDropComObrig`/`moverDiretoPermitido`/`limiteDoModelo` (Task 7), as mesmas funções do
 * arraste e do "Mover para…". Aqui se prova a LISTA (destinos), a FALA (blocos e balão), o ESTADO (itens, permissão, trava) e que o corvo não faz conta própria.
 * Padrão dos `corvo-*.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { destinosDoCorvo } from "@/lib/corvo/destinos";
import { lerKanbanAutoConfig, type KanbanAutoConfig } from "@/lib/kanban-auto";
import { lerObrigConfig, type ObrigConfig } from "@/lib/obrigatorios/regra";
import type { ModeloObrig } from "@/lib/obrigatorios/saida-kanban";
import { moverDiretoPermitido } from "@/lib/obrigatorios/saida-kanban";
import { CASOS_DESTINOS, cfgCorvo, modeloDoCaso } from "../fixtures/corvo-destinos-casos";

// ───────────────────────── montagem (a mesma de obrigatorios-saida-kanban.test.ts) ─────────────────────────
/** Config do kanban com o fluxo `fluxo` (as chaves viram colunas); `reqs` = requisitos do kanban; coluna sem requisito = manual. */
function kanban(fluxo: string[], reqs: Record<string, string[]>, extra: Record<string, unknown> = {}): KanbanAutoConfig {
  return lerKanbanAutoConfig({
    kanban_automatico: true,
    status_kanban: fluxo.map((k) => ({ key: k, label: k })),
    kanban_requisitos: reqs,
    kanban_requisitos_excecoes: {},
    revenda_kanban_colunas: [],
    revenda_kanban_requisitos: {},
    ...extra,
  });
}
/** O fluxo a..e com TODAS as colunas automáticas (cada uma exige a condição `x`), menos as de `manuais`. */
function fluxoAE(manuais: string[] = [], extra: Record<string, unknown> = {}): KanbanAutoConfig {
  const fl = ["a", "b", "c", "d", "e"];
  return kanban(fl, Object.fromEntries(fl.filter((k) => !manuais.includes(k)).map((k) => [k, ["x"]])), extra);
}
const obrig = (colunas: Record<string, string>, comprado: Record<string, string> = {}): ObrigConfig =>
  lerObrigConfig({ obrig_colunas: { proprio: colunas, comprado } }, [...Object.keys(colunas), ...Object.keys(comprado)]);
const card = (status: string | null, extra: Partial<ModeloObrig> = {}): ModeloObrig => ({ origem: "interno", status_desenvolvimento: status, ordem_criacao_enviada: true, lancado: false, ...extra });
const NCM_VAZIO = { x: true, ncm_preenchido: false };
const NCM_OK = { x: true, ncm_preenchido: true };
const NCM = "ncm_preenchido";
const SEM_X = { x: false, ncm_preenchido: false };
/** Os destinos do corvo para um card parado em `status` (a coluna efetiva = a gravada). */
const destinos = (cfg: KanbanAutoConfig, status: string, ob: ObrigConfig | undefined, cond: Record<string, boolean>, extra: Partial<ModeloObrig> = {}) =>
  destinosDoCorvo({ modelo: card(status, extra), cfg, cond, statusEfetivo: status, obrig: ob });
const chaves = (d: { seguir: { key: string }[]; manuais: { key: string }[] }) => ({ seguir: d.seguir.map((x) => x.key), manuais: d.manuais.map((x) => x.key) });

// ───────────────────────── fatia 1: a lista de destinos ─────────────────────────
describe("corvo × obrigatórios — destinosDoCorvo", () => {
  it("sem_obrig_igual_a_hoje: sem `obrig` e com `obrig` vazia o resultado é o de hoje (os casos de corvo-destinos), com obrigFaltando [] e obrigNoLimite []", () => {
    const vazia = lerObrigConfig(null, null);
    let conferidos = 0;
    for (const c of CASOS_DESTINOS) {
      const cfg = cfgCorvo(c.cfg);
      const modelo = modeloDoCaso(c);
      const base = { modelo, cfg, cond: c.cond, statusEfetivo: c.status, transicoes: c.transicoes };
      const sem = destinosDoCorvo(base);
      const com = destinosDoCorvo({ ...base, obrig: vazia });
      expect(com, c.nome).toEqual(sem);
      expect(sem.obrigNoLimite, c.nome).toEqual([]);
      for (const d of [...sem.seguir, ...sem.manuais]) {
        expect(d.obrigFaltando, `${c.nome} · ${d.key}`).toEqual([]);
        expect(d.acao, `${c.nome} · ${d.key}`).not.toBe("bloquear_obrigatorio");
        expect(d.acao, `${c.nome} · ${d.key}`).not.toBe("nada");
        conferidos++;
      }
      expect(sem.seguir.map((d) => ({ key: d.key, faltando: d.faltando, acao: d.acao })), c.nome).toEqual(c.esperado.seguir);
      expect(sem.manuais.map((d) => d.key), c.nome).toEqual(c.esperado.manuais);
    }
    expect(conferidos).toBeGreaterThan(20);
  });

  it("destino_alem_do_limite_lista_o_campo (chave ligada; NCM exigido a partir de c e vazio; card em c): d e e ficam em `seguir` com bloquear_obrigatorio", () => {
    const d = destinos(fluxoAE(), "c", obrig({ [NCM]: "c" }), NCM_VAZIO);
    expect(d.seguir.map((x) => ({ key: x.key, acao: x.acao, obrigFaltando: x.obrigFaltando }))).toEqual([
      { key: "d", acao: "bloquear_obrigatorio", obrigFaltando: [NCM] },
      { key: "e", acao: "bloquear_obrigatorio", obrigFaltando: [NCM] },
    ]);
    expect(d.seguir[0].estrela).toBe(true);
    expect(d.seguir.every((x) => x.pousa_em === x.key)).toBe(true);
  });

  it("destino_manual_alem_do_limite_so_obrigatorio: coluna d MANUAL além do teto, requisito de entrada de b não cumprido → obrigFaltando [ncm] e faltando [] (o requisito de b não aparece)", () => {
    const cfg = fluxoAE(["d"]);
    const cond = { x: false, ncm_preenchido: false }; // o requisito `x` não está cumprido: `faltandoPara` das automáticas anteriores NÃO é item deste destino
    const d = destinos(cfg, "a", obrig({ [NCM]: "c" }), cond);
    const manual = d.manuais.find((x) => x.key === "d")!;
    expect(manual).toBeDefined();
    expect(manual.obrigFaltando).toEqual([NCM]);
    expect(manual.faltando).toEqual([]);
    expect(manual.acao).toBe("bloquear_obrigatorio");
  });

  it("destino_ate_o_limite_sem_obrigatorio: card em a, NCM exigido em c → c não tem obrigFaltando, d tem", () => {
    // `x` falso: o card ainda não passou de a (com `x` cumprido o motor já o teria posto em c, e b e c seriam "já cumpridas")
    const d = destinos(fluxoAE(), "a", obrig({ [NCM]: "c" }), SEM_X);
    const por = (k: string) => [...d.seguir, ...d.manuais].find((x) => x.key === k)!;
    expect(por("c").obrigFaltando).toEqual([]);
    expect(por("c").acao).toBe("bloquear_faltando"); // o requisito do kanban continua sendo item do destino, não do obrigatório
    expect(por("d").obrigFaltando).toEqual([NCM]);
    expect(por("e").obrigFaltando).toEqual([NCM]);
  });

  it("voltar_e_reprovado_sem_obrigatorio: card em c (teto c): b (manual, anterior) e reprovado sem obrigFaltando; card EM reprovado: d, além do teto, tem; c não (I-A)", () => {
    const fl = ["a", "b", "c", "d", "reprovado", "e"];
    const cfg = kanban(fl, { a: ["x"], c: ["x"], d: ["x"], e: ["x"] }); // b e reprovado são manuais
    const ob = obrig({ [NCM]: "c" });
    const emC = destinos(cfg, "c", ob, NCM_VAZIO);
    const todos = [...emC.seguir, ...emC.manuais];
    for (const k of ["b", "reprovado"]) {
      const x = todos.find((y) => y.key === k);
      expect(x, k).toBeDefined();
      expect(x!.obrigFaltando, k).toEqual([]);
      expect(x!.acao, k).not.toBe("bloquear_obrigatorio");
    }
    expect(todos.find((y) => y.key === "d")!.obrigFaltando).toEqual([NCM]);
    // o card EM reprovado: o destino manual/automático além do teto tem obrigFaltando; até o teto não
    const emR = destinos(cfg, "reprovado", ob, NCM_VAZIO);
    const todosR = [...emR.seguir, ...emR.manuais];
    expect(todosR.find((y) => y.key === "d")!.obrigFaltando).toEqual([NCM]);
    expect(todosR.find((y) => y.key === "e")!.obrigFaltando).toEqual([NCM]);
    expect(todosR.find((y) => y.key === "c")?.obrigFaltando ?? []).toEqual([]);
  });

  it("fixado_no_teto_sem_pronto_falso (I-1): fixado em b (manual) com NCM exigido a partir de b: a NÃO é destino, nenhum `nada`; c, d, e em `seguir` com obrigFaltando", () => {
    const cfg = fluxoAE(["b"]);
    const d = destinos(cfg, "b", obrig({ [NCM]: "b" }), NCM_VAZIO);
    const todos = [...d.seguir, ...d.manuais];
    expect(todos.map((x) => x.key)).not.toContain("a");
    expect(todos.some((x) => x.acao === "nada")).toBe(false);
    expect(d.seguir.map((x) => ({ key: x.key, acao: x.acao, obrigFaltando: x.obrigFaltando }))).toEqual([
      { key: "c", acao: "bloquear_obrigatorio", obrigFaltando: [NCM] },
      { key: "d", acao: "bloquear_obrigatorio", obrigFaltando: [NCM] },
      { key: "e", acao: "bloquear_obrigatorio", obrigFaltando: [NCM] },
    ]);
    expect(d.obrigNoLimite).toEqual([NCM]);
    // preenchido: o card solta (a vira destino com `soltar`) e nada falta
    const ok = destinos(cfg, "b", obrig({ [NCM]: "b" }), NCM_OK);
    expect(ok.obrigNoLimite).toEqual([]);
    expect([...ok.seguir, ...ok.manuais].every((x) => x.obrigFaltando.length === 0)).toBe(true);
  });

  it("fixado_depois_do_teto_sem_pronto_falso (I-1, 'ou depois dele'): b e d manuais, teto b, card fixado em d → a e c NÃO são destino; e em `seguir` com obrigFaltando", () => {
    const cfg = fluxoAE(["b", "d"]);
    const d = destinos(cfg, "d", obrig({ [NCM]: "b" }), NCM_VAZIO);
    const todos = [...d.seguir, ...d.manuais];
    const ks = todos.map((x) => x.key);
    expect(ks).not.toContain("a");
    expect(ks).not.toContain("c");
    expect(todos.some((x) => x.acao === "nada")).toBe(false);
    expect(d.seguir.map((x) => ({ key: x.key, obrigFaltando: x.obrigFaltando }))).toEqual([{ key: "e", obrigFaltando: [NCM] }]);
    expect(d.obrigNoLimite).toEqual([NCM]);
  });

  it("parado_antes_de_teto_manual_lista_o_campo (R6): c MANUAL exigida, card parado em b: d e e com obrigFaltando; c em `manuais` sem obrigFaltando", () => {
    const cfg = fluxoAE(["c"]);
    const d = destinos(cfg, "b", obrig({ [NCM]: "c" }), NCM_VAZIO);
    expect(d.seguir.map((x) => ({ key: x.key, acao: x.acao, obrigFaltando: x.obrigFaltando }))).toEqual([
      { key: "d", acao: "bloquear_obrigatorio", obrigFaltando: [NCM] },
      { key: "e", acao: "bloquear_obrigatorio", obrigFaltando: [NCM] },
    ]);
    expect(d.manuais.map((x) => ({ key: x.key, obrigFaltando: x.obrigFaltando }))).toEqual([{ key: "c", obrigFaltando: [] }]);
    // o card ainda está ANTES do limite (c): o "onde ele está" não é trava
    expect(d.obrigNoLimite).toEqual([]);
  });

  it("chave_desligada_usa_mover_direto: a mesma situação com o kanban automático desligado → obrigFaltando de moverDiretoPermitido e acao bloquear_obrigatorio", () => {
    const cfg = fluxoAE([], { kanban_automatico: false });
    const ob = obrig({ [NCM]: "c" });
    const d = destinos(cfg, "a", ob, NCM_VAZIO);
    const todos = [...d.seguir, ...d.manuais];
    for (const x of todos) {
      const mv = moverDiretoPermitido(card("a"), cfg, ob, NCM_VAZIO, x.key);
      expect(x.obrigFaltando, x.key).toEqual(mv.ok ? [] : mv.faltam);
      expect(x.acao === "bloquear_obrigatorio", x.key).toBe(!mv.ok);
    }
    expect(todos.find((x) => x.key === "d")).toMatchObject({ acao: "bloquear_obrigatorio", obrigFaltando: [NCM] });
    expect(todos.find((x) => x.key === "c")!.obrigFaltando).toEqual([]);
    // card no teto, chave desligada: o campo aparece em obrigNoLimite
    expect(destinos(cfg, "c", ob, NCM_VAZIO).obrigNoLimite).toEqual([NCM]);
  });

  it("ordenação: `seguir` vai pelo total (obrigFaltando + os de `faltando` que não estão em obrigFaltando), crescente; a estrela é a 1ª", () => {
    const cfg = fluxoAE();
    const d = destinos(cfg, "a", obrig({ [NCM]: "c" }), SEM_X);
    const total = (x: { obrigFaltando: string[]; faltando: string[] }) => x.obrigFaltando.length + x.faltando.filter((k) => !x.obrigFaltando.includes(k)).length;
    const totais = d.seguir.map(total);
    expect(totais).toEqual([...totais].sort((p, q) => p - q));
    expect(d.seguir.map((x) => x.key)).toEqual(["b", "c", "d", "e"]);
    expect(d.seguir.filter((x) => x.estrela).map((x) => x.key)).toEqual(["b"]);
    // d e e: o campo obrigatório + o requisito do kanban que também falta (2), contra 1 de b e c
    expect(totais).toEqual([1, 1, 2, 2]);
    expect(d.seguir.find((x) => x.key === "d")).toMatchObject({ obrigFaltando: [NCM], faltando: ["x"] });
    // a chave que é obrigatória E requisito do kanban conta UMA vez no total
    const reqs = { a: ["x"], b: ["x"], c: ["x", NCM], d: ["x", NCM], e: ["x", NCM] };
    const dup = destinos(kanban(["a", "b", "c", "d", "e"], reqs), "a", obrig({ [NCM]: "c" }), SEM_X);
    const dd = dup.seguir.find((x) => x.key === "d")!;
    expect(dd.faltando).toContain(NCM);
    expect(dd.obrigFaltando).toEqual([NCM]);
    expect(total(dd)).toBe(dd.faltando.length);
  });

  it("obrigNoLimite: antes do limite e loja sem obrigatório ativo = []; card no teto = os campos; depois do teto também", () => {
    const cfg = fluxoAE();
    const ob = obrig({ [NCM]: "c" });
    expect(destinos(cfg, "a", ob, NCM_VAZIO).obrigNoLimite).toEqual([]);
    expect(destinos(cfg, "b", ob, NCM_VAZIO).obrigNoLimite).toEqual([]);
    expect(destinos(cfg, "c", ob, NCM_VAZIO).obrigNoLimite).toEqual([NCM]);
    expect(destinos(cfg, "d", ob, NCM_VAZIO).obrigNoLimite).toEqual([NCM]);
    expect(destinos(cfg, "c", ob, NCM_OK).obrigNoLimite).toEqual([]);
    expect(destinos(cfg, "c", undefined, NCM_VAZIO).obrigNoLimite).toEqual([]);
    expect(destinos(cfg, "c", lerObrigConfig(null, null), NCM_VAZIO).obrigNoLimite).toEqual([]);
  });
});

// ───────────────────────── a fonte: o corvo não faz conta própria ─────────────────────────
/** As CHAMADAS (não menções) às funções que decidem obrigatório sem passar pela Task 7: tira comentários de bloco e de linha e as linhas de import. */
function chamadasProibidas(texto: string): string[] {
  const semBloco = texto.replace(/\/\*[\s\S]*?\*\//g, " ");
  const achados: string[] = [];
  for (const linha of semBloco.split("\n")) {
    if (/^\s*\*/.test(linha) || /^\s*import\b/.test(linha)) continue;
    const codigo = linha.replace(/\/\/.*$/, "");
    for (const m of codigo.matchAll(/\b(limiteObrig|veredito|exigidosNaPosicao|destinoDrop|derivarModelo|statusParaGate)\s*\(/g)) achados.push(m[1]);
  }
  return achados;
}
function arquivos(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...arquivos(p));
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("corvo × obrigatórios — corvo_sem_conta_propria (anti-drift de fonte)", () => {
  it("o próprio teste ignora comentário e import e conta CHAMADA de verdade (destinoDropComObrig e moverDiretoPermitido são as permitidas)", () => {
    expect(chamadasProibidas("// destinoDrop(x)\n")).toEqual([]);
    expect(chamadasProibidas("/**\n * limiteObrig(\n */\nconst a = 1;\n")).toEqual([]);
    expect(chamadasProibidas("import { destinoDrop } from \"x\";\n")).toEqual([]);
    expect(chamadasProibidas("const d = destinoDrop(x);\n")).toEqual(["destinoDrop"]);
    expect(chamadasProibidas("const l = limiteObrig (a);\n")).toEqual(["limiteObrig"]);
    expect(chamadasProibidas("const d = destinoDropComObrig(a); const m = moverDiretoPermitido(b); const l = limiteDoModelo(c);\n")).toEqual([]);
  });
  it("em src/lib/corvo/ e em corvo/useCorvo.ts não há chamada a limiteObrig(, veredito(, exigidosNaPosicao(, destinoDrop( cru, derivarModelo( nem statusParaGate(", () => {
    const alvos = [...arquivos("src/lib/corvo"), "src/components/planejamento/planejamento-detail/corvo/useCorvo.ts"];
    expect(alvos.length).toBeGreaterThan(5);
    const maus: string[] = [];
    for (const arq of alvos) {
      const achados = chamadasProibidas(readFileSync(arq, "utf-8"));
      if (achados.length) maus.push(`${arq}: ${[...new Set(achados)].join(", ")}`);
    }
    expect(maus).toEqual([]);
  });
});
