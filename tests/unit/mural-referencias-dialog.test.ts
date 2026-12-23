// @vitest-environment happy-dom
// Mural — Task 12B: a JANELA das fotos de referência de um painel (`MuralReferenciasDialog`), desenhada de verdade (react-dom/client + happy-dom). Só o servidor é trocado por espiões: `supabase.rpc` (a RPC `mural_salvar_referencias`),
// `supabase.storage` (apagar do bucket), `uploadToBucket` (subir) e `comprimirImagem` (o happy-dom não tem canvas); o `useMuralAcoes` é o REAL (a ordem "sobe → RPC → apaga" mora nele).
// ⚠️ É `.test.ts` (não `.tsx`) e usa `createElement`: o `vitest.config.ts` só coleta `tests/**/*.test.ts` e o projeto NÃO tem `@testing-library`. O arrasto do dnd-kit NÃO é simulado (o happy-dom não tem layout): a ordem
// por arrasto está coberta em `mural-referencias-ordem.test.ts` (`moverReferencia`); aqui se confere que a alça existe só para quem edita.
// O happy-dom NÃO propaga `fieldset[disabled]` para `.disabled`: o helper `travado` aplica a regra do navegador (molde: `mural-peca-sheet-leitor.test.ts`).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TEXTO_MURAL_REFERENCIAS_CONFLITO } from "@/lib/erro-mensagem";
import { INSTRUCOES_DAS_FOTOS } from "@/lib/mural/referencias-acessibilidade";
import type { MuralArranjoReferencias, MuralReferencia } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const m = vi.hoisted(() => ({
  /** Tudo o que tocou o servidor, na ordem em que tocou ("upload", "rpc", "remove"). */
  ordem: [] as string[],
  rpc: vi.fn(),
  remove: vi.fn(),
  upload: vi.fn(),
  comprimir: vi.fn(),
  assinadas: [] as Array<[string | null | undefined, string | undefined]>,
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
  /** Quem olha (Task 11): `null` = edita tudo; um conjunto = as ÚNICAS chaves que edita (a opção Fotos de referência do Mural + a BASE: editar o Planejamento ou o Desenvolvimento). */
  perm: { concede: null as Set<string> | null },
}));

vi.mock("sonner", () => ({ toast: m.toast }));
// o guarda de "alterações não salvas" usa `useBlocker` (roteador): aqui não há roteador, e em modal o guarda age só no fechar
vi.mock("@tanstack/react-router", async (orig) => ({ ...(await orig<typeof import("@tanstack/react-router")>()), useBlocker: () => ({ status: "idle" }) }));
vi.mock("@/hooks/useSignedUrl", () => ({
  useSignedUrl: (path: string | null | undefined, bucket?: string) => {
    m.assinadas.push([path, bucket]);
    return path ? `https://assinada/${bucket}/${path}` : null;
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, canView: () => true, canEdit: (chave: string) => m.perm.concede === null || m.perm.concede.has(chave), session: null, loading: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc, storage: { from: () => ({ remove: m.remove }) } } }));
vi.mock("@/lib/storage-tenant", async (orig) => ({ ...(await orig<typeof import("@/lib/storage-tenant")>()), uploadToBucket: m.upload }));
// o happy-dom não tem canvas: a "redução" vira um arquivo WebP com o mesmo conteúdo
vi.mock("@/lib/comprimir-imagem", async (orig) => ({
  ...(await orig<typeof import("@/lib/comprimir-imagem")>()),
  comprimirImagem: (f: File) => m.comprimir(f),
}));
const comoWebp = async (f: File) => new File([f], `${f.name.replace(/\.[^.]+$/, "")}.webp`, { type: "image/webp" });

// `IntersectionObserver` falso: marca tudo como perto na hora (o do happy-dom nunca dispara).
class IOFalso {
  cb: (e: unknown[]) => void;
  constructor(cb: (e: unknown[]) => void) { this.cb = cb; }
  observe(el: Element) { this.cb([{ target: el, isIntersecting: true }]); }
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}

const { MuralReferenciasDialog } = await import("@/components/mural/MuralReferenciasDialog");
const { MuralFotosLigadasContext, MuralRaizContext } = await import("@/components/mural/MuralFoto");
const { ReadOnlyScope } = await import("@/components/RequirePermission");
const { AVISO_FALTA_BASE, CHAVE_REFERENCIAS } = await import("@/lib/mural/permissoes");

// ───────────────────────── fixtures ─────────────────────────
const C1 = "loja/c1.jpg", C2 = "loja/c2.jpg", M1 = "loja/mural/col-1/u1.webp";
const SUBIDA: MuralReferencia = { id: "r1", colecaoId: "col-1", subcolecaoId: "sub-1", path: M1, enviadoPorNome: "Maria", criadoEm: "2027-01-01T10:00:00+00:00" };
const arranjo = (rev: number, ordem: string[], escondidas: string[] = []): MuralArranjoReferencias => ({ colecaoId: "col-1", subcolecaoId: "sub-1", ordem, escondidas, rev });
const onFechar = vi.fn();
/** Os dados de um painel de coleção cadastrada: 2 fotos de card (REF 1234 e 1235) e 1 subida por Maria, na ordem gravada (rev 3). Arrays NOVOS a cada chamada, como o quadro os passa. */
const props = (over: Record<string, unknown> = {}) => ({
  titulo: "Fotos de referência — Fall 1", colecaoId: "col-1", subcolecaoId: "sub-1", editavel: true,
  doCard: [{ path: C1, ref: "1234" }, { path: C2, ref: "1235" }], doMural: [{ ...SUBIDA }], arranjo: arranjo(3, [C1, C2, M1]), onFechar, ...over,
});

// ───────────────────────── harness ─────────────────────────
let root: Root | null = null;
let container: HTMLElement | null = null;
let qc: QueryClient;
/** `leitor` = quem NÃO tem a opção Fotos de referência, com a página inteira em "somente leitura" (o `fieldset disabled` que o `Dialog` herda); `quem` = as únicas chaves que a pessoa edita e `travada` = a trava da página (sobrepõem o `leitor`). */
const janela = (p: Record<string, unknown>, leitor = false, quem?: { chaves: string[]; travada?: boolean }) => {
  m.perm.concede = quem ? new Set(quem.chaves) : leitor ? new Set<string>() : null;
  return createElement(ReadOnlyScope, { value: quem ? quem.travada ?? false : leitor }, createElement(MuralReferenciasDialog, p as never));
};
const desenhar = (el: ReactElement) => act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, el)); });
function montar(el: ReactElement) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  desenhar(el);
}
const esperar = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const clicar = (el: HTMLElement | null) => { expect(el).not.toBeNull(); act(() => { el!.click(); }); };
const clicarEEsperar = async (el: HTMLElement | null) => { expect(el).not.toBeNull(); await act(async () => { el!.click(); }); await esperar(); };

const dialogo = () => document.querySelector<HTMLElement>("[data-mural-referencias-dialog]");
const alerta = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const todasAsCelulas = () => Array.from(dialogo()!.querySelectorAll<HTMLElement>("[data-mural-ref-celula]"));
/** As chaves das fotos da GRADE principal (as das seções "Escondidas" e "A excluir" têm prefixo). */
const grade = () => todasAsCelulas().map((c) => c.dataset.muralRefCelula!).filter((k) => !k.startsWith("escondida:") && !k.startsWith("excluir:"));
const secao = (nome: string) => dialogo()!.querySelector<HTMLElement>(`section[aria-label="${nome}"]`);
const porTexto = (seletor: string, texto: string) => Array.from(dialogo()!.querySelectorAll<HTMLElement>(seletor)).find((e) => (e.textContent ?? "").trim() === texto) ?? null;
const porRotulo = (inicio: string) => Array.from(dialogo()!.querySelectorAll<HTMLElement>("button")).find((e) => (e.getAttribute("aria-label") ?? "").startsWith(inicio)) ?? null;
const salvar = () => porTexto("button", "Salvar");
const voltar = () => porTexto("button, [role=\"button\"]", "Voltar");
const travado = (el: Element) => /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && ((el as HTMLButtonElement).disabled === true || el.closest("fieldset[disabled]") !== null);
const nomeDe = (el: Element) => el.getAttribute("aria-label") ?? (el.textContent ?? "").trim();
const habilitados = (): string[] => [
  ...Array.from(dialogo()!.querySelectorAll("button, input, select, textarea")).filter((e) => !travado(e)),
  ...Array.from(dialogo()!.querySelectorAll('[role="button"]:not([aria-disabled="true"])')),
].map(nomeDe);
const arquivo = (nome: string, tipo = "image/png") => new File([new Uint8Array(10)], nome, { type: tipo });
/** Escolhe arquivos como o seletor do navegador faz (o `files` do happy-dom não se preenche à mão). */
function escolher(...arquivos: File[]) {
  const entrada = dialogo()!.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(entrada, "files", { value: arquivos, configurable: true });
  act(() => { entrada.dispatchEvent(new Event("change", { bubbles: true })); });
}
const seguirComOs = (nomes: string[]) => nomes.map((n) => `loja/mural/col-1/${n}`);

