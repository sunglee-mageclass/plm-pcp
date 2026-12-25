import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { camposDaRecusaDaPorta } from "@/lib/criacao-card-passos";
import { duplicarCardPorId, type DestinoDuplicar } from "@/lib/duplicar-card";
import { ncmParaDuplicar } from "@/lib/ncm";
import { aparenciaVazia } from "@/lib/mural/aparencia";
import type { BrutoMural } from "@/lib/mural/consulta";
import { montarSalvar, type RascunhoReferencias } from "@/lib/mural/referencias";
import { apagarFotosDoMural, ehRecusaDoBanco, prepararFotosDoMural, subirFotoPreparada } from "@/lib/mural/referencias-upload";
import type { AlvoAparencia, CorAdesivo, MuralAdesivo, MuralVaga, ValoresAparencia } from "@/lib/mural/tipos";

/**
 * Mural — as AÇÕES que gravam: o pedido de troca de lançamento (Parte 3), as VAGAS (Task 10), os ADESIVOS (Task 12), as FOTOS DE REFERÊNCIA (Task 12B: `salvarReferencias`) e a APARÊNCIA das faixas e dos painéis (Task 12C: `salvarAparencia`).
 * Cada ação é uma RPC (`mural_pedir_troca`, `mural_cancelar_troca`, `mural_decidir_troca`, `mural_confirmar_resultado_troca`; `mural_criar_vaga`, `mural_excluir_vaga`, `mural_vaga_virar_card`, `mural_vaga_concluir`: o servidor é a autoridade —
 * permissão, lacre, lançada, Integração, destino igual, a vaga que já foi usada); a tela não grava em tabela. Todas invalidam a leitura do quadro (`["mural-dados"]`: o contorno da peça e o lugar dela) e a lista de pedidos (`["mural-pedidos"]`: a aba Aprovações) — também quando o servidor recusa
 * (a recusa quase sempre quer dizer "o quadro que a pessoa vê está velho"). A releitura NÃO é esperada (o aviso de sucesso não espera o quadro inteiro refazer).
 * O ERRO NÃO vira toast aqui: quem chama mostra `mensagemErro(e, "…")` (`@/lib/erro-mensagem`; os textos do Mural estão em `mensagemMural`).
 */
export type PedirTrocaArgs = { modeloId: string; colecaoId: string; subcolecaoId: string | null; semana: string | null; motivo: string };
export type CancelarTrocaArgs = { pedidoId: string };
export type DecidirTrocaArgs = { pedidoId: string; aprovar: boolean; motivo: string };
/** Quem pediu (ou o admin) confirma o RESULTADO da troca (aprovada ou recusada): a peça deixa de ficar verde ou vermelha. */
export type ConfirmarResultadoArgs = { pedidoId: string };
/** A vaga nasce no lugar da fila: coleção, subcoleção (nula = "Sem subcoleção"), lançamento (nulo = "Sem lançamento"), grupo e tecido (obrigatório); o nome provisório é opcional (nulo = o card nasce "Novo — <tecido>"). */
export type CriarVagaArgs = { colecaoId: string; subcolecaoId: string | null; semana: string | null; grupo: "novidade" | "repeticao"; artigoId: string; nomeProvisorio: string | null };
export type ExcluirVagaArgs = { vagaId: string };
/** Novidade vira card novo; `slotPlanoId` = a vaga do Plan. Tecido que o card ocupa (nulo = sem usar vaga do plano). Devolve o id do card. */
export type VirarCardArgs = { vagaId: string; slotPlanoId: string | null };
/**
 * Repetição (D9): `duplicarCardPorId` (a cópia do card base, no lugar da vaga) + `mural_vaga_concluir` (a vaga some). `dataLancamento` = a data do lançamento da vaga, como o quadro a mostra (`lugarDaVaga`).
 * `modeloCriadoId` = o card que JÁ nasceu numa tentativa anterior cuja conclusão da vaga falhou: com ele a ação só conclui (NUNCA duplica outra vez); `bomFalhou` = a tentativa anterior já sabia que a ficha (BOM) do card não foi gravada
 * (o erro de `mural_vaga_concluir` o devolve em `bomFalhou`, e o aviso do BOM não se perde na nova tentativa). `bomCampos` = os campos obrigatórios que a porta de criação cobrou quando a falha do BOM foi essa recusa (Task 9, B2).
 */
