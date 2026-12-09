// @vitest-environment happy-dom
// Importar fotos por cor — o modo inteiro (`ImportarFotosPorCor`), com a leitura do servidor simulada:
// fases vazio → conferindo → prévia, bloqueio do catálogo (R13), erro de leitura com "Tentar de novo" sem perder os
// arquivos (R12 / P-57), limite do lote, escolha de outra foto, caixa "importar" (R15) e troca de loja.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "sonner";

const h = vi.hoisted(() => ({
  tenant: "t1",
  modules: { produto_acabado: true, produto_importado: false } as Record<string, boolean>,
}));

vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => h.tenant }));
vi.mock("@/hooks/useTenantModules", () => ({
  useTenantModules: () => ({ modules: h.modules, pronto: true }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { fake: true } }));
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/components/RequirePermission", () => ({ useReadOnly: () => false }));
vi.mock("@/components/shared/PageActionBar", async () => {
  const { createElement: ce } = await import("react");
  return {
    PageActionBar: ({ children }: { children: unknown }) =>
      ce("div", { "data-barra": "" }, children as never),
  };
});
vi.mock("@/lib/import/fotos-cor/catalogo", async (original) => ({
  ...(await original<typeof import("@/lib/import/fotos-cor/catalogo")>()),
  carregarCatalogo: vi.fn(),
}));
vi.mock("@/lib/import/fotos-cor/estado-cores", () => ({ carregarEstadoCores: vi.fn() }));

import { ImportarFotosPorCor } from "@/components/importar/fotos-cor/ImportarFotosPorCor";
import { carregarCatalogo, type DadosCatalogo } from "@/lib/import/fotos-cor/catalogo";
import { carregarEstadoCores } from "@/lib/import/fotos-cor/estado-cores";
import { LIMITES } from "@/lib/import/fotos-cor/plano";
import {
  TEXTO_BLOQUEIO,
  TEXTO_LIMITE_LOTE,
  TEXTO_TAMANHO_NO_MEIO,
  textoMotivo,
} from "@/lib/import/fotos-cor/textos";
import type { VarianteServidor } from "@/lib/import/fotos-cor/tipos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const catalogoMock = vi.mocked(carregarCatalogo);
const estadoMock = vi.mocked(carregarEstadoCores);
const toastErro = vi.mocked(toast.error);

let root: Root | null = null;
let host: HTMLDivElement | null = null;
const onOcupado = vi.fn();
const criarUrl = vi.fn((f: File) => `blob:fake/${f.name}`);
const revogarUrl = vi.fn();
let erroConsole: ReturnType<typeof vi.spyOn>;

// ── dados ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const dados = (o: Partial<DadosCatalogo> = {}): DadosCatalogo => ({
  skuConfig: { partes: ["ref", "cor_base", "tamanho"], separadores: {} },
  tamanhosSku: null,
  modelos: [
    {
      id: "m1",
      nome: "Vestido Suelen",
      ref: "OP1497",
      origem: "interno",
      versao: 1,
      modelo_base_id: null,
      status_planejamento: null,
      status_desenvolvimento: null,
    },
  ],
  tecido1: [{ modelo_id: "m1", cores: [{ cor_id: "c-az", cor_apelido_id: null }] }],
  produtos: [],
  cores: [{ id: "c-az", nome: "Azul", sigla_sku: "AZ" }],
  apelidos: [],
  ...o,
});

const varianteAzul = (o: Partial<VarianteServidor> = {}): VarianteServidor => ({
  variante_tecido_id: "vt1",
  produto_variante_id: null,
  cor_id: "c-az",
  cor_apelido_id: null,
  cor_nome: "Azul",
  cor_apelido_nome: null,
  ordem: 1,
  foto_path: null,
  ...o,
});

const arq = (nome: string, tipo = "image/jpeg", bytes = 10) => {
  const f = new File(["x"], nome, { type: tipo });
  Object.defineProperty(f, "size", { value: bytes });
  return f;
};

// ── montagem ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function render() {
  act(() => root!.render(createElement(ImportarFotosPorCor, { onOcupado })));
}

/** Monta e deixa a leitura inicial do catálogo terminar. */
async function montar() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  render();
  await assentar();
  return host;
}

