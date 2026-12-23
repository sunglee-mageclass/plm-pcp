// Mural — o ANFITRIÃO dos adesivos (Task 12): dá ao quadro o contexto (`MuralAdesivosContext`: a lista, quem edita e os 3 cliques) e é dono dos diálogos e das gravações, FORA da janela com zoom do quadro (um diálogo ali dentro
// herdaria o `transform`): "Novo adesivo" / "Editar adesivo" (`MuralAdesivoDialog`), o "Tem certeza?" do excluir e o MOVER (arrastar o adesivo para outro lugar grava na hora, sem diálogo).
// Cada diálogo só é montado enquanto aberto e guarda só o PEDIDO (o adesivo aberto é pelo id: se outra pessoa o excluir com o diálogo aberto, ele fecha).
// QUEM EDITA (23/dez): `podeEditar` = a opção Adesivos + a BASE (editar o Planejamento ou o Desenvolvimento), decidido pelo `MuralPage` (`permissoesDoMural().adesivos`); o servidor confere de novo. `aviso` = o que falta (só para quem TEM a opção e não a BASE): a ferramenta "Adesivo" fica à vista, desligada,
// e o clique mostra o aviso (o quadro decide; aqui ele só vai ao contexto). Os diálogos que GRAVAM (novo, editar, excluir) vão em `ReadOnlyScope value={false}`: quem chega a abri-los já foi liberado por `podeEditar`, e a trava de "somente leitura" da PÁGINA (que o `Dialog` herda) não pode desligá-los por cima.
// ABRIR a nota é de qualquer pessoa que vê o Mural (revisão da Task 12R, I2): quem pode mexer no adesivo (`podeMexerNoAdesivo`) abre "Editar adesivo"; os outros (quem não tem a opção, ou o editor que não é o autor nem administrador) abrem a MESMA janela só para ler (`tipo: "ler"`). Só o
// "Novo adesivo" exige `podeEditar` (a ferramenta que o cria já é só de quem a tem). Quem seria dono da nota (o autor ou o administrador) mas falta a BASE lê a nota com o `aviso` na janela. O `value` do Provider só muda quando a lista (ou a lista dos recolhidos) muda.
// Mover e ESTICAR (Task 12R, a alça de tamanho; `redimensionarAdesivo`): um adesivo por vez (`movendo`, o mesmo para os dois: os dois gravam com o `rev` do adesivo); o cache já recebe o resultado (`useMuralAcoes`), então a nota não pula de volta.
// Recusa do servidor (não é o autor, versão velha: P0409, adesivo excluído) vira toast em PT, a releitura do quadro é da gravação (`onSettled`) e a nota fica como o servidor a tem.
// RECOLHER (Task 12R2): a lista dos adesivos que ESTA pessoa recolheu é uma preferência dela (`useUserPref("mural", "adesivos", "recolhidos")`: ids, no banco `user_ui_prefs`, segue a pessoa em qualquer aparelho) e vai ao quadro pelo contexto.
// Não toca o banco do adesivo, vale para qualquer pessoa (inclusive quem só lê) e o adesivo novo nasce aberto. A cada gravação a lista perde os ids de adesivo EXCLUÍDO, mas só com o quadro mostrando TODAS as coleções (`mostraTodasAsColecoes`):
// com o filtro em algumas coleções a lista do quadro só tem os adesivos delas, e um id que não está nela pode ser de outra coleção (a pessoa volta a ela depois): é preciso guardá-lo. (Excluir um adesivo recolhido: abrir a etiqueta e usar a janela de editar.)
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { MuralAdesivoDialog, type PedidoAdesivo } from "@/components/mural/MuralAdesivoDialog";
import { MuralAdesivosContext, podeMexerNoAdesivo, type MuralAdesivos } from "@/components/mural/mural-adesivos-contexto";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { ConfirmarAcaoDialog, type PedidoConfirmacao } from "@/components/shared/ConfirmarAcaoDialog";
import { useAuth } from "@/hooks/useAuth";
import { useMuralAcoes } from "@/hooks/useMuralAcoes";
import { useUserPref } from "@/hooks/useUiPrefs";
import { mensagemErro } from "@/lib/erro-mensagem";
import type { LugarDoAdesivo } from "@/lib/mural/ancora";
import type { TamanhoAdesivo } from "@/lib/mural/estica";
import type { MuralAdesivo } from "@/lib/mural/tipos";

