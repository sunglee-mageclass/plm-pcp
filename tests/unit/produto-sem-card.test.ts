// @vitest-environment node
// E2 (Deploy E parte d, carry T6-f1d; correção rodada 1 da Task 9: A-1, A-6, A-7) — o Salvar do card e o botão "Criar produto acabado" nunca deixam um produto SEM card nem apagam um produto que ficou ligado:
// a outra família é conferida antes de criar (módulo ligado ou não); o vínculo recusado só apaga o produto novo com recusa de código CONHECIDO e depois de reler `modelo_id`; toda recusa vira texto (nada some em silêncio).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

type Leitura = { data: unknown; error: unknown };
const estado = {
  existe: null as null | { id: string }, erroLeitura: null as unknown,
  /** a releitura do produto NOVO (`select id, modelo_id … eq("id")`) */
  produto: { data: { id: "p1", modelo_id: null }, error: null } as Leitura, relerLanca: false,
  erroLigar: null as unknown, erroExcluir: null as unknown,
  tabelas: [] as string[], rpcs: [] as string[], eventos: [] as string[],
};
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => {
      estado.tabelas.push(t);
      return {
        select: () => ({
          eq: (col: string) => ({
            maybeSingle: async () => {
              if (col === "id") {
                estado.eventos.push("reler");
                if (estado.relerLanca) throw new Error("rede");
                return estado.produto;
              }
              return { data: estado.existe, error: estado.erroLeitura };
            },
          }),
        }),
        update: () => ({ eq: async () => { estado.eventos.push("ligar"); return { error: estado.erroLigar }; } }),
      };
    },
    rpc: async (nome: string) => { estado.rpcs.push(nome); estado.eventos.push(`rpc:${nome}`); return { data: null, error: estado.erroExcluir }; },
  },
}));

import {
  avisoDoVinculoRecusado, ehRecusaConhecidaDoVinculo, ligarProdutoNovoAoCard, outraFamiliaTemProduto,
  TEXTO_CARD_JA_TEM_PRODUTO, TEXTO_LOJA_DIFERENTE, TEXTO_VINCULO_CORRIDA,
} from "@/components/planejamento/planejamento-detail/produto-sem-card";
import { mensagemErro } from "@/lib/erro-mensagem";

