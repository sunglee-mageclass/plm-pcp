/**
 * Mural em Estilo & Engenharia — LEITURA dos dados do quadro (Parte 1). Desenho: `docs/superpowers/specs/2026-12-21-mural-estilo-engenharia-design.md` § 5.2.
 *
 * Duas camadas:
 *  1. `buscarMural(cliente, filtro)` — consultas DIRETAS (sem RPC, sem migration: D2; a RLS de loja já cobre), cada uma paginada por `buscarTodas`
 *     (o PostgREST corta em 1.000 linhas sem erro) e com `throw` em qualquer erro: um erro de carga NUNCA vira lista vazia
 *     (`docs/regras/colaboracao-e-carga.md`). Devolve o `BrutoMural`: linhas do banco, sem decisão nenhuma.
 *  2. `montarEntradaMural(bruto, mostrarReprovados)` — PURA. Transforma o bruto na `EntradaMural` que `organizarMural` espera:
 *     · card com `reprovado` já calculado (D3: `ehReprovado`; quem tira o reprovado do quadro é o `organizarMural`, conforme `mostrarReprovados`);
 *     · lançamentos da subcoleção JÁ resolvidos: PV = `semanas[]` + `datas_semanas`; ORÇAMENTO (D20) = `semanas[]` ∪ `colecao_semanas.semana`, datas de
 *       `colecao_semanas.data` (na cópia local as 13 subcoleções de orçamento têm `semanas[]` vazio: sem esta união todo card cairia em "fora da lista");
 *       `colecao_semanas` sem subcoleção vira `semanasSoltas`/`datasSoltas` da coleção;
 *     · `anoMesCadastro` da coleção ("AAAA-MM" / "AAAA-00" / null) a partir do embed `anos(ano)` + `meses(ordem)`: só ordena a faixa quando nenhum lançamento tem data;
 *     · SÓ as coleções do filtro: card de outra coleção é descartado aqui (o `organizarMural` mostra tudo o que recebe e inventaria uma faixa
 *       "Coleção sem nome").
 *
 * Coleção pelo RÓTULO (Modularidade, Parte 12): o select pede `colecoes(nome)` junto de `colecao`/`colecao_id` e as linhas passam por
 * `comRotuloColecaoLista`. Por isso a coleção só em TEXTO (sem `colecao_id`) NÃO é filtrada no banco por `colecao`: lê-se os cards sem `colecao_id`
 * e o filtro pelo rótulo é feito aqui, no cliente (regra do anti-drift: nenhum filtro cru por `colecao`). O custo é ler os cards "só texto" da loja,
 * que são poucos (e só quando o filtro tem texto).
 *
 * Datas = texto `AAAA-MM-DD` como vêm do banco (nunca `new Date()`). `lacrado_em` (timestamptz) passa CRU: quem mostra formata em HORA LOCAL de quem olha (`diaMesLocal`).
 * Pedidos de troca de lançamento (Parte 3): `buscarMural` lê TODOS os pendentes da loja (`mural_pedidos_troca`, `status = 'pendente'`, sem filtro de coleção: o quadro só precisa saber quais cards
 * têm pedido), por `buscarTodas`, e o erro SOBE (sem eles o quadro desenharia peças sem o contorno amarelo, calado). Entram no `BrutoMural` já como `PedidoTroca` (`pedidoDaLinha`: linha torta
 * também sobe); o índice por card (`pedidosPorModelo`) é de quem usa (`useMuralDados`) e NÃO entra na `EntradaMural`.
 * Os RESULTADOS NÃO CONFIRMADOS (Task 16C; migration 970000): numa 2ª consulta da loja inteira, `status IN ('aprovado','recusado') AND visto_em IS NULL` (o índice parcial
 * `mural_pedidos_troca_nao_visto_idx` cobre; poucas linhas: só o que quem pediu ainda não confirmou). A peça fica verde (aprovado) ou vermelha (recusado) e o painel mostra o resultado até a confirmação.
 * O erro dessa leitura SOBE também: sem ela o quadro esconderia, calado, o resultado que quem pediu espera.
 * Vagas (Parte 2, Task 10): `buscarMural` lê `mural_vagas` das coleções cadastradas do filtro (`.in("colecao_id", ids)`, ordem estável por `criado_em` e `id`, paginada) e devolve `MuralVaga` (`vagaDaLinha`: linha torta
 * SOBE, como o pedido de troca; a coleção só em texto não tem vaga, sem id para a FK). O tecido de cada vaga entra na leitura dos artigos (a fila só com vaga mostra o nome do tecido, não "Tecido sem nome").
 * `montarEntradaMural` ainda confere a coleção (o `organizarMural` inventaria uma faixa "Coleção sem nome" para vaga de fora do filtro) e tolera o `BrutoMural` de cache antigo sem `vagas`.
 * Adesivos (Parte 2, Task 12): `buscarMural` lê `mural_adesivos` das coleções cadastradas do filtro (`.in("colecao_id", ids)`, ordem estável por `criado_em` e `id`: o mais novo fica por cima, paginada) e devolve `MuralAdesivo`
 * (`adesivoDaLinha`: linha torta SOBE). Ficam FORA da `EntradaMural` (`montarEntradaMural` não os toca: a função pura de organização não os usa); `useMuralDados` os devolve ao lado.
 * Fotos de referência (Parte 2, Task 12B): `buscarMural` lê `mural_referencias` (as SUBIDAS no Mural, por `criado_em` e `id`) e `mural_referencias_arranjo` (a ordem, as escondidas e o `rev` de cada painel) das coleções cadastradas do filtro,
 * paginadas, com o erro SUBINDO (sem elas o painel mostraria só as fotos dos cards, calado). Ficam FORA da `EntradaMural` como os adesivos; a única coisa que a entrada leva delas é `colecoesComFotoSolta` (as coleções com foto subida sem
 * subcoleção: o painel "Sem subcoleção" delas existe mesmo sem peça; D25).
 * Aparência (Parte 2, Task 12C): `buscarMural` lê `mural_aparencia` das coleções cadastradas do filtro (`.in("colecao_id", ids)`, ordem por `colecao_id` e `id`, paginada) e devolve `MuralAparencia` (`aparenciaDaLinha`: linha torta SOBE; cor em
 * minúscula). Fica FORA da `EntradaMural` (a função pura de organização não a usa); `useMuralDados` a devolve ao lado e o quadro a pinta por um `<style>` (`cssDaAparencia`), sem redesenhar as peças.
 */
