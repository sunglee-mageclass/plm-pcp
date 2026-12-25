/**
 * Campos obrigatórios em 2 níveis (Deploy E, Task 10B, correção do achado A1) — o solte do quadro do Desenvolvimento NUNCA barra com dado velho (`@/lib/obrigatorios/quadro-fresco`).
 * Puro (cliente falso): mapa velho bloqueia + fresco libera = vai ao servidor; fresco confirma = aviso com os campos frescos, sem servidor; leitura que falha = vai ao servidor;
 * sem bloqueio local = zero leituras; chave desligada; o bloqueio por REQUISITO do kanban fica como hoje; e o Realtime de `modelos` refaz `desenv-condicoes`.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { lerKanbanAutoConfig, type KanbanAutoConfig } from "@/lib/kanban-auto";
import { lerObrigConfig, type ObrigConfig } from "@/lib/obrigatorios/regra";
import { OBRIG_VAZIA } from "@/lib/obrigatorios/gate";
import { destinoDropComObrig, moverDiretoPermitido, type ModeloObrig } from "@/lib/obrigatorios/saida-kanban";
import type { CardFresco, ClienteFresco } from "@/lib/obrigatorios/leitura-fresca-card";
import {
  confirmarBloqueioDoSolte, lerFrescoDoCard, modeloDoCardFresco, recontaChaveDesligada, recontaChaveLigada,
} from "@/lib/obrigatorios/quadro-fresco";
import { BUSINESS_KEY_TOKENS, matchesTable } from "@/lib/realtime-invalidation-map";

// ───────────────────────── montagem (a mesma de obrigatorios-ui-mover.test.ts) ─────────────────────────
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
/** a..e, todas automáticas (exigem a condição `x`). */
const fluxoAE = (extra: Record<string, unknown> = {}) => kanban(["a", "b", "c", "d", "e"], Object.fromEntries(["a", "b", "c", "d", "e"].map((k) => [k, ["x"]])), extra);
const obrig = (colunas: Record<string, string>): ObrigConfig => lerObrigConfig({ obrig_colunas: { proprio: colunas, comprado: {} } }, Object.keys(colunas));
const card = (status: string | null): ModeloObrig => ({ origem: "interno", status_desenvolvimento: status, ordem_criacao_enviada: true, lancado: false });
const NCM_VAZIO = { x: true, ncm_preenchido: false };
const NCM_OK = { x: true, ncm_preenchido: true };
const POS = { origem: "interno", status_desenvolvimento: "a", status_planejamento: null, ordem_criacao_enviada: true, lancado: false };
const fresco = (cond: Record<string, boolean>, over: Partial<CardFresco["posicao"]> = {}): CardFresco => ({ cond, posicao: { ...POS, ...over } });

/** Um cliente falso (as 2 leituras de `lerFrescoDosCards`): anota as idas. */
function cliente(o: { conds?: Record<string, Record<string, boolean>>; modelos?: Record<string, unknown>[]; erroRpc?: boolean; erroSelect?: boolean; rpcLanca?: boolean } = {}) {
  const idas = { rpc: [] as Record<string, unknown>[], select: 0 };
  const c: ClienteFresco = {
    rpc: async (_nome, args) => {
      idas.rpc.push(args);
      if (o.rpcLanca) throw new Error("rede");
      return o.erroRpc ? { data: null, error: { code: "57014" } } : { data: o.conds ?? {}, error: null };
    },
    from: () => ({
      select: () => ({
        in: () => ({
          eq: async () => {
            idas.select += 1;
            return o.erroSelect ? { data: null, error: { code: "57014" } } : { data: o.modelos ?? [], error: null };
          },
        }),
      }),
    }),
  };
  return { c, idas };
}
const linha = (id: string, over: Record<string, unknown> = {}) => ({ id, ...POS, ...over });