export type RepetirArgs = { vaga: MuralVaga; baseId: string; dataLancamento: string | null; modeloCriadoId?: string | null; bomFalhou?: boolean; bomCampos?: string[] | null };
/** `bomFalhou` = o card nasceu mas a ficha (BOM) não foi gravada (o mesmo caso do Duplicar do Sheet); `bomCampos` = quando foi a recusa por obrigatório da porta de criação, os campos que faltam (senão null); `avisoNcm` = o NCM do card base não fechava 8 números e a cópia nasceu sem NCM. */
export type ResultadoRepeticao = { cardId: string; bomFalhou: boolean; bomCampos: string[] | null; avisoNcm: string | null };
/**
 * Colar (`id` nulo) ou editar/mover um adesivo (`mural_salvar_adesivo`). `x`/`y` = o canto do adesivo RELATIVO ao canto do painel (ou da faixa) em px do quadro (sem zoom); vão arredondados. `subcolecaoId` nulo = a faixa
 * da coleção. `revBase` = a versão que a pessoa viu (`null` ao colar; edição com versão velha = P0409). O servidor só deixa o autor ou o administrador editar. Devolve `{id, rev}`.
 */
export type SalvarAdesivoArgs = { id: string | null; colecaoId: string; subcolecaoId: string | null; x: number; y: number; texto: string; cor: CorAdesivo; revBase: number | null };
export type ResultadoAdesivo = { id: string; rev: number };
export type ExcluirAdesivoArgs = { adesivoId: string };
/**
 * Mudar o tamanho do adesivo (`mural_redimensionar_adesivo`; Task 12R): `adesivo` = o adesivo que a pessoa viu (o `rev` dele é a versão base: outra pessoa que salvou no meio = P0409); `largura`/`altura` em px do quadro a 100%, vão
 * arredondadas (o servidor recusa fora de 128–480 e 96–480: `mural_adesivo_invalido: tamanho`). Só o autor ou o administrador. Devolve `{id, rev}`.
 */
export type RedimensionarAdesivoArgs = { adesivo: MuralAdesivo; largura: number; altura: number };
/**
 * Salvar a janela das fotos de referência de UM painel (`mural_salvar_referencias`; Task 12B): `rascunho` = o que a janela montou (ver `RascunhoReferencias`), `arquivos` = o `File` de cada foto nova (chave `nova:<n>` do rascunho), `revBase` =
 * a versão do arranjo do rascunho (a que a pessoa VIU quando o rascunho foi montado: `arranjo?.rev ?? 0`; nunca a "de agora": o servidor responde P0409 se outra pessoa arrumou o painel no meio). `subcolecaoId` nulo = o painel "Sem subcoleção".
 */
export type SalvarReferenciasArgs = {
  colecaoId: string; subcolecaoId: string | null; revBase: number; rascunho: RascunhoReferencias; arquivos: ReadonlyMap<string, File>;
  /**
   * O caderno de caminhos (chave `nova:<n>` → caminho no bucket) das fotos que JÁ subiram numa tentativa anterior cuja gravação ficou sem resposta (queda de rede, 502/504, resposta torta): a RPC pode ter gravado a linha delas.
   * Quem chama guarda o mesmo `Map` entre os Salvares; a ação o lê (não sobe de novo, reenvia o MESMO caminho) e o completa. Sem ele, cada Salvar começa do zero.
   */
  subidas?: Map<string, string>;
};
/** `rev` = a versão nova do arranjo; `removidos` = os caminhos de arquivo que o servidor tirou de vez (a ação já os apagou do bucket); `ordem`/`escondidas` = o que foi enviado (entram no cache até a releitura). */
export type ResultadoReferencias = { rev: number; removidos: string[]; ordem: string[]; escondidas: string[] };
/**
 * Salvar a aparência de UMA faixa ou de UM painel (Task 12C): `valores` = o rascunho da janela. Os 4 campos nulos = "sem aparência": a ação CHAMA `mural_limpar_aparencia` (apaga a linha); senão `mural_salvar_aparencia` (grava ou troca a linha).
 * `revBase` = a versão da aparência em que o rascunho da pessoa COMEÇOU (`0` = o alvo ainda não tinha linha; a janela guarda e manda esse, nunca o de agora); outra pessoa que salvou no meio = P0409. `subcolecaoId` nulo = a faixa, ou o painel "Sem subcoleção".
 */
