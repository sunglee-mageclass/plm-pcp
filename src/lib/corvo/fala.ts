/**
 * CORVO (Fase 1) — O QUE O CORVO DIZ (desenho §5.6/§5.7; plano T2): `falaDoCorvo` junta o estado do card (destinos da T1, itens
 * pendentes de cada passo, permissão da T2) numa fala pronta para a tela — contador, balão, blocos e o "pronto".
 *
 * PURO (zero React, zero Supabase; só `import type`): o hook da T5 monta o `EstadoCorvo` e a T6 só desenha o que sai daqui.
 * As frases do dono ficam LITERAIS (D6, `fraseItem`): se ele mandar mudar uma, muda aqui E no teste `corvo-fala.test.ts`.
 *
 * Blocos (cada um só existe com itens): `ordem` (fora do quadro), `explosao`, `destino` (o escolhido, ou o ★), `sair` ("Para sair desta etapa", Task 10C), `lancar` — nesta ordem.
 * O bloco ATIVO é o que destrava o próximo passo e dá o `contador` e o balão:
 *   fora do quadro → `ordem`; no quadro → `explosao` se pendente, senão o `destino` (mesmo com 0 itens: aí é "pronto"), senão `sair`, senão `lancar`.
 *   `sair` (R4(b)): o card está parado onde um campo obrigatório o segura e NÃO há destino em jogo (o teto é a última coluna do fluxo, ou adiante só há colunas
 *   manuais): os itens "Preencher: <campo>" chegam em `sairDaEtapa`. Com destino em jogo vale o bloco do destino, que já traz os mesmos campos.
 *   Fora do quadro `destinos`/`itensDestino`/`acaoDestino` são IGNORADOS (a pré-condição do `destinosDoCorvo` mora aqui, não lá).
 */
import type { AlvoCorvo } from "./alvos";
import type { DestinoCorvo, DestinosCorvo } from "./destinos";
import type { AcaoDrop } from "@/lib/kanban-auto";

/**
 * O corvo SABE o que diz? `ok` = todas as fontes chegaram. `conferindo` = alguma fonte ainda carrega; `falhou` = alguma fonte deu erro: nesses 2 o corvo não
 * afirma nada (sem contador, sem balão, sem "Pronto!", e a janela diz que está conferindo / que não conseguiu). `parcial` = quem não vê o Desenvolvimento: a
 * lista da Explosão não existe para essa pessoa, então o corvo mostra o que tem fonte confiável e não diz "Pronto!" (lista vazia não prova que nada falta).
 */
export type Conferencia = "ok" | "conferindo" | "falhou" | "parcial";

export type ItemFala = {
  key: string;
  label: string;
  alvo: AlvoCorvo;
  situacao: "pode" | "travado" | "sem_permissao";
  /** Em PT, só quando `situacao === "travado"` (a trava; a falta de permissão tem a frase própria). */
  motivo: string | null;
  /** Nomes de quem pode (até 3, da RPC da T3) — só usados quando `situacao === "sem_permissao"`. */
  quemPode: string[];
  /**
   * A permissão do item é de uma página em que o admin da loja NÃO passa (hoje o preço de venda; `itemSemBypassAdmin`): com a lista de nomes
   * vazia, "peça a um administrador da loja" seria falso. Omitido = false.
   */
  semAdminDaLoja?: boolean;
  /** Frase PRÓPRIA da falta de permissão (o Lacrado: nem a lista de nomes nem "administrador da loja" valem). Vence as frases de `fraseItem`. */
  frasePermissao?: string;
  /** Item vindo de CAMPO OBRIGATÓRIO da loja (Task 10C): o rótulo leva `PREFIXO_OBRIGATORIO` na janela e o balão o tira. Omitido = false. */
  obrigatorio?: boolean;
  /**
   * A consulta de "quem pode" ainda NÃO respondeu para este item (carregando, ou deu erro): lista de nomes vazia aqui não quer dizer "ninguém pode", então
   * `fraseItem` não manda pedir a um administrador. Omitido = a consulta respondeu (vazio é vazio de verdade).
   */
  quemPodeIncerto?: boolean;
};

export type BlocoFala = {
  id: "destino" | "explosao" | "ordem" | "lancar" | "sair";
  titulo: string;
  subtitulo: string;
  itens: ItemFala[];
};