/** O que o quadro faz: lê o card fresco (UM id, loja t1) e refaz a conta. `aoLer` = a invalidação de `desenv-condicoes`. */
async function solte(c: ClienteFresco, bloqueadoLocal: boolean, reconta: (f: CardFresco) => string[] | null, tenant: string | null = "t1") {
  const aoLer = vi.fn();
  const v = await confirmarBloqueioDoSolte({ bloqueadoLocal, modeloId: "m1", lerFresco: (id) => lerFrescoDoCard(c, tenant, id), reconta, aoLer });
  return { v, aoLer };
}

describe("quadro-fresco — chave LIGADA", () => {
  const cfg = fluxoAE();
  const ob = obrig({ ncm_preenchido: "b" });

  it("mapa VELHO bloqueia + fresco libera = vai ao servidor (o banco aceitaria); lê 1 card; invalida desenv-condicoes", () => {
    // o que a tela decidiu com o mapa velho: NCM vazio → o card em "a" não passa de "b"
    expect(destinoDropComObrig(card("a"), cfg, ob, NCM_VAZIO, "d")).toEqual({ acao: "bloquear_obrigatorio", status: "a", faltando: ["ncm_preenchido"] });
    const { c, idas } = cliente({ conds: { m1: NCM_OK }, modelos: [linha("m1")] });
    return solte(c, true, recontaChaveLigada(cfg, ob, "d")).then(({ v, aoLer }) => {
      expect(v).toEqual({ vai: "seguir" });
      expect(idas.rpc).toEqual([{ _ids: ["m1"] }]);
      expect(idas.select).toBe(1);
      expect(aoLer).toHaveBeenCalledTimes(1);
    });
  });

  it("fresco CONFIRMA o bloqueio = toast com os campos FRESCOS e nada vai ao servidor (os campos velhos não voltam)", async () => {
    const dois = obrig({ ncm_preenchido: "b", categoria_definida: "b" });
    const velho = { x: true, ncm_preenchido: false, categoria_definida: false };
    expect(destinoDropComObrig(card("a"), cfg, dois, velho, "d")).toMatchObject({ acao: "bloquear_obrigatorio", faltando: ["categoria_definida", "ncm_preenchido"] }); // a ordem é a do catálogo
    // outra pessoa preencheu o NCM: só a categoria segura o card agora
    const { c } = cliente({ conds: { m1: { x: true, ncm_preenchido: true, categoria_definida: false } }, modelos: [linha("m1")] });
    const { v, aoLer } = await solte(c, true, recontaChaveLigada(cfg, dois, "d"));
    expect(v).toEqual({ vai: "bloqueado", faltando: ["categoria_definida"] });
    expect(aoLer).toHaveBeenCalledTimes(1);
  });

  it("fresco confirma com o mesmo campo = bloqueado (o texto de hoje: os campos que o limite diz)", async () => {
    const { c } = cliente({ conds: { m1: NCM_VAZIO }, modelos: [linha("m1")] });
    const { v } = await solte(c, true, recontaChaveLigada(cfg, ob, "d"));
    expect(v).toEqual({ vai: "bloqueado", faltando: ["ncm_preenchido"] });
  });

  it("a POSIÇÃO também vem fresca: o card andou de coluna (a→d) e o destino que o limite antigo barrava agora é 'voltar' = vai ao servidor", async () => {
    // embed velho: card em "a" (limite "b"), destino "c" barrado. Banco agora: card em "d" (o limite nunca recua um card), "c" é voltar
    expect(destinoDropComObrig(card("a"), cfg, ob, NCM_VAZIO, "c").acao).toBe("bloquear_obrigatorio");
    const { c } = cliente({ conds: { m1: NCM_VAZIO }, modelos: [linha("m1", { status_desenvolvimento: "d" })] });
    expect((await solte(c, true, recontaChaveLigada(cfg, ob, "c"))).v).toEqual({ vai: "seguir" });
    // e o contrário: a posição fresca continua em "a" → continua barrado
    const { c: c2 } = cliente({ conds: { m1: NCM_VAZIO }, modelos: [linha("m1", { status_desenvolvimento: "a" })] });
    expect((await solte(c2, true, recontaChaveLigada(cfg, ob, "c"))).v).toEqual({ vai: "bloqueado", faltando: ["ncm_preenchido"] });
  });

  it("monta o card com as 5 colunas lidas AGORA (inclusive a Ordem de Criação, que o quadro dava como sempre verdadeira); sem Ordem o limite some e o banco decide", async () => {
    expect(modeloDoCardFresco(fresco(NCM_VAZIO, { ordem_criacao_enviada: false, lancado: true }))).toEqual({ ...POS, ordem_criacao_enviada: false, lancado: true });
    const { c } = cliente({ conds: { m1: NCM_VAZIO }, modelos: [linha("m1", { ordem_criacao_enviada: false })] });
    expect((await solte(c, true, recontaChaveLigada(cfg, ob, "d"))).v).toEqual({ vai: "seguir" });
  });

  it("os outros destinos recusados pelo motor (requisito do kanban, 'nada') NÃO viram bloqueio do cliente: com a chave ligada vão ao servidor", async () => {
    // fresco: NCM preenchido, mas falta o requisito `x` do kanban → o motor responde bloquear_faltando; quem julga é o banco
    const { c } = cliente({ conds: { m1: { x: false, ncm_preenchido: true } }, modelos: [linha("m1")] });
    expect(destinoDropComObrig(card("a"), cfg, ob, { x: false, ncm_preenchido: true }, "d").acao).not.toBe("bloquear_obrigatorio");
    expect((await solte(c, true, recontaChaveLigada(cfg, ob, "d"))).v).toEqual({ vai: "seguir" });
  });
});