export type SalvarAparenciaArgs = { alvo: AlvoAparencia; colecaoId: string; subcolecaoId: string | null; valores: ValoresAparencia; revBase: number };
/** `rev` = a versão nova (nulo ao limpar); `removida` = a linha existia e foi apagada (só ao limpar). */
export type ResultadoAparencia = { rev: number | null; removida: boolean };
/** `aviso` = `sem_data_no_destino` quando o lançamento de destino não tem data (o card ficou com a dele); senão `null`. */
export type ResultadoDecisao = { status: string; aviso: string | null };

export function useMuralAcoes(): {
  pedirTroca: UseMutationResult<string, unknown, PedirTrocaArgs>;
  cancelarTroca: UseMutationResult<void, unknown, CancelarTrocaArgs>;
  decidirTroca: UseMutationResult<ResultadoDecisao, unknown, DecidirTrocaArgs>;
  confirmarResultado: UseMutationResult<void, unknown, ConfirmarResultadoArgs>;
  criarVaga: UseMutationResult<string, unknown, CriarVagaArgs>;
  excluirVaga: UseMutationResult<void, unknown, ExcluirVagaArgs>;
  virarCard: UseMutationResult<string, unknown, VirarCardArgs>;
  repetir: UseMutationResult<ResultadoRepeticao, unknown, RepetirArgs>;
  salvarAdesivo: UseMutationResult<ResultadoAdesivo, unknown, SalvarAdesivoArgs>;
  excluirAdesivo: UseMutationResult<void, unknown, ExcluirAdesivoArgs>;
  redimensionarAdesivo: UseMutationResult<ResultadoAdesivo, unknown, RedimensionarAdesivoArgs>;
  salvarReferencias: UseMutationResult<ResultadoReferencias, unknown, SalvarReferenciasArgs>;
  salvarAparencia: UseMutationResult<ResultadoAparencia, unknown, SalvarAparenciaArgs>;
} {
  const qc = useQueryClient();
  const invalidar = () => {
    void qc.invalidateQueries({ queryKey: ["mural-dados"] });
    void qc.invalidateQueries({ queryKey: ["mural-pedidos"] });
  };
  // vagas: o quadro refaz (a vaga some ou nasce) e a lista de vagas do Plan. Tecido também (o card pode ter ocupado uma; a recusa "não está mais livre" pede a lista de novo). A repetição e o card novo
  // também mexem no que o Planejamento/OTB mostram (o mesmo que o Duplicar do Sheet invalida).
  const invalidarVagas = () => {
    void qc.invalidateQueries({ queryKey: ["mural-dados"] });
    void qc.invalidateQueries({ queryKey: ["mural-vagas-plano"] });
    void qc.invalidateQueries({ queryKey: ["otb-orcamento"] });
    void qc.invalidateQueries({ queryKey: ["versoes-familia"] });
  };

  // adesivos: só o quadro os lê. O resultado BOM entra no cache antes da releitura (que não é esperada): sem isso, mover o mesmo adesivo duas vezes seguidas mandaria o `rev` velho e o servidor daria um P0409 falso.
  const invalidarAdesivos = () => { void qc.invalidateQueries({ queryKey: ["mural-dados"] }); };
  /** Troca a lista de adesivos de todo cache de leitura do quadro. A key `["mural-dados", …]` também guarda as OPÇÕES do filtro (outro formato): só mexe em quem tem `adesivos`. */
  const noCache = (f: (lista: MuralAdesivo[]) => MuralAdesivo[]) => {
    qc.setQueriesData<BrutoMural>({ queryKey: ["mural-dados"] }, (antigo) => (antigo && typeof antigo === "object" && Array.isArray(antigo.adesivos) ? { ...antigo, adesivos: f(antigo.adesivos) } : antigo));
  };

  const pedirTroca = useMutation<string, unknown, PedirTrocaArgs>({
    mutationFn: async (v) => {
      const { data, error } = await supabase.rpc("mural_pedir_troca" as any, {
        _modelo_id: v.modeloId, _para_colecao_id: v.colecaoId, _para_subcolecao_id: v.subcolecaoId, _para_semana: v.semana, _motivo: v.motivo,
      });
      if (error) throw error;
      return data as unknown as string;
    },
    onSettled: invalidar,
  });

  const cancelarTroca = useMutation<void, unknown, CancelarTrocaArgs>({
    mutationFn: async (v) => {
      const { error } = await supabase.rpc("mural_cancelar_troca" as any, { _pedido_id: v.pedidoId });
      if (error) throw error;
    },
    onSettled: invalidar,
  });

  const decidirTroca = useMutation<ResultadoDecisao, unknown, DecidirTrocaArgs>({
    mutationFn: async (v) => {
      const { data, error } = await supabase.rpc("mural_decidir_troca" as any, { _pedido_id: v.pedidoId, _aprovar: v.aprovar, _motivo: v.motivo });
      if (error) throw error;
      const r = (data ?? {}) as { status?: unknown; aviso?: unknown };
      return { status: typeof r.status === "string" ? r.status : "", aviso: typeof r.aviso === "string" ? r.aviso : null };
    },
    onSettled: invalidar,
  });

  const confirmarResultado = useMutation<void, unknown, ConfirmarResultadoArgs>({
    mutationFn: async (v) => {
      const { error } = await supabase.rpc("mural_confirmar_resultado_troca" as any, { _pedido_id: v.pedidoId });
      if (error) throw error;
    },
    onSettled: invalidar,
  });

  const criarVaga = useMutation<string, unknown, CriarVagaArgs>({
    mutationFn: async (v) => {
      const { data, error } = await supabase.rpc("mural_criar_vaga" as any, {
        _colecao_id: v.colecaoId, _subcolecao_id: v.subcolecaoId, _semana: v.semana, _grupo: v.grupo, _artigo_id: v.artigoId, _nome_provisorio: v.nomeProvisorio,
      });
      if (error) throw error;
      return data as unknown as string;
    },
    onSettled: invalidarVagas,
  });

  const excluirVaga = useMutation<void, unknown, ExcluirVagaArgs>({
    mutationFn: async (v) => {
      const { error } = await supabase.rpc("mural_excluir_vaga" as any, { _vaga_id: v.vagaId });
      if (error) throw error;
    },
    onSettled: invalidarVagas,
  });

  const virarCard = useMutation<string, unknown, VirarCardArgs>({
    mutationFn: async (v) => {
      const { data, error } = await supabase.rpc("mural_vaga_virar_card" as any, { _vaga_id: v.vagaId, _slot_plano_id: v.slotPlanoId });
      if (error) throw error;
      return data as unknown as string;
    },
    onSettled: invalidarVagas,
  });

  const repetir = useMutation<ResultadoRepeticao, unknown, RepetirArgs>({
    mutationFn: (v) => emFila(() => repetirVaga(v)),
    onSettled: invalidarVagas,
  });

  const salvarAdesivo = useMutation<ResultadoAdesivo, unknown, SalvarAdesivoArgs>({
    mutationFn: async (v) => {
      const { data, error } = await supabase.rpc("mural_salvar_adesivo" as any, {
        _id: v.id, _colecao_id: v.colecaoId, _subcolecao_id: v.subcolecaoId, _x: Math.round(v.x), _y: Math.round(v.y), _texto: v.texto.trim(), _cor: v.cor, _rev_base: v.revBase,
      });
      if (error) throw error;
      const r = (data ?? {}) as { id?: unknown; rev?: unknown };
      if (typeof r.id !== "string" || r.id === "" || typeof r.rev !== "number" || !Number.isInteger(r.rev)) throw new Error("O servidor respondeu o adesivo de um jeito que a tela não entende.");
      return { id: r.id, rev: r.rev };
    },
    onSuccess: (r, v) => {
      // colar: o adesivo novo (com o nome de quem colou) vem da releitura; editar/mover: o resultado entra já, com a versão nova
      if (v.id === null) return;
      noCache((lista) => lista.map((x) => (x.id === r.id ? { ...x, subcolecaoId: v.subcolecaoId, x: Math.round(v.x), y: Math.round(v.y), texto: v.texto.trim(), cor: v.cor, rev: r.rev } : x)));
    },
    onSettled: invalidarAdesivos,
  });

  const excluirAdesivo = useMutation<void, unknown, ExcluirAdesivoArgs>({
    mutationFn: async (v) => {
      const { error } = await supabase.rpc("mural_excluir_adesivo" as any, { _id: v.adesivoId });
      if (error) throw error;
    },
    onSuccess: (_r, v) => noCache((lista) => lista.filter((x) => x.id !== v.adesivoId)),
    onSettled: invalidarAdesivos,
  });

  const redimensionarAdesivo = useMutation<ResultadoAdesivo, unknown, RedimensionarAdesivoArgs>({
    mutationFn: async (v) => {
      const { data, error } = await supabase.rpc("mural_redimensionar_adesivo" as any, {
        _id: v.adesivo.id, _largura: Math.round(v.largura), _altura: Math.round(v.altura), _rev_base: v.adesivo.rev,
      });
      if (error) throw error;
      const r = (data ?? {}) as { id?: unknown; rev?: unknown };
      if (typeof r.id !== "string" || r.id === "" || typeof r.rev !== "number" || !Number.isInteger(r.rev)) throw new Error("O servidor respondeu o adesivo de um jeito que a tela não entende.");
      return { id: r.id, rev: r.rev };
    },
    // o tamanho e a versão nova entram no cache já (sem esperar a releitura): esticar o mesmo adesivo duas vezes seguidas não manda o `rev` velho; o resto do adesivo (posição, texto, cor) fica como está
    onSuccess: (r, v) => noCache((lista) => lista.map((x) => (x.id === r.id ? { ...x, largura: Math.round(v.largura), altura: Math.round(v.altura), rev: r.rev } : x))),
    onSettled: invalidarAdesivos,
  });

  // FOTOS DE REFERÊNCIA (Task 12B): (1) prepara TODAS as fotos novas (reduz e confere; uma que não serve para tudo antes de subir qualquer uma, e o erro leva o NOME dela); (2) sobe cada uma, em série; (3) `mural_salvar_referencias`
  // com tudo de uma vez; (4) deu certo: apaga do bucket o que o servidor tirou de vez (`removidos`, já sem o que entrou de novo).
  // O QUE SE APAGA DO BUCKET quando falha: só o que subiu NESTA tentativa, e só se a gravação certamente não aconteceu — falha antes da RPC, ou RECUSA do banco (erro com código do Postgres: `ehRecusaDoBanco`; a transação foi desfeita).
  // Falha SEM resposta do banco depois de a RPC ter ido embora (queda de rede, 502/504 do gateway, resposta torta): a RPC pode ter gravado e a linha nova aponta para o arquivo; apagar deixaria foto quebrada. Esses arquivos ficam no
  // caderno `v.subidas` e o Salvar seguinte reenvia os MESMOS caminhos (nada sobe duas vezes, nada duplica). O que pode sobrar: se a pessoa desiste (Descartar) depois dessa falha, os arquivos ficam órfãos no bucket (só ocupam espaço).
  // Nunca se apaga arquivo de tentativa anterior (a linha dele pode existir): uma recusa do banco no Salvar seguinte apaga só o que subiu nele. O resultado bom entra no cache antes da releitura (que não é esperada): sem isso, abrir a janela
  // de novo logo em seguida mandaria o `rev` velho e o servidor daria um P0409 falso.
  const salvarReferencias = useMutation<ResultadoReferencias, unknown, SalvarReferenciasArgs>({
    mutationFn: async (v) => {
      const subidas = v.subidas ?? new Map<string, string>();
      const agora = new Map<string, string>();
      let enviada = false;
      let recusada = false;
      try {
        const faltam = v.rascunho.novas.filter((chave) => !subidas.has(chave)).map((chave) => {
          const arquivo = v.arquivos.get(chave);
          if (!arquivo) throw new Error("mural_foto_invalida");
          return [chave, arquivo] as const;
        });
        const prontas = await prepararFotosDoMural(faltam);
        for (const [chave, pronta] of prontas) agora.set(chave, await subirFotoPreparada(v.colecaoId, pronta));
        const corpo = montarSalvar(v.rascunho, { ...Object.fromEntries(subidas), ...Object.fromEntries(agora) });
        enviada = true;
        const { data, error } = await supabase.rpc("mural_salvar_referencias" as any, {
          _colecao_id: v.colecaoId, _subcolecao_id: v.subcolecaoId, _ordem: corpo.ordem, _escondidas: corpo.escondidas, _adicionar: corpo.adicionar, _remover: corpo.remover, _rev_base: v.revBase,
        });
        if (error) {
          recusada = ehRecusaDoBanco(error);
          throw error;
        }
        const r = (data ?? {}) as { rev?: unknown; removidos?: unknown };
        if (typeof r.rev !== "number" || !Number.isInteger(r.rev)) throw new Error("O servidor respondeu as fotos de um jeito que a tela não entende.");
        const removidos = Array.isArray(r.removidos) ? r.removidos.filter((x): x is string => typeof x === "string") : [];
        for (const chave of v.rascunho.novas) subidas.delete(chave);
        await apagarFotosDoMural(removidos);
        return { rev: r.rev, removidos, ordem: corpo.ordem, escondidas: corpo.escondidas };
      } catch (e) {
        if (!enviada || recusada) await apagarFotosDoMural([...agora.values()]);
        else for (const [chave, path] of agora) subidas.set(chave, path);
        throw e;
      }
    },
    onSuccess: (r, v) => {
      qc.setQueriesData<BrutoMural>({ queryKey: ["mural-dados"] }, (antigo) => {
        if (!antigo || typeof antigo !== "object" || !Array.isArray(antigo.arranjos)) return antigo;
        const novo = { colecaoId: v.colecaoId, subcolecaoId: v.subcolecaoId, ordem: r.ordem, escondidas: r.escondidas, rev: r.rev };
        const mesmo = (a: { colecaoId: string; subcolecaoId: string | null }) => a.colecaoId === v.colecaoId && a.subcolecaoId === v.subcolecaoId;
        const arranjos = antigo.arranjos.some(mesmo) ? antigo.arranjos.map((a) => (mesmo(a) ? novo : a)) : [...antigo.arranjos, novo];
        const removidas = new Set(v.rascunho.remover);
        const referencias = Array.isArray(antigo.referencias) ? antigo.referencias.filter((x) => !removidas.has(x.id)) : antigo.referencias;
        return { ...antigo, arranjos, referencias };
      });
    },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["mural-dados"] }); },
  });

  // APARÊNCIA (Task 12C): a ação ESPERA a releitura do quadro antes de resolver (a janela só fecha com o dado gravado já na tela; sem isso o quadro piscaria o estilo de antes) e, num conflito de versão (P0409), também a espera:
  // a janela fica aberta com o rascunho e o `rev` novo já lido, então o próximo Salvar não repete o conflito. A releitura que falha não derruba a gravação (o `invalidateQueries` não lança).
  // ⚠️ `invalidateQueries` resolve quando a leitura TERMINA, mas o TanStack só AVISA os componentes num `setTimeout(0)` logo depois: sem ceder uma tarefa, a janela fecharia (e a prévia sairia) um instante ANTES de o dado novo chegar à tela
  // e o quadro piscaria a aparência de antes. O aviso foi agendado antes do nosso `setTimeout(0)` (mesmo prazo: a ordem de agendamento vale), então ele chega primeiro (provado em `mural-aparencia-tela.test.ts`: "nada pisca").
  const releituraDoQuadro = async () => {
    await qc.invalidateQueries({ queryKey: ["mural-dados"] });
    await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  };
  const salvarAparencia = useMutation<ResultadoAparencia, unknown, SalvarAparenciaArgs>({
    mutationFn: async (v) => {
      let resultado: ResultadoAparencia;
      try {
        if (aparenciaVazia(v.valores)) {
          const { data, error } = await supabase.rpc("mural_limpar_aparencia" as any, { _colecao_id: v.colecaoId, _subcolecao_id: v.subcolecaoId, _alvo: v.alvo, _rev_base: v.revBase });
          if (error) throw error;
          resultado = { rev: null, removida: ((data ?? {}) as { removida?: unknown }).removida === true };
        } else {
          const { data, error } = await supabase.rpc("mural_salvar_aparencia" as any, {
            _colecao_id: v.colecaoId, _subcolecao_id: v.subcolecaoId, _alvo: v.alvo,
            _cor_fundo: v.valores.corFundo, _cor_titulo: v.valores.corTitulo, _fonte_titulo: v.valores.fonteTitulo, _tamanho_titulo: v.valores.tamanhoTitulo, _rev_base: v.revBase,
          });
          if (error) throw error;
          const r = (data ?? {}) as { id?: unknown; rev?: unknown };
          if (typeof r.id !== "string" || r.id === "" || typeof r.rev !== "number" || !Number.isInteger(r.rev)) throw new Error("O servidor respondeu a aparência de um jeito que a tela não entende.");
          resultado = { rev: r.rev, removida: false };
        }
      } catch (e) {
        if ((e as { code?: unknown } | null)?.code === "P0409") await releituraDoQuadro();
        throw e;
      }
      await releituraDoQuadro();
      return resultado;
    },
  });

  return { pedirTroca, cancelarTroca, decidirTroca, confirmarResultado, criarVaga, excluirVaga, virarCard, repetir, salvarAdesivo, excluirAdesivo, redimensionarAdesivo, salvarReferencias, salvarAparencia };
}

