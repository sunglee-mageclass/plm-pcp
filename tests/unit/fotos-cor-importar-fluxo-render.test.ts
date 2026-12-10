// @vitest-environment happy-dom
// Importar fotos por cor — o modo inteiro (`ImportarFotosPorCor`), com a leitura do servidor simulada:
// fases vazio → conferindo → prévia, bloqueio do catálogo (R13), erro de leitura com "Tentar de novo" sem perder os
// arquivos (R12 / P-57), limite do lote, escolha de outra foto, caixa "importar" (R15) e troca de loja. E a gravação:
// Confirmar → gravando → concluído (com o `gravarFotosPorCor` de verdade; só o cliente Supabase, a compressão e o upload são falsos).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";

const h = vi.hoisted(() => ({
  tenant: "t1",
  modules: { produto_acabado: true, produto_importado: false } as Record<string, boolean>,
  readOnly: false,
  /** O cliente Supabase da tela: só a RPC da gravação e o storage (remover) são usados nestes testes. */
  rpc: vi.fn(),
  remover: vi.fn(),
  comprimir: vi.fn(),
  subir: vi.fn(),
  /** Os argumentos de cada chamada do `useUnsavedGuard` (para provar `dirty` por fase). */
  guarda: [] as { dirty: boolean; blockNav?: boolean }[],
  mensagemGuarda: [] as (string | undefined)[],
}));

vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => h.tenant }));
vi.mock("@/hooks/useTenantModules", () => ({
  useTenantModules: () => ({ modules: h.modules, pronto: true }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => h.rpc(...a),
    storage: { from: (b: string) => ({ remove: (p: string[]) => h.remover(b, p) }) },
  },
}));
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/components/RequirePermission", () => ({ useReadOnly: () => h.readOnly }));
// O guarda de saída precisa do roteador (`useBlocker`): aqui só registra com que argumentos a tela o chama e a mensagem.
vi.mock("@/components/shared/UnsavedChangesGuard", async () => {
  const { createElement: ce } = await import("react");
  return {
    useUnsavedGuard: (o: { dirty: boolean; blockNav?: boolean }) => {
      h.guarda.push({ dirty: o.dirty, blockNav: o.blockNav });
      return { requestClose: () => {}, requestAction: () => {}, confirm: { open: false } };
    },
    UnsavedChangesGuard: ({ message }: { message?: string }) => {
      h.mensagemGuarda.push(message);
      return ce("span", { "data-guarda": "" }, message);
    },
  };
});
vi.mock("@/lib/comprimir-imagem", () => ({ comprimirImagem: (f: File) => h.comprimir(f) }));
vi.mock("@/components/planejamento/modelo-shared", () => ({
  BUCKET: "modelos",
  uploadFile: (f: File, prefixo: string) => h.subir(f, prefixo),
}));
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
let qc: QueryClient;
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
  act(() =>
    root!.render(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(ImportarFotosPorCor, { onOcupado }),
      ),
    ),
  );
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
  h.readOnly = false;
  h.modules = { produto_acabado: true, produto_importado: false };
  h.guarda.length = 0;
  h.mensagemGuarda.length = 0;
  h.rpc.mockReset().mockResolvedValue({ data: "gravado", error: null });
  h.remover.mockReset().mockResolvedValue({ data: [], error: null });
  h.comprimir
    .mockReset()
    .mockImplementation(async (f: File) => new File([f], f.name, { type: "image/jpeg" }));
  h.subir
    .mockReset()
    .mockImplementation(async (f: File, prefixo: string) => `${prefixo}/up-${f.name}`);
  qc = new QueryClient();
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
    const confirmar = botao("Confirmar")!;
    expect(confirmar).toBeDefined();
    expect(confirmar.disabled).toBe(false);
    expect(barra.contains(confirmar)).toBe(true);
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

// ── gravação ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Promessa que o teste resolve na hora que quiser (para observar a tela ENQUANTO grava). */
function adiavel<T>() {
  let resolver!: (v: T) => void;
  const promessa = new Promise<T>((r) => (resolver = r));
  return { promessa, resolver };
}