describe("quadro-fresco — leitura que falha = vai ao servidor (o banco julga)", () => {
  const cfg = fluxoAE();
  const ob = obrig({ ncm_preenchido: "b" });
  const reconta = recontaChaveLigada(cfg, ob, "d");
  const casos: [string, Parameters<typeof cliente>[0], string | null][] = [
    ["a consulta das condições dá erro", { erroRpc: true, modelos: [linha("m1")] }, "t1"],
    ["a consulta da posição dá erro", { erroSelect: true, conds: { m1: NCM_VAZIO } }, "t1"],
    ["a rede lança", { rpcLanca: true }, "t1"],
    ["o card não volta na leitura", { conds: { m1: NCM_VAZIO }, modelos: [] }, "t1"],
    ["as condições não trazem o card", { conds: {}, modelos: [linha("m1")] }, "t1"],
    ["a loja é desconhecida (nem sai ao servidor)", { conds: { m1: NCM_VAZIO }, modelos: [linha("m1")] }, null],
  ];
  for (const [nome, o, tenant] of casos) {
    it(`${nome}: seguir, e desenv-condicoes é invalidado mesmo assim`, async () => {
      const { c } = cliente(o);
      const { v, aoLer } = await solte(c, true, reconta, tenant);
      expect(v).toEqual({ vai: "seguir" });
      expect(aoLer).toHaveBeenCalledTimes(1);
    });
  }
  it("um lerFresco que LANÇA nunca derruba o solte: seguir; a invalidação que lança também não decide", async () => {
    const lerFresco = vi.fn(async () => { throw new Error("boom"); });
    const aoLer = vi.fn(() => { throw new Error("invalidar quebrou"); });
    await expect(confirmarBloqueioDoSolte({ bloqueadoLocal: true, modeloId: "m1", lerFresco, reconta, aoLer })).resolves.toEqual({ vai: "seguir" });
    expect(aoLer).toHaveBeenCalledTimes(1);
  });
});