// ───────────────────────────── Repetição ─────────────────────────────

/**
 * As duplicações rodam UMA DE CADA VEZ (a lib `duplicar-card` não trava duas ao mesmo tempo: a versão da cópia é "a maior da família + 1", e duas juntas dariam a mesma): esta fila é do módulo (vale
 * para qualquer tela e para qualquer instância do hook). Uma que falha não trava a seguinte.
 */
let duplicando: Promise<unknown> = Promise.resolve();
function emFila<T>(tarefa: () => Promise<T>): Promise<T> {
  const p = duplicando.then(tarefa, tarefa);
  duplicando = p.catch(() => undefined);
  return p;
}

/** Lê UMA linha pelo id (a leitura que não acha nada é erro: P0002 `nao_encontrado: mural_vaga` para a vaga, para o texto sair em português). */
async function lerLinha(tabela: string, colunas: string, id: string, naoAchou: { code: string; message: string }): Promise<Record<string, unknown>> {
  const { data, error } = await (supabase.from(tabela as any) as any).select(colunas).eq("id", id);
  if (error) throw error;
  const linha = (data as Array<Record<string, unknown>> | null)?.[0];
  if (!linha) throw naoAchou;
  return linha;
}

const SUMIU_VAGA = { code: "P0002", message: "nao_encontrado: mural_vaga" };
const SUMIU_COLECAO = { code: "P0001", message: "mural_vaga_invalida: colecao" };
const SUMIU_SUBCOLECAO = { code: "P0001", message: "mural_vaga_invalida: subcolecao" };

