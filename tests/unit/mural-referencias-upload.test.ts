// Mural — Task 12B: o upload das fotos de referência (`@/lib/mural/referencias-upload`). Mocks de `comprimirImagem`, `uploadToBucket` e do storage: nada vai à rede nem ao banco.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  comprimir: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/comprimir-imagem", () => ({ comprimirImagem: m.comprimir }));
vi.mock("@/lib/storage-tenant", () => ({ uploadToBucket: m.upload }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { storage: { from: m.from } } }));

import {
  abreComoImagem, apagarFotosDoMural, ehRecusaDoBanco, FOTO_MURAL, prepararFotoDoMural, prepararFotosDoMural, subirFotoDoMural, subirFotoPreparada, TAMANHO_MAXIMO_FOTO_MURAL, TIPOS_FOTO_MURAL,
} from "@/lib/mural/referencias-upload";

const arquivo = (nome: string, tipo: string, tamanho = 10) => new File([new Uint8Array(tamanho)], nome, { type: tipo });

beforeEach(() => {
  vi.clearAllMocks();
  m.remove.mockResolvedValue({ error: null });
  m.from.mockReturnValue({ remove: m.remove });
  m.upload.mockResolvedValue("loja/mural/col-1/uuid-foto.webp");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("FOTO_MURAL e a preparação da foto", () => {
  it("1.200 px, qualidade 0,75, WebP, e JPEG de reserva (o padrão do resto do sistema não muda)", () => {
    expect(FOTO_MURAL).toEqual({ maxLado: 1200, qualidade: 0.75, tipo: "image/webp", tipoReserva: "image/jpeg" });
    expect(TAMANHO_MAXIMO_FOTO_MURAL).toBe(8 * 1024 * 1024);
    expect(TIPOS_FOTO_MURAL).toEqual(["image/webp", "image/jpeg", "image/png", "image/gif"]);
  });

  it("comprime com as opções do Mural e devolve o arquivo já reduzido", async () => {
    const original = arquivo("foto.png", "image/png");
    const reduzida = arquivo("foto.webp", "image/webp");
    m.comprimir.mockResolvedValue(reduzida);
    await expect(prepararFotoDoMural(original)).resolves.toBe(reduzida);
    expect(m.comprimir).toHaveBeenCalledTimes(1);
    expect(m.comprimir).toHaveBeenCalledWith(original, FOTO_MURAL);
  });

  it("aceita JPEG (a reserva de quem não codifica WebP), PNG e GIF", async () => {
    for (const tipo of ["image/jpeg", "image/png", "image/gif"]) {
      m.comprimir.mockResolvedValueOnce(arquivo("x", tipo));
      await expect(prepararFotoDoMural(arquivo("a", "image/png"))).resolves.toBeInstanceOf(File);
    }
  });

  it("tipo que não é imagem de navegador (HEIC, PDF, SVG, vazio) → mural_foto_invalida", async () => {
    for (const tipo of ["image/heic", "application/pdf", "image/svg+xml", ""]) {
      m.comprimir.mockResolvedValueOnce(arquivo("x", tipo));
      await expect(prepararFotoDoMural(arquivo("a", "image/heic"))).rejects.toThrow("mural_foto_invalida");
    }
  });

  it("passa de 8 MB mesmo reduzida → mural_foto_grande; exatamente 8 MB passa", async () => {
    m.comprimir.mockResolvedValueOnce(arquivo("g.webp", "image/webp", TAMANHO_MAXIMO_FOTO_MURAL + 1));
    await expect(prepararFotoDoMural(arquivo("a", "image/png"))).rejects.toThrow("mural_foto_grande");
    m.comprimir.mockResolvedValueOnce(arquivo("g.webp", "image/webp", TAMANHO_MAXIMO_FOTO_MURAL));
    await expect(prepararFotoDoMural(arquivo("a", "image/png"))).resolves.toBeInstanceOf(File);
  });

  it("a falha de comprimirImagem passa adiante (a janela mostra o erro e nada sobe)", async () => {
    m.comprimir.mockRejectedValueOnce(new Error("sem canvas"));
    await expect(prepararFotoDoMural(arquivo("a", "image/png"))).rejects.toThrow("sem canvas");
  });
});

// Debugger C-011 / S2: um texto chamado `foto.png` não decodifica, `comprimirImagem` o devolve INTEIRO (nunca rejeita) e o tipo continua `image/png`: sem esta conferência ele subia calado e aparecia como foto quebrada.
describe("arquivo com nome e tipo de imagem que NÃO é imagem (PNG/JPG estragado)", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const decodifica = (largura = 4, altura = 4) => vi.fn(async () => ({ width: largura, height: altura, close: vi.fn() }));

  it("volta como entrou e NÃO decodifica → mural_foto_invalida (recusado antes de subir)", async () => {
    const estragada = arquivo("foto.png", "image/png", 54);
    m.comprimir.mockResolvedValueOnce(estragada);
    vi.stubGlobal("createImageBitmap", vi.fn(async () => { throw new Error("The source image could not be decoded."); }));
    await expect(prepararFotoDoMural(estragada)).rejects.toThrow("mural_foto_invalida");
  });

  it("o mesmo para JPG, e a imagem de 0 px de largura ou altura", async () => {
    const jpg = arquivo("foto.jpg", "image/jpeg", 54);
    m.comprimir.mockResolvedValueOnce(jpg);
    vi.stubGlobal("createImageBitmap", vi.fn(async () => { throw new Error("x"); }));
    await expect(prepararFotoDoMural(jpg)).rejects.toThrow("mural_foto_invalida");
    const vazia = arquivo("vazia.png", "image/png");
    m.comprimir.mockResolvedValueOnce(vazia);
    vi.stubGlobal("createImageBitmap", decodifica(0, 0));
    await expect(prepararFotoDoMural(vazia)).rejects.toThrow("mural_foto_invalida");
  });

  it("foto MINÚSCULA que volta igual por já ser menor que a versão reduzida abre como imagem: fica em PNG, sem erro", async () => {
    const pequena = arquivo("pixel.png", "image/png", 70);
    m.comprimir.mockResolvedValueOnce(pequena);
    const abre = decodifica(1, 1);
    vi.stubGlobal("createImageBitmap", abre);
    await expect(prepararFotoDoMural(pequena)).resolves.toBe(pequena);
    expect(abre).toHaveBeenCalledTimes(1);
  });

  it("foto que foi REDUZIDA (outro File) não é conferida de novo: quem a decodificou foi a própria redução", async () => {
    const reduzida = arquivo("foto.webp", "image/webp");
    m.comprimir.mockResolvedValueOnce(reduzida);
    const nunca = vi.fn(async () => { throw new Error("não devia ser chamada"); });
    vi.stubGlobal("createImageBitmap", nunca);
    await expect(prepararFotoDoMural(arquivo("foto.png", "image/png"))).resolves.toBe(reduzida);
    expect(nunca).not.toHaveBeenCalled();
  });

  it("sem `createImageBitmap` (navegador antigo, testes) não há como conferir: vale o tipo, nunca recusa por falta de recurso", async () => {
    const f = arquivo("foto.png", "image/png");
    m.comprimir.mockResolvedValueOnce(f);
    vi.stubGlobal("createImageBitmap", undefined);
    await expect(prepararFotoDoMural(f)).resolves.toBe(f);
    await expect(abreComoImagem(f)).resolves.toBe(true);
  });

  it("na janela o erro diz o NOME do arquivo (e as outras fotos não sobem à toa)", async () => {
    const boa = arquivo("boa.png", "image/png");
    const ruim = arquivo("ruim.png", "image/png", 54);
    m.comprimir.mockResolvedValueOnce(arquivo("boa.webp", "image/webp")).mockResolvedValueOnce(ruim);
    vi.stubGlobal("createImageBitmap", vi.fn(async () => { throw new Error("x"); }));
    await expect(prepararFotosDoMural([["nova:1", boa], ["nova:2", ruim]])).rejects.toThrow("mural_foto_invalida: ruim.png");
    expect(m.upload).not.toHaveBeenCalled();
  });
});

describe("subirFotoDoMural", () => {
  it("sobe o arquivo reduzido em `modelos`, na pasta mural/<coleção>, e devolve o caminho", async () => {
    const reduzida = arquivo("foto.webp", "image/webp");
    m.comprimir.mockResolvedValue(reduzida);
    await expect(subirFotoDoMural("col-1", arquivo("foto.png", "image/png"))).resolves.toBe("loja/mural/col-1/uuid-foto.webp");
    expect(m.upload).toHaveBeenCalledTimes(1);
    expect(m.upload).toHaveBeenCalledWith("modelos", "mural/col-1", reduzida);
    expect((m.upload.mock.calls[0][2] as File).name).toMatch(/\.webp$/);
  });

  it("foto inválida: nada é enviado ao bucket", async () => {
    m.comprimir.mockResolvedValue(arquivo("x.heic", "image/heic"));
    await expect(subirFotoDoMural("col-1", arquivo("x.heic", "image/heic"))).rejects.toThrow("mural_foto_invalida");
    expect(m.upload).not.toHaveBeenCalled();
  });

  it("o erro do upload passa adiante", async () => {
    m.comprimir.mockResolvedValue(arquivo("foto.webp", "image/webp"));
    m.upload.mockRejectedValueOnce(new Error("Failed to fetch"));
    await expect(subirFotoDoMural("col-1", arquivo("f.png", "image/png"))).rejects.toThrow("Failed to fetch");
  });
});

describe("apagarFotosDoMural", () => {
  it("lista vazia não chama o storage", async () => {
    await apagarFotosDoMural([]);
    expect(m.from).not.toHaveBeenCalled();
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("remove os caminhos do bucket `modelos` de uma vez", async () => {
    await apagarFotosDoMural(["a/b.webp", "a/c.webp"]);
    expect(m.from).toHaveBeenCalledWith("modelos");
    expect(m.remove).toHaveBeenCalledWith(["a/b.webp", "a/c.webp"]);
  });

  it("nunca lança: erro devolvido pelo storage vira aviso no console", async () => {
    m.remove.mockResolvedValueOnce({ error: { message: "negado" } });
    await expect(apagarFotosDoMural(["a/b.webp"])).resolves.toBeUndefined();
    expect(console.warn).toHaveBeenCalled();
  });

  it("nunca lança: exceção do storage (queda de rede) também vira aviso", async () => {
    m.remove.mockRejectedValueOnce(new Error("Failed to fetch"));
    await expect(apagarFotosDoMural(["a/b.webp"])).resolves.toBeUndefined();
    expect(console.warn).toHaveBeenCalled();
  });
});

// Correção 1 (I2): TODAS as fotos novas são preparadas antes do primeiro envio; quem falha leva o NOME do arquivo.
describe("prepararFotosDoMural (todas antes de subir qualquer uma)", () => {
  it("prepara todas, na ordem, e devolve a foto reduzida de cada chave", async () => {
    m.comprimir.mockImplementation(async (f: File) => arquivo(`${f.name}.webp`, "image/webp"));
    const a = arquivo("a.png", "image/png"), b = arquivo("b.png", "image/png");
    const r = await prepararFotosDoMural([["nova:1", a], ["nova:2", b]]);
    expect([...r.keys()]).toEqual(["nova:1", "nova:2"]);
    expect(r.get("nova:1")!.name).toBe("a.png.webp");
    expect(m.comprimir.mock.calls.map((c) => (c[0] as File).name)).toEqual(["a.png", "b.png"]);
    expect(m.upload).not.toHaveBeenCalled();
  });

  it("a 3ª inválida: o erro leva o NOME ORIGINAL da 3ª (não o do arquivo reduzido) e nada é enviado", async () => {
    m.comprimir.mockImplementation(async (f: File) => (f.name === "c.heic" ? arquivo("c.heic", "image/heic") : arquivo("ok.webp", "image/webp")));
    const fotos: Array<[string, File]> = [["nova:1", arquivo("a.png", "image/png")], ["nova:2", arquivo("b.png", "image/png")], ["nova:3", arquivo("c.heic", "image/heic")]];
    await expect(prepararFotosDoMural(fotos)).rejects.toThrow("mural_foto_invalida: c.heic");
    expect(m.upload).not.toHaveBeenCalled();
  });

  it("grande demais mesmo reduzida: mural_foto_grande com o nome", async () => {
    m.comprimir.mockResolvedValue(arquivo("g.webp", "image/webp", TAMANHO_MAXIMO_FOTO_MURAL + 1));
    await expect(prepararFotosDoMural([["nova:1", arquivo("enorme.png", "image/png")]])).rejects.toThrow("mural_foto_grande: enorme.png");
  });

  it("lista vazia: devolve vazio sem comprimir", async () => {
    const r = await prepararFotosDoMural([]);
    expect(r.size).toBe(0);
    expect(m.comprimir).not.toHaveBeenCalled();
  });
});

describe("subirFotoPreparada", () => {
  it("sobe a foto que já foi reduzida, SEM reduzir de novo", async () => {
    const pronta = arquivo("foto.webp", "image/webp");
    await expect(subirFotoPreparada("col-1", pronta)).resolves.toBe("loja/mural/col-1/uuid-foto.webp");
    expect(m.comprimir).not.toHaveBeenCalled();
    expect(m.upload).toHaveBeenCalledWith("modelos", "mural/col-1", pronta);
  });
});

describe("ehRecusaDoBanco (a gravação foi RECUSADA, nada ficou gravado)", () => {
  it("erro do banco com código de 5 caracteres (SQLSTATE) é recusa: P0409, P0001, P0002, 42501, 23505", () => {
    for (const code of ["P0409", "P0001", "P0002", "42501", "23505"]) expect(ehRecusaDoBanco({ code, message: "x" }), code).toBe(true);
  });
  it("sem código (queda de rede, 502/504 do gateway, resposta torta), código do PostgREST ou nada: NÃO é recusa (a gravação pode ter acontecido)", () => {
    expect(ehRecusaDoBanco(new Error("Failed to fetch"))).toBe(false);
    expect(ehRecusaDoBanco({ code: "", message: "Bad Gateway" })).toBe(false);
    expect(ehRecusaDoBanco({ code: "PGRST301", message: "JWT expired" })).toBe(false);
    expect(ehRecusaDoBanco(new Error("O servidor respondeu as fotos de um jeito que a tela não entende."))).toBe(false);
    expect(ehRecusaDoBanco(null)).toBe(false);
    expect(ehRecusaDoBanco(undefined)).toBe(false);
  });
});
