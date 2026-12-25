import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DETALHE = readFileSync(ROOT + "src/components/planejamento/PlanejamentoDetail.tsx", "utf8");
const SAVE = readFileSync(ROOT + "src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts", "utf8");
const INFO_GERAIS = readFileSync(ROOT + "src/components/planejamento/planejamento-detail/InfoGeraisSecao.tsx", "utf8");
const COLECAO_CAMPOS = readFileSync(ROOT + "src/components/planejamento/planejamento-detail/ColecaoCampos.tsx", "utf8");
const REVENDA_SETORES = readFileSync(ROOT + "src/components/planejamento/planejamento-detail/RevendaSetores.tsx", "utf8");
const PRECO_TABELA = readFileSync(ROOT + "src/components/planejamento/planejamento-detail/PrecoTabela.tsx", "utf8");
const MENU_MAIS_ACOES = readFileSync(ROOT + "src/components/planejamento/planejamento-detail/MenuMaisAcoes.tsx", "utf8");

describe("Sheet do Planejamento trava POR SEÇÃO pelas 2 permissões (P-53 A) — testes de fonte", () => {
  it("PlanejamentoDetail chama resolverPermissoesSheet", () => {
    expect(DETALHE).toMatch(/resolverPermissoesSheet\(/);
  });

  it("o Sheet (card existente) e o Dialog (card novo) usam ReadOnlyScope, sem herdar a trava da página", () => {
    expect(DETALHE).toMatch(/<ReadOnlyScope\s+value=\{perm\.sheetSomenteLeitura\}>/);
    expect(DETALHE).toMatch(/<ReadOnlyScope\s+value=\{!podeEditarPlanejamento\}>/);
  });

  // Fix 1 (m-6ii) — UMA regex ancorada por ação de ciclo do Planejamento, não uma contagem solta.
  it("Excluir exige perm.podeAcoesPlanejamento", () => {
    expect(DETALHE).toMatch(/\{isEdit && perm\.podeAcoesPlanejamento && \(/);
  });
  it("Duplicar exige perm.podeAcoesPlanejamento (onDuplicar vira undefined sem a permissão)", () => {
    expect(DETALHE).toMatch(/onDuplicar=\{perm\.podeAcoesPlanejamento \? handleDuplicate : undefined\}/);
  });
  it("Enviar Ordem de Criação exige perm.podeAcoesPlanejamento", () => {
    expect(DETALHE).toMatch(/\{isEdit && !enviada && perm\.podeAcoesPlanejamento && \(/);
  });
  it("Cancelar Ordem de Criação exige perm.podeAcoesPlanejamento", () => {
    expect(DETALHE).toMatch(/onCancelarOrdem=\{perm\.podeAcoesPlanejamento && enviada && !enviadoCad/);
  });
  it("Lançar/Cancelar Lançamento exige perm.podeAcoesPlanejamento", () => {
    expect(DETALHE).toMatch(/\{perm\.podeAcoesPlanejamento && \(lancado \?/);
  });
  it("Produto Relacionado (adicionar/remover) exige perm.podeAcoesPlanejamento", () => {
    expect(DETALHE).toMatch(/<fieldset disabled=\{!perm\.podeAcoesPlanejamento\} className="contents">\s*<ProdutoRelacionadoSetor/);
  });
  it("Criar produto acabado exige podeAcoesPlanejamento (prop passada + botão gated no componente)", () => {
    expect(DETALHE).toMatch(/<ProdutoAcabadoSecao[\s\S]*?podeAcoesPlanejamento=\{perm\.podeAcoesPlanejamento\}[\s\S]*?\/>/);
    expect(REVENDA_SETORES).toMatch(/\{podeAcoesPlanejamento && \(\s*<Button/);
  });

  it("usePlanejamentoSave chama aplicarRegrasCamposPlanejamento", () => {
    // desde a Task 9 do Deploy E a cadeia do cabeçalho mora em `montarHeaderDoSalvar` (helpers.ts); o Salvar a chama com `podeEditarPlanejamento` e ela aplica o gate
    expect(SAVE).toMatch(/montarHeaderDoSalvar\(d, \{[^}]*podeEditarPlanejamento/);
    expect(readFileSync(ROOT + "src/components/planejamento/planejamento-detail/helpers.ts", "utf8")).toMatch(/aplicarRegrasCamposPlanejamento\(payload, \{ podeEditarPlanejamento: o\.podeEditarPlanejamento \}\)/);
  });

  // Fix 1 (m-1) — espelho automático de Produto Acabado/Importado só com podeEditarPlanejamento.
  it("auto-criação do Produto Acabado (revenda) exige podeEditarPlanejamento", () => {
    expect(SAVE).toMatch(/d\.origem === "revenda" && paOn && podeEditarPlanejamento\)/);
  });
  it("auto-criação do Produto Importado exige podeEditarPlanejamento", () => {
    expect(SAVE).toMatch(/d\.origem === "importado" && piOn && podeEditarPlanejamento\)/);
  });

  it("InfoGeraisSecao recebe planBloqueado e compartilhadoBloqueado", () => {
    expect(DETALHE).toMatch(/<InfoGeraisSecao[\s\S]*?planBloqueado=\{perm\.planBloqueado\}[\s\S]*?\/>/);
    expect(DETALHE).toMatch(/<InfoGeraisSecao[\s\S]*?compartilhadoBloqueado=\{perm\.compartilhadoBloqueado\}[\s\S]*?\/>/);
    expect(INFO_GERAIS).toMatch(/planBloqueado/);
    expect(INFO_GERAIS).toMatch(/compartilhadoBloqueado/);
  });

  // Fix 1 (I-1a) — Materiais (custo_simulado) trava com planBloqueado (Consumo de tecido saiu no Deploy C).
  it("PrecoTabela recebe planBloqueado e desabilita o input de custo_simulado", () => {
    expect(DETALHE).toMatch(/<PrecoTabela[\s\S]*?planBloqueado=\{perm\.planBloqueado\}/);
    // Reforço de segurança S6 (B4): o input também exige editar a seção de custos (`|| !podeEditarCustos`)
    const usos = (PRECO_TABELA.match(/disabled=\{planBloqueado(?: \|\| !podeEditarCustos)?\}/g) ?? []).length;
    expect(usos).toBeGreaterThanOrEqual(1);
  });

  // Fix 1 (I-1b/c) — markups + preços fixos da revenda travam com planBloqueado.
  it("PrecoRevendaBloco recebe planBloqueado e desabilita os 4 inputs (2 markups + 2 preços fixos)", () => {
    expect(DETALHE).toMatch(/<PrecoRevendaBloco[\s\S]*?planBloqueado=\{perm\.planBloqueado\}/);
    // (S3d: + `!podeEditarPrecoComprado`, o OU do servidor — Produto Acabado OU a seção de preço)
    // (19/nov: o ATACADO troca o OU do comprado pela chave própria `podeEditarAtacado`)
    const usos = (REVENDA_SETORES.match(/disabled=\{planBloqueado(?: \|\| !(?:podeEditarPrecoComprado|podeEditarAtacado))?(?: \|\| travaVarejo)?\}/g) ?? []).length; // varejo: + trava da Integração (F4)
    expect(usos).toBeGreaterThanOrEqual(4);
  });

  // Fix 1 (m-2) — trava pós-Explosão contornável em compartilhados: Anexos, M.O. e grade da revenda.
  it("Anexos (croqui/desenho/fotos) usam perm.compartilhadoBloqueado", () => {
    expect(DETALHE).toMatch(/<fieldset disabled=\{perm\.compartilhadoBloqueado\} className="contents">\s*<div className="grid sm:grid-cols-2 gap-4">\s*<SingleFileField/);
  });
  it("M.O. (editor + observação) usa perm.compartilhadoBloqueado", () => {
    expect(DETALHE).toMatch(/<fieldset disabled=\{perm\.compartilhadoBloqueado\} className="contents">\s*<MaoObraEditor/);
    expect(DETALHE).toMatch(/<fieldset disabled=\{perm\.compartilhadoBloqueado\} className="contents">\s*<ObsMaoObraField/);
  });
  // Fix 2 (item 4, N-1) — mensagem da grade condicionada a podeEditarDev; texto antigo do importado
  // continua alcançável.
  it("grade da revenda vira só-leitura com perm.compartilhadoBloqueado, com mensagem por podeEditarDev", () => {
    expect(DETALHE).toMatch(/perm\.compartilhadoBloqueado\s*\n\s*\? \(podeEditarDev\s*\n\s*\? "Card enviado à Explosão: para alterar a grade, use o botão Editar\."\s*\n\s*: "Sem permissão para editar esta grade\."\)/);
  });
  it("texto antigo do importado ('a grade do importado trava junto com a ficha') segue alcançável", () => {
    expect(DETALHE).toContain('"Card enviado à Explosão: a grade do importado trava junto com a ficha — para mudar, use o botão Editar."');
  });

  // Fix 1 (m-3) — preço editável só com AS DUAS permissões (seção de preço E editar o Planejamento).
  it("podeEditarPreco é a MESMA variável derivada (canEdit preço_venda && podeEditarPlanejamento), usada na UI e no hook", () => {
    // Task 3 (19/nov): `editaVarejo` = podeEditarPrecoVarejo(canEdit) = a MESMA chave `criacao_planejamento:preco_venda` de antes.
    expect(DETALHE).toMatch(/const editaVarejo = podeEditarPrecoVarejo\(canEdit\);/);
    expect(DETALHE).toMatch(/const podeEditarPreco = editaVarejo && podeEditarPlanejamento;/);
  });

  // Fix 1 (m-5) — Duplicar sem permissão ESCONDE o item (onDuplicar opcional), não trava em "carregando…" pra sempre.
  it("MenuMaisAcoes: onDuplicar é opcional e o item some sem handler", () => {
    expect(MENU_MAIS_ACOES).toMatch(/onDuplicar\?:\s*\(\)\s*=>\s*void;/);
    expect(MENU_MAIS_ACOES).toMatch(/\{onDuplicar && \(/);
  });

  // Fix 1 (sugestão barata) — aviso discreto quando só o Dev está liberado.
  it("aviso discreto aparece com planBloqueado && !sheetSomenteLeitura", () => {
    expect(DETALHE).toMatch(/\{perm\.planBloqueado && !perm\.sheetSomenteLeitura && \(/);
  });

  // Fix 2 (item 6) — texto do aviso atualizado.
  it("aviso discreto usa o texto atualizado do fix 2", () => {
    expect(DETALHE).toContain("Sem permissão para editar o Planejamento — os campos só do Planejamento estão travados.");
  });

  // Fix 2 (item 2) — Coleção texto livre (lojas SEM OTB) trava SÓ com planBloqueado, por cima do
  // fieldset compartilhado do bloco inteiro. (11/dez/2026: o bloco saiu da seção "Coleção" para `ColecaoCampos`, dentro de "Informações
  // Gerais" — o orquestrador passa as 2 travas por props e o componente mantém o mesmo fieldset aninhado.)
  it("Coleção texto livre (sem OTB) tem fieldset próprio com planBloqueado; o bloco inteiro segue compartilhadoBloqueado", () => {
    expect(COLECAO_CAMPOS).toMatch(/<fieldset disabled=\{planBloqueado\} className="contents">\s*<FieldText label=\{fl\("colecao"\)\}/);
    expect(COLECAO_CAMPOS).toMatch(/<fieldset disabled=\{compartilhadoBloqueado\} className="contents">\s*<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">/);
    expect(DETALHE).toMatch(/<ColecaoCampos[\s\S]*?compartilhadoBloqueado=\{perm\.compartilhadoBloqueado\} planBloqueado=\{perm\.planBloqueado\}[\s\S]*?\/>/);
  });

  // Fix 2 (item 5, N-2) — mensagem de "sem produto vinculado" quando falta podeEditarPlanejamento.
  it("motivoSemProdutoComprado usa o texto novo quando !podeEditarPlanejamento", () => {
    expect(DETALHE).toMatch(/const motivoSemProdutoComprado: string \| null = !podeEditarPlanejamento\s*\n\s*\? "Este card ainda não tem produto vinculado — quem edita o Planejamento o cria ao salvar\."/);
  });
});

// Fix 2 (item 1) — markup_editado/modelo_base_id em CAMPOS_SO_PLANEJAMENTO_DRAFT; item 3 — ref em
// CAMPOS_DEV_DRAFT.
describe("Reclassificação de campos (P-53 A, fix 2)", () => {
  const HELPERS = readFileSync(ROOT + "src/components/planejamento/planejamento-detail/helpers.ts", "utf8");
  it("markup_editado e modelo_base_id estão em CAMPOS_SO_PLANEJAMENTO_DRAFT", () => {
    expect(HELPERS).toMatch(/CAMPOS_SO_PLANEJAMENTO_DRAFT = \[[\s\S]*?"markup_editado", "modelo_base_id",[\s\S]*?\];/);
  });
  it("ref está em CAMPOS_DEV_DRAFT", () => {
    expect(HELPERS).toMatch(/CAMPOS_DEV_DRAFT = \[[\s\S]*?"ref",[\s\S]*?\];/);
  });
});