/** Dois produtos × cor: Azul (m1) e Preto (m1) no mesmo produto, para ver o progresso andar de uma foto para a outra. */
function dadosDuasCores(): DadosCatalogo {
  return dados({
    tecido1: [
      {
        modelo_id: "m1",
        cores: [
          { cor_id: "c-az", cor_apelido_id: null },
          { cor_id: "c-pt", cor_apelido_id: null },
        ],
      },
    ],
    cores: [
      { id: "c-az", nome: "Azul", sigla_sku: "AZ" },
      { id: "c-pt", nome: "Preto", sigla_sku: "PT" },
    ],
  });
}
const variantePreto = (): VarianteServidor =>
  varianteAzul({ variante_tecido_id: "vt2", cor_id: "c-pt", cor_nome: "Preto", ordem: 2 });

const toastOk = vi.mocked(toast.success);
const toastAviso = vi.mocked(toast.warning);
const loteDuasFotos = () => [arq("OP1497AZ.jpg"), arq("OP1497PT.jpg"), arq("IMG_9.jpg")];
const gravaUmaFoto = () => lote(); // 1 foto que vai (OP1497AZ.jpg) + a "outra" do lote + 1 sem SKU = 2 de fora
const chavesInvalidadas = (espiao: ReturnType<typeof vi.spyOn>) =>
  espiao.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);

