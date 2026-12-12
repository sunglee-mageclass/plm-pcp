import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  STATUS_PLANEJAMENTO,
  TEXTO_GATE_ORDEM,
  rotuloStatusPlanejamento,
  statusAoEnviarOrdem,
  statusLiberaOrdem,
  statusPlanejamentoEfetivo,
} from "@/lib/status-planejamento";

describe("status-planejamento (fonte única dos 4 status)", () => {
  it("lista: valores e rótulos na ordem do desenho (planejado = Em desenvolvimento; aprovado novo)", () => {
    expect(STATUS_PLANEJAMENTO.map((s) => s.value)).toEqual(["em_planejamento", "planejado", "aprovado", "reprovado"]);
    expect(STATUS_PLANEJAMENTO.map((s) => s.label)).toEqual(["Em planejamento", "Em desenvolvimento", "Aprovado", "Reprovado"]);
  });

  it("efetivo: vazio, NULL e só espaços = em_planejamento; senão o valor aparado", () => {
    expect(statusPlanejamentoEfetivo(null)).toBe("em_planejamento");
    expect(statusPlanejamentoEfetivo(undefined)).toBe("em_planejamento");
    expect(statusPlanejamentoEfetivo("")).toBe("em_planejamento");
    expect(statusPlanejamentoEfetivo("   ")).toBe("em_planejamento");
    expect(statusPlanejamentoEfetivo(" planejado ")).toBe("planejado");
  });

  it("rótulo: pelo efetivo; valor desconhecido = initcap com _ → espaço (espelho do SQL)", () => {
    expect(rotuloStatusPlanejamento(null)).toBe("Em planejamento");
    expect(rotuloStatusPlanejamento("  ")).toBe("Em planejamento");
    expect(rotuloStatusPlanejamento("planejado")).toBe("Em desenvolvimento");
    expect(rotuloStatusPlanejamento("aprovado")).toBe("Aprovado");
    expect(rotuloStatusPlanejamento("reprovado")).toBe("Reprovado");
    expect(rotuloStatusPlanejamento("em_revisao")).toBe("Em Revisao");
  });

  it("libera a Ordem só com planejado ou aprovado", () => {
    expect(statusLiberaOrdem("aprovado")).toBe(true);
    expect(statusLiberaOrdem("planejado")).toBe(true);
    expect(statusLiberaOrdem("em_planejamento")).toBe(false);
    expect(statusLiberaOrdem(null)).toBe(false);
    expect(statusLiberaOrdem("reprovado")).toBe(false);
  });

  it("Enviar a Ordem: aprovado fica aprovado (não rebaixa); qualquer outro vira planejado", () => {
    expect(statusAoEnviarOrdem("aprovado")).toBe("aprovado");
    expect(statusAoEnviarOrdem("planejado")).toBe("planejado");
    expect(statusAoEnviarOrdem("em_planejamento")).toBe("planejado");
    expect(statusAoEnviarOrdem(null)).toBe("planejado");
  });

  it("texto do gate cita os 2 rótulos que liberam", () => {
    expect(TEXTO_GATE_ORDEM).toBe('Defina o Status como "Em desenvolvimento" ou "Aprovado".');
  });
});

// ── Task 2 (front) — o Sheet do Planejamento e a lista STATUS_OPTS passam a usar a lista única ─────────────────────────────────
// Gate de FONTE (sem testing-library): o Enviar Ordem lê o gate/payload da lib; a lista da tela é DERIVADA de STATUS_PLANEJAMENTO.
const fonte = (rel: string) => readFileSync(fileURLToPath(new URL(`../../${rel}`, import.meta.url)), "utf8");

describe("PlanejamentoDetail (fonte) — gate e payload do Enviar Ordem de Criação", () => {
  const pd = fonte("src/components/planejamento/PlanejamentoDetail.tsx");
  it("o gate usa statusLiberaOrdem + TEXTO_GATE_ORDEM e o payload usa statusAoEnviarOrdem (aprovado NÃO é rebaixado)", () => {
    expect(pd).toContain("statusLiberaOrdem(draft.status_planejamento)");
    expect(pd).toContain("TEXTO_GATE_ORDEM");
    expect(pd).toContain("status_planejamento: statusAoEnviarOrdem(draft.status_planejamento)");
  });
  it("o status 'planejado' fixo e o texto antigo do gate saíram", () => {
    expect(pd).not.toContain('status_planejamento: "planejado"');
    expect(pd).not.toContain('Defina o Status como "Planejado"');
    expect(pd).not.toContain('draft.status_planejamento !== "planejado"');
  });
});