import { buscarTodas } from "@/lib/buscar-todas";
import { comRotuloColecaoLista, rotuloColecaoDoModelo } from "@/lib/colecao-rotulo";
import { espelhoFotoDoModelo } from "@/lib/foto-principal";
import {
  LANCAMENTOS_PADRAO, ehErroTabelaAusente, normalizarLancamentoOpcoes, numeroEmTexto, type LancamentoOpcao,
} from "@/lib/lancamentos-opcoes";
import { ehReprovado } from "@/lib/reprovado";
import { artigoTecido1DoEmbed, type ModeloTecidoEmbed } from "@/lib/tecido-principal";
import { FONTES_TITULO, TAMANHOS_TITULO, normalizarCor } from "./aparencia";
import {
  ADESIVO_ALTURA_MAX, ADESIVO_ALTURA_MIN, ADESIVO_LARGURA_MAX, ADESIVO_LARGURA_MIN, CORES_ADESIVO, MAX_TEXTO_ADESIVO,
  type AlvoAparencia, type CorAdesivo, type EntradaMural, type FonteTitulo, type MuralAdesivo, type MuralAparencia, type MuralArranjoReferencias, type MuralCard, type MuralColecao, type MuralReferencia, type MuralSubcolecao, type MuralVaga, type OrigemMural, type TamanhoTitulo,
} from "./tipos";
import { pedidoDaLinha, type PedidoTroca } from "./troca";

/**
 * As colunas do card, em 3 literais concatenados (o anti-drift da coleção lê o 1º literal e exige `colecoes(nome)` junto de `colecao`: o 1º tem de continuar
 * com os dois). O Tecido 1 vem pelo embed `modelo_tecidos` (`artigoTecido1DoEmbed`); a foto, pelas 4 colunas da hierarquia (`fotoPrincipal` decide, na tela).
 */
export const COLUNAS_MURAL =
  "id, nome, ref, ref_auto, origem, colecao, colecao_id, colecoes(nome), subcolecao, semana, versao, status_planejamento, status_desenvolvimento, " +
  "status_etapa_pl, lacrado, lacrado_em, lancado, data_lancamento, data_lancamento_real, data_desenho_tecnico, data_aprovacao, data_piloto1, " +
  "fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia, modelo_tecidos(artigo_id, numero, tipo)";

/**
 * As colunas do pedido de troca: as da própria tabela (os nomes de coleção e subcoleção são o retrato do pedido; nada de embed, que não acharia coleção só em texto). `visto_em` e `visto_por_nome`
 * (migration 970000, Task 16C): quando quem pediu confirmou o resultado, e quem foi. Banco sem a 970000 recusa a leitura: o site novo só vai depois do banco.
 */
export const COLUNAS_PEDIDO_TROCA =
  "id, modelo_id, de_colecao_nome, de_subcolecao_nome, de_semana, para_colecao_id, para_colecao_nome, para_subcolecao_id, para_subcolecao_nome, para_semana, " +
  "motivo, status, pedido_por, pedido_por_nome, pedido_em, decidido_por_nome, decidido_em, motivo_decisao, visto_em, visto_por_nome";

/** As colunas da vaga (`mural_vagas`; migration 20261231940000). O `tenant_id` não é lido: a RLS já isola a loja. */
export const COLUNAS_VAGA = "id, colecao_id, subcolecao_id, semana, grupo, artigo_id, nome_provisorio, criado_por, criado_por_nome, criado_em";

/** As colunas do adesivo (`mural_adesivos`; migrations 20261231950000 e, para `largura`/`altura`, 20261231990000; `criado_em` é da tabela desde a primeira). O `tenant_id` não é lido: a RLS já isola a loja. */
export const COLUNAS_ADESIVO = "id, colecao_id, subcolecao_id, x, y, texto, cor, autor_id, autor_nome, rev, largura, altura, criado_em";

/** As colunas da foto de referência subida (`mural_referencias`; migration 20261231950000). O `tenant_id` não é lido: a RLS já isola a loja. */
export const COLUNAS_REFERENCIA = "id, colecao_id, subcolecao_id, path, enviado_por_nome, criado_em";

