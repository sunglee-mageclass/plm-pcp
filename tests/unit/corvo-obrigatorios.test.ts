/**
 * Campos obrigatórios em 2 níveis (Deploy E, Task 10C) — o corvo avisa o campo obrigatório que falta para o card seguir (R4(b)).
 * O corvo só ORIENTA: tudo o que ele mostra de obrigatório vem de `destinoDropComObrig`/`moverDiretoPermitido`/`limiteDoModelo` (Task 7), as mesmas funções do
 * arraste e do "Mover para…". Aqui se prova a LISTA (destinos), a FALA (blocos e balão), o ESTADO (itens, permissão, trava) e que o corvo não faz conta própria.
 * Padrão dos `corvo-*.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { destinosDoCorvo, totalDoDestino } from "@/lib/corvo/destinos";
import { PREFIXO_OBRIGATORIO, SUBTITULO_DESTINO_COM_OBRIGATORIO, TITULO_SAIR_DA_ETAPA, falaDoCorvo, fraseItem, type EstadoCorvo, type ItemFala } from "@/lib/corvo/fala";
import { chavesQuemPode, conferenciaDoCorvo, montarEstadoCorvo, type EntradaEstadoCorvo } from "@/components/planejamento/planejamento-detail/corvo/useCorvo";
import { ALVO_DA_CONDICAO, ALVO_DOS_OBRIG_DA_INTEGRACAO, alvoDaCondicao } from "@/lib/corvo/alvos";
import { PAGINA_DA_CONDICAO, regraDoItem, type TravasSheet } from "@/lib/corvo/permissao";
import { CONDICAO_BY_KEY } from "@/lib/kanban-condicoes";
import { OBRIG_CAMPOS } from "@/lib/obrigatorios/catalogo";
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
    const cfg = kanban(fl, { a: ["x"], c: ["x"], e: ["x"] }); // b, d e reprovado são manuais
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
    const cDoReprovado = todosR.find((y) => y.key === "c");
    expect(cDoReprovado, "c é destino do card em reprovado").toBeDefined();
    expect(cDoReprovado!.obrigFaltando).toEqual([]);
    expect(todosR.find((y) => y.key === "d")!.acao).toBe("bloquear_obrigatorio"); // d manual além do teto: o drop puro fixaria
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

  it("em_reprovado_sem_para_sair (revisão 10C, menor 2): card EM Reprovado nunca tem obrigNoLimite, nem quando a loja restringe o destino a ponto de nada sobrar (o campo não o segura: a saída é livre até o limite)", () => {
    const fl = ["a", "b", "c", "d", "reprovado", "e"];
    const cfg = kanban(fl, { a: ["x"], b: ["x"], c: ["x"], e: ["x"] }); // d e reprovado são manuais; a, b, c e e, automáticas
    const ob = obrig({ [NCM]: "c" });
    const emR = (transicoes?: Record<string, string[]>) => destinosDoCorvo({ modelo: card("reprovado"), cfg, cond: NCM_VAZIO, statusEfetivo: "reprovado", transicoes, obrig: ob });
    // a prova da revisão: `reprovado → b` (ou `a, b`) deixa o "soltar" pousar em c, que a lista não permite → nenhum destino; antes da correção sobrava `obrigNoLimite = [ncm]`
    for (const t of [{ reprovado: ["b"] }, { reprovado: ["a", "b"] }]) {
      const d = emR(t);
      expect(chaves(d), JSON.stringify(t)).toEqual({ seguir: [], manuais: [] });
      expect(d.obrigNoLimite, JSON.stringify(t)).toEqual([]);
    }
    // sem restrição (sobram destinos) e com o campo preenchido: também vazio
    expect(emR().obrigNoLimite).toEqual([]);
    expect(destinosDoCorvo({ modelo: card("reprovado"), cfg, cond: NCM_OK, statusEfetivo: "reprovado", obrig: ob }).obrigNoLimite).toEqual([]);
    // controle: o mesmo fluxo e a mesma config, com o card em `d` (depois do teto, FORA do Reprovado), seguem com o campo
    expect(destinos(cfg, "d", ob, NCM_VAZIO).obrigNoLimite).toEqual([NCM]);
    expect(destinos(cfg, "c", ob, NCM_VAZIO).obrigNoLimite).toEqual([NCM]);
    // a grafia do status não muda nada (a chave é normalizada)
    expect(destinosDoCorvo({ modelo: card("Reprovado"), cfg, cond: NCM_VAZIO, statusEfetivo: "Reprovado", transicoes: { Reprovado: ["b"] }, obrig: ob }).obrigNoLimite).toEqual([]);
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

// ───────────────────────── fatia 3: o estado do corvo (itens, permissão, trava, conferência, Explosão) ─────────────────────────
const PLAN = "criacao_planejamento";
const DEV = "criacao_desenvolvimento";
const LIVRE: TravasSheet = {
  sheetSomenteLeitura: false, planBloqueado: false, devBloqueado: false, compartilhadoBloqueado: false, podeEditarDev: true,
  enviadoCad: false, reprovado: false, custoFechado: false, varejoFechado: false, travaIntegracao: new Set<string>(),
};
const edita = (...paginas: string[]) => (p: string) => paginas.includes(p);
const tudo = () => true;
const rotulo = (k: string) => CONDICAO_BY_KEY.get(k)!.label;
/** O que `useFichaKanban` devolve (o que o Sheet entrega ao corvo): config do kanban, condições, o card gravado e a config dos obrigatórios. */
const kanbanDe = (cfg: KanbanAutoConfig, status: string, cond: Record<string, boolean>, ob: ObrigConfig, extra: Partial<EntradaEstadoCorvo["kanban"]> = {}, modelo: Partial<ModeloObrig> = {}): EntradaEstadoCorvo["kanban"] => ({
  kanbanCfg: cfg, cond, condProntas: true, modeloKanban: card(status, modelo), statusEfetivo: status, derivacao: null, refNaEtapa: false, transicoes: {},
  statusPlanejamento: null, obrig: ob, obrigPronto: true, obrigErro: false, ...extra,
});
function entrada(k: EntradaEstadoCorvo["kanban"], o: Partial<EntradaEstadoCorvo> = {}): EntradaEstadoCorvo {
  return {
    isEdit: true, enviada: true, lancado: false, kanban: k, isComprado: false, destinoLembrado: null, pendenciasEnvio: [], enviarBloqueios: [], lancarBloqueios: [],
    mostraEnviarExplosao: false, canEdit: tudo, canView: tudo, otb: true, travas: LIVRE, quemPode: {}, silenciado: false, refJaGravada: false, contadorAnterior: null, ...o,
  };
}
/** Card em c, o campo `chave` exigido a partir de c e vazio: d e e ficam além do teto. */
const emC = (chave = NCM, ob: ObrigConfig = obrig({ [chave]: "c" })) => kanbanDe(fluxoAE(), "c", { x: true, [chave]: false }, ob);

