/**
 * Mural em Estilo & Engenharia — tipos do QUADRO. Contrato entre a montagem dos dados (Task 3: `EntradaMural` vem do banco), a função pura
 * de organização (`organizar.ts`) e a tela (Task 4+). Desenho: `docs/superpowers/specs/2026-12-21-mural-estilo-engenharia-design.md` § 5.2.
 *
 * Datas = texto `AAAA-MM-DD` (nunca `Date` com fuso). `semana` = o NÚMERO do lançamento guardado em texto ('1', '2'…); a tela mostra o NOME
 * configurável (`nomeLancamento`).
 */
import type { FontesFoto } from "@/lib/foto-principal";
import type { LancamentoOpcao } from "@/lib/lancamentos-opcoes";

export type OrigemMural = "interno" | "revenda" | "importado";

/**
 * A opção de permissão "Aprovar troca de lançamento" (página `criacao_mural`; `permissions-catalog.ts`). Quem a tem aprova ou recusa os pedidos de troca feitos no Mural, sem precisar editar o Planejamento
 * nem o Desenvolvimento; pedir a troca é OUTRA opção (`CHAVE_MOVER`). O servidor é a autoridade (`mural_decidir_troca`); a tela só mostra ou esconde os botões. A constante mora em `./permissoes`
 * (junto das outras 6 chaves do Mural); fica reexportada aqui porque a tela de Aprovações e os testes importam daqui.
 */
export { CHAVE_APROVAR_TROCA } from "./permissoes";

export type MuralCard = {
  id: string; nome: string; ref: string | null; origem: OrigemMural; versao: number;
  colecaoChave: string;            // "id:<uuid>" | "txt:<rótulo>"
  subcolecao: string | null; semana: string | null; artigoTecido1: string | null;
  reprovado: boolean; lacrado: boolean; lancado: boolean;
  /** `lacrado_em` CRU (timestamptz, ex.: "2026-02-04T23:30:00+00:00"): quem mostra formata em HORA LOCAL (`new Date(...)`), NUNCA `.slice(0, 10)` (o dia sairia no fuso do banco). */
  lacradoEm: string | null;
  dataLancamento: string | null; dataLancamentoReal: string | null;
  dataDesenhoTecnico: string | null; dataAprovacao: string | null; dataPiloto1: string | null;
  /**
   * Onde o card está nos kanbans (Task 16E; as linhas "Dev:" e "PL:" da peça): `status_desenvolvimento` = a CHAVE da coluna do kanban do Desenvolvimento e `status_etapa_pl` = a chave da etapa das
   * Etapas PL, ambas CRUAS (texto aparado, nulo se vazio). Quem escreve o NOME que a loja dá à coluna é `@/lib/mural/etapas` (a config da loja não vem na peça).
   */
  statusDesenvolvimento: string | null; statusEtapaPl: string | null;
  fontesFoto: FontesFoto; fotosReferencia: string[];
};

export type MuralColecao = {
  chave: string; id: string | null; nome: string; tipo: "poder_venda" | "orcamento" | null;
  semanasSoltas: string[]; datasSoltas: Record<string, string>;   // lançamentos sem subcoleção (orçamento, D20)
  /** Ano e mês do CADASTRO da coleção (`colecoes.ano_id`/`mes_id`), em texto: "AAAA-MM", "AAAA-00" (só o ano) ou null (sem ano). Só ordena a faixa quando nenhum lançamento tem data. */
  anoMesCadastro: string | null;
};

export type MuralSubcolecao = {
  id: string; colecaoId: string; nome: string; ordem: number; semanas: string[];
  datas: Record<string, string>; dataPadrao: string | null;   // semanas e datas já resolvidas (PV: semanas[] e datas_semanas; orçamento: colecao_semanas)
};

export type MuralVaga = {
  id: string; colecaoId: string; subcolecaoId: string | null; semana: string | null;
  grupo: "novidade" | "repeticao"; artigoId: string | null; nomeProvisorio: string | null; criadoPor: string | null; criadoPorNome: string | null;
};