/** O "Excluir adesivo" do diálogo: pergunta antes (o servidor também confere: só o autor ou o administrador exclui). */
function ExcluirAdesivoConfirmar({ adesivo, onFechar, onExcluido }: { adesivo: MuralAdesivo; onFechar: () => void; onExcluido: () => void }) {
  const { excluirAdesivo } = useMuralAcoes();
  const emVoo = useRef(false);

  async function excluir() {
    if (emVoo.current) return;
    emVoo.current = true;
    try {
      await excluirAdesivo.mutateAsync({ adesivoId: adesivo.id });
      toast.success("Adesivo excluído.");
      onExcluido();
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível excluir o adesivo."), { id: "mural-adesivo-erro" });
    } finally {
      emVoo.current = false;
    }
  }

  const pedido: PedidoConfirmacao = {
    titulo: "Excluir este adesivo?",
    descricao: "O adesivo sai do Mural para toda a equipe. Nenhum card é apagado.",
    confirmar: "Excluir adesivo",
    cancelar: "Cancelar",
    destrutivo: true,
    onConfirmar: () => { void excluir(); },
  };
  return <ConfirmarAcaoDialog pedido={pedido} onClose={onFechar} />;
}

const SEM_ADESIVOS: readonly MuralAdesivo[] = [];
/** O `initial` de `useUserPref` tem de ser ESTÁTICO (ver `useUiPrefs.ts`). */
const NENHUM_RECOLHIDO: string[] = [];

type Props = {
  adesivos?: readonly MuralAdesivo[];
  /** A opção Adesivos + a BASE (`permissoesDoMural().adesivos`). */
  podeEditar: boolean;
  /** O que falta (`permissoesDoMural().aviso.adesivos`): só com a opção Adesivos e sem a BASE. Sem ele (padrão) a pessoa nem tem a opção e a ferramenta some. */
  aviso?: string | null;
  /** O quadro mostra TODAS as coleções (nada marcado no filtro): só então a lista de adesivos é a de todos e um id recolhido que não está nela é de adesivo excluído. Sem isto (padrão) a lista dos recolhidos não é limpa. */
  mostraTodasAsColecoes?: boolean;
  children: ReactNode;
};

