// E2 (Deploy E parte d, carry T6-f1d) — o Salvar do card e o botão "Criar produto acabado" nunca deixam um produto SEM card:
// a outra família é conferida antes de criar (módulo ligado ou não) e, se o vínculo for recusado, o produto novo é removido.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

const estado = { existe: null as null | { id: string }, erroLeitura: null as unknown, erroLigar: null as unknown, erroExcluir: null as unknown, tabelas: [] as string[], rpcs: [] as string[] };
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => {
      estado.tabelas.push(t);
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: estado.existe, error: estado.erroLeitura }) }) }),
        update: () => ({ eq: async () => ({ error: estado.erroLigar }) }),
      };
    },
    rpc: async (nome: string) => { estado.rpcs.push(nome); return { data: null, error: estado.erroExcluir }; },
  },
}));

import {
  avisoDoVinculoRecusado, ligarProdutoNovoAoCard, outraFamiliaTemProduto, TEXTO_CARD_JA_TEM_PRODUTO, TEXTO_PRODUTO_SEM_CARD,
} from "@/components/planejamento/planejamento-detail/produto-sem-card";

beforeEach(() => { Object.assign(estado, { existe: null, erroLeitura: null, erroLigar: null, erroExcluir: null, tabelas: [], rpcs: [] }); });

describe("outraFamiliaTemProduto — confere a OUTRA família antes de criar", () => {
  it("criando Acabado, lê o Importado (qualquer módulo); achou = true, vazio = false", async () => {
    estado.existe = { id: "pi1" };
    expect(await outraFamiliaTemProduto("acabado", "m1")).toBe(true);
    expect(estado.tabelas).toEqual(["produtos_importados"]);
    estado.existe = null;
    expect(await outraFamiliaTemProduto("importado", "m1")).toBe(false);
    expect(estado.tabelas[1]).toBe("produtos_acabados");
  });
  it("leitura com erro LANÇA (quem chama não cria no escuro)", async () => {
    estado.erroLeitura = { message: "rede" };
    await expect(outraFamiliaTemProduto("acabado", "m1")).rejects.toEqual({ message: "rede" });
  });
});

describe("ligarProdutoNovoAoCard — vínculo recusado não deixa produto sem card", () => {
  it("vínculo ok: não exclui nada", async () => {
    await ligarProdutoNovoAoCard("acabado", "p1", "m1");
    expect(estado.rpcs).toEqual([]);
  });
  it("vínculo recusado (`card_ja_tem_produto`): remove o produto novo e relança o erro do vínculo", async () => {
    estado.erroLigar = { code: "P0001", message: "card_ja_tem_produto" };
    await expect(ligarProdutoNovoAoCard("importado", "p1", "m1")).rejects.toMatchObject({ message: "card_ja_tem_produto" });
    expect(estado.rpcs).toEqual(["excluir_produto_importado"]);
    expect(avisoDoVinculoRecusado({ code: "P0001", message: "card_ja_tem_produto" })).toBe(TEXTO_CARD_JA_TEM_PRODUTO);
  });
  it("a limpeza também falhou: o erro leva `produtoSemCard` e o aviso diz que ficou sem card", async () => {
    estado.erroLigar = { code: "P0001", message: "card_ja_tem_produto" };
    estado.erroExcluir = { message: "negado" };
    const e: any = await ligarProdutoNovoAoCard("acabado", "p1", "m1").catch((x) => x);
    expect(e.produtoSemCard).toBe("p1");
    expect(estado.rpcs).toEqual(["excluir_produto_acabado"]);
    expect(avisoDoVinculoRecusado(e)).toBe(TEXTO_PRODUTO_SEM_CARD);
  });
  it("erro de outro tipo: sem aviso próprio", () => expect(avisoDoVinculoRecusado({ message: "rede" })).toBeNull());
});

describe("as duas portas de criação usam o passo seguro", () => {
  const save = readFileSync("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts", "utf8");
  const rev = readFileSync("src/components/planejamento/planejamento-detail/useRevendaPlanejamento.ts", "utf8");
  it("o Salvar já não condiciona a conferência do Importado a `piOn` e liga pelo helper nas duas famílias", () => {
    expect(save).not.toContain("if (!existente && piOn)");
    expect(save).toContain('outraFamiliaTemProduto("acabado", savedId)');
    expect(save).toContain('ligarProdutoNovoAoCard("acabado"');
    expect(save).toContain('ligarProdutoNovoAoCard("importado"');
    expect(save).not.toContain('update({ modelo_id: savedId })');
  });
  it("o botão 'Criar produto acabado' confere o Importado antes e liga pelo helper", () => {
    expect(rev.indexOf('outraFamiliaTemProduto("acabado", modeloId)')).toBeGreaterThan(0);
    expect(rev.indexOf('outraFamiliaTemProduto("acabado", modeloId)')).toBeLessThan(rev.indexOf('"salvar_produto_acabado"'));
    expect(rev).toContain('ligarProdutoNovoAoCard("acabado"');
    expect(rev).not.toContain("update({ modelo_id: modeloId })");
  });
});
