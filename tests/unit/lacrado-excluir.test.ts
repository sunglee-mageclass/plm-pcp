// Lacrado (junta, item 5): EXCLUIR um produto fechado. O banco recusa (`lacrado_card_excluir`, 42501); as telas não deixam chegar lá:
//  • o Excluir do Sheet e o do card da lista ficam desabilitados com o motivo ("Produto fechado: reabra o lacrado para excluir"; a Integração vem PRIMEIRO);
//  • o Excluir em lote separa os fechados ANTES do DELETE (como já fazia com os travados pela Integração), conta cada card uma vez (Integração primeiro) e o
//    diálogo não promete excluir o que fica;
//  • se o lacre chega entre a leitura e o DELETE, o banco recusa o lote inteiro: a lista é relida e a SELEÇÃO fica, para a próxima tentativa já separar o fechado.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  TEXTO_EXCLUIR_LACRADO, TEXTO_SO_LEITURA, aoFalharExcluirEmLote, dividirParaExcluir, excluirCardsEmLote, motivoExcluirTravado, textoConfirmarExclusaoEmLote, textoNaoExcluidos,
} from "@/lib/lacrado-excluir";
import { mensagemErro } from "@/lib/erro-mensagem";
import { textoExcluirTravado } from "@/lib/integracao/trava";

const ler = (p: string) => readFileSync(p, "utf8");
const fechados = (...ids: string[]) => (id: string) => ids.includes(id);

describe("TEXTO_EXCLUIR_LACRADO", () => {
  it("é o texto pedido (simples, aponta o caminho)", () => {
    expect(TEXTO_EXCLUIR_LACRADO).toBe("Produto fechado: reabra o lacrado para excluir");
  });
});

describe("dividirParaExcluir — cada card uma vez; a Integração vem primeiro", () => {
  it("separa o que exclui, o que a Integração trava e o que está fechado", () => {
    const d = dividirParaExcluir(["a", "b", "c", "d"], { integracao: fechados("b"), fechado: fechados("c"), comOc: fechados() });
    expect(d).toEqual({ excluir: ["a", "d"], travadosIntegracao: ["b"], fechados: ["c"], comOc: [] });
  });
  it("card fechado E travado pela Integração conta SÓ como Integração (nunca nas duas razões)", () => {
    const d = dividirParaExcluir(["a", "b"], { integracao: fechados("b"), fechado: fechados("a", "b"), comOc: fechados() });
    expect(d).toEqual({ excluir: [], travadosIntegracao: ["b"], fechados: ["a"], comOc: [] });
  });
  it("id repetido na seleção conta uma vez", () => {
    const d = dividirParaExcluir(["a", "a", "b", "b"], { integracao: fechados(), fechado: fechados("b"), comOc: fechados() });
    expect(d).toEqual({ excluir: ["a"], travadosIntegracao: [], fechados: ["b"], comOc: [] });
  });
  it("aceita Set (a seleção da lista) e mantém a ordem", () => {
    const d = dividirParaExcluir(new Set(["z", "y", "x"]), { integracao: fechados(), fechado: fechados("y"), comOc: fechados() });
    expect(d.excluir).toEqual(["z", "x"]);
  });
  it("nada travado: tudo exclui; seleção vazia: nada", () => {
    expect(dividirParaExcluir(["a", "b"], { integracao: fechados(), fechado: fechados(), comOc: fechados() }).excluir).toEqual(["a", "b"]);
    expect(dividirParaExcluir([], { integracao: fechados(), fechado: fechados(), comOc: fechados() })).toEqual({ excluir: [], travadosIntegracao: [], fechados: [], comOc: [] });
  });
});