let previas = 0;
const criadas: string[] = [];
const revogadas: string[] = [];
const urlOriginal = { criar: URL.createObjectURL, revogar: URL.revokeObjectURL };

beforeEach(() => {
  (globalThis as any).IntersectionObserver = IOFalso;
  m.ordem.length = 0; m.assinadas.length = 0; criadas.length = 0; revogadas.length = 0; previas = 0;
  m.perm.concede = null;
  for (const f of [m.rpc, m.remove, m.upload, m.comprimir, onFechar, ...Object.values(m.toast)]) f.mockReset();
  m.comprimir.mockImplementation(comoWebp);
  let n = 0;
  m.upload.mockImplementation(async (_bucket: string, prefixo: string, file: File) => { m.ordem.push("upload"); return `loja/${prefixo}/u${++n}-${file.name}`; });
  m.rpc.mockImplementation(async () => { m.ordem.push("rpc"); return { data: { rev: 4, removidos: [], adicionados: [] }, error: null }; });
  m.remove.mockImplementation(async () => { m.ordem.push("remove"); return { error: null }; });
  URL.createObjectURL = ((_: Blob) => { const u = `blob:previa-${++previas}`; criadas.push(u); return u; }) as typeof URL.createObjectURL;
  URL.revokeObjectURL = ((u: string) => { revogadas.push(u); }) as typeof URL.revokeObjectURL;
});
afterEach(() => {
  act(() => { root?.unmount(); });
  container?.remove();
  root = null; container = null;
  document.body.innerHTML = "";
  URL.createObjectURL = urlOriginal.criar; URL.revokeObjectURL = urlOriginal.revogar;
});