describe("quadro-fresco — sem bloqueio local não há leitura", () => {
  it("bloqueadoLocal falso: seguir com ZERO idas ao servidor e sem invalidar nada", async () => {
    const { c, idas } = cliente({ conds: { m1: NCM_VAZIO }, modelos: [linha("m1")] });
    const lerFresco = vi.fn((id: string) => lerFrescoDoCard(c, "t1", id));
    const aoLer = vi.fn();
    const v = await confirmarBloqueioDoSolte({ bloqueadoLocal: false, modeloId: "m1", lerFresco, reconta: recontaChaveLigada(fluxoAE(), obrig({ ncm_preenchido: "b" }), "d"), aoLer });
    expect(v).toEqual({ vai: "seguir" });
    expect(lerFresco).not.toHaveBeenCalled();
    expect(aoLer).not.toHaveBeenCalled();
    expect(idas.rpc).toHaveLength(0);
    expect(idas.select).toBe(0);
  });
});

describe("quadro-fresco — chave DESLIGADA (a pessoa escolhe a coluna e a tela grava direto)", () => {
  const cfg = fluxoAE({ kanban_automatico: false });
  const ob = obrig({ ncm_preenchido: "b" });
  it("o mapa velho barra (moverDiretoPermitido), o fresco libera = segue para o caminho de hoje (o gatilho do banco julga)", async () => {
    expect(moverDiretoPermitido(card("a"), cfg, ob, NCM_VAZIO, "d")).toEqual({ ok: false, faltam: ["ncm_preenchido"] });
    const { c } = cliente({ conds: { m1: NCM_OK }, modelos: [linha("m1")] });
    const { v, aoLer } = await solte(c, true, recontaChaveDesligada(cfg, ob, "d"));
    expect(v).toEqual({ vai: "seguir" });
    expect(aoLer).toHaveBeenCalledTimes(1);
  });
  it("o fresco confirma = bloqueado com os campos frescos (nada é gravado)", async () => {
    const { c } = cliente({ conds: { m1: NCM_VAZIO }, modelos: [linha("m1")] });
    expect((await solte(c, true, recontaChaveDesligada(cfg, ob, "d"))).v).toEqual({ vai: "bloqueado", faltando: ["ncm_preenchido"] });
  });
  it("leitura que falha = segue (o gatilho do banco recusa com o mesmo texto, se for o caso)", async () => {
    const { c } = cliente({ erroRpc: true, modelos: [linha("m1")] });
    expect((await solte(c, true, recontaChaveDesligada(cfg, ob, "d"))).v).toEqual({ vai: "seguir" });
  });
  it("bloqueio por REQUISITO do kanban (não obrigatório): a conta dos obrigatórios nunca o barra, e a tela nem lê o card (bloqueadoLocal = falso)", async () => {
    // sem obrigatório ativo (ou config não decidível) o limite não existe: `moverDiretoPermitido` libera, a tela cai no `podeEntrar` de hoje, sem nenhuma leitura
    expect(moverDiretoPermitido(card("a"), cfg, OBRIG_VAZIA, { x: false }, "d")).toEqual({ ok: true });
    const { c } = cliente({ conds: { m1: { x: false } }, modelos: [linha("m1")] });
    expect((await solte(c, false, recontaChaveDesligada(cfg, OBRIG_VAZIA, "d"))).v).toEqual({ vai: "seguir" });
    expect(recontaChaveDesligada(cfg, OBRIG_VAZIA, "d")(fresco({ x: false }))).toBeNull();
  });
});