/** As colunas do arranjo das fotos de um painel (`mural_referencias_arranjo`; migration 20261231950000). */
export const COLUNAS_ARRANJO_REFERENCIAS = "colecao_id, subcolecao_id, ordem, escondidas, rev";

/** As colunas da aparência de uma faixa ou de um painel (`mural_aparencia`; migration 20261231950000). O `tenant_id` e o autor não são lidos: a RLS já isola a loja e a janela não os mostra. */
export const COLUNAS_APARENCIA = "id, colecao_id, subcolecao_id, alvo, cor_fundo, cor_titulo, fonte_titulo, tamanho_titulo, rev";

/** As colunas da coleção do quadro: o ano (`anos.ano`) e o mês (`meses.ordem`, 1..12) do CADASTRO vêm por embed e só ordenam a faixa quando nenhum lançamento tem data. */
export const SELECT_COLECOES_MURAL = "id, nome, tipo, anos(ano), meses(ordem)";

/** O que a leitura usa do supabase-js (o cliente real entra por cast; o teste usa um falso). */
export type ClienteMural = { from: (tabela: string) => any };

/** O filtro de coleções do quadro: ids das cadastradas + rótulos das que existem só em texto (`modelos.colecao` sem `colecao_id`). */
export type FiltroMural = { colecaoIds: string[]; textos: string[] };

/** `anos`/`meses` = embed por FK (`colecoes.ano_id`/`mes_id`): objeto (to-one) ou null; a lista é aceita por segurança. Só o quadro os pede (`buscarMural`). */
type EmbedUm<T> = T | T[] | null;
export type LinhaColecaoMural = {
  id: string; nome: string; tipo: string | null;
  anos?: EmbedUm<{ ano: string | number | null }>; meses?: EmbedUm<{ ordem: number | null }>;
};
export type LinhaSemanaMural = { semana: string | number | null; data: string | null };
export type LinhaSemanaSolta = LinhaSemanaMural & { colecao_id: string };
export type LinhaSubcolecaoMural = {
  id: string; colecao_id: string; nome: string; ordem: number | null;
  semanas: Array<string | number> | null;            // integer[] no banco
  datas_semanas: Record<string, unknown> | null;     // jsonb { "<lançamento>": "AAAA-MM-DD" }
  data_lancamento: string | null;
  colecao_semanas: LinhaSemanaMural[] | null;        // embed: lançamentos da subcoleção na coleção de orçamento
};
export type LinhaModeloMural = {
  id: string; nome: string; ref: string | null; ref_auto: string | null; origem: string | null;
  colecao: string | null; colecao_id: string | null; colecoes?: unknown;
  subcolecao: string | null; semana: string | null; versao: number | null;
  status_planejamento: string | null; status_desenvolvimento: string | null; status_etapa_pl: string | null;
  lacrado: boolean | null; lacrado_em: string | null; lancado: boolean | null;
  data_lancamento: string | null; data_lancamento_real: string | null;
  data_desenho_tecnico: string | null; data_aprovacao: string | null; data_piloto1: string | null;
  fotos_modelo: string[] | null; croqui_url: string | null; desenho_tecnico_url: string | null; fotos_referencia: string[] | null;
  modelo_tecidos: ModeloTecidoEmbed[] | null;
};

/**
 * O que `buscarMural` leu, sem decisão nenhuma. `textos` = o filtro de coleções só-texto (aparado, sem repetir). `pedidos` = os pedidos de troca PENDENTES da loja inteira (não só das coleções do
 * filtro), do mais antigo ao mais novo. `resultados` = os pedidos APROVADOS ou RECUSADOS da loja inteira que quem pediu ainda não confirmou (`visto_em` nulo), do mais antigo ao mais novo.
 */
export type BrutoMural = {
  colecoes: LinhaColecaoMural[]; textos: string[];
  subcolecoes: LinhaSubcolecaoMural[]; semanasSoltas: LinhaSemanaSolta[];
  modelos: LinhaModeloMural[]; artigos: Array<{ id: string; nome: string | null }>; lancamentos: LancamentoOpcao[];
  pedidos: PedidoTroca[];
  resultados: PedidoTroca[];
  /** As vagas das coleções cadastradas do filtro (Task 10), da mais antiga à mais nova. Cache antigo pode não ter o campo: quem lê usa `?? []`. */
  vagas: MuralVaga[];
  /** Os adesivos das coleções cadastradas do filtro (Task 12), do mais antigo ao mais novo (o mais novo fica por cima). Cache antigo pode não ter o campo: quem lê usa `?? []`. */
  adesivos: MuralAdesivo[];
  /** As fotos de referência SUBIDAS no Mural das coleções cadastradas do filtro (Task 12B), da mais antiga à mais nova. Cache antigo pode não ter o campo: quem lê usa `?? []`. */
  referencias: MuralReferencia[];
  /** O arranjo (ordem, escondidas, `rev`) das fotos de cada painel das coleções cadastradas do filtro (Task 12B). Cache antigo pode não ter o campo: quem lê usa `?? []`. */
  arranjos: MuralArranjoReferencias[];
  /** A aparência (cores e letra do título) das faixas e dos painéis das coleções cadastradas do filtro (Task 12C), por coleção e id. Cache antigo pode não ter o campo: quem lê usa `?? []`. */
  aparencias: MuralAparencia[];
};

