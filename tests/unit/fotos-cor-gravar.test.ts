import { afterEach, describe, it, expect, vi } from "vitest";
import { gravarFotosPorCor, type DepsGravacao } from "@/lib/import/fotos-cor/gravar";
import { TEXTO_FORMATO_NAO_ACEITO_GRAVACAO, mensagemFotoCor } from "@/lib/import/fotos-cor/textos";
import type { ItemCatalogo, LinhaAGravar } from "@/lib/import/fotos-cor/tipos";

// Gravação do Importar fotos por cor (decisão 3 = B): por foto, comprime → sobe → `modelo_variante_foto_preencher`.
// A RPC grava SÓ se a cor está vazia ('gravado') e devolve 'ja_tinha' se alguém pôs foto entre a prévia e a gravação.
// Cada foto é isolada: uma falha nunca derruba as outras, e o objeto subido que não virou foto é removido.

const RPC = "modelo_variante_foto_preencher";

/** O texto do ruling R21, palavra por palavra (a mesma frase vale para falha ambígua da RPC e para resposta inesperada). */
const TEXTO_NAO_CONFIRMOU =
  "Não foi possível confirmar se a foto foi gravada. Confira a cor no produto antes de tentar de novo.";

type LinhaComArquivo = LinhaAGravar & { arquivo: File };

const item = (o: Partial<ItemCatalogo> = {}): ItemCatalogo => ({
  skuCor: "OP1497AZ",
  modeloId: "m1",
  familiaId: "m1",
  versao: 1,
  nome: "Vestido Suelen",
  ref: "OP1497",
  origem: "interno",
  corId: "c-az",
  corApelidoId: null,
  corNome: "Azul",
  apelidoNome: null,
  reprovado: false,
  ...o,
});

/** Uma linha do plano com o arquivo; por padrão produto interno (ponteiro = variante do Tecido 1). */
function linha(id: string, o: Partial<LinhaAGravar> = {}, tipo = "image/jpeg"): LinhaComArquivo {
  const modeloId = o.alvo?.modeloId ?? o.item?.modeloId ?? "m1";
  return {
    arquivoId: id,
    nome: `${id}.jpg`,
    item: item({ modeloId }),
    alvo: {
      modeloId,
      varianteTecidoId: `vt-${id}`,
      produtoVarianteId: null,
      corId: "c-az",
      corApelidoId: null,
    },
    chaveAlvo: `chave-${id}`,
    alternativas: [],
    arquivo: new File(["x"], `${id}.jpg`, { type: tipo }),
    ...o,
  };
}

type RespostaRpc = (args: Record<string, unknown>) => { data?: unknown; error?: unknown };

/** Cliente fake: registra as chamadas de RPC; por padrão a RPC grava ('gravado'). */
function fakeSb(resposta: RespostaRpc = () => ({ data: "gravado" })) {
  const chamadas: { fn: string; args: Record<string, unknown> }[] = [];
  const sb = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      chamadas.push({ fn, args });
      const r = resposta(args);
      return { data: r.data ?? null, error: r.error ?? null };
    },
  } as never;
  return { sb, chamadas };
}

/** Dependências falsas: comprimir devolve um JPEG, subir devolve o path `<prefixo>/<arquivo>`, e tudo fica registrado. */
function fakeDeps(o: Partial<DepsGravacao> = {}) {
  const comprimidos: File[] = [];
  const subidos: { arquivo: File; prefixo: string; path: string }[] = [];
  const removidos: string[] = [];
  const deps: DepsGravacao = {
    comprimir:
      o.comprimir ??
      (async (f) => {
        const c = new File([f], f.name, { type: "image/jpeg" });
        comprimidos.push(c);
        return c;
      }),
    subir:
      o.subir ??
      (async (f, prefixo) => {
        const path = `${prefixo}/up-${f.name}`;
        subidos.push({ arquivo: f, prefixo, path });
        return path;
      }),
    remover:
      o.remover ??
      (async (p) => {
        removidos.push(p);
      }),
  };
  return { deps, comprimidos, subidos, removidos };
}

