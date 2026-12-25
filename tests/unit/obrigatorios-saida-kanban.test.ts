/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 7: o limite (D9) ligado ao kanban automático, no cliente.
 * `derivarComObrig`, `posicaoParaObrig`, `posicaoEnvioParaObrig`, `destinoDropComObrig` e `moverDiretoPermitido` espelham `_kanban_derivar_lote`, `_obrig_posicoes`, a posição do envio de
 * `_obrig_faltas_envio` e `kanban_mover`. Aqui só a conta pura; o confronto com o banco vivo é tests/integration/obrig-anti-drift.test.ts.
 */
import { describe, it, expect } from "vitest";
import {
  derivarModelo, destinoDrop, entradaParaDerivacao, lerKanbanAutoConfig, statusDerivado, statusParaGate, type KanbanAutoConfig,
} from "@/lib/kanban-auto";
import { lerObrigConfig, type ObrigConfig } from "@/lib/obrigatorios/regra";
import {
  derivarComObrig, destinoDropComObrig, limiteDoModelo, moverDiretoPermitido, posicaoEnvioParaObrig, posicaoParaObrig, type ModeloObrig,
} from "@/lib/obrigatorios/saida-kanban";
import { CASOS, GATE_CASOS, FLUXO_GATE, REQS_GATE } from "../fixtures/kanban-auto-casos";

// ───────────────────────── montagem ─────────────────────────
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
const VAZIO: ObrigConfig = lerObrigConfig(null, null);
const NCM_VAZIO = { x: true, ncm_preenchido: false };
const NCM_OK = { x: true, ncm_preenchido: true };

// ───────────────────────── sem config = igual a hoje ─────────────────────────
describe("obrigatórios × kanban — sem_config_igual_a_hoje (as fixtures do kanban automático)", () => {
  // o caso 14 (fluxo vazio) não passa por config: board vazio vira as 14 colunas padrão
  const casos = CASOS.filter((c) => c.input.fluxo.length > 0);
  const daFixture = (c: (typeof CASOS)[number]) => {
    const cfg = kanban(c.input.fluxo, c.input.reqs, { kanban_requisitos_excecoes: c.input.exc });
    const m = card(c.input.status, { ordem_criacao_enviada: c.input.derivavel });
    return { cfg, m };
  };
  for (const c of casos) {
    it(`${c.nome}: derivação, arrastes e posição = a de hoje`, () => {
      const { cfg, m } = daFixture(c);
      expect(derivarComObrig(m, cfg, VAZIO, c.input.cond)).toEqual(statusDerivado(c.input));
      expect(derivarComObrig(m, cfg, VAZIO, c.input.cond)).toEqual(derivarModelo(m, cfg, c.input.cond));
      expect(limiteDoModelo(m, cfg, VAZIO, c.input.cond)).toEqual({ limite: null, faltam: [] });
      for (const a of c.arrastes) {
        expect(destinoDropComObrig(m, cfg, VAZIO, c.input.cond, a.para), `arrastar para ${a.para}`).toEqual(destinoDrop(c.input, a.para));
        expect(moverDiretoPermitido(m, cfg, VAZIO, c.input.cond, a.para)).toEqual({ ok: true });
      }
    });
  }
  it("a fixture traz pelo menos 15 casos com fluxo", () => expect(casos.length).toBeGreaterThanOrEqual(15));

  for (const g of GATE_CASOS) {
    it(`${g.nome}: a posição = o gate de hoje (salvo o card fixado, que fica na coluna gravada)`, () => {
      const cfg = kanban(FLUXO_GATE, REQS_GATE, { kanban_automatico: g.ligado });
      // as condições do gate são as REAIS do catálogo; o mapa é o dos casos
      const cond = g.cond;
      const m = card(g.status, { status_planejamento: g.plan ?? null });
      const d = derivarModelo(m, cfg, cond);
      const hoje = statusParaGate(g.ligado, d, g.status, g.plan ?? null);
      expect(hoje).toBe(g.esperado);
      const fixadoNoGate = g.ligado && d.fixado && hoje !== null;
      expect(posicaoParaObrig(m, cfg, VAZIO, cond)).toBe(fixadoNoGate ? g.status : g.esperado);
      // o envio vale a mais adiantada das duas: no fixado ANTES da posição derivada (G5) é o gate de hoje
      expect(posicaoEnvioParaObrig(m, cfg, VAZIO, cond)).toBe(g.esperado);
    });
  }
});