// ───────────────────────────── utilitários ─────────────────────────────
const collator = new Intl.Collator("pt-BR", { numeric: true });
const cmp = (a: string, b: string): number => collator.compare(a, b);

/** Texto aparado; vazio/nulo/tipo torto → null. */
const txt = (v: unknown): string | null => {
  const t = typeof v === "string" ? v.trim() : "";
  return t || null;
};
/** Valores aparados, sem vazios e sem repetição (ordem da 1ª aparição). */
const unicos = (l: readonly (string | null | undefined)[]): string[] => [...new Set(l.map(txt).filter((x): x is string => x !== null))];

const TAMANHO_BLOCO_ARTIGOS = 100;

const TIPOS_COLECAO = ["poder_venda", "orcamento"] as const;
const tipoDaColecao = (t: string | null | undefined): MuralColecao["tipo"] => (TIPOS_COLECAO as readonly string[]).includes(t ?? "") ? (t as MuralColecao["tipo"]) : null;

const chaveDoId = (id: string): string => `id:${id}`;
const chaveDoTexto = (rotulo: string): string => `txt:${rotulo}`;

/** Uma consulta paginada: `montar()` cria a consulta NOVA a cada página (o construtor do supabase-js não se reaproveita). */
const paginada = <T>(montar: () => any): Promise<T[]> => buscarTodas<T>((de, ate) => montar().range(de, ate));

/** A linha de `mural_vagas` como `MuralVaga`. Linha torta (sem id, sem coleção ou com grupo desconhecido) LANÇA: a vaga calada sumiria do quadro sem ninguém saber por quê. */
function vagaDaLinha(l: Record<string, unknown>): MuralVaga {
  const id = txt(l.id);
  const colecaoId = txt(l.colecao_id);
  const grupo = l.grupo;
  if (!id || !colecaoId || (grupo !== "novidade" && grupo !== "repeticao")) throw new Error("Vaga do Mural ilegível: a linha veio sem id, sem coleção ou com grupo desconhecido.");
  return {
    id, colecaoId, subcolecaoId: txt(l.subcolecao_id), semana: txt(l.semana), grupo,
    artigoId: txt(l.artigo_id), nomeProvisorio: txt(l.nome_provisorio), criadoPor: txt(l.criado_por), criadoPorNome: txt(l.criado_por_nome),
  };
}

/** A linha de `mural_adesivos` como `MuralAdesivo`. Linha torta (sem id ou coleção, cor fora da lista, posição, texto ou versão sem sentido) LANÇA: o adesivo calado sumiria do quadro sem ninguém saber por quê. */
function adesivoDaLinha(l: Record<string, unknown>): MuralAdesivo {
  const id = txt(l.id);
  const colecaoId = txt(l.colecao_id);
  const cor = (CORES_ADESIVO as readonly unknown[]).includes(l.cor) ? (l.cor as CorAdesivo) : null;
  const numero = (v: unknown): number => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : Number.NaN);   // `numeric` chega como número ou texto
  const x = numero(l.x), y = numero(l.y), rev = numero(l.rev);
  const texto = typeof l.texto === "string" && l.texto.trim() !== "" && l.texto.length <= MAX_TEXTO_ADESIVO * 2 ? l.texto : null;
  // o tamanho: as duas medidas nulas (o padrão; também a linha de antes da migration, sem as colunas) OU as duas inteiras e nos limites (o CHECK do banco; linha fora disso sobe, como as outras)
  const semMedida = (v: unknown): boolean => v === null || v === undefined;
  const larg = semMedida(l.largura) ? null : numero(l.largura), alt = semMedida(l.altura) ? null : numero(l.altura);
  const tamanhoOk = (larg === null && alt === null)
    || (larg !== null && alt !== null && Number.isInteger(larg) && Number.isInteger(alt)
      && larg >= ADESIVO_LARGURA_MIN && larg <= ADESIVO_LARGURA_MAX && alt >= ADESIVO_ALTURA_MIN && alt <= ADESIVO_ALTURA_MAX);
  if (!id || !colecaoId || !cor || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isInteger(rev) || rev < 1 || texto === null || !tamanhoOk) {
    throw new Error("Adesivo do Mural ilegível: a linha veio sem id, sem coleção, com cor, posição, texto, versão ou tamanho sem sentido.");
  }
  return { id, colecaoId, subcolecaoId: txt(l.subcolecao_id), x, y, texto, cor, autorId: txt(l.autor_id), autorNome: txt(l.autor_nome), rev, largura: larg, altura: alt, criadoEm: txt(l.criado_em) };
}

/** A linha de `mural_referencias` como `MuralReferencia`. Linha torta (sem id, coleção ou caminho) LANÇA: a foto calada sumiria do painel sem ninguém saber por quê. */
function referenciaDaLinha(l: Record<string, unknown>): MuralReferencia {
  const id = txt(l.id);
  const colecaoId = txt(l.colecao_id);
  const path = txt(l.path);
  const criadoEm = txt(l.criado_em);
  if (!id || !colecaoId || !path || !criadoEm) throw new Error("Foto de referência do Mural ilegível: a linha veio sem id, sem coleção, sem caminho ou sem data.");
  return { id, colecaoId, subcolecaoId: txt(l.subcolecao_id), path, enviadoPorNome: txt(l.enviado_por_nome), criadoEm };
}

