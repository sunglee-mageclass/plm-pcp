# Onda única de correção (d) — recorte TELAS + MANUAL — relatório

Status: **DONE_WITH_CONCERNS** (1 desvio consciente no M3; 1 ressalva sobre o texto da página). Base 4e5c3202, branch deploy-e/integra.

| Item | Commit | Teste |
|---|---|---|
| I1 laço do `explosao_muda_baixa` (onError relê e AGUARDA `explosao-grade-card` + `explosao-cad-grades`) | 70fb41c6 | `grade-comprado-explosao-render` "I1…" (verificado VERMELHO sem o conserto: a faixa da grade diferente nunca aparece) |
| T12-e + M1 (Confirmar do Salvar SEMPRE relê o card em produto comprado; janela repete "Não foi possível conferir a grade do card."; try/finally; `confirmacaoSeqRef`/`donoDasTravasRef`/early return de `handleEnviar` preservados) | 70fb41c6 | "M1 (a)", "T12-e (b)", "T12-e (b2)", "(c) caminho feliz 1 vez só + releu o card" no mesmo arquivo; guarda de estrutura `manual-baixa-salvar-explosao` reescrita para o manipulador `handleConfirmarSalvar` |
| Docs: `docs/regras/explosao-cad-loss.md` (T12-e feito + I1) e Manual da Explosão (1 frase: releitura sempre, janela repete o aviso) | 70fb41c6 | `manual-e2-grade` (frase nova) |
| Ruling "—" por cor (RevendaSetores) + 1 frase no Manual (criacao.ts, PA e PI) | 0fedc9f8 | `grade-comprado-sheet-render` "real em só ALGUMAS cores" |
| M2 resumo (`donoGrade` em `ResultadoLinha`, frase própria; erro comum segue com "aviso vermelho") | 346452bf | `produto-grade-salvar` "M2…" |
| M3 textos genéricos sem "Cor <ordem crua>" | d51b6302 | `grade-comprado.test` (3 textos + varredura `not /Cor \d/`) |
| T13 M-1 (Manual entrada-saida.ts, 2 verbetes) e M-2 (guarda `lacrad[^.]{0,80}não chega ao produto nem ao card` em `lacradoNaOcTravaERecusa`, que serve também ao `grade_com_oc`) | 70fb41c6 | `manual-e2-grade` |

## Decisões e ressalvas
1. **M3 — desvio do brief.** `mensagemGradeComprado(code, msg)` não conhece a lista de cores do produto, então "posição na lista" não é calculável ali; e a `ordem` começa em 1 na maioria dos produtos (cópia local: PA com min(ordem)=1 em quase todos) e em 0 em alguns, então nem a crua nem "+1" acerta. Os 3 textos agora dizem "uma das cores" (sem número). Telas que sabem o nome continuam trocando pelo nome. Resta o mesmo vício em `grade-comprado-ui.ts:134` (`textoGradeForaProporcaoDoErro`: "A cor Cor 3…" quando o nome não vem) — fora do brief, teste `grade-comprado-correcao1` o fixa; NÃO mexi. Se o dono quiser "Cor <posição>" nesses textos, é preciso passar a lista de cores ao chamador (OC PA/PI, Sheets).
2. O texto da faixa da PÁGINA ("Não foi possível conferir se a grade planejada está igual à do card.") é outra frase; a JANELA usa `TEXTO_EXPLOSAO_NAO_CONFERIU_CARD` (a do ruling T12-e) + 1 frase curta ("Ao confirmar, o sistema tenta conferir de novo; se não conseguir, nada é salvo.").
3. O Confirmar só relê em card COMPRADO (`origemComprada`): `refetch()` ignora `enabled` e o interno não tem grade de produto; interno segue confirmando direto.
4. `onError` do Salvar virou `async`: o `onSettled` (que solta `salvandoRef`) só roda depois das releituras.
5. Não feito (fora do brief): M4, M5, M6 e os menores da triagem ("PODE ESPERAR"). Guarda M-2 no verbete `PLAN › info › lacrado` (não vi o trecho; a função compartilhada cobre os chamadores existentes).

## Verificação
vitest (manual-*, explos*, grade-comprado-*, produto-grade-*, erro-mensagem*, exportar-recusas): 1200/1200 + manual-* 401/401 no fim; `npm run build` OK; `tsc --noEmit | grep TS2304` vazio.
