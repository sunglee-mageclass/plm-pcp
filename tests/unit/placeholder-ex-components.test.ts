// Frente "placeholders claros", Tarefa 2: em `src/components/` todo placeholder de EXEMPLO começa com "ex. " (minúsculo, ponto, um espaço).
// O scanner (`placeholder-ex-scan.ts`) lê só a expressão do placeholder: a forma antiga ("Ex:", "Ex.:", "ex.:") e o exemplo cru ("0,00", "0", "2,50")
// viram achado. Cada EXCECAO tem motivo e é CHAVEADA por arquivo + texto + trecho da linha + quantidade: nunca libera "todos os 0 do arquivo".
//
// Duas famílias de exceção (cada entrada leva arquivo + texto + trecho + quantidade; nenhuma libera "todos os 0 do arquivo"):
//   - ESTADO (R3b): o número vale de verdade quando o campo fica vazio, então não é exemplo.
//   - "D1=A (dono)": célula ESTREITA (grade por TAMANHO, e o total de pç da cor do MaterialBlock, que segue a mesma resposta) fica "0": o dono respondeu
//     o D1 com A (30/dez), que mantém o "0" só com a cor clara e o itálico novos. É decisão PERMANENTE: a entrada só sai se a célula ganhar "ex. 0"
//     (aí o teste "libera exatamente" acusa a entrada sobrando) — e a medida de cada célula, abaixo, é o motivo de ela ficar "0".
// MEDIDA (canvas com Figtree 400 itálico, sem o app): "ex. 0" = 29,6 px a 14 px (desktop, `md:text-sm` do ui/input) e 33,8 px a 16 px (celular,
// `max-md:text-[16px]`); "ex. 0,00" = 50,7 / 57,9; "ex. 0,000" = 59,6 / 68,2. Miolo do campo = largura − 2×padding − borda (px-3 + borda = largura − 26).
// Atenção: nas caixas de 30 px o `text-xs` NÃO vale no desktop (o `md:text-sm` do ui/input sobrevive ao cn()): a letra efetiva é 14 px.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { varrer, type Excecao } from "./placeholder-ex-scan";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));

const D1_A = 'D1=A (dono): célula estreita fica "0" (só a cor nova)';
const D1_A_TOTAL_DA_COR = 'D1=A (dono): célula estreita fica "0" (só a cor nova); o total de pç da cor, fora da grade por tamanho, segue a mesma resposta';

export const EXCECOES: Excecao[] = [
  {
    arquivo: "src/components/dashboard/relatorio/GraficoSeletor.tsx",
    texto: "10",
    contexto: 'placeholder="10"',
    quantidade: 1,
    motivo:
      "R3b: ESTADO, não exemplo. Com o campo vazio o gráfico usa 10 de verdade (ResultadoGrafico.tsx: `top ?? 10`, lib/relatorio/exportar.ts: `top ?? 10`); o placeholder diz o que vale.",
  },
  { arquivo: "src/components/plan-tecido/GradeSection.tsx", texto: "0", contexto: 'placeholder="0"', quantidade: 1, motivo: `${D1_A} — proporção por tamanho do slot: caixa de 30 px (44 px no celular), miolo 28 px (42 px); "ex. 0" = 29,6 px no desktop (corta 1,6 px), 33,8 px no celular (cabe)` },
  { arquivo: "src/components/produto-acabado/ProdutoCard.tsx", texto: "0", contexto: 'placeholder="0"', quantidade: 1, motivo: `${D1_A} — proporção por tamanho (grade-prop): mesma caixa de 30 px do GradeSection, miolo 28 px; "ex. 0" = 29,6 px no desktop (corta 1,6 px)` },
  { arquivo: "src/components/produto-importado/ProdutoImportadoCard.tsx", texto: "0", contexto: 'placeholder="0"', quantidade: 1, motivo: `${D1_A} — proporção por tamanho (grade-prop): mesma caixa de 30 px do GradeSection, miolo 28 px; "ex. 0" = 29,6 px no desktop (corta 1,6 px)` },
  { arquivo: "src/components/planejamento/grade/ProdutoLinhaExpandida.tsx", texto: "0", contexto: 'placeholder="0"', quantidade: 1, motivo: `${D1_A} — quantidade por cor × tamanho: min-w-14 com px-3 e sem borda, miolo mínimo 32 px (a coluna da tabela pode ser mais larga); "ex. 0" = 29,6 px no desktop (cabe por 2,4 px), 33,8 px no celular (corta 1,8 px no mínimo)` },
  { arquivo: "src/components/desenvolvimento/modelo-detail/ModeloGradeSection.tsx", texto: "0", contexto: 'placeholder="0"', quantidade: 2, motivo: `${D1_A} — proporção por tamanho e grade por cor × tamanho: colunas minmax(48px, 1fr) com px-3 e borda, miolo mínimo 22 px (cresce com a folga da tela); "ex. 0" = 29,6 / 33,8 px corta no mínimo` },
  { arquivo: "src/components/plan-tecido/MaterialBlock.tsx", texto: "0", contexto: 'placeholder="0" className="h-7 w-12 text-right"', quantidade: 1, motivo: `${D1_A_TOTAL_DA_COR} — w-12 com px-3 e borda: miolo 22 px; "ex. 0" = 29,6 px no desktop e 33,8 px no celular, corta nos dois` },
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

  it("toda exceção libera exatamente o que declara (nenhuma sobrando: se o texto ou a célula mudar, a entrada sai)", () => {
    const todos = varrer(["src/components"], []).length;
    for (const e of EXCECOES) {
      const liberados = todos - varrer(["src/components"], [e]).length;
      expect(liberados, `${e.arquivo} ${e.texto} (${e.contexto})`).toBe(e.quantidade);
    }
  });
});

// Ruling da revisão T2+T3: três campos `w-20` cortavam ~4 px do "ex. 0,00" só no CELULAR (a 16 px o texto mede 57,9 px; o miolo do w-20 é 54 px). Ganham `max-md:w-24`.
describe("placeholder-ex-components: 'ex. 0,00' cabe no celular nos 3 campos w-20", () => {
  const fonte = (rel: string) => fs.readFileSync(path.join(RAIZ, rel), "utf8");
  it("OcImpCabecalho (cotação por etapa) e ProdutoImportadoCard (cotação por etapa) levam max-md:w-24", () => {
    for (const rel of ["src/components/oc-p-importado/OcImpCabecalho.tsx", "src/components/produto-importado/ProdutoImportadoCard.tsx"]) {
      expect(fonte(rel), rel).toMatch(/className=\{`h-8 w-20 max-md:w-24 text-center \$\{etapaSemCotacao\(/);
    }
  });
  it("OrdemSaidaPage: a Reserva do ramo tecido ('ex. 0,00') leva max-md:w-24; o ramo sem tecido ('ex. 0') segue w-20", () => {
    const f = fonte("src/components/entrada-saida/OrdemSaidaPage.tsx");
    expect(f).toContain('className={tipo === "tecido" ? "w-20 max-md:w-24" : "w-20"}');
    expect(f).toContain('placeholder={tipo === "tecido" ? "ex. 0,00" : "ex. 0"}');
  });
});

