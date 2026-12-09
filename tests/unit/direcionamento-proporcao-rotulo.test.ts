import { describe, expect, it } from "vitest";
import { ROTULO_PROPORCAO_VAZIA, rotuloProporcao, rotuloVetor } from "@/lib/direcionamento/proporcao-rotulo";

describe("rotuloVetor", () => {
  it("junta com ponto médio", () => {
    expect(rotuloVetor([1, 1, 2, 2, 1, 1])).toBe("1·1·2·2·1·1");
  });
  it("vazio/ausente => null", () => {
    expect(rotuloVetor([])).toBeNull();
    expect(rotuloVetor(null)).toBeNull();
    expect(rotuloVetor(undefined)).toBeNull();
  });
  it("mais de 6 tamanhos e valores sujos", () => {
    expect(rotuloVetor([1, 1, 2, 2, 1, 1, 1, 1])).toBe("1·1·2·2·1·1·1·1");
    expect(rotuloVetor([1, Number.NaN, 2.4])).toBe("1·0·2");
  });
});

describe("rotuloProporcao", () => {
  it("recebido → lido quando os vetores têm o mesmo tamanho", () => {
    expect(rotuloProporcao([9, 10, 21, 22, 9, 10], [1, 1, 2, 2, 1, 1])).toBe("recebido 9·10·21·22·9·10 → lido 1·1·2·2·1·1");
  });
  it("sem recebido, recebido vazio ou de outro tamanho => só lido", () => {
    expect(rotuloProporcao(null, [1, 2])).toBe("lido 1·2");
    expect(rotuloProporcao([0, 0], [1, 2])).toBe("lido 1·2");
    expect(rotuloProporcao([5, 5, 5], [1, 2])).toBe("lido 1·2");
  });
  it("sem proporção (ausente, vazia ou tudo 0) => null", () => {
    expect(rotuloProporcao([1, 2], undefined)).toBeNull();
    expect(rotuloProporcao([1, 2], [])).toBeNull();
    expect(rotuloProporcao([1, 2], [0, 0])).toBeNull();
  });
  it("mais de 6 tamanhos", () => {
    const r = [1, 2, 3, 4, 5, 6, 7];
    expect(rotuloProporcao(r, r)).toBe("recebido 1·2·3·4·5·6·7 → lido 1·2·3·4·5·6·7");
  });
});

describe("ROTULO_PROPORCAO_VAZIA (compat. do Romaneio impresso)", () => {
  it("é o travessão e nunca é um rótulo válido devolvido por rotuloProporcao", () => {
    expect(ROTULO_PROPORCAO_VAZIA).toBe("—");
    expect(rotuloProporcao([1, 2], [0, 0])).not.toBe(ROTULO_PROPORCAO_VAZIA);
    expect(rotuloProporcao([1, 2], [1, 2])).not.toBe(ROTULO_PROPORCAO_VAZIA);
  });
});