/** Lista de caminhos do banco (`text[]`): só texto aparado, sem vazios. Que não seja lista (ou tenha item que não é texto) é linha torta: LANÇA. */
function caminhosDaLinha(v: unknown): string[] {
  if (v === null || v === undefined) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new Error("Arranjo das fotos do Mural ilegível: a lista de caminhos veio torta.");
  return (v as string[]).map((x) => x.trim()).filter((x) => x !== "");
}

/** A linha de `mural_referencias_arranjo` como `MuralArranjoReferencias`. Linha torta (sem coleção, lista torta ou versão sem sentido) LANÇA: errar o `rev` faria o Salvar sobrescrever a arrumação de outra pessoa. */
function arranjoDaLinha(l: Record<string, unknown>): MuralArranjoReferencias {
  const colecaoId = txt(l.colecao_id);
  const rev = typeof l.rev === "number" || (typeof l.rev === "string" && l.rev.trim() !== "") ? Number(l.rev) : Number.NaN;
  if (!colecaoId || !Number.isInteger(rev) || rev < 1) throw new Error("Arranjo das fotos do Mural ilegível: a linha veio sem coleção ou com versão sem sentido.");
  return { colecaoId, subcolecaoId: txt(l.subcolecao_id), ordem: caminhosDaLinha(l.ordem), escondidas: caminhosDaLinha(l.escondidas), rev };
}

/** Uma cor da aparência do banco: vazia = sem cor; `#rrggbb` (qualquer caixa) vira minúscula. Valor que não é cor LANÇA (o CHECK do banco garante; linha torta sumiria com o fundo sem ninguém saber por quê). */
function corDaLinha(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const cor = typeof v === "string" ? normalizarCor(v) : null;
  if (cor === null) throw new Error("Aparência do Mural ilegível: uma cor veio fora do formato #rrggbb.");
  return cor;
}

/** A linha de `mural_aparencia` como `MuralAparencia`. Linha torta (sem id ou coleção, alvo desconhecido, cor, fonte ou tamanho fora da lista, versão sem sentido) LANÇA: errar o `rev` faria o Salvar sobrescrever a aparência de outra pessoa. */
function aparenciaDaLinha(l: Record<string, unknown>): MuralAparencia {
  const id = txt(l.id);
  const colecaoId = txt(l.colecao_id);
  const alvo: AlvoAparencia | null = l.alvo === "faixa" || l.alvo === "painel" ? l.alvo : null;
  const rev = typeof l.rev === "number" || (typeof l.rev === "string" && l.rev.trim() !== "") ? Number(l.rev) : Number.NaN;
  if (!id || !colecaoId || !alvo || !Number.isInteger(rev) || rev < 1) throw new Error("Aparência do Mural ilegível: a linha veio sem id, sem coleção, com alvo desconhecido ou com versão sem sentido.");
  const semFonte = l.fonte_titulo === null || l.fonte_titulo === undefined;
  const fonteTitulo: FonteTitulo | null = semFonte ? null : FONTES_TITULO.find((f) => f.chave === l.fonte_titulo)?.chave ?? null;
  if (!semFonte && fonteTitulo === null) throw new Error("Aparência do Mural ilegível: a fonte do título veio fora da lista.");
  const semTamanho = l.tamanho_titulo === null || l.tamanho_titulo === undefined;
  const tamanhoTitulo: TamanhoTitulo | null = semTamanho ? null : typeof l.tamanho_titulo === "string" && Object.prototype.hasOwnProperty.call(TAMANHOS_TITULO[alvo], l.tamanho_titulo) ? (l.tamanho_titulo as TamanhoTitulo) : null;
  if (!semTamanho && tamanhoTitulo === null) throw new Error("Aparência do Mural ilegível: o tamanho do título veio fora da lista.");
  return { id, colecaoId, subcolecaoId: txt(l.subcolecao_id), alvo, corFundo: corDaLinha(l.cor_fundo), corTitulo: corDaLinha(l.cor_titulo), fonteTitulo, tamanhoTitulo, rev };
}

// ───────────────────────────── leitura ─────────────────────────────
async function buscarLancamentos(cliente: ClienteMural): Promise<LancamentoOpcao[]> {
  const { data, error } = await cliente.from("lancamento_opcoes").select("id, numero, nome").order("numero");
  if (error) {
    if (ehErroTabelaAusente(error)) return [...LANCAMENTOS_PADRAO];   // banco sem a tabela: o padrão 1..5 (só leitura), como o resto do sistema
    throw error;
  }
  return normalizarLancamentoOpcoes(data);
}

async function buscarArtigos(cliente: ClienteMural, ids: string[]): Promise<BrutoMural["artigos"]> {
  const blocos: string[][] = [];
  for (let i = 0; i < ids.length; i += TAMANHO_BLOCO_ARTIGOS) blocos.push(ids.slice(i, i + TAMANHO_BLOCO_ARTIGOS));
  const lidos = await Promise.all(blocos.map((bloco) =>
    paginada<{ id: string; nome: string | null }>(() => cliente.from("artigos").select("id, nome").in("id", bloco).order("id"))));
  return lidos.flat();
}

