// Mural — a FILA de assinaturas das fotos (correção 7d, item 2). Função pura (sem DOM, sem React): no máximo N pedidos de URL assinada ao mesmo tempo, o resto espera em
// fila (FIFO) e sai dela se a peça desmontar antes. A vaga volta quando a peça avisa que acabou (`sair`), quando ela desmonta ou, na pior hora, passado um PRAZO
// (uma assinatura que nunca devolve URL — objeto que não existe, PDF sem imagem-irmã — não pode prender a vaga para sempre).
import { describe, it, expect, vi, afterEach } from "vitest";
import { LIMITE_ASSINATURAS, TEMPO_MAXIMO_DA_VEZ_MS, criarFilaDeFotos, filaDeFotos, type FichaDaFila } from "@/lib/mural/fila-fotos";

afterEach(() => { vi.useRealTimers(); });

/** Entra `n` vezes e devolve, para cada entrada, a ficha e o registro de se já chegou a vez dela (e quantas vezes). */
function entrarVarias(fila: ReturnType<typeof criarFilaDeFotos>, n: number) {
  return Array.from({ length: n }, (_, i) => {
    const reg = { i, vezes: 0 };
    const ficha = fila.entrar(() => { reg.vezes += 1; });
    return { reg, ficha };
  });
}