/** `mural_vaga_concluir` com o card que nasceu. Se falha, o erro leva `cardCriadoId` (o card JÁ existe: quem chama refaz só esta parte), `bomFalhou` (a ficha dele não foi gravada) e `bomCampos` (os campos que a porta cobrou, se foi isso). */
async function concluirVaga(vagaId: string, cardId: string, bomFalhou = false, bomCampos: string[] | null = null): Promise<void> {
  const { error } = await supabase.rpc("mural_vaga_concluir" as any, { _vaga_id: vagaId, _modelo_id: cardId });
  if (error) {
    (error as any).cardCriadoId = cardId;
    (error as any).bomFalhou = bomFalhou;
    (error as any).bomCampos = bomCampos;
    throw error;
  }
}

/** O aviso do NCM do Duplicar do Sheet (`ncmParaDuplicar`), para o card base. A cópia já existe: se a leitura falha, sem aviso (nunca derruba a repetição). */
async function avisoDoNcm(baseId: string): Promise<string | null> {
  try {
    const { data, error } = await (supabase.from("modelos") as any).select("ncm").eq("id", baseId);
    if (error) return null;
    const ncm = (data as Array<{ ncm?: string | null }> | null)?.[0]?.ncm;
    return ncmParaDuplicar(ncm).aviso;
  } catch {
    return null;
  }
}