/** Lê tudo o que o quadro precisa para as coleções do filtro. Qualquer erro de consulta é LANÇADO (nunca vira lista vazia). */
export async function buscarMural(cliente: ClienteMural, filtro: FiltroMural): Promise<BrutoMural> {
  const ids = unicos(filtro.colecaoIds);
  const textos = unicos(filtro.textos);
  if (ids.length === 0 && textos.length === 0) {
    return { colecoes: [], textos: [], subcolecoes: [], semanasSoltas: [], modelos: [], artigos: [], lancamentos: [], pedidos: [], resultados: [], vagas: [], adesivos: [], referencias: [], arranjos: [], aparencias: [] };
  }
  const vazio = <T>(): Promise<T[]> => Promise.resolve([]);   // lista vazia PEDIDA (filtro sem ids/textos), nunca resposta de consulta que falhou

  const [colecoes, subcolecoes, semanasSoltas, modelosPorId, modelosSoTexto, lancamentos, linhasPedidos, linhasResultados, linhasVagas, linhasAdesivos, linhasReferencias, linhasArranjos, linhasAparencia] = await Promise.all([
    ids.length === 0 ? vazio<LinhaColecaoMural>()
      : paginada<LinhaColecaoMural>(() => cliente.from("colecoes").select(SELECT_COLECOES_MURAL).in("id", ids).order("nome").order("id")),
    ids.length === 0 ? vazio<LinhaSubcolecaoMural>()
      : paginada<LinhaSubcolecaoMural>(() => cliente.from("colecao_subcolecoes")
        .select("id, colecao_id, nome, ordem, semanas, datas_semanas, data_lancamento, colecao_semanas(semana, data)")
        .in("colecao_id", ids).order("ordem").order("id")),
    ids.length === 0 ? vazio<LinhaSemanaSolta & { id: string }>()
      : paginada<LinhaSemanaSolta & { id: string }>(() => cliente.from("colecao_semanas")
        .select("id, colecao_id, semana, data")
        .in("colecao_id", ids).is("subcolecao_id", null).order("colecao_id").order("id")),
    ids.length === 0 ? vazio<LinhaModeloMural>()
      : paginada<LinhaModeloMural>(() => cliente.from("modelos").select(COLUNAS_MURAL).in("colecao_id", ids).order("id")),
    textos.length === 0 ? vazio<LinhaModeloMural>()
      : paginada<LinhaModeloMural>(() => cliente.from("modelos").select(COLUNAS_MURAL).is("colecao_id", null).order("id")),
    buscarLancamentos(cliente),
    // a loja inteira, só os pendentes: a RLS já isola a loja; o índice por (loja, status) cobre o filtro
    paginada<Record<string, unknown>>(() => cliente.from("mural_pedidos_troca").select(COLUNAS_PEDIDO_TROCA).eq("status", "pendente").order("pedido_em").order("id")),
    // os resultados que quem pediu ainda não confirmou (o índice parcial por loja cobre o filtro): a peça fica verde ou vermelha até a confirmação
    paginada<Record<string, unknown>>(() => cliente.from("mural_pedidos_troca").select(COLUNAS_PEDIDO_TROCA).in("status", ["aprovado", "recusado"]).is("visto_em", null).order("pedido_em").order("id")),
    // as vagas das coleções cadastradas (a coleção só em texto não tem id para a FK): a ordem estável é a da criação
    ids.length === 0 ? vazio<Record<string, unknown>>()
      : paginada<Record<string, unknown>>(() => cliente.from("mural_vagas").select(COLUNAS_VAGA).in("colecao_id", ids).order("criado_em").order("id")),
    // os adesivos das coleções cadastradas, do mais antigo ao mais novo (a ordem do DOM é a de quem fica por cima)
    ids.length === 0 ? vazio<Record<string, unknown>>()
      : paginada<Record<string, unknown>>(() => cliente.from("mural_adesivos").select(COLUNAS_ADESIVO).in("colecao_id", ids).order("criado_em").order("id")),
    // as fotos de referência subidas e o arranjo de cada painel (Task 12B), das coleções cadastradas: a ordem das subidas é a da criação
    ids.length === 0 ? vazio<Record<string, unknown>>()
      : paginada<Record<string, unknown>>(() => cliente.from("mural_referencias").select(COLUNAS_REFERENCIA).in("colecao_id", ids).order("criado_em").order("id")),
    ids.length === 0 ? vazio<Record<string, unknown>>()
      : paginada<Record<string, unknown>>(() => cliente.from("mural_referencias_arranjo").select(COLUNAS_ARRANJO_REFERENCIAS).in("colecao_id", ids).order("colecao_id").order("id")),
    // a aparência (cores e letra do título) de cada faixa e painel das coleções cadastradas (Task 12C): ordem estável por coleção e id
    ids.length === 0 ? vazio<Record<string, unknown>>()
      : paginada<Record<string, unknown>>(() => cliente.from("mural_aparencia").select(COLUNAS_APARENCIA).in("colecao_id", ids).order("colecao_id").order("id")),
  ]);
  const vagas = linhasVagas.map(vagaDaLinha);
  const adesivos = linhasAdesivos.map(adesivoDaLinha);
  const referencias = linhasReferencias.map(referenciaDaLinha);
  const arranjos = linhasArranjos.map(arranjoDaLinha);
  const aparencias = linhasAparencia.map(aparenciaDaLinha);

  // Coleção só em texto: o filtro é pelo RÓTULO (texto aparado), no cliente — nunca `.in("colecao", …)` no banco.
  const escolhidos = new Set(textos);
  const doTexto = comRotuloColecaoLista(modelosSoTexto).filter((m) => m.colecao !== null && escolhidos.has(m.colecao));
  const modelos = [...comRotuloColecaoLista(modelosPorId), ...doTexto];

  // os tecidos usados pelas peças (Tecido 1) e pelas vagas
  const artigos = await buscarArtigos(cliente, unicos([...modelos.map((m) => artigoTecido1DoEmbed(m.modelo_tecidos)), ...vagas.map((v) => v.artigoId)]).sort());
  return { colecoes, textos, subcolecoes, semanasSoltas, modelos, artigos, lancamentos, pedidos: linhasPedidos.map(pedidoDaLinha), resultados: linhasResultados.map(pedidoDaLinha), vagas, adesivos, referencias, arranjos, aparencias };
}

