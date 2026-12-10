// @vitest-environment happy-dom
// Importar fotos por cor — arrastar e soltar as fotos (e pastas) na tela: o modo inteiro (`ImportarFotosPorCor`) com a leitura do
// servidor simulada, como em `fotos-cor-importar-fluxo-render.test.ts`. O arrasto é simulado com eventos nativos no `window`
// (o happy-dom não tem `DragEvent` nem `DataTransfer`): `new Event("drop", { cancelable: true })` com a propriedade
// `dataTransfer` definida à mão. As pastas são entradas falsas (`isFile/isDirectory/file()/createReader()`).
//
// Cobre: soltar na fase `vazio` (mesmo efeito do seletor), pasta, limite do lote, texto arrastado (não é cancelado), as outras
// fases e somente leitura (o drop é ignorado, mas o navegador NÃO abre a foto na aba), o feedback visual (overlay) e o limite de inatividade dele (relógio de 1 s, com relógio falso), o descarte
// da leitura de pasta que termina depois de a fase mudar, a loja certa depois da troca de loja e os listeners (um registro só).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";

const h = vi.hoisted(() => ({
  tenant: "t1",
  modules: { produto_acabado: true, produto_importado: false } as Record<string, boolean>,
  readOnly: false,
  rpc: vi.fn(),
  remover: vi.fn(),
  comprimir: vi.fn(),
  subir: vi.fn(),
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
vi.mock("@/components/shared/UnsavedChangesGuard", async () => {
  const { createElement: ce } = await import("react");
  return {
    useUnsavedGuard: () => ({
      requestClose: () => {},
      requestAction: () => {},
      confirm: { open: false },
    }),
    UnsavedChangesGuard: ({ message }: { message?: string }) => ce("span", null, message),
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
  TEXTO_ARRASTE_AQUI,
  TEXTO_LIMITE_LOTE,
  TEXTO_SELECIONAR_FOTOS,
  TEXTO_SOLTE_AQUI,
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
let erroConsole: ReturnType<typeof vi.spyOn>;

// ── dados ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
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

const varianteAzul = (): VarianteServidor => ({
  variante_tecido_id: "vt1",
  produto_variante_id: null,
  cor_id: "c-az",
  cor_apelido_id: null,
  cor_nome: "Azul",
  cor_apelido_nome: null,
  ordem: 1,
  foto_path: null,
});

const arq = (nome: string, tipo = "image/jpeg", bytes = 10) => {
  const f = new File(["x"], nome, { type: tipo });
  Object.defineProperty(f, "size", { value: bytes });
  return f;
};
/** 1 foto vai (OP1497AZ.jpg) + a "outra" do lote (OP1497AZ-P.jpg) + 1 sem SKU (IMG_9.jpg) = 2 de fora. */
const lote = () => [arq("OP1497AZ.jpg"), arq("OP1497AZ-P.jpg"), arq("IMG_9.jpg")];

// ── entradas falsas de pasta (o que `webkitGetAsEntry` devolve) ──────────────────────────────────────────────────────────
type Filho = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (ok: (f: File) => void, erro: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (ok: (l: Filho[]) => void, erro: (e: unknown) => void) => void;
  };
};
const entradaArquivo = (nome: string): Filho => ({
  isFile: true,
  isDirectory: false,
  name: nome,
  file: (ok) => ok(arq(nome)),
});
/** Pasta cujo `readEntries` devolve os filhos de uma vez e depois o lote vazio; `adiar` segura a 1ª leitura até o teste liberar. */
function entradaPasta(nome: string, filhos: Filho[], adiar?: Promise<void>): Filho {
  return {
    isFile: false,
    isDirectory: true,
    name: nome,
    createReader: () => {
      let leu = false;
      return {
        readEntries: (ok) => {
          const entregar = () => {
            ok(leu ? [] : filhos);
            leu = true;
          };
          if (adiar && !leu) void adiar.then(entregar);
          else entregar();
        },
      };
    },
  };
}

// ── eventos de arrasto ───────────────────────────────────────────────────────────────────────────────────────────────────
type Arrasto = { types: string[]; files: File[]; items?: unknown[] };
const comArquivos = (files: File[]): Arrasto => ({ types: ["Files"], files });
const comPasta = (...entradas: Filho[]): Arrasto => ({
  types: ["Files"],
  files: [],
  items: entradas.map((e) => ({ kind: "file", webkitGetAsEntry: () => e, getAsFile: () => null })),
});
const comTexto = (): Arrasto => ({ types: ["text/plain"], files: [] });

type TipoArrasto = "dragenter" | "dragover" | "dragleave" | "drop" | "dragend";
/** Dispara o evento no `window` (onde a tela escuta) e devolve o evento, para ver se foi cancelado. */
async function disparar(tipo: TipoArrasto, arrasto?: Arrasto) {
  const ev = new Event(tipo, { bubbles: true, cancelable: true });
  if (arrasto) Object.defineProperty(ev, "dataTransfer", { value: arrasto });
  await act(async () => {
    window.dispatchEvent(ev);
  });
  return ev;
}

// ── montagem ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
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

async function montar() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  render();
  await assentar();
  return host;
}

async function assentar(vezes = 12) {
  for (let i = 0; i < vezes; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

function desmontar() {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
}

beforeEach(() => {
  // Silencia o único console.error esperado (o da fase `erro`, "leitura do catálogo falhou", de propósito) e deixa os testes do relógio conferirem que nada mais é registrado.
  erroConsole = vi.spyOn(console, "error").mockImplementation(() => {});
  h.tenant = "t1";
  h.readOnly = false;
  h.modules = { produto_acabado: true, produto_importado: false };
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
  Object.assign(URL, {
    createObjectURL: (f: File) => `blob:fake/${f.name}`,
    revokeObjectURL: vi.fn(),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  erroConsole.mockRestore();
  desmontar();
});

const texto = () => (host?.textContent ?? "").replace(/\s+/g, " ").trim();
const fase = () => host!.querySelector("[data-fase]")?.getAttribute("data-fase");
const botao = (rotulo: string) =>
  Array.from(host!.querySelectorAll<HTMLButtonElement>("button")).find(
    (b) => (b.textContent ?? "").trim() === rotulo,
  );
const entrada = () => host!.querySelector<HTMLInputElement>('input[type="file"]');
const linha = (id: string) => host!.querySelector<HTMLElement>(`[data-linha-a-gravar="${id}"]`);
const sobreposicao = () => host!.querySelector<HTMLElement>("[data-solte-aqui]");

/** Escolhe os arquivos pelo seletor (o caminho de sempre), para comparar com o drop e para chegar a outras fases. */
async function escolher(arquivos: File[]) {
  const input = entrada()!;
  Object.defineProperty(input, "files", { value: arquivos, configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await assentar();
}

/** Promessa que o teste resolve na hora que quiser. */
function adiavel<T = void>() {
  let resolver!: (v: T) => void;
  const promessa = new Promise<T>((r) => (resolver = r));
  return { promessa, resolver };
}

// ── testes ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("soltar na fase vazio — recebe como o seletor", () => {
  it("soltar as fotos na tela confere e abre a prévia, e o drop é cancelado (o navegador não abre a foto)", async () => {
    await montar();
    catalogoMock.mockClear();
    const drop = await disparar("drop", comArquivos(lote()));
    await assentar();
    expect(drop.defaultPrevented).toBe(true);
    expect(catalogoMock).toHaveBeenCalledTimes(1); // nunca confere com catálogo velho
    expect(estadoMock).toHaveBeenCalledTimes(1);
    expect(estadoMock.mock.calls[0][1]).toEqual(["m1"]); // IMG_9.jpg não casou: só o produto m1
    expect(fase()).toBe("previa");
    expect(linha("0")).not.toBeNull();
    expect(texto()).toContain("1 vai receber foto");
    expect(texto()).toContain("2 ficam de fora");
  });

  it("com arquivos, em vazio e fora do somente leitura: dragenter, dragover e drop são cancelados (sem cancelar o dragover o navegador nem deixa soltar)", async () => {
    await montar();
    const entrou = await disparar("dragenter", comArquivos(lote()));
    const passou = await disparar("dragover", comArquivos(lote()));
    const soltou = await disparar("drop", comArquivos([]));
    expect(entrou.defaultPrevented).toBe(true);
    expect(passou.defaultPrevented).toBe(true); // o dragover também é cancelado na fase que ACEITA o drop (não só nas que ignoram)
    expect(soltou.defaultPrevented).toBe(true);
    // e o contraponto: o mesmo dragover sem "Files" (texto, link) NÃO é cancelado, na mesma fase
    const dePasso = await disparar("dragover", comTexto());
    expect(dePasso.defaultPrevented).toBe(false);
  });

  it("o resultado é o MESMO de escolher as fotos pelo seletor", async () => {
    await montar();
    await escolher(lote());
    const doSeletor = texto();
    expect(fase()).toBe("previa");
    desmontar();

    await montar();
    await disparar("drop", comArquivos(lote()));
    await assentar();
    expect(fase()).toBe("previa");
    expect(texto()).toBe(doSeletor);
  });

  it("soltar uma PASTA (com subpasta e lixo de sistema): recebe só os arquivos de dentro", async () => {
    const pasta = entradaPasta("fotos", [
      entradaArquivo("OP1497AZ.jpg"),
      entradaArquivo(".DS_Store"),
      entradaPasta("colecao", [entradaArquivo("OP1497AZ-P.jpg"), entradaArquivo("IMG_9.jpg")]),
      entradaArquivo("Thumbs.db"),
    ]);
    await montar();
    await disparar("drop", comPasta(pasta));
    await assentar();
    expect(fase()).toBe("previa");
    expect(texto()).toContain("1 vai receber foto");
    expect(texto()).toContain("2 ficam de fora"); // o lixo nem entra no lote
    expect(texto()).not.toContain(".DS_Store");
    expect(texto()).not.toContain("Thumbs.db");
  });

  it("mais de 500 arquivos: UM toast de limite e nada é aceito (segue em vazio, nada é conferido)", async () => {
    await montar();
    catalogoMock.mockClear();
    const muitos = Array.from({ length: LIMITES.maxArquivos + 1 }, (_, i) => arq(`f${i}.jpg`));
    await disparar("drop", comArquivos(muitos));
    await assentar();
    expect(toastErro).toHaveBeenCalledTimes(1);
    expect(toastErro).toHaveBeenCalledWith(TEXTO_LIMITE_LOTE);
    expect(fase()).toBe("vazio");
    expect(catalogoMock).not.toHaveBeenCalled();
    expect(estadoMock).not.toHaveBeenCalled();
  });

  it("pasta com mais de 500 arquivos: UM toast de limite e nada é aceito", async () => {
    const filhos = Array.from({ length: LIMITES.maxArquivos + 5 }, (_, i) =>
      entradaArquivo(`f${i}.jpg`),
    );
    await montar();
    catalogoMock.mockClear();
    await disparar("drop", comPasta(entradaPasta("enorme", filhos)));
    await assentar();
    expect(toastErro).toHaveBeenCalledTimes(1);
    expect(toastErro).toHaveBeenCalledWith(TEXTO_LIMITE_LOTE);
    expect(fase()).toBe("vazio");
    expect(catalogoMock).not.toHaveBeenCalled();
  });

  it("exatamente 500 arquivos é aceito (o limite é 'mais de 500')", async () => {
    await montar();
    catalogoMock.mockClear();
    const quinhentos = Array.from({ length: LIMITES.maxArquivos }, (_, i) => arq(`f${i}.jpg`));
    await disparar("drop", comArquivos(quinhentos));
    await assentar();
    expect(toastErro).not.toHaveBeenCalled();
    expect(fase()).toBe("previa");
  });

  it("pasta só com lixo (nada sobrou): não faz nada, sem toast", async () => {
    await montar();
    catalogoMock.mockClear();
    await disparar("drop", comPasta(entradaPasta("lixo", [entradaArquivo(".DS_Store")])));
    await assentar();
    expect(fase()).toBe("vazio");
    expect(toastErro).not.toHaveBeenCalled();
    expect(catalogoMock).not.toHaveBeenCalled();
  });

  it("soltar na tela usa a loja ATIVA agora (não a do primeiro render): troca de loja e solta", async () => {
    await montar();
    h.tenant = "t2";
    render();
    await assentar();
    catalogoMock.mockClear();
    await disparar("drop", comArquivos(lote()));
    await assentar();
    expect(catalogoMock).toHaveBeenCalledTimes(1);
    expect(catalogoMock.mock.calls[0][1]).toMatchObject({ tenantId: "t2" });
  });
});

describe("arrasto que não é de arquivos (texto, link da página)", () => {
  it("não faz nada e NÃO é cancelado (dragenter, dragover e drop); sem sobreposição", async () => {
    await montar();
    catalogoMock.mockClear();
    const entrou = await disparar("dragenter", comTexto());
    expect(sobreposicao()).toBeNull();
    const passou = await disparar("dragover", comTexto());
    const soltou = await disparar("drop", comTexto());
    await assentar();
    expect(entrou.defaultPrevented).toBe(false);
    expect(passou.defaultPrevented).toBe(false);
    expect(soltou.defaultPrevented).toBe(false);
    expect(fase()).toBe("vazio");
    expect(catalogoMock).not.toHaveBeenCalled();
    expect(toastErro).not.toHaveBeenCalled();
  });

  it("evento sem dataTransfer (disparo de outra parte da página) é ignorado sem erro", async () => {
    await montar();
    const ev = await disparar("drop");
    expect(ev.defaultPrevented).toBe(false);
    expect(fase()).toBe("vazio");
  });
});

describe("outras fases e somente leitura — o drop é ignorado, mas a foto não abre na aba", () => {
  /** Leva a tela até a fase pedida e devolve o que há para soltar nela. */
  const FASES: [string, () => Promise<void>][] = [
    ["previa", async () => escolher(lote())],
    [
      "conferindo",
      async () => {
        estadoMock.mockImplementation(() => new Promise(() => {}));
        await escolher(lote());
      },
    ],
    [
      "gravando",
      async () => {
        const adiada = adiavel<{ data: string; error: null }>();
        h.rpc.mockImplementation(() => adiada.promessa);
        await escolher(lote());
        await act(async () => botao("Confirmar")!.click());
        await assentar();
      },
    ],
    [
      "concluido",
      async () => {
        await escolher(lote());
        await act(async () => botao("Confirmar")!.click());
        await assentar();
      },
    ],
    [
      "bloqueado",
      async () => {
        catalogoMock.mockResolvedValue(dados({ skuConfig: null }));
      },
    ],
    [
      "erro",
      async () => {
        catalogoMock.mockRejectedValueOnce(new Error("boom"));
      },
    ],
  ];

  it.each(FASES)(
    "fase %s: dragover e drop cancelados, nada muda, sem sobreposição",
    async (nome, preparar) => {
      // `bloqueado` e `erro` nascem da leitura do catálogo ao montar; as demais, depois de escolher as fotos
      const nasceNoMontar = nome === "bloqueado" || nome === "erro";
      if (nasceNoMontar) await preparar();
      await montar();
      if (!nasceNoMontar) await preparar();
      expect(fase()).toBe(nome);

      const antes = {
        texto: texto(),
        catalogo: catalogoMock.mock.calls.length,
        estado: estadoMock.mock.calls.length,
        rpc: h.rpc.mock.calls.length,
      };
      const entrou = await disparar("dragenter", comArquivos(lote()));
      expect(sobreposicao()).toBeNull();
      const passou = await disparar("dragover", comArquivos(lote()));
      const soltou = await disparar("drop", comArquivos([arq("OP1497PT.jpg"), arq("OUTRA.jpg")]));
      await assentar();

      expect(entrou.defaultPrevented).toBe(true);
      expect(passou.defaultPrevented).toBe(true);
      expect(soltou.defaultPrevented).toBe(true);
      expect(fase()).toBe(nome);
      expect(texto()).toBe(antes.texto);
      expect(catalogoMock.mock.calls.length).toBe(antes.catalogo);
      expect(estadoMock.mock.calls.length).toBe(antes.estado);
      expect(h.rpc.mock.calls.length).toBe(antes.rpc);
      expect(toastErro).not.toHaveBeenCalled(); // sem toast novo nessas fases
    },
  );

  it("somente leitura: nada é recebido e nem a sobreposição aparece, mas dragover e drop são cancelados", async () => {
    h.readOnly = true;
    await montar();
    catalogoMock.mockClear();
    await disparar("dragenter", comArquivos(lote()));
    expect(sobreposicao()).toBeNull();
    const passou = await disparar("dragover", comArquivos(lote()));
    const soltou = await disparar("drop", comArquivos(lote()));
    await assentar();
    expect(passou.defaultPrevented).toBe(true);
    expect(soltou.defaultPrevented).toBe(true);
    expect(fase()).toBe("vazio");
    expect(catalogoMock).not.toHaveBeenCalled();
    expect(toastErro).not.toHaveBeenCalled();
  });

  it("somente leitura: soltar mais de 500 também não gera toast", async () => {
    h.readOnly = true;
    await montar();
    const muitos = Array.from({ length: LIMITES.maxArquivos + 1 }, (_, i) => arq(`f${i}.jpg`));
    await disparar("drop", comArquivos(muitos));
    await assentar();
    expect(toastErro).not.toHaveBeenCalled();
  });
});

describe("feedback visual — sobreposição 'Solte as fotos aqui'", () => {
  it("aparece quando um arquivo entra na janela (fase vazio) e some quando sai", async () => {
    await montar();
    expect(sobreposicao()).toBeNull();
    await disparar("dragenter", comArquivos(lote()));
    expect(sobreposicao()).not.toBeNull();
    expect(sobreposicao()!.textContent).toContain(TEXTO_SOLTE_AQUI);
    await disparar("dragleave", comArquivos(lote()));
    expect(sobreposicao()).toBeNull();
  });

  it("não atrapalha o arrasto: sem eventos de ponteiro, tracejada e só com classes do sistema", async () => {
    await montar();
    await disparar("dragenter", comArquivos(lote()));
    const classes = sobreposicao()!.className;
    expect(classes).toContain("pointer-events-none");
    expect(classes).toContain("border-dashed");
    expect(classes).not.toMatch(/#[0-9a-fA-F]{3,6}|\[.*\]|rgb|hsl|oklch/); // nada de cor solta
  });

  it("não pisca ao passar por elementos filhos: entra 2x e sai 1x continua aparecendo; só some quando zera", async () => {
    await montar();
    await disparar("dragenter", comArquivos(lote()));
    await disparar("dragenter", comArquivos(lote()));
    await disparar("dragleave", comArquivos(lote()));
    expect(sobreposicao()).not.toBeNull();
    await disparar("dragleave", comArquivos(lote()));
    expect(sobreposicao()).toBeNull();
  });

  it("dragleave a mais (contador nunca fica negativo): o próximo dragenter volta a mostrar", async () => {
    await montar();
    await disparar("dragleave", comArquivos(lote()));
    await disparar("dragleave", comArquivos(lote()));
    await disparar("dragenter", comArquivos(lote()));
    expect(sobreposicao()).not.toBeNull();
  });

  it("some ao soltar e some no dragend", async () => {
    await montar();
    await disparar("dragenter", comArquivos(lote()));
    expect(sobreposicao()).not.toBeNull();
    await disparar("drop", comArquivos([]));
    expect(sobreposicao()).toBeNull();

    await disparar("dragenter", comArquivos(lote()));
    expect(sobreposicao()).not.toBeNull();
    await disparar("dragend");
    expect(sobreposicao()).toBeNull();
  });

  it("some quando a fase muda (e o contador zera)", async () => {
    await montar();
    await disparar("dragenter", comArquivos(lote()));
    expect(sobreposicao()).not.toBeNull();
    await escolher(lote()); // vazio → conferindo → prévia
    expect(fase()).toBe("previa");
    expect(sobreposicao()).toBeNull();
    // de volta ao início: o contador começou do zero, então 1 entrada mostra e 1 saída esconde
    await act(async () => botao("Recomeçar")!.click());
    await assentar();
    expect(fase()).toBe("vazio");
    expect(sobreposicao()).toBeNull(); // o arrasto de antes não "volta" junto com a fase
    await disparar("dragenter", comArquivos(lote()));
    expect(sobreposicao()).not.toBeNull();
    await disparar("dragleave", comArquivos(lote()));
    expect(sobreposicao()).toBeNull();
  });
});

describe("sobreposição nunca fica presa — limite de inatividade (~1 s sem dragover)", () => {
  // O `dragend` não dispara quando o arrasto nasce no Finder/Explorer, e um nó removido com o mouse em cima pode engolir o
  // `dragleave`: sem este limite a sobreposição ficaria ligada para sempre. Enquanto ela aparece, cada `dragover` com arquivos
  // (o navegador manda um a cada poucas centenas de ms) rearma um relógio de 1000 ms; se ele dispara, zera a contagem e esconde.
  const LIMITE_MS = 1000;

  // `montar()` e `assentar()` esperam um setTimeout REAL: o relógio falso só entra DEPOIS de montar, e só para
  // setTimeout/clearTimeout (o resto do React/act segue real). Daqui em diante não se usa `assentar()`.
  async function montarComRelogioFalso() {
    await montar();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  }
  /** Avança o relógio falso dentro de `act` (o relógio que dispara muda estado da tela). */
  const avancar = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("fica enquanto os dragover continuam chegando (600 ms entre eles, mais de 2 s no total) e some ~1 s depois do ÚLTIMO", async () => {
    await montarComRelogioFalso();
    await disparar("dragenter", comArquivos(lote()));
    expect(sobreposicao()).not.toBeNull();
    for (let i = 0; i < 4; i++) {
      await avancar(600);
      expect(sobreposicao()).not.toBeNull(); // 600 ms desde o último evento: ainda vale
      await disparar("dragover", comArquivos(lote())); // rearma
    }
    // 4 x 600 = 2400 ms desde o dragenter, e ela continua; agora o último dragover foi há 0 ms
    await avancar(LIMITE_MS - 1);
    expect(sobreposicao()).not.toBeNull();
    await avancar(1);
    expect(sobreposicao()).toBeNull();
    expect(erroConsole).not.toHaveBeenCalled();
  });

  it("dragenter sem nenhum dragover depois também não prende: some em 1 s", async () => {
    await montarComRelogioFalso();
    await disparar("dragenter", comArquivos(lote()));
    await avancar(LIMITE_MS - 1);
    expect(sobreposicao()).not.toBeNull();
    await avancar(1);
    expect(sobreposicao()).toBeNull();
  });

  it("o limite ZERA a contagem: depois dele, um novo dragenter + dragleave esconde na hora (não sobra entrada antiga)", async () => {
    await montarComRelogioFalso();
    await disparar("dragenter", comArquivos(lote()));
    await avancar(LIMITE_MS);
    expect(sobreposicao()).toBeNull();
    await disparar("dragenter", comArquivos(lote()));
    expect(sobreposicao()).not.toBeNull();
    await disparar("dragleave", comArquivos(lote()));
    expect(sobreposicao()).toBeNull();
    // e o novo arrasto também tem o seu limite
    await disparar("dragenter", comArquivos(lote()));
    await avancar(LIMITE_MS);
    expect(sobreposicao()).toBeNull();
  });

  it("dragover SEM arquivos (texto, link) não rearma o relógio", async () => {
    await montarComRelogioFalso();
    await disparar("dragenter", comArquivos(lote()));
    await avancar(600);
    await disparar("dragover", comTexto());
    await avancar(LIMITE_MS - 600);
    expect(sobreposicao()).toBeNull(); // 1000 ms desde o dragenter: o dragover de texto não contou
  });

  it("sem sobreposição visível o dragover não cria relógio nenhum", async () => {
    await montarComRelogioFalso();
    const base = vi.getTimerCount();
    await disparar("dragover", comArquivos(lote())); // nenhum dragenter antes
    expect(vi.getTimerCount()).toBe(base);
    expect(sobreposicao()).toBeNull();
  });

  it("rearmar não acumula relógios: vários dragover seguidos deixam UM só pendente", async () => {
    await montarComRelogioFalso();
    const base = vi.getTimerCount();
    await disparar("dragenter", comArquivos(lote()));
    for (let i = 0; i < 5; i++) await disparar("dragover", comArquivos(lote()));
    expect(vi.getTimerCount()).toBe(base + 1);
  });

  it("o relógio é cancelado ao soltar (e a sobreposição some na hora), no dragend e quando o dragleave zera a contagem", async () => {
    await montarComRelogioFalso();
    const base = vi.getTimerCount();

    await disparar("dragenter", comArquivos(lote()));
    await disparar("dragover", comArquivos(lote()));
    expect(vi.getTimerCount()).toBe(base + 1);
    await disparar("drop", comArquivos([]));
    expect(sobreposicao()).toBeNull();
    expect(vi.getTimerCount()).toBe(base);

    await disparar("dragenter", comArquivos(lote()));
    expect(vi.getTimerCount()).toBe(base + 1);
    await disparar("dragend");
    expect(sobreposicao()).toBeNull();
    expect(vi.getTimerCount()).toBe(base);

    await disparar("dragenter", comArquivos(lote()));
    expect(vi.getTimerCount()).toBe(base + 1);
    await disparar("dragleave", comArquivos(lote()));
    expect(sobreposicao()).toBeNull();
    expect(vi.getTimerCount()).toBe(base);
  });

  it("o relógio é cancelado quando a fase ou o somente leitura muda", async () => {
    await montarComRelogioFalso();
    const base = vi.getTimerCount();
    await disparar("dragenter", comArquivos(lote()));
    await disparar("dragover", comArquivos(lote()));
    expect(vi.getTimerCount()).toBe(base + 1);
    h.readOnly = true;
    render(); // `render()` já roda dentro de act
    expect(sobreposicao()).toBeNull();
    expect(vi.getTimerCount()).toBe(base);
  });

  it("ao desmontar o relógio é cancelado: nada dispara depois, sem estado novo nem aviso", async () => {
    await montarComRelogioFalso();
    const base = vi.getTimerCount();
    await disparar("dragenter", comArquivos(lote()));
    await disparar("dragover", comArquivos(lote()));
    expect(vi.getTimerCount()).toBe(base + 1);
    desmontar();
    expect(vi.getTimerCount()).toBe(base);
    await avancar(5 * LIMITE_MS);
    expect(erroConsole).not.toHaveBeenCalled();
  });
});

describe("dica na fase vazio", () => {
  it("mostra 'ou arraste as fotos (ou uma pasta) para esta tela' junto do botão, que continua existindo", async () => {
    await montar();
    expect(texto()).toContain("ou arraste as fotos (ou uma pasta) para esta tela");
    expect(texto()).toContain(TEXTO_ARRASTE_AQUI);
    expect(botao(TEXTO_SELECIONAR_FOTOS)).toBeDefined();
    expect(botao(TEXTO_SELECIONAR_FOTOS)!.disabled).toBe(false);
    expect(TEXTO_SOLTE_AQUI).toBe("Solte as fotos aqui");
  });

  it("em somente leitura a dica some (o drop é ignorado) e o botão fica desabilitado", async () => {
    h.readOnly = true;
    await montar();
    expect(texto()).not.toContain(TEXTO_ARRASTE_AQUI);
    expect(botao(TEXTO_SELECIONAR_FOTOS)!.disabled).toBe(true);
  });

  it("fora da fase vazio a dica não aparece", async () => {
    await montar();
    await escolher(lote());
    expect(texto()).not.toContain(TEXTO_ARRASTE_AQUI);
  });
});

describe("leitura de pasta que termina depois de a fase mudar", () => {
  it("descarta o resultado: a prévia do seletor continua intacta", async () => {
    const adiada = adiavel();
    const pasta = entradaPasta("lenta", [entradaArquivo("OP1497AZ.jpg")], adiada.promessa);
    await montar();
    await disparar("drop", comPasta(pasta)); // a leitura da pasta fica pendente
    await assentar();
    expect(fase()).toBe("vazio");

    await escolher(lote()); // enquanto isso, a pessoa escolhe outras fotos pelo seletor
    expect(fase()).toBe("previa");
    const catalogoAntes = catalogoMock.mock.calls.length;
    const estadoAntes = estadoMock.mock.calls.length;
    const textoAntes = texto();

    adiada.resolver(); // a pasta termina de ser lida
    await assentar();
    expect(fase()).toBe("previa");
    expect(catalogoMock.mock.calls.length).toBe(catalogoAntes);
    expect(estadoMock.mock.calls.length).toBe(estadoAntes);
    expect(texto()).toBe(textoAntes);
  });

  it("dois arrastos seguidos: vale o ÚLTIMO (o 1º, mesmo terminando antes, é descartado)", async () => {
    const primeiro = adiavel();
    const segundo = adiavel();
    const pastaA = entradaPasta("a", [entradaArquivo("OP1497AZ.jpg")], primeiro.promessa);
    const pastaB = entradaPasta(
      "b",
      [entradaArquivo("OP1497AZ-P.jpg"), entradaArquivo("IMG_9.jpg")],
      segundo.promessa,
    );
    await montar();
    catalogoMock.mockClear();
    await disparar("drop", comPasta(pastaA));
    await disparar("drop", comPasta(pastaB));
    primeiro.resolver();
    await assentar();
    expect(fase()).toBe("vazio"); // o 1º terminou, mas já não é o último arrasto
    expect(catalogoMock).not.toHaveBeenCalled();

    segundo.resolver();
    await assentar();
    expect(fase()).toBe("previa");
    expect(texto()).toContain("1 vai receber foto"); // OP1497AZ-P.jpg (o do arrasto B)
    expect(texto()).toContain("1 fica de fora"); // IMG_9.jpg
  });

  it("pasta lida DEPOIS de desmontar a tela: nada é conferido", async () => {
    const adiada = adiavel();
    const pasta = entradaPasta("lenta", [entradaArquivo("OP1497AZ.jpg")], adiada.promessa);
    await montar();
    catalogoMock.mockClear();
    await disparar("drop", comPasta(pasta));
    desmontar();
    adiada.resolver();
    await assentar();
    expect(catalogoMock).not.toHaveBeenCalled();
  });
});

describe("listeners no window", () => {
  const EVENTOS = ["dragenter", "dragover", "dragleave", "drop", "dragend"];
  const registros = (espiao: ReturnType<typeof vi.spyOn>, tipo: string) =>
    espiao.mock.calls.filter((c: unknown[]) => c[0] === tipo);

  it("registra UMA vez cada (não a cada render) e remove todos ao desmontar", async () => {
    const adicionar = vi.spyOn(window, "addEventListener");
    const remover = vi.spyOn(window, "removeEventListener");
    await montar();
    await escolher(lote()); // vários renders e trocas de fase
    h.tenant = "t2";
    render();
    await assentar();
    for (const tipo of EVENTOS) expect(registros(adicionar, tipo)).toHaveLength(1);

    desmontar();
    for (const tipo of EVENTOS) {
      const registrado = registros(adicionar, tipo)[0][1];
      expect(registros(remover, tipo).map((c: unknown[]) => c[1])).toContain(registrado);
    }
  });

  it("depois de desmontar, soltar arquivos não é mais cancelado nem recebido", async () => {
    await montar();
    desmontar();
    catalogoMock.mockClear();
    const ev = await disparar("drop", comArquivos(lote()));
    await assentar();
    expect(ev.defaultPrevented).toBe(false);
    expect(catalogoMock).not.toHaveBeenCalled();
  });
});