/** As 5 cores do adesivo (o CHECK do banco, `mural_adesivos.cor`): o nome é a CHAVE gravada; o tom de cada uma é de `MURAL_ADESIVO_COR` (`chart-colors.ts`). */
export const CORES_ADESIVO = ["amarelo", "rosa", "azul", "verde", "laranja"] as const;
export type CorAdesivo = (typeof CORES_ADESIVO)[number];
/** O texto do adesivo: de 1 a 500 caracteres depois de aparado (o servidor confere de novo: `mural_adesivo_texto_vazio` / `_longo`). */
export const MAX_TEXTO_ADESIVO = 500;
/**
 * O tamanho do adesivo, em px do quadro a 100% (o servidor confere de novo: `mural_adesivo_invalido: tamanho`). Sem tamanho guardado (`largura`/`altura` nulas) vale o tamanho PADRÃO, fixo nas duas medidas (176 × 104; Task 12R3, rodada 1):
 * o texto que não couber ROLA dentro da nota, como numa nota com tamanho guardado, e editar o texto nunca muda o retângulo. A altura padrão é a de uma nota de 3 linhas de texto (20 de respiro + 13,75 do nome + 4 de margem + 3 × 19,25 de
 * linha = 95,5), subida ao múltiplo de 8 seguinte: 104, acima do mínimo de 96. É a MESMA medida que a nota desenha (`MuralAdesivoNota`) e que a conta de sobreposição usa (`sem-sobrepor`).
 */
export const ADESIVO_LARGURA_PADRAO = 176;
export const ADESIVO_ALTURA_PADRAO = 104;
export const ADESIVO_LARGURA_MIN = 128;
export const ADESIVO_LARGURA_MAX = 480;
export const ADESIVO_ALTURA_MIN = 96;
export const ADESIVO_ALTURA_MAX = 480;

/**
 * Um adesivo do quadro (Task 12; `mural_adesivos`). `subcolecaoId` nulo = a faixa da coleção (colado fora de qualquer painel, ou a subcoleção foi apagada no OTB: `SET NULL`). `x`/`y` são o canto de cima e à
 * esquerda do adesivo RELATIVO ao canto do painel (ou da faixa) em px do quadro sem zoom (`@/lib/mural/ancora`). `rev` é a versão otimista: toda edição manda a que viu (`P0409` se outra pessoa salvou no meio).
 * Só o autor ou o administrador edita e exclui; `autorId` pode ser nulo (usuário apagado).
 */
export type MuralAdesivo = {
  id: string; colecaoId: string; subcolecaoId: string | null; x: number; y: number; texto: string; cor: CorAdesivo;
  autorId: string | null; autorNome: string | null; rev: number;
  /** O tamanho que alguém escolheu (px do quadro a 100%): as duas nulas = o padrão (176 × 104, `ADESIVO_LARGURA_PADRAO` e `ADESIVO_ALTURA_PADRAO`); as duas preenchidas, inteiras e nos limites. */
  largura: number | null; altura: number | null;
  /**
   * Quando o adesivo foi criado (`criado_em`, texto como o banco manda). É a idade que decide quem fica onde está quando duas notas se sobrepõem no desenho (Task 12R3, rodada 1: a mais ANTIGA fica; empate: o `id`). `null` = a leitura não trouxe
   * (cache no formato antigo): conta como a mais antiga e o `id` desempata.
   */
  criadoEm: string | null;
};

/**
 * Uma foto de referência SUBIDA no Mural (Task 12B; `mural_referencias`: só as subidas, a foto de card nunca ganha linha). `subcolecaoId` nulo = a coleção sem subcoleção (o painel "Sem subcoleção"; também a de uma subcoleção
 * apagada no OTB: `SET NULL`). `path` = o arquivo no bucket `modelos` (`<loja>/mural/<coleção>/<uuid>-<nome>.<ext>`). `enviadoPorNome` pode ser nulo (usuário apagado). `criadoEm` = texto como o banco manda: a ordem das subidas.
 */