/**
 * As coleções que o filtro do quadro pode escolher: as cadastradas (`colecoes`, por nome) e depois as que existem só em texto (cards sem `colecao_id`,
 * pelo rótulo aparado, sem repetir). `semanasSoltas`/`datasSoltas` saem vazias (a estrutura entra em `montarEntradaMural`). Erro de consulta é lançado.
 */
export async function opcoesDeColecao(cliente: ClienteMural): Promise<MuralColecao[]> {
  const [colecoes, soTexto] = await Promise.all([
    paginada<LinhaColecaoMural>(() => cliente.from("colecoes").select("id, nome, tipo").order("nome").order("id")),
    paginada<Pick<LinhaModeloMural, "id" | "colecao" | "colecao_id" | "colecoes">>(() =>
      cliente.from("modelos").select("id, colecao, colecao_id, colecoes(nome)").is("colecao_id", null).order("id")),
  ]);
  const cadastradas: MuralColecao[] = [...colecoes]
    .sort((a, b) => cmp(a.nome, b.nome) || cmp(a.id, b.id))
    .map((c) => ({ chave: chaveDoId(c.id), id: c.id, nome: c.nome, tipo: tipoDaColecao(c.tipo), semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null }));
  const rotulos = unicos(comRotuloColecaoLista(soTexto).map((m) => m.colecao)).sort(cmp);
  const apenasTexto: MuralColecao[] = rotulos.map((r) => ({ chave: chaveDoTexto(r), id: null, nome: r, tipo: null, semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null }));
  return [...cadastradas, ...apenasTexto];
}

// ───────────────────────────── montagem (pura) ─────────────────────────────
const origemDoCard = (o: string | null | undefined): OrigemMural => (o === "revenda" || o === "importado" ? o : "interno");

/** O objeto `{ "<lançamento>": "AAAA-MM-DD" }` (jsonb) só com chave e data válidas, chave em texto aparado. */
function datasDoJsonb(j: Record<string, unknown> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!j || typeof j !== "object") return out;
  for (const [k, v] of Object.entries(j)) {
    const semana = numeroEmTexto(k);
    const data = txt(v);
    if (semana && data) out[semana] = data;
  }
  return out;
}

