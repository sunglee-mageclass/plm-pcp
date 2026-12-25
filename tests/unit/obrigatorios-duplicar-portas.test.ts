// Campos obrigatórios em 2 níveis (Deploy E, Task 9, turno 3, item B) — o DUPLICAR grava a cópia pelas PORTAS de criação (o card acabou de nascer; só o marcador de criação válido isenta da conferência):
//   • BOM com ao menos 1 linha (tecidos, aviamentos ou grades, contado no PAYLOAD já montado) → UMA chamada a `salvar_card_planejamento_inicial` (nunca mais `salvar_card_planejamento`);
//   • as 3 listas vazias e COM insumos → `salvar_insumos_iniciais`, cada linha com insumo, cor, consumo e Perda % da origem (Perda 0 e Perda diferente do padrão da loja inclusive); mais de 20 = erro, nunca corta calado;
//   • nada a gravar → nenhuma chamada;
//   • a ordem: o INSERT do card e, LOGO depois, a porta (a leitura do BOM da origem acontece antes do INSERT).
import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  log: [] as { nome: string; args?: any }[],
  erro: null as null | { code?: string; message: string },
  origemBom: null as any,
}));
vi.mock("@/integrations/supabase/client", () => {
  const rpc = (nome: string, args: any) => {
    h.log.push({ nome, args });
    return Promise.resolve({ data: null, error: h.erro });
  };
  const from = (tabela: string) => {
    let inseriu = false;
    const q: any = {
      select: () => q,
      or: () => { h.log.push({ nome: `LER familia de ${tabela}` }); return Promise.resolve({ data: [{ versao: 1 }], error: null }); },
      insert: (payload: any) => { inseriu = true; h.log.push({ nome: `INSERT ${tabela}`, args: payload }); return q; },
      single: () => Promise.resolve({ data: inseriu ? { id: "copia-1" } : null, error: null }),
    };
    return q;
  };
  return { supabase: { rpc, from } };
});
vi.mock("@/components/desenvolvimento/importar/useModeloParaCopia", () => ({
  buscarModeloParaCopia: vi.fn(async () => { h.log.push({ nome: "LER BOM da origem" }); return h.origemBom; }),
}));

import { gravarBomCompletoDuplicado } from "@/components/planejamento/planejamento-detail/ficha/persistir-bom";
import { duplicarCard } from "@/lib/duplicar-card";
import { emptyDraft } from "@/components/planejamento/modelo-shared";
import { mensagemErro } from "@/lib/erro-mensagem";

const bloco = (over: any = {}) => ({
  tipo: "tecido", numero: 1, artigo_id: "art-1", consumo: 1.2, loss_percent: 3, custo_previsto: 0,
  variantes: ["v1"], multiplicadores: [1], complementas: [], oc_links: [[]], artigoIdsExtra: [], ...over,
});
const insumo = (i: number, over: any = {}) => ({ id: `e${i}`, etiqueta_id: `et-${i}`, cor_id: i % 2 ? `cor-${i}` : null, consumo: 1 + i / 10, loss_percent: 0, custo_previsto: 0, numero: i, ...over });
const origem = (over: any = {}): any => ({
  observacoes_tecnicas: "", custos_adicionais: [], proporcoes: {}, blocks: [], aviamentos: [], etiquetas: [], grades: [], gradesComSobraConfirmada: [], obsBlocoLinhas: [], ...over,
});
const rpcs = () => h.log.filter((c) => !c.nome.startsWith("INSERT") && !c.nome.startsWith("LER"));

beforeEach(() => { h.log.length = 0; h.erro = null; });

