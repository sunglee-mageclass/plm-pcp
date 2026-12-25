// CAMPOS OBRIGATÓRIOS (Deploy E, Task 10B, D9) — o "Mover para…" do Sheet do card passa o limite (obrig + modelo com status_planejamento)
// às DUAS listas, pelo padrão único `obrigDecidivel` (só decide com a config pronta e sem erro). Pino de fonte: sem isso o Sheet volta a
// oferecer destinos além do limite como habilitados (o clique ainda seria barrado pelo banco, mas a tela mentiria).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = readFileSync("src/components/planejamento/PlanejamentoDetail.tsx", "utf8");

describe("Sheet do card — Mover para… com o limite dos obrigatórios", () => {
  it("lê a config pelo padrão único obrigDecidivel (pronto && !erro)", () => {
    expect(src).toMatch(/obrigDecidivel\(\{\s*cfg:\s*kanbanCard\.obrig,\s*pronto:\s*kanbanCard\.obrigPronto,\s*erro:\s*kanbanCard\.obrigErro\s*\}\)/);
  });
  it("as duas listas recebem obrig e o modelo com status_planejamento", () => {
    expect(src).toMatch(/opcoesMoverAuto\(\{[^}]*modelo:\s*modeloMover[^}]*obrig:\s*obrigMover\s*\}\)/);
    expect(src).toMatch(/opcoesMoverHoje\(\{[^}]*modelo:\s*modeloMover,\s*obrig:\s*obrigMover\s*\}\)/);
    expect(src).toMatch(/modeloMover\s*=\s*\{\s*\.\.\.kanbanCard\.modeloKanban,\s*status_planejamento:\s*kanbanCard\.statusPlanejamento\s*\}/);
  });
});
