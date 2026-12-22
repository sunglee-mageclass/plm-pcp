// Mural — Task 15: os textos de recusa do banco (`mural_troca_*`, `mural_sem_permissao_autor`, `nao_encontrado: mural_pedido`) em PT-BR.
// O banco manda ASCII (`P0001`/`42501`/`P0002`; o PostgREST devolve P0002 como 500 e o texto com acento sumiria); a tela traduz em `erro-mensagem.ts`.
// `mensagemMural` é chamada de dentro de `mensagemErro`, ANTES dos ramos genéricos (o 42501 sem texto próprio e o "P0001 já vem em PT").
import { describe, it, expect } from "vitest";
import { TEXTOS_NAO_ENCONTRADO, mensagemErro, mensagemErroAoAprovar, mensagemMural } from "@/lib/erro-mensagem";
import { AVISO_PEGA } from "@/lib/mural/troca";

// A peça lacrada deixou de bloquear (Task 16E; migration 980000): o servidor nem levanta mais esse código, mas o texto fica caso um cliente velho o receba. NÃO é mais um `AVISO_PEGA`.
const TEXTO_LACRADO = "Peça lacrada: reabra o lacrado antes de pedir a troca de lançamento.";

const erro = (code: string, message: string) => ({ code, message });

describe("mensagemMural", () => {
  it("traduz os codigos de troca do Mural", () => {
    expect(mensagemMural("P0001", "mural_troca_integracao")).toBe("Esta peça já foi enviada à Integração. Desfaça o envio antes de pedir a troca.");
    expect(mensagemMural("P0001", "mural_troca_pendente_existe")).toBe("Esta peça já tem um pedido de troca esperando aprovação.");
    expect(mensagemMural("P0001", "mural_troca_card_mudou")).toBe("O card mudou desde o pedido. Peça a troca de novo.");
    expect(mensagemMural("P0001", "mural_troca_destino_invalido")).toBe("O lançamento de destino não existe mais. Peça a troca de novo.");
    expect(mensagemMural("P0001", "mural_troca_lacrado")).toBe(TEXTO_LACRADO);
    expect(mensagemMural("P0001", "mural_troca_lancado")).toBe(AVISO_PEGA.lancada);
    expect(mensagemMural("42501", "mural_sem_permissao_autor")).toBe("Só quem criou (ou um administrador) pode fazer isso.");
    expect(mensagemMural("P0001", "outro_erro")).toBeNull();
  });

  it("os 3 códigos que o teste acima não fixa também têm texto", () => {
    expect(mensagemMural("P0001", "mural_troca_destino_igual")).toBe("A peça já está nesse lançamento.");
    expect(mensagemMural("P0001", "mural_troca_ja_decidida")).toBe("Este pedido já foi decidido ou cancelado. Atualize o Mural.");
    expect(mensagemMural("P0001", "mural_troca_motivo_obrigatorio")).toBe("Escreva o motivo.");
  });

  it("casa pelo começo do texto (com ou sem detalhe depois), e só com o código certo do banco", () => {
    expect(mensagemMural("P0001", "  mural_troca_lacrado: detalhe  ")).toBe(TEXTO_LACRADO);
    expect(mensagemMural("P0001", "mural_troca_lacrado_outra_coisa")).toBeNull();   // prefixo de outro código: não é o mesmo código
    expect(mensagemMural("23505", "mural_troca_lacrado")).toBeNull();
    expect(mensagemMural("P0001", "mural_sem_permissao_autor")).toBeNull();         // o 42501 é do 42501
    expect(mensagemMural("42501", "mural_troca_lacrado")).toBeNull();
    expect(mensagemMural("P0001", "")).toBeNull();
  });

  it("todo texto sai em PT-BR (com acento) e nenhum devolve o código cru", () => {
    for (const c of ["card_mudou", "destino_igual", "destino_invalido", "integracao", "ja_decidida", "lacrado", "lancado", "motivo_obrigatorio", "pendente_existe"]) {
      const t = mensagemMural("P0001", `mural_troca_${c}`);
      expect(t, c).not.toBeNull();
      expect(t, c).not.toContain("mural_");
      expect(t, c).toMatch(/[ãáâéêíóôõúç]|\s/);
    }
  });
});