describe("a janela de quem edita", () => {
  it("mostra o título, as fotos na ordem gravada (cada uma dizendo de onde veio), a alça, os botões certos de cada origem e o Salvar desligado", () => {
    montar(janela(props()));
    expect(dialogo()!.textContent).toContain("Fotos de referência — Fall 1");
    expect(grade()).toEqual([C1, C2, M1]);
    expect(todasAsCelulas().map((c) => c.title)).toEqual(["do card REF 1234", "do card REF 1235", "subida por Maria"]);
    expect(dialogo()!.querySelectorAll('[aria-roledescription="sortable"]')).toHaveLength(3);
    // foto de card só se ESCONDE (o card continua com ela); foto subida só se EXCLUI
    expect(Array.from(dialogo()!.querySelectorAll("button")).map((b) => b.getAttribute("aria-label")).filter(Boolean)).toEqual(expect.arrayContaining([
      "Esconder do Mural a foto do card REF 1234", "Esconder do Mural a foto do card REF 1235", "Excluir a foto subida por Maria",
    ]));
    expect(dialogo()!.querySelectorAll("button[aria-label^='Esconder do Mural']")).toHaveLength(2);
    expect(dialogo()!.querySelectorAll("button[aria-label^='Excluir a foto']")).toHaveLength(1);
    expect(dialogo()!.querySelector('input[type="file"]')).not.toBeNull();
    expect(secao("Fotos escondidas")).toBeNull();
    expect(secao("Fotos a excluir")).toBeNull();
    expect(salvar()!.hasAttribute("disabled")).toBe(true);
    expect(dialogo()!.textContent).not.toContain("alterações não salvas");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("revisão final (12B M2): o leitor de tela recebe as instruções em PORTUGUÊS (o texto escondido que o `dnd-kit` põe na página), e nenhuma frase em inglês dele", () => {
    montar(janela(props()));
    const textoDaPagina = document.body.textContent ?? "";
    expect(textoDaPagina).toContain(INSTRUCOES_DAS_FOTOS);
    expect(textoDaPagina).not.toMatch(/draggable item|space bar/i);
    // cada foto aponta para o texto escondido (aria-describedby) e a alça diz que se ordena
    const alca = dialogo()!.querySelector('[aria-roledescription="sortable"]')!;
    const descrito = alca.getAttribute("aria-describedby");
    expect(descrito).toBeTruthy();
    expect(document.getElementById(descrito!)?.textContent).toBe(INSTRUCOES_DAS_FOTOS);
  });

  it("sem arranjo nenhum: os cards primeiro, depois as subidas (rev 0)", () => {
    montar(janela(props({ arranjo: null })));
    expect(grade()).toEqual([C1, C2, M1]);
  });

  it("a ordem gravada vale (as duas fontes misturadas); foto de card escondida vai para a seção Escondidas, não para a grade", () => {
    montar(janela(props({ arranjo: arranjo(5, [M1, C2], [C1]) })));
    expect(grade()).toEqual([M1, C2]);
    expect(secao("Fotos escondidas")!.textContent).toContain("Escondidas (1)");
    expect(todasAsCelulas().map((c) => c.dataset.muralRefCelula)).toContain(`escondida:${C1}`);
  });

  it("Esconder e Mostrar de novo só mexem no rascunho: nenhuma chamada ao servidor", () => {
    montar(janela(props()));
    clicar(porRotulo("Esconder do Mural a foto do card REF 1234"));
    expect(grade()).toEqual([C2, M1]);
    expect(secao("Fotos escondidas")!.textContent).toContain("Escondidas (1)");
    expect(dialogo()!.textContent).toContain("alterações não salvas");
    expect(salvar()!.hasAttribute("disabled")).toBe(false);

    clicar(porRotulo("Mostrar de novo a foto do card REF 1234"));
    expect(grade()).toEqual([C2, M1, C1]);   // volta para o FIM
    expect(secao("Fotos escondidas")).toBeNull();
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.upload).not.toHaveBeenCalled();
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("Excluir foto (só nas subidas) marca para excluir e mostra em 'A excluir ao salvar'; Desfazer devolve; nada vai ao servidor", () => {
    montar(janela(props()));
    clicar(porRotulo("Excluir a foto subida por Maria"));
    expect(grade()).toEqual([C1, C2]);
    expect(secao("Fotos a excluir")!.textContent).toContain("A excluir ao salvar (1)");
    expect(salvar()!.hasAttribute("disabled")).toBe(false);

    clicar(porRotulo("Desfazer a exclusão da foto subida por Maria"));
    expect(grade()).toEqual([C1, C2, M1]);
    expect(secao("Fotos a excluir")).toBeNull();
    expect(salvar()!.hasAttribute("disabled")).toBe(true);   // voltou ao que era: nada a salvar
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("dado igual com arrays novos (o quadro redesenha) NÃO desfaz o rascunho", () => {
    montar(janela(props()));
    clicar(porRotulo("Esconder do Mural a foto do card REF 1234"));
    desenhar(janela(props()));
    expect(grade()).toEqual([C2, M1]);
    expect(secao("Fotos escondidas")).not.toBeNull();
  });

  it("sem mudança no rascunho, o dado novo do servidor (outra pessoa arrumou) refaz a janela; com mudança, o rascunho fica", () => {
    montar(janela(props()));
    desenhar(janela(props({ arranjo: arranjo(4, [M1, C1, C2]) })));
    expect(grade()).toEqual([M1, C1, C2]);

    clicar(porRotulo("Esconder do Mural a foto do card REF 1234"));
    expect(grade()).toEqual([M1, C2]);
    desenhar(janela(props({ arranjo: arranjo(5, [C2, C1, M1]) })));
    expect(grade()).toEqual([M1, C2]);   // o rascunho com mudança não é pisado: o servidor responde P0409 no Salvar
  });
});

describe("adicionar fotos (prévia local, nada sobe antes do Salvar)", () => {
  it("escolher arquivos põe as fotos novas no fim, com prévia local; Tirar a revoga; nada vai ao servidor", () => {
    montar(janela(props()));
    escolher(arquivo("a.png"), arquivo("b.jpg", "image/jpeg"));
    expect(grade()).toEqual([C1, C2, M1, "nova:1", "nova:2"]);
    expect(criadas).toEqual(["blob:previa-1", "blob:previa-2"]);
    expect(dialogo()!.querySelector('img[src="blob:previa-1"]')).not.toBeNull();
    expect(dialogo()!.querySelector('img[src="blob:previa-2"]')).not.toBeNull();
    expect(salvar()!.hasAttribute("disabled")).toBe(false);

    clicar(porRotulo("Tirar a foto nova a.png"));
    expect(grade()).toEqual([C1, C2, M1, "nova:2"]);
    expect(revogadas).toEqual(["blob:previa-1"]);
    expect(m.upload).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("as prévias que sobram são revogadas quando a janela fecha (desmonta)", () => {
    montar(janela(props()));
    escolher(arquivo("a.png"), arquivo("b.png"));
    expect(revogadas).toEqual([]);
    act(() => { root!.unmount(); });
    root = null;
    expect(revogadas.sort()).toEqual(["blob:previa-1", "blob:previa-2"]);
  });

  it("arquivo que não é imagem (PDF) é recusado com aviso que diz o NOME do arquivo; as imagens do mesmo lote entram", () => {
    montar(janela(props()));
    escolher(arquivo("ficha.pdf", "application/pdf"));
    expect(grade()).toEqual([C1, C2, M1]);
    expect(m.toast.error).toHaveBeenCalledWith("Não deu para usar a foto ficha.pdf: envie JPG, PNG ou WebP.", expect.anything());

    m.toast.error.mockClear();
    escolher(arquivo("ficha.pdf", "application/pdf"), arquivo("ok.png"));
    expect(grade()).toEqual([C1, C2, M1, "nova:1"]);
    expect(m.toast.error).toHaveBeenCalledWith("Não deu para usar a foto ficha.pdf: envie JPG, PNG ou WebP.", expect.anything());
  });

  it("vários arquivos recusados de uma vez: UM aviso com os nomes de todos (o aviso tem id fixo; um só nome esconderia os outros)", () => {
    montar(janela(props()));
    escolher(arquivo("a.pdf", "application/pdf"), arquivo("ok.png"), arquivo("b.pdf", "application/pdf"));
    expect(grade()).toEqual([C1, C2, M1, "nova:1"]);
    expect(m.toast.error).toHaveBeenCalledTimes(1);
    expect(m.toast.error).toHaveBeenCalledWith("Não deu para usar estas fotos: a.pdf, b.pdf. Envie JPG, PNG ou WebP.", { id: "mural-referencias-aviso-tipo" });
  });

  it("no máximo 50 fotos novas por Salvar: as demais ficam de fora, com aviso", () => {
    montar(janela(props()));
    escolher(...Array.from({ length: 51 }, (_, i) => arquivo(`f${i}.png`)));
    expect(grade().filter((k) => k.startsWith("nova:"))).toHaveLength(50);
    expect(m.toast.warning).toHaveBeenCalledWith(expect.stringMatching(/No máximo 50 fotos novas/), expect.anything());
    expect(dialogo()!.textContent).toContain("Limite de 50 fotos novas por vez");
    expect(porTexto("button", "Adicionar fotos")!.hasAttribute("disabled")).toBe(true);
  });
});

describe("Salvar", () => {
  it("sobe as novas ANTES, manda UMA RPC com tudo (e o rev que a janela viu) e só então apaga do bucket o que o servidor removeu; sucesso avisa e fecha", async () => {
    montar(janela(props()));
    qc.setQueryData(["mural-dados", "k"], { referencias: [{ ...SUBIDA }], arranjos: [arranjo(3, [C1, C2, M1])], adesivos: [] });
    escolher(arquivo("nova.png"));
    clicar(porRotulo("Esconder do Mural a foto do card REF 1235"));
    clicar(porRotulo("Excluir a foto subida por Maria"));
    const NOVA = "loja/mural/col-1/u1-nova.webp";
    m.rpc.mockImplementationOnce(async () => { m.ordem.push("rpc"); return { data: { rev: 4, removidos: [M1], adicionados: [NOVA] }, error: null }; });

    await clicarEEsperar(salvar());

    expect(m.ordem).toEqual(["upload", "rpc", "remove"]);
    expect(m.upload).toHaveBeenCalledWith("modelos", "mural/col-1", expect.objectContaining({ name: "nova.webp", type: "image/webp" }));
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith("mural_salvar_referencias", {
      _colecao_id: "col-1", _subcolecao_id: "sub-1", _ordem: [C1, NOVA], _escondidas: [C2], _adicionar: [NOVA], _remover: ["r1"], _rev_base: 3,
    });
    expect(m.remove).toHaveBeenCalledWith([M1]);
    expect(m.toast.success).toHaveBeenCalledWith("Fotos de referência salvas.");
    expect(onFechar).toHaveBeenCalledTimes(1);
    // o resultado entra no cache antes da releitura (senão abrir a janela de novo mandaria o rev velho: P0409 falso)
    const c = qc.getQueryData<{ referencias: MuralReferencia[]; arranjos: MuralArranjoReferencias[] }>(["mural-dados", "k"])!;
    expect(c.arranjos).toEqual([{ colecaoId: "col-1", subcolecaoId: "sub-1", ordem: [C1, NOVA], escondidas: [C2], rev: 4 }]);
    expect(c.referencias).toEqual([]);
  });

  it("sem fotos novas nem exclusões não sobe nem apaga nada: só a RPC (ordem e escondidas)", async () => {
    montar(janela(props()));
    clicar(porRotulo("Esconder do Mural a foto do card REF 1234"));
    await clicarEEsperar(salvar());
    expect(m.ordem).toEqual(["rpc"]);
    expect(m.rpc).toHaveBeenCalledWith("mural_salvar_referencias", {
      _colecao_id: "col-1", _subcolecao_id: "sub-1", _ordem: [C2, M1], _escondidas: [C1], _adicionar: [], _remover: [], _rev_base: 3,
    });
    expect(m.upload).not.toHaveBeenCalled();
    expect(m.remove).not.toHaveBeenCalled();
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("o painel Sem subcoleção manda _subcolecao_id nulo; sem arranjo o rev de base é 0", async () => {
    montar(janela(props({ subcolecaoId: null, arranjo: null, doMural: [] })));
    clicar(porRotulo("Esconder do Mural a foto do card REF 1234"));
    await clicarEEsperar(salvar());
    expect(m.rpc.mock.calls[0][1]).toMatchObject({ _colecao_id: "col-1", _subcolecao_id: null, _rev_base: 0 });
  });

  it("a RPC recusa: apaga do bucket o que subiu nesta tentativa, a janela fica ABERTA e o rascunho (com a foto nova) fica", async () => {
    montar(janela(props()));
    escolher(arquivo("nova.png"));
    m.rpc.mockImplementationOnce(async () => { m.ordem.push("rpc"); return { data: null, error: { code: "P0001", message: "mural_referencias_limite" } }; });

    await clicarEEsperar(salvar());

    expect(m.ordem).toEqual(["upload", "rpc", "remove"]);
    expect(m.remove).toHaveBeenCalledWith(["loja/mural/col-1/u1-nova.webp"]);
    expect(m.toast.error).toHaveBeenCalledWith(expect.stringMatching(/Fotos demais neste painel/), expect.anything());
    expect(onFechar).not.toHaveBeenCalled();
    expect(dialogo()).not.toBeNull();
    expect(grade()).toEqual([C1, C2, M1, "nova:1"]);
    expect(salvar()!.hasAttribute("disabled")).toBe(false);
  });

  it("um upload que falha no meio: apaga os que já tinham subido e NÃO chama a RPC", async () => {
    montar(janela(props()));
    escolher(arquivo("a.png"), arquivo("b.png"));
    let n = 0;
    m.upload.mockImplementation(async (_b: string, prefixo: string, file: File) => {
      if (++n === 2) throw new Error("Failed to fetch");
      m.ordem.push("upload");
      return `loja/${prefixo}/u${n}-${file.name}`;
    });

    await clicarEEsperar(salvar());

    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.remove).toHaveBeenCalledWith(["loja/mural/col-1/u1-a.webp"]);
    expect(onFechar).not.toHaveBeenCalled();
    expect(grade()).toEqual([C1, C2, M1, "nova:1", "nova:2"]);
  });

  it("queda de conexão DEPOIS de a RPC ser enviada: NÃO apaga o que subiu (a resposta pode ter se perdido depois de gravar)", async () => {
    montar(janela(props()));
    escolher(arquivo("nova.png"));
    m.rpc.mockImplementationOnce(async () => { m.ordem.push("rpc"); throw new Error("Failed to fetch"); });

    await clicarEEsperar(salvar());

    expect(m.upload).toHaveBeenCalledTimes(1);
    expect(m.remove).not.toHaveBeenCalled();
    expect(m.toast.error).toHaveBeenCalled();
    expect(onFechar).not.toHaveBeenCalled();
    expect(grade()).toEqual([C1, C2, M1, "nova:1"]);
  });

  it("foto subida pelo Mural que o servidor não achou mais (P0002): avisa, refaz do estado novo e MANTÉM as fotos novas", async () => {
    montar(janela(props()));
    escolher(arquivo("nova.png"));
    clicar(porRotulo("Excluir a foto subida por Maria"));
    m.rpc.mockImplementationOnce(async () => { m.ordem.push("rpc"); return { data: null, error: { code: "P0002", message: "nao_encontrado: mural_referencia" } }; });

    await clicarEEsperar(salvar());
    expect(m.toast.error).toHaveBeenCalledWith(expect.stringMatching(/Esta foto não existe mais/), expect.anything());
    expect(onFechar).not.toHaveBeenCalled();

    // o quadro relê: a foto subida já não existe, o arranjo é outro
    desenhar(janela(props({ doMural: [], arranjo: arranjo(4, [C2, C1]) })));
    expect(grade()).toEqual([C2, C1, "nova:1"]);
    expect(secao("Fotos a excluir")).toBeNull();
  });
});

describe("conflito de versão (P0409): o servidor muda o arranjo no meio", () => {
  const conflito = { data: null, error: { code: "P0409", message: "conflito_versao: mural_referencias" } };
  /** O que o servidor tem DEPOIS de outra pessoa arrumar o painel (rev 4): outra ordem. */
  const estadoNovo = () => props({ arranjo: arranjo(4, [M1, C2, C1]) });

  it("o estado novo chega DEPOIS do erro (a releitura vem da gravação): refaz do estado novo, mantém a foto nova e salva com o rev 4", async () => {
    montar(janela(props()));
    escolher(arquivo("nova.png"));
    clicar(porRotulo("Esconder do Mural a foto do card REF 1235"));
    m.rpc.mockImplementationOnce(async () => { m.ordem.push("rpc"); return conflito; });

    await clicarEEsperar(salvar());
    expect(m.toast.error).toHaveBeenCalledWith(TEXTO_MURAL_REFERENCIAS_CONFLITO, expect.anything());
    expect(m.remove).toHaveBeenCalledWith(["loja/mural/col-1/u1-nova.webp"]);   // o que subiu nesta tentativa não fica órfão
    expect(onFechar).not.toHaveBeenCalled();
    expect(grade()).toEqual([C1, M1, "nova:1"]);                                 // ainda o rascunho de antes (o estado novo não chegou)

    desenhar(janela(estadoNovo()));                                              // a releitura chega
    expect(grade()).toEqual([M1, C2, C1, "nova:1"]);                             // do estado novo + a foto nova; o "esconder" velho foi descartado
    expect(secao("Fotos escondidas")).toBeNull();
    expect(salvar()!.hasAttribute("disabled")).toBe(false);

    await clicarEEsperar(salvar());
    expect(m.upload).toHaveBeenCalledTimes(2);                                   // a foto nova sobe de novo (o arquivo continua na memória)
    expect(m.rpc.mock.calls[1][1]).toMatchObject({ _rev_base: 4, _ordem: [M1, C2, C1, "loja/mural/col-1/u2-nova.webp"], _escondidas: [], _remover: [] });
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("o estado novo chega ANTES do erro (o realtime vem na frente): refaz na hora do erro, mantém a foto nova e salva com o rev 4", async () => {
    montar(janela(props()));
    escolher(arquivo("nova.png"));
    clicar(porRotulo("Esconder do Mural a foto do card REF 1235"));
    let responder!: (v: unknown) => void;
    m.rpc.mockImplementationOnce(() => new Promise((r) => { m.ordem.push("rpc"); responder = r; }));

    await clicarEEsperar(salvar());                                              // a RPC está no ar
    desenhar(janela(estadoNovo()));                                              // o estado novo chega com a RPC ainda pendente
    expect(grade()).toEqual([C1, M1, "nova:1"]);                                 // o rascunho com mudança não é pisado

    await act(async () => { responder(conflito); });
    await esperar();
    expect(m.toast.error).toHaveBeenCalledWith(TEXTO_MURAL_REFERENCIAS_CONFLITO, expect.anything());
    expect(grade()).toEqual([M1, C2, C1, "nova:1"]);                             // refeito já no erro
    expect(onFechar).not.toHaveBeenCalled();

    await clicarEEsperar(salvar());
    expect(m.rpc.mock.calls[1][1]).toMatchObject({ _rev_base: 4, _ordem: [M1, C2, C1, "loja/mural/col-1/u2-nova.webp"] });
    expect(onFechar).toHaveBeenCalledTimes(1);
  });
});

// ───────────────────────── Correção 1 (revisão da Task 12B) ─────────────────────────

/** Um evento de arrastar-e-soltar de arquivos (o happy-dom não tem `DragEvent` útil): cancelável, com o `dataTransfer` que o navegador manda. */
function arrastar(alvo: Element | Document, tipo: "dragenter" | "dragover" | "dragleave" | "drop", arquivos: File[] = []): Event {
  const ev = new Event(tipo, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "dataTransfer", { value: { files: arquivos, types: arquivos.length > 0 ? ["Files"] : [], dropEffect: "none" } });
  act(() => { alvo.dispatchEvent(ev); });
  return ev;
}
const caixa = () => dialogo()!.querySelector<HTMLElement>("[data-mural-referencias-soltar]")!;
const notas = () => grade().filter((k) => k.startsWith("nova:"));

describe("I1 — soltar fotos em QUALQUER ponto da janela", () => {
  it("soltar sobre a grade de fotos (fora da caixa tracejada) adiciona as fotos; o dragover é cancelado (sem isso o navegador nem entrega o drop)", () => {
    montar(janela(props()));
    const alvo = dialogo()!.querySelector<HTMLElement>('[data-mural-ref-celula]')!;
    const sobre = arrastar(alvo, "dragover", [arquivo("a.png")]);
    expect(sobre.defaultPrevented).toBe(true);
    const solto = arrastar(alvo, "drop", [arquivo("a.png"), arquivo("b.jpg", "image/jpeg")]);
    expect(solto.defaultPrevented).toBe(true);
    expect(grade()).toEqual([C1, C2, M1, "nova:1", "nova:2"]);
    expect(m.upload).not.toHaveBeenCalled();
  });

  it("soltar no título, no rodapé ou numa seção também adiciona", () => {
    montar(janela(props({ arranjo: arranjo(5, [M1, C2], [C1]) })));
    arrastar(dialogo()!.querySelector("h2")!, "drop", [arquivo("t.png")]);
    arrastar(secao("Fotos escondidas")!, "drop", [arquivo("s.png")]);
    arrastar(porTexto("button", "Salvar")!.parentElement!, "drop", [arquivo("r.png")]);
    expect(notas()).toEqual(["nova:1", "nova:2", "nova:3"]);
  });

  it("soltar em cima da caixa tracejada adiciona UMA vez (a caixa é só a dica visual: o evento não é tratado duas vezes)", () => {
    montar(janela(props()));
    arrastar(caixa(), "drop", [arquivo("a.png")]);
    expect(notas()).toEqual(["nova:1"]);
    expect(criadas).toHaveLength(1);
  });

  it("a caixa tracejada acende enquanto se arrasta arquivo por QUALQUER ponto da janela, e apaga ao sair ou soltar", () => {
    montar(janela(props()));
    const alvo = dialogo()!.querySelector<HTMLElement>('[data-mural-ref-celula]')!;
    expect(caixa().className).not.toContain("border-primary");
    arrastar(alvo, "dragover", [arquivo("a.png")]);
    expect(caixa().className).toContain("border-primary");
    arrastar(alvo, "dragleave");
    expect(caixa().className).not.toContain("border-primary");
    arrastar(alvo, "dragover", [arquivo("a.png")]);
    arrastar(alvo, "drop", [arquivo("a.png")]);
    expect(caixa().className).not.toContain("border-primary");
  });

  it("arquivo que não é imagem solto fora da caixa: avisa e as imagens do mesmo lote entram", () => {
    montar(janela(props()));
    arrastar(dialogo()!.querySelector('[data-mural-ref-celula]')!, "drop", [arquivo("ficha.pdf", "application/pdf"), arquivo("ok.png")]);
    expect(notas()).toEqual(["nova:1"]);
    expect(m.toast.error).toHaveBeenCalledWith("Não deu para usar a foto ficha.pdf: envie JPG, PNG ou WebP.", expect.anything());
  });

  it("janela BLOQUEADA pelo limite de 50: dragover e drop continuam cancelados (o navegador não abre o arquivo), nada entra e o aviso do limite aparece", () => {
    montar(janela(props()));
    escolher(...Array.from({ length: 50 }, (_, i) => arquivo(`f${i}.png`)));
    m.toast.warning.mockClear();
    const alvo = dialogo()!.querySelector('[data-mural-ref-celula]')!;
    expect(arrastar(alvo, "dragover", [arquivo("x.png")]).defaultPrevented).toBe(true);
    expect(arrastar(caixa(), "dragover", [arquivo("x.png")]).defaultPrevented).toBe(true);
    expect(arrastar(alvo, "drop", [arquivo("x.png")]).defaultPrevented).toBe(true);
    expect(arrastar(caixa(), "drop", [arquivo("y.png")]).defaultPrevented).toBe(true);
    expect(notas()).toHaveLength(50);
    expect(m.toast.warning).toHaveBeenCalledWith(expect.stringMatching(/No máximo 50 fotos novas/), expect.anything());
  });

  it("janela BLOQUEADA porque está salvando: dragover e drop cancelados, nada entra", async () => {
    montar(janela(props()));
    escolher(arquivo("nova.png"));
    let responder!: (v: unknown) => void;
    m.rpc.mockImplementationOnce(() => new Promise((r) => { responder = r; }));
    await clicarEEsperar(salvar());                                  // a RPC está no ar: salvando
    expect(arrastar(dialogo()!, "dragover", [arquivo("x.png")]).defaultPrevented).toBe(true);
    expect(arrastar(dialogo()!, "drop", [arquivo("x.png")]).defaultPrevented).toBe(true);
    expect(notas()).toEqual(["nova:1"]);
    await act(async () => { responder({ data: { rev: 4, removidos: [], adicionados: [] }, error: null }); });
    await esperar();
  });

  it("soltar no fundo escuro (fora da janela) NUNCA abre o arquivo no navegador: o drop é cancelado e nada entra", () => {
    montar(janela(props()));
    const fundo = document.querySelector<HTMLElement>("[data-state='open'][class*='bg-black']") ?? document.body;
    expect(arrastar(fundo, "dragover", [arquivo("x.png")]).defaultPrevented).toBe(true);
    expect(arrastar(fundo, "drop", [arquivo("x.png")]).defaultPrevented).toBe(true);
    expect(notas()).toEqual([]);
  });

  it("depois que a janela fecha (desmonta), o navegador volta ao normal: o drop não é mais cancelado por esta janela", () => {
    montar(janela(props()));
    act(() => { root!.unmount(); });
    root = null;
    expect(arrastar(document.body, "drop", [arquivo("x.png")]).defaultPrevented).toBe(false);
  });

  it("a janela de quem só olha também não deixa o navegador abrir o arquivo solto, e não adiciona nada", () => {
    montar(janela(props(), true));
    expect(arrastar(dialogo()!.querySelector('[data-mural-ref-celula]')!, "dragover", [arquivo("x.png")]).defaultPrevented).toBe(true);
    expect(arrastar(dialogo()!.querySelector('[data-mural-ref-celula]')!, "drop", [arquivo("x.png")]).defaultPrevented).toBe(true);
    expect(grade()).toEqual([C1, C2, M1]);
    expect(dialogo()!.querySelector('input[type="file"]')).toBeNull();
  });
});

describe("I2 — todas as fotos novas são preparadas ANTES do primeiro envio", () => {
  it("3 fotos e a 3ª inválida: nenhum envio, nenhuma RPC, nada a apagar, e o erro diz o NOME da 3ª; a janela e as 3 fotos ficam", async () => {
    montar(janela(props()));
    escolher(arquivo("a.png"), arquivo("b.png"), arquivo("c.heic", "image/heic"));
    m.comprimir.mockImplementation(async (f: File) => (f.name === "c.heic" ? new File([f], "c.heic", { type: "image/heic" }) : comoWebp(f)));

    await clicarEEsperar(salvar());

    expect(m.upload).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.remove).not.toHaveBeenCalled();
    expect(m.toast.error).toHaveBeenCalledWith("Não deu para usar a foto c.heic: envie JPG, PNG ou WebP.", expect.anything());
    expect(onFechar).not.toHaveBeenCalled();
    expect(notas()).toEqual(["nova:1", "nova:2", "nova:3"]);
    expect(salvar()!.hasAttribute("disabled")).toBe(false);
  });

  it("a foto inválida é a 1ª: o mesmo (nem as boas sobem)", async () => {
    montar(janela(props()));
    escolher(arquivo("x.heic", "image/heic"), arquivo("b.png"));
    m.comprimir.mockImplementation(async (f: File) => (f.name === "x.heic" ? new File([f], "x.heic", { type: "image/heic" }) : comoWebp(f)));
    await clicarEEsperar(salvar());
    expect(m.upload).not.toHaveBeenCalled();
    expect(m.toast.error).toHaveBeenCalledWith(expect.stringContaining("x.heic"), expect.anything());
  });

  it("tirada a foto errada, o Salvar seguinte sobe só as boas (cada uma reduzida UMA vez)", async () => {
    montar(janela(props()));
    escolher(arquivo("a.png"), arquivo("c.heic", "image/heic"));
    m.comprimir.mockImplementation(async (f: File) => (f.name === "c.heic" ? new File([f], "c.heic", { type: "image/heic" }) : comoWebp(f)));
    await clicarEEsperar(salvar());
    clicar(porRotulo("Tirar a foto nova c.heic"));
    m.comprimir.mockClear();
    await clicarEEsperar(salvar());
    expect(m.upload).toHaveBeenCalledTimes(1);
    expect(m.comprimir).toHaveBeenCalledTimes(1);
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("os dois avisos da escolha de arquivos (não é imagem × passou de 50) usam ids de aviso DIFERENTES: um não apaga o outro", () => {
    montar(janela(props()));
    escolher(arquivo("ficha.pdf", "application/pdf"), ...Array.from({ length: 51 }, (_, i) => arquivo(`f${i}.png`)));
    const idErro = (m.toast.error.mock.calls[0]?.[1] as { id?: string } | undefined)?.id;
    const idAviso = (m.toast.warning.mock.calls[0]?.[1] as { id?: string } | undefined)?.id;
    expect(idErro).toBeTruthy();
    expect(idAviso).toBeTruthy();
    expect(idErro).not.toBe(idAviso);
  });
});

describe("M1 — Esc no meio do arrasto por teclado cancela só o arrasto", () => {
  const tecla = (alvo: Element, code: string) => act(() => { alvo.dispatchEvent(new KeyboardEvent("keydown", { code, key: code === "Space" ? " " : code, bubbles: true, cancelable: true })); });
  const alca = () => dialogo()!.querySelector<HTMLElement>('[aria-roledescription="sortable"]')!;

  it("sem arrasto, Esc fecha a janela (controle)", () => {
    montar(janela(props()));
    tecla(alca(), "Escape");
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("Esc no meio do arrasto por teclado NÃO fecha a janela; depois de cancelado, o Esc volta a fechar", async () => {
    montar(janela(props()));
    tecla(alca(), "Space");
    await esperar();
    expect(alca().getAttribute("aria-pressed")).toBe("true");        // o arrasto começou de verdade
    tecla(alca(), "Escape");
    await esperar();
    expect(onFechar).not.toHaveBeenCalled();
    expect(alca().getAttribute("aria-pressed")).not.toBe("true");     // e o Esc cancelou o arrasto
    expect(alerta()).toBeNull();
    tecla(alca(), "Escape");
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("a grade some NO MEIO do arrasto (o servidor trouxe um painel sem fotos): o Esc não fica preso, fecha a janela", async () => {
    montar(janela(props()));
    tecla(alca(), "Space");
    await esperar();
    expect(alca().getAttribute("aria-pressed")).toBe("true");
    desenhar(janela(props({ doCard: [], doMural: [], arranjo: null })));   // sem mudança no rascunho: a janela é refeita do estado novo, vazio
    expect(grade()).toEqual([]);
    tecla(dialogo()!, "Escape");
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("soltar o arrasto (Espaço) também libera o Esc para fechar", async () => {
    montar(janela(props()));
    tecla(alca(), "Space");
    await esperar();
    tecla(alca(), "Space");
    await esperar();
    tecla(alca(), "Escape");
    expect(onFechar).toHaveBeenCalledTimes(1);
  });
});

describe("M3 — no toque a lista rola com o dedo; só a alça de toque arrasta", () => {
  const celulas = () => Array.from(dialogo()!.querySelectorAll<HTMLElement>('[data-mural-ref-celula]')).filter((c) => !c.dataset.muralRefCelula!.includes(":") || c.dataset.muralRefCelula!.startsWith("nova:"));
  it("a foto inteira NÃO tem touch-none (o dedo rola a janela por cima dela); cada foto ordenável tem uma alça de toque visível com touch-none", () => {
    montar(janela(props()));
    for (const c of celulas()) {
      const foto = c.querySelector<HTMLElement>('[aria-roledescription="sortable"]')!;
      expect(foto.className).not.toContain("touch-none");
      const toque = c.querySelectorAll<HTMLElement>("[data-mural-ref-toque]");
      expect(toque).toHaveLength(1);
      expect(toque[0].className).toContain("touch-none");
    }
    expect(dialogo()!.querySelectorAll("[data-mural-ref-toque]")).toHaveLength(3);
    expect(Array.from(dialogo()!.querySelectorAll(".touch-none")).every((e) => e.hasAttribute("data-mural-ref-toque"))).toBe(true);
  });

  it("fotos escondidas, a excluir e a janela de quem só olha não têm alça de toque", () => {
    montar(janela(props({ arranjo: arranjo(5, [M1, C2], [C1]) })));
    expect(dialogo()!.querySelectorAll("[data-mural-ref-toque]")).toHaveLength(2);
    act(() => { root!.unmount(); }); root = null; document.body.innerHTML = "";
    montar(janela(props(), true));
    expect(dialogo()!.querySelectorAll("[data-mural-ref-toque], .touch-none")).toHaveLength(0);
  });

  describe("o arrasto de verdade (ponteiros)", () => {
    const ponteiro = (tipo: string, alvo: EventTarget, pointerType: string, x: number) => act(() => {
      alvo.dispatchEvent(new PointerEvent(tipo, { bubbles: true, cancelable: true, pointerType, isPrimary: true, button: 0, clientX: x, clientY: 10 }));
    });
    const foto = () => dialogo()!.querySelector<HTMLElement>('[aria-roledescription="sortable"]')!;
    const toque = () => dialogo()!.querySelector<HTMLElement>("[data-mural-ref-toque]")!;
    const arrastouAlgo = () => foto().getAttribute("aria-pressed") === "true";
    const largar = (pointerType: string) => ponteiro("pointerup", document, pointerType, 40);
    // o dnd-kit deixa um tratador de `click` na captura do `document` por 50 ms depois de um arrasto (para engolir o clique que vem logo após soltar): sem esperar, ele engole o clique do teste seguinte
    // e solta qualquer arrasto que o teste (que falhou no meio) tenha deixado preso
    afterEach(async () => { for (const t of ["mouse", "touch", "pen"]) largar(t); await new Promise((r) => setTimeout(r, 70)); });

    it("o mouse arrasta pela foto inteira", async () => {
      montar(janela(props()));
      ponteiro("pointerdown", foto(), "mouse", 10);
      ponteiro("pointermove", document, "mouse", 40);
      await esperar();
      expect(arrastouAlgo()).toBe(true);
      largar("mouse");
    });

    it("o dedo sobre a FOTO não começa arrasto (a janela rola); o dedo na ALÇA do canto arrasta", async () => {
      montar(janela(props()));
      ponteiro("pointerdown", foto(), "touch", 10);
      ponteiro("pointermove", document, "touch", 40);
      await esperar();
      expect(arrastouAlgo()).toBe(false);
      largar("touch");

      ponteiro("pointerdown", toque(), "touch", 10);
      ponteiro("pointermove", document, "touch", 40);
      await esperar();
      expect(arrastouAlgo()).toBe(true);
      largar("touch");
    });

    it("a caneta também só arrasta pela alça do canto", async () => {
      montar(janela(props()));
      ponteiro("pointerdown", foto(), "pen", 10);
      ponteiro("pointermove", document, "pen", 40);
      await esperar();
      expect(arrastouAlgo()).toBe(false);
    });
  });

  it("o texto da janela explica a alça de toque e o teclado", () => {
    montar(janela(props()));
    expect(dialogo()!.textContent).toMatch(/pela marca no canto/);
    expect(dialogo()!.textContent).toMatch(/Espaço/);
  });
});

describe("M6 — repetir o Salvar depois de queda de conexão não duplica a foto nem apaga o que a RPC pode ter gravado", () => {
  const U1 = "loja/mural/col-1/u1-nova.webp";
  const DEPOIS: MuralReferencia = { id: "r2", colecaoId: "col-1", subcolecaoId: "sub-1", path: U1, enviadoPorNome: "Eu", criadoEm: "2027-01-02T10:00:00+00:00" };
  /** O servidor depois de ter gravado a 1ª tentativa (a resposta é que se perdeu): a foto entrou como subida, rev 4. */
  const gravado = () => props({ doMural: [{ ...SUBIDA }, { ...DEPOIS }], arranjo: arranjo(4, [C1, C2, M1, U1]) });
  const cair = () => m.rpc.mockImplementationOnce(async () => { m.ordem.push("rpc"); throw new Error("Failed to fetch"); });
  const conflito = { data: null, error: { code: "P0409", message: "conflito_versao: mural_referencias" } };
  /** Clica em Salvar e espera (de verdade, não por um tique do relógio) o Salvar terminar: o robô do navegador sob carga não é pontual. */
  const salvarAte = async (terminou: () => void) => {
    clicar(salvar());
    await act(async () => { await vi.waitFor(terminou, { timeout: 3000, interval: 5 }); });
    await esperar();
  };
  const erros = (n: number) => () => expect(m.toast.error).toHaveBeenCalledTimes(n);

  it("a 1ª RPC NÃO gravou: o 2º Salvar reenvia com o MESMO caminho, sem subir de novo e sem apagar nada", async () => {
    montar(janela(props()));
    escolher(arquivo("nova.png"));
    cair();
    await salvarAte(erros(1));
    expect(m.upload).toHaveBeenCalledTimes(1);
    expect(m.remove).not.toHaveBeenCalled();

    await salvarAte(() => expect(onFechar).toHaveBeenCalledTimes(1));
    expect(m.upload).toHaveBeenCalledTimes(1);                         // não subiu de novo
    expect(m.rpc).toHaveBeenCalledTimes(2);
    expect(m.rpc.mock.calls[1][1]).toMatchObject({ _rev_base: 3, _adicionar: [U1], _ordem: [C1, C2, M1, U1] });
    expect(m.rpc.mock.calls[0][1]).toMatchObject({ _adicionar: [U1] });
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("a 1ª RPC GRAVOU (a resposta se perdeu): o 2º Salvar toma o conflito, o estado novo já tem a foto e a foto NÃO entra duas vezes", async () => {
    montar(janela(props()));
    escolher(arquivo("nova.png"));
    cair();
    await salvarAte(erros(1));
    m.rpc.mockImplementationOnce(async () => { m.ordem.push("rpc"); return conflito; });
    await salvarAte(erros(2));
    expect(m.toast.error).toHaveBeenLastCalledWith(TEXTO_MURAL_REFERENCIAS_CONFLITO, expect.anything());
    expect(m.upload).toHaveBeenCalledTimes(1);

    desenhar(janela(gravado()));                                       // a releitura chega: a foto já está gravada
    expect(grade()).toEqual([C1, C2, M1, U1]);                         // UMA vez, como subida; nenhuma "nova"
    expect(notas()).toEqual([]);
    expect(salvar()!.hasAttribute("disabled")).toBe(true);             // nada a salvar
    expect(m.remove).not.toHaveBeenCalled();                           // o arquivo que a linha usa NUNCA é apagado
    expect(revogadas).toContain("blob:previa-1");                      // a prévia da nova foto foi solta
    expect(m.toast.info).toHaveBeenCalledWith(expect.stringMatching(/chegou a gravar/), expect.anything());
  });

  it("o mesmo, com o estado novo chegando ANTES do erro (o realtime vem na frente)", async () => {
    montar(janela(props()));
    escolher(arquivo("nova.png"));
    cair();
    await salvarAte(erros(1));
    let responder!: (v: unknown) => void;
    m.rpc.mockImplementationOnce(() => new Promise((r) => { responder = r; }));
    clicar(salvar());
    await act(async () => { await vi.waitFor(() => expect(m.rpc).toHaveBeenCalledTimes(2), { timeout: 3000, interval: 5 }); });
    desenhar(janela(gravado()));
    await act(async () => { responder(conflito); });
    await act(async () => { await vi.waitFor(erros(2), { timeout: 3000, interval: 5 }); });
    await esperar();
    expect(grade()).toEqual([C1, C2, M1, U1]);
    expect(notas()).toEqual([]);
    expect(m.upload).toHaveBeenCalledTimes(1);
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("outra pessoa arrumou o painel e o estado novo NÃO tem a foto: a foto nova fica e o Salvar seguinte a reenvia com o mesmo caminho (sem subir)", async () => {
    montar(janela(props()));
    escolher(arquivo("nova.png"));
    cair();
    await salvarAte(erros(1));
    m.rpc.mockImplementationOnce(async () => { m.ordem.push("rpc"); return conflito; });
    await salvarAte(erros(2));
    desenhar(janela(props({ arranjo: arranjo(4, [M1, C2, C1]) })));
    expect(grade()).toEqual([M1, C2, C1, "nova:1"]);
    await salvarAte(() => expect(onFechar).toHaveBeenCalledTimes(1));
    expect(m.upload).toHaveBeenCalledTimes(1);
    expect(m.rpc.mock.calls[2][1]).toMatchObject({ _rev_base: 4, _adicionar: [U1] });
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("uma recusa do banco no 2º Salvar apaga SÓ o que subiu nesse Salvar, nunca o caminho da 1ª tentativa (a linha dela pode existir)", async () => {
    montar(janela(props()));
    escolher(arquivo("a.png"));
    cair();
    await salvarAte(erros(1));                                         // u1-a.webp fica
    escolher(arquivo("b.png"));
    m.rpc.mockImplementationOnce(async () => { m.ordem.push("rpc"); return { data: null, error: { code: "P0001", message: "mural_referencias_limite" } }; });
    await salvarAte(erros(2));                                         // sobe só u2-b.webp
    expect(m.upload).toHaveBeenCalledTimes(2);
    expect(m.remove).toHaveBeenCalledTimes(1);
    expect(m.remove).toHaveBeenCalledWith(["loja/mural/col-1/u2-b.webp"]);
  });

  it("falha do gateway (sem código do banco) depois da RPC enviada: NÃO apaga", async () => {
    montar(janela(props()));
    escolher(arquivo("nova.png"));
    m.rpc.mockImplementationOnce(async () => ({ data: null, error: { code: "", message: "Bad Gateway" } }));
    await salvarAte(erros(1));
    expect(m.remove).not.toHaveBeenCalled();
    expect(onFechar).not.toHaveBeenCalled();
    expect(grade()).toEqual([C1, C2, M1, "nova:1"]);
  });

  it("resposta da RPC torta (o servidor gravou, a tela não entende): NÃO apaga o arquivo que a linha nova já usa", async () => {
    montar(janela(props()));
    escolher(arquivo("nova.png"));
    m.rpc.mockImplementationOnce(async () => ({ data: { rev: "x" }, error: null }));
    await salvarAte(erros(1));
    expect(m.remove).not.toHaveBeenCalled();
    expect(onFechar).not.toHaveBeenCalled();
  });

  it("Tirar a foto nova que já tinha subido: o 2º Salvar não a manda (e a outra, que ficou, é reaproveitada sem subir de novo)", async () => {
    montar(janela(props()));
    escolher(arquivo("a.png"), arquivo("b.png"));
    cair();
    await salvarAte(erros(1));
    clicar(porRotulo("Tirar a foto nova a.png"));
    await salvarAte(() => expect(onFechar).toHaveBeenCalledTimes(1));
    expect(m.upload).toHaveBeenCalledTimes(2);                         // as duas subiram na 1ª tentativa; a 2ª não subiu nada
    expect(m.rpc.mock.calls[1][1]).toMatchObject({ _adicionar: ["loja/mural/col-1/u2-b.webp"] });
  });
});

describe("fechar com alterações", () => {
  it("sem mudança, Voltar fecha direto (sem pergunta)", () => {
    montar(janela(props()));
    clicar(voltar());
    expect(alerta()).toBeNull();
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("com mudança, Voltar pergunta 'Descartar alterações?'; Continuar editando mantém tudo; Descartar fecha", async () => {
    montar(janela(props()));
    clicar(porRotulo("Esconder do Mural a foto do card REF 1234"));
    clicar(voltar());
    expect(alerta()).not.toBeNull();
    expect(alerta()!.textContent).toContain("Descartar alterações?");
    expect(onFechar).not.toHaveBeenCalled();

    clicar(Array.from(alerta()!.querySelectorAll<HTMLElement>("button")).find((b) => b.textContent === "Continuar editando") ?? null);
    expect(alerta()).toBeNull();
    expect(onFechar).not.toHaveBeenCalled();
    expect(grade()).toEqual([C2, M1]);

    clicar(voltar());
    clicar(Array.from(alerta()!.querySelectorAll<HTMLElement>("button")).find((b) => b.textContent === "Descartar") ?? null);
    await esperar();
    expect(onFechar).toHaveBeenCalledTimes(1);
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

describe("só para olhar", () => {
  it("o leitor vê só as fotos visíveis, sem alça, sem Esconder/Excluir/Adicionar, sem input de arquivo, sem Salvar e sem seções; só o × e o Voltar respondem", () => {
    montar(janela(props({ arranjo: arranjo(5, [M1, C2], [C1]) }), true));
    expect(grade()).toEqual([M1, C2]);
    expect(dialogo()!.querySelectorAll('[aria-roledescription="sortable"]')).toHaveLength(0);
    expect(dialogo()!.querySelector('input[type="file"]')).toBeNull();
    expect(salvar()).toBeNull();
    expect(porTexto("button", "Adicionar fotos")).toBeNull();
    expect(dialogo()!.querySelectorAll("button[aria-label^='Esconder'], button[aria-label^='Excluir']")).toHaveLength(0);
    expect(secao("Fotos escondidas")).toBeNull();
    expect(secao("Fotos a excluir")).toBeNull();
    expect(dialogo()!.textContent).not.toContain("Escondidas");
    expect(habilitados().sort()).toEqual(["Close", "Voltar"]);
    expect(voltar()!.getAttribute("role")).toBe("button");
  });

  it("o leitor fecha pelo Voltar (role=button, não é travado pelo fieldset)", () => {
    montar(janela(props(), true));
    expect(travado(voltar()!)).toBe(false);
    clicar(voltar());
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("o leitor com painel vazio vê a frase de vazio", () => {
    montar(janela(props({ doCard: [], doMural: [], arranjo: null }), true));
    expect(grade()).toEqual([]);
    expect(dialogo()!.textContent).toContain("Este painel ainda não tem fotos de referência.");
  });

  it("quem edita num painel SEM escopo para gravar (subcoleção sem cadastro) vê as fotos e a frase 'Cadastre a subcoleção…', sem Salvar nem Adicionar", () => {
    montar(janela(props({ editavel: false, doMural: [], arranjo: null })));
    expect(grade()).toEqual([C1, C2]);
    expect(dialogo()!.textContent).toContain("Cadastre a subcoleção na coleção para organizar as fotos deste painel.");
    expect(dialogo()!.querySelector('input[type="file"]')).toBeNull();
    expect(dialogo()!.querySelectorAll('[aria-roledescription="sortable"]')).toHaveLength(0);
    expect(salvar()).toBeNull();
    clicar(voltar());
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("coleção só em texto (sem id): só olhar, mesmo para quem edita", () => {
    montar(janela(props({ colecaoId: null, subcolecaoId: null, editavel: true, doMural: [], arranjo: null })));
    expect(grade()).toEqual([C1, C2]);
    expect(dialogo()!.textContent).toContain("Cadastre a subcoleção na coleção");
    expect(salvar()).toBeNull();
  });

  it("o leitor NÃO vê a frase de cadastro (ela é de quem poderia editar)", () => {
    montar(janela(props({ editavel: false }), true));
    expect(dialogo()!.textContent).not.toContain("Cadastre a subcoleção");
  });
});

describe("a opção Fotos de referência do Mural (23/dez): os 3 estados", () => {
  const avisoDaJanela = () => dialogo()!.querySelector<HTMLElement>("[data-mural-referencias-aviso]");

  it("SEM a opção (e editando o Mural, o Planejamento e o Desenvolvimento): a janela abre só para olhar, sem aviso nenhum", () => {
    montar(janela(props(), false, { chaves: ["criacao_mural", "criacao_planejamento", "criacao_desenvolvimento"] }));
    expect(dialogo()!.hasAttribute("data-mural-referencias-leitura")).toBe(true);
    expect(grade()).toEqual([C1, C2, M1]);
    expect(avisoDaJanela()).toBeNull();
    expect(dialogo()!.querySelector('input[type="file"]')).toBeNull();
    expect(salvar()).toBeNull();
  });

  it("COM a opção e SEM a BASE: a grade só olha e o AVISO fica no topo do corpo da janela (antes das fotos)", () => {
    montar(janela(props(), false, { chaves: [CHAVE_REFERENCIAS] }));
    expect(dialogo()!.hasAttribute("data-mural-referencias-leitura")).toBe(true);
    expect(avisoDaJanela()!.textContent).toBe(AVISO_FALTA_BASE);
    expect(avisoDaJanela()!.compareDocumentPosition(dialogo()!.querySelector('[aria-label="Fotos de referência"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();   // o aviso vem ANTES da grade
    expect(grade()).toEqual([C1, C2, M1]);
    expect(dialogo()!.querySelector('input[type="file"]')).toBeNull();
    expect(dialogo()!.querySelectorAll('[aria-roledescription="sortable"]')).toHaveLength(0);
    expect(salvar()).toBeNull();
    // só olhar também não cala o Voltar
    clicar(voltar());
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("COM a opção e a BASE só pelo Desenvolvimento (sem Editar do Mural nem do Planejamento) e a página em 'somente leitura': a janela EDITA, fora do fieldset desligado", () => {
    montar(janela(props(), false, { chaves: [CHAVE_REFERENCIAS, "criacao_desenvolvimento"], travada: true }));
    expect(dialogo()!.hasAttribute("data-mural-referencias-leitura")).toBe(false);
    expect(avisoDaJanela()).toBeNull();
    expect(dialogo()!.querySelector("fieldset[disabled]")).toBeNull();
    expect(dialogo()!.closest("fieldset[disabled]")).toBeNull();
    expect(dialogo()!.querySelector('input[type="file"]')).not.toBeNull();
    expect(travado(porTexto("button", "Adicionar fotos")!)).toBe(false);
    expect(salvar()).not.toBeNull();
    expect(habilitados()).toContain("Adicionar fotos");
  });

  it("COM a opção e a BASE só pelo Planejamento: edita igual (a BASE vale por qualquer dos dois)", () => {
    montar(janela(props(), false, { chaves: [CHAVE_REFERENCIAS, "criacao_planejamento"] }));
    expect(dialogo()!.hasAttribute("data-mural-referencias-leitura")).toBe(false);
    expect(salvar()).not.toBeNull();
  });

  it("COM a opção e a BASE num painel SEM escopo para gravar: lê e diz 'Cadastre a subcoleção…' (e nenhum aviso de BASE)", () => {
    montar(janela(props({ editavel: false }), false, { chaves: [CHAVE_REFERENCIAS, "criacao_desenvolvimento"] }));
    expect(dialogo()!.hasAttribute("data-mural-referencias-leitura")).toBe(true);
    expect(dialogo()!.textContent).toContain("Cadastre a subcoleção na coleção");
    expect(avisoDaJanela()).toBeNull();
  });

  it("COM a opção e SEM a BASE num painel sem escopo: o aviso da BASE vale (a pessoa não edita nem num painel com escopo) e a frase de cadastro NÃO aparece (ela é de quem poderia editar)", () => {
    montar(janela(props({ editavel: false }), false, { chaves: [CHAVE_REFERENCIAS] }));
    expect(avisoDaJanela()!.textContent).toBe(AVISO_FALTA_BASE);
    expect(dialogo()!.textContent).not.toContain("Cadastre a subcoleção");
  });
});

describe("as fotos da janela carregam mesmo com o quadro afastado", () => {
  it("abaixo de 35% de zoom (fotos desligadas) e com a raiz do observador do quadro, as fotos DA JANELA são pedidas ao bucket", async () => {
    montar(createElement(MuralFotosLigadasContext.Provider, { value: false },
      createElement(MuralRaizContext.Provider, { value: null }, janela(props()))));
    await esperar();
    const pedidas = m.assinadas.filter(([p]) => !!p).map(([p, b]) => `${b}:${p}`);
    expect(pedidas).toEqual(expect.arrayContaining([`modelos:${C1}`, `modelos:${C2}`, `modelos:${M1}`]));
  });
});
