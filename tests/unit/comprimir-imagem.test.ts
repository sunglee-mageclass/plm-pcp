import { describe, it, expect, vi, afterEach } from "vitest";
import { comprimirImagem, ehImagemComprimivel } from "@/lib/comprimir-imagem";

// Ambiente Vitest = node, SEM createImageBitmap/canvas reais: validamos as BORDAS (tolerância a
// falha e não-imagem). O caminho feliz (canvas de verdade) roda no navegador do usuário.

const arquivo = (nome: string, tipo: string, bytes = 10): File =>
  new File([new Uint8Array(bytes)], nome, { type: tipo });

describe("ehImagemComprimivel", () => {
  it("aceita png/jpeg/webp com conteudo", () => {
    expect(ehImagemComprimivel(arquivo("a.png", "image/png"))).toBe(true);
    expect(ehImagemComprimivel(arquivo("a.jpg", "image/jpeg"))).toBe(true);
    expect(ehImagemComprimivel(arquivo("a.webp", "image/webp"))).toBe(true);
  });
  it("recusa svg, nao-imagem e vazio", () => {
    expect(ehImagemComprimivel(arquivo("a.svg", "image/svg+xml"))).toBe(false);
    expect(ehImagemComprimivel(arquivo("a.pdf", "application/pdf"))).toBe(false);
    expect(ehImagemComprimivel(arquivo("a.png", "image/png", 0))).toBe(false);
  });
});

describe("comprimirImagem (bordas)", () => {
  it("devolve o PROPRIO arquivo quando nao e imagem", async () => {
    const f = arquivo("doc.pdf", "application/pdf");
    expect(await comprimirImagem(f)).toBe(f);
  });

  it("devolve o PROPRIO arquivo para svg", async () => {
    const f = arquivo("logo.svg", "image/svg+xml");
    expect(await comprimirImagem(f)).toBe(f);
  });

  it("sem canvas/createImageBitmap no ambiente, devolve o original sem lancar", async () => {
    const f = arquivo("foto.png", "image/png");
    // Em node createImageBitmap nao existe -> caminho de guarda -> original.
    const out = await comprimirImagem(f);
    expect(out).toBe(f);
  });

  it("nunca rejeita", async () => {
    await expect(comprimirImagem(arquivo("x.jpg", "image/jpeg"))).resolves.toBeInstanceOf(File);
  });
});

// Contrato que a gravação das fotos por cor (`gravar.ts`) usa na comporta de assinatura: quando a compressão não produz um
// arquivo novo (não decodificou, ou não reduziu), `comprimirImagem` devolve o PRÓPRIO `File` recebido (mesma referência),
// nunca uma cópia. Aqui o ambiente (node) ganha um `createImageBitmap` e um `document` falsos só para passar das guardas.
describe("comprimirImagem (devolve o PROPRIO arquivo quando nao produz um novo)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** `document` falso cujo canvas entrega, no `toBlob`, um blob com `tamanhoBlob` bytes (ou `null`). */
  function simularCanvas(tamanhoBlob: number | null) {
    const toBlob = vi.fn((cb: (b: Blob | null) => void) =>
      cb(tamanhoBlob === null ? null : new Blob([new Uint8Array(tamanhoBlob)], { type: "image/jpeg" })),
    );
    vi.stubGlobal("document", {
      createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage: () => {} }), toBlob }),
    });
    return toBlob;
  }

  it("a imagem nao decodifica (createImageBitmap rejeita): devolve o MESMO File, sem lancar", async () => {
    const decodificar = vi.fn(async () => {
      throw new Error("nao foi possivel decodificar");
    });
    vi.stubGlobal("createImageBitmap", decodificar);
    const toBlob = simularCanvas(10); // so para existir um `document` (sem ele a guarda de ambiente devolve o arquivo antes)
    const f = arquivo("quebrada.jpg", "image/jpeg", 100);
    const out = await comprimirImagem(f);
    expect(decodificar).toHaveBeenCalledTimes(1); // passou das guardas e falhou na decodificacao
    expect(toBlob).not.toHaveBeenCalled();
    expect(out).toBe(f);
  });

  it("a compressao nao reduz o tamanho (blob igual ou maior que o original): devolve o MESMO File", async () => {
    vi.stubGlobal("createImageBitmap", async () => ({ width: 100, height: 100, close: () => {} }));
    const f = arquivo("otimizada.jpg", "image/jpeg", 100);

    const igual = simularCanvas(100); // a fronteira: blob.size === file.size
    expect(await comprimirImagem(f)).toBe(f);
    expect(igual).toHaveBeenCalledTimes(1); // chegou ao toBlob: nao foi uma guarda de ambiente

    const maior = simularCanvas(250);
    expect(await comprimirImagem(f)).toBe(f);
    expect(maior).toHaveBeenCalledTimes(1);
  });

  it("controle: com os mesmos falsos, um blob MENOR vira um File NOVO (.jpg, image/jpeg)", async () => {
    vi.stubGlobal("createImageBitmap", async () => ({ width: 100, height: 100, close: () => {} }));
    simularCanvas(40);
    const f = arquivo("grande.png", "image/png", 100);
    const out = await comprimirImagem(f);
    expect(out).not.toBe(f);
    expect(out.name).toBe("grande.jpg");
    expect(out.type).toBe("image/jpeg");
    expect(out.size).toBe(40);
  });
});