describe("corvo × obrigatórios — montarEstadoCorvo (os itens)", () => {
  it("item_preencher: 'Preencher: NCM', obrigatorio, alvo de campo na seção info; o do destino em jogo (★ = d) sai com os mesmos dados", () => {
    const e = montarEstadoCorvo(entrada(emC()));
    expect(e.destinos?.seguir.map((x) => x.key)).toEqual(["d", "e"]);
    expect(e.itensDestino).toHaveLength(1);
    expect(e.itensDestino[0]).toMatchObject({ label: "Preencher: NCM", obrigatorio: true, situacao: "pode", motivo: null, alvo: { tipo: "campo", secao: "info", alvo: NCM } });
    expect(e.acaoDestino).toBe("bloquear_obrigatorio");
    const f = falaDoCorvo(e);
    expect(f.blocos.map((b) => b.id)).toEqual(["destino"]);
    expect(f.blocos[0].subtitulo).toBe(`${SUBTITULO_DESTINO_COM_OBRIGATORIO} · 1 item`);
  });

  it("item_preencher: a chave que é obrigatória E requisito do kanban aparece UMA vez, como obrigatória, e os obrigatórios vêm antes", () => {
    const fl = ["a", "b", "c", "d", "e"];
    const reqs = { a: ["x"], b: ["x"], c: ["x"], d: ["x", "categoria_definida", NCM], e: ["x", "categoria_definida", NCM] };
    const k = kanbanDe(kanban(fl, reqs), "c", { x: true, categoria_definida: false, [NCM]: false }, obrig({ [NCM]: "c" }));
    const e = montarEstadoCorvo(entrada(k, { destinoLembrado: "d" }));
    expect(e.destinos?.seguir.find((x) => x.key === "d")).toMatchObject({ obrigFaltando: [NCM], faltando: ["categoria_definida", NCM] });
    expect(e.itensDestino.map((i) => i.label)).toEqual(["Preencher: NCM", rotulo("categoria_definida")]);
    expect(e.itensDestino.map((i) => !!i.obrigatorio)).toEqual([true, false]);
    expect(new Set(e.itensDestino.map((i) => i.key)).size).toBe(e.itensDestino.length);
    // e o balão fala os dois, o obrigatório sem o prefixo
    expect(falaDoCorvo(e).balao).toBe(`Faltam 2 para ir para "d": NCM e ${rotulo("categoria_definida")}.`);
  });

  it("permissao_por_item: quem só edita o Desenvolvimento não preenche o NCM (sem_permissao com os nomes de quem pode); quem edita o Planejamento preenche; a chave entra em chavesQuemPode", () => {
    const sem = entrada(emC(), { canEdit: edita(DEV), quemPode: { [NCM]: ["Gleice", "Ana"] }, quemPodeRespondidas: [NCM] });
    const e = montarEstadoCorvo(sem);
    expect(e.itensDestino[0]).toMatchObject({ label: "Preencher: NCM", situacao: "sem_permissao", quemPode: ["Gleice", "Ana"], obrigatorio: true });
    expect(fraseItem(e.itensDestino[0])).toBe("Você não tem permissão para esse campo, mas Gleice ou Ana podem, pede para uma das duas!");
    expect(chavesQuemPode(sem)).toEqual([NCM]);
    const com = entrada(emC(), { canEdit: edita(PLAN) });
    expect(montarEstadoCorvo(com).itensDestino[0].situacao).toBe("pode");
    expect(chavesQuemPode(com)).toEqual([]);
  });

  it("trava_do_campo: custo fechado com 'Mão de obra (valor)' exigida → item travado com o motivo que já existe (a tela é a mesma)", () => {
    const k = emC("servico_mo_preenchido");
    const e = montarEstadoCorvo(entrada(k, { travas: { ...LIVRE, custoFechado: true } }));
    expect(e.itensDestino[0]).toMatchObject({ label: "Preencher: Mão de obra (valor)", obrigatorio: true, situacao: "travado", motivo: "travado porque o custo está fechado" });
    expect(montarEstadoCorvo(entrada(k)).itensDestino[0].situacao).toBe("pode");
  });

  it("fornecedor_sem_voo: 'Preencher: Fornecedor' tem alvo `texto` (no interno o fornecedor vem do cadastro do Tecido 1)", () => {
    const e = montarEstadoCorvo(entrada(emC("fornecedor_definido")));
    expect(e.itensDestino[0]).toMatchObject({ label: "Preencher: Fornecedor", obrigatorio: true, alvo: { tipo: "texto" } });
  });

  it("fixado_no_teto_sem_pronto_falso / fixado_depois_do_teto / parado_antes_de_teto_manual (pela FALA): contador ≥ 1, `pronto` nulo e nenhuma frase 'Pronto!'; com o NCM preenchido, contador 0 e 'Pronto!'", () => {
    const desenhos = [
      { nome: "fixado no teto (I-1)", cfg: fluxoAE(["b"]), status: "b", ob: obrig({ [NCM]: "b" }) },
      { nome: "fixado depois do teto (I-1)", cfg: fluxoAE(["b", "d"]), status: "d", ob: obrig({ [NCM]: "b" }) },
      { nome: "parado antes de teto manual (R6)", cfg: fluxoAE(["c"]), status: "b", ob: obrig({ [NCM]: "c" }) },
    ];
    for (const { nome, cfg, status, ob } of desenhos) {
      const falta = montarEstadoCorvo(entrada(kanbanDe(cfg, status, NCM_VAZIO, ob)));
      const f = falaDoCorvo(falta);
      expect(f.contador, nome).toBeGreaterThanOrEqual(1);
      expect(f.pronto, nome).toBeNull();
      expect(f.balao ?? "", nome).not.toMatch(/Pronto!/);
      expect(falta.itensDestino.map((i) => i.label), nome).toContain("Preencher: NCM");
      expect([...falta.destinos!.seguir, ...falta.destinos!.manuais].some((x) => x.acao === "nada"), nome).toBe(false);
      const ok = falaDoCorvo(montarEstadoCorvo(entrada(kanbanDe(cfg, status, NCM_OK, ob))));
      expect(ok.contador, nome).toBe(0);
      expect(ok.pronto, nome).toMatch(/^Pronto!/);
    }
    // o desenho R6: o card pode ir até c (manual), que fica em `manuais` sem campo; só d e e pedem o NCM
    const r6 = montarEstadoCorvo(entrada(kanbanDe(fluxoAE(["c"]), "b", NCM_VAZIO, obrig({ [NCM]: "c" }))));
    expect(r6.destinos!.manuais.map((x) => [x.key, x.obrigFaltando])).toEqual([["c", []]]);
  });

  it("no_teto_sem_destino_lista_o_campo: o item do bloco 'Para sair desta etapa' sai como o do destino (campo na seção info, permissão e 'quem pode' por item)", () => {
    const k = kanbanDe(fluxoAE(), "e", NCM_VAZIO, obrig({ [NCM]: "e" }));
    const e = montarEstadoCorvo(entrada(k));
    expect(chaves(e.destinos!)).toEqual({ seguir: [], manuais: [] });
    expect(e.destinos!.obrigNoLimite).toEqual([NCM]);
    expect(e.itensDestino).toEqual([]);
    expect(e.sairDaEtapa).toHaveLength(1);
    expect(e.sairDaEtapa![0]).toMatchObject({ label: "Preencher: NCM", obrigatorio: true, situacao: "pode", alvo: { tipo: "campo", secao: "info", alvo: NCM } });
    const f = falaDoCorvo(e);
    expect(f).toMatchObject({ contador: 1, pronto: null, balao: "Falta 1 para sair desta etapa: NCM." });
    expect(f.blocos.map((b) => b.id)).toEqual(["sair"]);
    // `sair_da_etapa_permissao_por_item`: sem permissão no campo → os nomes de quem pode; a chave entra em chavesQuemPode
    const sem = entrada(k, { canEdit: edita(DEV), quemPode: { [NCM]: ["Gleice"] }, quemPodeRespondidas: [NCM] });
    expect(montarEstadoCorvo(sem).sairDaEtapa![0]).toMatchObject({ situacao: "sem_permissao", quemPode: ["Gleice"] });
    expect(chavesQuemPode(sem)).toEqual([NCM]);
  });

  it("sair_da_etapa_so_sem_destino: com destino em jogo o bloco não existe (e nem a pergunta ao 'quem pode' dos itens dele)", () => {
    const e = montarEstadoCorvo(entrada(emC()));
    expect(e.sairDaEtapa).toEqual([]);
    expect(e.destinos!.obrigNoLimite).toEqual([NCM]); // o card está no teto, mas o destino (★) já traz os campos
    // o destino ESCOLHIDO é uma coluna manual livre (voltar): vale o dele e nada falta ("Pronto!" é verdade)
    const fl = ["a", "b", "c", "d", "e"];
    const k = kanbanDe(kanban(fl, { a: ["x"], c: ["x"], d: ["x"], e: ["x"] }), "c", NCM_VAZIO, obrig({ [NCM]: "c" })); // b manual
    const e2 = montarEstadoCorvo(entrada(k, { destinoLembrado: "b" }));
    expect(e2.destinoEscolhido).toBe("b");
    expect(e2.itensDestino).toEqual([]);
    expect(e2.sairDaEtapa).toEqual([]);
    expect(falaDoCorvo(e2)).toMatchObject({ contador: 0, pronto: "Pronto! Pode arrastar o card para b." });
  });

  it("sair_da_etapa_some_ao_preencher: com o NCM preenchido não há obrigNoLimite nem bloco; card ANTES do limite e loja sem obrigatório ativo = o resultado de hoje", () => {
    const pre = montarEstadoCorvo(entrada(kanbanDe(fluxoAE(), "e", NCM_OK, obrig({ [NCM]: "e" }))));
    expect(pre.destinos!.obrigNoLimite).toEqual([]);
    expect(pre.sairDaEtapa).toEqual([]);
    expect(falaDoCorvo(pre).blocos).toEqual([]);
    const antes = montarEstadoCorvo(entrada(kanbanDe(fluxoAE(), "a", NCM_VAZIO, obrig({ [NCM]: "e" }))));
    expect(antes.destinos!.obrigNoLimite).toEqual([]);
    const semObrig = montarEstadoCorvo(entrada(kanbanDe(fluxoAE(), "e", NCM_VAZIO, lerObrigConfig(null, null))));
    expect(semObrig.destinos!.obrigNoLimite).toEqual([]);
    expect(semObrig.sairDaEtapa).toEqual([]);
    expect(falaDoCorvo(semObrig).blocos).toEqual([]);
  });

  it("em_reprovado_sem_para_sair (pela FALA): o card EM Reprovado com `reprovado → b` não ganha o bloco 'Para sair desta etapa' nem o balão 'Falta 1 para sair…'; o card no teto, sim", () => {
    const fl = ["a", "b", "c", "d", "reprovado", "e"];
    const cfg = kanban(fl, { a: ["x"], b: ["x"], c: ["x"], e: ["x"] });
    const ob = obrig({ [NCM]: "c" });
    const emR = montarEstadoCorvo(entrada(kanbanDe(cfg, "reprovado", NCM_VAZIO, ob, { transicoes: { reprovado: ["b"] } })));
    expect(emR.destinos!.obrigNoLimite).toEqual([]);
    expect(emR.sairDaEtapa ?? []).toEqual([]);
    const f = falaDoCorvo(emR);
    expect(f.blocos.map((b) => b.id)).not.toContain("sair");
    expect(f.balao ?? "").not.toMatch(/sair desta etapa/);
    expect(f.contador).toBe(0);
    // controle: em c (o teto) o bloco existe
    const emC2 = montarEstadoCorvo(entrada(kanbanDe(cfg, "c", NCM_VAZIO, ob, { transicoes: { c: ["b"] } })));
    expect(emC2.destinos!.obrigNoLimite).toEqual([NCM]);
    expect(falaDoCorvo(emC2).blocos.map((b) => b.id)).toContain("sair");
  });

  it("chave desligada: a mesma lista (o corvo lê o limite do mover direto)", () => {
    const k = kanbanDe(fluxoAE([], { kanban_automatico: false }), "c", NCM_VAZIO, obrig({ [NCM]: "c" }));
    const e = montarEstadoCorvo(entrada(k, { destinoLembrado: "d" })); // d e e além do teto: com 2 em `seguir` o corvo pergunta primeiro, então o destino vem escolhido
    expect(e.itensDestino.map((i) => i.label)).toEqual(["Preencher: NCM"]);
    expect(e.acaoDestino).toBe("bloquear_obrigatorio");
    expect(falaDoCorvo(e)).toMatchObject({ contador: 1, pronto: null, balao: 'Falta 1 para ir para "d": NCM.' });
    // a prévia do mover direto e a lista do corvo concordam: o destino que `moverDiretoPermitido` recusa é o que o corvo marca com o campo
    for (const d of [...e.destinos!.seguir, ...e.destinos!.manuais]) {
      const mv = moverDiretoPermitido(card("c"), k.kanbanCfg, k.obrig, k.cond, d.key);
      expect(d.obrigFaltando, d.key).toEqual(mv.ok ? [] : mv.faltam);
    }
  });

  it("comprado_fluxo_proprio: o card de revenda lê o nível `comprado` (e o fluxo dele); a Grade voa para `grade_revenda`", () => {
    const c = kanban(["a", "b", "c", "d", "e"], { a: ["x"], b: ["x"], c: ["x"], d: ["x"], e: ["x"] }, {
      revenda_kanban_colunas: ["a", "c", "d", "e"], revenda_kanban_requisitos: { a: ["x"], c: ["x"], d: ["x"], e: ["x"] },
    });
    // a exigência SÓ no fluxo comprado (o próprio não exige nada)
    const ob = obrig({}, { [NCM]: "d", grade_preenchida: "d" });
    const k = kanbanDe(c, "d", { x: true, [NCM]: false, grade_preenchida: false }, ob, {}, { origem: "revenda" });
    const e = montarEstadoCorvo(entrada(k, { isComprado: true }));
    expect(e.destinos!.seguir.map((x) => x.key)).toEqual(["e"]);
    expect(e.itensDestino.map((i) => i.label)).toEqual(["Preencher: NCM", "Preencher: Grade"]);
    expect(e.itensDestino[1].alvo).toMatchObject({ tipo: "secao", secao: "grade_revenda" });
    // o mesmo card interno (sem a exigência no nível próprio) não tem nada a mostrar
    const interno = montarEstadoCorvo(entrada(kanbanDe(c, "d", { x: true, [NCM]: false }, ob)));
    expect(interno.itensDestino).toEqual([]);
    expect(interno.destinos!.obrigNoLimite).toEqual([]);
  });
});

