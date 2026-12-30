// Frente "placeholders claros", Tarefa 2: em `src/components/` todo placeholder de EXEMPLO começa com "ex. " (minúsculo, ponto, um espaço).
// O scanner (`placeholder-ex-scan.ts`) lê só a expressão do placeholder: a forma antiga ("Ex:", "Ex.:", "ex.:") e o exemplo cru ("0,00", "0", "2,50")
// viram achado. Cada EXCECAO tem motivo e é CHAVEADA por arquivo + texto + trecho da linha + quantidade: nunca libera "todos os 0 do arquivo".
//
// Duas famílias de exceção:
//   - ESTADO (R3b): o número vale de verdade quando o campo fica vazio, então não é exemplo.
//   - "aguarda D1": célula de grade por TAMANHO, estreita (30–48 px). "ex. 0" em itálico pode cortar; até o dono responder o D1 (A = "ex. 0" em todas,
//     B = só "0" na cor clara e em itálico) elas ficam como estão. Quando o D1 vier, as entradas desta família são resolvidas e apagadas na MESMA tarefa.
import { describe, expect, it } from "vitest";
import { varrer, type Excecao } from "./placeholder-ex-scan";

const AGUARDA_D1 = "aguarda D1: célula de grade por tamanho, estreita; 'ex. 0' em itálico pode cortar (A = 'ex. 0' em todas; B = só '0' na cor clara)";

export const EXCECOES: Excecao[] = [
  {
    arquivo: "src/components/dashboard/relatorio/GraficoSeletor.tsx",
    texto: "10",
    contexto: 'placeholder="10"',
    quantidade: 1,
    motivo:
      "R3b: ESTADO, não exemplo. Com o campo vazio o gráfico usa 10 de verdade (ResultadoGrafico.tsx: `top ?? 10`, lib/relatorio/exportar.ts: `top ?? 10`); o placeholder diz o que vale.",
  },
  { arquivo: "src/components/plan-tecido/GradeSection.tsx", texto: "0", contexto: 'placeholder="0"', quantidade: 1, motivo: `${AGUARDA_D1} — proporção por tamanho do slot (w-full, px-0, text-xs)` },
  { arquivo: "src/components/produto-acabado/ProdutoCard.tsx", texto: "0", contexto: 'placeholder="0"', quantidade: 1, motivo: `${AGUARDA_D1} — proporção por tamanho (grade-prop, w-full, px-0, text-xs)` },
  { arquivo: "src/components/produto-importado/ProdutoImportadoCard.tsx", texto: "0", contexto: 'placeholder="0"', quantidade: 1, motivo: `${AGUARDA_D1} — proporção por tamanho (grade-prop, caixa de 30 px)` },
  { arquivo: "src/components/planejamento/grade/ProdutoLinhaExpandida.tsx", texto: "0", contexto: 'placeholder="0"', quantidade: 1, motivo: `${AGUARDA_D1} — quantidade por cor × tamanho` },
  { arquivo: "src/components/plan-tecido/MaterialBlock.tsx", texto: "0", contexto: 'placeholder="0" className="h-7 w-12 text-right"', quantidade: 1, motivo: `${AGUARDA_D1} — total de pç da cor (w-12 com px-3: miolo de 22 px; "ex. 0" mede 29,6 px a 14px e 33,8 px a 16px)` },
  { arquivo: "src/components/desenvolvimento/modelo-detail/ModeloGradeSection.tsx", texto: "0", contexto: 'placeholder="0"', quantidade: 2, motivo: `${AGUARDA_D1} — proporção por tamanho e grade por cor × tamanho (colunas minmax(48px, 1fr), campo com px-3)` },
];

describe("placeholder-ex-components (src/components)", () => {
  it("nenhum placeholder de exemplo sem 'ex. ' nem em forma antiga em src/components (descontadas as exceções)", () => {
    const sobra = varrer(["src/components"], EXCECOES);
    expect(sobra, JSON.stringify(sobra, null, 1)).toEqual([]);
  });

  it("toda exceção tem motivo, contexto e quantidade (nunca libera o arquivo inteiro)", () => {
    for (const e of EXCECOES) {
      expect(e.motivo.length, e.arquivo).toBeGreaterThan(20);
      expect(e.contexto, e.arquivo).toBeTruthy();
      expect(e.quantidade, e.arquivo).toBeGreaterThanOrEqual(1);
    }
  });

  it("toda exceção libera exatamente o que declara (nenhuma sobrando: texto trocado ou D1 resolvido apaga a entrada)", () => {
    const todos = varrer(["src/components"], []).length;
    for (const e of EXCECOES) {
      const liberados = todos - varrer(["src/components"], [e]).length;
      expect(liberados, `${e.arquivo} ${e.texto} (${e.contexto})`).toBe(e.quantidade);
    }
  });
});