describe("motivoExcluirTravado — o motivo de UM card (Integração primeiro)", () => {
  const integracao = textoExcluirTravado("integrado");
  it("só fechado: o texto do lacre", () => expect(motivoExcluirTravado({ integracao: null, fechado: true })).toBe(TEXTO_EXCLUIR_LACRADO));
  it("só Integração: o texto da Integração", () => expect(motivoExcluirTravado({ integracao, fechado: false })).toBe(integracao));
  it("os dois: a Integração FICA (é o que vence)", () => expect(motivoExcluirTravado({ integracao, fechado: true })).toBe(integracao));
  it("nenhum: null (pode excluir)", () => expect(motivoExcluirTravado({ integracao: null, fechado: false })).toBeNull());
  it("quem só LÊ vem primeiro: o texto da leitura vence o da Integração e o do lacre (o menu dos cards de produto comprado abre fora do fieldset)", () => {
    expect(TEXTO_SO_LEITURA).toBe("Você só tem permissão para ver");
    expect(motivoExcluirTravado({ integracao, fechado: true, leitura: true })).toBe(TEXTO_SO_LEITURA);
    expect(motivoExcluirTravado({ integracao: null, fechado: false, leitura: true })).toBe(TEXTO_SO_LEITURA);
    expect(motivoExcluirTravado({ integracao: null, fechado: true, leitura: false })).toBe(TEXTO_EXCLUIR_LACRADO);
  });
});

describe("textoNaoExcluidos — o aviso do fim do lote", () => {
  it("só Integração: o texto de sempre, letra por letra", () => {
    expect(textoNaoExcluidos({ travadosIntegracao: ["a", "b"], fechados: [], comOc: [] })).toBe("2 produto(s) integrável/integrado não foram excluídos (travados pela Integração).");
  });
  it("só fechados: diz o caminho (reabrir o lacrado)", () => {
    expect(textoNaoExcluidos({ travadosIntegracao: [], fechados: ["a"], comOc: [] })).toBe("1 produto(s) fechado(s) (lacrado) não foram excluídos: reabra o lacrado para excluir.");
  });
  it("os dois motivos: cada um com a sua conta, numa frase só", () => {
    expect(textoNaoExcluidos({ travadosIntegracao: ["a"], fechados: ["b", "c"], comOc: [] })).toBe(
      "1 produto(s) integrável/integrado não foram excluídos (travados pela Integração). 2 produto(s) fechado(s) (lacrado) não foram excluídos: reabra o lacrado para excluir.",
    );
  });
  it("nenhum: sem aviso", () => expect(textoNaoExcluidos({ travadosIntegracao: [], fechados: [], comOc: [] })).toBeNull());
});

describe("textoConfirmarExclusaoEmLote — o diálogo não promete excluir o que fica", () => {
  it("tudo exclui: como sempre", () => {
    const t = textoConfirmarExclusaoEmLote({ excluir: ["a", "b"], travadosIntegracao: [], fechados: [], comOc: [] });
    expect(t.podeExcluir).toBe(true);
    expect(t.titulo).toBe("Excluir 2 card(s)?");
    expect(t.descricao).toContain("Esta ação não pode ser desfeita.");
    expect(t.descricao).not.toMatch(/fechado|Integração/);
    expect(t.cancelar).toBe("Cancelar");
  });
  it("parte fica: o título conta só o que exclui e a descrição diz o que fica e por quê", () => {
    const t = textoConfirmarExclusaoEmLote({ excluir: ["a"], travadosIntegracao: ["b"], fechados: ["c", "d"], comOc: [] });
    expect(t.podeExcluir).toBe(true);
    expect(t.titulo).toBe("Excluir 1 card(s)?");
    expect(t.descricao).toContain("2 fechado(s)");
    expect(t.descricao).toContain("1 travado(s) pela Integração");
    expect(t.descricao).toMatch(/Não serão excluídos/);
  });
  it("NADA exclui: sem botão Excluir (podeExcluir false), título honesto e o motivo", () => {
    const t = textoConfirmarExclusaoEmLote({ excluir: [], travadosIntegracao: [], fechados: ["a", "b"], comOc: [] });
    expect(t.podeExcluir).toBe(false);
    expect(t.titulo).not.toMatch(/Excluir \d/);
    expect(t.descricao).toContain("2 fechado(s)");
    expect(t.descricao).toContain("reabra o lacrado");
    expect(t.cancelar).toBe("Fechar");
  });
});

