// @vitest-environment node
// Deploy E (b) segurança, Tarefa 7 — o produto nasce JÁ LIGADO ao card: as 3 portas de criação (o Salvar do card de revenda e de importado, e o botão "Criar produto acabado") usam UMA chamada,
// `criar_produto_no_card` (migration 20261231999804, uma transação só). Saiu o caminho antigo: criar sem card, ligar por UPDATE direto de `modelo_id` e excluir o produto se a ligação falhasse.
// A outra família continua conferida ANTES de criar (evita a chamada inútil; o banco é a rede).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

type Leitura = { data: unknown; error: unknown };
const estado = {
  existe: null as null | { id: string }, erroLeitura: null as unknown,
  /** o que a RPC devolve */
  resposta: { data: "p-novo", error: null } as Leitura,
  rpcs: [] as { nome: string; args: any }[], tabelas: [] as string[], escritas: [] as string[],
};
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => {
      estado.tabelas.push(t);
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: estado.existe, error: estado.erroLeitura }) }) }),
        update: () => { estado.escritas.push(`update:${t}`); return { eq: async () => ({ error: null }) }; },
        delete: () => { estado.escritas.push(`delete:${t}`); return { eq: async () => ({ error: null }) }; },
      };
    },
    rpc: async (nome: string, args: any) => { estado.rpcs.push({ nome, args }); return estado.resposta; },
  },
}));

import { criarProdutoNoCard, outraFamiliaTemProduto, TEXTO_CARD_JA_TEM_PRODUTO } from "@/components/planejamento/planejamento-detail/produto-sem-card";
import * as modulo from "@/components/planejamento/planejamento-detail/produto-sem-card";
import { mensagemErro, textoErroCriarProdutoNoCard, TEXTO_CRIAR_PRODUTO_CARD_SUMIU } from "@/lib/erro-mensagem";