beforeEach(() => {
  Object.assign(estado, {
    existe: null, erroLeitura: null, produto: { data: { id: "p1", modelo_id: null }, error: null }, relerLanca: false,
    erroLigar: null, erroExcluir: null, tabelas: [], rpcs: [], eventos: [],
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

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

const ligar = (familia: "acabado" | "importado" = "acabado") => ligarProdutoNovoAoCard(familia, "p1", "m1", "Vestido Lis").catch((x) => x);
const recusa = (message: string, code = "P0001") => ({ code, message });

describe("ligarProdutoNovoAoCard — o produto novo só é excluído com recusa CONHECIDA e sem card (A-1)", () => {
  it("vínculo ok: não relê nem exclui nada", async () => {
    await ligarProdutoNovoAoCard("acabado", "p1", "m1", "Vestido Lis");
    expect(estado.eventos).toEqual(["ligar"]);
  });

  it.each([
    ["card_ja_tem_produto", recusa("card_ja_tem_produto")],
    ["vinculo_com_oc", recusa("vinculo_com_oc")],
    ["loja_diferente (com ':')", recusa("loja_diferente: cor de outra loja")],
    ["loja_diferente (sem ':')", recusa("loja_diferente")],
    ["unicidade da própria tabela (23505)", recusa("Já existe registro em produtos_acabados para modelo_id=m1 (invariante 1:1)", "23505")],
  ])("recusa conhecida (%s) e o produto relido segue SEM card: RELÊ antes e depois exclui", async (_n, erro) => {
    estado.erroLigar = erro;
    const e: any = await ligar("importado");
    expect(e).toBe(erro);
    expect(estado.eventos).toEqual(["ligar", "reler", "rpc:excluir_produto_importado"]);
    expect(e.vinculoProdutoNovo).toMatchObject({ familia: "importado", produtoId: "p1", nome: "Vestido Lis", desfecho: "removido" });
    expect(ehRecusaConhecidaDoVinculo(erro)).toBe(true);
  });

  it("recusa conhecida, mas o produto relido JÁ está ligado a este card: NÃO exclui e o Salvar segue (sucesso)", async () => {
    estado.erroLigar = recusa("card_ja_tem_produto");
    estado.produto = { data: { id: "p1", modelo_id: "m1" }, error: null };
    await expect(ligarProdutoNovoAoCard("acabado", "p1", "m1", "Vestido Lis")).resolves.toBeUndefined();
    expect(estado.rpcs).toEqual([]);
  });

  it("erro de rede/desconhecido e o produto relido JÁ está ligado a este card (o commit entrou, a resposta se perdeu): NÃO exclui, sucesso", async () => {
    estado.erroLigar = { message: "Failed to fetch" };
    estado.produto = { data: { id: "p1", modelo_id: "m1" }, error: null };
    await expect(ligarProdutoNovoAoCard("importado", "p1", "m1", "Vestido Lis")).resolves.toBeUndefined();
    expect(estado.rpcs).toEqual([]);
  });

  it("erro de rede/desconhecido e o produto relido sem card: NUNCA exclui; o erro leva o desfecho 'incerto' e o aviso manda conferir", async () => {
    estado.erroLigar = { message: "Failed to fetch" };
    const e: any = await ligar();
    expect(estado.rpcs).toEqual([]);
    expect(e.vinculoProdutoNovo.desfecho).toBe("incerto");
    expect(avisoDoVinculoRecusado(e)).toBe("O produto Vestido Lis foi criado, mas não deu para confirmar se foi ligado a este card. Recarregue o card e confira na tela de Produto Acabado antes de salvar de novo.");
  });

  it.each([
    ["a releitura veio vazia (RLS escondeu o produto)", () => { estado.produto = { data: null, error: null }; }],
    ["a releitura deu erro", () => { estado.produto = { data: null, error: { message: "rede" } }; }],
    ["a releitura lançou", () => { estado.relerLanca = true; }],
    ["o produto relido está ligado a OUTRO card", () => { estado.produto = { data: { id: "p1", modelo_id: "outro" }, error: null }; }],
  ])("recusa conhecida, mas %s: na dúvida NÃO exclui e avisa", async (_n, preparar) => {
    estado.erroLigar = recusa("card_ja_tem_produto");
    preparar();
    const e: any = await ligar();
    expect(estado.rpcs).toEqual([]);
    expect(e.vinculoProdutoNovo.desfecho).toBe("incerto");
    expect(avisoDoVinculoRecusado(e)).toMatch(/^O produto Vestido Lis foi criado, mas não deu para confirmar/);
  });

  it("P0001 de OUTRO motivo (código desconhecido) e `42501` NÃO contam como recusa conhecida do vínculo", () => {
    expect(ehRecusaConhecidaDoVinculo(recusa("grade_pela_oc: 12"))).toBe(false);
    expect(ehRecusaConhecidaDoVinculo({ code: "42501", message: "sem_permissao_pagina: x" })).toBe(false);
    expect(ehRecusaConhecidaDoVinculo({ message: "Failed to fetch" })).toBe(false);
    expect(ehRecusaConhecidaDoVinculo(null)).toBe(false);
  });
});

describe("a exclusão foi negada ou falhou (A-6): o produto FICOU sem card e a pessoa é avisada", () => {
  it("sem permissão (42501) na tela de Produto Acabado: 'O produto <nome> foi criado sem card. Peça a quem cuida de Produto Acabado para excluí-lo.'", async () => {
    estado.erroLigar = recusa("card_ja_tem_produto");
    estado.erroExcluir = { code: "42501", message: "sem_permissao_pagina: criacao_produto_acabado" };
    const e: any = await ligar("acabado");
    expect(estado.rpcs).toEqual(["excluir_produto_acabado"]);
    expect(e.vinculoProdutoNovo.desfecho).toBe("sem_permissao");
    expect(avisoDoVinculoRecusado(e)).toBe(`${TEXTO_CARD_JA_TEM_PRODUTO} O produto Vestido Lis foi criado sem card. Peça a quem cuida de Produto Acabado para excluí-lo.`);
  });
  it("Importado: 'Peça a quem cuida de Produto Importado'", async () => {
    estado.erroLigar = recusa("vinculo_com_oc");
    estado.erroExcluir = { code: "42501", message: "sem_permissao_pagina: criacao_produto_importado" };
    const e: any = await ligar("importado");
    expect(avisoDoVinculoRecusado(e)).toContain("O produto Vestido Lis foi criado sem card. Peça a quem cuida de Produto Importado para excluí-lo.");
  });
  it("a exclusão falhou por outro motivo: o aviso diz que o produto não foi ligado nem removido", async () => {
    estado.erroLigar = recusa("card_ja_tem_produto");
    estado.erroExcluir = { message: "rede" };
    const e: any = await ligar();
    expect(e.vinculoProdutoNovo.desfecho).toBe("nao_removido");
    expect(avisoDoVinculoRecusado(e)).toContain("O produto Vestido Lis foi criado, mas não pôde ser ligado a este card nem removido. Peça a um administrador para excluí-lo na tela de Produto Acabado.");
  });
});

describe("toda recusa do vínculo mostra a mensagem traduzida (A-7) — um caso por código, no formato que o banco levanta", () => {
  const texto = async (erro: unknown) => { estado.erroLigar = erro; return avisoDoVinculoRecusado(await ligar()); };
  it("card_ja_tem_produto → o texto da Task 8 (o mesmo de `mensagemErro`)", async () => {
    expect(await texto(recusa("card_ja_tem_produto"))).toBe(TEXTO_CARD_JA_TEM_PRODUTO);
    expect(TEXTO_CARD_JA_TEM_PRODUTO).toBe(mensagemErro(recusa("card_ja_tem_produto")));
  });
  it("vinculo_com_oc → `mensagemErro` real, em português, sem o código técnico", async () => {
    const t = await texto(recusa("vinculo_com_oc"));
    expect(t).toBe(mensagemErro(recusa("vinculo_com_oc")));
    expect(t).not.toContain("vinculo_com_oc");
    expect(t!.length).toBeGreaterThan(20);
  });
  it("loja_diferente, com ou sem ':' → o texto próprio (o `mensagemErro` só entende a forma com ':')", async () => {
    expect(await texto(recusa("loja_diferente"))).toBe(TEXTO_LOJA_DIFERENTE);
    expect(await texto(recusa("loja_diferente: cor"))).toBe(TEXTO_LOJA_DIFERENTE);
  });
  it("unicidade (23505) → pede para recarregar; não mostra 'duplicado' técnico", async () => {
    expect(await texto(recusa("Já existe registro em produtos_acabados para modelo_id=m1 (invariante 1:1)", "23505"))).toBe(TEXTO_VINCULO_CORRIDA);
  });
  it("erro que não veio de `ligarProdutoNovoAoCard`: sem aviso próprio (null); o chamador usa o seu fallback", () => {
    expect(avisoDoVinculoRecusado({ message: "rede" })).toBeNull();
    expect(avisoDoVinculoRecusado(null)).toBeNull();
  });
});

describe("as duas portas de criação usam o passo seguro", () => {
  const save = readFileSync("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts", "utf8");
  const rev = readFileSync("src/components/planejamento/planejamento-detail/useRevendaPlanejamento.ts", "utf8");
  it("o Salvar já não condiciona a conferência do Importado a `piOn` e liga pelo helper nas duas famílias", () => {
    expect(save).not.toContain("if (!existente && piOn)");
    expect(save).toContain('outraFamiliaTemProduto("acabado", savedId)');
    expect(save).toContain('ligarProdutoNovoAoCard("acabado", novoProdutoId as string, savedId, d.nome)');
    expect(save).toContain('ligarProdutoNovoAoCard("importado", novoImpId as string, savedId, d.nome)');
    expect(save).not.toContain('update({ modelo_id: savedId })');
  });
  it("o botão 'Criar produto acabado' confere o Importado antes e liga pelo helper", () => {
    expect(rev.indexOf('outraFamiliaTemProduto("acabado", modeloId)')).toBeGreaterThan(0);
    expect(rev.indexOf('outraFamiliaTemProduto("acabado", modeloId)')).toBeLessThan(rev.indexOf('"salvar_produto_acabado"'));
    expect(rev).toContain('ligarProdutoNovoAoCard("acabado", novoId as string, modeloId, draft.nome)');
    expect(rev).not.toContain("update({ modelo_id: modeloId })");
  });
});
