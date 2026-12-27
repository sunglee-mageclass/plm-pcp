// PR-GRADE-2 — RASCUNHO + SALVAR da grade de tamanhos de UM produto REVENDA na Lista tipo Excel (a única origem que edita na lista).
// STAGING: editar só mexe no rascunho (`useCardDraft`, id = `<modelo>::grade`, no `CardDraftsProvider` da Aba — entra no "Salvar (N)" e na guarda
// de não salvos); NADA grava antes do Salvar. O Salvar chama `salvar_grade_revenda` (a MESMA RPC do Sheet) via `salvarGradeRevenda`
// (lib/produto-grade/grade-revenda.ts: estado COMPLETO + CAS por `rev` + conferência de conteúdo). P0409 = recarrega SÓ esta grade, avisa
// e MANTÉM o rascunho (as células editadas); o resto da Lista não se mexe.
//
// Âncoras (mesmo molde de `useRascunhoProduto`): com o rascunho SUJO nada acompanha o servidor — a âncora (o que a pessoa viu quando começou a
// editar), o `rev` e a grade "conferida" ficam congelados; as células NÃO editadas mostram sempre o servidor mais novo.
//
// LACRADO (revisão da Task 7, I1): se o lacre chega AO VIVO (outra pessoa fechou o produto) com este rascunho sujo, as células já travaram e o Salvar seria recusado
// — então o rascunho DESTA grade é descartado (volta ao servidor; "Salvar (N)", banner e selo saem junto), a pessoa é avisada UMA vez e reabrir NÃO o ressuscita.
// Só esta grade: as outras linhas e o resto da MESMA linha (nome, preço…) são outros rascunhos e ficam como estão.
//
// DONO DA GRADE (E2, Task 10 I1): mesma armadilha com o dono — outra pessoa vincula o produto a uma OC (ou o recebimento/CQ é confirmado) e a lista relê `dono` = `oc`/`real` com este rascunho sujo.
// As células travam e o Salvar seria recusado (`grade_pela_oc`/`grade_real_existe`): o rascunho DESTA grade é descartado pelo MESMO efeito do lacre (1 efeito só: nunca 2 avisos), com o aviso do dono,
// esperando o Salvar em voo acabar. Se o banco recusar por dono (aba velha: a lista ainda achava a grade livre), a leitura da grade é invalidada e a matriz trava na hora.
//
// PROPORÇÃO (E2, mão dupla produto ↔ card): a cor TOCADA tem de seguir a proporção do produto (a mesma conta do banco, `coresForaDaProporcao`). A tela marca a cor, mostra a linha certa
// ("Usar sugestão") e o Salvar NÃO chama o servidor com cor fora da proporção ("Verifique a proporção." + a cor). Se o banco recusar mesmo assim (aba velha: a proporção do produto
// mudou), a recusa `grade_fora_proporcao` vira o mesmo texto, com o nome da cor, e a grade é relida. Depois de salvar, as telas do produto (`produtos-acabados`) são relidas.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useCardDraft } from "@/components/shared/card-drafts/useCardDraft";
import { lerGradeServidorComprado } from "@/components/planejamento/planejamento-detail/ficha/persistir-bom";
import { mensagemLacrado } from "@/lib/erro-mensagem";
import { textoDesfeitoPeloLacre, type Lacre } from "@/lib/lacrado";
import type { Origem } from "@/lib/origem";
import { TEXTO_VERIFIQUE_PROPORCAO, type DonoGrade } from "@/lib/grade-comprado";
import {
  celulasDaGrade,
  chaveCelula,
  coresForaDaProporcao,
  ehRecusaForaProporcao,
  ehRecusaGradePeloDono,
  linhaComEdicoes,
  qtdValida,
  salvarGradeRevenda,
  separarChave,
  TEXTO_CONFLITO_GRADE,
  textoGradeVoltouPeloDono,
  textoRecusaForaProporcao,
  type CorForaProporcao,
  type GradePorCor,
} from "@/lib/produto-grade/grade-revenda";
import { ehConflitoRev, textoErroSalvar } from "@/lib/produto-grade/salvar";
import type { SalvarCtx } from "./ProdutosGradeTabela";
import { chaveGradeTamanhos, type DadosBrutos } from "./useProdutoGradeTamanhos";