describe("gravarFotosPorCor — uma foto", () => {
  it("'gravado' → gravada; sobe com o prefixo variante-fotos/<modeloId> e manda os 4 argumentos exatos (interno)", async () => {
    const { sb, chamadas } = fakeSb();
    const { deps, subidos, removidos } = fakeDeps();
    const r = await gravarFotosPorCor(sb, [linha("a")], deps, {});
    expect(r).toEqual([
      { arquivoId: "a", nome: "a.jpg", item: item({ modeloId: "m1" }), status: "gravada" },
    ]);
    expect(subidos).toHaveLength(1);
    expect(subidos[0].prefixo).toBe("variante-fotos/m1");
    expect(chamadas).toEqual([
      {
        fn: RPC,
        args: {
          _modelo_id: "m1",
          _variante_tecido_id: "vt-a",
          _produto_variante_id: null,
          _foto_path: "variante-fotos/m1/up-a.jpg",
        },
      },
    ]);
    expect(removidos).toEqual([]); // gravou: o objeto é a foto da cor
  });

  it("produto de revenda: manda só o ponteiro do produto (variante do Tecido 1 nula)", async () => {
    const { sb, chamadas } = fakeSb();
    const { deps } = fakeDeps();
    const l = linha("r", {
      item: item({ modeloId: "m-rev", origem: "revenda" }),
      alvo: {
        modeloId: "m-rev",
        varianteTecidoId: null,
        produtoVarianteId: "pv-1",
        corId: "c-az",
        corApelidoId: "ap-1",
      },
    });
    const r = await gravarFotosPorCor(sb, [l], deps, {});
    expect(r[0].status).toBe("gravada");
    expect(chamadas[0].args).toEqual({
      _modelo_id: "m-rev",
      _variante_tecido_id: null,
      _produto_variante_id: "pv-1",
      _foto_path: "variante-fotos/m-rev/up-r.jpg",
    });
  });

  it("comprime o arquivo da linha e sobe o que a compressão devolveu (nunca o original)", async () => {
    const { sb } = fakeSb();
    const comprimido = new File(["pequeno"], "grande.jpg", { type: "image/jpeg" });
    const comprimir = vi.fn(async () => comprimido);
    const { deps, subidos } = fakeDeps({ comprimir });
    const l = linha("g", { nome: "grande.png" }, "image/png");
    await gravarFotosPorCor(sb, [l], deps, {});
    expect(comprimir).toHaveBeenCalledTimes(1);
    expect(comprimir).toHaveBeenCalledWith(l.arquivo);
    expect(subidos[0].arquivo).toBe(comprimido);
    expect(subidos[0].arquivo).not.toBe(l.arquivo);
  });

  it("'ja_tinha' → ja_tinha (não sobrescreve) e remove o objeto que subiu", async () => {
    const { sb } = fakeSb(() => ({ data: "ja_tinha" }));
    const { deps, removidos } = fakeDeps();
    const r = await gravarFotosPorCor(sb, [linha("a")], deps, {});
    expect(r[0].status).toBe("ja_tinha");
    expect(r[0].mensagem).toBeUndefined();
    expect(removidos).toEqual(["variante-fotos/m1/up-a.jpg"]);
  });

  describe("falha da RPC: recusa definitiva × falha ambígua (R21)", () => {
    it("recusa DEFINITIVA (erro com code, ex.: P0001) → erro com a mensagem em português e remove o objeto", async () => {
      const { sb } = fakeSb(() => ({
        error: {
          code: "P0001",
          message: "mvf_variante_invalida: variante inexistente ou que nao pertence a este produto",
        },
      }));
      const { deps, removidos } = fakeDeps();
      const r = await gravarFotosPorCor(sb, [linha("a")], deps, {});
      expect(r[0].status).toBe("erro");
      expect(r[0].mensagem).toBe("A cor não pertence mais a este produto.");
      expect(removidos).toEqual(["variante-fotos/m1/up-a.jpg"]);
    });

    it.each([["42501"], ["23505"], ["PGRST301"]])(
      "qualquer code não vazio (%s) é recusa definitiva: remove o objeto",
      async (code) => {
        const { sb } = fakeSb(() => ({ error: { code, message: "recusado pelo servidor" } }));
        const { deps, removidos } = fakeDeps();
        const r = await gravarFotosPorCor(sb, [linha("a")], deps, {});
        expect(r[0].status).toBe("erro");
        expect(r[0].mensagem).not.toBe(TEXTO_NAO_CONFIRMOU);
        expect(removidos).toEqual(["variante-fotos/m1/up-a.jpg"]);
      },
    );

    it("a RPC LANÇA um TypeError (fetch falhou, sem code) → AMBÍGUA: erro com o texto novo e o objeto NÃO é removido", async () => {
      const sb = {
        rpc: async () => {
          throw new TypeError("Failed to fetch");
        },
      } as never;
      const { deps, removidos } = fakeDeps();
      const r = await gravarFotosPorCor(sb, [linha("a")], deps, {});
      expect(r[0].status).toBe("erro");
      expect(r[0].mensagem).toBe(TEXTO_NAO_CONFIRMOU);
      expect(removidos).toEqual([]);
    });

    it("a RPC devolve error de rede com code vazio ({message:'Failed to fetch', code:''}) → AMBÍGUA: sem remover", async () => {
      const { sb } = fakeSb(() => ({ error: { message: "Failed to fetch", code: "" } }));
      const { deps, removidos } = fakeDeps();
      const r = await gravarFotosPorCor(sb, [linha("a")], deps, {});
      expect(r[0].status).toBe("erro");
      expect(r[0].mensagem).toBe(TEXTO_NAO_CONFIRMOU);
      expect(removidos).toEqual([]);
    });

    it.each([
      ["sem a chave code", { message: "timeout" }],
      ["code só com espaços", { message: "timeout", code: "   " }],
      ["code que não é texto", { message: "timeout", code: 0 }],
      ["objeto vazio", {}],
    ])("error %s também é AMBÍGUA: sem remover", async (_nome, erroDaRpc) => {
      const { sb } = fakeSb(() => ({ error: erroDaRpc }));
      const { deps, removidos } = fakeDeps();
      const r = await gravarFotosPorCor(sb, [linha("a")], deps, {});
      expect(r[0]).toMatchObject({ status: "erro", mensagem: TEXTO_NAO_CONFIRMOU });
      expect(removidos).toEqual([]);
    });

    it("a RPC LANÇA um erro que tem code (ex.: lançado já classificado) → definitiva: remove", async () => {
      const sb = {
        rpc: async () => {
          throw Object.assign(new Error("recusado"), { code: "P0001" });
        },
      } as never;
      const { deps, removidos } = fakeDeps();
      const r = await gravarFotosPorCor(sb, [linha("a")], deps, {});
      expect(r[0].status).toBe("erro");
      expect(r[0].mensagem).not.toBe(TEXTO_NAO_CONFIRMOU);
      expect(removidos).toEqual(["variante-fotos/m1/up-a.jpg"]);
    });

    it("lote com uma foto ambígua no meio: as outras seguem (gravada, ambígua, definitiva) e só a definitiva remove; nunca rejeita", async () => {
      const { sb } = fakeSb((args) => {
        if (args._variante_tecido_id === "vt-b")
          return { error: { message: "Failed to fetch", code: "" } };
        if (args._variante_tecido_id === "vt-c")
          return { error: { code: "P0001", message: "mvf_modelo_invalido: x" } };
        return { data: "gravado" };
      });
      const { deps, removidos } = fakeDeps();
      const r = await gravarFotosPorCor(
        sb,
        [linha("a"), linha("b"), linha("c"), linha("d")],
        deps,
        {},
      );
      expect(r.map((x) => x.status)).toEqual(["gravada", "erro", "erro", "gravada"]);
      expect(r[1].mensagem).toBe(TEXTO_NAO_CONFIRMOU);
      expect(r[2].mensagem).toBe("Produto não encontrado nesta loja.");
      expect(removidos).toEqual(["variante-fotos/m1/up-c.jpg"]); // a ambígua (b) fica no storage
    });

    it("nunca rejeita, mesmo com a RPC lançando sem code e o remover quebrado", async () => {
      const sb = {
        rpc: async () => {
          throw new TypeError("Failed to fetch");
        },
      } as never;
      const { deps } = fakeDeps({
        remover: async () => {
          throw new Error("storage fora do ar");
        },
      });
      await expect(gravarFotosPorCor(sb, [linha("a"), linha("b")], deps, {})).resolves.toHaveLength(
        2,
      );
    });
  });

  // Resposta 2xx que não é 'gravado' nem 'ja_tinha' (inclui {data:null,error:null}): o servidor pode ter gravado a foto da
  // cor, então o objeto NÃO é removido (ponteiro pendurado é pior que objeto órfão, princípio do R21) e o erro pede a
  // conferência da cor (o mesmo texto da falha ambígua da RPC, que a tela usa para atualizar o cache).
  it.each([
    ["texto desconhecido ('talvez')", () => ({ data: "talvez" })],
    ["{data:null,error:null} (resposta vazia)", () => ({})],
    ["texto vazio", () => ({ data: "" })],
    ["booleano", () => ({ data: true })],
    ["objeto", () => ({ data: { resultado: "gravado" } })],
  ])(
    "resposta inesperada — %s — é erro (falha fechada) com o texto de 'não confirmou' e NÃO remove o objeto",
    async (_nome, resposta) => {
      const { sb } = fakeSb(resposta);
      const { deps, removidos } = fakeDeps();
      const r = await gravarFotosPorCor(sb, [linha("a")], deps, {});
      expect(r[0].status).toBe("erro");
      expect(r[0].mensagem).toBe(TEXTO_NAO_CONFIRMOU);
      expect(removidos).toEqual([]);
    },
  );

  it("erro ao subir → erro, SEM chamar a RPC e sem remover nada (não há objeto)", async () => {
    const { sb, chamadas } = fakeSb();
    const { deps, removidos } = fakeDeps({
      subir: async () => {
        throw new Error("Invalid key");
      },
    });
    const r = await gravarFotosPorCor(sb, [linha("a")], deps, {});
    expect(r[0].status).toBe("erro");
    expect(typeof r[0].mensagem).toBe("string");
    expect(chamadas).toEqual([]);
    expect(removidos).toEqual([]);
  });

  it.each([["image/heic"], [""], ["image/gif"], ["application/pdf"]])(
    "a compressão devolve '%s' → erro 'Formato não aceito…' e NADA sobe",
    async (tipo) => {
      const { sb, chamadas } = fakeSb();
      const { deps, subidos, removidos } = fakeDeps({
        comprimir: async (f) => new File([f], f.name, { type: tipo }),
      });
      const r = await gravarFotosPorCor(sb, [linha("a")], deps, {});
      expect(r[0].status).toBe("erro");
      expect(r[0].mensagem).toBe(TEXTO_FORMATO_NAO_ACEITO_GRAVACAO);
      expect(r[0].mensagem).toMatch(/^Formato não aceito/);
      expect(subidos).toEqual([]);
      expect(chamadas).toEqual([]);
      expect(removidos).toEqual([]);
    },
  );

  it.each([["image/jpeg"], ["image/png"], ["image/webp"]])(
    "aceita '%s' depois de comprimir",
    async (tipo) => {
      const { sb } = fakeSb();
      const { deps, subidos } = fakeDeps({
        comprimir: async (f) => new File([f], f.name, { type: tipo }),
      });
      const r = await gravarFotosPorCor(sb, [linha("a")], deps, {});
      expect(r[0].status).toBe("gravada");
      expect(subidos).toHaveLength(1);
    },
  );

  it("comprimir lança → erro daquela foto, nada sobe", async () => {
    const { sb, chamadas } = fakeSb();
    const { deps, subidos } = fakeDeps({
      comprimir: async () => {
        throw new Error("boom");
      },
    });
    const r = await gravarFotosPorCor(sb, [linha("a")], deps, {});
    expect(r[0].status).toBe("erro");
    expect(subidos).toEqual([]);
    expect(chamadas).toEqual([]);
  });

  it("remover que lança (ou rejeita) é ignorado: o status não muda", async () => {
    const { sb } = fakeSb(() => ({ data: "ja_tinha" }));
    const { deps } = fakeDeps({
      remover: async () => {
        throw new Error("storage fora do ar");
      },
    });
    const r = await gravarFotosPorCor(sb, [linha("a")], deps, {});
    expect(r[0].status).toBe("ja_tinha");
    expect(r[0].mensagem).toBeUndefined();
  });

  it("remover que lança no erro da RPC mantém a mensagem do erro da RPC", async () => {
    const { sb } = fakeSb(() => ({
      error: { code: "P0001", message: "mvf_modelo_invalido: modelo inexistente ou de outra loja" },
    }));
    const { deps } = fakeDeps({
      remover: async () => {
        throw new Error("storage fora do ar");
      },
    });
    const r = await gravarFotosPorCor(sb, [linha("a")], deps, {});
    expect(r[0]).toMatchObject({ status: "erro", mensagem: "Produto não encontrado nesta loja." });
  });

  it("linha sem o arquivo no lote → erro daquela foto, sem lançar", async () => {
    const { sb, chamadas } = fakeSb();
    const { deps } = fakeDeps();
    const sem = { ...linha("a"), arquivo: undefined } as unknown as LinhaComArquivo;
    const r = await gravarFotosPorCor(sb, [sem], deps, {});
    expect(r[0].status).toBe("erro");
    expect(chamadas).toEqual([]);
  });
});

