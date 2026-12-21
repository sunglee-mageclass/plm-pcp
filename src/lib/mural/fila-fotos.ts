// Mural — a FILA de assinaturas das fotos (correção 7d, item 2). Tudo PURO (sem DOM, sem React): quem usa é `MuralFoto`.
// Ao abrir "todas" o quadro tem centenas de peças perto da janela e cada foto pede uma URL assinada ao storage. Esta fila deixa no máximo `LIMITE_ASSINATURAS` (12) pedidos
// em andamento ao mesmo tempo; os demais esperam em fila (FIFO) e saem dela se a peça desmontar antes. Só vale para as fotos do Mural: `useSignedUrl`/`useFotoUrl` seguem
// iguais para o resto do sistema (a peça só chama o `useFotoUrl` quando a vez chega).
//
// A vaga volta de 3 jeitos: a peça avisa que acabou (`sair`, quando a URL chegou), a peça desmonta (`sair` no cleanup) ou passa o PRAZO (`TEMPO_MAXIMO_DA_VEZ_MS`).
// O prazo existe porque uma assinatura pode nunca devolver URL (objeto que não existe, PDF sem imagem-irmã) e o hook não diferencia "ainda assinando" de "não vai ter":
// sem ele, 12 fotos assim prenderiam a fila inteira. O custo é dos dois lados: foto que nunca assina segura a vaga por todo o prazo (12 delas seguram a fila por 5 s, lote
// após lote), e assinatura que de fato demora mais que o prazo deixa passar de 12 por um instante (a foto atrasada ainda aparece). 5 s: uma assinatura leva décimos de segundo.

/** Quantos pedidos de URL assinada de foto do Mural podem andar ao mesmo tempo. */
export const LIMITE_ASSINATURAS = 12;
/** Depois deste tempo com a vaga (contado da VEZ, não da entrada na fila), a vaga volta mesmo sem aviso. */
export const TEMPO_MAXIMO_DA_VEZ_MS = 5_000;

export type FichaDaFila = {
  /** A peça acabou (ou desmontou): devolve a vaga (se já tinha a vez) ou sai da fila (se ainda esperava). Pode ser chamada várias vezes. */
  sair: () => void;
};

export type FilaDeFotos = {
  /** Entra na fila. `aoChegarAVez` é chamada UMA vez, quando a vaga é dela (na hora, se houver vaga livre). */
  entrar: (aoChegarAVez: () => void) => FichaDaFila;
  /** Quantas já têm a vez (assinando agora). */
  emAndamento: () => number;
  /** Quantas esperam a vez. */
  naFila: () => number;
};

type Item = { aviso: () => void; estado: "espera" | "vez" | "fora"; relogio: ReturnType<typeof setTimeout> | undefined };

/** Cria uma fila própria (os testes usam a deles; o sistema usa `filaDeFotos`). Limite que não seja um número maior que zero vale 1. */
export function criarFilaDeFotos(limite: number = LIMITE_ASSINATURAS, tempoMaximoMs: number = TEMPO_MAXIMO_DA_VEZ_MS): FilaDeFotos {
  const maximo = Number.isFinite(limite) && limite >= 1 ? Math.floor(limite) : 1;
  const espera: Item[] = [];
  let ativos = 0;

  function sair(item: Item) {
    if (item.estado === "fora") return;
    if (item.estado === "vez") {
      clearTimeout(item.relogio);
      ativos -= 1;
    } else {
      const i = espera.indexOf(item);
      if (i >= 0) espera.splice(i, 1);
    }
    item.estado = "fora";
    chamarProximos();
  }

  function chamarProximos() {
    while (ativos < maximo && espera.length > 0) {
      const item = espera.shift() as Item;
      item.estado = "vez";
      ativos += 1;
      item.relogio = setTimeout(() => sair(item), tempoMaximoMs);
      item.aviso(); // pode chamar `sair` de volta (URL já em cache): o laço relê `ativos` a cada volta
    }
  }

  return {
    entrar(aoChegarAVez) {
      const item: Item = { aviso: aoChegarAVez, estado: "espera", relogio: undefined };
      espera.push(item);
      chamarProximos();
      return { sair: () => sair(item) };
    },
    emAndamento: () => ativos,
    naFila: () => espera.length,
  };
}

/** A fila das fotos do Mural (uma só para o sistema: o limite vale para o quadro todo). */
export const filaDeFotos: FilaDeFotos = criarFilaDeFotos();