type Celulas = Record<string, number>;

/** Mantém a MESMA referência enquanto o conteúdo não muda (a `base` do `useCardDraft` tem de ser estável). */
function useEstavel<T>(valor: T): T {
  const ref = useRef(valor);
  if (ref.current !== valor && JSON.stringify(ref.current) !== JSON.stringify(valor))
    ref.current = valor;
  return ref.current;
}

export function useRascunhoGradeRevenda({
  modeloId,
  nome,
  refProduto = null,
  origem,
  rev,
  grades,
  nums,
  tamanhos,
  sc,
  lacre,
  dono = null,
  acessorio = false,
  proporcao = null,
  cores = [],
  rotuloTamanho,
  onSujoChange,
}: {
  modeloId: string;
  nome: string;
  /** REF oficial do card: o resumo do Salvar em lote nomeia a linha que falhou como "REF – Nome". */
  refProduto?: string | null;
  origem: Origem;
  /** `modelos.rev` lido junto com a grade (base do CAS). */
  rev: number | null;
  /** A grade do SERVIDOR (`variante_numero → tamanho → qtd`). */
  grades: GradePorCor;
  /** `variante_numero` das cores (linhas) e as chaves dos tamanhos (colunas) da matriz. */
  nums: readonly number[];
  tamanhos: readonly string[];
  sc: SalvarCtx;
  /** O lacre do card AGORA (`lacreDaLinha(modelo)`): ao virar lacrado com o rascunho sujo, o rascunho da grade é descartado e a pessoa avisada. */
  lacre?: Pick<Lacre, "lacrado" | "porNome"> | null;
  /** Quem manda na grade AGORA (`useProdutoGradeTamanhos().dono`): ao virar `oc`/`real` com o rascunho sujo, o rascunho da grade é descartado e a pessoa avisada. */
  dono?: DonoGrade | null;
  /** Grupo do produto = Acessórios (grade única `{UN: total}`, sempre na proporção). */
  acessorio?: boolean;
  /** `grade_proporcao` do produto (tamanho → peso); `null` = não lida (a conferência local não bloqueia: o servidor confere). */
  proporcao?: Record<string, number> | null;
  /** As cores da matriz (nome para o aviso da proporção). */
  cores?: readonly { num: number; label: string }[];
  /** Nome curto do tamanho para o texto da linha sugerida ("36|PP" → "PP"). */
  rotuloTamanho?: (tam: string) => string;
  /** Avisa a linha-mãe (bloqueia recolher com rascunho). */
  onSujoChange?: (sujo: boolean) => void;
}) {
  const qc = useQueryClient();
  const base = useEstavel(
    useMemo(() => celulasDaGrade(grades, nums, tamanhos), [grades, nums, tamanhos]),
  );
  const gradesEstavel = useEstavel(grades);
  const [erro, setErro] = useState<string | null>(null);

  const ancoraRef = useRef<Celulas>(base);
  const baseAtualRef = useRef<Celulas>(base);
  baseAtualRef.current = base;
  // O que ACABEI de salvar e a releitura ainda não trouxe: até a base nova chegar, é a referência da grade limpa.
  const salvoRef = useRef<Celulas | null>(null);
  const baseVistaRef = useRef(base);
  if (baseVistaRef.current !== base) {
    baseVistaRef.current = base;
    salvoRef.current = null;
  }
  const conferidaRef = useRef<GradePorCor>(gradesEstavel);
  const revBaseRef = useRef<number | null>(rev);
  // Proporção/cores/nomes do render MAIS NOVO: o Salvar lê por aqui (nunca a closure velha).
  const acessorioRef = useRef(acessorio);
  acessorioRef.current = acessorio;
  const proporcaoRef = useRef(proporcao);
  proporcaoRef.current = proporcao;
  const corDeRef = useRef((num: number): string | null => cores.find((c) => c.num === num)?.label ?? null);
  corDeRef.current = (num) => cores.find((c) => c.num === num)?.label ?? null;
  const rotuloRef = useRef(rotuloTamanho);
  rotuloRef.current = rotuloTamanho;
  /** As cores fora da proporção para um conjunto de células editadas, sobre a grade como a pessoa a viu (`conferida`). */
  const foraDaProporcaoDe = useCallback((editadas: Celulas, pesos = proporcaoRef.current): CorForaProporcao[] => {
    // Proporção não lida: não bloqueia (o servidor confere de qualquer jeito).
    if (pesos == null) return [];
    const tocadas = [...new Set(Object.keys(editadas).map((k) => separarChave(k).num))];
    return coresForaDaProporcao({
      acessorio: acessorioRef.current,
      proporcao: pesos,
      tocadas,
      linhaDe: (num) => linhaComEdicoes(conferidaRef.current[num], editadas, num),
    });
  }, []);
  const salvarFn = useCallback(
    async (mudancas: Partial<Celulas>) => {
      setErro(null);
      const enviadas: Celulas = {};
      for (const [k, v] of Object.entries(mudancas)) enviadas[k] = qtdValida(v);
      // O `rev` que ESTE Salvar já subiu na linha (o cabeçalho do produto salvou antes, no mesmo "Salvar (N)") não é conflito.
      const salvoPelaLinha = sc.revSalvoRef.current.get(modeloId);
      const revBase =
        salvoPelaLinha != null &&
        (revBaseRef.current == null || salvoPelaLinha > revBaseRef.current)
          ? salvoPelaLinha
          : revBaseRef.current;
      // Cor fora da proporção do produto: nem chama o servidor (ele recusaria igual). O rascunho fica; a cor já está marcada na matriz com o aviso dela (o mesmo texto) — por isso NÃO se grava `erro` aqui (seriam 2 alertas iguais).
      const fora = foraDaProporcaoDe(enviadas);
      if (fora.length > 0) {
        sc.reportar({ id: modeloId, nome, ref: refProduto, tipo: "erro" });
        throw new Error(`${TEXTO_VERIFIQUE_PROPORCAO} ${fora.map((f) => corDeRef.current(f.num) ?? `Cor ${f.num}`).join(", ")}`);
      }
      try {
        await salvarGradeRevenda({
          modeloId,
          revBase,
          conferida: conferidaRef.current,
          mudancas: enviadas,
          lerServidor: (id, r) => lerGradeServidorComprado(id, () => r),
          rpc: (n, a) =>
            supabase.rpc(n as never, a as never) as unknown as PromiseLike<{ error: unknown }>,
        });
        salvoRef.current = { ...baseAtualRef.current, ...enviadas };
        // Relê ANTES de liberar: a grade nova + o `rev` novo chegam juntos (a próxima edição já parte do servidor).
        try {
          await qc.refetchQueries({ queryKey: chaveGradeTamanhos(modeloId, origem) });
          const fresco = qc.getQueryData<DadosBrutos>(chaveGradeTamanhos(modeloId, origem));
          if (fresco) {
            conferidaRef.current = fresco.grades;
            revBaseRef.current = fresco.rev;
          }
        } catch {
          /* a próxima leitura atualiza */
        }
        // O produto (Acabado) e a grade do card leem a mesma grade: relê as telas deles (a mão dupla pode ter mudado a quantidade da cor no produto).
        void qc.invalidateQueries({ queryKey: ["produtos-acabados"] });
        void qc.invalidateQueries({ queryKey: ["modelo-grades-revenda", modeloId] });
        sc.reportar({ id: modeloId, nome, ref: refProduto, tipo: "ok", enviou: true });
      } catch (e) {
        if (ehConflitoRev(e)) {
          // Alguém salvou no meio: recarrega SÓ esta grade (as outras linhas seguem), re-baseliza o `rev` e a grade conferida e MANTÉM o
          // rascunho (as células editadas) para a pessoa conferir e salvar de novo. Falha na releitura não esconde o conflito.
          try {
            await qc.refetchQueries({ queryKey: chaveGradeTamanhos(modeloId, origem) });
            const fresco = qc.getQueryData<DadosBrutos>(chaveGradeTamanhos(modeloId, origem));
            if (fresco) {
              conferidaRef.current = fresco.grades;
              revBaseRef.current = fresco.rev;
            }
          } catch {
            /* a próxima leitura atualiza; o aviso do conflito fica */
          }
          setErro(TEXTO_CONFLITO_GRADE);
          sc.reportar({ id: modeloId, nome, ref: refProduto, tipo: "conflito" });
        } else {
          sc.aoErro(e);
          // A grade já tem DONO (OC encomendada / recebido) e a lista ainda achava que era livre: relê o dono (a matriz trava na hora e o efeito abaixo descarta o rascunho).
          if (ehRecusaGradePeloDono(e)) void qc.invalidateQueries({ queryKey: chaveGradeTamanhos(modeloId, origem) });
          // Aba velha: o banco recusou a cor por proporção. Relê a grade/proporção e mostra o MESMO texto da conferência local, com o nome da cor.
          let textoProporcao: string | null = null;
          if (ehRecusaForaProporcao(e)) {
            let pesos = proporcaoRef.current;
            try {
              await qc.refetchQueries({ queryKey: chaveGradeTamanhos(modeloId, origem) });
              pesos = qc.getQueryData<DadosBrutos>(chaveGradeTamanhos(modeloId, origem))?.pesos ?? pesos;
            } catch {
              /* a próxima leitura atualiza; vale o texto com a proporção que a tela tinha */
            }
            textoProporcao = textoRecusaForaProporcao(e, {
              corDe: (n) => corDeRef.current(n),
              sugestaoDe: (n) => foraDaProporcaoDe(enviadas, pesos).find((f) => f.num === n) ?? null,
              rotulo: rotuloRef.current,
            });
          }
          setErro(textoProporcao ?? textoErroSalvar(e));
          // Recusa por LACRE: o rascunho desta grade sai sozinho quando a lista relê o lacre — o resumo do Salvar conta isso em vez de mandar olhar o alerta da linha.
          sc.reportar({ id: modeloId, nome, ref: refProduto, tipo: "erro", lacrado: mensagemLacrado(e) != null, donoGrade: ehRecusaGradePeloDono(e) });
        }
        throw e;
      }
    },
    [sc, modeloId, nome, refProduto, origem, qc, foraDaProporcaoDe],
  );

  const draft = useCardDraft<Celulas>({
    id: `${modeloId}::grade`,
    base,
    salvarFn,
    onDescartar: () => setErro(null),
  });
  const { valor: valorBruto, dirty, patch, descartar, salvando } = draft;
  if (!dirty) {
    // Limpa: tudo acompanha o servidor (suja, FICA o de quando começou a editar).
    ancoraRef.current = salvoRef.current ?? base;
    conferidaRef.current = gradesEstavel;
    if (rev != null && (revBaseRef.current == null || rev > revBaseRef.current))
      revBaseRef.current = rev;
  }
  // Lacre chegou com o rascunho sujo (I1): descarta SÓ esta grade e avisa. Depois do descarte `dirty` é false, então o aviso sai uma vez por chegada do lacre.
  // N1: com um Salvar EM VOO espera ele terminar — descartar no meio dizia "desfeito" de um Salvar que ia dar certo e, se o banco recusasse, o rascunho voltava sujo e preso.
  // Quando o Salvar acaba (`salvando` volta a false), o efeito roda de novo: deu certo = limpo (nada a descartar); foi recusado = o rascunho sai aqui, uma vez.
  const lacrado = lacre?.lacrado === true;
  const lacradoPorRef = useRef<string | null>(null);
  lacradoPorRef.current = lacre?.porNome ?? null;
  const nomeRef = useRef(nome);
  nomeRef.current = nome;
  // Dono (Task 10 I1): o MESMO efeito (nunca 2 efeitos vendo o mesmo `dirty` no mesmo commit: seriam 2 avisos); o lacre vale primeiro. A dependência é o booleano (o objeto `dono` é novo a cada leitura); o nº da OC vai por ref.
  const donoTrava = dono?.estado === "real" || dono?.estado === "oc";
  const donoRef = useRef<DonoGrade | null>(dono);
  donoRef.current = dono;
  useEffect(() => {
    if ((!lacrado && !donoTrava) || !dirty || salvando) return;
    descartar();
    const aviso = lacrado
      ? textoDesfeitoPeloLacre(lacradoPorRef.current, { nome: nomeRef.current })
      : textoGradeVoltouPeloDono(donoRef.current, nomeRef.current);
    if (aviso) toast.warning(aviso);
  }, [lacrado, donoTrava, dirty, salvando, descartar]);
  const ancora = ancoraRef.current;
  const editada = (k: string) => dirty && !Object.is(valorBruto[k], ancora[k]);
  useEffect(() => {
    if (!dirty) setErro(null);
  }, [dirty]);

  const onSujoRef = useRef(onSujoChange);
  onSujoRef.current = onSujoChange;
  useEffect(() => {
    onSujoRef.current?.(dirty);
  }, [dirty]);
  useEffect(() => () => onSujoRef.current?.(false), []);

  /** O que a célula mostra: a editada vale o rascunho; as outras, o servidor mais novo. */
  const valorDe = (num: number, tam: string) => {
    const k = chaveCelula(num, tam);
    return editada(k) ? (valorBruto[k] ?? 0) : (base[k] ?? 0);
  };
  const editar = (num: number, tam: string, v: number) =>
    patch(chaveCelula(num, tam), qtdValida(v));
  /** Σ da linha (derivado, nunca editado): células da matriz já com o rascunho + qualquer outro tamanho que a linha tenha no servidor. */
  const totalDe = (num: number) => {
    const visiveis = new Set(tamanhos);
    let soma = 0;
    for (const t of tamanhos) soma += valorDe(num, t);
    for (const [t, q] of Object.entries(gradesEstavel[num] ?? {}))
      if (!visiveis.has(t)) soma += Number(q) || 0;
    return soma;
  };

  // Cores TOCADAS fora da proporção AGORA (a conta do banco sobre o que está na tela): marca a cor e dá a linha certa antes de salvar.
  const editadasAgora: Celulas = {};
  if (dirty) for (const num of nums) for (const t of tamanhos) {
    const k = chaveCelula(num, t);
    if (editada(k)) editadasAgora[k] = qtdValida(valorBruto[k]);
  }
  const foraProporcao = Object.keys(editadasAgora).length > 0 ? foraDaProporcaoDe(editadasAgora) : [];
  /** Põe na cor a linha que a proporção do produto daria para o mesmo total (só tamanhos que a matriz mostra). */
  const usarSugestao = (num: number) => {
    const f = foraProporcao.find((x) => x.num === num);
    if (!f || f.semProporcao) return;
    for (const t of tamanhos) patch(chaveCelula(num, t), qtdValida(f.esperado[t] ?? 0));
  };

  return {
    dirty,
    erro,
    valorDe,
    editar,
    totalDe,
    celulaEditada: (num: number, tam: string) => editada(chaveCelula(num, tam)),
    foraProporcao,
    /** A sugestão só se aplica se todos os tamanhos da linha certa estão na matriz (senão a tela só mostra o texto). */
    podeUsarSugestao: (f: CorForaProporcao) => !f.semProporcao && Object.keys(f.esperado).every((t) => tamanhos.includes(t)),
    usarSugestao,
  };
}