beforeEach(() => {
  Object.assign(estado, { existe: null, erroLeitura: null, resposta: { data: "p-novo", error: null }, rpcs: [], tabelas: [], escritas: [] });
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

describe("criarProdutoNoCard — UMA chamada cria o produto já ligado ao card", () => {
  const DADOS = { nome: "Vestido Lis", ref: "TOB10000097", grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null, colecao_id: "col1", subcolecao: null, semana: null };

  it.each([
    ["acabado", "pa"],
    ["importado", "pi"],
  ] as const)("%s: manda `_familia` = %s, o card e os `_dados` de hoje (inclusive `ref`) e devolve o id do produto novo", async (familia, esperada) => {
    estado.resposta = { data: "produto-123", error: null };
    expect(await criarProdutoNoCard(familia, "m1", DADOS)).toBe("produto-123");
    expect(estado.rpcs).toEqual([{ nome: "criar_produto_no_card", args: { _familia: esperada, _modelo_id: "m1", _dados: DADOS } }]);
    expect(estado.rpcs[0].args._dados.ref).toBe("TOB10000097");
  });

  it("não liga nem exclui nada pela tela: nenhum UPDATE/DELETE direto e nenhuma RPC de excluir produto", async () => {
    await criarProdutoNoCard("acabado", "m1", DADOS);
    expect(estado.escritas).toEqual([]);
    expect(estado.tabelas).toEqual([]);
    expect(estado.rpcs.map((r) => r.nome)).toEqual(["criar_produto_no_card"]);
  });

  it.each([
    ["card_ja_tem_produto", { code: "P0001", message: "card_ja_tem_produto" }],
    ["vinculo_origem", { code: "P0001", message: "vinculo_origem" }],
    ["módulo desligado", { code: "42501", message: "Modulo produto_acabado nao habilitado para esta loja" }],
    ["card que sumiu", { code: "P0002", message: "nao_encontrado: modelo" }],
  ])("recusa da RPC (%s): o MESMO erro sobe, sem exclusão compensatória e sem nova chamada", async (_n, erro) => {
    estado.resposta = { data: null, error: erro };
    await expect(criarProdutoNoCard("acabado", "m1", DADOS)).rejects.toBe(erro);
    expect(estado.rpcs).toHaveLength(1);
    expect(estado.escritas).toEqual([]);
  });

  it.each([
    ["sem id (null)", null],
    ["sem id (vazio)", ""],
    ["id que não é texto", { id: "x" }],
  ])("resposta sem erro e %s: LANÇA (nunca vira 'produto criado')", async (_n, data) => {
    estado.resposta = { data, error: null };
    await expect(criarProdutoNoCard("importado", "m1", DADOS)).rejects.toThrow(/sem o id do produto novo/);
  });
});

describe("os textos que a pessoa vê", () => {
  it("card_ja_tem_produto → o texto de sempre (o mesmo de `mensagemErro`)", () => {
    expect(mensagemErro({ code: "P0001", message: "card_ja_tem_produto" })).toBe(TEXTO_CARD_JA_TEM_PRODUTO);
    expect(TEXTO_CARD_JA_TEM_PRODUTO).toBe("Este card já tem um produto ligado (Acabado ou Importado). Um card só pode ter um produto.");
  });
  it("o card sumiu (`P0002 nao_encontrado: modelo`) → o texto próprio de criar produto; o texto geral do card segue como era", () => {
    const e = { code: "P0002", message: "nao_encontrado: modelo" };
    expect(textoErroCriarProdutoNoCard(e)).toBe(TEXTO_CRIAR_PRODUTO_CARD_SUMIU);
    expect(TEXTO_CRIAR_PRODUTO_CARD_SUMIU).toBe("O card não foi encontrado. Ele pode ter sido excluído por outra pessoa. Recarregue a tela.");
    expect(mensagemErro(e)).toBe("Este card não existe mais (outra pessoa pode tê-lo excluído). Recarregue a tela.");
  });
  it("outro erro → `null` (quem chama cai no `mensagemErro`)", () => {
    expect(textoErroCriarProdutoNoCard({ code: "P0002", message: "nao_encontrado: produto" })).toBeNull();
    expect(textoErroCriarProdutoNoCard({ code: "P0001", message: "card_ja_tem_produto" })).toBeNull();
    expect(textoErroCriarProdutoNoCard({ message: "Failed to fetch" })).toBeNull();
    expect(textoErroCriarProdutoNoCard(null)).toBeNull();
  });
});

describe("o caminho antigo SAIU: criar sem card, ligar por UPDATE e excluir o produto", () => {
  it("o módulo não exporta mais o vínculo nem a exclusão compensatória", () => {
    for (const nome of ["ligarProdutoNovoAoCard", "avisoDoVinculoRecusado", "ehRecusaConhecidaDoVinculo", "TEXTO_LOJA_DIFERENTE", "TEXTO_VINCULO_CORRIDA"]) {
      expect(Object.keys(modulo)).not.toContain(nome);
    }
    expect(Object.keys(modulo).sort()).toEqual(["TEXTO_CARD_JA_TEM_PRODUTO", "criarProdutoNoCard", "outraFamiliaTemProduto"]);
  });

  const lerFonte = (arq: string) => readFileSync(`src/components/planejamento/planejamento-detail/${arq}`, "utf8");
  const save = lerFonte("usePlanejamentoSave.ts");
  const rev = lerFonte("useRevendaPlanejamento.ts");
  const semComentarios = (t: string) => t.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");

  it("o Salvar do card (revenda e importado) cria pela RPC única e confere a outra família antes", () => {
    const s = semComentarios(save);
    expect(s).toContain('outraFamiliaTemProduto("acabado", savedId)');
    expect(s).toContain('criarProdutoNoCard("acabado", savedId, {');
    expect(s).toContain('criarProdutoNoCard("importado", savedId, {');
    expect(s.indexOf('outraFamiliaTemProduto("acabado", savedId)')).toBeLessThan(s.indexOf('criarProdutoNoCard("acabado", savedId'));
    expect(s).not.toContain("update({ modelo_id");
    expect(s).not.toMatch(/rpc\("salvar_produto_(acabado|importado)"[\s\S]{0,40}_id: null/);
    expect(s).not.toContain("ligarProdutoNovoAoCard");
    expect(s).not.toContain("avisoDoVinculoRecusado");
  });
  it("T7 M-1 (T18): o Salvar do card (revenda) lê o Produto Acabado existente COM o erro e lança antes de decidir 'não existe' (nunca cria o 2º espelho no escuro)", () => {
    const s = semComentarios(save);
    expect(s).toContain("const { data: existente, error: existenteErr } = await supabase");
    const iLeitura = s.indexOf("const { data: existente, error: existenteErr }");
    const iLanca = s.indexOf("if (existenteErr) throw existenteErr;");
    expect(iLanca).toBeGreaterThan(iLeitura);
    expect(iLanca).toBeLessThan(s.indexOf('outraFamiliaTemProduto("acabado", savedId)'));
    expect(s).not.toMatch(/const \{ data: existente \} = await supabase/);
  });
  it("o botão 'Criar produto acabado' confere o Importado antes e cria pela RPC única", () => {
    const r = semComentarios(rev);
    expect(r.indexOf('outraFamiliaTemProduto("acabado", modeloId)')).toBeGreaterThan(0);
    expect(r.indexOf('outraFamiliaTemProduto("acabado", modeloId)')).toBeLessThan(r.indexOf('criarProdutoNoCard("acabado", modeloId'));
    expect(r).not.toContain('"salvar_produto_acabado"');
    expect(r).not.toContain("update({ modelo_id");
    expect(r).not.toContain("ligarProdutoNovoAoCard");
    expect(r).toContain("textoErroCriarProdutoNoCard(e) ?? mensagemErro(e,");
  });
  it("nenhum outro arquivo de src chama `.update({ modelo_id` em produto nem as funções removidas", () => {
    const sai = [
      "usePlanejamentoSave.ts", "useRevendaPlanejamento.ts", "produto-sem-card.ts",
    ].map(lerFonte).join("\n");
    expect(semComentarios(sai)).not.toMatch(/\.update\(\{\s*modelo_id/);
    expect(semComentarios(sai)).not.toMatch(/excluir_produto_(acabado|importado)/);
  });
  it("os 2 chamadores traduzem o erro: o Salvar usa `avisoDaAutoCriacaoDoProduto` (texto do card salvo) e o botão usa `mensagemErro`", () => {
    expect(save).toContain("textoErroCriarProdutoNoCard(e) ?? mensagemErro(e,");
    expect(save).toContain('TEXTO_CARD_SALVO_PRODUTO_NAO_CRIADO = "O card foi salvo, mas o produto não foi criado."');
    expect(save).toContain('toast.warning(avisoDaAutoCriacaoDoProduto(autoErr, "Produto Acabado"))');
    expect(save).toContain('toast.warning(avisoDaAutoCriacaoDoProduto(autoErr, "Produto Importado"))');
  });
});
