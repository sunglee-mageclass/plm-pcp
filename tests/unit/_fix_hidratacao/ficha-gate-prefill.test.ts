// @vitest-environment happy-dom
// Revisão da Parte 2, M1 (efeito da correção C): o gate do clique em "Ficha Técnica" (ANTES da Explosão) soma ao `dirty` SÓ a pendência do
// PRÉ-PREENCHIMENTO do "Tecido Planejado" (`save.bomPrefillPendente`), não `bomPendenteDeGravar` — que também olha a marca "o BOM foi tocado"
// (`colecoesTouchadasRef`), e essa marca NÃO volta a falso quando a pessoa desfaz a edição: o clique mostrava "Salve o card antes de imprimir"
// com o selo "não salvo" apagado. Aqui monta `useFichaTecnica` DE VERDADE (FAKE supabase) com o MESMO fio do `PlanejamentoDetail`
// (`dirty: ficha.dirty`, `pendenteDeGravar: () => ficha.save.bomPrefillPendente()`) e clica no item do menu.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));
vi.mock("@/integrations/supabase/client", async () => {
  const { FAKE } = await import("./fake-supabase");
  return { supabase: FAKE.supabase };
});
vi.mock("@/hooks/useAuth", () => {
  const AUTH = {
    user: { id: "u1", email: "qa@teste" }, session: null, isAdmin: true, isSuperAdmin: false, isTenantAdmin: true, permissions: [],
    canView: () => true, canEdit: () => true, loading: false, signOut: async () => {},
  };
  return { useAuth: () => AUTH };
});
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { act, createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./fake-supabase";
import { montar, aguardar } from "./dom-helpers";
import { useFichaTecnica } from "@/components/planejamento/planejamento-detail/ficha/useFichaTecnica";
import { useFichaTecnicaDoSheet } from "@/components/planejamento/planejamento-detail/useFichaTecnicaDoSheet";
import { TEXTO_FICHA_USA_O_SALVO } from "@/lib/ficha-antes-explosao";

type Ficha = ReturnType<typeof useFichaTecnica>;
type Sheet = ReturnType<typeof useFichaTecnicaDoSheet>;
let ultimo: { ficha: Ficha; sheet: Sheet } | null = null;
let desmontar: (() => Promise<void>) | null = null;

function Harness({ planejados }: { planejados: string[] }) {
  const ficha = useFichaTecnica({
    modeloId: "m1", isEdit: true, isComprado: false, tecidosPlanejados: planejados, proporcoes: {}, custosAdicionais: [],
    setDraftTracked: vi.fn() as any, maoObraVivo: 0, travaDev: null, ordemEnviada: false,
  });
  // o MESMO fio do PlanejamentoDetail (card interno ainda NÃO enviado à Explosão)
  const sheet = useFichaTecnicaDoSheet({
    isEdit: true, modeloId: "m1", enviadoCad: false, dirty: ficha.dirty,
    pendenteDeGravar: () => ficha.save.bomPrefillPendente(),
  });
  ultimo = { ficha, sheet };
  return null;
}
const montarHarness = async (planejados: string[]) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const m = await montar(createElement(QueryClientProvider, { client: qc }, createElement(Harness, { planejados })));
  desmontar = m.desmontar;
  await aguardar(() => !!ultimo?.ficha.carregado, "ficha carregada", 6000);
};

beforeEach(() => {
  FAKE.reset();
  ultimo = null;
  Object.values(toastMock).forEach((f) => f.mockClear());
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.modelos = [{ id: "m1", nome: "CAMISETA", tenant_id: "t1", origem: "interno", enviado_cad: false }];
  FAKE.linhas.artigos = [{ id: "a1", nome: "VISCOSE LISA", preco: 10, unidade_medida: "metro", categoria_tecido_id: null, largura_estimada: 1.5 }];
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

const clicarFicha = async () => { await act(async () => { ultimo!.sheet.aoClicar!(); }); };

describe("gate do clique da Ficha Técnica: só o pré-preenchimento pendente conta além do `dirty`", () => {
  it("tocar no BOM e DESFAZER (selo 'não salvo' apagado): o clique IMPRIME — a marca de 'tocado' não bloqueia", async () => {
    FAKE.linhas.modelo_tecidos = [{ id: "mt1", modelo_id: "m1", artigo_id: "a1", numero: 1, tipo: "tecido", consumo: 1.5, loss_percent: 0, custo_previsto: 0 }];
    await montarHarness([]);
    const { estado } = ultimo!.ficha;
    const idx = estado.blocks.findIndex((b) => b.tipo === "tecido" && b.numero === 1);
    const original = estado.blocks[idx].consumo;
    await act(async () => { ultimo!.ficha.handlers.updateBlock(idx, { consumo: 2 }); });
    expect(ultimo!.ficha.dirty, "editou: acende o não salvo").toBe(true);
    await act(async () => { ultimo!.ficha.handlers.updateBlock(idx, { consumo: original }); });
    expect(ultimo!.ficha.dirty, "desfez: o selo apaga").toBe(false);
    // pré-condição do defeito: a marca de "tocado" ficou — `bomPendenteDeGravar` ainda diz "pendente", o gate NÃO pode usá-la
    expect(ultimo!.ficha.save.bomPendenteDeGravar()).toBe(true);
    const antes = ultimo!.sheet.token;
    await clicarFicha();
    expect(toastMock.info).not.toHaveBeenCalled();
    expect(ultimo!.sheet.token).toBe(antes + 1);
  });

  it("pré-preenchimento do Tecido Planejado pendente (BOM do servidor vazio, nada tocado): o clique AVISA 'salve antes' e não imprime", async () => {
    await montarHarness(["a1"]);
    expect(ultimo!.ficha.dirty, "o selo 'não salvo' fica apagado").toBe(false);
    expect(ultimo!.ficha.save.bomPendenteDeGravar()).toBe(true);
    const antes = ultimo!.sheet.token;
    await clicarFicha();
    expect(toastMock.info).toHaveBeenCalledWith(TEXTO_FICHA_USA_O_SALVO);
    expect(ultimo!.sheet.token).toBe(antes);
  });
});
