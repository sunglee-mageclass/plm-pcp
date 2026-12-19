import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  STATUS_EXIBIDO,
  STATUS_PLANEJAMENTO,
  TEXTO_GATE_ORDEM,
  rotuloStatusExibido,
  rotuloStatusPlanejamento,
  statusExibido,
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

// ── Lacrado como status EXIBIDO (derivado; o valor gravado em status_planejamento NÃO muda) ─────────────────────────────────────
// Desenho: docs/superpowers/specs/2026-12-18-lacrado-fechar-trava-grade-design.md. `lacrado` (boolean) é a verdade; "Lacrado" só aparece
// na tela/filtros/Exportar/Relatório. Reprovado vence (o lacre permanece, o rótulo é Reprovado). Os gates seguem o status GRAVADO.
describe("statusExibido / rotuloStatusExibido — Lacrado derivado do booleano", () => {
  it("lista exibida: Em planejamento · Em desenvolvimento · Aprovado · Lacrado · Reprovado (Lacrado antes de Reprovado)", () => {
    expect(STATUS_EXIBIDO.map((s) => s.value)).toEqual(["em_planejamento", "planejado", "aprovado", "lacrado", "reprovado"]);
    expect(STATUS_EXIBIDO.map((s) => s.label)).toEqual(["Em planejamento", "Em desenvolvimento", "Aprovado", "Lacrado", "Reprovado"]);
  });

  it("a lista gravada continua com 4 valores (só o botão coloca Lacrado; o Select/BulkEdit não ganham a 5ª opção)", () => {
    expect(STATUS_PLANEJAMENTO.map((s) => s.value)).not.toContain("lacrado");
    expect(STATUS_PLANEJAMENTO).toHaveLength(4);
  });

  it("tabela-verdade: lacrado true vira Lacrado; reprovado vence; lacrado false/null/undefined mostra o status gravado", () => {
    expect(statusExibido("planejado", true, null)).toBe("lacrado");
    expect(statusExibido("aprovado", true, null)).toBe("lacrado");
    expect(statusExibido("em_planejamento", true, null)).toBe("lacrado");
    expect(statusExibido(null, true, null)).toBe("lacrado");
    expect(statusExibido(undefined, true, null)).toBe("lacrado");
    expect(statusExibido("", true, null)).toBe("lacrado");
    expect(statusExibido("   ", true, null)).toBe("lacrado");
    expect(statusExibido("reprovado", true, null)).toBe("reprovado");
    expect(statusExibido(" reprovado ", true, null)).toBe("reprovado");
    expect(statusExibido("planejado", false, null)).toBe("planejado");
    expect(statusExibido("aprovado", null, null)).toBe("aprovado");
    expect(statusExibido("reprovado", undefined, null)).toBe("reprovado");
    expect(statusExibido(null, false, null)).toBe("em_planejamento");
    expect(statusExibido(null, null, null)).toBe("em_planejamento");
  });

  // M2 (revisão do banco): "Reprovado vence" vale para o reprovado SÓ no kanban (`status_desenvolvimento`) — a regra de `_modelo_eh_reprovado(sd, sp)`:
  // as DUAS colunas, `lower(btrim())`. Sem lacre o status exibido segue o gravado (a coluna do kanban não muda o que um card aberto mostra).
  describe("reprovado em QUALQUER das duas colunas vence o lacre (tabela de casos: statusPlanejamento, lacrado, statusDesenvolvimento)", () => {
    const casos: [string | null | undefined, boolean | null | undefined, string | null | undefined, string][] = [
      // lacrado + reprovado só no kanban → Reprovado (o furo do M2: aparecia "Lacrado")
      ["aprovado", true, "reprovado", "reprovado"],
      ["planejado", true, "reprovado", "reprovado"],
      ["em_planejamento", true, "reprovado", "reprovado"],
      [null, true, "reprovado", "reprovado"],
      [undefined, true, "reprovado", "reprovado"],
      ["aprovado", true, " Reprovado ", "reprovado"], // lower(btrim()) como o banco
      ["aprovado", true, "REPROVADO", "reprovado"],
      // lacrado + reprovado no Planejamento (com ou sem o do kanban) → Reprovado, como antes
      ["reprovado", true, null, "reprovado"],
      ["reprovado", true, "reprovado", "reprovado"],
      ["reprovado", true, "modelagem", "reprovado"],
      [" reprovado ", true, undefined, "reprovado"],
      ["REPROVADO", true, null, "reprovado"], // o gate do banco normaliza (o CHECK da T4 só deixa minúsculo entrar)
      // lacrado e NÃO reprovado em nenhuma coluna → Lacrado (qualquer etapa do kanban)
      ["aprovado", true, "modelagem", "lacrado"],
      ["aprovado", true, "piloto", "lacrado"],
      ["aprovado", true, null, "lacrado"],
      ["aprovado", true, undefined, "lacrado"],
      ["aprovado", true, "", "lacrado"],
      ["aprovado", true, "   ", "lacrado"],
      [null, true, null, "lacrado"],
      ["planejado", true, "reprovado_x", "lacrado"], // só a palavra inteira conta
      // SEM lacre: igual a hoje — o status gravado, mesmo com o kanban reprovado
      ["aprovado", false, "reprovado", "aprovado"],
      ["aprovado", null, "reprovado", "aprovado"],
      ["aprovado", undefined, "reprovado", "aprovado"],
      ["planejado", false, "reprovado", "planejado"],
      [null, false, "reprovado", "em_planejamento"],
      ["reprovado", false, null, "reprovado"],
      ["reprovado", false, "reprovado", "reprovado"],
      ["aprovado", false, null, "aprovado"],
      ["em_revisao", false, "reprovado", "em_revisao"],
    ];
    it.each(casos)("(%s, lacrado=%s, dev=%s) → %s", (sp, lacrado, sd, esperado) => {
      expect(statusExibido(sp, lacrado, sd)).toBe(esperado);
    });
    it("só o booleano `true` lacra também aqui; valor truthy não vira Reprovado por causa do kanban", () => {
      expect(statusExibido("aprovado", "sim" as unknown as boolean, "reprovado")).toBe("aprovado");
      expect(statusExibido("aprovado", 1 as unknown as boolean, "reprovado")).toBe("aprovado");
    });
    it("rótulo: Reprovado quando o kanban reprova o card lacrado; Lacrado se não; sem lacre o rótulo do status gravado", () => {
      expect(rotuloStatusExibido("aprovado", true, "reprovado")).toBe("Reprovado");
      expect(rotuloStatusExibido(null, true, "reprovado")).toBe("Reprovado");
      expect(rotuloStatusExibido("aprovado", true, "modelagem")).toBe("Lacrado");
      expect(rotuloStatusExibido("aprovado", false, "reprovado")).toBe("Aprovado");
      expect(rotuloStatusExibido("planejado", null, "reprovado")).toBe("Em desenvolvimento");
    });
  });

  it("só `true` lacra: valor truthy que não é o booleano true não vira Lacrado", () => {
    expect(statusExibido("planejado", "sim" as unknown as boolean, null)).toBe("planejado");
    expect(statusExibido("planejado", 1 as unknown as boolean, null)).toBe("planejado");
  });

  it("valor gravado desconhecido passa como está (o rótulo cai no initcap, como no SQL)", () => {
    expect(statusExibido("em_revisao", false, null)).toBe("em_revisao");
    expect(rotuloStatusExibido("em_revisao", false, null)).toBe("Em Revisao");
    expect(rotuloStatusExibido("em_revisao", true, null)).toBe("Lacrado");
  });

  it("rótulo: Lacrado só para lacrado não reprovado; os demais seguem o rótulo do status", () => {
    expect(rotuloStatusExibido("planejado", true, null)).toBe("Lacrado");
    expect(rotuloStatusExibido(null, true, null)).toBe("Lacrado");
    expect(rotuloStatusExibido("reprovado", true, null)).toBe("Reprovado");
    expect(rotuloStatusExibido("planejado", false, null)).toBe("Em desenvolvimento");
    expect(rotuloStatusExibido("aprovado", null, null)).toBe("Aprovado");
    expect(rotuloStatusExibido(null, undefined, null)).toBe("Em planejamento");
  });

  it("os gates da Ordem seguem o status GRAVADO (Lacrado não entra nelas)", () => {
    expect(statusLiberaOrdem("lacrado")).toBe(false);
    expect(statusLiberaOrdem("planejado")).toBe(true);
    expect(statusAoEnviarOrdem("planejado")).toBe("planejado");
    expect(statusAoEnviarOrdem("aprovado")).toBe("aprovado");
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
  it("a lista do Planejamento usa a borda do lacrado no card (e a dica do card diz quem fechou: 'Fechado por Fulano, dd/mm hh:mm')", () => {
    const src = fonte("src/routes/_authenticated/criacao.planejamento.tsx");
    expect(src).toContain("bordaCardLacrado(modelo.lacrado, `border-l-4 ${meta.border}`)");
    expect(src).not.toMatch(/transition-shadow border-l-4 \$\{meta\.border\}/);
    expect(src).toMatch(/modelo\.lacrado === true && <div>\{textoLacre\(lacreDaLinha\(modelo\), tz\)\}<\/div>/);
  });
  it("o quadro do Desenvolvimento usa a mesma borda no card do quadro E no card do celular", () => {
    const src = fonte("src/routes/_authenticated/criacao.desenvolvimento.tsx");
    const usos = src.match(/bordaCardLacrado\(modelo\.lacrado, "border"\)/g) ?? [];
    expect(usos.length).toBe(2);
    expect(src).not.toMatch(/className=\{`relative border rounded-md/);
  });
});