/**
 * O contrato do banco (`mural_vaga_concluir`): a vaga só conclui se o card novo foi duplicado (`modelo_base_id`), nasceu DEPOIS da vaga, na MESMA semana e subcoleção (o nome de agora) e é interno. Por isso o destino sai
 * do BANCO e não da tela: a vaga relida agora (se outra pessoa já a usou ou excluiu, NADA é duplicado), a coleção (nome e o mês/ano dela, como o Criar card e o Replicar) e o nome da subcoleção de agora; a semana e a
 * subcoleção da vaga vão EXATAMENTE como estão. Só a data do lançamento vem da tela (a que o quadro mostra).
 */
async function repetirVaga(v: RepetirArgs): Promise<ResultadoRepeticao> {
  // 2ª tentativa depois de a vaga não concluir: o card já existe, só conclui (nunca duplica outra vez)
  if (v.modeloCriadoId) {
    const campos = v.bomFalhou ? v.bomCampos ?? null : null;
    await concluirVaga(v.vaga.id, v.modeloCriadoId, !!v.bomFalhou, campos);
    return { cardId: v.modeloCriadoId, bomFalhou: !!v.bomFalhou, bomCampos: campos, avisoNcm: await avisoDoNcm(v.baseId) };
  }
  const vagaAgora = await lerLinha("mural_vagas", "id, colecao_id, subcolecao_id, semana", v.vaga.id, SUMIU_VAGA);
  const colecaoId = String(vagaAgora.colecao_id);
  const subId = typeof vagaAgora.subcolecao_id === "string" && vagaAgora.subcolecao_id ? vagaAgora.subcolecao_id : null;
  const colecao = await lerLinha("colecoes", "id, nome, mes_id, ano_id", colecaoId, SUMIU_COLECAO);
  const subcolecao = subId ? String((await lerLinha("colecao_subcolecoes", "id, nome", subId, SUMIU_SUBCOLECAO)).nome ?? "") : null;
  const destino: DestinoDuplicar = {
    colecao_id: colecaoId, colecao: String(colecao.nome ?? ""), subcolecao, semana: (vagaAgora.semana as string | null) ?? null,
    data_lancamento: v.dataLancamento, mes_id: (colecao.mes_id as string | null) ?? null, ano_id: (colecao.ano_id as string | null) ?? null,
  };

  let cardId: string;
  let bomFalhou = false;
  let bomCampos: string[] | null = null;
  try {
    cardId = (await duplicarCardPorId(v.baseId, destino)).id;
  } catch (e: any) {
    // o card JÁ nasceu e só a gravação da ficha (BOM) falhou: não desfaz; a vaga é concluída com ele (senão a vaga ficaria e o próximo clique faria outra cópia).
    // Se a falha foi a recusa por obrigatório da porta de criação (a janela do marcador venceu), os campos que faltam vão no resultado (Task 9, B2).
    if (e?.etapaFalha === "tecidos" && typeof e?.cardCriadoId === "string") { cardId = e.cardCriadoId; bomFalhou = true; bomCampos = camposDaRecusaDaPorta(e); }
    else throw e;
  }
  await concluirVaga(v.vaga.id, cardId, bomFalhou, bomCampos);
  return { cardId, bomFalhou, bomCampos, avisoNcm: await avisoDoNcm(v.baseId) };
}