export type EstadoCorvo = {
  fase: "fora_kanban" | "kanban" | "lancado";
  destinos: DestinosCorvo | null;
  destinoEscolhido: string | null;
  /** Itens do destino em jogo (o escolhido; antes de escolher, o do ★). */
  itensDestino: ItemFala[];
  /** `destinoDrop().acao` do destino em jogo (da T1). */
  acaoDestino: AcaoDrop | null;
  explosao: ItemFala[];
  ordem: ItemFala[];
  lancar: ItemFala[];
  /**
   * Task 10C (R4(b)): os campos obrigatórios que seguram o card ONDE ELE ESTÁ, quando não há destino em jogo (`DestinosCorvo.obrigNoLimite`, montados pelo `useCorvo`).
   * Omitido = `[]`. Só vira o bloco "Para sair desta etapa" no quadro e sem destino em jogo.
   */
  sairDaEtapa?: ItemFala[];
  silenciado: boolean;
  /** A REF acabou de ficar escrevível (a TRANSIÇÃO false→true é do `useCorvo`, T5). */
  refNaHora: boolean;
  /** O contador da última fala, para só falar quando ele muda (`null` = nunca falou). */
  contadorAnterior: number | null;
  /** Omitido = `ok`. */
  conferencia?: Conferencia;
};

export type FalaCorvo = {
  contador: number;
  balao: string | null;
  precisaEscolher: boolean;
  blocos: BlocoFala[];
  pronto: string | null;
  /** Omitido = `ok`. */
  conferencia?: Conferencia;
};

export const TEXTO_PERGUNTA = "Precisa de ajuda?";
export const TEXTO_PERGUNTA_SUB = "Te mostro o que falta para este card seguir.";
export const TEXTO_ESCOLHER = "Para qual coluna você quer levar o card?";
export const TEXTO_SILENCIAR = "Silenciar";
export const TEXTO_VOLTAR_FALAR = "Voltar a falar";
export const TEXTO_TROCAR_DESTINO = "trocar destino";
/** A janela e o mascote quando o corvo ainda não sabe (Menor 3): nunca "nada falta" nem "Não há nada pendente". */
export const TEXTO_CONFERINDO = "Estou conferindo o card. Em instantes mostro o que falta.";
export const TEXTO_NAO_CONSEGUI_CONFERIR = "Não consegui conferir agora. Tente de novo daqui a pouco.";
export const TEXTO_SEM_ACESSO_EXPLOSAO = "Você não vê o Desenvolvimento, então não consigo conferir o que falta para enviar à Explosão.";
/** Reabrir o lacrado: a permissão é a do botão (nem o administrador da loja a tem sozinho); sem nomes, porque a consulta de "quem pode" não a conhece. */
export const TEXTO_SEM_PERMISSAO_LACRADO = "Você não tem permissão para reabrir o Lacrado. Peça ao administrador do sistema ou a quem tem a permissão “Fechar/reabrir lacrado”.";

/** Item de campo obrigatório (Task 10C): "Preencher: NCM". O balão fala o rótulo SEM este prefixo ("Falta 1 para ir para …: NCM."). */
export const PREFIXO_OBRIGATORIO = "Preencher: ";
/** Subtítulo do bloco de destino quando algum item é de campo obrigatório: junta a Config da Loja dos requisitos e a dos obrigatórios. */
export const SUBTITULO_DESTINO_COM_OBRIGATORIO = "Campos obrigatórios e requisitos da Config da Loja";
/** Título do bloco do card segurado pelo campo obrigatório quando NÃO há destino em jogo (o balão fala "Falta 1 para sair desta etapa: NCM."). */
export const TITULO_SAIR_DA_ETAPA = "Para sair desta etapa";

const TEXTO_REF = "Agora é hora de escrever a REF.";
/** Máximo de nomes citados no balão antes do "e mais N". */
const MAX_NOMES_NO_BALAO = 3;
/** A RPC da T3 corta em 3 nomes; a frase do dono só existe para 0..3. */
const MAX_NOMES_NA_FRASE = 3;

/** "A" · "A e B" · "A, B e C" · "A, B, C e mais N" (sempre no máximo 3 nomes). */
function listaEmPt(labels: string[]): string {
  const n = labels.length;
  if (n <= MAX_NOMES_NO_BALAO) {
    if (n <= 1) return labels.join("");
    return `${labels.slice(0, -1).join(", ")} e ${labels[n - 1]}`;
  }
  return `${labels.slice(0, MAX_NOMES_NO_BALAO).join(", ")} e mais ${n - MAX_NOMES_NO_BALAO}`;
}

const rotuloItens = (n: number) => `${n} ${n === 1 ? "item" : "itens"}`;

