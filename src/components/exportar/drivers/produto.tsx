// Driver "produto" do Exportar dados: o recorte Coleção + Subcoleção e a RPC `exportar_produtos`.
// MOVIDO byte-a-byte de `ExportarDados.tsx` (Task 4 da frente "exportar por tipo"): mesmas prefs (`useUserPref("export","integracao",…)`),
// mesmas queryKeys, mesma sentinela `__todas_colecoes__`, mesmo nome de arquivo — o produto sai idêntico ao de antes.
//
// - "Todas as coleções" é uma ESCOLHA EXPLÍCITA (valor sentinela guardado no pref da coleção; a RPC recebe `_colecao: null` = loja
//   inteira, sem aviso de tamanho). 3 estados: (a) nada escolhido = Baixar desabilitado e nada é consultado; (b) "Todas" = libera
//   (subcoleção fica desabilitada/“Todas”, pois subcoleção é POR coleção); (c) uma coleção específica. O vazio NUNCA vira "todas".
// - Coleção/subcoleção só valem se ainda existirem nas listas carregadas do servidor (senão contam como "não escolhida"/"todas" —
//   nunca mandam texto velho ao RPC).
// - DESTACAR EM VERMELHO (dez/2026): seção "4. Arquivo" do Configurar com o checkbox "Destacar em vermelho o que falta preencher (obrigatórios da
//   Integração)" (pref `export/integracao/destacar`: AUSENTE ou [] = ligado, ["off"] = desligado). No Baixar, ligado: `prepararArquivo` busca a lista
//   de chaves obrigatórias (`exportar_obrigatorios`, só as que têm coluna aqui) ANTES de gerar o arquivo e devolve os estilos + `forcarXlsx` (cor não
//   existe em CSV, então o arquivo sai .xlsx mesmo com 1 nível). Se a busca falhar, lança `ArquivoNaoPreparadoError`: nada é baixado.
// - NÍVEL "5. SLA por etapa" (pos-f): montado AQUI, no front, com as mesmas funções do Dashboard › Leadtime (`@/lib/exportar/sla-etapas` sobre `@/lib/leadtime-sla`). O servidor
//   (`exportar_produtos`) NUNCA recebe o nível "5" nem chave de SLA (`argsProdutoComSla`): recebe o nível 1 (que traz o `_modelo_id` de cada produto, no mesmo recorte, filtro, página e total)
//   e o SLA da loja inteira vem de OUTRA RPC fina (`exportar_sla_etapas`, só a permissão do Exportar), lida UMA vez por exportação (cache de 60 s por loja: nem cada página da prévia nem
//   cada Baixar a repetem) e juntada às linhas do nível 1 por `juntarNivelSla`. As colunas por etapa saem de TODOS os itens da loja (iguais em toda página e no arquivo).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useUserPref } from "@/hooks/useUiPrefs";
import { catalogoDoTipo } from "@/lib/exportar/campos-por-tipo";
import { RECURSOS } from "@/lib/exportar/recursos";
import { NIVEL_SLA, CHAVES_TOTAIS_SLA, ehChaveSla, lerDadosSlaEtapas, montarNivelSla, type DadosSlaEtapas } from "@/lib/exportar/sla-etapas";
import { colunasDaPrevia, ehColunaGradeDinamica } from "@/lib/exportar/grade-nivel";
import { ehFalhaDeConexao } from "@/lib/erro-mensagem";
import { estilosVermelho, lerObrigatorios } from "@/lib/exportar/obrigatorios";
import { buscarOpcoesColecao } from "@/lib/opcoes-colecao";
import { buscarLancamentoOpcoes, chaveLancamentoOpcoes } from "@/hooks/useLancamentoOpcoes";
import { nomearLancamentoNasLinhas } from "@/lib/lancamentos-opcoes";
import { ArquivoNaoPreparadoError, nomeBaseArquivo, type DriverRecorte, type NivelExport, type RecorteAtivo, type RespostaExport } from "./tipos";

/** Valor do item "Todas" no Select da subcoleção (Radix não aceita value vazio). */
const TODAS = "__todas__";
/** Valor do item "Todas as coleções" no Select da coleção (escolha explícita; distinto do estado vazio = nada escolhido). */
const TODAS_COLECOES = "__todas_colecoes__";