export type MuralReferencia = { id: string; colecaoId: string; subcolecaoId: string | null; path: string; enviadoPorNome: string | null; criadoEm: string };

/**
 * O arranjo das fotos de UM painel (`mural_referencias_arranjo`; uma linha por coleção + subcoleção): `ordem` = os caminhos na ordem escolhida, `escondidas` = os caminhos das fotos DE CARD escondidas do Mural, `rev` = a versão
 * otimista (o Salvar manda a que viu; `P0409` se outra pessoa salvou no meio). Painel sem linha = ninguém arrumou ainda (`rev` 0 ao gravar a 1ª vez).
 */
export type MuralArranjoReferencias = { colecaoId: string; subcolecaoId: string | null; ordem: string[]; escondidas: string[]; rev: number };

/**
 * A APARÊNCIA da faixa de uma coleção e do painel de uma subcoleção (Task 12C; `mural_aparencia`): cor de fundo, cor, fonte e tamanho do TÍTULO. Cada campo nulo = o padrão do sistema; as duas cores andam em par (as duas ou nenhuma).
 * `alvo` "faixa" é o título da coleção (sem subcoleção); "painel" é o de uma subcoleção, ou do painel "Sem subcoleção" (`subcolecaoId` nulo). `rev` é a versão otimista: gravar manda a que viu (`P0409` se outra pessoa gravou no meio).
 * A cor é `#rrggbb` minúsculo (o formato que o banco aceita); a fonte e o tamanho são as CHAVES de `FONTES_TITULO` e de `TAMANHOS_TITULO` (`@/lib/mural/aparencia`).
 */
export type AlvoAparencia = "faixa" | "painel";
export type TamanhoTitulo = "P" | "M" | "G" | "GG";
export type FonteTitulo = "outfit" | "figtree" | "playfair" | "cormorant" | "dm_serif" | "bodoni" | "bebas" | "caveat";
export type ValoresAparencia = { corFundo: string | null; corTitulo: string | null; fonteTitulo: FonteTitulo | null; tamanhoTitulo: TamanhoTitulo | null };
export type MuralAparencia = ValoresAparencia & { id: string; colecaoId: string; subcolecaoId: string | null; alvo: AlvoAparencia; rev: number };

export type EntradaMural = {
  colecoes: MuralColecao[]; subcolecoes: MuralSubcolecao[]; cards: MuralCard[]; vagas: MuralVaga[];
  artigos: Record<string, string>; lancamentos: LancamentoOpcao[]; mostrarReprovados: boolean;
  /**
   * Os ids das coleções com foto de referência SUBIDA e sem subcoleção (Task 12B, D25): o painel "Sem subcoleção" delas existe mesmo sem card, vaga ou lançamento solto lá (a foto subida não pode sumir da tela).
   * Opcional: quem monta a entrada sem fotos subidas (testes, cache de antes) não manda.
   */
  colecoesComFotoSolta?: string[];
};

export type FilaMural = {
  chave: string; tipo: "tecido" | "acabado" | "importado" | "sem_tecido"; artigoId: string | null; nome: string;
  cards: MuralCard[]; vagas: MuralVaga[];
};
export type GrupoMural = { filas: FilaMural[] };

export type BlocoMural = {
  chave: string; semana: string | null; titulo: string; data: string | null;
  tipo: "normal" | "fora_da_lista" | "sem_lancamento"; novidades: GrupoMural; repeticoes: GrupoMural;
};

export type PainelMural = {
  chave: string; subcolecaoId: string | null; nome: string;
  tipo: "cadastrada" | "nao_cadastrada" | "sem_subcolecao"; mes: string | null; blocos: BlocoMural[];
};

export type FaixaMural = { chave: string; colecaoId: string | null; nome: string; paineis: PainelMural[] };
