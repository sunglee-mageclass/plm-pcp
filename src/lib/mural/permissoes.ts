/**
 * Mural — as chaves de permissão PRÓPRIAS (23/dez; plano `docs/superpowers/plans/2026-12-23-mural-permissoes.md`) e as BANDEIRAS que a tela lê delas. A página `criacao_mural` (Ver/Editar) e 6 opções
 * `soEdicao` moram no catálogo (`@/lib/permissions-catalog`, módulo `criacao`, logo depois de `criacao_planejamento`). O servidor é a autoridade
 * (cada RPC `mural_*` confere a chave da ação); a tela só mostra ou esconde o controle.
 *
 * `permissoesDoMural` é a FONTE ÚNICA das bandeiras: recebe `canView`/`canEdit` por argumento (puro, testável sem React; o hook `useMuralPermissoes` só o liga ao `useAuth`).
 * Este arquivo NÃO importa nada: o catálogo escreve as chaves LITERAIS de propósito e o teste `mural-permissoes-catalogo.test.ts` compara
 * os dois lados, então um erro de digitação em qualquer um deles aparece.
 */

/** A página: "Ver" abre o Mural; "Editar" vale só para o Duplicar da vaga de Repetição (as 6 opções abaixo não dependem dele, dependem do Ver). */
export const CHAVE_MURAL = "criacao_mural";
/** Pedir e cancelar a troca de lançamento, "Confirmar" o resultado e arrastar a peça. Não exige editar o Planejamento nem o Desenvolvimento. */
export const CHAVE_MOVER = "criacao_mural:mover_lancamento";
/** Aprovar ou recusar os pedidos de troca. Separada de `CHAVE_MOVER` (quem pede não aprova só por pedir) e também sem exigir o Planejamento. */
export const CHAVE_APROVAR_TROCA = "criacao_mural:aprovar_troca_lancamento";
/** Criar, excluir e transformar vaga em card. Exige também editar o Planejamento de Produto ou o Desenvolvimento. */
export const CHAVE_VAGAS = "criacao_mural:vagas";
/** Colar, mudar e apagar os próprios adesivos. Exige também editar o Planejamento de Produto ou o Desenvolvimento. */
export const CHAVE_ADESIVOS = "criacao_mural:adesivos";
/** Adicionar, tirar e ordenar as fotos de referência. Exige também editar o Planejamento de Produto ou o Desenvolvimento. */
export const CHAVE_REFERENCIAS = "criacao_mural:referencias";
/** Mudar cores e fontes da coleção e da subcoleção. Exige também editar o Planejamento de Produto ou o Desenvolvimento. */
export const CHAVE_APARENCIA = "criacao_mural:aparencia";

/** As 6 opções, na ordem em que o editor de permissões as mostra (sem a página `CHAVE_MURAL`). */
export const CHAVES_OPCOES_MURAL: readonly string[] = [
  CHAVE_MOVER,
  CHAVE_APROVAR_TROCA,
  CHAVE_VAGAS,
  CHAVE_ADESIVOS,
  CHAVE_REFERENCIAS,
  CHAVE_APARENCIA,
];

/** As páginas do Planejamento de Produto e do Desenvolvimento: a BASE de vagas, adesivos, fotos de referência, aparência e Duplicar (o servidor confere as mesmas). */
const PAGINA_PLANEJAMENTO = "criacao_planejamento";
const PAGINA_DESENVOLVIMENTO = "criacao_desenvolvimento";

/** O texto de cada aviso: aparece no lugar do controle desligado (ou do arrasto sem efeito) e diz o que falta, sem jargão. */
export const AVISO_SEM_MOVER = "Você não tem a permissão “Mover card para outro lançamento”. Peça a quem administra a loja.";
export const AVISO_FALTA_BASE = "Para isto é preciso também poder editar o Planejamento de Produto ou o Desenvolvimento. Peça a quem administra a loja.";
export const AVISO_DUPLICAR = "Duplicar exige também poder editar o Planejamento de Produto. Peça a quem administra a loja.";
/** Quem NÃO edita o Mural: `permissoesDoMural().aviso.duplicar` fica nulo (o aviso acima só vale para quem edita o Mural e falta o Planejamento, e seria falso para quem edita o Planejamento). Usado pelo Dialog da vaga de Repetição. */
export const AVISO_DUPLICAR_SEM_MURAL = "Duplicar exige poder editar o Mural e o Planejamento de Produto. Peça a quem administra a loja.";
export const AVISO_ABRIR_FICHA = "Você vê a peça no Mural, mas a ficha do card abre só para quem tem o Planejamento de Produto.";

