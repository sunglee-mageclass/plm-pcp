# Mural (Estilo & Engenharia)

> Leia ao mexer em: `/criacao/mural`, `mural_*` (tabelas e RPCs), `src/lib/mural/`, `useCursoresAoVivo`, `public/fonts/mural/`, as seções "Mural…" do Manual.

EM CONSTRUÇÃO até o deploy do Mural (no dia do deploy, troque por "no ar"). Desenho: `docs/superpowers/specs/2026-12-21-mural-estilo-engenharia-design.md`; plano
e decisões D1–D45: `docs/superpowers/plans/2026-12-21-mural-estilo-engenharia.md`. O cabeçalho de cada migration `20261231940000..991000` é a fonte de guardas e volta.

- **O que é:** outra VISÃO dos cards do Planejamento: faixa = coleção › painel = subcoleção › bloco = lançamento › peça = card. Abas "Quadro" e "Aprovações".
  Celular (toque + sem hover + lado menor < 600 px) não abre: só computador e tablet.
- **Quem:** ver e editar = página `criacao_planejamento`. Aprovar troca = seção `criacao_planejamento:aprovar_troca_lancamento`, seção COMUM (o admin da
  loja concede e aprova; ao contrário de `fechar_lacrado`, que ele não fura). Quem pediu pode aprovar o próprio pedido (a Auditoria grava `mesma_pessoa`).
- **7 migrations:** 940 vagas · 950 adesivos, fotos de referência e aparência (e REDEFINE `_auditoria_area`) · 960 pedidos de troca ·
  970 resultado visto/"Confirmar" · 980 ajustes do dono · 990 tamanho do adesivo · 991 Auditoria (REDEFINE `_auditoria_numjson_ok`). Tabelas: `mural_vagas`, `mural_adesivos`, `mural_referencias`,
  `mural_referencias_arranjo`, `mural_aparencia`, `mural_pedidos_troca`. Toda RPC é wrapper + `_core`; só escreve por RPC.
- **RPCs:** `mural_criar_vaga`, `mural_excluir_vaga`, `mural_vaga_virar_card`, `mural_vaga_concluir`, `mural_vagas_plano` · `mural_pedir_troca`,
  `mural_cancelar_troca`, `mural_decidir_troca`, `mural_confirmar_resultado_troca` · `mural_salvar_adesivo`, `mural_excluir_adesivo`,
  `mural_redimensionar_adesivo` · `mural_salvar_referencias` · `mural_salvar_aparencia`, `mural_limpar_aparencia`.
- **Recusas:** os códigos `mural_*` (P0001/42501), `P0409 conflito_versao: mural_*` e `P0002 nao_encontrado: mural_*`; lista e texto de cada um em `src/lib/erro-mensagem.ts` (constantes `*MURAL*`).

## Regras por parte

- **Vaga (D7–D13):** exige coleção CADASTRADA. Virar card = `_plan_tecido_criar_card_core`. Repetição = Duplicar (tela) e depois
  `mural_vaga_concluir`. Ocupar vaga do Plan. Tecido só em "vaga simples" (D10). Vaga não entra no Plan. Tecido, OTB, estoque nem custo.
- **Troca (D11–D13, D19, 980000):** o pedido NÃO muda o card; a aprovação grava `modelos` por UPDATE direto. Peça LACRADA pode pedir (lacrar fecha a grade; a troca
  não a toca). LANÇADA (`lancado` OU `data_lancamento_real`) não pode; na Integração o servidor recusa. Motivo obrigatório. Destinos: lançamento de
  subcoleção cadastrada, "Sem subcoleção", "Sem lançamento" (tira lançamento e data). Pedido velho compara pelo id da subcoleção (D12) e vira
  `cancelado` se o card mudou por outro caminho (Planejamento, edição em massa, OTB e Importar NÃO pedem aprovação). Comprado: o produto espelho
  acompanha (D19). Travas (cabeçalho da 960000): coleção e subcoleções de destino e origem (`KEY SHARE`, por id) → `modelos FOR UPDATE` → pedido (D13). Novo pedido da mesma pessoa confirma o anterior.
- **Adesivo:** 5 cores, texto 1–500; tamanho 128–480 × 96–480 (padrão 176×104); só o nome de quem colou; editar/excluir = autor ou admin da loja; quem não pode
  abre em leitura; nunca se sobrepõem (folga 8 px, `src/lib/mural/sem-sobrepor.ts`); recolher é preferência da pessoa (`user_ui_prefs`), não vai ao banco do adesivo.
- **Fotos de referência (D22–D27):** rascunho até o Salvar; `mural_salvar_referencias` confere `rev` do arranjo (P0409); arranjo por escopo (coleção ou
  subcoleção); WebP 1200 px q0,75 com reserva JPEG (`tipoReserva`). Escondida = só some do Mural; excluir só foto subida. Ordenar: mouse e teclado na foto; dedo só pela alça do canto (a lista rola).
- **Aparência (D35–D44):** uma linha por alvo (`faixa`/`painel`); cores em PAR (fundo e título); 8 fontes fixas (`outfit figtree playfair cormorant dm_serif
  bodoni bebas caveat`) em `public/fonts/mural/` (self-host); tamanhos P/M/G/GG; contraste WCAG 3:1/4,5:1 só AVISA; saída por `<style>` com variáveis CSS, nada
  dentro da árvore com `memo`; "Voltar ao padrão" só zera o rascunho (`mural_limpar_aparencia` roda no Salvar). `src/lib/mural/aparencia-paleta.ts` tem cor fixa de propósito (`ui-edicao.md`).
