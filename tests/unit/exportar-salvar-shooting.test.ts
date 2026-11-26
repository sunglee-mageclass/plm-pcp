import { describe, it, expect, vi, beforeEach } from "vitest";

const rpc = vi.fn();
const from = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: (...a: unknown[]) => from(...a) } }));

import {
  PREFIXO_SHOOTING,
  ehChaveShootingSuja,
  lerChaveShooting,
  ehValorShooting,
  agruparShootingPorModelo,
  mensagemMotivoShooting,
  salvarShooting,
} from "@/lib/exportar/salvar-shooting";
import { separarSujas, somarResultados } from "@/lib/exportar/salvar-grades";
import { montarItens } from "@/lib/exportar/salvar-produtos";
import { PREFIXO_SHOOTING_SUJA, chaveShootingSuja } from "@/components/exportar/PreviaTabela";

beforeEach(() => {
  rpc.mockReset();
  from.mockReset();
});

describe("chave do shooting por cor", () => {
  it("anti-drift: o prefixo da lib é o mesmo que a tabela usa para montar a chave", () => {
    expect(PREFIXO_SHOOTING).toBe(PREFIXO_SHOOTING_SUJA);
    expect(ehChaveShootingSuja(chaveShootingSuja("cqA", 2))).toBe(true);
    expect(lerChaveShooting(chaveShootingSuja("cq-uuid-1", 12))).toEqual({ cqId: "cq-uuid-1", ordem: "12" });
  });
  it("escalares e grade não são shooting; malformada → null", () => {
    expect(ehChaveShootingSuja("nome")).toBe(false);
    expect(ehChaveShootingSuja("gplan__1__40|M")).toBe(false);
    expect(lerChaveShooting("shooting__semordem")).toBeNull();
    expect(lerChaveShooting("shooting__cqA__x")).toBeNull();
    expect(lerChaveShooting("nome")).toBeNull();
  });
});

describe("ehValorShooting (valor sujo = {foto?, data?})", () => {
  it("aceita foto, data, as duas e data null; recusa boolean puro, vazio e tipos errados", () => {
    expect(ehValorShooting({ foto: true })).toBe(true);
    expect(ehValorShooting({ data: "2026-12-25" })).toBe(true);
    expect(ehValorShooting({ foto: false, data: null })).toBe(true);
    expect(ehValorShooting(true)).toBe(false);
    expect(ehValorShooting({})).toBe(false);
    expect(ehValorShooting({ foto: "Sim" })).toBe(false);
    expect(ehValorShooting({ data: 5 })).toBe(false);
    expect(ehValorShooting(null)).toBe(false);
    expect(ehValorShooting([])).toBe(false);
  });
});

describe("agruparShootingPorModelo (por MODELO; só o tocado)", () => {
  it("1 item por modelo; por cor entram só foto/data tocados; ordem normalizada; data '' vira null", () => {
    const r = agruparShootingPorModelo(
      new Map<string, Record<string, unknown>>([
        ["m1", { shooting__cqA__2: { foto: true }, shooting__cqA__01: { data: "2026-12-25" }, nome: "X" }],
        ["m2", { shooting__cqB__1: { foto: false, data: "" } }],
      ]),
    );
    expect(r).toEqual([
      { modelo_id: "m1", por_variante: { "2": { foto: true }, "1": { data: "2026-12-25" } } },
      { modelo_id: "m2", por_variante: { "1": { foto: false, data: null } } },
    ]);
  });
  it("chave malformada, boolean puro (formato antigo) e valor inválido são ignorados; modelo sem nada válido some", () => {
    const r = agruparShootingPorModelo(
      new Map<string, Record<string, unknown>>([
        ["m1", { shooting__cqA__x: { foto: true }, shooting__cqA__2: true, shooting__cqA__3: { foto: "Sim" } }],
        ["m2", { nome: "X" }],
        ["m3", { shooting__cqC__3: { foto: true } }],
      ]),
    );
    expect(r).toEqual([{ modelo_id: "m3", por_variante: { "3": { foto: true } } }]);
  });
  it("sem chaves de shooting → lista vazia", () => {
    expect(agruparShootingPorModelo(new Map([["m1", { nome: "X" }]]))).toEqual([]);
  });
});

