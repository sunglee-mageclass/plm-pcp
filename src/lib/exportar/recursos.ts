// Recursos do "Exportar dados" que o BANCO DE PRODUÇÃO ainda pode não ter. Coluna/botão que depende de um recurso desligado fica OCULTO
// na tela e nunca vai ao servidor (a RPC recusaria o pedido inteiro com `exportar_campo_invalido: <chave>`).
//
// - `conjunto` = Produto Relacionado no Exportar: coluna "Preço do conjunto" (`preco_conjunto`) e o toggle "Separados / Agrupados".
//   A frente "preço do conjunto" está ARQUIVADA desde 03/dez (decisão do dono): as migrations 20261219140000/150000/160000 NÃO estão em produção
//   (o `_exportar_produtos_core` de lá tem 7 argumentos e não conhece `preco_conjunto` nem `_agrupar`).
//   LIGAR (`conjunto: true`) SÓ JUNTO com as migrations 20261219* — e a 20261219160000 (8 args) tem de ser REGERADA sobre o core novo
//   (20261226100000, com `lancamento`) ANTES de virar a chave; senão o `lancamento` some do banco. Quem trava o descuido é o anti-drift
//   `tests/unit/campos-export.test.ts` ("campo com recurso desligado NÃO está no banco"): ele exige `catalogo SQL tem a chave == RECURSOS[recurso]`
//   na migration mais nova que define o `_exportar_produtos_core`.
//
// Sem import de nada (módulo-folha): quem o importa é que depende dele. O tipo `CampoExport` (@/lib/integracao/campos-export) tipa
// `recurso?: RecursoExport` por `import type` daqui — recurso novo = chave nova em `RECURSOS`, e o catálogo só aceita nomes que existem.
export const RECURSOS = { conjunto: false } as const;

/** Nome de um recurso (= as chaves de `RECURSOS`). */
export type RecursoExport = keyof typeof RECURSOS;