// ───────────────────────── o teto corta a derivação ─────────────────────────
describe("obrigatórios × kanban — derivação e posição seguem o limite", () => {
  const cfg = fluxoAE();
  const ob = obrig({ ncm_preenchido: "c" });
  it("derivacao_para_no_limite: o motor andaria até e, o campo vazio em c o segura (alvo, resultado, 1ª falha e o que falta)", () => {
    expect(derivarModelo(card("a"), cfg, NCM_VAZIO).alvo).toBe("e");
    const d = derivarComObrig(card("a"), cfg, ob, NCM_VAZIO);
    expect(d).toMatchObject({ derivavel: true, alvo: "c", resultado: "c", fixado: false, primeiraFalha: "d", faltando: ["ncm_preenchido"] });
    expect(derivarComObrig(card("a"), cfg, ob, NCM_OK)).toEqual(derivarModelo(card("a"), cfg, NCM_OK));
    expect(derivarComObrig(card("a"), cfg, ob, NCM_OK).resultado).toBe("e");
  });
  it("posicao_segue_o_limite: a posição é o alvo COM o teto; preenchido, é a derivada de sempre (= o gate)", () => {
    expect(posicaoParaObrig(card("a"), cfg, ob, NCM_VAZIO)).toBe("c");
    expect(posicaoParaObrig(card("a"), cfg, ob, NCM_OK)).toBe("e");
    expect(posicaoParaObrig(card("a"), cfg, ob, NCM_OK)).toBe(statusParaGate(true, derivarModelo(card("a"), cfg, NCM_OK), "a"));
    // o teto NÃO é o que statusParaGate (sem teto) devolve
    expect(statusParaGate(true, derivarModelo(card("a"), cfg, NCM_VAZIO), "a")).toBe("e");
  });
  it("card já adiante do teto não recua: a posição é a coluna em que ele está (o limite é o status gravado)", () => {
    expect(posicaoParaObrig(card("d"), cfg, ob, NCM_VAZIO)).toBe("d");
    expect(limiteDoModelo(card("d"), cfg, ob, NCM_VAZIO)).toEqual({ limite: "d", faltam: ["ncm_preenchido"] });
  });
  it("chave do kanban automático desligada: a posição é o status gravado (e o limite continua valendo no mover direto)", () => {
    const off = fluxoAE([], { kanban_automatico: false });
    expect(posicaoParaObrig(card("b"), off, ob, NCM_VAZIO)).toBe("b");
    expect(moverDiretoPermitido(card("b"), off, ob, NCM_VAZIO, "d")).toEqual({ ok: false, faltam: ["ncm_preenchido"] });
    expect(moverDiretoPermitido(card("b"), off, ob, NCM_VAZIO, "c")).toEqual({ ok: true });
  });
  it("sem Ordem = null; Reprovado no Desenvolvimento ou no Planejamento = null (qualquer caixa e espaço); status vazio com Ordem = null", () => {
    expect(posicaoParaObrig(card("a", { ordem_criacao_enviada: false }), cfg, ob, NCM_VAZIO)).toBeNull();
    expect(posicaoParaObrig(card(" Reprovado "), cfg, ob, NCM_VAZIO)).toBeNull();
    expect(posicaoParaObrig(card("b", { status_planejamento: "REPROVADO" }), cfg, ob, NCM_VAZIO)).toBeNull();
    // com Ordem e fora do Reprovado a posição é a derivada COM o teto (c), esteja o status gravado em b ou vazio
    expect(posicaoParaObrig(card("b", { status_planejamento: "planejado" }), cfg, ob, NCM_VAZIO)).toBe("c");
    expect(posicaoParaObrig(card(null), cfg, ob, NCM_VAZIO)).toBe("c");
  });
});