async function assentar(vezes = 4) {
  for (let i = 0; i < vezes; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

beforeEach(() => {
  // a tela registra no console a leitura que falhou (ajuda o suporte); nos testes isso só faria barulho
  erroConsole = vi.spyOn(console, "error").mockImplementation(() => {});
  h.tenant = "t1";
  h.modules = { produto_acabado: true, produto_importado: false };
  catalogoMock.mockReset().mockResolvedValue(dados());
  estadoMock.mockReset().mockResolvedValue(new Map([["m1", [varianteAzul()]]]));
  toastErro.mockClear();
  onOcupado.mockClear();
  criarUrl.mockClear();
  revogarUrl.mockClear();
  Object.assign(URL, { createObjectURL: criarUrl, revokeObjectURL: revogarUrl });
});

afterEach(() => {
  erroConsole.mockRestore();
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});

const texto = () => (host?.textContent ?? "").replace(/\s+/g, " ").trim();
const fase = () => host!.querySelector("[data-fase]")?.getAttribute("data-fase");
const botao = (rotulo: string) =>
  Array.from(host!.querySelectorAll<HTMLButtonElement>("button")).find(
    (b) => (b.textContent ?? "").trim() === rotulo,
  );
const entrada = () => host!.querySelector<HTMLInputElement>('input[type="file"]');

async function escolher(arquivos: File[]) {
  const input = entrada()!;
  Object.defineProperty(input, "files", { value: arquivos, configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await assentar();
}

const lote = () => [arq("OP1497AZ.jpg"), arq("OP1497AZ-P.jpg"), arq("IMG_9.jpg")];
const linha = (id: string) => host!.querySelector<HTMLElement>(`[data-linha-a-gravar="${id}"]`);

// ── testes ───────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("ImportarFotosPorCor — abrir o modo (fase vazio)", () => {
  it("lê o catálogo ao entrar, mostra a introdução e o exemplo com o SKU do 1º item", async () => {
    await montar();
    expect(catalogoMock).toHaveBeenCalledTimes(1);
    expect(catalogoMock.mock.calls[0][1]).toEqual({
      tenantId: "t1",
      comRevenda: true,
      comImportado: false,
    });
    expect(fase()).toBe("vazio");
    expect(texto()).toContain(
      "Selecione as fotos, sem planilha. Cada foto vai para o produto × cor cujo SKU até a cor está no COMEÇO do nome do arquivo. Só cores sem foto recebem; nada é gravado antes de Confirmar.",
    );
    expect(texto()).toContain("Ex.: OP1497AZ.jpg ou OP1497AZ-P.jpg");
    const input = entrada()!;
    expect(input.multiple).toBe(true);
    expect(input.getAttribute("accept")).toBe("image/*,.heic,.heif");
    expect(onOcupado).toHaveBeenLastCalledWith(false);
  });

  it("R13: sem Formato do SKU → aviso âmbar com o texto, sem seleção de arquivos", async () => {
    catalogoMock.mockResolvedValue(dados({ skuConfig: null }));
    await montar();
    expect(fase()).toBe("bloqueado");
    expect(texto()).toContain(TEXTO_BLOQUEIO.sem_formato);
    expect(host!.querySelector('[data-aviso="bloqueio"]')).not.toBeNull();
    expect(entrada()).toBeNull();
    expect(texto()).not.toContain(TEXTO_BLOQUEIO.catalogo_vazio);
  });

  it("R13: formato sem a cor → aviso com o texto de formato_sem_cor", async () => {
    catalogoMock.mockResolvedValue(
      dados({ skuConfig: { partes: ["ref", "tamanho"], separadores: {} } }),
    );
    await montar();
    expect(fase()).toBe("bloqueado");
    expect(texto()).toContain(TEXTO_BLOQUEIO.formato_sem_cor);
  });

  it("formato sem a REF → texto de formato_sem_ref", async () => {
    catalogoMock.mockResolvedValue(
      dados({ skuConfig: { partes: ["cor_base", "tamanho"], separadores: {} } }),
    );
    await montar();
    expect(fase()).toBe("bloqueado");
    expect(texto()).toContain(TEXTO_BLOQUEIO.formato_sem_ref);
  });

  it("formato inválido (parte desconhecida) → texto de formato_invalido", async () => {
    catalogoMock.mockResolvedValue(
      dados({ skuConfig: { partes: ["ref", "banana"], separadores: {} } }),
    );
    await montar();
    expect(fase()).toBe("bloqueado");
    expect(texto()).toContain(TEXTO_BLOQUEIO.formato_invalido);
    expect(texto()).not.toContain(TEXTO_BLOQUEIO.catalogo_vazio);
  });

  it("catálogo sem nenhum produto com SKU até a cor → texto de catalogo_vazio (e só ele)", async () => {
    catalogoMock.mockResolvedValue(dados({ modelos: [], tecido1: [] }));
    await montar();
    expect(fase()).toBe("bloqueado");
    expect(texto()).toContain(TEXTO_BLOQUEIO.catalogo_vazio);
    expect(texto()).not.toContain(TEXTO_BLOQUEIO.sem_formato);
  });

  it("R12: a leitura do catálogo que falha NÃO vira catálogo vazio: aviso + Tentar de novo, e o retry funciona", async () => {
    catalogoMock.mockRejectedValueOnce(new Error("boom"));
    await montar();
    expect(fase()).toBe("erro");
    expect(texto()).toContain("Não foi possível conferir o catálogo/as cores.");
    expect(texto()).not.toContain(TEXTO_BLOQUEIO.catalogo_vazio);
    expect(host!.querySelector('[role="alert"]')).not.toBeNull();
    expect(entrada()).toBeNull();
    await act(async () => botao("Tentar de novo")!.click());
    await assentar();
    expect(catalogoMock).toHaveBeenCalledTimes(2);
    expect(fase()).toBe("vazio");
    expect(texto()).toContain("Ex.: OP1497AZ.jpg");
  });

  it("aviso do tamanho no meio do SKU aparece (âmbar) quando o formato tem o tamanho antes de outra parte", async () => {
    catalogoMock.mockResolvedValue(
      dados({ skuConfig: { partes: ["ref", "tamanho", "cor_base"], separadores: {} } }),
    );
    await montar();
    expect(texto()).toContain(TEXTO_TAMANHO_NO_MEIO);
  });

  it("o aviso do tamanho no meio do SKU também aparece na prévia", async () => {
    catalogoMock.mockResolvedValue(
      dados({ skuConfig: { partes: ["ref", "tamanho", "cor_base"], separadores: {} } }),
    );
    await montar();
    await escolher(lote());
    expect(fase()).toBe("previa");
    expect(linha("0")).not.toBeNull(); // o SKU até a cor (sem o tamanho) é o que casa o nome do arquivo
    expect(texto()).toContain(TEXTO_TAMANHO_NO_MEIO);
    expect(host!.querySelector('[data-aviso="tamanho"]')).not.toBeNull();
  });
});

describe("ImportarFotosPorCor — seleção e conferência", () => {
  it("mais arquivos que o limite: toast de erro, nada é conferido e segue em vazio", async () => {
    await montar();
    catalogoMock.mockClear();
    const muitos = Array.from({ length: LIMITES.maxArquivos + 1 }, (_, i) => arq(`f${i}.jpg`));
    await escolher(muitos);
    expect(toastErro).toHaveBeenCalledWith(TEXTO_LIMITE_LOTE);
    expect(fase()).toBe("vazio");
    expect(catalogoMock).not.toHaveBeenCalled();
    expect(estadoMock).not.toHaveBeenCalled();
  });

  it("confere: relê o catálogo, lê só os produtos que casaram e abre a prévia", async () => {
    await montar();
    catalogoMock.mockClear();
    await escolher(lote());
    expect(catalogoMock).toHaveBeenCalledTimes(1); // nunca confere com catálogo velho
    expect(estadoMock).toHaveBeenCalledTimes(1);
    expect(estadoMock.mock.calls[0][1]).toEqual(["m1"]); // IMG_9.jpg não casou: só o produto m1
    expect(fase()).toBe("previa");
    expect(linha("0")).not.toBeNull();
    expect(texto()).toContain("1 vai receber foto");
    expect(texto()).toContain("2 ficam de fora");
    expect(texto()).toContain(
      "Catálogo: 1 cor com SKU · 0 produtos sem REF fora · 0 cores sem sigla fora",
    );
    // resumo e Recomeçar na barra de ações
    const barra = host!.querySelector("[data-barra]")!;
    expect(barra.textContent).toContain("1 vai receber · 2 ficam de fora");
    expect(botao("Recomeçar")).toBeDefined();
    expect(texto()).not.toContain("Confirmar"); // a gravação é de outra tarefa
  });

  it('mostra o progresso "Conferindo as cores… k/n" enquanto lê as cores', async () => {
    let soltar!: (m: Map<string, VarianteServidor[]>) => void;
    estadoMock.mockImplementation((_sb, _ids, o) => {
      o?.onProgresso?.(1, 3);
      return new Promise((r) => (soltar = r));
    });
    await montar();
    await escolher(lote());
    expect(fase()).toBe("conferindo");
    expect(texto()).toContain("Conferindo as cores… 1/3");
    expect(onOcupado).toHaveBeenLastCalledWith(true);
    await act(async () => soltar(new Map([["m1", [varianteAzul()]]])));
    await assentar();
    expect(fase()).toBe("previa");
  });

  it("R12: erro ao ler as cores mostra o aviso e Tentar de novo repete sem perder os arquivos", async () => {
    estadoMock.mockRejectedValueOnce(new Error("rpc caiu"));
    await montar();
    await escolher(lote());
    expect(fase()).toBe("erro");
    expect(texto()).toContain("Não foi possível conferir o catálogo/as cores.");
    expect(texto()).not.toContain("vão receber foto"); // nunca uma prévia montada com dado pela metade
    catalogoMock.mockClear();
    await act(async () => botao("Tentar de novo")!.click());
    await assentar();
    expect(catalogoMock).toHaveBeenCalledTimes(1); // repete tudo, inclusive o catálogo
    expect(estadoMock).toHaveBeenCalledTimes(2);
    expect(fase()).toBe("previa");
    expect(linha("0")).not.toBeNull(); // os 3 arquivos continuam lá
    expect(texto()).toContain("2 ficam de fora");
  });

  it("catálogo que passa a vir bloqueado na conferência vai para bloqueado", async () => {
    await montar();
    catalogoMock.mockResolvedValue(dados({ skuConfig: null }));
    await escolher(lote());
    expect(fase()).toBe("bloqueado");
    expect(texto()).toContain(TEXTO_BLOQUEIO.sem_formato);
    expect(estadoMock).not.toHaveBeenCalled();
  });
});

describe("ImportarFotosPorCor — na prévia", () => {
  it('"Usar outra foto" troca a vencedora e recalcula o plano', async () => {
    await montar();
    await escolher(lote());
    const sel = linha("0")!.querySelector<HTMLSelectElement>(
      'select[aria-label="Usar outra foto para OP1497AZ.jpg"]',
    )!;
    expect(sel.value).toBe("0");
    await act(async () => {
      sel.value = "1";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(linha("0")).toBeNull();
    expect(linha("1")).not.toBeNull();
    const grupo = host!.querySelector('[data-motivo="outra_foto_no_lote"]')!;
    expect(grupo.textContent).toContain("OP1497AZ.jpg");
    expect(grupo.textContent).toContain(
      textoMotivo({ codigo: "outra_foto_no_lote", item: dadosItem(), vencedor: "OP1497AZ-P.jpg" }),
    );
  });

  it("R15: desmarcar manda a cor para 'de fora' (com a caixa desmarcada) e marcar de novo devolve a escolha de foto", async () => {
    await montar();
    await escolher(lote());
    const caixa = linha("0")!.querySelector<HTMLButtonElement>('button[role="checkbox"]')!;
    await act(async () => caixa.click());
    expect(linha("0")).toBeNull();
    expect(texto()).toContain("Nenhuma foto vai ser gravada");
    expect(host!.querySelector("[data-barra]")!.textContent).toContain(
      "0 vão receber · 3 ficam de fora",
    );
    const grupo = host!.querySelector<HTMLElement>('[data-motivo="desmarcada"]')!;
    expect(grupo.textContent).toContain("OP1497AZ.jpg");
    const volta = grupo.querySelector<HTMLButtonElement>('button[role="checkbox"]')!;
    expect(volta.getAttribute("aria-checked")).toBe("false");
    await act(async () => volta.click());
    expect(host!.querySelector('[data-motivo="desmarcada"]')).toBeNull();
    expect(linha("0")).not.toBeNull();
    expect(
      linha("0")!.querySelector('select[aria-label="Usar outra foto para OP1497AZ.jpg"]'),
    ).not.toBeNull(); // a escolha voltou
  });

  it("Recomeçar volta ao início, libera as miniaturas e relê o catálogo", async () => {
    await montar();
    await escolher(lote());
    expect(criarUrl).toHaveBeenCalledTimes(1);
    catalogoMock.mockClear();
    await act(async () => botao("Recomeçar")!.click());
    await assentar();
    expect(fase()).toBe("vazio");
    expect(revogarUrl).toHaveBeenCalledWith("blob:fake/OP1497AZ.jpg");
    expect(catalogoMock).toHaveBeenCalledTimes(1);
    expect(onOcupado).toHaveBeenLastCalledWith(false);
    expect(texto()).not.toContain("vão receber");
  });

  it("onOcupado: verdadeiro enquanto confere e na prévia", async () => {
    await montar();
    expect(onOcupado.mock.calls.map((c) => c[0]).includes(true)).toBe(false);
    await escolher(lote());
    expect(onOcupado).toHaveBeenLastCalledWith(true);
  });
});

describe("ImportarFotosPorCor — troca de loja e desmontagem", () => {
  it("trocar de loja volta para vazio (sem prévia da loja antiga) e lê o catálogo da loja nova", async () => {
    await montar();
    await escolher(lote());
    expect(fase()).toBe("previa");
    catalogoMock.mockClear();
    h.tenant = "t2";
    render();
    await assentar();
    expect(fase()).toBe("vazio");
    expect(texto()).not.toContain("vão receber");
    expect(catalogoMock).toHaveBeenCalledTimes(1);
    expect(catalogoMock.mock.calls[0][1]).toMatchObject({ tenantId: "t2" });
  });

  it("uma conferência que termina depois da troca de loja é descartada (nada da loja antiga aparece)", async () => {
    let soltar!: (m: Map<string, VarianteServidor[]>) => void;
    estadoMock.mockImplementation(() => new Promise((r) => (soltar = r)));
    await montar();
    await escolher(lote());
    expect(fase()).toBe("conferindo");
    h.tenant = "t2";
    render();
    await assentar();
    estadoMock.mockResolvedValue(new Map());
    await act(async () => soltar(new Map([["m1", [varianteAzul()]]])));
    await assentar();
    expect(fase()).toBe("vazio");
    expect(host!.querySelector("[data-linha-a-gravar]")).toBeNull();
  });

  it("desmontar durante a leitura do catálogo da conferência NÃO dispara a leitura das cores", async () => {
    await montar();
    let soltarCatalogo!: (d: DadosCatalogo) => void;
    catalogoMock.mockImplementationOnce(
      () => new Promise<DadosCatalogo>((r) => (soltarCatalogo = r)),
    );
    await escolher(lote());
    expect(fase()).toBe("conferindo");
    expect(estadoMock).not.toHaveBeenCalled();
    act(() => root!.unmount());
    root = null;
    await act(async () => soltarCatalogo(dados()));
    await assentar();
    // sem a geração invalidada na desmontagem, as chamadas de cores sairiam depois de a tela ter ido embora
    expect(estadoMock).not.toHaveBeenCalled();
  });

  it("desmontar no meio da conferência libera as abas da página (onOcupado(false))", async () => {
    estadoMock.mockImplementation(() => new Promise(() => {}));
    await montar();
    await escolher(lote());
    expect(onOcupado).toHaveBeenLastCalledWith(true);
    act(() => root!.unmount());
    root = null;
    expect(onOcupado).toHaveBeenLastCalledWith(false);
  });
});

/** O item de catálogo do produto de exemplo (o mesmo que `montarCatalogo` produz para `dados()`). */
function dadosItem() {
  return {
    skuCor: "OP1497AZ",
    modeloId: "m1",
    familiaId: "m1",
    versao: 1,
    nome: "Vestido Suelen",
    ref: "OP1497",
    origem: "interno" as const,
    corId: "c-az",
    corApelidoId: null,
    corNome: "Azul",
    apelidoNome: null,
    reprovado: false,
  };
}