describe("corvo × obrigatórios — a conferência e a Explosão", () => {
  const base = { fase: "kanban" as const, condProntas: true, regrasComErro: false, fonteExplosao: "pronta" as const, obrigPronto: true, obrigErro: false };

  it("config_carregando_conferindo e config_com_erro_falhou: `obrigPronto` falso → conferindo; `obrigErro` → falhou (o contrário das outras telas); fora do quadro não conta", () => {
    expect(conferenciaDoCorvo(base)).toBe("ok");
    expect(conferenciaDoCorvo({ ...base, obrigPronto: false })).toBe("conferindo");
    expect(conferenciaDoCorvo({ ...base, obrigErro: true })).toBe("falhou");
    expect(conferenciaDoCorvo({ ...base, obrigPronto: false, obrigErro: true })).toBe("falhou"); // erro vence carregando
    expect(conferenciaDoCorvo({ ...base, fase: "fora_kanban", obrigPronto: false })).toBe("ok");
    expect(conferenciaDoCorvo({ ...base, fase: "lancado", obrigErro: true })).toBe("ok");
  });

  it("nos dois casos o corvo não dá número, não fala e nunca diz 'Pronto!' (mesmo com a lista de antes limpa)", () => {
    for (const [extra, esperado] of [[{ obrigPronto: false }, "conferindo"], [{ obrigErro: true }, "falhou"]] as const) {
      const e = montarEstadoCorvo(entrada(kanbanDe(fluxoAE(), "c", NCM_OK, obrig({ [NCM]: "c" }), extra)));
      expect(e.conferencia).toBe(esperado);
      expect(falaDoCorvo(e)).toMatchObject({ contador: 0, balao: null, pronto: null, conferencia: esperado });
    }
    // config carregada e NCM preenchido: o mesmo card diz "Pronto!"
    const ok = falaDoCorvo(montarEstadoCorvo(entrada(kanbanDe(fluxoAE(), "c", NCM_OK, obrig({ [NCM]: "c" })))));
    expect(ok.conferencia).toBe("ok");
    expect(ok.pronto).not.toBeNull();
  });

  it("config ainda carregando: a lista é a de hoje (config vazia), mas o corvo diz que está conferindo (não 'nada falta')", () => {
    const e = montarEstadoCorvo(entrada(kanbanDe(fluxoAE(), "c", NCM_VAZIO, obrig({ [NCM]: "c" }), { obrigPronto: false })));
    expect(e.destinos!.seguir.every((x) => x.obrigFaltando.length === 0)).toBe(true);
    expect(e.destinos!.obrigNoLimite).toEqual([]);
  });

  it("escolha_de_coluna_sem_saber (revisão 10C, menor 1): com a config carregando ou com erro, d e e (manuais) saem com total 0 (a janela é quem não pode dizer 'pronto'); com a config pronta, 'falta 1' — e a conferência avisa nos 2 casos", () => {
    const cfg = fluxoAE(["d", "e"]); // d e e manuais; NCM exigido em c; card em c
    const ob = obrig({ [NCM]: "c" });
    const totais = (extra: Partial<EntradaEstadoCorvo["kanban"]>) => {
      const e = montarEstadoCorvo(entrada(kanbanDe(cfg, "c", NCM_VAZIO, ob, extra)));
      const f = falaDoCorvo(e);
      return { conferencia: e.conferencia, precisaEscolher: f.precisaEscolher, totais: [...e.destinos!.seguir, ...e.destinos!.manuais].map((x) => [x.key, totalDoDestino(x)]) };
    };
    const pronta = totais({});
    expect(pronta.conferencia ?? "ok").toBe("ok");
    expect(pronta.totais).toEqual([["d", 1], ["e", 1]]);
    for (const [extra, esperado] of [[{ obrigPronto: false }, "conferindo"], [{ obrigErro: true }, "falhou"]] as const) {
      const r = totais(extra);
      expect(r.conferencia).toBe(esperado);
      expect(r.precisaEscolher).toBe(true);
      expect(r.totais).toEqual([["d", 0], ["e", 0]]);
    }
  });

  it("explosao_obrigatorio_clicavel: a pendência do envio com `obrigKey` vira item 'Preencher: …' com alvo de campo, e a mesma chave não se repete", () => {
    const k = kanbanDe(fluxoAE(), "e", NCM_OK, obrig({}));
    const e = montarEstadoCorvo(entrada(k, { mostraEnviarExplosao: true, pendenciasEnvio: [{ label: "NCM", obrigKey: NCM }, { label: "Nome", secao: "info" }] }));
    expect(e.explosao.map((i) => i.label)).toEqual(["Preencher: NCM", "Nome"]);
    expect(e.explosao[0]).toMatchObject({ obrigatorio: true, situacao: "pode", alvo: { tipo: "campo", secao: "info", alvo: NCM } });
    expect(e.explosao[1].obrigatorio).toBeUndefined();
    // a MESMA chave por outra pendência (o requisito que a loja somou ao envio, só com o rótulo da condição): fica só o item de obrigatório
    const dupla = montarEstadoCorvo(entrada(k, { mostraEnviarExplosao: true, pendenciasEnvio: [{ label: rotulo(NCM) }, { label: "NCM", obrigKey: NCM }] }));
    expect(dupla.explosao.map((i) => i.label)).toEqual(["Preencher: NCM"]);
    // a pendência de tecido/grade (tem seção e rótulo próprio) da MESMA chave também sai: o item de obrigatório vale pelos dois (nunca contador 2 para 1 campo)
    const tg = montarEstadoCorvo(entrada(k, {
      mostraEnviarExplosao: true,
      pendenciasEnvio: [
        { label: "grade preenchida", secao: "grade" }, { label: "Grade", obrigKey: "grade_preenchida" },
        { label: "ao menos 1 tecido com variante", secao: "tecidos" }, { label: "Tecido com cor", obrigKey: "tecido_com_variante" },
        { label: "Nome", secao: "info" },
      ],
    }));
    expect(tg.explosao.map((i) => i.label)).toEqual(["Preencher: Grade", "Preencher: Tecido com cor", "Nome"]);
    // sem a chave obrigatória, as pendências de tecido/grade seguem como eram; e a pendência que só INFORMA (módulo desligado) nunca some
    const semObrig = montarEstadoCorvo(entrada(k, { mostraEnviarExplosao: true, pendenciasEnvio: [{ label: "grade preenchida", secao: "grade" }, { label: "ao menos 1 tecido com variante", secao: "tecidos" }] }));
    expect(semObrig.explosao.map((i) => i.label)).toEqual(["grade preenchida", "ao menos 1 tecido com variante"]);
    const info = montarEstadoCorvo(entrada(k, { mostraEnviarExplosao: true, gradeIndisponivel: "Grade off", pendenciasEnvio: [{ label: "Grade off" }, { label: "Grade", obrigKey: "grade_preenchida" }] }));
    expect(info.explosao.map((i) => i.label)).toEqual(["Grade off", "Preencher: Grade"]);
    // sem `obrigKey`, a pendência do requisito somado continua como era
    expect(montarEstadoCorvo(entrada(k, { mostraEnviarExplosao: true, pendenciasEnvio: [{ label: rotulo(NCM) }] })).explosao.map((i) => i.label)).toEqual([rotulo(NCM)]);
    // permissão por item (a do catálogo, não a pseudo-chave do Sheet)
    const sem = entrada(k, { mostraEnviarExplosao: true, pendenciasEnvio: [{ label: "NCM", obrigKey: NCM }], canEdit: edita(DEV), quemPode: { [NCM]: ["Gleice"] }, quemPodeRespondidas: [NCM] });
    expect(montarEstadoCorvo(sem).explosao[0]).toMatchObject({ situacao: "sem_permissao", quemPode: ["Gleice"] });
    expect(chavesQuemPode(sem)).toEqual([NCM]);
    // a Explosão é o bloco ativo: o balão fala dela
    expect(falaDoCorvo(montarEstadoCorvo(entrada(k, { mostraEnviarExplosao: true, pendenciasEnvio: [{ label: "NCM", obrigKey: NCM }] }))).balao).toBe("Falta 1 para enviar à Explosão: NCM.");
  });

  it("os 4 da Integração: REF / SKU leva à seção Códigos, Preço de custo à seção Preço e Custos, as cores são texto; o rótulo do item diz onde preencher conforme a origem", () => {
    expect(alvoDaCondicao("ref_sku_definidos")).toMatchObject({ tipo: "secao", secao: "codigos" });
    expect(alvoDaCondicao("preco_custo_calculado")).toMatchObject({ tipo: "secao", secao: "preco" });
    expect(alvoDaCondicao("cor_base_definida")).toEqual({ tipo: "texto" });
    expect(alvoDaCondicao("cor_apelido_definida", { comprado: true })).toEqual({ tipo: "texto" });
    // sem regra de página (ver o teste de anti-drift abaixo): o corvo não trava o que não conhece
    for (const k of ["ref_sku_definidos", "preco_custo_calculado", "cor_base_definida", "cor_apelido_definida"]) expect(regraDoItem(k)).toBeUndefined();
    const hook = readFileSync("src/components/planejamento/planejamento-detail/corvo/useCorvo.ts", "utf-8");
    expect(hook).toMatch(/rotuloObrigComOrigem\(key, i\.isComprado\)/);
  });

  it("todo_obrigatorio_tem_alvo_e_regra (anti-drift): toda chave de OBRIG_CAMPOS tem alvo em ALVO_DA_CONDICAO e regra em PAGINA_DA_CONDICAO", () => {
    expect(OBRIG_CAMPOS.length).toBe(43);
    const semAlvo = OBRIG_CAMPOS.filter((c) => !Object.prototype.hasOwnProperty.call(ALVO_DA_CONDICAO, c.key) && !Object.prototype.hasOwnProperty.call(ALVO_DOS_OBRIG_DA_INTEGRACAO, c.key)).map((c) => c.key);
    const semRegra = OBRIG_CAMPOS.filter((c) => !Object.prototype.hasOwnProperty.call(PAGINA_DA_CONDICAO, c.key)).map((c) => c.key);
    // Alvo: as 4 da Integração (999600) têm o seu em `ALVO_DOS_OBRIG_DA_INTEGRACAO` (mapa à parte: `ALVO_DA_CONDICAO` é espelho 1:1 do catálogo do kanban), sem isenção (Task 15).
    expect(semAlvo).toEqual([]);
    // Regra de página: as 4 continuam SEM regra de propósito. `PAGINA_DA_CONDICAO` é espelho 1:1 do mapa SQL `_corvo_mapa_permissao` (anti-drift em `corvo-permissao.test.ts` e `tests/integration/corvo-quem-pode.test.ts`)
    // e a RPC `corvo_quem_pode` IGNORA chave fora do mapa. Dar regra a elas pede uma migration nova (mapa SQL) + a regra TS juntas; até lá o corvo "não trava o que não conhece" (`regraDoItem` → undefined).
    expect(semRegra).toEqual(["ref_sku_definidos", "preco_custo_calculado", "cor_base_definida", "cor_apelido_definida"]);
  });
});