describe("ImportarFotosPorCor — gravação (Confirmar → gravando → concluído)", () => {
  beforeEach(() => {
    toastOk.mockClear();
    toastAviso.mockClear();
  });

  it("Confirmar: botão da barra de ações (ml-auto), habilitado na prévia; nada é gravado antes de clicar", async () => {
    await montar();
    await escolher(gravaUmaFoto());
    const confirmar = botao("Confirmar")!;
    expect(confirmar.className).toContain("ml-auto");
    expect(confirmar.disabled).toBe(false);
    expect(host!.querySelector("[data-barra]")!.contains(confirmar)).toBe(true);
    expect(h.rpc).not.toHaveBeenCalled();
    expect(h.subir).not.toHaveBeenCalled();
  });

  it("Confirmar fica desabilitado quando nenhuma foto vai ser gravada", async () => {
    await montar();
    await escolher(gravaUmaFoto());
    const caixa = linha("0")!.querySelector<HTMLButtonElement>('button[role="checkbox"]')!;
    await act(async () => caixa.click());
    expect(texto()).toContain("Nenhuma foto vai ser gravada");
    expect(botao("Confirmar")!.disabled).toBe(true);
    await act(async () => botao("Confirmar")!.click());
    expect(h.rpc).not.toHaveBeenCalled();
    expect(fase()).toBe("previa");
  });

  it("Confirmar fica desabilitado em somente leitura e não grava nada", async () => {
    h.readOnly = true;
    await montar();
    await escolher(gravaUmaFoto());
    expect(botao("Confirmar")!.disabled).toBe(true);
    await act(async () => botao("Confirmar")!.click());
    await assentar();
    expect(h.rpc).not.toHaveBeenCalled();
    expect(fase()).toBe("previa");
  });

  it("grava: comprime, sobe com o prefixo do produto e chama a RPC com os argumentos do ponteiro da cor", async () => {
    await montar();
    await escolher(gravaUmaFoto());
    await act(async () => botao("Confirmar")!.click());
    await assentar();
    expect(h.comprimir).toHaveBeenCalledTimes(1);
    expect((h.comprimir.mock.calls[0][0] as File).name).toBe("OP1497AZ.jpg");
    expect(h.subir).toHaveBeenCalledTimes(1);
    expect(h.subir.mock.calls[0][1]).toBe("variante-fotos/m1");
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith("modelo_variante_foto_preencher", {
      _modelo_id: "m1",
      _variante_tecido_id: "vt1",
      _produto_variante_id: null,
      _foto_path: "variante-fotos/m1/up-OP1497AZ.jpg",
    });
    expect(h.remover).not.toHaveBeenCalled();
  });

  it("enquanto grava: fase 'gravando', progresso k/n, Recomeçar desabilitado, abas ocupadas e guarda de saída ligada", async () => {
    const duas = [
      adiavel<{ data: string; error: null }>(),
      adiavel<{ data: string; error: null }>(),
    ];
    h.rpc
      .mockImplementationOnce(() => duas[0].promessa)
      .mockImplementationOnce(() => duas[1].promessa);
    catalogoMock.mockResolvedValue(dadosDuasCores());
    estadoMock.mockResolvedValue(new Map([["m1", [varianteAzul(), variantePreto()]]]));
    await montar();
    await escolher(loteDuasFotos());
    expect(fase()).toBe("previa");
    // antes de confirmar: a guarda é chamada SEMPRE (regra dos hooks), com `dirty: false` e `blockNav: true`
    expect(h.guarda.at(-1)).toEqual({ dirty: false, blockNav: true });

    await act(async () => botao("Confirmar")!.click());
    await assentar();
    expect(fase()).toBe("gravando");
    expect(texto()).toContain("Gravando fotos… 0/2");
    expect(botao("Recomeçar")!.disabled).toBe(true);
    expect(botao("Confirmar")).toBeUndefined();
    expect(onOcupado).toHaveBeenLastCalledWith(true);
    expect(h.guarda.at(-1)).toEqual({ dirty: true, blockNav: true });
    // o aviso da guarda é o do brief, palavra por palavra
    expect(h.mensagemGuarda.at(-1)).toBe(
      "As fotos ainda estão sendo gravadas. Se sair agora, as que faltam não serão gravadas (as já gravadas ficam).",
    );

    await act(async () => duas[0].resolver({ data: "gravado", error: null }));
    await assentar();
    expect(texto()).toContain("Gravando fotos… 1/2");
    expect(fase()).toBe("gravando");

    await act(async () => duas[1].resolver({ data: "gravado", error: null }));
    await assentar();
    expect(fase()).toBe("concluido");
    expect(h.guarda.at(-1)).toEqual({ dirty: false, blockNav: true });
    expect(onOcupado).toHaveBeenLastCalledWith(false); // concluído: nada em voo, as abas voltam
  });

  it("dois cliques seguidos em Confirmar gravam UMA vez só", async () => {
    const adiada = adiavel<{ data: string; error: null }>();
    h.rpc.mockImplementation(() => adiada.promessa);
    await montar();
    await escolher(gravaUmaFoto());
    const confirmar = botao("Confirmar")!;
    await act(async () => {
      confirmar.click();
      confirmar.click(); // antes de o React redesenhar a barra
    });
    await assentar();
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.comprimir).toHaveBeenCalledTimes(1);
    await act(async () => adiada.resolver({ data: "gravado", error: null }));
    await assentar();
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(fase()).toBe("concluido");
  });

  it("ao fim: resultado na tela, toast de sucesso com as contagens e as 4 chaves de cache invalidadas", async () => {
    const espiao = vi.spyOn(qc, "invalidateQueries");
    await montar();
    await escolher(gravaUmaFoto());
    await act(async () => botao("Confirmar")!.click());
    await assentar();
    expect(fase()).toBe("concluido");
    expect(toastOk).toHaveBeenCalledTimes(1);
    expect(toastOk).toHaveBeenCalledWith("1 gravada, 0 já tinham foto, 0 com erro, 2 fora");
    expect(toastAviso).not.toHaveBeenCalled();
    expect(chavesInvalidadas(espiao)).toEqual([
      ["modelo-variante-fotos"],
      ["shooting-cores"],
      ["armario-variantes-disponiveis"],
      ["armario-itens"],
    ]);
    // resultado: a gravada, a contagem e o botão do relatório
    expect(host!.querySelector("[data-resultado-fotos]")).not.toBeNull();
    expect(host!.querySelector('[data-resultado="0"]')!.getAttribute("data-status")).toBe(
      "gravada",
    );
    expect(texto()).toContain("1 gravada");
    expect(botao("Baixar relatório")).toBeDefined();
    expect(botao("Recomeçar")!.disabled).toBe(false);
    expect(host!.querySelector("[data-linha-a-gravar]")).toBeNull(); // a prévia saiu
  });

  it("'já tinha foto' não sobrescreve: remove o objeto subido, não invalida o cache e avisa com sucesso", async () => {
    h.rpc.mockResolvedValue({ data: "ja_tinha", error: null });
    const espiao = vi.spyOn(qc, "invalidateQueries");
    await montar();
    await escolher(gravaUmaFoto());
    await act(async () => botao("Confirmar")!.click());
    await assentar();
    expect(h.remover).toHaveBeenCalledWith("modelos", ["variante-fotos/m1/up-OP1497AZ.jpg"]);
    expect(espiao).not.toHaveBeenCalled(); // nenhuma foto nova: nada para atualizar
    expect(toastOk).toHaveBeenCalledWith("0 gravadas, 1 já tinha foto, 0 com erro, 2 fora");
    expect(host!.querySelector('[data-resultado="0"]')!.getAttribute("data-status")).toBe(
      "ja_tinha",
    );
  });

  it("com erro: toast de aviso (não de sucesso) e a mensagem em português aparece no resultado", async () => {
    h.rpc.mockResolvedValue({
      data: null,
      error: {
        code: "P0001",
        message: "mvf_variante_invalida: variante inexistente ou que nao pertence a este produto",
      },
    });
    const espiao = vi.spyOn(qc, "invalidateQueries");
    await montar();
    await escolher(gravaUmaFoto());
    await act(async () => botao("Confirmar")!.click());
    await assentar();
    expect(toastAviso).toHaveBeenCalledWith("0 gravadas, 0 já tinham foto, 1 com erro, 2 fora");
    expect(toastOk).not.toHaveBeenCalled();
    expect(host!.querySelector('[data-resultado="0"]')!.textContent).toContain(
      "A cor não pertence mais a este produto.",
    );
    // recusa DEFINITIVA do servidor: nada foi gravado, então não há cache a atualizar
    expect(espiao).not.toHaveBeenCalled();
  });

  // Falha AMBÍGUA (o servidor pode ter gravado e a resposta se perdeu) e resposta 2xx inesperada: o resultado diz "não foi
  // possível confirmar", o objeto fica no storage e a cor PODE ter foto: a tela atualiza o cache das 4 chaves igual a quando
  // há foto gravada, para quem confere a cor ver a foto de verdade (M4).
  it.each([
    ["falha de rede sem code", { data: null, error: { message: "Failed to fetch", code: "" } }],
    ["resposta 2xx sem dado nem erro", { data: null, error: null }],
    ["resposta 2xx desconhecida", { data: "talvez", error: null }],
  ])(
    "%s: erro 'não foi possível confirmar', toast de aviso e as 4 chaves de cache invalidadas",
    async (_nome, resposta) => {
      h.rpc.mockResolvedValue(resposta);
      const espiao = vi.spyOn(qc, "invalidateQueries");
      await montar();
      await escolher(gravaUmaFoto());
      await act(async () => botao("Confirmar")!.click());
      await assentar();
      expect(fase()).toBe("concluido");
      expect(host!.querySelector('[data-resultado="0"]')!.getAttribute("data-status")).toBe("erro");
      expect(host!.querySelector('[data-resultado="0"]')!.textContent).toContain(
        "Não foi possível confirmar se a foto foi gravada.",
      );
      expect(toastAviso).toHaveBeenCalledWith("0 gravadas, 0 já tinham foto, 1 com erro, 2 fora");
      expect(h.remover).not.toHaveBeenCalled(); // o objeto fica no storage
      expect(chavesInvalidadas(espiao)).toEqual([
        ["modelo-variante-fotos"],
        ["shooting-cores"],
        ["armario-variantes-disponiveis"],
        ["armario-itens"],
      ]);
    },
  );

  it("recusa definitiva + 'já tinha foto' no mesmo lote: nenhuma foto nova e nenhuma dúvida, o cache NÃO é invalidado", async () => {
    h.rpc.mockResolvedValueOnce({ data: "ja_tinha", error: null }).mockResolvedValueOnce({
      data: null,
      error: { code: "P0001", message: "mvf_modelo_invalido: x" },
    });
    catalogoMock.mockResolvedValue(dadosDuasCores());
    estadoMock.mockResolvedValue(new Map([["m1", [varianteAzul(), variantePreto()]]]));
    const espiao = vi.spyOn(qc, "invalidateQueries");
    await montar();
    await escolher(loteDuasFotos());
    await act(async () => botao("Confirmar")!.click());
    await assentar();
    expect(fase()).toBe("concluido");
    expect(toastAviso).toHaveBeenCalledWith("0 gravadas, 1 já tinha foto, 1 com erro, 1 fora");
    expect(espiao).not.toHaveBeenCalled();
  });

  it("uma falha ambígua e uma recusa definitiva no mesmo lote: basta a ambígua para invalidar as 4 chaves (uma vez cada)", async () => {
    h.rpc
      .mockResolvedValueOnce({ data: null, error: { message: "timeout", code: "" } })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "P0001", message: "mvf_modelo_invalido: x" },
      });
    catalogoMock.mockResolvedValue(dadosDuasCores());
    estadoMock.mockResolvedValue(new Map([["m1", [varianteAzul(), variantePreto()]]]));
    const espiao = vi.spyOn(qc, "invalidateQueries");
    await montar();
    await escolher(loteDuasFotos());
    await act(async () => botao("Confirmar")!.click());
    await assentar();
    expect(fase()).toBe("concluido");
    expect(toastAviso).toHaveBeenCalledWith("0 gravadas, 0 já tinham foto, 2 com erro, 1 fora");
    expect(espiao).toHaveBeenCalledTimes(4);
  });

  it("uma foto com erro não impede as outras: gravada + erro no mesmo lote, só a gravada invalida o cache", async () => {
    h.rpc.mockResolvedValueOnce({ data: "gravado", error: null }).mockResolvedValueOnce({
      data: null,
      error: { code: "P0001", message: "mvf_modelo_invalido: x" },
    });
    catalogoMock.mockResolvedValue(dadosDuasCores());
    estadoMock.mockResolvedValue(new Map([["m1", [varianteAzul(), variantePreto()]]]));
    const espiao = vi.spyOn(qc, "invalidateQueries");
    await montar();
    await escolher(loteDuasFotos());
    await act(async () => botao("Confirmar")!.click());
    await assentar();
    expect(fase()).toBe("concluido");
    expect(toastAviso).toHaveBeenCalledWith("1 gravada, 0 já tinham foto, 1 com erro, 1 fora");
    expect(espiao).toHaveBeenCalledTimes(4);
    const status = Array.from(host!.querySelectorAll("[data-resultado]")).map((e) =>
      e.getAttribute("data-status"),
    );
    expect(status.sort()).toEqual(["erro", "gravada"]);
  });

  it("Recomeçar no resultado volta ao início e relê o catálogo", async () => {
    await montar();
    await escolher(gravaUmaFoto());
    await act(async () => botao("Confirmar")!.click());
    await assentar();
    catalogoMock.mockClear();
    await act(async () => botao("Recomeçar")!.click());
    await assentar();
    expect(fase()).toBe("vazio");
    expect(catalogoMock).toHaveBeenCalledTimes(1);
    expect(host!.querySelector("[data-resultado-fotos]")).toBeNull();
  });

  it("sair da tela no meio da gravação NÃO aborta: as fotos terminam, o cache é atualizado e o aviso aparece", async () => {
    const adiada = adiavel<{ data: string; error: null }>();
    h.rpc.mockImplementation(() => adiada.promessa);
    const espiao = vi.spyOn(qc, "invalidateQueries");
    await montar();
    await escolher(gravaUmaFoto());
    await act(async () => botao("Confirmar")!.click());
    await assentar();
    expect(fase()).toBe("gravando");
    act(() => root!.unmount());
    root = null;
    expect(onOcupado).toHaveBeenLastCalledWith(false); // as abas da página são liberadas ao desmontar
    await act(async () => adiada.resolver({ data: "gravado", error: null }));
    await assentar();
    expect(toastOk).toHaveBeenCalledWith("1 gravada, 0 já tinham foto, 0 com erro, 2 fora");
    expect(espiao).toHaveBeenCalledTimes(4);
  });

  it("trocar de loja durante a gravação: o resultado da loja antiga não aparece na nova, mas o aviso e o cache valem", async () => {
    const adiada = adiavel<{ data: string; error: null }>();
    h.rpc.mockImplementation(() => adiada.promessa);
    const espiao = vi.spyOn(qc, "invalidateQueries");
    await montar();
    await escolher(gravaUmaFoto());
    await act(async () => botao("Confirmar")!.click());
    await assentar();
    h.tenant = "t2";
    render();
    await assentar();
    expect(fase()).toBe("vazio");
    await act(async () => adiada.resolver({ data: "gravado", error: null }));
    await assentar();
    expect(fase()).toBe("vazio");
    expect(host!.querySelector("[data-resultado-fotos]")).toBeNull();
    expect(toastOk).toHaveBeenCalledTimes(1);
    expect(espiao).toHaveBeenCalledTimes(4);
  });
});
