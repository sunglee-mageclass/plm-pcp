// @vitest-environment node
// Setas ao vivo nas telas (Deploy E, parte e, Tarefa 3) — teste ESTRUTURAL: lê os fontes das telas e confere que cada uma monta UM `<CursoresDoRegistro>` com a `tela`, o registro e o `scopeRef` da tabela de
// "Decisões" do plano, logo depois do `ColabPresenceOverlay` e sem condição (quem só lê também vê e aparece: nada de `readOnly`/`somenteLeitura`). A Tarefa 4 acrescentou as 3 OCs (o overlay da OC Tecido mora na ROTA `entrada-saida.oc-tecido.tsx`, não no `OcTecidoForm`).
// O comportamento do componente (canal, ponteiro, reposição) está em `cursores-do-registro.test.ts`; a âncora, em `colab-ancora-dom.test.ts`.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { TelaCursor } from "@/lib/colab/ancora-dom";

export const TELAS: Array<{ arquivo: string; tela: TelaCursor; registro: string; ref: string }> = [
  { arquivo: "src/components/planejamento/PlanejamentoDetail.tsx", tela: "modelo", registro: "modeloId", ref: "colabScopeRef" },
  { arquivo: "src/components/plan-tecido/PlanTecidoSheet.tsx", tela: "plan-tecido", registro: "colecaoId", ref: "colabScopeRef" },
  { arquivo: "src/components/producao/explosao/ExplosaoDetail.tsx", tela: "explosao", registro: "modeloId", ref: "colabScopeRef" },
  { arquivo: "src/routes/_authenticated/entrada-saida.oc-tecido.tsx", tela: "oc-tecido", registro: "ocId", ref: "colabScopeRef" },
  { arquivo: "src/components/oc-p-acabado/OcPaDialog.tsx", tela: "oc-pa", registro: "ocId", ref: "colabScopeRef" },
  { arquivo: "src/components/oc-p-importado/OcImpDialog.tsx", tela: "oc-imp", registro: "ocId", ref: "colabScopeRef" },
  // Deploy F, Tarefa 15: o Sheet "Medidas da Peça" do CQ do PCP (o corpo que rola é o scope; o registro é o produto, `modeloId`)
  { arquivo: "src/components/pcp/CqPcpDetail.tsx", tela: "cq-pcp", registro: "modeloId", ref: "colabScopeRef" },
];

const ler = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");
/** Tira os comentários de linha (`// ...`) para o guarda de canal olhar só o código; os arquivos não têm `//` dentro de texto. */
const semComentarios = (fonte: string) => fonte.replace(/\/\/.*$/gm, "");

describe("setas ao vivo: as telas montam o CursoresDoRegistro", () => {
  for (const { arquivo, tela, registro, ref } of TELAS) {
    describe(arquivo, () => {
      const fonte = ler(arquivo);

      it("importa o componente de `@/components/shared/CursoresDoRegistro`", () => {
        expect(fonte).toMatch(/import\s*\{\s*CursoresDoRegistro\s*\}\s*from\s*["']@\/components\/shared\/CursoresDoRegistro["']/);
      });

      it("tem exatamente 1 `<CursoresDoRegistro`", () => {
        expect(fonte.match(/<CursoresDoRegistro\b/g) ?? []).toHaveLength(1);
      });

      it(`a marcação tem tela="${tela}", registroId={${registro}} e scopeRef={${ref}}`, () => {
        const marcacao = fonte.match(/<CursoresDoRegistro\b[^>]*\/>/)?.[0] ?? "";
        expect(marcacao).toContain(`tela="${tela}"`);
        expect(marcacao).toContain(`registroId={${registro}}`);
        expect(marcacao).toContain(`scopeRef={${ref}}`);
        expect(marcacao).not.toMatch(/readOnly|somenteLeitura/);
      });

      it("o `scopeRef` é o MESMO nome que o `ColabPresenceOverlay` do arquivo usa", () => {
        const overlay = fonte.match(/<ColabPresenceOverlay\b[^>]*scopeRef=\{(\w+)\}[^>]*\/>/);
        expect(overlay).not.toBeNull();
        expect(overlay![1]).toBe(ref);
      });

      it("fica logo depois do `ColabPresenceOverlay`, sem condição de leitura nem `&&` no meio", () => {
        const entre = fonte.match(/<ColabPresenceOverlay\b[^>]*\/>(\s*)<CursoresDoRegistro\b/);
        expect(entre).not.toBeNull();
      });
    });
  }

  it("são 7 telas ao todo: card, Plan. Tecido, Explosão, as 3 OCs (Tecido, Acabado, Importado) e o CQ do PCP", () => {
    expect(TELAS).toHaveLength(7);
    expect(TELAS.map((t) => t.tela).sort()).toEqual(["cq-pcp", "explosao", "modelo", "oc-imp", "oc-pa", "oc-tecido", "plan-tecido"]);
  });

  it("nenhum valor de `tela` repete entre os arquivos (cada tela tem o seu canal)", () => {
    const telas = TELAS.map((t) => t.tela);
    expect(new Set(telas).size).toBe(telas.length);
    // e cada valor é um `TelaCursor` de verdade: o tipo recusa texto solto; aqui só confere que o fonte da âncora o declara
    const ancora = ler("src/lib/colab/ancora-dom.ts");
    for (const t of telas) expect(ancora).toContain(`"${t}"`);
  });

  it("o componente e a âncora não abrem canal à mão: sem `supabase`, sem `.channel(` e sem o tópico `\"t:` no código", () => {
    for (const rel of ["src/components/shared/CursoresDoRegistro.tsx", "src/lib/colab/ancora-dom.ts"]) {
      const codigo = semComentarios(ler(rel));
      expect(codigo, rel).not.toMatch(/supabase/i);
      expect(codigo, rel).not.toContain(".channel(");
      expect(codigo, rel).not.toContain('"t:');
    }
  });
});