// ───────────────────────── arrastar ─────────────────────────
describe("obrigatórios × kanban — destinoDropComObrig (a ordem do kanban_mover)", () => {
  const cfg = fluxoAE(["d"]); // d manual
  const ob = obrig({ ncm_preenchido: "c" });
  it("drop_alem_do_limite_bloqueia: destino MANUAL além do limite (o drop puro fixaria)", () => {
    expect(destinoDrop(statusEntrada(cfg, card("a"), NCM_VAZIO), "d").acao).toBe("fixar");
    expect(destinoDropComObrig(card("a"), cfg, ob, NCM_VAZIO, "d")).toEqual({ acao: "bloquear_obrigatorio", status: "a", faltando: ["ncm_preenchido"] });
  });
  it("mover_auto_alem_do_limite: destino AUTOMÁTICO além do limite = bloquear_obrigatorio com os campos, não bloquear_ja_cumprida", () => {
    const todas = fluxoAE();
    expect(destinoDrop(statusEntrada(todas, card("a"), NCM_VAZIO), "d").acao).toBe("bloquear_ja_cumprida");
    expect(destinoDropComObrig(card("a"), todas, ob, NCM_VAZIO, "d")).toEqual({ acao: "bloquear_obrigatorio", status: "a", faltando: ["ncm_preenchido"] });
    expect(destinoDropComObrig(card("a"), todas, ob, NCM_VAZIO, "e").acao).toBe("bloquear_obrigatorio");
  });
  it("soltar_vai_ate_o_limite: o status do 'soltar' é o alvo COM o teto (e vai até e quando o campo é preenchido)", () => {
    const c = fluxoAE(["b"]); // b manual: o card está fixado nela
    const o = obrig({ ncm_preenchido: "d" });
    expect(destinoDropComObrig(card("b"), c, o, NCM_VAZIO, "a")).toEqual({ acao: "soltar", status: "d", faltando: [] });
    expect(destinoDropComObrig(card("b"), c, o, NCM_OK, "a")).toEqual({ acao: "soltar", status: "e", faltando: [] });
    expect(destinoDrop(statusEntrada(c, card("b"), NCM_VAZIO), "a")).toMatchObject({ acao: "soltar", status: "e" }); // sem o teto soltaria em e
  });
  it("drop_ate_o_limite_segue: destino até o limite = o que destinoDrop devolve", () => {
    const c = fluxoAE(["b"]);
    for (const para of ["a", "b", "c"]) {
      expect(destinoDropComObrig(card("a"), c, ob, NCM_VAZIO, para), para).toEqual(destinoDrop(statusEntrada(c, card("a"), NCM_VAZIO), para));
    }
  });
  it("drop_para_tras_e_reprovado_livres: voltar e ir para o Reprovado nunca são recusados pelo limite", () => {
    const c = kanban(["a", "b", "c", "d", "reprovado", "e"], { a: ["x"], b: ["x"], c: ["x"], d: ["x"], e: ["x"] });
    const o = obrig({ ncm_preenchido: "c" });
    for (const [status, para] of [["d", "b"], ["d", "a"], ["d", "reprovado"], ["a", "Reprovado"]] as const) {
      const r = destinoDropComObrig(card(status), c, o, NCM_VAZIO, para);
      expect(r.acao, `${status} -> ${para}`).not.toBe("bloquear_obrigatorio");
      expect(r).toEqual(destinoDrop(statusEntrada(c, card(status), NCM_VAZIO), para));
    }
  });
  it("teto_manual_para_na_ultima_automatica (R6): c manual e exigida, card em a → alvo e resultado = b; arrastar para c = o fixar do destinoDrop; preenchido anda até e", () => {
    const c = fluxoAE(["c"]);
    const d = derivarComObrig(card("a"), c, ob, NCM_VAZIO);
    expect(d).toMatchObject({ alvo: "b", resultado: "b", fixado: false, faltando: ["ncm_preenchido"] });
    expect(posicaoParaObrig(card("a"), c, ob, NCM_VAZIO)).toBe("b");
    expect(destinoDropComObrig(card("a"), c, ob, NCM_VAZIO, "c")).toEqual(destinoDrop(statusEntrada(c, card("a"), NCM_VAZIO), "c"));
    expect(destinoDropComObrig(card("a"), c, ob, NCM_VAZIO, "c")).toEqual({ acao: "fixar", status: "c", faltando: [] });
    expect(derivarComObrig(card("a"), c, ob, NCM_OK).resultado).toBe("e");
  });
  it("teto_manual_sem_automatica_fica (R6): sem coluna automática antes do teto manual o resultado é a coluna em que o card está", () => {
    const c = fluxoAE(["a", "b", "c"]);
    expect(derivarComObrig(card("a"), c, ob, NCM_VAZIO)).toMatchObject({ alvo: "a", resultado: "a" });
    // fixado em b (manual): continua em b
    expect(derivarComObrig(card("b"), c, ob, NCM_VAZIO)).toMatchObject({ alvo: "a", resultado: "b", fixado: true });
  });
  it("soltar_antes_de_teto_manual (R6): fixado em b manual, c automática, teto d manual → soltar para c", () => {
    const c = fluxoAE(["b", "d"]);
    const o = obrig({ ncm_preenchido: "d" });
    expect(destinoDropComObrig(card("b"), c, o, NCM_VAZIO, "c")).toEqual({ acao: "soltar", status: "c", faltando: [] });
  });
  it("soltar_no_teto_bloqueia (I-1): fixado NO teto (ou DEPOIS dele) com o campo vazio = bloquear_obrigatorio, nunca nada; com o campo preenchido = soltar", () => {
    const c = fluxoAE(["b"]);
    const o = obrig({ ncm_preenchido: "b" });
    expect(destinoDropComObrig(card("b"), c, o, NCM_VAZIO, "a")).toEqual({ acao: "bloquear_obrigatorio", status: "b", faltando: ["ncm_preenchido"] });
    expect(destinoDropComObrig(card("b"), c, o, NCM_OK, "a")).toEqual({ acao: "soltar", status: "e", faltando: [] });
    const c2 = fluxoAE(["b", "d"]);
    expect(destinoDropComObrig(card("d"), c2, o, NCM_VAZIO, "a")).toEqual({ acao: "bloquear_obrigatorio", status: "d", faltando: ["ncm_preenchido"] });
    expect(destinoDropComObrig(card("d"), c2, o, NCM_OK, "a")).toEqual({ acao: "soltar", status: "e", faltando: [] });
  });
  it("sem campo faltando e alvo igual à coluna do card, o 'soltar' vira nada (como o banco)", () => {
    const c = fluxoAE(["d"]);
    const o = obrig({ ncm_preenchido: "c" });
    // `x` falso: o motor não anda, o alvo é a coluna em que o card está (a) e o campo está preenchido: soltar para a não tem aonde ir
    const semX = { x: false, ncm_preenchido: true };
    expect(destinoDropComObrig(card("a"), c, o, semX, "a")).toEqual({ acao: "nada", status: "a", faltando: [] });
  });
  it("saindo_de_reprovado_alem_do_teto_bloqueia (I-A): do Reprovado (dentro do fluxo) só até o teto; o mover direto idem", () => {
    const fl = ["a", "b", "c", "d", "reprovado", "e"];
    const c = kanban(fl, { a: ["x"], b: ["x"], c: ["x"], d: ["x"], e: ["x"] });
    const o = obrig({ ncm_preenchido: "c" });
    const m = card("reprovado");
    expect(destinoDropComObrig(m, c, o, NCM_VAZIO, "d")).toEqual({ acao: "bloquear_obrigatorio", status: "reprovado", faltando: ["ncm_preenchido"] });
    // até o teto segue o drop puro (a ação); o status do "soltar" é o alvo COM o teto (c), não o e que o drop sem teto soltaria
    for (const para of ["c", "b"]) {
      const puro = destinoDrop(statusEntrada(c, m, NCM_VAZIO), para);
      expect(puro, para).toMatchObject({ acao: "soltar", status: "e" });
      expect(destinoDropComObrig(m, c, o, NCM_VAZIO, para), para).toEqual({ acao: puro.acao, status: "c", faltando: [] });
    }
    expect(moverDiretoPermitido(m, c, o, NCM_VAZIO, "d")).toEqual({ ok: false, faltam: ["ncm_preenchido"] });
    expect(moverDiretoPermitido(m, c, o, NCM_VAZIO, "c")).toEqual({ ok: true });
    expect(destinoDropComObrig(m, c, o, NCM_OK, "d").acao).not.toBe("bloquear_obrigatorio");
  });
  it("direto_alem_do_limite_nao_ok: além do limite não; até o limite, voltar e Reprovado sim; sem campo faltando, qualquer destino", () => {
    const c = fluxoAE();
    expect(moverDiretoPermitido(card("a"), c, ob, NCM_VAZIO, "d")).toEqual({ ok: false, faltam: ["ncm_preenchido"] });
    for (const para of ["a", "b", "c", "reprovado"]) expect(moverDiretoPermitido(card("a"), c, ob, NCM_VAZIO, para), para).toEqual({ ok: true });
    expect(moverDiretoPermitido(card("a"), c, ob, NCM_OK, "e")).toEqual({ ok: true });
  });
});