describe("mensagemMural — confirmar o resultado e a leitura de quem aprova (Task 16C)", () => {
  it("'sem resultado': pedido pendente ou cancelado não tem resultado para confirmar", () => {
    expect(mensagemMural("P0001", "mural_troca_sem_resultado")).toBe("Este pedido ainda não tem resultado para confirmar.");
    expect(mensagemErro(erro("P0001", "mural_troca_sem_resultado"))).toBe("Este pedido ainda não tem resultado para confirmar.");
    expect(mensagemMural("42501", "mural_troca_sem_resultado")).toBeNull();   // o código é do P0001
  });

  const PARA_QUEM_APROVA: Array<[string, string]> = [
    ["mural_troca_lacrado", "A peça foi lacrada depois do pedido. Recuse o pedido ou peça para reabrirem o lacrado."],
    ["mural_troca_lancado", "A peça já foi lançada. Recuse o pedido."],
    ["mural_troca_integracao", "A peça foi enviada à Integração depois do pedido. Recuse o pedido ou desfaça o envio."],
    ["mural_troca_card_mudou", "O card mudou de lugar depois do pedido. Recuse este pedido."],
    ["mural_troca_destino_invalido", "O lançamento de destino não existe mais. Recuse este pedido."],
  ];

  it("quem APROVA lê as 5 recusas com a saída dele; quem PEDE segue com o texto de antes (padrão)", () => {
    for (const [codigo, texto] of PARA_QUEM_APROVA) {
      expect(mensagemMural("P0001", codigo, "aprovar"), codigo).toBe(texto);
      expect(mensagemMural("P0001", codigo), codigo).toBe(mensagemMural("P0001", codigo, "pedir"));
      expect(mensagemMural("P0001", codigo), codigo).not.toBe(texto);
    }
    expect(mensagemMural("P0001", "mural_troca_card_mudou")).toBe("O card mudou desde o pedido. Peça a troca de novo.");
    expect(mensagemMural("P0001", "mural_troca_lacrado", "pedir")).toBe(TEXTO_LACRADO);
  });

  it("os outros códigos dizem o mesmo para os dois, e nenhum código estranho ganha texto", () => {
    for (const c of ["destino_igual", "ja_decidida", "motivo_obrigatorio", "pendente_existe", "sem_resultado"]) {
      expect(mensagemMural("P0001", `mural_troca_${c}`, "aprovar"), c).toBe(mensagemMural("P0001", `mural_troca_${c}`));
    }
    expect(mensagemMural("P0001", "mural_outra_coisa", "aprovar")).toBeNull();
    expect(mensagemMural("23505", "mural_troca_lacrado", "aprovar")).toBeNull();
    expect(mensagemMural("42501", "mural_sem_permissao_autor", "aprovar")).toBe("Só quem criou (ou um administrador) pode fazer isso.");
  });

  it("os textos de quem aprova saem em PT-BR sem o código cru, e dizem a saída (recusar o pedido ou desfazer o que travou)", () => {
    for (const [codigo, texto] of PARA_QUEM_APROVA) {
      expect(texto, codigo).not.toContain("mural_");
      expect(texto, codigo).toMatch(/Recuse/);
    }
  });

  it("mensagemErroAoAprovar usa o texto de quem aprova; o resto cai no mensagemErro de sempre (com o fallback)", () => {
    expect(mensagemErroAoAprovar(erro("P0001", "mural_troca_lancado"))).toBe("A peça já foi lançada. Recuse o pedido.");
    expect(mensagemErroAoAprovar(erro("P0001", "mural_troca_ja_decidida"))).toBe("Este pedido já foi decidido ou cancelado. Atualize o Mural.");
    expect(mensagemErroAoAprovar(erro("P0002", "nao_encontrado: mural_pedido"))).toBe(TEXTOS_NAO_ENCONTRADO.mural_pedido);
    expect(mensagemErroAoAprovar(erro("XX000", "x"), "Não foi possível aprovar a troca.")).toBe("Não foi possível aprovar a troca.");
    expect(mensagemErro(erro("P0001", "mural_troca_lancado"))).toBe(AVISO_PEGA.lancada);   // mensagemErro (de quem pede) não mudou
  });
});

describe("mensagemErro (Mural)", () => {
  it("mensagemErro usa mensagemMural e o P0002 do pedido tem texto", () => {
    expect(mensagemErro(erro("P0001", "mural_troca_lacrado"))).toBe(TEXTO_LACRADO);
    expect(mensagemErro(erro("P0001", "mural_troca_pendente_existe"))).toBe("Esta peça já tem um pedido de troca esperando aprovação.");
    // o motivo agora é obrigatório TAMBÉM ao pedir (Task 16E): a frase serve a quem pede e a quem recusa (não fala "da recusa")
    expect(mensagemErro(erro("P0001", "mural_troca_motivo_obrigatorio"))).toBe("Escreva o motivo.");
    expect(mensagemErro(erro("P0001", "mural_troca_motivo_obrigatorio"))).not.toContain("recusa");
    // 42501 com texto PRÓPRIO: sem isso cairia no "Você não tem permissão" genérico e esconderia o motivo (só o autor ou o admin cancela)
    expect(mensagemErro(erro("42501", "mural_sem_permissao_autor"))).toBe("Só quem criou (ou um administrador) pode fazer isso.");
    expect(mensagemErro(erro("P0002", "nao_encontrado: mural_pedido"))).toBe("Este pedido de troca não existe mais. Atualize o Mural.");
    expect(TEXTOS_NAO_ENCONTRADO.mural_pedido).toBe("Este pedido de troca não existe mais. Atualize o Mural.");
  });

  it("o card que sumiu (P0002 'modelo') segue com o texto de antes, e o erro de outra tela não vira texto do Mural", () => {
    expect(mensagemErro(erro("P0002", "nao_encontrado: modelo"))).toBe(TEXTOS_NAO_ENCONTRADO.modelo);
    expect(mensagemErro(erro("P0001", "Informe a Data de Lançamento."))).toBe("Informe a Data de Lançamento.");
    expect(mensagemErro(erro("P0001", "mural_outra_coisa"), "Erro ao pedir a troca.")).not.toContain("esperando aprovação");
  });

  it("uma recusa do Mural nunca vira o texto genérico da Integração/estoque (precedência)", () => {
    for (const c of ["card_mudou", "destino_igual", "destino_invalido", "integracao", "ja_decidida", "lacrado", "lancado", "motivo_obrigatorio", "pendente_existe"]) {
      expect(mensagemErro(erro("P0001", `mural_troca_${c}`)), c).toBe(mensagemMural("P0001", `mural_troca_${c}`));
    }
  });
});