describe("corvo × obrigatórios — a ligação ao Sheet (fonte)", () => {
  const ler = (p: string) => readFileSync(p, "utf-8");
  it("o Sheet entrega ao corvo o `kanbanCard` inteiro (obrig/obrigPronto/obrigErro/statusPlanejamento) e o hook usa a MESMA leitura do 'Mover para…' (obrigDecidivel + status_planejamento)", () => {
    const plan = ler("src/components/planejamento/PlanejamentoDetail.tsx");
    expect(plan).toMatch(/useCorvo\(\{[\s\S]{0,400}kanban: kanbanCard,/);
    expect(plan).toMatch(/obrigDecidivel\(\{ cfg: kanbanCard\.obrig, pronto: kanbanCard\.obrigPronto, erro: kanbanCard\.obrigErro \}\)/);
    const hook = ler("src/components/planejamento/planejamento-detail/corvo/useCorvo.ts");
    expect(hook).toMatch(/obrigDecidivel\(\{ cfg: k\.obrig, pronto: k\.obrigPronto, erro: k\.obrigErro \}\)/);
    expect(hook).toMatch(/const modelo = \{ \.\.\.k\.modeloKanban, status_planejamento: k\.statusPlanejamento \};/);
    // a conferência NÃO usa `obrigDecidivel`: sem a config o corvo diz "conferindo", não decide com a vazia
    expect(hook).toMatch(/obrigPronto: i\.kanban\.obrigPronto, obrigErro: i\.kanban\.obrigErro/);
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
    for (const m of codigo.matchAll(/\b(limiteObrig|veredito|exigidosNaPosicao|destinoDrop|derivarModelo|statusParaGate|destinoOk|caparDerivacao|derivarComObrig|posicaoParaObrig|colunasEfetivas)\s*\(/g)) achados.push(m[1]);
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
    // as que recomputam a posição/limite/teto do quadro (`saida.ts`/`saida-kanban.ts`/`regra.ts`) também são conta própria
    expect(chamadasProibidas("const a = destinoOk(f, l, p); const b = caparDerivacao(d, f, l, r);\n")).toEqual(["destinoOk", "caparDerivacao"]);
    expect(chamadasProibidas("const a = derivarComObrig(m, c, o, k); const b = posicaoParaObrig (m, c, o, k); const c2 = colunasEfetivas(o, f, g);\n")).toEqual(["derivarComObrig", "posicaoParaObrig", "colunasEfetivas"]);
    expect(chamadasProibidas("import { destinoOk, colunasEfetivas } from \"x\";\n// posicaoParaObrig(x)\n")).toEqual([]);
  });
  it("em src/lib/corvo/ e em corvo/useCorvo.ts não há chamada a limiteObrig(, veredito(, exigidosNaPosicao(, destinoDrop( cru, derivarModelo(, statusParaGate(, destinoOk(, caparDerivacao(, derivarComObrig(, posicaoParaObrig( nem colunasEfetivas(", () => {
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
