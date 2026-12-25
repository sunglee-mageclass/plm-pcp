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
import { PREFIXO_OBRIGATORIO, SUBTITULO_DESTINO_COM_OBRIGATORIO, TITULO_SAIR_DA_ETAPA, falaDoCorvo, type EstadoCorvo, type ItemFala } from "@/lib/corvo/fala";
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

// ───────────────────────── fatia 2: a fala (blocos, balão, "Pronto!") ─────────────────────────
const itemObrig = (chave: string, rotulo: string): ItemFala => ({
  key: `destino:0:${chave}`, label: PREFIXO_OBRIGATORIO + rotulo, alvo: { tipo: "campo", secao: "info", alvo: chave }, situacao: "pode", motivo: null, quemPode: [], obrigatorio: true,
});
const ITEM_NCM = itemObrig(NCM, "NCM");
const itemComum = (chave: string, label: string): ItemFala => ({ key: `destino:0:${chave}`, label, alvo: { tipo: "texto" }, situacao: "pode", motivo: null, quemPode: [] });
function estado(o: Partial<EstadoCorvo>): EstadoCorvo {
  return { fase: "kanban", destinos: null, destinoEscolhido: null, itensDestino: [], acaoDestino: null, explosao: [], ordem: [], lancar: [], silenciado: false, refNaHora: false, contadorAnterior: null, ...o };
}