describe("excluirCardsEmLote — separa ANTES do DELETE", () => {
  it("manda ao banco só os que podem ser excluídos e devolve as contas", async () => {
    const deletar = vi.fn(async () => ({ error: null as unknown }));
    const r = await excluirCardsEmLote({ ids: ["a", "b", "c", "d"], integracao: fechados("b"), fechado: fechados("c"), comOc: fechados(), deletar });
    expect(deletar).toHaveBeenCalledTimes(1);
    expect(deletar).toHaveBeenCalledWith(["a", "d"]);
    expect(r).toEqual({ excluidos: 2, travados: ["b"], fechados: ["c"], comOc: [] });
  });
  it("nenhum pode ser excluído: NÃO chama o banco (nem para tentar)", async () => {
    const deletar = vi.fn(async () => ({ error: null as unknown }));
    const r = await excluirCardsEmLote({ ids: ["a", "b"], integracao: fechados("a"), fechado: fechados("b"), comOc: fechados(), deletar });
    expect(deletar).not.toHaveBeenCalled();
    expect(r).toEqual({ excluidos: 0, travados: ["a"], fechados: ["b"], comOc: [] });
  });
  it("seleção vazia: nada a fazer", async () => {
    const deletar = vi.fn(async () => ({ error: null as unknown }));
    expect(await excluirCardsEmLote({ ids: [], integracao: fechados(), fechado: fechados(), comOc: fechados(), deletar })).toEqual({ excluidos: 0, travados: [], fechados: [], comOc: [] });
    expect(deletar).not.toHaveBeenCalled();
  });
  it("CORRIDA: o lacre chegou entre a leitura e o DELETE — o banco recusa o lote INTEIRO e o MESMO erro sobe (a tela mostra mensagemErro dele)", async () => {
    const recusa = { code: "42501", message: "lacrado_card_excluir", details: "Bia", hint: "Vestido Lia" };
    const deletar = vi.fn(async () => ({ error: recusa as unknown }));
    await expect(excluirCardsEmLote({ ids: ["a", "b"], integracao: fechados(), fechado: fechados(), comOc: fechados(), deletar })).rejects.toBe(recusa);
    // a tela traduz com o `mensagemErro` do projeto (não com texto fixo nem reconhecendo o código)
    expect(typeof mensagemErro(recusa, "Erro ao excluir os cards")).toBe("string");
  });
});

describe("aoFalharExcluirEmLote — a lista é relida e a seleção não é tocada", () => {
  it("invalida o prefixo da lista (a próxima tentativa já vê o lacre)", () => {
    const qc = { invalidateQueries: vi.fn() };
    aoFalharExcluirEmLote(qc as never);
    expect(qc.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["modelos-planejamento"] });
  });
});