/** O rótulo do item no BALÃO: o de campo obrigatório entra sem o "Preencher: " ("Falta 1 para ir para "X": NCM."). Na janela o item fica como está. */
const rotuloNoBalao = (i: ItemFala) => (i.obrigatorio && i.label.startsWith(PREFIXO_OBRIGATORIO) ? i.label.slice(PREFIXO_OBRIGATORIO.length) : i.label);

/** O balão fecha cada frase com o próprio ponto: o rótulo que já termina em "." (o texto do gate da Ordem, os do Lançar) perde o dele SÓ aqui. Na janela o item fica como está. */
const semPontoFinal = (rotulo: string) => rotulo.replace(/\.+\s*$/, "");

function bloco(id: BlocoFala["id"], titulo: string, subtitulo: string, itens: ItemFala[]): BlocoFala {
  return { id, titulo, subtitulo, itens };
}

/** O destino em jogo: o escolhido (em `seguir` ou `manuais`); sem escolha (ou escolha que sumiu) o ★ (1º de `seguir`); senão nenhum. */
function destinoEmJogo(e: EstadoCorvo): DestinoCorvo | null {
  if (!e.destinos) return null;
  if (e.destinoEscolhido) {
    const d = [...e.destinos.seguir, ...e.destinos.manuais].find((x) => x.key === e.destinoEscolhido);
    if (d) return d;
  }
  return e.destinos.seguir[0] ?? null;
}

/** "Pronto" do destino: só as ações que o quadro ACEITA; as de recusa nunca chegam aqui (a T1 as filtra) e não geram frase. */
function frasePronto(acao: AcaoDrop | null, label: string): string | null {
  const coluna = semPontoFinal(label); // o nome da coluna é texto livre da loja: "Sem. 2." não pode virar "Sem. 2.."
  switch (acao) {
    case "soltar":
    case "nada":
      return `Pronto! O card já está indo para ${coluna}.`;
    case "fixar":
      return `Pronto! Pode arrastar o card para ${coluna}.`;
    case "bloquear_faltando":
    case "bloquear_ja_cumprida":
    case "bloquear_obrigatorio": // campo obrigatório vazio segura o card (D9): recusa como as outras, sem frase de "pronto" (nunca "Pronto!" com campo obrigatório vazio)
    case "fora_do_fluxo":
    case null:
      return null;
  }
}