describe("fila de fotos do Mural", () => {
  it("o limite é de 12 assinaturas ao mesmo tempo, o prazo é de 10 s, e existe uma fila do sistema com esse limite", () => {
    expect(LIMITE_ASSINATURAS).toBe(12);
    expect(TEMPO_MAXIMO_DA_VEZ_MS).toBe(10_000);
    expect(filaDeFotos.emAndamento()).toBe(0);
    expect(filaDeFotos.naFila()).toBe(0);
    const f = entrarVarias(filaDeFotos, 13);
    expect(filaDeFotos.emAndamento()).toBe(12);
    expect(filaDeFotos.naFila()).toBe(1);
    f.forEach((x) => x.ficha.sair());
    expect(filaDeFotos.emAndamento()).toBe(0);
    expect(filaDeFotos.naFila()).toBe(0);
  });

  it("até o limite a vez chega NA HORA (antes de `entrar` voltar); a seguinte espera", () => {
    const fila = criarFilaDeFotos(3, 1000);
    const f = entrarVarias(fila, 4);
    expect(f.map((x) => x.reg.vezes)).toEqual([1, 1, 1, 0]);
    expect(fila.emAndamento()).toBe(3);
    expect(fila.naFila()).toBe(1);
  });

  it("quando uma termina, a primeira da fila começa (FIFO), uma de cada vez", () => {
    const fila = criarFilaDeFotos(2, 1000);
    const f = entrarVarias(fila, 5); // 0 e 1 rodando; 2, 3, 4 esperando
    f[1].ficha.sair();
    expect(f.map((x) => x.reg.vezes)).toEqual([1, 1, 1, 0, 0]);
    f[0].ficha.sair();
    expect(f.map((x) => x.reg.vezes)).toEqual([1, 1, 1, 1, 0]);
    f[2].ficha.sair();
    expect(f.map((x) => x.reg.vezes)).toEqual([1, 1, 1, 1, 1]);
    expect(fila.emAndamento()).toBe(2);
    expect(fila.naFila()).toBe(0);
  });

  it("sair da fila antes da vez (a peça desmontou) a tira de lá: nunca é chamada e não ocupa vaga", () => {
    const fila = criarFilaDeFotos(1, 1000);
    const f = entrarVarias(fila, 4); // 0 roda; 1, 2, 3 esperam
    f[1].ficha.sair(); // desmontou na fila
    expect(fila.naFila()).toBe(2);
    expect(fila.emAndamento()).toBe(1);
    f[0].ficha.sair();
    expect(f.map((x) => x.reg.vezes)).toEqual([1, 0, 1, 0]); // a 1 foi pulada
    f[2].ficha.sair();
    expect(f.map((x) => x.reg.vezes)).toEqual([1, 0, 1, 1]);
    expect(f[1].reg.vezes).toBe(0);
  });

  it("sair é idempotente: sair duas vezes NÃO libera duas vagas", () => {
    const fila = criarFilaDeFotos(2, 1000);
    const f = entrarVarias(fila, 5);
    f[0].ficha.sair();
    f[0].ficha.sair();
    f[0].ficha.sair();
    expect(f.map((x) => x.reg.vezes)).toEqual([1, 1, 1, 0, 0]); // só UMA entrou no lugar
    expect(fila.emAndamento()).toBe(2);
    expect(fila.naFila()).toBe(2);
  });

  it("quem sai da fila e depois sai de novo (ou sai depois de ter tido a vez e sido dispensado) não mexe em mais nada", () => {
    const fila = criarFilaDeFotos(1, 1000);
    const f = entrarVarias(fila, 3);
    f[2].ficha.sair();
    f[2].ficha.sair();
    f[0].ficha.sair();
    f[0].ficha.sair();
    expect(f.map((x) => x.reg.vezes)).toEqual([1, 1, 0]);
    expect(fila.emAndamento()).toBe(1);
    expect(fila.naFila()).toBe(0);
  });

  it("PRAZO: quem fica com a vaga e nunca avisa a perde depois de 10 s, e a fila anda", () => {
    vi.useFakeTimers();
    const fila = criarFilaDeFotos(2, 10_000);
    const f = entrarVarias(fila, 4);
    expect(f.map((x) => x.reg.vezes)).toEqual([1, 1, 0, 0]);
    vi.advanceTimersByTime(9_999);
    expect(f.map((x) => x.reg.vezes)).toEqual([1, 1, 0, 0]); // ainda dentro do prazo
    vi.advanceTimersByTime(2);
    expect(f.map((x) => x.reg.vezes)).toEqual([1, 1, 1, 1]); // as duas vagas voltaram
    expect(fila.emAndamento()).toBe(2);
    vi.advanceTimersByTime(10_001);
    expect(fila.emAndamento()).toBe(0); // o prazo das duas seguintes também passou
    expect(fila.naFila()).toBe(0);
  });

  it("o prazo conta a partir da VEZ (não da entrada na fila) e sair antes dele cancela o relógio (não libera uma vaga que já é de outra)", () => {
    vi.useFakeTimers();
    const fila = criarFilaDeFotos(1, 10_000);
    const f = entrarVarias(fila, 2);
    vi.advanceTimersByTime(6_000);
    f[0].ficha.sair(); // a 1 começa aqui
    expect(f[1].reg.vezes).toBe(1);
    vi.advanceTimersByTime(6_000); // 12 s desde a entrada da 1, mas só 6 s de vez
    expect(fila.emAndamento()).toBe(1);
    vi.advanceTimersByTime(4_001);
    expect(fila.emAndamento()).toBe(0);
    // a 0 tinha o relógio dela cancelado ao sair: o fim do prazo antigo (10 s) não derrubou ninguém no meio
  });

  it("a ficha que já perdeu a vaga por prazo, ao sair depois, não libera de novo", () => {
    vi.useFakeTimers();
    const fila = criarFilaDeFotos(1, 1_000);
    const f = entrarVarias(fila, 3);
    vi.advanceTimersByTime(1_001); // 0 perdeu a vaga; 1 começou
    expect(f.map((x) => x.reg.vezes)).toEqual([1, 1, 0]);
    f[0].ficha.sair(); // atrasada: não pode tirar a vaga da 1
    expect(f.map((x) => x.reg.vezes)).toEqual([1, 1, 0]);
    expect(fila.emAndamento()).toBe(1);
  });

  it("a vez pode sair no próprio aviso (a peça já tinha URL em cache): a vaga volta na hora e a fila continua, sem passar do limite", () => {
    const fila = criarFilaDeFotos(1, 1000);
    const chamadas: number[] = [];
    const a: FichaDaFila = fila.entrar(() => { chamadas.push(0); });
    const b: FichaDaFila = fila.entrar(() => { chamadas.push(1); b.sair(); }); // acabou antes de voltar ao laço
    const c: FichaDaFila = fila.entrar(() => { chamadas.push(2); });
    expect(chamadas).toEqual([0]);
    a.sair();
    expect(chamadas).toEqual([0, 1, 2]);
    expect(fila.emAndamento()).toBe(1); // só a `c`
    expect(fila.naFila()).toBe(0);
    c.sair();
    expect(fila.emAndamento()).toBe(0);
  });

  it("limite zero ou inválido vale 1 (a fila nunca trava tudo)", () => {
    for (const lim of [0, -4, Number.NaN]) {
      const fila = criarFilaDeFotos(lim, 1000);
      const f = entrarVarias(fila, 2);
      expect(f.map((x) => x.reg.vezes)).toEqual([1, 0]);
    }
  });

  it("simulação com muitas entradas e saídas misturadas: nunca passa do limite e nunca deixa vaga parada com gente esperando", () => {
    const fila = criarFilaDeFotos(12, 10_000);
    let semente = 12345;
    const sorteio = (n: number) => { semente = (semente * 1103515245 + 12345) % 2147483648; return semente % n; };
    const vivas: Array<{ sair: () => void }> = [];
    let maximo = 0;
    for (let passo = 0; passo < 3000; passo++) {
      if (vivas.length === 0 || sorteio(100) < 55) vivas.push(fila.entrar(() => {}));
      else vivas.splice(sorteio(vivas.length), 1)[0].sair();
      maximo = Math.max(maximo, fila.emAndamento());
      expect(fila.emAndamento()).toBeLessThanOrEqual(12);
      if (fila.naFila() > 0) expect(fila.emAndamento()).toBe(12);
    }
    expect(maximo).toBe(12);
    vivas.forEach((v) => v.sair());
    expect(fila.emAndamento()).toBe(0);
    expect(fila.naFila()).toBe(0);
  });
});