describe("a lista do Planejamento (âncoras de fonte)", () => {
  const fonte = ler("src/routes/_authenticated/criacao.planejamento.tsx");

  it("o Excluir em lote usa excluirCardsEmLote com a Integração e o lacre do card; sem filtro solto antes do DELETE", () => {
    expect(fonte).toContain("excluirCardsEmLote(");
    expect(fonte).toMatch(/fechado: \(id\) => lacradoPorId\.get\(id\) === true/);
    expect(fonte).toMatch(/integracao: \(id\) => !!estadosIntegracao\[id\]/);
    expect(fonte).not.toContain("idsSelecionados.filter("); // a separação saiu do filtro solto e passou pela função (que separa ANTES do DELETE)
  });
  it("sucesso: avisa os que ficaram (cada motivo uma vez) com o texto da lib", () => {
    expect(fonte).toContain("textoNaoExcluidos(");
  });
  it("erro: relê a lista e MANTÉM a seleção (nada de clearSel no onError)", () => {
    const i = fonte.indexOf("const bulkDel = useMutation({");
    const f = fonte.indexOf("// Mover a seleção para um mix", i);
    const bloco = fonte.slice(i, f);
    const onError = bloco.slice(bloco.indexOf("onError:"));
    expect(onError).toContain("aoFalharExcluirEmLote(qc)");
    expect(onError).not.toContain("clearSel");
    expect(onError).toContain("mensagemErro(e,");
  });
  it("o diálogo do lote usa textoConfirmarExclusaoEmLote e só oferece 'Excluir' quando algum card pode ser excluído", () => {
    const i = fonte.indexOf("<AlertDialog open={confirmBulkDel}");
    const bloco = fonte.slice(i, fonte.indexOf("</AlertDialog>", i));
    expect(fonte).toContain("const confirmarExclusao = textoConfirmarExclusaoEmLote(divisaoExclusao);");
    expect(bloco).toContain("{confirmarExclusao.titulo}");
    expect(bloco).toContain("{confirmarExclusao.descricao}");
    expect(bloco).toMatch(/\{confirmarExclusao\.podeExcluir && \(\s*<AlertDialogAction/);
    expect(bloco).not.toContain("Excluir {selected.size} card(s)?");
  });
  it("o Excluir de cada card segue o MESMO motivo (Integração primeiro, depois o lacre) e os 2 botões continuam desabilitados por excluirTravado", () => {
    // Deploy E (b): o pedido de compra entra por ÚLTIMO (`comOc`), depois do lacre — o texto do 1º trecho não muda, só ganha o `comOc` (cobertura nova em `excluir-card-com-oc.test.ts`)
    expect(fonte).toMatch(/excluirTravado=\{motivoExcluirTravado\(\{ integracao: estadosIntegracao\[m\.id\] \? textoExcluirTravado\(estadosIntegracao\[m\.id\]\.estado\) : null, fechado: m\.lacrado === true, comOc: cardsComOc\.porId\.get\(m\.id\) \?\? null \}\)\}/);
    const ocorrencias = fonte.match(/onClick=\{onExcluir\} disabled=\{!!excluirTravado\} title=\{excluirTravado \?\? undefined\}/g) ?? [];
    expect(ocorrencias.length).toBe(2);
  });
});

describe("o Sheet do Produto Importado (âncora de fonte)", () => {
  const fonte = ler("src/components/produto-importado/ProdutoImportadoSheet.tsx");
  it("a recusa `lacrado_card_excluir` ao excluir relê a lista de produtos (o lacre chega junto; o aviso em português vem do mensagemErro)", () => {
    const i = fonte.indexOf("const excluirMut = useMutation({");
    const bloco = fonte.slice(i, fonte.indexOf("const removeDraft", i));
    expect(bloco).toMatch(/onError: \(e: any\) => \{[\s\S]*toast\.error\(mensagemErro\(e, "Falha ao excluir\."\)\)[\s\S]*ehRecusaExcluirCardLacrado\(e\)[\s\S]*queryKey: \["produtos-importados", colecaoId\]/);
  });
});

describe("o Sheet do Planejamento (âncoras de fonte)", () => {
  const fonte = ler("src/components/planejamento/PlanejamentoDetail.tsx");
  it("o botão Excluir fica desabilitado com a Integração OU com o produto fechado; o 'i' dá o motivo (Integração primeiro)", () => {
    // Deploy E (b): o pedido de compra do card (`ocDoCard`) entra como terceiro motivo, depois da Integração e do lacre
    expect(fonte).toContain('<Button variant="destructive" disabled={!!estadoIntegracao || lacre.lacrado || ocDoCard !== null} onClick={() => setConfirmDel(true)} aria-label="Excluir"');
    expect(fonte).toContain("motivoExcluirTravado({ integracao: estadoIntegracao ? textoExcluirTravado(estadoIntegracao.estado) : null, fechado: lacre.lacrado, comOc: ocDoCard })");
  });
  it("a falha do Excluir relê o card e a lista (o lacre pode ter chegado no meio)", () => {
    const i = fonte.indexOf("const del = useMutation({");
    const bloco = fonte.slice(i, fonte.indexOf("// Condições que faltam p/ Enviar a Ordem", i));
    expect(bloco).toMatch(/onError: \(e: any\) => \{[\s\S]*toast\.error\(mensagemErro\(e\)\)[\s\S]*queryKey: \["modelo", modeloId\][\s\S]*queryKey: \["modelos-planejamento"\]/);
  });
});
