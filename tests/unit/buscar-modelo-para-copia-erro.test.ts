// `buscarModeloParaCopia` (src/components/desenvolvimento/importar/useModeloParaCopia.ts) — correção 9a (Mural, Task 9, Important 1).
// É a fonte única da leitura do BOM COMPLETO da origem: serve ao Importar (hook `useModeloParaCopia`) e ao Duplicar (lib `duplicar-card.ts`,
// do Sheet e do Mural). Regra do projeto: nunca decidir "vazio" a partir de `data ?? []` de uma consulta que pode ter falhado.
// Antes: das 6 consultas do `Promise.all`, nenhuma tinha o `error` conferido — uma que caísse (rede, RLS, timeout) virava ficha VAZIA,
// copiada e gravada com o aviso "Card duplicado". Agora: qualquer uma das 6 com `error` → a função LANÇA esse mesmo erro e nunca devolve ficha.
// O "cliente falso" imita só o que a função usa: `from(t).select().eq()[.order()]` (aguardado) e `from("modelos").select().eq().single()`.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

const h = vi.hoisted(() => ({
  erros: {} as Record<string, { message: string } | null>,
  dados: {} as Record<string, unknown>,
  consultadas: [] as string[],
}));

vi.mock("@/integrations/supabase/client", () => {
  const from = (tabela: string) => {
    h.consultadas.push(tabela);
    const resultado = () => (h.erros[tabela] ? { data: null, error: h.erros[tabela] } : { data: h.dados[tabela] ?? null, error: null });
    const q: any = {
      select() { return q; },
      eq() { return q; },
      order() { return q; },
      single() { return Promise.resolve(resultado()); },
      then(ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) { return Promise.resolve(resultado()).then(ok, ko); },
    };
    return q;
  };
  return { supabase: { from } };
});

import { buscarModeloParaCopia } from "@/components/desenvolvimento/importar/useModeloParaCopia";

const TABELAS = ["modelos", "modelo_tecidos", "modelo_aviamentos", "modelo_etiquetas", "modelo_grades", "modelo_observacoes"] as const;

beforeEach(() => {
  h.consultadas.length = 0;
  h.erros = {};
  h.dados = {
    modelos: { observacoes_tecnicas: "obs", custos_adicionais: [{ descricao: "bordado", valor: 5 }], proporcoes: { P: 2, M: 3 } },
    modelo_tecidos: [],
    modelo_aviamentos: [{ aviamento_id: "av-1", variante_aviamento_id: null, consumo: 2, loss_percent: 5, custo_previsto: 3 }],
    modelo_etiquetas: [{ etiqueta_id: "et-1", cor_id: null, consumo: 1, loss_percent: 0, custo_previsto: 1 }],
    modelo_grades: [{ variante_numero: 1, grades: { P: 2, M: 3 }, grade_total: 5, sobra_confirmada_em: "2027-01-01T00:00:00Z" }],
    modelo_observacoes: [{ ordem: 1, descricao: "Composição", observacao: "100% algodão" }],
  };
});

describe("buscarModeloParaCopia — erro de consulta NUNCA vira ficha vazia", () => {
  it("as 6 consultas sem erro: devolve a ficha lida (o caminho feliz segue igual)", async () => {
    const r = await buscarModeloParaCopia("card-1");
    expect([...h.consultadas].sort()).toEqual([...TABELAS].sort());
    expect(r.observacoes_tecnicas).toBe("obs");
    expect(r.custos_adicionais).toEqual([{ descricao: "bordado", valor: 5 }]);
    expect(r.proporcoes).toEqual({ P: 2, M: 3 });
    expect(r.aviamentos).toHaveLength(1);
    expect(r.etiquetas).toHaveLength(1);
    expect(r.grades).toEqual([{ variante_numero: 1, grades: { P: 2, M: 3 }, grade_total: 5 }]);
    expect(r.gradesComSobraConfirmada).toEqual([1]);
    expect(r.obsBlocoLinhas).toEqual([{ ordem: 1, descricao: "Composição", observacao: "100% algodão" }]);
  });

  it.each(TABELAS)("falha na consulta de `%s`: lança o MESMO erro do servidor (não devolve ficha com essa parte vazia)", async (tabela) => {
    const erro = { message: `falhou ${tabela}` };
    h.erros[tabela] = erro;
    await expect(buscarModeloParaCopia("card-1")).rejects.toBe(erro);
  });

  it("falha em mais de uma consulta: lança (um dos erros), nunca devolve ficha", async () => {
    h.erros.modelo_grades = { message: "grades" };
    h.erros.modelo_observacoes = { message: "obs" };
    const erro = await buscarModeloParaCopia("card-1").catch((e) => e);
    expect(["grades", "obs"]).toContain(erro.message);
  });

  it("card que simplesmente NÃO tem aviamentos/grade/observações (lista vazia SEM erro) segue válido: ficha vazia legítima", async () => {
    h.dados.modelo_aviamentos = [];
    h.dados.modelo_etiquetas = [];
    h.dados.modelo_grades = [];
    h.dados.modelo_observacoes = [];
    const r = await buscarModeloParaCopia("card-1");
    expect(r.aviamentos).toEqual([]);
    expect(r.etiquetas).toEqual([]);
    expect(r.grades).toEqual([]);
    expect(r.obsBlocoLinhas).toEqual([]);
  });

  it("as 6 consultas são conferidas na FONTE (cada uma tem o seu `.error` lido, sem `?? []` decidindo sozinho)", () => {
    const fonte = readFileSync(process.cwd() + "/src/components/desenvolvimento/importar/useModeloParaCopia.ts", "utf8");
    for (const v of ["m", "tec", "avi", "etq", "gra", "obs"]) expect(fonte, `erro de ${v}`).toMatch(new RegExp(`\\b${v}\\.error\\b`));
  });
});
