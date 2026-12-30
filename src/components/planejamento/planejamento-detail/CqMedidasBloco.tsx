// Bloco "Medidas do CQ do PCP" — fim da seção 1 do Sheet do Planejamento (pós-F, Task 2). SÓ LEITURA: mostra o que o CQ do PCP gravou; quem mede e corrige continua em PCP › CQ.
//  • Aparece quando o registro existe E há pelo menos 1 medida (cm); com a marca "Pendente" ou "Confirmado por <nome> em <data>" (`estadoDoCq`, no fuso da loja, como o Sheet do CQ do PCP).
//  • Quem não pode ver o CQ do PCP recebe lista vazia do banco (sem erro) → nada é desenhado. Erro de leitura NÃO vira "sem bloco": texto + "Tentar de novo" (`FalhaVersaoAnterior`, um span role=button:
//    a seção mora num fieldset de somente leitura e quem só VÊ o card também precisa conseguir reler — "Somente leitura que NAVEGA", `docs/regras/ui-edicao.md`).
//  • Carregando = nada (sem salto de layout): nem a consulta nem a grade da loja (a ordem das colunas) podem trocar a tabela de lugar depois de aparecer.
//  • Colunas: os tamanhos que aparecem nas medidas, na ordem da grade da loja no "Tamanho em" do produto; o que a loja tirou da grade vai ao fim (`colunasDasMedidas`). Celular: a tabela rola de lado DENTRO do bloco.
//  • Não importa nenhum componente de edição do CQ do PCP: só as regras puras (`src/lib/cq-pcp-ficha.ts`, `src/lib/tamanho-exibicao.ts`).
import { useMemo } from "react";
import { FalhaVersaoAnterior } from "@/components/shared/FalhaVersaoAnterior";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { useSheetCqMedidas } from "@/hooks/useSheetCqMedidas";
import { useStoreTimezone } from "@/hooks/useStoreTimezone";
import { useTamanhosDaLoja } from "@/hooks/useTamanhosDaLoja";
import { rotuloDaColuna } from "@/lib/cq-pcp-ficha";
import { colunasDasMedidas, estadoDoCq, linhaDaMedida, temMedidaNoCq, TEXTO_ERRO_CARGA_CQ, TITULO_BLOCO_CQ } from "@/lib/sheet-cq-medidas";
import { tamanhosVisiveis, tipoEfetivo } from "@/lib/tamanho-exibicao";

export function CqMedidasBloco({ modeloId, tamanhoTipo }: { modeloId: string | null; tamanhoTipo: string | null }) {
  const q = useSheetCqMedidas(modeloId);
  const grade = useTamanhosDaLoja();
  const fuso = useStoreTimezone();
  const tipo = tipoEfetivo(tamanhoTipo);
  const registro = q.data ?? null;
  const linhas = registro?.linhas;

  // A ordem da loja = os tamanhos visíveis no "Tamanho em" do produto (o lado escolhido), na ordem da grade; os que têm medida e são do outro lado entram junto (`comValor`), sem sumir.
  const colunas = useMemo(() => {
    const comMedida = new Set<string>((linhas ?? []).flatMap((l) => (Array.isArray(l.medidas) ? l.medidas.map((m) => m.tam) : [])));
    const ordemLoja = tamanhosVisiveis(grade.tamanhos, tipo, comMedida).map((t) => t.chave);
    return colunasDasMedidas(linhas, ordemLoja);
  }, [linhas, grade.tamanhos, tipo]);

  if (!modeloId) return null;
  // Erro só conta sem dado (um refetch que falha depois de uma carga boa mantém o bloco). O aviso não espera a grade: ela não decide se há erro.
  // `errorUpdateCount > 0` (e não só `isError`): no "Tentar de novo" o React Query volta o status para "pending" e zera o erro enquanto relê; sem isto o aviso sumia para o branco
  // e o "Tentando…" nunca aparecia. A falha só deixa a tela quando a releitura traz o dado (ou falha de novo, e então o aviso volta com o botão).
  if (q.data === undefined) {
    if (!q.isError && q.errorUpdateCount === 0) return null;
    return (
      <div className="min-w-0">
        <FalhaVersaoAnterior texto={TEXTO_ERRO_CARGA_CQ} tentando={q.isFetching} onTentar={() => void q.refetch()} />
      </div>
    );
  }
  if (!registro || !temMedidaNoCq(registro.linhas)) return null;
  if (grade.carregando) return null; // a ordem das colunas ainda não chegou: sem ela a tabela trocaria de lugar logo depois

  const confirmado = registro.status === "confirmado";
  return (
    <section aria-label={TITULO_BLOCO_CQ} className="min-w-0 space-y-2" data-testid="sheet-cq-medidas">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">{TITULO_BLOCO_CQ}</h3>
        <StatusBadge tone={confirmado ? "success" : "warning"} className="normal-case tracking-normal">{estadoDoCq(registro, fuso)}</StatusBadge>
      </div>
      {/* `pointer-events-auto`: no perfil "só Peça Teste" o grupo A do Sheet leva `pointer-events-none` (`barraPonteiroFora`); sem isto a tabela não responderia à rolagem de lado (roda/toque).
          `tabIndex={0}` + `role="region"` + nome: uma área que rola precisa de foco para quem navega pelo teclado (setas ← →); o nome é diferente do da `<section>` para o leitor de tela não repetir. Não é campo: continua só leitura. */}
      <div
        tabIndex={0}
        role="region"
        aria-label={`${TITULO_BLOCO_CQ} (tabela)`}
        className="pointer-events-auto w-fit max-w-full overflow-x-auto rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <table className="text-sm">
          <thead className="bg-muted text-left">
            <tr>
              <th scope="col" className="sticky left-0 z-10 whitespace-nowrap bg-muted px-3 py-2 font-medium">Medida (cm)</th>
              {colunas.map((tam) => (
                <th key={tam} scope="col" className="whitespace-nowrap px-3 py-2 text-center font-medium tabular-nums">{rotuloDaColuna(tam, tipo)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {registro.linhas.map((l, i) => (
              <tr key={`${l.chave}-${i}`} className="border-t">
                <th scope="row" className="sticky left-0 z-10 whitespace-nowrap bg-background px-3 py-2 text-left font-medium">{l.rotulo}</th>
                {linhaDaMedida(l, colunas).map((txt, j) => (
                  <td key={colunas[j]} className="whitespace-nowrap px-3 py-2 text-center tabular-nums">{txt}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