export function MuralAdesivosHost({ adesivos: adesivosRecebidos, podeEditar, aviso = null, mostraTodasAsColecoes = false, children }: Props) {
  const adesivos = adesivosRecebidos ?? SEM_ADESIVOS; // leitura que ainda não trouxe a lista (ou testes com a leitura simulada): quadro sem adesivos, nunca erro
  const { user, isTenantAdmin, isSuperAdmin } = useAuth();
  const acoes = useMuralAcoes();
  const { mutateAsync: salvar } = acoes.salvarAdesivo; // estável: o `value` do Provider só muda quando a lista muda
  const { mutateAsync: redimensionar } = acoes.redimensionarAdesivo;
  const usuarioId = user?.id ?? null;
  const ehAdmin = !!(isTenantAdmin || isSuperAdmin);
  // o diálogo guarda só o pedido: "novo" = o lugar; "editar" = o id (o adesivo vem SEMPRE da lista de agora)
  const [novo, setNovo] = useState<LugarDoAdesivo | null>(null);
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const [paraExcluir, setParaExcluir] = useState<MuralAdesivo | null>(null);
  const movendo = useRef(new Set<string>());

  // Os adesivos RECOLHIDOS por esta pessoa (preferência dela). O gravador do hook é uma função nova a cada desenho: `aoRecolher` lê o de agora por ref e fica estável (o `value` do Provider só muda quando a lista muda).
  const [recolhidosGuardados, gravarRecolhidos] = useUserPref("mural", "adesivos", "recolhidos", NENHUM_RECOLHIDO);
  const recolhidos = useMemo<ReadonlySet<string>>(() => new Set(recolhidosGuardados), [recolhidosGuardados]);
  const prefRef = useRef({ recolhidosGuardados, gravarRecolhidos, adesivos, limpar: mostraTodasAsColecoes });
  useEffect(() => { prefRef.current = { recolhidosGuardados, gravarRecolhidos, adesivos, limpar: mostraTodasAsColecoes }; });
  const aoRecolher = useCallback((adesivoId: string, recolher: boolean) => {
    const { recolhidosGuardados: atuais, gravarRecolhidos: gravar, adesivos: doQuadro, limpar } = prefRef.current;
    let proximos = atuais.filter((id) => id !== adesivoId);
    if (limpar) { const existem = new Set(doQuadro.map((a) => a.id)); proximos = proximos.filter((id) => existem.has(id)); } // o adesivo excluído sai da lista
    if (recolher) proximos.push(adesivoId);
    if (proximos.length === atuais.length && proximos.every((id, i) => id === atuais[i])) return; // nada mudou: não grava
    gravar(proximos);
  }, []);

  const aoNovo = useCallback((lugar: LugarDoAdesivo) => setNovo(lugar), []);
  const aoAbrir = useCallback((a: MuralAdesivo) => setAbertoId(a.id), []);
  const aoMover = useCallback((a: MuralAdesivo, lugar: LugarDoAdesivo) => {
    if (movendo.current.has(a.id)) return;
    movendo.current.add(a.id);
    salvar({ id: a.id, colecaoId: lugar.colecaoId, subcolecaoId: lugar.subcolecaoId, x: lugar.x, y: lugar.y, texto: a.texto, cor: a.cor, revBase: a.rev })
      .catch((e) => { toast.error(mensagemErro(e, "Não foi possível mover o adesivo."), { id: "mural-adesivo-erro" }); })
      .finally(() => { movendo.current.delete(a.id); });
  }, [salvar]);

  const aoRedimensionar = useCallback(async (a: MuralAdesivo, t: TamanhoAdesivo): Promise<boolean> => {
    if (movendo.current.has(a.id)) return false;
    movendo.current.add(a.id);
    try {
      await redimensionar({ adesivo: a, largura: t.largura, altura: t.altura });
      return true;
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível mudar o tamanho do adesivo."), { id: "mural-adesivo-erro" });
      return false;
    } finally {
      movendo.current.delete(a.id);
    }
  }, [redimensionar]);

  const valor = useMemo<MuralAdesivos>(
    () => ({ lista: adesivos, podeEditar, aviso, usuarioId, ehAdmin, aoNovo, aoAbrir, aoMover, aoRedimensionar, recolhidos, aoRecolher }),
    [adesivos, podeEditar, aviso, usuarioId, ehAdmin, aoNovo, aoAbrir, aoMover, aoRedimensionar, recolhidos, aoRecolher],
  );

  const aberto = abertoId ? adesivos.find((a) => a.id === abertoId) ?? null : null;
  const pedido: PedidoAdesivo | null = novo && podeEditar
    ? { tipo: "novo", lugar: novo }
    : aberto ? { tipo: podeMexerNoAdesivo({ podeEditar, usuarioId, ehAdmin }, aberto) ? "editar" : "ler", adesivo: aberto } : null;
  // a nota que a pessoa editaria (é o autor, ou administra a loja) mas não pode por falta da BASE: a janela de leitura diz o que falta (a de outra pessoa não: o aviso não é sobre ela)
  const avisoDaLeitura = pedido?.tipo === "ler" && aviso && (ehAdmin || (usuarioId !== null && pedido.adesivo.autorId === usuarioId)) ? aviso : null;
  const fecharDialogo = useCallback(() => { setNovo(null); setAbertoId(null); }, []);
  const fecharExcluir = useCallback(() => setParaExcluir(null), []);
  return (
    <MuralAdesivosContext.Provider value={valor}>
      {children}
      {/* a `key` refaz o formulário quando o pedido muda de adesivo ou de tipo (nunca mostra o texto de um no outro, nem a leitura vira edição com o estado da outra) */}
      <ReadOnlyScope value={false}>
        {pedido && <MuralAdesivoDialog key={pedido.tipo === "novo" ? "novo" : `${pedido.tipo}-${pedido.adesivo.id}`} pedido={pedido} aviso={avisoDaLeitura} onFechar={fecharDialogo} onExcluir={setParaExcluir} />}
        {paraExcluir && <ExcluirAdesivoConfirmar adesivo={paraExcluir} onFechar={fecharExcluir} onExcluido={() => { setParaExcluir(null); fecharDialogo(); }} />}
      </ReadOnlyScope>
    </MuralAdesivosContext.Provider>
  );
}