describe("quadro-fresco — a fiação do quadro do Desenvolvimento (fonte)", () => {
  const quadro = readFileSync("src/routes/_authenticated/criacao.desenvolvimento.tsx", "utf-8");
  const corpo = (nome: string): string => {
    const i = quadro.indexOf(`const ${nome} = `);
    expect(i, `${nome} sumiu`).toBeGreaterThan(-1);
    return quadro.slice(i, i + 2600);
  };
  it("o arraste e o 'Mover para…' do celular usam o MESMO caminho (soltarCard) e nenhum dos dois barra por conta própria", () => {
    expect(corpo("handleDrop")).toMatch(/void soltarCard\(cur, statusKey\)/);
    expect(quadro).toMatch(/onMove=\{\(statusKey\) => \{\s*if \(statusKey === effStatus\) return;\s*void soltarCard\(m, statusKey\);/);
    expect(quadro.match(/toast\.error\(textoParaSairDaEtapa\(/g)).toHaveLength(2); // só dentro de soltarCard: a chave ligada e a desligada
  });
  it("com a chave ligada o bloqueio local só vem de bloquear_obrigatorio e é conferido ANTES de descartar o solte; fresco confirma = toast com os campos frescos", () => {
    const s = corpo("soltarCard");
    expect(s).toMatch(/confirmarBloqueioObrig\(m, dd\.acao === "bloquear_obrigatorio", recontaChaveLigada\(kanbanCfg, obrigQuadro, statusKey\)\)/);
    expect(s).toMatch(/v\.vai === "bloqueado"\) \{ toast\.error\(textoParaSairDaEtapa\(v\.faltando\)\); return; \}/);
    expect(s).toMatch(/moverAuto\(m, statusKey\); return;/);
  });
  it("com a chave desligada o limite dos obrigatórios é conferido; o requisito do kanban (podeEntrar) segue DEPOIS, como hoje, sem leitura", () => {
    const s = corpo("soltarCard");
    expect(s).toMatch(/confirmarBloqueioObrig\(m, !dir\.ok, recontaChaveDesligada\(kanbanCfg, obrigQuadro, statusKey\)\)/);
    expect(s.indexOf("recontaChaveDesligada")).toBeLessThan(s.indexOf("podeEntrar(m.id, statusKey)"));
    expect(s).toMatch(/Não pode entrar aqui\. Faltam: /);
    expect(s).toMatch(/updateStatus\.mutate\(\{ id: m\.id, status: statusKey \}\)/);
    expect(s.match(/confirmarBloqueioObrig\(/g)).toHaveLength(2);
  });
  it("a leitura é a do módulo comum (lerFrescoDoCard, a loja ativa) e invalida desenv-condicoes depois de ler", () => {
    const s = corpo("confirmarBloqueioObrig");
    expect(s).toMatch(/lerFresco: \(id\) => lerFrescoDoCard\(supabase as unknown as ClienteFresco, tenantId, id\)/);
    expect(s).toMatch(/aoLer: \(\) => \{ qc\.invalidateQueries\(\{ queryKey: \["desenv-condicoes"\] \}\); \}/);
  });
  it("as contas locais do quadro seguem as mesmas (o anti-drift contra o banco é o de sempre)", () => {
    expect(quadro).toMatch(/destinoDropComObrig\(modeloKanban\(m\), kanbanCfg, obrigQuadro, condDe\(m\.id\), para\)/);
    expect(quadro).toMatch(/moverDiretoPermitido\(modeloKanban\(m\), kanbanCfg, obrigQuadro, condDe\(m\.id\), para\)/);
  });
});

describe("quadro-fresco — Realtime: o mapa do quadro se corrige sozinho", () => {
  it("desenv-condicoes está nos tokens de `modelos` (junto de pa/pi/plan-tecido-kanban-cond) e a key real do quadro casa", () => {
    expect(BUSINESS_KEY_TOKENS.modelos).toContain("desenv-condicoes");
    for (const irma of ["pa-kanban-cond", "pi-kanban-cond", "plan-tecido-kanban-cond"]) expect(BUSINESS_KEY_TOKENS.modelos).toContain(irma);
    expect(matchesTable("modelos", ["desenv-condicoes", ["m1", "m2"]])).toBe(true);
    expect(matchesTable("tenant_config", ["desenv-condicoes", ["m1"]])).toBe(false);
  });
  it("a key do token é a que o quadro de fato usa", () => {
    expect(readFileSync("src/routes/_authenticated/criacao.desenvolvimento.tsx", "utf-8")).toMatch(/queryKey: \["desenv-condicoes", modeloIdsAll\]/);
  });
});
