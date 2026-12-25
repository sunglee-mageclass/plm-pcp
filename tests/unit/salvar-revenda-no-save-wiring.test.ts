// Salvar por card da revenda (C7, Task 2) — fiação (asserções de fonte): o Salvar único grava markup/preço fixo da revenda
// (bloco gêmeo do n1 do importado) com a base CONGELADA no ponto síncrono inicial, e o PlanejamentoDetail espelha o ref a cada render.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const hook = readFileSync(ROOT + "src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts", "utf8");
const detail = readFileSync(ROOT + "src/components/planejamento/PlanejamentoDetail.tsx", "utf8");

describe("Salvar por card da revenda — fiação", () => {
  it("o hook congela revendaSaveRef ANTES de qualquer await e monta o `_preco` (markups e/ou preço fixo, só do grupo que mudou) com o MESMO helper do n1", () => {
    expect(hook).toMatch(/revendaSaveRef\?: RefObject</);
    const iCong = hook.indexOf("const revendaCongelada = revendaSaveRef?.current ?? null;");
    const iPrimeiroAwait = hook.indexOf("await lerGradeServidorComprado(");
    expect(iCong).toBeGreaterThan(0);
    expect(iCong).toBeLessThan(iPrimeiroAwait);
    // Task 9B: a decisão mora num montador PURO e síncrono (`montarPrecoComprado`); o importado (n1) e a revenda saem do MESMO objeto `_preco`
    const iMontador = hook.indexOf("export function montarPrecoComprado(");
    const iN1 = hook.indexOf('d.origem === "importado" && piOn && (podeEditarPreco || podeEditarAtacadoImportado)', iMontador);
    const iBloco = hook.indexOf('d.origem === "revenda" && revendaCongelada', iMontador);
    expect(iMontador).toBeGreaterThan(0);
    expect(iBloco).toBeGreaterThan(iN1);
    expect(iN1).toBeGreaterThan(iMontador);
    expect(hook).toMatch(/payloadRevendaParaSalvar\(/);
    // 9B-4: o markup vai SÓ do canal que mudou (as mesmas expressões do helper); o passo separado pede os dois (`completarMarkups`)
    expect(hook).toMatch(/pay\.markups \? markupsDoPreco\(pay\.markups, \{ atacado: mkAtacadoMudou, varejo: mkVarejoMudou \}, !!opts\?\.completarMarkups\)/);
    expect(hook).toMatch(/const mkVarejoMudou = !travaVarejoRev && rasc\.markupVarejo !== base\.markup_varejo;/);
    expect(hook).toMatch(/montarPrecoComprado\(i, \{ completarMarkups: true \}\)/);
    expect(hook).toMatch(/pay\.fixos\?\.tocarAtacado \? \{ tocar_atacado: true, preco_atacado_fixo: pay\.fixos\.precoAtacado \}/);
    expect(hook).toMatch(/pay\.fixos\?\.tocarVarejo \? \{ tocar_varejo: true, preco_varejo_fixo: pay\.fixos\.precoVarejo \}/);
    expect(hook).toMatch(/travaIntegracao\??\.has\("preco_venda"\)/);
    // a permissão do comprado é o OU do ref (podeEditarPrecoComprado), NÃO `podeEditarPreco` (mais estrito): o bloco não a repete.
    expect(hook).not.toMatch(/d\.origem === "revenda" && revendaCongelada && podeEditarPreco/);
  });

  it("o Salvar do card EXISTENTE manda o `_preco` NA MESMA chamada do núcleo (`preco: montagemPreco.preco`) e não chama mais as RPCs soltas; o passo separado ficou só no card NOVO e no caminho de volta", () => {
    expect(hook).toMatch(/preco: montagemPreco\.preco,/);
    // as 2 RPCs soltas da revenda só aparecem dentro de `gravarPrecoSeparado` (card novo)
    const iSeparado = hook.indexOf("async function gravarPrecoSeparado(");
    expect(iSeparado).toBeGreaterThan(0);
    expect(hook.indexOf('rpc("salvar_markups_produto_acabado"')).toBeGreaterThan(iSeparado);
    expect(hook.indexOf('rpc("salvar_precos_fixo_produto_acabado"')).toBeGreaterThan(iSeparado);
    // o passo separado roda no card NOVO e no CAMINHO DE VOLTA (o banco recusou por falta do cadastro do produto — Task 9B-fix)
    expect(hook).toMatch(/if \(isEdit && !precoPeloCaminhoAntigo\) \{\s*if \(savedId && d\.origem === "importado" && montagemPreco\.preco\) precosServidorPosRpc = await lerPrecosPosRpc\(savedId\);\s*\} else \{\s*const passoPreco = await gravarPrecoSeparado\(/);
  });

  it("o onSuccess do Salvar invalida os 4 caches que as mutations onBlur invalidavam", () => {
    // `["modelo", modeloId]` ⊂ `["modelo"]` (todo save) e `["produtos-acabados"]` ⊂ o predicate `startsWith("produtos-acabados")` (revenda).
    expect(hook).toContain('queryKey: ["modelo"]');
    expect(hook).toContain('startsWith("produtos-acabados")');
    expect(hook).toContain('queryKey: ["pa-produto-modelo", modeloId]');
    expect(hook).toContain('queryKey: ["modelos-planejamento"]');
  });

  it("o PlanejamentoDetail monta o ref (espelho síncrono) e o passa ao hook", () => {
    expect(detail).toMatch(/const revendaSaveRef = useRef</);
    expect(detail).toMatch(/revendaSaveRef\.current =/);
    // base com preço 0 normalizado para null (como o n1): senão 0 !== null dispara a RPC de preço fixo em todo Salvar.
    expect(detail).toMatch(/preco_atacado: \(draft\.preco_atacado \?\? 0\) > 0 \? draft\.preco_atacado : null/);
    expect(detail).toMatch(/preco_venda: \(draft\.preco_venda \?\? 0\) > 0 \? draft\.preco_venda : null/);
    expect(detail).toMatch(/usePlanejamentoSave\(\{[\s\S]*revendaSaveRef,/);
  });
});
