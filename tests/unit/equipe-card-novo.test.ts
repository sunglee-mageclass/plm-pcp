// Equipe do card NOVO (Cronograma & Pilotos dinâmico): logo depois do INSERT de `modelos`, `salvar_colaboradores_iniciais` grava a lista
// (estado completo). Falha = passo "equipe" da cadeia pós-criação (o card já existe; o toast nomeia o passo).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

const h = vi.hoisted(() => ({ chamadas: [] as { nome: string; args: any }[], erro: null as null | { code?: string; message: string } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (nome: string, args: any) => {
      h.chamadas.push({ nome, args });
      return Promise.resolve({ data: null, error: h.erro });
    },
  },
}));

import { gravarColaboradoresIniciais } from "@/components/planejamento/planejamento-detail/ficha/persistir-bom";
import { executarPassosPosCriacao, textoFalhasPosCriacao, falhasDoErro, erroPosCriacao } from "@/lib/criacao-card-passos";

beforeEach(() => { h.chamadas.length = 0; h.erro = null; });

describe("gravarColaboradoresIniciais", () => {
  it("chama salvar_colaboradores_iniciais com o estado completo normalizado (ordem = índice; sem linha sem tipo; data só de piloteiro)", async () => {
    await gravarColaboradoresIniciais("m-novo", [
      { id: "a", tipo: "piloteiro", colaborador_id: "p1", data: "2026-12-20", ordem: 7 },
      { id: "b", tipo: "", colaborador_id: null, data: null, ordem: 8 },
      { id: "c", tipo: "modelista", colaborador_id: "m1", data: "2026-12-01", ordem: 9 },
    ]);
    expect(h.chamadas).toEqual([{
      nome: "salvar_colaboradores_iniciais",
      args: { _modelo_id: "m-novo", _linhas: [
        { tipo: "piloteiro", colaborador_id: "p1", data: "2026-12-20", ordem: 0 },
        { tipo: "modelista", colaborador_id: "m1", data: null, ordem: 1 },
      ] },
    }]);
  });
  it("lista vazia (ou só linha sem tipo) = nada a gravar: NÃO chama a RPC", async () => {
    await gravarColaboradoresIniciais("m-novo", []);
    await gravarColaboradoresIniciais("m-novo", [{ id: "x", tipo: "  ", colaborador_id: null, data: null, ordem: 0 }]);
    expect(h.chamadas).toEqual([]);
  });
  it("erro do servidor é relançado (o hook junta nas falhas pós-criação)", async () => {
    h.erro = { code: "P0001", message: "colaborador_loja_diferente" };
    await expect(gravarColaboradoresIniciais("m-novo", [{ id: "a", tipo: "modelista", colaborador_id: "m1", data: null, ordem: 0 }])).rejects.toMatchObject({ code: "P0001" });
  });
});

describe("passo pós-criação 'equipe'", () => {
  it("falha do passo vira falha nomeada, os outros passos seguem, e o toast diz que a equipe NÃO foi salva", async () => {
    const falhas = await executarPassosPosCriacao([
      { etapa: "insumos", run: async () => undefined },
      { etapa: "equipe", run: async () => { throw { code: "P0001", message: "x" }; } },
    ]);
    expect(falhas.map((f) => f.etapa)).toEqual(["equipe"]);
    expect(falhasDoErro(erroPosCriacao(falhas)).map((f) => f.etapa)).toEqual(["equipe"]);
    const t = textoFalhasPosCriacao(falhas, { podeEditarDev: true, motivo: () => "erro de teste" });
    expect(t).toMatch(/^O card foi criado, mas a equipe NÃO foi salva — erro de teste\./);
    const varias = textoFalhasPosCriacao([...falhas, { etapa: "mo", erro: {} }], { podeEditarDev: true, motivo: () => "m" });
    expect(varias).toMatch(/equipe \(modelista\/piloteiro\) e mão de obra/);
  });
});

describe("fiação no Salvar do card novo (gate de fonte)", () => {
  const src = readFileSync("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts", "utf8");
  it("o passo só entra com permissão do Dev e lista não vazia, depois do INSERT (card recém-criado)", () => {
    expect(src).toMatch(/podeEditarDev && d\.colaboradores\.length > 0[\s\S]{0,200}etapa: "equipe"[\s\S]{0,120}gravarColaboradoresIniciais\(idCriado, d\.colaboradores\)/);
  });
  it("o card existente manda `colaboradores` só com permissão do Dev", () => {
    expect(src).toMatch(/colaboradores: podeEditarDev \? d\.colaboradores : null/);
  });
});
