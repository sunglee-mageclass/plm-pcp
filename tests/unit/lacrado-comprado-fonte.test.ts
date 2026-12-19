// Lacrado (dez/2026) × Produto Acabado / Importado — conferência de FIAÇÃO nos Sheets (leitura do texto dos arquivos, como os outros testes "-fonte"): o lacre vem no select do produto, fica
// fora do que conta como edição (espelho só leitura), a virada do lacre (achado I1) passa pelo merge, e a recusa do banco no Salvar mostra o texto e relê os produtos.
// O comportamento da lógica está em lacrado-comprado-puro.test.ts (mergeDraft real) e o da tela em lacrado-comprado-render.test.ts.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const le = (p: string) => readFileSync(p, "utf8");
const PA = le("src/components/produto-acabado/ProdutoAcabadoSheet.tsx");
const PI = le("src/components/produto-importado/ProdutoImportadoSheet.tsx");
const PA_SHARED = le("src/components/produto-acabado/shared.ts");
const PI_SHARED = le("src/components/produto-importado/shared.ts");

describe.each([
  { nome: "Produto Acabado", fonte: PA, shared: PA_SHARED, invalida: '["produtos-acabados", colecaoId]', freshVar: "fresh", baseVar: "base" },
  { nome: "Produto Importado", fonte: PI, shared: PI_SHARED, invalida: '["produtos-importados", colecaoId]', freshVar: "fr", baseVar: "base" },
])("$nome — fiação do lacre no Sheet", ({ fonte, shared, invalida, freshVar, baseVar }) => {
  it("o select do card espelho traz lacrado, lacrado_em e lacrado_por_nome", () => {
    expect(fonte).toMatch(/lacrado, lacrado_em, lacrado_por_nome/);
  });
  it("o rascunho guarda o lacre em `modeloLacre` (lido pelo `lacreDaLinha`), fora do que conta como edição", () => {
    expect(fonte).toMatch(/modeloLacre: lacreDaLinha\(/);
    expect(fonte).toMatch(/CAMPOS_ESPELHO_SO_LEITURA[^;]*"modeloLacre"/s);
    expect(shared).toMatch(/modeloLacre\?: Lacre/);
    const chaveDirty = shared.slice(shared.indexOf("export function chaveDirty"));
    const corpo = chaveDirty.slice(0, chaveDirty.indexOf("\n}\n"));
    expect(corpo).not.toMatch(/modeloLacre|lacre/i); // virar lacrado não "suja" o produto
  });
  it("I1: a virada do lacre no merge desfaz SÓ a grade (aplicarLacreNoMerge) e avisa com o nome de quem fechou", () => {
    expect(fonte).toMatch(new RegExp(`aplicarLacreNoMerge\\(m as \\{[^}]*\\}, ${baseVar} as [A-Za-z]+, ${freshVar} as [A-Za-z]+\\)`));
    expect(fonte).toMatch(/textoGradeDesfeitaPeloLacre\(\{ produto: draft\.nome, porNome: lac\.aviso\.porNome \}\)/);
    // o lacre é aplicado DEPOIS do mergeDraft e ANTES de contar os "atualizados" do aviso de colaboração
    const iMerge = fonte.indexOf("aplicarLacreNoMerge(m as");
    expect(iMerge).toBeGreaterThan(fonte.indexOf("mergeDraft({ base"));
    expect(iMerge).toBeLessThan(fonte.indexOf("const atualizadosReais"));
  });
  it("a recusa do banco (`lacrado_grade_travada`) no Salvar mostra o texto e relê os produtos (o lacre chega e a tela trava a grade)", () => {
    const i = fonte.indexOf("if (mensagemLacrado(e)) {");
    expect(i).toBeGreaterThan(0);
    const trecho = fonte.slice(i, i + 400);
    expect(trecho).toContain("toast.error(mensagemErro(e,");
    expect(trecho).toContain(`invalidateQueries({ queryKey: ${invalida} })`);
    expect(trecho).toMatch(/return;/);
  });
  it("NÃO mexe na OC do comprado (Fazer pedido e seleção em lote seguem como estavam)", () => {
    expect(fonte).not.toMatch(/lacrad[oa]?[^\n]{0,80}(Fazer pedido|fazerPedido|PedidoOcLote)/i);
  });
});