// O nível 3 "Até tamanho" SAIU da tela (o tamanho agora é COLUNA da grade, nível Cor): o servidor ainda aceita "3", a UI não o oferece
// (um "3" salvo na pref de antes é filtrado por `niveisSel`, que só deixa passar os níveis do driver).
// O nível 4 "Movimentações" entrega 1 linha plana por passagem do card pela etapa do kanban (pronta para Tabela Dinâmica).
// O nível 5 "SLA por etapa" entrega 1 linha por produto e, para cada etapa, os dias reais, o SLA ideal e o desvio lado a lado (os números do Dashboard › Leadtime).
export const NIVEIS_PRODUTO: NivelExport[] = [
  { valor: "1", rotulo: "SKU", ajuda: "1 linha por produto" },
  { valor: "2", rotulo: "Até cor", ajuda: "o pai e 1 linha por cor (a grade por tamanho vira colunas)" },
  { valor: "4", rotulo: "4. Movimentações", ajuda: "1 linha por passagem do card pela etapa (pronta para Tabela Dinâmica)", marcaColunasProprias: true },
  { valor: "5", rotulo: "5. SLA por etapa", ajuda: "1 linha por produto; para cada etapa, os dias, o SLA ideal e o desvio (os números do Dashboard › Leadtime)", marcaColunasProprias: true },
];

/** Nome da aba do Excel por nível (produto). Passado ao `baixarExport`, que não tem mais nomes fixos. */
export const NOME_ABA_PRODUTO: Record<string, string> = { "1": "SKU", "2": "Até cor", "4": "Movimentações", "5": "SLA por etapa" };

/** O texto da tela quando a resposta do SLA não se lê (erro do servidor sem tradução, ou resposta sem a lista de etapas/itens). */
export const TEXTO_FALHA_SLA = "Não foi possível ler o SLA por etapa.";

/**
 * O que o `exportar_produtos` recebe quando o nível 5 está na marcação. O servidor NÃO conhece o nível "5" nem as chaves de SLA (rejeitaria a chamada inteira):
 * tira-se toda chave de SLA (`ehChaveSla`: as 7 do catálogo e as por etapa) e o nível "5"; com o SLA pedido garante-se o nível "1" (as linhas dele trazem o `_modelo_id` de
 * cada produto, o recorte e o total). Sem nenhuma coluna sobrando, vai `["nome"]` (a RPC exige ao menos uma; essa coluna NÃO entra no arquivo, ver `juntarNivelSla`).
 * `querNivel1` = o nível 1 estava marcado de verdade (senão a resposta o retira). Puro; não muta as entradas.
 */
export function argsProdutoComSla(campos: readonly string[], niveis: readonly string[]): {
  camposServidor: string[]; niveisServidor: string[]; querSla: boolean; querNivel1: boolean;
} {
  const querSla = niveis.includes(NIVEL_SLA);
  const querNivel1 = niveis.includes("1");
  const doServidor = campos.filter((k) => !ehChaveSla(k));
  const niveisSemSla = niveis.filter((n) => n !== NIVEL_SLA);
  const niveisServidor = querSla && !querNivel1 ? ["1", ...niveisSemSla] : niveisSemSla;
  return {
    camposServidor: doServidor.length > 0 ? doServidor : ["nome"],
    niveisServidor: [...new Set(niveisServidor)].sort(),
    querSla,
    querNivel1,
  };
}

/**
 * Junta o nível 5 à resposta do servidor (já com o nível 1): as linhas vêm de `montarNivelSla` sobre as do nível 1, e as COLUNAS POR ETAPA são resolvidas sobre TODOS os itens da
 * loja (`sla.itens`), iguais em toda página da prévia e no arquivo. Devolve uma resposta NOVA (a do servidor vem do cache do React Query e não se muta):
 * - `colunas` = as marcadas na ORDEM da marcação (a mesma da prévia, `colunasDaPrevia`; o servidor devolve as dele e o driver põe os totais marcados onde a pessoa os pôs), depois as dinâmicas
 *   (grade do servidor e por etapa); a coluna `nome` que o servidor foi obrigado a devolver sem a pessoa marcá-la NÃO fica; os 3 mestres (`sla_etapa_*`) nunca são coluna;
 * - `niveis["5"]` = as linhas do SLA; `niveis["1"]` só fica se o nível 1 estava marcado; `rotulosExtras` = o cabeçalho de cada coluna por etapa;
 * - `total` é o do servidor (produtos do recorte).
 */
