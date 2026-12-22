// Mural — o ANFITRIÃO das vagas (Task 10): dá ao quadro o contexto (`MuralVagasContext`: quem edita e os 3 cliques) e é dono dos diálogos, FORA da janela com zoom do quadro (um diálogo ali dentro herdaria o `transform`):
// "Nova vaga" (`+ vaga`), "Deseja criar este card?" / "Deseja criar esta repetição?" (a vaga) e o "Tem certeza?" do "×". Cada diálogo só é montado enquanto aberto (nada de vaga é lido, nem o cliente de permissão
// é pedido, com tudo fechado); cada um guarda só o PEDIDO (a vaga é uma foto de quando abriu; o resto vem sempre da leitura de agora).
// O `value` do Provider é estável: as 3 funções são `useCallback` e `podeEditar` é um booleano.
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { CriarCardDaVagaDialog } from "@/components/mural/CriarCardDaVagaDialog";
import { MuralNovaVagaDialog } from "@/components/mural/MuralNovaVagaDialog";
import { MuralVagasContext, type MuralVagas, type PedidoNovaVaga } from "@/components/mural/mural-vagas-contexto";
import { ConfirmarAcaoDialog, type PedidoConfirmacao } from "@/components/shared/ConfirmarAcaoDialog";
import { useMuralAcoes } from "@/hooks/useMuralAcoes";
import { mensagemErro } from "@/lib/erro-mensagem";
import type { EntradaMural, MuralVaga } from "@/lib/mural/tipos";

/** O "×" da vaga: pergunta antes (o servidor também confere: só o autor ou o administrador exclui). */
function ExcluirVagaConfirmar({ vaga, onFechar }: { vaga: MuralVaga; onFechar: () => void }) {
  const { excluirVaga } = useMuralAcoes();
  const emVoo = useRef(false);
  const nome = vaga.nomeProvisorio?.trim();

  async function excluir() {
    if (emVoo.current) return;
    emVoo.current = true;
    try {
      await excluirVaga.mutateAsync({ vagaId: vaga.id });
      toast.success("Vaga excluída.");
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível excluir a vaga."));
    } finally {
      emVoo.current = false;
    }
  }

  const pedido: PedidoConfirmacao = {
    titulo: "Excluir esta vaga?",
    descricao: `A vaga${nome ? ` “${nome}”` : ""} sai do Mural. Nenhum card é apagado.`,
    confirmar: "Excluir vaga",
    cancelar: "Cancelar",
    destrutivo: true,
    onConfirmar: () => { void excluir(); },
  };
  return <ConfirmarAcaoDialog pedido={pedido} onClose={onFechar} />;
}

export function MuralVagasHost({ entrada, podeEditar, children }: { entrada: EntradaMural | null; podeEditar: boolean; children: ReactNode }) {
  const [nova, setNova] = useState<PedidoNovaVaga | null>(null);
  const [aberta, setAberta] = useState<MuralVaga | null>(null);
  const [paraExcluir, setParaExcluir] = useState<MuralVaga | null>(null);
  const aoNovaVaga = useCallback((pedido: PedidoNovaVaga) => setNova(pedido), []);
  const aoAbrirVaga = useCallback((vaga: MuralVaga) => setAberta(vaga), []);
  const aoExcluirVaga = useCallback((vaga: MuralVaga) => setParaExcluir(vaga), []);
  const fecharNova = useCallback(() => setNova(null), []);
  const fecharAberta = useCallback(() => setAberta(null), []);
  const fecharExcluir = useCallback(() => setParaExcluir(null), []);
  const valor = useMemo<MuralVagas>(() => ({ podeEditar, aoNovaVaga, aoAbrirVaga, aoExcluirVaga }), [podeEditar, aoNovaVaga, aoAbrirVaga, aoExcluirVaga]);
  const existe = !!aberta && !!entrada && entrada.vagas.some((v) => v.id === aberta.id);
  return (
    <MuralVagasContext.Provider value={valor}>
      {children}
      <MuralNovaVagaDialog pedido={nova} entrada={entrada} onFechar={fecharNova} />
      {aberta && entrada && <CriarCardDaVagaDialog vaga={aberta} entrada={entrada} existe={existe} onFechar={fecharAberta} />}
      {paraExcluir && <ExcluirVagaConfirmar vaga={paraExcluir} onFechar={fecharExcluir} />}
    </MuralVagasContext.Provider>
  );
}
