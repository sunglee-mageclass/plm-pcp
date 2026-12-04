import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { motivoPuloAutoAplicar, ehCustoFechadoPulado } from "@/lib/plan-tecido/auto-aplicar";
import { mensagemErro, mensagemFechamento } from "@/lib/erro-mensagem";

const conj = (o: { l?: string[]; e?: string[]; c?: string[] } = {}) => ({
  lancadoSet: new Set(o.l ?? []),
  enviadoCadSet: new Set(o.e ?? []),
  custoFechadoSet: new Set(o.c ?? []),
});

describe("auto-aplicar do Plan.Tecido — card de custo fechado é PULADO (Task 11.6)", () => {
  it("card de custo fechado não entra na lista que vai à RPC", () => {
    const c = conj({ c: ["m-fechado"] });
    const slots = [{ modelo_id: "m-aberto" }, { modelo_id: "m-fechado" }];
    const alvos = slots.filter((s) => !motivoPuloAutoAplicar(s.modelo_id, c));
    expect(alvos.map((s) => s.modelo_id)).toEqual(["m-aberto"]);
    expect(motivoPuloAutoAplicar("m-fechado", c)).toBe("custo_fechado");
  });
  it("lançado e enviado ao CAD continuam pulados (precedência preservada)", () => {
    const c = conj({ l: ["a"], e: ["b"], c: ["a", "b", "c"] });
    expect(motivoPuloAutoAplicar("a", c)).toBe("lancado");
    expect(motivoPuloAutoAplicar("b", c)).toBe("enviado_cad");
    expect(motivoPuloAutoAplicar("c", c)).toBe("custo_fechado");
    expect(motivoPuloAutoAplicar("d", c)).toBeNull();
  });
  it("custo_fechado devolvido pelo servidor = pulado, não erro", () => {
    expect(ehCustoFechadoPulado({ code: "42501", message: "custo_fechado: modelo x" })).toBe(true);
    expect(ehCustoFechadoPulado({ code: "42501", message: "preco_fechado" })).toBe(false);
    expect(ehCustoFechadoPulado({ code: "P0001", message: "custo_fechado" })).toBe(false);
    expect(ehCustoFechadoPulado(null)).toBe(false);
  });
  it("PlanTecidoSheet usa o helper, lê custo_fechado_em no select e passa custoFechado ao card", () => {
    const src = readFileSync("src/components/plan-tecido/PlanTecidoSheet.tsx", "utf8");
    expect(src).toMatch(/lancado, enviado_cad, custo_fechado_em,/);
    expect(src).toMatch(/custoFechadoSet = useMemo\(.*m\.custo_fechado_em/);
    expect(src).toMatch(/motivoPuloAutoAplicar\(slot\.modelo_id, \{ lancadoSet, enviadoCadSet, custoFechadoSet \}\)/);
    expect(src).toMatch(/custoFechado=\{slot\.modelo_id \? custoFechadoSet\.has/);
  });
  it("ModelCard desabilita Aplicar ao modelo e vínculo de OC com tooltip 'Custo fechado'", () => {
    const src = readFileSync("src/components/plan-tecido/ModelCard.tsx", "utf8");
    expect(src).toMatch(/gradeDisabled = [^;]*!!custoFechado/);
    expect(src).toMatch(/podeEditarVinculo = [^;]*!custoFechado/);
    expect(src).toContain("Custo fechado — reabra em Preço e Custos");
  });
});

describe("erro-mensagem — textos do fechamento (Task 11.5/11.6)", () => {
  it("traduz custo_fechado/preco_fechado/fechamento_so_por_rpc e as 2 novas (42501)", () => {
    expect(mensagemFechamento("42501", "custo_fechado: x")).toMatch(/custo deste produto está fechado/);
    expect(mensagemFechamento("42501", "preco_sem_delegacao: fechar_custo")).toBe("Você não tem permissão para conceder preço/fechamento de custo ou preço — peça a quem já tem.");
    expect(mensagemFechamento("42501", "papel_so_por_rpc")).toBe("O papel do usuário só muda pela tela de Gerenciar Usuários.");
    expect(mensagemErro({ code: "42501", message: "papel_so_por_rpc" }, "fb")).toMatch(/Gerenciar Usuários/);
  });
});