/**
 * O que a pessoa pode fazer no Mural. Cada bandeira `true` quer dizer "o controle funciona"; o servidor confere de novo.
 * `aviso.<área>` é o texto para mostrar quando o controle fica visível mas desligado (ou o gesto não faz nada); `null` = não há o que avisar (pode, ou nem tem a opção e o controle some).
 * `aprovar` não tem aviso: sem a opção a aba "Aprovações" só lista, sem botões.
 */
export type PermissoesMural = {
  /** Pedir e cancelar a troca de lançamento, "Confirmar" o resultado e arrastar a peça (`CHAVE_MOVER`; não exige a BASE). */
  mover: boolean;
  /** Aprovar ou recusar os pedidos de troca (`CHAVE_APROVAR_TROCA`; não exige a BASE). */
  aprovar: boolean;
  /** Criar, excluir e transformar vaga em card (`CHAVE_VAGAS` + BASE). */
  vagas: boolean;
  /** Colar, mudar e apagar adesivos (`CHAVE_ADESIVOS` + BASE). */
  adesivos: boolean;
  /** Fotos de referência (`CHAVE_REFERENCIAS` + BASE). */
  referencias: boolean;
  /** Cores e fontes da coleção e da subcoleção (`CHAVE_APARENCIA` + BASE). */
  aparencia: boolean;
  /** Duplicar (vaga de Repetição): Editar do Mural (`CHAVE_MURAL`) + Editar do Planejamento. */
  duplicar: boolean;
  /** Abrir a ficha do card (o Sheet do Planejamento): Ver do Planejamento de Produto. */
  abrirFicha: boolean;
  aviso: {
    mover: string | null;
    vagas: string | null;
    adesivos: string | null;
    referencias: string | null;
    aparencia: string | null;
    duplicar: string | null;
    abrirFicha: string | null;
  };
};

/**
 * As bandeiras do Mural, a partir do `canView`/`canEdit` da pessoa (admin da loja e super admin passam em tudo, pelo próprio `canView`/`canEdit`).
 * BASE = editar o Planejamento de Produto OU o Desenvolvimento. Avisos: `mover` e `abrirFicha` sempre que a bandeira é falsa; as 4 opções com BASE só quando a pessoa TEM a opção e falta a BASE
 * (sem a opção o controle simplesmente some); `duplicar` só quando tem Editar do Mural e falta Editar do Planejamento.
 */
export function permissoesDoMural(canView: (chave: string) => boolean, canEdit: (chave: string) => boolean): PermissoesMural {
  const base = canEdit(PAGINA_PLANEJAMENTO) || canEdit(PAGINA_DESENVOLVIMENTO);
  const tem = {
    vagas: canEdit(CHAVE_VAGAS),
    adesivos: canEdit(CHAVE_ADESIVOS),
    referencias: canEdit(CHAVE_REFERENCIAS),
    aparencia: canEdit(CHAVE_APARENCIA),
  };
  const mover = canEdit(CHAVE_MOVER);
  const editaMural = canEdit(CHAVE_MURAL);
  const editaPlanejamento = canEdit(PAGINA_PLANEJAMENTO);
  const duplicar = editaMural && editaPlanejamento;
  const abrirFicha = canView(PAGINA_PLANEJAMENTO);
  const faltaBase = (temOpcao: boolean) => (temOpcao && !base ? AVISO_FALTA_BASE : null);
  return {
    mover,
    aprovar: canEdit(CHAVE_APROVAR_TROCA),
    vagas: tem.vagas && base,
    adesivos: tem.adesivos && base,
    referencias: tem.referencias && base,
    aparencia: tem.aparencia && base,
    duplicar,
    abrirFicha,
    aviso: {
      mover: mover ? null : AVISO_SEM_MOVER,
      vagas: faltaBase(tem.vagas),
      adesivos: faltaBase(tem.adesivos),
      referencias: faltaBase(tem.referencias),
      aparencia: faltaBase(tem.aparencia),
      duplicar: editaMural && !editaPlanejamento ? AVISO_DUPLICAR : null,
      abrirFicha: abrirFicha ? null : AVISO_ABRIR_FICHA,
    },
  };
}