describe("gravarFotosPorCor — assinatura do arquivo que a compressão devolveu como veio (M1)", () => {
  // `comprimirImagem` devolve o ARQUIVO ORIGINAL em qualquer falha (HEIC que o navegador não decodifica, JPEG corrompido,
  // sem canvas). Só nesse caso (mesma referência) a gravação lê os primeiros bytes e exige JPEG, PNG ou WEBP de verdade:
  // senão o arquivo subiria cru e viraria a foto da cor para sempre (o importador nunca sobrescreve).
  const ascii = (s: string): number[] => Array.from(s, (c) => c.charCodeAt(0));
  const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...ascii("JFIF"), 0x00];
  const PNG = [0x89, ...ascii("PNG"), 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d];
  const WEBP = [...ascii("RIFF"), 0x24, 0x00, 0x00, 0x00, ...ascii("WEBP"), ...ascii("VP8 ")];
  const HEIC = [0x00, 0x00, 0x00, 0x18, ...ascii("ftypheic"), 0x00, 0x00, 0x00, 0x00];
  const WAV = [...ascii("RIFF"), 0x24, 0x00, 0x00, 0x00, ...ascii("WAVE"), ...ascii("fmt ")];

  const arquivoDeBytes = (bytes: number[], nome: string, tipo = "image/jpeg"): File =>
    new File([new Uint8Array(bytes)], nome, { type: tipo });

  /** Linha cujo arquivo é o dado, e `comprimir` que o devolve do jeito que veio (o mesmo objeto). */
  async function gravarComo(arquivo: File, o: { sb?: ReturnType<typeof fakeSb> } = {}) {
    const { sb, chamadas } = o.sb ?? fakeSb();
    const f = fakeDeps({ comprimir: async (x) => x });
    const r = await gravarFotosPorCor(sb, [{ ...linha("a"), arquivo }], f.deps, {});
    return { r, chamadas, subidos: f.subidos, removidos: f.removidos };
  }

  afterEach(() => vi.unstubAllGlobals());

  it("HEIC (ftypheic) num arquivo chamado .jpg com tipo image/jpeg, devolvido sem comprimir → erro, e NADA sobe nem é gravado", async () => {
    const { r, chamadas, subidos, removidos } = await gravarComo(
      arquivoDeBytes(HEIC, "IMG_0001.jpg"),
    );
    expect(r[0].status).toBe("erro");
    expect(r[0].mensagem).toBe(TEXTO_FORMATO_NAO_ACEITO_GRAVACAO);
    expect(subidos).toEqual([]);
    expect(chamadas).toEqual([]);
    expect(removidos).toEqual([]);
  });

  it("cabeçalho JPEG válido, mesmo arquivo → gravada (sobe e grava)", async () => {
    const { r, chamadas, subidos } = await gravarComo(arquivoDeBytes(JPEG, "a.jpg"));
    expect(r[0].status).toBe("gravada");
    expect(subidos).toHaveLength(1);
    expect(chamadas).toHaveLength(1);
  });

  it.each([
    ["PNG", PNG, "image/png"],
    ["WEBP", WEBP, "image/webp"],
  ])("cabeçalho %s válido, mesmo arquivo → gravada", async (_nome, bytes, tipo) => {
    const { r, subidos } = await gravarComo(arquivoDeBytes(bytes, "a.bin", tipo));
    expect(r[0].status).toBe("gravada");
    expect(subidos).toHaveLength(1);
  });

  it("o mínimo de cada assinatura basta: JPEG com 3 bytes, PNG com 8 e WEBP com 12", async () => {
    for (const bytes of [JPEG.slice(0, 3), PNG.slice(0, 8), WEBP.slice(0, 12)]) {
      const { r } = await gravarComo(arquivoDeBytes(bytes, "a.jpg"));
      expect(r[0].status).toBe("gravada");
    }
  });

  it.each([
    ["arquivo vazio", []],
    ["JPEG cortado (só FF D8)", JPEG.slice(0, 2)],
    ["PNG cortado (7 dos 8 bytes)", PNG.slice(0, 7)],
    ["WEBP cortado (RIFF + tamanho, sem a palavra WEBP)", WEBP.slice(0, 8)],
    ["RIFF que não é WEBP (WAV)", WAV],
    ["texto qualquer", ascii("isto nao e uma foto")],
  ])("%s, mesmo arquivo → erro 'Formato não aceito', sem upload e sem RPC", async (_n, bytes) => {
    const { r, chamadas, subidos, removidos } = await gravarComo(arquivoDeBytes(bytes, "a.jpg"));
    expect(r[0].status).toBe("erro");
    expect(r[0].mensagem).toBe(TEXTO_FORMATO_NAO_ACEITO_GRAVACAO);
    expect(subidos).toEqual([]);
    expect(chamadas).toEqual([]);
    expect(removidos).toEqual([]);
  });

  it("a compressão devolveu OUTRO arquivo (o JPEG que o canvas gerou): não há conferência de assinatura", async () => {
    const { sb, chamadas } = fakeSb();
    const gerado = arquivoDeBytes(ascii("jpeg gerado pelo canvas"), "a.jpg");
    const f = fakeDeps({ comprimir: async () => gerado });
    const r = await gravarFotosPorCor(sb, [linha("a")], f.deps, {});
    expect(r[0].status).toBe("gravada");
    expect(f.subidos[0].arquivo).toBe(gerado);
    expect(chamadas).toHaveLength(1);
  });

  it("a leitura dos bytes LANÇA (slice, arrayBuffer) → erro com o mesmo texto; nada sobe e a função não rejeita", async () => {
    const semSlice = arquivoDeBytes(JPEG, "a.jpg");
    Object.defineProperty(semSlice, "slice", {
      value: () => {
        throw new Error("leitura falhou");
      },
    });
    const semBuffer = arquivoDeBytes(JPEG, "b.jpg");
    Object.defineProperty(semBuffer, "slice", {
      value: () => ({
        arrayBuffer: async () => {
          throw new Error("disco falhou");
        },
      }),
    });
    for (const arquivo of [semSlice, semBuffer]) {
      const { r, chamadas, subidos } = await gravarComo(arquivo);
      expect(r[0].status).toBe("erro");
      expect(r[0].mensagem).toBe(TEXTO_FORMATO_NAO_ACEITO_GRAVACAO);
      expect(subidos).toEqual([]);
      expect(chamadas).toEqual([]);
    }
  });

  it("sem Blob.arrayBuffer no ambiente, lê pelo FileReader (e a assinatura continua valendo)", async () => {
    class LeitorFalso {
      result: ArrayBuffer | null = null;
      error: unknown = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {}
      readAsArrayBuffer(parte: { bytes: number[] }) {
        this.result = new Uint8Array(parte.bytes).buffer;
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("FileReader", LeitorFalso);
    const comoFileReader = (bytes: number[], nome: string): File => {
      const f = arquivoDeBytes(bytes, nome);
      // O recorte não tem `arrayBuffer` (navegador antigo): só o FileReader sabe lê-lo.
      Object.defineProperty(f, "slice", { value: () => ({ bytes }) });
      return f;
    };
    expect((await gravarComo(comoFileReader(JPEG, "a.jpg"))).r[0].status).toBe("gravada");
    const heic = await gravarComo(comoFileReader(HEIC, "b.jpg"));
    expect(heic.r[0].status).toBe("erro");
    expect(heic.r[0].mensagem).toBe(TEXTO_FORMATO_NAO_ACEITO_GRAVACAO);
    expect(heic.subidos).toEqual([]);
  });

  it("no lote: o HEIC disfarçado vira erro, as outras fotos seguem e a ordem é a da entrada", async () => {
    const { sb, chamadas } = fakeSb();
    const f = fakeDeps({ comprimir: async (x) => x });
    const r = await gravarFotosPorCor(
      sb,
      [
        { ...linha("a"), arquivo: arquivoDeBytes(JPEG, "a.jpg") },
        { ...linha("b"), arquivo: arquivoDeBytes(HEIC, "b.jpg") },
        { ...linha("c"), arquivo: arquivoDeBytes(PNG, "c.png", "image/png") },
      ],
      f.deps,
      {},
    );
    expect(r.map((x) => [x.arquivoId, x.status])).toEqual([
      ["a", "gravada"],
      ["b", "erro"],
      ["c", "gravada"],
    ]);
    expect(chamadas).toHaveLength(2);
  });
});

describe("gravarFotosPorCor — várias fotos", () => {
  it("3 linhas com a do meio falhando: a 1ª e a 3ª gravam, a do meio é erro", async () => {
    const { sb } = fakeSb((args) =>
      args._variante_tecido_id === "vt-b"
        ? { error: { code: "P0001", message: "mvf_variante_invalida: x" } }
        : { data: "gravado" },
    );
    const { deps } = fakeDeps();
    const r = await gravarFotosPorCor(sb, [linha("a"), linha("b"), linha("c")], deps, {});
    expect(r.map((x) => x.status)).toEqual(["gravada", "erro", "gravada"]);
  });

  it("devolve na MESMA ordem da entrada, mesmo com produtos misturados e tempos diferentes", async () => {
    const { sb } = fakeSb();
    const atraso: Record<string, number> = { a: 15, b: 1, c: 8, d: 1, e: 4 };
    const { deps } = fakeDeps({
      subir: async (f, prefixo) => {
        await new Promise((res) => setTimeout(res, atraso[f.name.replace(".jpg", "")] ?? 1));
        return `${prefixo}/${f.name}`;
      },
    });
    const linhas = [
      linha("a", {
        alvo: {
          modeloId: "m1",
          varianteTecidoId: "vt-a",
          produtoVarianteId: null,
          corId: "c",
          corApelidoId: null,
        },
      }),
      linha("b", {
        alvo: {
          modeloId: "m2",
          varianteTecidoId: "vt-b",
          produtoVarianteId: null,
          corId: "c",
          corApelidoId: null,
        },
      }),
      linha("c", {
        alvo: {
          modeloId: "m1",
          varianteTecidoId: "vt-c",
          produtoVarianteId: null,
          corId: "c",
          corApelidoId: null,
        },
      }),
      linha("d", {
        alvo: {
          modeloId: "m3",
          varianteTecidoId: "vt-d",
          produtoVarianteId: null,
          corId: "c",
          corApelidoId: null,
        },
      }),
      linha("e", {
        alvo: {
          modeloId: "m2",
          varianteTecidoId: "vt-e",
          produtoVarianteId: null,
          corId: "c",
          corApelidoId: null,
        },
      }),
    ];
    const r = await gravarFotosPorCor(sb, linhas, deps, {});
    expect(r.map((x) => x.arquivoId)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("lista vazia → [] sem lançar", async () => {
    const { sb, chamadas } = fakeSb();
    const { deps } = fakeDeps();
    const progresso: [number, number][] = [];
    const r = await gravarFotosPorCor(sb, [], deps, {
      onProgresso: (f, t) => progresso.push([f, t]),
    });
    expect(r).toEqual([]);
    expect(chamadas).toEqual([]);
    expect(progresso.at(-1)).toEqual([0, 0]); // termina em (n, n), com n = 0
  });

  it("onProgresso termina em (n, n), cresce de 1 em 1 e nunca passa do total", async () => {
    const { sb } = fakeSb((args) =>
      args._variante_tecido_id === "vt-b"
        ? { error: { code: "P0001", message: "x" } }
        : { data: "gravado" },
    );
    const { deps } = fakeDeps();
    const progresso: [number, number][] = [];
    await gravarFotosPorCor(sb, [linha("a"), linha("b"), linha("c"), linha("d")], deps, {
      onProgresso: (f, t) => progresso.push([f, t]),
    });
    expect(progresso).toEqual([
      [1, 4],
      [2, 4],
      [3, 4],
      [4, 4],
    ]);
  });

  it("onProgresso que lança não derruba a gravação nem o resultado", async () => {
    const { sb, chamadas } = fakeSb();
    const { deps } = fakeDeps();
    const r = await gravarFotosPorCor(sb, [linha("a"), linha("b")], deps, {
      onProgresso: () => {
        throw new Error("tela caiu");
      },
    });
    expect(r.map((x) => x.status)).toEqual(["gravada", "gravada"]);
    expect(chamadas).toHaveLength(2);
  });

  it("nunca rejeita, nem com comprimir, subir, remover e a RPC falhando ao mesmo tempo", async () => {
    const sb = {
      rpc: async () => {
        throw new Error("rpc");
      },
    } as never;
    const { deps } = fakeDeps({
      comprimir: async () => {
        throw new Error("comprimir");
      },
      subir: async () => {
        throw new Error("subir");
      },
      remover: async () => {
        throw new Error("remover");
      },
    });
    await expect(gravarFotosPorCor(sb, [linha("a"), linha("b")], deps, {})).resolves.toHaveLength(
      2,
    );
  });

  describe("concorrência", () => {
    /** 8 produtos com 3 fotos cada; mede quantos produtos (e quantas fotos por produto) estão em voo ao mesmo tempo. */
    async function medir(concorrencia?: number) {
      const emVoo = new Map<string, number>();
      let maxProdutos = 0;
      let maxPorProduto = 0;
      const pausa = () => new Promise((res) => setTimeout(res, 2));
      const sb = {
        rpc: async (_fn: string, args: Record<string, unknown>) => {
          await pausa();
          const m = String(args._modelo_id);
          emVoo.set(m, (emVoo.get(m) ?? 0) - 1);
          if (emVoo.get(m) === 0) emVoo.delete(m);
          return { data: "gravado", error: null };
        },
      } as never;
      const { deps } = fakeDeps({
        comprimir: async (f) => {
          const m = f.name.split("__")[0];
          emVoo.set(m, (emVoo.get(m) ?? 0) + 1);
          maxProdutos = Math.max(maxProdutos, emVoo.size);
          maxPorProduto = Math.max(maxPorProduto, emVoo.get(m) ?? 0);
          await pausa();
          return new File([f], f.name, { type: "image/jpeg" });
        },
      });
      const linhas: LinhaComArquivo[] = [];
      for (let p = 1; p <= 8; p++) {
        for (let f = 1; f <= 3; f++) {
          const modeloId = `m${p}`;
          const id = `${modeloId}-${f}`;
          linhas.push({
            ...linha(id, {
              item: item({ modeloId }),
              alvo: {
                modeloId,
                varianteTecidoId: `vt-${id}`,
                produtoVarianteId: null,
                corId: "c",
                corApelidoId: null,
              },
            }),
            arquivo: new File(["x"], `${modeloId}__${f}.jpg`, { type: "image/jpeg" }),
          });
        }
      }
      const r = await gravarFotosPorCor(
        sb,
        linhas,
        deps,
        concorrencia === undefined ? {} : { concorrencia },
      );
      return { r, maxProdutos, maxPorProduto };
    }

    it("por padrão, no máximo 3 produtos em voo, e dentro de um produto uma foto por vez", async () => {
      const { r, maxProdutos, maxPorProduto } = await medir();
      expect(r).toHaveLength(24);
      expect(r.every((x) => x.status === "gravada")).toBe(true);
      expect(maxProdutos).toBe(3);
      expect(maxPorProduto).toBe(1);
    });

    it("respeita a concorrência pedida (2) e trata 0/NaN como 1", async () => {
      expect((await medir(2)).maxProdutos).toBe(2);
      expect((await medir(0)).maxProdutos).toBe(1);
      expect((await medir(Number.NaN)).maxProdutos).toBe(1);
    });
  });
});

describe("mensagemFotoCor", () => {
  const erro = (message: string, code?: string) => ({ message, code });

  it("mvf_variante_invalida → a cor não pertence mais ao produto", () => {
    expect(
      mensagemFotoCor(
        erro(
          "mvf_variante_invalida: variante inexistente ou que nao pertence a este produto",
          "P0001",
        ),
      ),
    ).toBe("A cor não pertence mais a este produto.");
    expect(
      mensagemFotoCor(
        erro("mvf_variante_invalida: produto de revenda usa produto_variante_id", "P0001"),
      ),
    ).toBe("A cor não pertence mais a este produto.");
  });

  it("mvf_modelo_invalido → produto não encontrado nesta loja", () => {
    expect(
      mensagemFotoCor(erro("mvf_modelo_invalido: modelo inexistente ou de outra loja", "P0001")),
    ).toBe("Produto não encontrado nesta loja.");
  });

  it("sem_permissao_pagina → sem permissão para editar o Planejamento ou o Desenvolvimento", () => {
    expect(
      mensagemFotoCor(
        erro("sem_permissao_pagina: criacao_planejamento|criacao_desenvolvimento", "42501"),
      ),
    ).toBe("Você não tem permissão para editar o Planejamento ou o Desenvolvimento.");
  });

  it("modulo_desligado: criacao → o módulo Criação está desligado", () => {
    expect(mensagemFotoCor(erro("modulo_desligado: criacao", "42501"))).toBe(
      "O módulo Criação está desligado nesta loja.",
    );
  });

  it("os 4 prefixos valem pela mensagem, mesmo sem o code e com o erro como texto", () => {
    expect(mensagemFotoCor(erro("mvf_modelo_invalido: x"))).toBe(
      "Produto não encontrado nesta loja.",
    );
    expect(mensagemFotoCor("modulo_desligado: criacao")).toBe(
      "O módulo Criação está desligado nesta loja.",
    );
  });

  it("demais casos: mensagemErro com o texto 'Falha ao gravar a foto.' de reserva", () => {
    expect(mensagemFotoCor(null)).toBe("Falha ao gravar a foto.");
    expect(mensagemFotoCor(undefined)).toBe("Falha ao gravar a foto.");
    expect(mensagemFotoCor({})).toBe("Falha ao gravar a foto.");
    // um erro conhecido do sistema continua traduzido pelo `mensagemErro`
    expect(mensagemFotoCor(new TypeError("Failed to fetch"))).toBe(
      "Falha de conexão. Verifique sua internet e tente novamente.",
    );
  });
});