describe("corvo × obrigatórios — falaDoCorvo", () => {
  // o teto é a ÚLTIMA coluna do fluxo e o card está nela: não sobra destino (nem `seguir`, nem `manuais`)
  const noFimDoFluxo = destinos(fluxoAE(), "e", obrig({ [NCM]: "e" }), NCM_VAZIO);
  // adiante do teto só há colunas MANUAIS (d e e): sem destino escolhido, o corvo pergunta "para qual coluna?" e a janela mostra o bloco
  const soManuaisAdiante = destinos(fluxoAE(["d", "e"]), "c", obrig({ [NCM]: "c" }), NCM_VAZIO);
  // card em c (teto c): `d` e `e` são destinos ALÉM do teto, cada um com o campo
  const alemDoTeto = destinos(fluxoAE(), "c", obrig({ [NCM]: "c" }), NCM_VAZIO);

  it("o desenho dos 2 casos sem destino: fim do fluxo e só manuais adiante (nenhum `nada` na lista)", () => {
    expect(chaves(noFimDoFluxo)).toEqual({ seguir: [], manuais: [] });
    expect(noFimDoFluxo.obrigNoLimite).toEqual([NCM]);
    expect(chaves(soManuaisAdiante)).toEqual({ seguir: [], manuais: ["d", "e"] });
    expect(soManuaisAdiante.manuais.map((x) => x.obrigFaltando)).toEqual([[NCM], [NCM]]);
    expect(soManuaisAdiante.obrigNoLimite).toEqual([NCM]);
    for (const d of [noFimDoFluxo, soManuaisAdiante]) expect([...d.seguir, ...d.manuais].some((x) => x.acao === "nada")).toBe(false);
  });

  it("no_teto_sem_destino_lista_o_campo (1): o teto é a última coluna → bloco 'Para sair desta etapa' com 'Preencher: NCM', contador 1, sem 'Pronto!', balão 'Falta 1 para sair desta etapa: NCM.'", () => {
    const f = falaDoCorvo(estado({ destinos: noFimDoFluxo, sairDaEtapa: [ITEM_NCM] }));
    expect(f.contador).toBe(1);
    expect(f.pronto).toBeNull();
    expect(f.precisaEscolher).toBe(false);
    expect(f.blocos.map((b) => b.id)).toEqual(["sair"]);
    expect(f.blocos[0]).toMatchObject({ titulo: TITULO_SAIR_DA_ETAPA, subtitulo: "1 item" });
    expect(f.blocos[0].itens).toEqual([ITEM_NCM]);
    expect(f.blocos[0].itens[0]).toMatchObject({ label: "Preencher: NCM", obrigatorio: true, alvo: { tipo: "campo", secao: "info", alvo: NCM } });
    expect(f.balao).toBe("Falta 1 para sair desta etapa: NCM.");
  });

  it("no_teto_sem_destino_lista_o_campo (2): adiante do teto só colunas manuais → a pergunta 'para qual coluna?' vem primeiro no balão, e a janela mostra o bloco", () => {
    const f = falaDoCorvo(estado({ destinos: soManuaisAdiante, sairDaEtapa: [ITEM_NCM] }));
    expect(f.precisaEscolher).toBe(true);
    expect(f.balao).toBe("Este card pode ir para 2 lugares (só movendo à mão). Toque em mim e me diga para onde vai!");
    expect(f.blocos.map((b) => b.id)).toEqual(["sair"]);
    expect(f.contador).toBe(1);
    expect(f.pronto).toBeNull();
  });

  it("fala_so_quando_o_numero_muda: o balão do bloco só sai quando o contador mudou (igual = calado; de 2 para 1 = fala)", () => {
    const base = { destinos: noFimDoFluxo, sairDaEtapa: [ITEM_NCM] };
    expect(falaDoCorvo(estado({ ...base, contadorAnterior: 1 })).balao).toBeNull();
    expect(falaDoCorvo(estado({ ...base, contadorAnterior: 2 })).balao).toBe("Falta 1 para sair desta etapa: NCM.");
    const dois = [ITEM_NCM, itemObrig("peso_preenchido", "Peso")];
    expect(falaDoCorvo(estado({ destinos: noFimDoFluxo, sairDaEtapa: dois, contadorAnterior: 1 })).balao).toBe("Faltam 2 para sair desta etapa: NCM e Peso.");
  });

  it("sair_da_etapa_so_sem_destino: com destino em jogo o bloco não existe (vale o do destino); com pendência da Explosão o ativo é o da Explosão", () => {
    // d e e além do teto: o ★ (d) é o destino em jogo e traz os mesmos campos
    const d = alemDoTeto;
    expect(d.seguir.map((x) => x.key)).toEqual(["d", "e"]);
    const comDestino = falaDoCorvo(estado({ destinos: d, destinoEscolhido: "d", itensDestino: [ITEM_NCM], acaoDestino: "bloquear_obrigatorio", sairDaEtapa: [ITEM_NCM] }));
    expect(comDestino.blocos.map((b) => b.id)).toEqual(["destino"]);
    expect(comDestino.blocos[0].subtitulo).toBe(`${SUBTITULO_DESTINO_COM_OBRIGATORIO} · 1 item`);
    expect(comDestino.balao).toBe('Falta 1 para ir para "d": NCM.'); // o rótulo do item entra SEM o prefixo
    expect(comDestino.contador).toBe(1);
    expect(comDestino.pronto).toBeNull(); // nunca "Pronto!" com campo obrigatório vazio
    // a Explosão tem pendência: ela é o bloco ativo, e o "sair" fica na lista depois dela
    const expl = falaDoCorvo(estado({ destinos: noFimDoFluxo, sairDaEtapa: [ITEM_NCM], explosao: [itemComum("nome", "Nome")] }));
    expect(expl.blocos.map((b) => b.id)).toEqual(["explosao", "sair"]);
    expect(expl.contador).toBe(1);
    expect(expl.balao).toBe("Falta 1 para enviar à Explosão: Nome.");
  });

  it("ordem dos blocos no quadro: Explosão → destino → sair → lançar; sem destino o 'sair' vence o 'lançar' como bloco ativo", () => {
    const f = falaDoCorvo(estado({ destinos: noFimDoFluxo, sairDaEtapa: [ITEM_NCM, itemObrig("peso_preenchido", "Peso")], lancar: [itemComum("lancado", "Defina a data real")] }));
    expect(f.blocos.map((b) => b.id)).toEqual(["sair", "lancar"]);
    expect(f.contador).toBe(2); // o do bloco ativo (sair), não o do lançar
    expect(f.balao).toBe("Faltam 2 para sair desta etapa: NCM e Peso.");
    // sem nada em `sairDaEtapa` (campo preenchido): volta a ser o que era (só o lançar)
    const g = falaDoCorvo(estado({ destinos: destinos(fluxoAE(), "e", obrig({ [NCM]: "e" }), NCM_OK), sairDaEtapa: [], lancar: [itemComum("lancado", "Defina a data real")] }));
    expect(g.blocos.map((b) => b.id)).toEqual(["lancar"]);
  });

  it("fora do quadro e lançado: o bloco 'sair' não existe (ele é do quadro)", () => {
    expect(falaDoCorvo(estado({ fase: "fora_kanban", destinos: null, sairDaEtapa: [ITEM_NCM], ordem: [itemComum("o", "Defina o Status")] })).blocos.map((b) => b.id)).toEqual(["ordem"]);
    expect(falaDoCorvo(estado({ fase: "lancado", sairDaEtapa: [ITEM_NCM] }))).toEqual({ contador: 0, balao: null, precisaEscolher: false, blocos: [], pronto: null });
  });

  it("pronto_so_sem_obrigatorio: contador 1 e 'pronto' nulo com o campo faltando; com o campo preenchido, contador 0 e 'Pronto!' (o destino que o quadro aceita)", () => {
    // card parado ANTES de um teto manual (R6): d e e além do teto pedem o campo; com o campo preenchido o card segue
    const cfg = fluxoAE(["c"]);
    const falta = destinos(cfg, "b", obrig({ [NCM]: "c" }), NCM_VAZIO);
    const fFalta = falaDoCorvo(estado({ destinos: falta, destinoEscolhido: "d", itensDestino: [ITEM_NCM], acaoDestino: falta.seguir[0].acao }));
    expect(fFalta).toMatchObject({ contador: 1, pronto: null, balao: 'Falta 1 para ir para "d": NCM.' });
    const ok = destinos(cfg, "b", obrig({ [NCM]: "c" }), NCM_OK);
    expect(ok.seguir.map((x) => x.key)).toEqual(["e"]);
    const fOk = falaDoCorvo(estado({ destinos: ok, itensDestino: [], acaoDestino: ok.seguir[0].acao }));
    expect(fOk.contador).toBe(0);
    expect(fOk.pronto).toBe("Pronto! O card já está indo para e.");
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