export function juntarNivelSla(
  dados: RespostaExport,
  campos: readonly string[],
  args: { querNivel1: boolean },
  sla: DadosSlaEtapas,
): RespostaExport {
  const montado = montarNivelSla(dados.niveis["1"] ?? [], campos, sla, sla.itens);
  const doServidor = dados.colunas.filter((k) => campos.includes(k) || ehColunaGradeDinamica(k));
  const totais = campos.filter((k) => CHAVES_TOTAIS_SLA.includes(k));
  const { "1": nivel1, ...outros } = dados.niveis;
  return {
    ...dados,
    // A ordem é a da marcação (a que a pessoa arrastou), a MESMA que `colunasDaPrevia` dá na prévia: o arquivo não pode sair com os totais em outro lugar.
    // `colunasDaPrevia` põe as marcadas na ordem de `campos` (mestres e o `nome` forçado ficam de fora: não estão na lista) e, depois, as dinâmicas (grade, por etapa).
    colunas: colunasDaPrevia([...campos], [...doServidor, ...totais, ...montado.colunasDinamicas]),
    niveis: { ...(args.querNivel1 && nivel1 ? { "1": nivel1 } : {}), ...outros, [NIVEL_SLA]: montado.linhas },
    rotulosExtras: montado.rotulos,
  };
}

/** Lê o SLA da loja (`exportar_sla_etapas`, só a permissão do Exportar). Lança em erro e em resposta que não se lê: quem chama usa `fetchQuery`, que NÃO guarda falha em cache. */
async function lerSlaDaLoja(): Promise<DadosSlaEtapas> {
  const { data, error } = await supabase.rpc("exportar_sla_etapas" as never);
  if (error) {
    // Permissão (42501), sessão vencida e queda de conexão têm texto PRÓPRIO na tela (`mensagemErro`): seguem como vieram. Qualquer outro erro (função ausente = site novo com banco sem a
    // `999950`, erro interno) vira a frase do SLA, a mesma do Manual — o texto técnico do banco ("Could not find the function…") não chega à pessoa.
    // Sessão vencida: o PostgREST v14 devolve `PGRST303` ("JWT expired"); `PGRST301` (assinatura inválida) é de versões antigas e do token adulterado — os dois são "sessão".
    const codigo = String((error as { code?: unknown }).code ?? "");
    if (codigo === "42501" || codigo === "PGRST301" || codigo === "PGRST303" || ehFalhaDeConexao(error)) throw error;
    throw new Error(TEXTO_FALHA_SLA);
  }
  const lido = lerDadosSlaEtapas(data);
  if (!lido) throw new Error(TEXTO_FALHA_SLA);
  return lido;
}

function lerSubcolecoes(data: unknown): string[] {
  return Array.isArray(data) ? data.filter((x): x is string => typeof x === "string" && x !== "") : [];
}

async function chamarExportar(
  colecao: string | null, // null = todas as coleções (loja inteira)
  subcolecao: string | null,
  campos: string[],
  niveis: string[],
  limite: number | null,
  offset = 0,
  agrupar = false,
): Promise<RespostaExport> {
  const { data, error } = await supabase.rpc("exportar_produtos" as any, {
    _colecao: colecao,
    _subcolecao: subcolecao,
    _campos: campos,
    _niveis: niveis,
    _limite: limite,
    _offset: offset,
    // Produto Relacionado: true = 1 linha por conjunto no nível SKU (o servidor agrupa e pagina por conjunto). Só vai quando LIGADO:
    // o default (separados) chama a RPC exatamente como antes (o banco antigo não conhece o argumento).
    ...(agrupar ? { _agrupar: true } : {}),
  });
  if (error) throw error;
  const d = (data ?? {}) as Partial<RespostaExport>;
  return {
    colunas: Array.isArray(d.colunas) ? d.colunas : [],
    total: typeof d.total === "number" ? d.total : 0,
    niveis: d.niveis && typeof d.niveis === "object" ? d.niveis : {},
  };
}

/** Rótulo e ajuda do checkbox "Destacar em vermelho" (seção "4. Arquivo"). */
const ROTULO_DESTACAR = "Destacar em vermelho o que falta preencher (obrigatórios da Integração)";
const AJUDA_DESTACAR = "Com isso ligado, o arquivo sai em Excel (.xlsx), mesmo com um nível só.";
/** Toast quando a lista de obrigatórios não pôde ser lida (a causa sem tradução própria cai neste texto): o arquivo NÃO é baixado. */
const TEXTO_FALHA_OBRIGATORIOS = "Não foi possível ler os campos obrigatórios da Integração. Nada foi baixado.";

/**
 * Busca as chaves obrigatórias da Integração DA LOJA (a loja vem da sessão; só as que têm coluna no Exportar de produtos). Qualquer falha — erro do servidor,
 * rede caída ou resposta sem lista — vira `ArquivoNaoPreparadoError`: o Baixar NÃO gera arquivo (nunca baixa sem o vermelho fingindo que está tudo certo).
 */