// ───────────────────────── fora do kanban, comprado, envio ─────────────────────────
describe("obrigatórios × kanban — card sem Ordem, lançado, comprado e a posição do envio", () => {
  const cfg = fluxoAE();
  const ob = obrig({ ncm_preenchido: "c" });
  it("card_sem_ordem_livre: sem Ordem (ou já lançado) a tela não aplica limite — o banco decide, como a regra global das prévias", () => {
    const sem = card("a", { ordem_criacao_enviada: false });
    expect(limiteDoModelo(sem, cfg, ob, NCM_VAZIO)).toEqual({ limite: null, faltam: [] });
    expect(destinoDropComObrig(sem, cfg, ob, NCM_VAZIO, "e")).toEqual(destinoDrop(statusEntrada(cfg, sem, NCM_VAZIO), "e"));
    expect(moverDiretoPermitido(sem, cfg, ob, NCM_VAZIO, "e")).toEqual({ ok: true });
    expect(posicaoParaObrig(sem, cfg, ob, NCM_VAZIO)).toBeNull();
    const lancado = card("a", { lancado: true });
    expect(limiteDoModelo(lancado, cfg, ob, NCM_VAZIO)).toEqual({ limite: null, faltam: [] });
    expect(derivarComObrig(lancado, cfg, ob, NCM_VAZIO)).toEqual(derivarModelo(lancado, cfg, NCM_VAZIO));
  });
  it("comprado_usa_colunas_do_fluxo_comprado: o card de revenda lê o nível `comprado`, o fluxo e os requisitos dele; o nível próprio não vale para ele", () => {
    const c = kanban(["a", "b", "c", "d", "e"], { a: ["x"], b: ["x"], c: ["x"], d: ["x"], e: ["x"] }, {
      revenda_kanban_colunas: ["a", "c", "d", "e"], revenda_kanban_requisitos: { a: ["x"], c: ["x"], d: ["x"], e: ["x"] },
    });
    const o = obrig({ ncm_preenchido: "b" }, { ncm_preenchido: "d", aviamento_definido: "a" });
    expect(limiteDoModelo(card("a"), c, o, NCM_VAZIO)).toEqual({ limite: "b", faltam: ["ncm_preenchido"] });
    const r = card("a", { origem: "revenda" });
    expect(limiteDoModelo(r, c, o, { ...NCM_VAZIO, aviamento_definido: false })).toEqual({ limite: "d", faltam: ["ncm_preenchido"] }); // aviamento = "não se aplica" no comprado
    expect(derivarComObrig(r, c, o, NCM_VAZIO)).toMatchObject({ alvo: "d", resultado: "d" });
    expect(destinoDropComObrig(r, c, o, NCM_VAZIO, "e").acao).toBe("bloquear_obrigatorio");
    expect(destinoDropComObrig(r, c, o, NCM_VAZIO, "d").acao).not.toBe("bloquear_obrigatorio");
    // b não está no fluxo do comprado: o destino "b" não existe para ele
    expect(destinoDropComObrig(r, c, o, NCM_VAZIO, "b").acao).toBe("fora_do_fluxo");
  });
  it("posição do envio — APERTA: fixado numa coluna manual DEPOIS da que exige o campo, com o gate (alvo) antes: vale a coluna gravada", () => {
    const c = kanban(["a", "b", "c", "d", "e"], { a: ["x"], b: ["x"], c: ["y"], e: ["x"] }); // d manual; c exige y (falta): o alvo é b
    const o = obrig({ ncm_preenchido: "c" });
    const cond = { x: true, y: false, ncm_preenchido: false };
    const m = card("d");
    expect(statusParaGate(true, derivarModelo(m, c, cond), "d")).toBe("b"); // o gate de hoje (sem teto) diz b
    expect(posicaoParaObrig(m, c, o, cond)).toBe("d"); // fixado: a coluna gravada
    expect(posicaoEnvioParaObrig(m, c, o, cond)).toBe("d"); // a mais adiantada
  });
  it("posição do envio — AFROUXA: fixado em b, o campo é exigido a partir de d, alvo e: o salvar usa b, o envio usa o gate COM o teto (d)", () => {
    const c = fluxoAE(["b"]);
    const o = obrig({ ncm_preenchido: "d" });
    const m = card("b");
    expect(posicaoParaObrig(m, c, o, NCM_VAZIO)).toBe("b");
    expect(posicaoEnvioParaObrig(m, c, o, NCM_VAZIO)).toBe("d");
    expect(statusParaGate(true, derivarModelo(m, c, NCM_VAZIO), "b")).toBe("e"); // sem o teto o gate diria e
  });
  it("posição do envio — Reprovado = null; sem Ordem = a coluna GRAVADA (como o banco), salvo Reprovado no Planejamento (null); status vazio = null", () => {
    expect(posicaoEnvioParaObrig(card("reprovado"), cfg, ob, NCM_VAZIO)).toBeNull();
    expect(posicaoEnvioParaObrig(card("b", { status_planejamento: "reprovado" }), cfg, ob, NCM_VAZIO)).toBeNull();
    expect(posicaoEnvioParaObrig(card("d", { ordem_criacao_enviada: false }), cfg, ob, NCM_VAZIO)).toBe("d");
    expect(posicaoEnvioParaObrig(card("d", { ordem_criacao_enviada: false, status_planejamento: "reprovado" }), cfg, ob, NCM_VAZIO)).toBeNull();
    expect(posicaoEnvioParaObrig(card(" Reprovado ", { ordem_criacao_enviada: false }), cfg, ob, NCM_VAZIO)).toBeNull();
    expect(posicaoEnvioParaObrig(card(null, { ordem_criacao_enviada: false }), cfg, ob, NCM_VAZIO)).toBeNull();
  });
  it("sem a regra ligada nada muda: as 6 funções devolvem o de hoje no card comum", () => {
    expect(limiteDoModelo(card("a"), cfg, VAZIO, NCM_VAZIO)).toEqual({ limite: null, faltam: [] });
    expect(derivarComObrig(card("a"), cfg, VAZIO, NCM_VAZIO)).toEqual(derivarModelo(card("a"), cfg, NCM_VAZIO));
    expect(posicaoParaObrig(card("a"), cfg, VAZIO, NCM_VAZIO)).toBe("e");
    expect(posicaoEnvioParaObrig(card("a"), cfg, VAZIO, NCM_VAZIO)).toBe("e");
    expect(moverDiretoPermitido(card("a"), cfg, VAZIO, NCM_VAZIO, "e")).toEqual({ ok: true });
  });
});

/** A entrada do kanban SEM teto (a que `destinoDrop` recebe no banco), para comparar com o que a biblioteca devolve. */
function statusEntrada(cfg: KanbanAutoConfig, m: ModeloObrig, cond: Record<string, boolean>) {
  return entradaParaDerivacao(m, cfg, cond);
}