describe("gravarBomCompletoDuplicado: pela contagem do PAYLOAD montado", () => {
  it("duplicar_com_bom_chama_a_porta: tecidos, aviamentos ou grades (≥ 1 linha) → UMA chamada a salvar_card_planejamento_inicial, com os argumentos da porta e os insumos junto", async () => {
    await gravarBomCompletoDuplicado("copia-1", origem({ blocks: [bloco()], etiquetas: [insumo(1)] }));
    expect(rpcs().map((c) => c.nome)).toEqual(["salvar_card_planejamento_inicial"]);
    const a = rpcs()[0].args;
    expect(a._modelo_id).toBe("copia-1");
    expect(a._header).toEqual({});
    expect(a._rev_base).toBeNull();
    expect(a._bom.tecidos).toHaveLength(1);
    expect(a._etiquetas).toHaveLength(1);
    expect(a._cad).toBeNull();
    expect(a._mo).toBeNull();
    expect(a._grade_revenda).toBeNull();
    expect(a._revisao).toBeNull();
    expect(a._flags).toEqual({});
    // só o aviamento, ou só a grade, também contam como BOM
    for (const so of [{ aviamentos: [{ aviamento_id: "av-1", variante_aviamento_id: null, consumo: 1, loss_percent: 0, custo_previsto: 0 }] }, { grades: [{ variante_numero: 1, grades: { P: 1 }, grade_total: 1 }] }]) {
      h.log.length = 0;
      await gravarBomCompletoDuplicado("copia-1", origem(so));
      expect(rpcs().map((c) => c.nome)).toEqual(["salvar_card_planejamento_inicial"]);
    }
  });

  it("bloco de tecido SEM artigo não conta (o payload o filtra): só insumos → vai pela porta de insumos, nunca pela do BOM (que daria card_inicial_exige_bom)", async () => {
    await gravarBomCompletoDuplicado("copia-1", origem({ blocks: [bloco({ artigo_id: null })], etiquetas: [insumo(1)] }));
    expect(rpcs().map((c) => c.nome)).toEqual(["salvar_insumos_iniciais"]);
  });

  it("duplicar_so_insumos_usa_porta_de_insumos: cada linha leva insumo, cor, consumo e Perda % da origem — Perda 0 e Perda diferente do padrão da loja inclusive", async () => {
    await gravarBomCompletoDuplicado("copia-1", origem({ etiquetas: [insumo(1, { loss_percent: 0 }), insumo(2, { loss_percent: 7.5, consumo: 0.25 }), insumo(3, { loss_percent: 12.345, consumo: 0.12345 })] }));
    expect(rpcs()).toHaveLength(1);
    const a = rpcs()[0];
    expect(a.nome).toBe("salvar_insumos_iniciais");
    expect(a.args).toEqual({
      _modelo_id: "copia-1",
      _linhas: [
        { etiqueta_id: "et-1", cor_id: "cor-1", consumo: 1.1, loss_percent: 0 },
        { etiqueta_id: "et-2", cor_id: null, consumo: 0.25, loss_percent: 7.5 },
        // o que a RPC recusa por casas a mais é arredondado (consumo 4 casas, Perda 2), como o Dialog de novo card faz
        { etiqueta_id: "et-3", cor_id: "cor-3", consumo: 0.1235, loss_percent: 12.35 },
      ],
    });
    // a chave `loss_percent` NUNCA falta (ausente = "% Loss padrão da loja" no banco: a cópia nasceria com outra Perda)
    for (const l of a.args._linhas) expect(Object.prototype.hasOwnProperty.call(l, "loss_percent")).toBe(true);
  });

  it("linha de insumo sem o insumo escolhido sai (como no resto do sistema)", async () => {
    await gravarBomCompletoDuplicado("copia-1", origem({ etiquetas: [insumo(1), insumo(2, { etiqueta_id: null })] }));
    expect(rpcs()[0].args._linhas.map((l: any) => l.etiqueta_id)).toEqual(["et-1"]);
  });

  it("mais de 20 insumos sem BOM: erro claro ANTES de chamar o servidor (nunca corta calado), traduzido como 'são no máximo 20 insumos'", async () => {
    const muitos = Array.from({ length: 21 }, (_, i) => insumo(i + 1));
    const erro = await gravarBomCompletoDuplicado("copia-1", origem({ etiquetas: muitos })).then(() => null, (e: any) => e);
    expect(erro).not.toBeNull();
    expect(rpcs()).toEqual([]);
    expect(mensagemErro(erro, "x")).toMatch(/no máximo 20 insumos/);
  });

  it("duplicar_vazio_nao_chama: sem BOM e sem insumos não chama o servidor", async () => {
    await gravarBomCompletoDuplicado("copia-1", origem());
    expect(rpcs()).toEqual([]);
  });

  it("recusa do servidor é relançada como veio (o Duplicar a trata como etapaFalha)", async () => {
    h.erro = { code: "P0001", message: "card_inicial_ja_existe" };
    await expect(gravarBomCompletoDuplicado("copia-1", origem({ blocks: [bloco()] }))).rejects.toMatchObject({ code: "P0001" });
  });
});

describe("duplicarCard: a porta logo depois do INSERT", () => {
  it("criacao_chama_portas_logo_apos_insert (Duplicar): a leitura do BOM da origem vem ANTES do INSERT; depois dele, só a porta", async () => {
    h.origemBom = origem({ blocks: [bloco()], etiquetas: [insumo(1)] });
    const draft = { ...emptyDraft(), nome: "Vestido", origem: "interno" as const, tecidos_planejados: ["art-1"] };
    const r = await duplicarCard({ modeloId: "orig-1", draft, isComprado: false, tecidosDaCopia: ["art-1"] });
    expect(r.id).toBe("copia-1");
    const n = h.log.map((c) => c.nome);
    expect(n.indexOf("LER BOM da origem")).toBeGreaterThanOrEqual(0);
    expect(n.indexOf("LER BOM da origem")).toBeLessThan(n.indexOf("INSERT modelos"));
    expect(n.slice(n.indexOf("INSERT modelos") + 1)).toEqual(["salvar_card_planejamento_inicial"]);
  });

  it("porta_fora_da_janela (Duplicar): a recusa por obrigatório sobe com a etapa e o id do card criado (o Sheet/Mural sabem qual nasceu)", async () => {
    h.origemBom = origem({ blocks: [bloco()] });
    h.erro = { code: "P0001", message: "obrigatorios_faltando: copia-1=ncm_preenchido" };
    const draft = { ...emptyDraft(), nome: "Vestido", origem: "interno" as const, tecidos_planejados: ["art-1"] };
    const erro: any = await duplicarCard({ modeloId: "orig-1", draft, isComprado: false, tecidosDaCopia: ["art-1"] }).then(() => null, (e) => e);
    expect(erro.etapaFalha).toBe("tecidos");
    expect(erro.cardCriadoId).toBe("copia-1");
    expect(mensagemErro(erro, "x")).toContain("NCM");
  });
});