/** O embed do PostgREST de uma FK to-one chega como objeto; aceita lista de um (o 1º) e qualquer outra coisa vira null. */
const umEmbed = <T>(v: EmbedUm<T> | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

/**
 * O ano e mês do cadastro da coleção como texto: "AAAA-MM" (mês de 1 dígito com zero à esquerda), "AAAA-00" (ano sem mês) ou null (sem ano).
 * Ano = 4 dígitos (`anos.ano` aparado); mês = `meses.ordem` de 1 a 12 (o nome do mês é rótulo editável da loja, a ordem é a identidade). Texto puro.
 */
export function anoMesDoCadastro(c: Pick<LinhaColecaoMural, "anos" | "meses">): string | null {
  const ano = /^\d{4}$/.exec(String(umEmbed(c.anos)?.ano ?? "").trim())?.[0];
  if (!ano) return null;
  const ordem = Number(umEmbed(c.meses)?.ordem);
  const mes = Number.isInteger(ordem) && ordem >= 1 && ordem <= 12 ? String(ordem).padStart(2, "0") : "00";
  return `${ano}-${mes}`;
}

function montarSubcolecao(s: LinhaSubcolecaoMural, tipo: MuralColecao["tipo"]): MuralSubcolecao {
  const semanas = unicos((s.semanas ?? []).map(numeroEmTexto));
  // Orçamento: as datas vêm SÓ de `colecao_semanas` (o SQL da aprovação, `_mural_data_lancamento`, nunca olha `datas_semanas` numa coleção de orçamento)
  const datas = tipo === "orcamento" ? {} : datasDoJsonb(s.datas_semanas);
  if (tipo === "orcamento") {
    // D20: o lançamento da subcoleção de orçamento mora em `colecao_semanas` (a lista `semanas[]` fica vazia no dado real)
    for (const w of s.colecao_semanas ?? []) {
      const semana = numeroEmTexto(w.semana);
      if (!semana) continue;
      if (!semanas.includes(semana)) semanas.push(semana);
      const data = txt(w.data);
      if (data) datas[semana] = data;
    }
  }
  return {
    id: s.id, colecaoId: s.colecao_id, nome: s.nome, ordem: s.ordem ?? 0,
    semanas, datas, dataPadrao: txt(s.data_lancamento),
  };
}

function montarCard(m: LinhaModeloMural, chave: string): MuralCard {
  return {
    id: m.id, nome: m.nome, ref: txt(m.ref) ?? txt(m.ref_auto), origem: origemDoCard(m.origem), versao: Number(m.versao ?? 1),
    colecaoChave: chave, subcolecao: m.subcolecao ?? null, semana: txt(m.semana),
    artigoTecido1: artigoTecido1DoEmbed(m.modelo_tecidos),
    reprovado: ehReprovado(m),
    // as etapas vão CRUAS (a tela dá o nome que a loja usa: `useMuralEtapas`); vazio = sem etapa
    statusDesenvolvimento: txt(m.status_desenvolvimento), statusEtapaPl: txt(m.status_etapa_pl),
    lacrado: m.lacrado === true, lacradoEm: m.lacrado_em ?? null, lancado: m.lancado === true,
    dataLancamento: m.data_lancamento ?? null, dataLancamentoReal: m.data_lancamento_real ?? null,
    dataDesenhoTecnico: m.data_desenho_tecnico ?? null, dataAprovacao: m.data_aprovacao ?? null, dataPiloto1: m.data_piloto1 ?? null,
    // a hierarquia (modelo > croqui > desenho técnico > referência) é de `fotoPrincipal`/`useFotoUrl`, na tela: aqui só se leva as 4 fontes
    fontesFoto: espelhoFotoDoModelo(m) ?? {},
    fotosReferencia: (Array.isArray(m.fotos_referencia) ? m.fotos_referencia : []).filter((p) => txt(p) !== null),
  };
}

/** A `EntradaMural` das coleções do filtro. Pura: não altera o bruto (ele pode ser dado de cache do TanStack Query). */
export function montarEntradaMural(bruto: BrutoMural, mostrarReprovados: boolean): EntradaMural {
  const cadastradas = [...bruto.colecoes].sort((a, b) => cmp(a.nome, b.nome) || cmp(a.id, b.id));
  const textos = unicos(bruto.textos).sort(cmp);

  const colecoes: MuralColecao[] = [
    ...cadastradas.map((c): MuralColecao => {
      const soltas = bruto.semanasSoltas.filter((w) => w.colecao_id === c.id);
      const semanasSoltas = unicos(soltas.map((w) => numeroEmTexto(w.semana)));
      const datasSoltas: Record<string, string> = {};
      for (const w of soltas) {
        const semana = numeroEmTexto(w.semana);
        const data = txt(w.data);
        if (semana && data) datasSoltas[semana] = data;
      }
      return { chave: chaveDoId(c.id), id: c.id, nome: c.nome, tipo: tipoDaColecao(c.tipo), semanasSoltas, datasSoltas, anoMesCadastro: anoMesDoCadastro(c) };
    }),
    ...textos.map((t): MuralColecao => ({ chave: chaveDoTexto(t), id: null, nome: t, tipo: null, semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null })),
  ];
  const tipoPorId = new Map(colecoes.filter((c) => c.id).map((c) => [c.id as string, c.tipo]));
  const chavesDoFiltro = new Set(colecoes.map((c) => c.chave));

  const subcolecoes = bruto.subcolecoes
    .filter((s) => tipoPorId.has(s.colecao_id))
    .map((s) => montarSubcolecao(s, tipoPorId.get(s.colecao_id) ?? null));

  const cards: MuralCard[] = [];
  for (const m of bruto.modelos) {
    const rotulo = txt(rotuloColecaoDoModelo(m));
    const chave = m.colecao_id ? chaveDoId(m.colecao_id) : rotulo ? chaveDoTexto(rotulo) : null;
    if (chave === null || !chavesDoFiltro.has(chave)) continue;   // o filtro de coleção é daqui: o organizarMural mostra tudo o que recebe
    cards.push(montarCard(m, chave));
  }

  const artigos: Record<string, string> = {};
  for (const a of bruto.artigos) {
    const nome = txt(a.nome);
    if (nome) artigos[a.id] = nome;
  }

  // as vagas só das coleções do filtro (o `organizarMural` mostra tudo o que recebe); `?? []` = cache de antes das vagas (a prévia recarrega este arquivo por HMR sem refazer o cache)
  const colecaoIdsDoFiltro = new Set(colecoes.map((c) => c.id).filter((id): id is string => id !== null));
  const vagas = (bruto.vagas ?? []).filter((v) => colecaoIdsDoFiltro.has(v.colecaoId));

  // as coleções com foto SUBIDA sem subcoleção (D25): o painel "Sem subcoleção" delas existe mesmo sem peça (`?? []` = cache de antes das fotos de referência)
  const colecoesComFotoSolta = [...new Set((bruto.referencias ?? []).filter((r) => r.subcolecaoId === null && colecaoIdsDoFiltro.has(r.colecaoId)).map((r) => r.colecaoId))].sort();

  return { colecoes, subcolecoes, cards, vagas, artigos, lancamentos: bruto.lancamentos, mostrarReprovados, colecoesComFotoSolta };
}