async function buscarObrigatorios(): Promise<Set<string>> {
  let resposta: { data: unknown; error: unknown };
  try {
    resposta = await supabase.rpc("exportar_obrigatorios" as never);
  } catch (e) {
    throw new ArquivoNaoPreparadoError(e, TEXTO_FALHA_OBRIGATORIOS);
  }
  if (resposta.error) throw new ArquivoNaoPreparadoError(resposta.error, TEXTO_FALHA_OBRIGATORIOS);
  const obrigatorios = lerObrigatorios(resposta.data);
  if (!obrigatorios) throw new ArquivoNaoPreparadoError(new Error("exportar_obrigatorios: resposta sem lista de chaves"), TEXTO_FALHA_OBRIGATORIOS);
  return obrigatorios;
}

function useRecorteProduto(): RecorteAtivo {
  const tenantId = useActiveTenantId();
  const qc = useQueryClient();

  const [colecaoPref, setColecaoPref] = useUserPref("export", "integracao", "colecao", []);
  const [subPref, setSubPref] = useUserPref("export", "integracao", "subcolecao", []);

  // ---- Coleção (lista da loja) ----
  const colecoesQ = useQuery({
    queryKey: ["exportar-colecoes", tenantId],
    enabled: !!tenantId,
    retry: 1,
    queryFn: async () => (await buscarOpcoesColecao()).colecoes,
  });
  const colecoes = colecoesQ.data;
  // Só vale a coleção salva que ainda existe na lista (lista ainda não chegou = sem coleção, nada é consultado).
  const colecao = colecoes && colecaoPref[0] && colecoes.includes(colecaoPref[0]) ? colecaoPref[0] : "";
  // "Todas as coleções" só vale com a lista carregada e não vazia (mesmo critério do Select habilitado); vazio/inválido NÃO vira "todas".
  const todasColecoes = !!colecoes && colecoes.length > 0 && colecaoPref[0] === TODAS_COLECOES;
  const colecaoEscolhida = colecao !== "" || todasColecoes;
  /** O que vai para a RPC: null só quando "Todas" foi escolhida; senão a coleção específica. */
  const colecaoRpc: string | null = todasColecoes ? null : colecao;

  // ---- Subcoleção (dependente da coleção escolhida) ----
  const subsQ = useQuery({
    queryKey: ["exportar-subcolecoes", tenantId, colecao],
    enabled: !!tenantId && !!colecao && !todasColecoes,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("exportar_subcolecoes" as any, { _colecao: colecao });
      if (error) throw error;
      return lerSubcolecoes(data);
    },
  });
  const subcolecoes = subsQ.data;
  // Subcoleção salva que não existe nesta coleção = "todas" (nunca manda texto velho ao servidor).
  const subcolecao = subcolecoes && subPref[0] && subcolecoes.includes(subPref[0]) ? subPref[0] : null;
  // Enquanto a lista de subcoleções não chegou, a prévia espera (senão consultaria com a subcoleção errada).
  const subsPronta = !colecao || todasColecoes || subsQ.isSuccess;

  const trocarColecao = (v: string) => {
    setColecaoPref([v]);
    setSubPref([]); // a subcoleção é DA coleção: trocar a coleção (ou escolher "Todas as coleções") volta para "todas"
  };

  // ---- Destacar em vermelho (seção "4. Arquivo") ---- AUSENTE ou [] = ligado; ["off"] = desligado (a pref guarda só a exceção, como `agrupar`).
  const [destacarPref, setDestacarPref] = useUserPref("export", "integracao", "destacar", []);
  const destacar = !destacarPref.includes("off");
  const opcoesArquivo = (
    <div className="flex items-start gap-2">
      <Checkbox
        id="exportar-destacar"
        className="mt-0.5"
        checked={destacar}
        onCheckedChange={(v) => setDestacarPref(v === true ? [] : ["off"])}
      />
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <label htmlFor="exportar-destacar" className="text-sm">{ROTULO_DESTACAR}</label>
        <span className="text-xs text-muted-foreground">{AJUDA_DESTACAR}</span>
      </div>
    </div>
  );

  const filtros = (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="grid gap-1">
        <Label htmlFor="exportar-colecao">Coleção</Label>
        <Select value={todasColecoes ? TODAS_COLECOES : colecao || undefined} onValueChange={trocarColecao} disabled={!colecoes || colecoes.length === 0}>
          <SelectTrigger id="exportar-colecao" className="min-w-0 [&>span]:truncate">
            <SelectValue placeholder={colecoesQ.isPending ? "Carregando…" : "Escolha uma coleção"} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODAS_COLECOES}>Todas as coleções</SelectItem>
            {(colecoes ?? []).map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        {colecoesQ.isError && (
          <p className="text-xs text-destructive">
            Não foi possível carregar as coleções.{" "}
            <button type="button" className="underline" onClick={() => void colecoesQ.refetch()}>Tentar de novo</button>
          </p>
        )}
        {colecoes && colecoes.length === 0 && (
          <p className="text-xs text-muted-foreground">Esta loja ainda não tem coleções.</p>
        )}
      </div>
      <div className="grid gap-1">
        <Label htmlFor="exportar-subcolecao">Subcoleção</Label>
        <Select
          value={subcolecao ?? TODAS}
          onValueChange={(v) => setSubPref(v === TODAS ? [] : [v])}
          disabled={!colecao || todasColecoes || !subcolecoes}
        >
          <SelectTrigger id="exportar-subcolecao" className="min-w-0 [&>span]:truncate">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODAS}>Todas</SelectItem>
            {(subcolecoes ?? []).map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
          </SelectContent>
        </Select>
        {subsQ.isError && (
          <p className="text-xs text-destructive">
            Não foi possível carregar as subcoleções.{" "}
            <button type="button" className="underline" onClick={() => void subsQ.refetch()}>Tentar de novo</button>
          </p>
        )}
      </div>
    </div>
  );

  return {
    filtros,
    escolhido: colecaoEscolhida,
    pronta: subsPronta,
    chave: [todasColecoes ? "__todas_colecoes__" : colecao, subcolecao],
    avisoSemRecorte: "Escolha uma coleção (ou “Todas as coleções”) para ver a prévia.",
    avisoDependenciaErro: subsQ.isError ? "Carregue as subcoleções para ver a prévia." : null,
    chamarRpc: async (campos, niveis, limite, offset, agrupar) => {
      // O servidor nunca vê o nível 5 nem chave de SLA (`argsProdutoComSla`); o nível 5 é montado aqui, depois do nome do Lançamento (as linhas dele nascem das do nível 1).
      const args = argsProdutoComSla(campos, niveis);
      let dados = await chamarExportar(colecaoRpc, subcolecao, args.camposServidor, args.niveisServidor, limite, offset, agrupar);
      // Lançamento configurável: o servidor devolve o NÚMERO gravado; o arquivo e a prévia saem com o NOME (Cadastro › Atributos › Lançamentos).
      if (dados.colunas.includes("lancamento")) {
        const lista = await qc.fetchQuery({ queryKey: chaveLancamentoOpcoes(tenantId), queryFn: () => buscarLancamentoOpcoes(tenantId), staleTime: 60_000 });
        dados = nomearLancamentoNasLinhas(dados, lista);
      }
      if (!args.querSla) return dados;
      // O SLA da LOJA inteira (≈300 KB): UMA leitura por exportação, em cache de 60 s por loja — nem cada página da prévia nem cada Baixar a repetem.
      const sla = await qc.fetchQuery({ queryKey: ["exportar-sla-etapas", tenantId], queryFn: lerSlaDaLoja, staleTime: 60_000 });
      return juntarNivelSla(dados, campos, args, sla);
    },
    suportaOffset: true,
    // Produto Relacionado (Separados/Agrupados): a frente do conjunto está ARQUIVADA (o banco de produção não conhece `_agrupar`) — sem o recurso o
    // toggle não aparece e a tela nunca manda `_agrupar`, mesmo com a pref antiga `["1"]` (que continua guardada, não é apagada).
    suportaAgrupar: RECURSOS.conjunto,
    nomeBaseArquivo: (tz) => nomeBaseArquivo("produto", { colecao: colecaoRpc, subcolecao }, undefined, tz),
    opcoesArquivo,
    // Ligado: busca a lista de obrigatórios da Integração ANTES de gerar o arquivo; falhou = nada é baixado. Desligado = o arquivo de sempre (CSV com 1 nível).
    prepararArquivo: async ({ dados }) => {
      if (!destacar) return { dados };
      return { dados, estilos: estilosVermelho(await buscarObrigatorios()), forcarXlsx: true };
    },
  };
}

export const driverProduto: DriverRecorte = {
  tipo: "produto",
  catalogo: catalogoDoTipo("produto"), // os campos do servidor + o grupo "SLA por etapa" (que o front monta)
  niveis: NIVEIS_PRODUTO,
  nomeAba: NOME_ABA_PRODUTO,
  prefScreen: "integracao",
  item: { um: "produto", varios: "produtos" },
  useRecorte: useRecorteProduto,
};