- **Arrasto (D29–D32):** arrasto próprio no `useVistaQuadro`; peça só com zoom ≥ 35%; mouse 5 px, toque segura 300 ms; auto-rolagem POR TEMPO (16 px/~16,7 ms;
  margem 56 px; quadro limitado a 50 ms): `src/lib/mural/arrasto.ts`.
- **Setas ao vivo** (`MuralCursores` + `useCursoresAoVivo` + `CursoresAoVivo`): seta com o nome de quem está no Mural, ~8×/s, ancorada no painel ou na faixa; some em ~5 s parada ou ao sair. `MuralCursores` é o ÚNICO que chama o hook
  (no `QuadroComZoom` cada seta redesenharia o quadro); só mede e envia com `outros > 0`; mouse e caneta, dedo não; leitor também; fundo entre coleções = sem seta; 1 canal por LOJA; não grava nem audita.
  Teste que monte o quadro: `vi.mock("@/hooks/useCursoresAoVivo", …)` (o real abre canal no Supabase); das setas: `mural-cursores.test.ts`.
- **Tela cheia:** a legenda é a 1ª linha fixa da caixa (`data-mural-area`), fora do zoom e do arrasto (Task 12L).

## Impacto cruzado

| Mexeu em | Quem mais lê |
|---|---|
| `modelos.colecao_id/colecao/subcolecao/semana/data_lancamento` | peça e bloco do Mural, aprovação de troca, Planejamento (`data-do-lancamento.ts`), Exportar |
| `modelos.lancado`, `data_lancamento_real` | trava de pedir troca (`pegaDaPeca` e o servidor) |
| `integracao_produtos` | recusa `mural_troca_integracao` |
| Plan. Tecido (vagas, fila) | `mural_vagas_plano`, criar card da vaga |
| `_auditoria_area` | 950000 a redefine: todo `mural_*` cai na área `planejamento` |
| `_auditoria_numjson_ok` | 991000 a redefine (lista em "Limites conhecidos"); coluna numérica/JSON nova do Mural nasce ESCONDIDA até entrar ali e na fixture |
| `tenant_config.status_kanban`, Etapas PL | linhas "Dev:" e "PL:" da peça (`etapas.ts`) |
| hierarquia de foto do card | `foto-principal.ts` (foto da peça e das referências) |
| `lancamento_opcoes` | nome do bloco de lançamento |
| `user_ui_prefs` | filtro, vista e adesivos recolhidos (por pessoa) |
| canal `colab-cursor:mural:<loja>` | cota de mensagens do Realtime da loja (com o `tenant-sync`) |

## Ida e volta

Ordem, LIFO com a 650000, md5 de ANTES/DEPOIS e `_down`+`_down_drop` par a par: `deploys-e-volta.md` › "Deploy do Mural".

## Limites conhecidos

- Quem não vê custo vê `x`, `y`, `largura` e `altura` do adesivo e as 5 chaves das fotos (`mural_referencias_arranjo.fotos_na_ordem/escondeu/voltou_a_mostrar/adicionou/removeu`) e a "Versão" da repetição criada pela vaga (`modelos`) (991000; decisão do dono, 22/dez: não são custo). A máscara mora na função SQL `_auditoria_numjson_ok`
  (fail closed, lista de `tabela.coluna`); continuam ESCONDIDAS as colunas `rev` do Mural e `ordem`/`escondidas` do arranjo de fotos (escrita direta no banco; pela RPC vale a chave de ação). Coluna nova do Mural: ensine a função, `NUMJSON_PERMITIDAS` (`mascara.ts`) e a fixture `audit-campos-sensiveis.ts`.
- **40P01 raro** ao salvar no Sheet × pedir/aprovar troca na mesma coleção: nada se perde; tente de novo.
- `subcolecao_id` sai como UUID cru (`audit_resolver_referencias` não a conhece) e o banco (`fn_audit`) grava `mural_*` pelo nome da tabela; a tela mostra o amigável (`NOME_DA_TABELA_DO_MURAL`). As ações gravadas por `_audit_acao` (aparência, fotos, pedido de troca, card criado pela vaga) chegam com entidade `Mural` e o título vem da TABELA (`nomeDaEntidade(entidade, tabela)`; com rótulo, o rótulo manda: a troca é do card e o título é a REF); a frase fixa sem acento do banco ganha o acento por FRASE INTEIRA em `DESCRICAO_DO_MURAL` (frase nova numa migration do Mural = entrada nova: o teste `audit-legivel-mural` lê as migrations). O Histórico do card não traz tabela nem descrição e segue com "Mural".
- "Sem lançamento": o banco tira a chave vazia (`jsonb_strip_nulls`); a tela desdobra o "de"/"para" ("Lançamento: 1 → —"; `paresDaLinha`; Histórico do card: `desdobrarRetratoDoHistorico`).

## Testes

`tests/unit/mural-*.test.ts` e `tests/integration/mural-*.test.ts` (as de corrida com `--no-file-parallelism`), `manual-mural.test.ts`,
`audit-legivel-mural.test.ts`. Mudou regra do Mural: atualize o Manual (`src/lib/manual/conteudo/criacao.ts`, seções "Mural…").