export function falaDoCorvo(e: EstadoCorvo): FalaCorvo {
  if (e.fase === "lancado") return { contador: 0, balao: null, precisaEscolher: false, blocos: [], pronto: null };
  const conferencia: Conferencia = e.conferencia ?? "ok";

  const noQuadro = e.fase === "kanban";
  const destino = noQuadro ? destinoEmJogo(e) : null;
  const itensDestino = noQuadro ? e.itensDestino : [];
  const itensSair = noQuadro && !destino ? (e.sairDaEtapa ?? []) : []; // com destino em jogo os mesmos campos já estão no bloco dele
  // pergunta com 2+ em `seguir`; e também quando `seguir` está VAZIO e só há `manuais` (T5, decisão do coordenador: a Config da Loja pode
  // deixar só saídas laterais, o corvo pergunta e lista os manuais — a janela não inventa lista própria)
  const nSeguir = e.destinos?.seguir.length ?? 0;
  const nManuais = e.destinos?.manuais.length ?? 0;
  const soManuais = nSeguir === 0 && nManuais > 0;
  const precisaEscolher = noQuadro && !e.destinoEscolhido && (nSeguir >= 2 || soManuais);

  const blocoOrdem = e.ordem.length > 0 ? bloco("ordem", "Para enviar a Ordem de Criação", rotuloItens(e.ordem.length), e.ordem) : null;
  const blocoExplosao = e.explosao.length > 0 ? bloco("explosao", "Para enviar à Explosão", rotuloItens(e.explosao.length), e.explosao) : null;
  const blocoDestino =
    destino && itensDestino.length > 0
      ? bloco(
        "destino", `Para ir para "${destino.label}"`,
        `${itensDestino.some((i) => i.obrigatorio) ? SUBTITULO_DESTINO_COM_OBRIGATORIO : "Pelos requisitos da Config da Loja"} · ${rotuloItens(itensDestino.length)}`, itensDestino,
      )
      : null;
  const blocoSair = itensSair.length > 0 ? bloco("sair", TITULO_SAIR_DA_ETAPA, rotuloItens(itensSair.length), itensSair) : null;
  const blocoLancar = e.lancar.length > 0 ? bloco("lancar", "Para lançar", rotuloItens(e.lancar.length), e.lancar) : null;

  // o bloco ATIVO: o que destrava o próximo passo
  let ativo: BlocoFala | null;
  let ativoDestino = false;
  if (!noQuadro) {
    ativo = blocoOrdem ?? blocoExplosao ?? blocoLancar;
  } else if (blocoExplosao) {
    ativo = blocoExplosao;
  } else if (destino) {
    ativo = blocoDestino; // null = o destino está sem pendência ("pronto")
    ativoDestino = true;
  } else {
    ativo = blocoSair ?? blocoLancar; // sem destino em jogo: o campo obrigatório que segura o card, depois o Lançar
    ativoDestino = soManuais && precisaEscolher; // sem ★ para falar dos itens: a pergunta "para qual coluna?" vem antes do resto
  }

  const contador = ativo ? ativo.itens.length : 0;
  const blocos = [blocoOrdem, blocoExplosao, blocoDestino, blocoSair, blocoLancar].filter((b): b is BlocoFala => b !== null);

  // "pronto": só quando nada falta no que destrava o próximo passo, há um destino e o usuário já sabe para onde vai — e SÓ com o corvo sabendo tudo
  // (carregando, com erro ou sem ver o Desenvolvimento, uma lista vazia não prova que nada falta)
  const pronto = conferencia === "ok" && noQuadro && destino && contador === 0 && !precisaEscolher ? frasePronto(e.acaoDestino, destino.label) : null;

  let balao: string | null = null;
  if (!e.silenciado) {
    if (e.refNaHora && contador === 0) {
      balao = TEXTO_REF; // evento (a transição é do hook): não espera o contador mudar
    } else if (contador !== e.contadorAnterior) {
      if (precisaEscolher && ativoDestino) {
        balao = soManuais
          ? `Este card pode ir para ${nManuais} ${nManuais === 1 ? "lugar" : "lugares"} (só movendo à mão). Toque em mim e me diga para onde vai!`
          : `Este card pode seguir para ${nSeguir} lugares. Toque em mim e me diga para onde vai!`;
      } else if (ativo && contador > 0) {
        const tituloCurto = ativo.titulo.replace(/^Para /, "");
        const labels = ativo.itens.map((i) => semPontoFinal(rotuloNoBalao(i)));
        balao = contador === 1 ? `Falta 1 para ${tituloCurto}: ${labels[0]}.` : `Faltam ${contador} para ${tituloCurto}: ${listaEmPt(labels)}.`;
      } else {
        balao = pronto;
      }
    }
  }

  // ainda não sabe / não conseguiu conferir: nada de número nem de balão (a janela diz o motivo e mantém a lista do que já se sabe)
  if (conferencia === "conferindo" || conferencia === "falhou") return { contador: 0, balao: null, precisaEscolher, blocos, pronto: null, conferencia };
  return { contador, balao, precisaEscolher, blocos, pronto, conferencia };
}

/** Os nomes citados: sem os vazios/só espaços e sem repetidos (sem diferenciar caixa), na ordem de chegada — ANTES do corte em 3. */
function nomesDistintos(nomes: string[]): string[] {
  const vistos = new Set<string>();
  const out: string[] = [];
  for (const bruto of nomes) {
    const nome = bruto.trim();
    if (!nome) continue;
    const chave = nome.toLowerCase();
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    out.push(nome);
  }
  return out;
}

/** A frase de um item no bloco: o que o usuário pode fazer, a trava, ou a frase do dono (D6) de quem pode no lugar dele. */
export function fraseItem(i: ItemFala): string {
  switch (i.situacao) {
    case "pode":
      return "você pode preencher";
    case "travado":
      return i.motivo ?? "travado";
    case "sem_permissao": {
      if (i.frasePermissao) return i.frasePermissao;
      const n = nomesDistintos(i.quemPode).slice(0, MAX_NOMES_NA_FRASE);
      switch (n.length) {
        case 0:
          // a consulta de "quem pode" ainda não respondeu (ou falhou): "ninguém pode" seria um palpite, e ele sairia errado por um instante
          if (i.quemPodeIncerto) return "Você não tem permissão para esse campo.";
          return i.semAdminDaLoja
            ? "Você não tem permissão para esse campo. Só o administrador do sistema pode liberar esse acesso."
            : "Você não tem permissão para esse campo. Peça a um administrador da loja.";
        case 1:
          return `Você não tem permissão para esse campo, mas ${n[0]} tem, pede para a ${n[0]}!`;
        case 2:
          return `Você não tem permissão para esse campo, mas ${n[0]} ou ${n[1]} podem, pede para uma das duas!`;
        default:
          return `Você não tem permissão para esse campo, mas ${n[0]}, ${n[1]} ou ${n[2]} podem, pede para uma delas!`;
      }
    }
  }
}