describe("modelo-shared — STATUS_OPTS derivado de STATUS_PLANEJAMENTO", () => {
  it("fonte: monta a lista a partir de STATUS_PLANEJAMENTO (nada de literal de rótulo)", () => {
    const ms = fonte("src/components/planejamento/modelo-shared.ts");
    expect(ms).toContain("STATUS_PLANEJAMENTO");
    expect(ms).not.toContain('label: "Planejado"');
    expect(ms).not.toContain('label: "Em Planejamento"');
  });
  it("mesmos value/label, mesma ordem; índice 0 = em_planejamento (statusMeta cai nele)", async () => {
    const { STATUS_OPTS, statusMeta } = await import("@/components/planejamento/modelo-shared");
    expect(STATUS_OPTS.map((o) => [o.value, o.label])).toEqual(STATUS_PLANEJAMENTO.map((o) => [o.value, o.label]));
    expect(STATUS_OPTS[0].value).toBe("em_planejamento");
    expect(statusMeta(null).value).toBe("em_planejamento");
    expect(statusMeta("valor_desconhecido").value).toBe("em_planejamento");
    expect(statusMeta("aprovado").label).toBe("Aprovado");
    expect(statusMeta("planejado").label).toBe("Em desenvolvimento");
  });
  it("tom e borda de cada status (o card do Planejamento usa a borda como sinal)", async () => {
    const { STATUS_OPTS } = await import("@/components/planejamento/modelo-shared");
    expect(STATUS_OPTS.map((o) => [o.value, o.tone, o.border])).toEqual([
      ["em_planejamento", "warning", "border-l-amber-500"],
      ["planejado", "info", "border-l-sky-500"],
      ["aprovado", "success", "border-l-emerald-500"],
      ["reprovado", "danger", "border-l-red-500"],
    ]);
  });
});

// ── Card LACRADO com borda completa (dono 11/dez, prévia do acréscimo) ─────────────────────────────────────────────────────────────
// "quando estiver lacrado, deixe a borda dos cards em planejamento de produto completa, em volta do card [...] e em desenvolvimento também".
// Cor (dono, mesma noite): SEMPRE verde — "lacrado vem depois de aprovado", não importa o Status gravado.
// Espessura e sobreposição (dono, mesma noite): "não precisa ser grossa, pode ser mesma grossura" e "quando lacrado, deve ter a borda
// apenas do lacrado"; por fim "borda do lado esquerdo do jeito que é em status e cima, baixo, direita nessa finura" — toda verde, SEM a
// cor do Status: faixa grossa à esquerda, fina nos outros 3 lados.
describe("bordaCardLacrado — só a borda verde do lacrado (esquerda grossa, outros lados finos)", () => {
  it("lacrado = verde nos 4 lados, esquerda border-l-4; a cor do Status (border-l-<cor>) some", async () => {
    const { bordaCardLacrado } = await import("@/components/planejamento/modelo-shared");
    const { cn } = await import("@/lib/utils");
    expect(bordaCardLacrado(true, "border")).toBe("border border-l-4 border-emerald-500");
    const plan = cn("rounded-xl border bg-card", bordaCardLacrado(true, "border-l-4 border-l-sky-500"));
    expect(plan).toContain("border-emerald-500");
    expect(plan).toContain("border-l-4");
    expect(plan).not.toMatch(/border-l-(sky|amber|emerald|red)-|border-4/);
  });
  it("não lacrado (false/null/undefined) = a borda de sempre da tela, sem mudança", async () => {
    const { bordaCardLacrado } = await import("@/components/planejamento/modelo-shared");
    expect(bordaCardLacrado(false, "border-l-4 border-l-amber-500")).toBe("border-l-4 border-l-amber-500");
    expect(bordaCardLacrado(null, "border")).toBe("border");
    expect(bordaCardLacrado(undefined, "border")).toBe("border");
  });
  it("a lista do Planejamento usa a borda do lacrado no card (e a dica do card diz Lacrado)", () => {
    const src = fonte("src/routes/_authenticated/criacao.planejamento.tsx");
    expect(src).toContain("bordaCardLacrado(modelo.lacrado, `border-l-4 ${meta.border}`)");
    expect(src).not.toMatch(/transition-shadow border-l-4 \$\{meta\.border\}/);
    expect(src).toMatch(/modelo\.lacrado === true && <div>Lacrado<\/div>/);
  });
  it("o quadro do Desenvolvimento usa a mesma borda no card do quadro E no card do celular", () => {
    const src = fonte("src/routes/_authenticated/criacao.desenvolvimento.tsx");
    const usos = src.match(/bordaCardLacrado\(modelo\.lacrado, "border"\)/g) ?? [];
    expect(usos.length).toBe(2);
    expect(src).not.toMatch(/className=\{`relative border rounded-md/);
  });
});