describe("salvarShooting (shooting_definir por modelo; merge no servidor)", () => {
  const item = (modelo_id: string, por_variante: Record<string, { foto?: boolean; data?: string | null }>) => ({ modelo_id, por_variante });

  it("1 chamada por modelo com _modelo_id e _por_variante; NÃO lê estado nem toca controle_qualidade", async () => {
    rpc.mockResolvedValue({ data: { status: "ok" }, error: null });
    const r = await salvarShooting([item("m1", { "1": { foto: true, data: "2026-12-25" } }), item("m2", { "2": { foto: false } })]);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenNthCalledWith(1, "shooting_definir", { _modelo_id: "m1", _por_variante: { "1": { foto: true, data: "2026-12-25" } } });
    expect(rpc).toHaveBeenNthCalledWith(2, "shooting_definir", { _modelo_id: "m2", _por_variante: { "2": { foto: false } } });
    expect(from).not.toHaveBeenCalled();
    expect(r.salvos).toBe(2);
    expect(r.erro).toBe(0);
    expect([...r.modelosSalvos]).toEqual(["m1", "m2"]);
    expect(r.porLinha.get("m1")?.status).toBe("salvo");
  });
  it("lista vazia não chama o banco", async () => {
    const r = await salvarShooting([]);
    expect(rpc).not.toHaveBeenCalled();
    expect(r.salvos).toBe(0);
  });
  it("status 'erro' com motivo: só aquele modelo conta erro (motivo traduzido); o outro segue e entra em modelosSalvos", async () => {
    rpc
      .mockResolvedValueOnce({ data: { status: "erro", motivo: "sem_cq" }, error: null })
      .mockResolvedValueOnce({ data: { status: "ok" }, error: null });
    const r = await salvarShooting([item("m1", { "1": { foto: true } }), item("m2", { "1": { foto: true } })]);
    expect(r.erro).toBe(1);
    expect(r.salvos).toBe(1);
    expect([...r.modelosSalvos]).toEqual(["m2"]);
    expect(r.porLinha.get("m1")).toMatchObject({ status: "erro", motivo: "Sem Controle de Qualidade para este modelo." });
  });
  it("erro de RPC (error) e exceção de rede também viram erro SÓ daquele modelo", async () => {
    rpc
      .mockResolvedValueOnce({ data: null, error: { message: "boom" } })
      .mockRejectedValueOnce(new Error("rede"))
      .mockResolvedValueOnce({ data: { status: "ok" }, error: null });
    const r = await salvarShooting([item("m1", { "1": { foto: true } }), item("m2", { "1": { foto: true } }), item("m3", { "1": { foto: true } })]);
    expect(r.erro).toBe(2);
    expect(r.salvos).toBe(1);
    expect([...r.modelosSalvos]).toEqual(["m3"]);
    expect(r.porLinha.get("m1")?.status).toBe("erro");
    expect(r.porLinha.get("m2")?.status).toBe("erro");
  });
  it("retorno sem status ok (null) = erro genérico", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const r = await salvarShooting([item("m1", { "1": { foto: true } })]);
    expect(r.erro).toBe(1);
    expect(r.porLinha.get("m1")).toMatchObject({ status: "erro", motivo: "Não foi possível salvar o shooting." });
  });
  it("tradução dos motivos ASCII da RPC", () => {
    expect(mensagemMotivoShooting("sem_cq")).toMatch(/Controle de Qualidade/);
    expect(mensagemMotivoShooting("nao_encontrado_nesta_loja")).toMatch(/não encontrado/);
    expect(mensagemMotivoShooting("data_invalida")).toMatch(/inválida/);
    expect(mensagemMotivoShooting("outro")).toBe("Não foi possível salvar o shooting.");
  });
});

describe("3 canais separados", () => {
  const sujas = new Map<string, Record<string, unknown>>([
    ["m1", { nome: "X", "gplan__1__40|M": "5", shooting__cqA__2: { foto: true, data: "2026-12-25" } }],
    ["m2", { shooting__cqB__1: { foto: false } }],
  ]);
  it("shooting__* (status E data, mesma chave) → shooting; gplan__* → grade; resto → escalar; sem mutar", () => {
    const { escalar, grade, shooting } = separarSujas(sujas);
    expect(escalar.get("m1")).toEqual({ nome: "X" });
    expect(grade.get("m1")).toEqual({ "gplan__1__40|M": "5" });
    expect(shooting.get("m1")).toEqual({ shooting__cqA__2: { foto: true, data: "2026-12-25" } });
    expect(shooting.get("m2")).toEqual({ shooting__cqB__1: { foto: false } });
    expect([...escalar.keys()]).toEqual(["m1"]); // m2 só tem shooting: não aparece no escalar
    expect([...grade.keys()]).toEqual(["m1"]);
    expect(sujas.get("m1")).toHaveProperty("shooting__cqA__2");
  });
  it("shooting__* nunca chega ao canal de produtos (a RPC rejeitaria)", () => {
    const { escalar } = separarSujas(sujas);
    for (const it of montarItens(escalar, new Map([["m1", { rev: 3 }]]))) {
      expect(Object.keys(it.campos).some((k) => k.startsWith("shooting__"))).toBe(false);
    }
  });
  it("relato somado: produto em 2 canais conta 1 (pior status vence)", () => {
    const a = { salvos: 1, conflito: 0, erro: 0, porLinha: new Map([["m1", { status: "salvo" }]]) };
    const b = { salvos: 1, conflito: 0, erro: 0, porLinha: new Map([["m1", { status: "salvo" }], ["m2", { status: "salvo" }]]) };
    const c = { salvos: 0, conflito: 0, erro: 1, porLinha: new Map([["m2", { status: "erro" }]]) };
    const r = somarResultados(somarResultados(a, b), c);
    expect(r).toMatchObject({ salvos: 1, conflito: 0, erro: 1 });
  });
});
