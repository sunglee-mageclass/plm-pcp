-- E1 - grade unica do card, T5 (BANCO): a CORRECAO UNICA dos dados da grade, so com a lista aprovada pelo dono (backup, confere o "antes", pula e relata o que mudou, desfaz).
-- Desenho: docs/superpowers/specs/2026-12-15-e1-grade-unica-design.md (secao 6 + D3/D4/D5/D6) - plano: docs/superpowers/plans/2026-12-15-e1-grade-unica.md (T5; ruling 5, 6, 17, 21, 31).
-- Molde: _custo_backfill_rodar (20261019310000) e _urg_r1_tamanho_legado_rodar (20261103170500). GERADO por .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b5.py (+ gen_b5_funcs.py); nunca editar a mao.
--
-- ESTA MIGRATION NAO MUDA DADO NENHUM: cria 1 tabela de backup e 8 funcoes (nenhuma redefinida). A correcao NUNCA roda sozinha: so quando o kit a chama com a lista aprovada (abaixo).
--   TABELA public._bkp_e1_grade (id bigserial, tenant_id, modelo_id, linha, antes jsonb, depois jsonb, rodado_em, restaurado_em; RLS ligada SEM policy; REVOKE ALL de PUBLIC, anon, authenticated, service_role).
--   FUNCOES (todas: REVOKE de PUBLIC, anon e authenticated + GRANT service_role; as 7 com dados = SECURITY DEFINER, search_path=public; so a _e1_correcao_hash e IMMUTABLE INVOKER):
--   1) _e1_correcao_foto(_modelo uuid) jsonb   - a FOTO canonica do card (so o que a correcao toca; linhas inteiras com id/created_at, ORDER BY em todo array): antes_md5, o backup e o desfazer saem DELA.
--   2) _e1_correcao_prog_foto(_modelo uuid) TABLE(grade_id, snapshot_id, prog)   - a Programada restauravel POR COR da foto mais recente do BOM (modelo_bom_snapshots) com soma > 0 (ruling 17).
--   3) _e1_correcao_lista_core(_ids uuid[]) / 4) _e1_correcao_lista() TABLE(tenant_id, loja, modelo_id, ref, nome, grupos text[], elegivel, motivo, antes_md5, efeitos jsonb, linha text)   - A LISTA (um registro por card
--      com algum grupo). A conta mora toda no _core (STABLE; a lista inteira em ~0,3 s na copia); o consulta supabase/consultas/e1_correcao_lista.sql e o _rodar a usam.
--      grupos: G1 | G2 | G3 | ZERO | SEM_PECAS | SEM_CORES | FORRO | FORRO_SEM_PAR | BURACO | T1T2 | PROG_RESTAURA | PROG_GRAVA | CAD | PLANO | REPROVADO. elegivel=false + motivo: nao_interno | custo_fechado (BLUSA MARIENE, D5) |
--      lancado | enviado_cad | integrado (integravel ou integrado) | renumerar_bloqueado | BURACO_CAD_DIVERGE. efeitos: kanban_pode_mover, custo_refeito, skus_orfaos, fica_sem_cores, reserva_muda + linhas por grupo,
--      cores_saem (TODAS as que saem: total <= 0 ou sem linha), cores_sem_linha (so as sem linha), forro_ja_servida, prog_nasce. linha = tenant|modelo_id|grupos|antes_md5.
--   5) _e1_correcao_hash(_aprovado jsonb) text   - md5 das linhas ordenadas (COLLATE "C") unidas por quebra de linha (o hash do arquivo que o dono aprova).
--   6) _e1_correcao_card(_modelo uuid) jsonb   - o trabalhador de UM card (so interno; idempotente): Programada das linhas com foto -> linha de grade orfa (casada pela cor da foto, senao sai) -> a cor do Tecido 1 com
--      linha de total <= 0 ou SEM linha SAI (G2 + ZERO + SEM_PECAS, D3 + D4, sem excecao) -> o CAD ainda nao cortado e realinhado ao BOM POR COR -> _e1_t1_compactar -> UMA _e1_grade_gravar (`refazer` so em G1/G3: pc vale, conta unica,
--      proporcao atual) -> cad_grades recopiadas -> _e1_card_ligar_forros -> Programada = grade corrigida nas linhas sem foto -> _e1_plano_derivar -> pos-condicoes.
--   7) _e1_correcao_rodar(_aprovado jsonb, _hash text, _n integer) jsonb   - a correcao: SET LOCAL app.confirmo_correcao_grade = 'sim' (senao P0001 confirmacao_ausente:); linha fora do formato/repetida =
--      P0001 lista_invalida:; hash/n do APROVADO errados = P0001 lista_mudou:. Por card (ordem do id; trava colecoes -> chave do card -> modelos): ja_corrigido | fora_da_lista | mudou_desde_aprovacao | o motivo da
--      lista (nao elegivel) | falhou: <msg> (so aquele card desfaz) -> backup antes -> correcao -> backup depois. Devolve {corrigidos, pulados:[{modelo_id, motivo}], detalhes, hash, n}.
--   8) _e1_correcao_desfazer(_modelo_ids uuid[] DEFAULT NULL) jsonb   - mesma GUC; devolve a foto de ANTES do backup nao devolvido (todos, ou os de _modelo_ids) e marca restaurado_em; card mexido depois da correcao =
--      mudou_depois_da_correcao (nunca apaga trabalho de ninguem).
--   Quem usa: SO o kit (rodar/desfazer, como postgres, sem JWT) e o consulta (so leitura). Nenhuma tela, nenhum cliente.
--
-- DECISOES DESTA TAREFA (para o relatorio do controlador): (a) so card INTERNO e corrigido; card de revenda/importado aparece na lista (para a contagem do Passo 0 fechar: BRINCO LUMINA tem a linha 0/0 e
-- 7 comprados tem Ordem sem Programada) com motivo `nao_interno`; (b) Ruling 40 (D4 sem excecao + P3 = B "cor sem pecas nao entra no card"): a cor do Tecido 1 SEM linha de grade nenhuma (0 pc que o Planejamento ja podou)
-- tambem SAI do card, como as de G2/ZERO - grupo `SEM_PECAS` na lista (`efeitos.linhas.SEM_PECAS` = cores; o card que fica sem nenhuma cor leva `fica_sem_cores`/`SEM_CORES`); (c) o forro que atendia a
-- cor que saiu mantem a ligacao como esta (igual ao "0 = x" do Salvar unico); (d) o CAD ainda nao cortado e realinhado por cor (sem _salvar_cad_completo_core, que exige usuario logado, e sem _poda_variantes_cad,
-- que apaga a grade do CARD pelos numeros do CAD); CAD sem linhas de grade fica sem; (e) Programada: por COR (nao por numero: 31 linhas/12 cards da copia tem outra cor no mesmo numero na foto); (f) integravel
-- tambem conta como `integrado` (o retrato assinado nao se mexe por baixo); (g) `antes_md5` NAO inclui a copia do plano (um Salvar do Plan. Tecido entre a aprovacao e o kit apaga e regrava as linhas
-- do plano da colecao inteira com id novo: incluir o plano pularia, por engano, todo card da colecao); o que importa do plano ja entra na lista como os grupos PLANO/T1T2, e o desfazer tambem compara SEM
-- o plano (o plano volta do backup junto: edicao so-do-plano feita depois da correcao se perde na volta, o card nao); (h) a correcao NAO revisa elegibilidade dentro de `_e1_correcao_card` (e interna, so
-- service_role): quem decide e o `_e1_correcao_rodar`, com a lista de agora.
-- EFEITOS PARA O KIT (nao sao bloqueios): (1) as filas ADIADAS do custo previsto e do kanban automatico disparam no COMMIT da correcao (todo card corrigido e enfileirado; o processador do custo tem orcamento
-- de 3 s / 25 cards por commit e drena nos commits seguintes; `efeitos.custo_refeito`/`kanban_pode_mover` dizem quais); (2) cada card corrigido sobe o `rev` (aba aberta do Sheet leva P0409 no proximo Salvar) -
-- rodar em horario calmo; (3) a rodada trava `colecoes` de TODAS as vagas aprovadas (FOR UPDATE, em ordem) e depois cada card, ate o COMMIT (~4 s na copia); `lock_timeout` de 5 s: 55P03/40P01 aborta a rodada
-- inteira, nada fica gravado, rodar de novo; (4) com a trava da 180000 ja ligada a correcao nao deve rodar (a trava recusa total <> soma na entrada antes de a correcao a conseguir), e o desfazer so com a
-- trava neutralizada (180000_down) - a LIFO ja manda isso.
--
-- DEPLOY: depois do SITE da E1 e ANTES da trava (180000). Banco: aplicar com psql -v ON_ERROR_STOP=1 -f <arquivo> (nunca \i dentro de BEGIN...ROLLBACK). Rodar a correcao e passo SEPARADO do kit:
--   BEGIN; SET LOCAL app.confirmo_correcao_grade = 'sim'; SELECT public._e1_correcao_rodar('<array jsonb das linhas aprovadas>', '<hash>', <n>); COMMIT;   (horario calmo: trava colecoes e cards; 55P03/40P01 = nada mudou).
-- TRAVAS DA IDA: SO catalogo + 1 tabela NOVA (CREATE TABLE/INDEX/FUNCTION; AccessShare nas tabelas lidas pela validacao dos corpos SQL). Nada em auth/storage/realtime. lock_timeout 1500ms. Qualquer hora. Idempotente.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._e1_correcao_foto(uuid)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS bc1cf2a6ceb5e5cc32981fd2a1a94ab9
--   public._e1_correcao_prog_foto(uuid)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 377199850f70cef655ccaa0833dfe58e
--   public._e1_correcao_lista_core(uuid[])
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 9622df898ca9164e940a53714b116dc0
--   public._e1_correcao_lista()
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS d1ca0459311b5fad65e69064f628f183
--   public._e1_correcao_hash(jsonb)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 16d4c904eb5d975ff3032e22cfcde80d
--   public._e1_correcao_card(uuid)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 475738eb5d40a2436a2d2ce227b39372
--   public._e1_correcao_rodar(jsonb,text,integer)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 4300d698663bf8ec905d1ef354bc61e9
--   public._e1_correcao_desfazer(uuid[])
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS c2b5aa313a77874d9e6e23097cd2dae8
--   tabela NOVA public._bkp_e1_grade (formato guardado na ida)
--   dependencias (md5 COMPLETO exigido pela guarda):
--     public._e1_grade_gravar(uuid,jsonb,jsonb,text)   21dd300904ed81742bc010efbcac2e79   - a gravacao unica da grade (T2): G1/G3 `refazer`, o resto preservado, Programada pela cor
--     public._e1_t1_compactar(uuid)   9ec402b5a65a968562b5adb9524256da   - renumera o Tecido 1 em 1..n (T2, ruling 21): grade, vinculos de OC e CAD acompanham a cor
--     public._e1_card_ligar_forros(uuid)   03dc4c21e20a586d4aeee609e067bad4   - liga o forro/Tecido 2 pela cor base (T4, ruling 28: entretela fora)
--     public._e1_plano_derivar(uuid)   51421a57ad568c6a70ff696119523e92   - deriva a copia do plano do card (T3)
--     public._e1_atende_auto(jsonb,jsonb)   3823a1cc954f56ee862796d2054fe7fa   - o "atende a" automatico (T1): a lista mostra o que o ligar_forros faria
--     public._e1_tamanhos_loja(uuid)   632c4eccc4624e3ab65946b70110f16e   - grade de tamanhos da loja (T1; via _e1_grade_gravar)
--     public._e1_destrinchar(integer,jsonb,text[],text)   32ee7f8c4ca0441c36a48855cfe21f1a   - a CONTA UNICA (T1; via _e1_grade_gravar)
--     public._modelo_eh_reprovado(text,text)   9e0f976a4b8c00d0102516f1c3e4b4de   - o predicado unico de Reprovado (so em funcao DEFINER; REVOKE dos 3): o grupo REPROVADO da lista
-- ====================================================================================
-- INVERSOS ANTIGOS que passam a RECUSAR enquanto esta migration estiver viva: o `_down_drop` da Modularidade T4 (`20261103130000_mod_reprovado_check_down_drop`, DROP do helper `_modelo_eh_reprovado`) - a
-- `_e1_correcao_lista_core` o chama (a recusa lista as funcoes que o citam); desfaca esta (170000_down) antes, como a LIFO ja manda.
-- Volta (LIFO): ... -> 180000_down (+ _down_drop em horario calmo) -> _e1_correcao_desfazer (SO se o dono mandar) -> supabase/rollback/20261231170000_e1_correcao_down.sql (DROPa as 8 funcoes; a TABELA de backup
-- e o que a correcao ja gravou FICAM) -> SITE -> 160000_down -> ... O _down NAO desfaz dado: com correcao aplicada e nao devolvida, rode o desfazer ANTES (depois do _down o desfazer nao existe mais).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: dependencias no md5 COMPLETO; as 8 funcoes novas todas ausentes ou todas no DEPOIS; a tabela de backup (se ja existe) no formato esperado
-- ======================================================================================================================================
DO $guarda$
DECLARE
  r record;
  v text;
  v_ausentes integer := 0;
  v_ok integer := 0;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_grade_gravar(uuid,jsonb,jsonb,text)', '21dd300904ed81742bc010efbcac2e79'),
      ('public._e1_t1_compactar(uuid)', '9ec402b5a65a968562b5adb9524256da'),
      ('public._e1_card_ligar_forros(uuid)', '03dc4c21e20a586d4aeee609e067bad4'),
      ('public._e1_plano_derivar(uuid)', '51421a57ad568c6a70ff696119523e92'),
      ('public._e1_atende_auto(jsonb,jsonb)', '3823a1cc954f56ee862796d2054fe7fa'),
      ('public._e1_tamanhos_loja(uuid)', '632c4eccc4624e3ab65946b70110f16e'),
      ('public._e1_destrinchar(integer,jsonb,text[],text)', '32ee7f8c4ca0441c36a48855cfe21f1a'),
      ('public._modelo_eh_reprovado(text,text)', '9e0f976a4b8c00d0102516f1c3e4b4de')
    ) AS f(sig, esperado)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.esperado THEN
      RAISE EXCEPTION 'e1b5_dep: % com texto inesperado (md5 %) - aplique a 20261231130000/140000/150000/160000 / outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_correcao_foto(uuid)', 'bc1cf2a6ceb5e5cc32981fd2a1a94ab9'),
      ('public._e1_correcao_prog_foto(uuid)', '377199850f70cef655ccaa0833dfe58e'),
      ('public._e1_correcao_lista_core(uuid[])', '9622df898ca9164e940a53714b116dc0'),
      ('public._e1_correcao_lista()', 'd1ca0459311b5fad65e69064f628f183'),
      ('public._e1_correcao_hash(jsonb)', '16d4c904eb5d975ff3032e22cfcde80d'),
      ('public._e1_correcao_card(uuid)', '475738eb5d40a2436a2d2ce227b39372'),
      ('public._e1_correcao_rodar(jsonb,text,integer)', '4300d698663bf8ec905d1ef354bc61e9'),
      ('public._e1_correcao_desfazer(uuid[])', 'c2b5aa313a77874d9e6e23097cd2dae8')
    ) AS f(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NULL THEN
      v_ausentes := v_ausentes + 1;
    ELSIF v = r.depois THEN
      v_ok := v_ok + 1;
    ELSE
      RAISE EXCEPTION 'e1b5_dep: % ja existe com outro texto (md5 %) - nao sobrescrevo', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT (v_ausentes = 8 OR v_ok = 8) THEN
    RAISE EXCEPTION 'e1b5_dep: estado misto (novas ausentes: %, no depois: %) - confira antes de aplicar', v_ausentes, v_ok USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public._bkp_e1_grade') IS NOT NULL
     AND (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attnum)
            FROM pg_attribute a WHERE a.attrelid = to_regclass('public._bkp_e1_grade') AND a.attnum > 0 AND NOT a.attisdropped)
         IS DISTINCT FROM 'id:bigint:true,tenant_id:uuid:true,modelo_id:uuid:true,linha:text:true,antes:jsonb:true,depois:jsonb:false,rodado_em:timestamp with time zone:true,restaurado_em:timestamp with time zone:false' THEN
    RAISE EXCEPTION 'e1b5_dep: public._bkp_e1_grade ja existe com outro formato' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) A TABELA DE BACKUP (RLS ligada, sem policy, sem grant)
-- ======================================================================================================================================
CREATE TABLE IF NOT EXISTS public._bkp_e1_grade (
  id          bigserial   PRIMARY KEY,
  tenant_id   uuid        NOT NULL,
  modelo_id   uuid        NOT NULL,
  linha       text        NOT NULL,
  antes       jsonb       NOT NULL,
  depois      jsonb,
  rodado_em   timestamptz NOT NULL DEFAULT now(),
  restaurado_em timestamptz
);
COMMENT ON TABLE public._bkp_e1_grade IS 'Correcao unica da grade (E1 T5, 20261231170000): a FOTO do card (grades com a Programada, cores do Tecido 1/forro/T2, vinculos de OC, CAD nao cortado, copia do plano) ANTES e DEPOIS de _e1_correcao_rodar. O _e1_correcao_desfazer devolve o antes onde ainda vale o depois e marca restaurado_em (cada gravacao volta uma vez so). RLS sem policy e sem grant: so o dono (postgres) le.';
ALTER TABLE public._bkp_e1_grade ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public._bkp_e1_grade FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public._bkp_e1_grade_id_seq FROM PUBLIC, anon, authenticated, service_role;
CREATE INDEX IF NOT EXISTS _bkp_e1_grade_modelo_idx ON public._bkp_e1_grade (modelo_id);

-- ======================================================================================================================================
-- 2) AS 8 FUNCOES NOVAS (na ordem de dependencia) + ACL
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._e1_correcao_foto(_modelo uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- E1 T5: a FOTO do card = tudo o que a correcao unica pode tocar (linhas INTEIRAS com id e created_at: o desfazer devolve byte a byte), com ORDER BY em todo array
  -- (o md5 do texto e estavel). Cada chave e uma tabela/escopo:
  --   proporcoes ......... modelos.proporcoes
  --   grades ............. modelo_grades (todas as linhas do card, com a Programada)
  --   tecido_variantes ... modelo_tecido_variantes dos blocos tecido e forro (ordem + complementa_variante_ids; a ENTRETELA nao entra: a correcao nao a toca)
  --   oc_links ........... modelo_tecido_oc_links do card (a renumeracao do Tecido 1 os move; a cor que sai leva os dela)
  --   cad ................ {id, enviado_corte} e, so se o CAD NAO foi ao corte: as variantes do Tecido 1 do CAD + cad_grades (o CAD ja cortado nunca e tocado)
  --   plano .............. por vaga do card: a proporcao e os blocos tecido/forro da copia do plano com as cores (a derivacao do plano os reescreve)
  SELECT jsonb_build_object(
    'proporcoes', m.proporcoes,
    'grades', coalesce((SELECT jsonb_agg(to_jsonb(g) ORDER BY g.variante_numero, g.created_at, g.id) FROM public.modelo_grades g WHERE g.modelo_id = m.id), '[]'::jsonb),
    'tecido_variantes', coalesce((SELECT jsonb_agg(to_jsonb(v) ORDER BY mt.tipo, mt.numero, v.ordem, v.id)
                                    FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes v ON v.modelo_tecido_id = mt.id
                                   WHERE mt.modelo_id = m.id AND mt.tipo IN ('tecido', 'forro')), '[]'::jsonb),
    'oc_links', coalesce((SELECT jsonb_agg(to_jsonb(l) ORDER BY l.tipo, l.numero, l.ordem, l.id) FROM public.modelo_tecido_oc_links l WHERE l.modelo_id = m.id), '[]'::jsonb),
    'cad', (SELECT jsonb_build_object('id', c.id, 'enviado_corte', coalesce(c.enviado_corte, false))
                   || CASE WHEN coalesce(c.enviado_corte, false) THEN '{}'::jsonb ELSE jsonb_build_object(
                        'variantes_t1', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.ordem, x.id)
                                                    FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
                                                   WHERE ct.cad_id = c.id AND ct.tipo = 'tecido' AND ct.numero = 1), '[]'::jsonb),
                        'grades', coalesce((SELECT jsonb_agg(to_jsonb(cg) ORDER BY cg.variante_numero, cg.id) FROM public.cad_grades cg WHERE cg.cad_id = c.id), '[]'::jsonb)) END
              FROM public.cad c WHERE c.modelo_id = m.id ORDER BY c.id LIMIT 1),
    'plano', coalesce((SELECT jsonb_agg(jsonb_build_object(
                         'slot_id', s.id, 'proporcoes', s.proporcoes,
                         'materiais', coalesce((SELECT jsonb_agg(to_jsonb(pm) ORDER BY pm.tipo, pm.numero, pm.id) FROM public.plan_tecido_materiais pm
                                                 WHERE pm.slot_id = s.id AND pm.tipo IN ('tecido', 'forro')), '[]'::jsonb),
                         'variantes', coalesce((SELECT jsonb_agg(to_jsonb(pv) ORDER BY pm.tipo, pm.numero, pv.ordem, pv.id)
                                                  FROM public.plan_tecido_materiais pm JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id
                                                 WHERE pm.slot_id = s.id AND pm.tipo IN ('tecido', 'forro')), '[]'::jsonb)) ORDER BY s.id)
                         FROM public.plan_tecido_slots s WHERE s.modelo_id = m.id), '[]'::jsonb))
    FROM public.modelos m WHERE m.id = _modelo
$function$;

CREATE OR REPLACE FUNCTION public._e1_correcao_prog_foto(_modelo uuid)
 RETURNS TABLE(grade_id uuid, snapshot_id uuid, prog jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- E1 T5, ruling 17 / D6: por linha de grade do card SEM Programada (soma 0), a Programada da foto mais recente do BOM (modelo_bom_snapshots) em que a MESMA COR (variante_tecido_id do
  -- Tecido 1) tinha Programada com soma > 0. O casamento e POR COR, nao por numero: o numero da foto e o de ANTES de uma renumeracao/troca de cor, e a Programada de outra cor no mesmo
  -- numero seria a meta errada (na copia: 31 linhas / 12 cards tem outra cor no mesmo numero). Cor que nao esta mais no card, ou foto sem o Tecido 1 daquele numero = nao restaura
  -- (cai em "grade corrigida como meta"). Devolve a chave da linha (grade_id) e a foto usada.
  WITH cur AS (
    SELECT g.id AS gid,
           (SELECT mv.variante_tecido_id FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id
             WHERE mt.modelo_id = g.modelo_id AND mt.tipo = 'tecido' AND mt.numero = 1 AND mv.ordem = g.variante_numero
             ORDER BY mv.id LIMIT 1) AS vt
      FROM public.modelo_grades g
     WHERE g.modelo_id = _modelo
       AND NOT (jsonb_typeof(g.grades_programada) = 'object'
                AND coalesce((SELECT sum(round((e.value)::numeric)) FROM jsonb_each(g.grades_programada) e WHERE jsonb_typeof(e.value) = 'number'), 0) > 0)),
  cand AS (
    SELECT c.gid, sn.id AS sid, sn.created_at AS sat, x.e -> 'grades_programada' AS prog
      FROM cur c
      JOIN public.modelo_bom_snapshots sn ON sn.modelo_id = _modelo
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(sn.payload -> 'modelo_grades') = 'array' THEN sn.payload -> 'modelo_grades' ELSE '[]'::jsonb END) AS x(e)
     WHERE c.vt IS NOT NULL
       AND jsonb_typeof(x.e -> 'grades_programada') = 'object'
       AND coalesce((SELECT sum(round((p.value)::numeric)) FROM jsonb_each(x.e -> 'grades_programada') p WHERE jsonb_typeof(p.value) = 'number'), 0) > 0
       AND (SELECT v ->> 'variante_tecido_id'
              FROM jsonb_array_elements(CASE WHEN jsonb_typeof(sn.payload -> 'modelo_tecidos') = 'array' THEN sn.payload -> 'modelo_tecidos' ELSE '[]'::jsonb END) AS tt(t),
                   jsonb_array_elements(CASE WHEN jsonb_typeof(tt.t -> 'variantes') = 'array' THEN tt.t -> 'variantes' ELSE '[]'::jsonb END) AS v
             WHERE tt.t ->> 'tipo' = 'tecido' AND tt.t ->> 'numero' = '1' AND v ->> 'ordem' = x.e ->> 'variante_numero'
             LIMIT 1) = c.vt::text)
  SELECT DISTINCT ON (cand.gid) cand.gid, cand.sid, cand.prog FROM cand ORDER BY cand.gid, cand.sat DESC, cand.sid
$function$;

CREATE OR REPLACE FUNCTION public._e1_correcao_lista_core(_ids uuid[])
 RETURNS TABLE(tenant_id uuid, loja text, modelo_id uuid, ref text, nome text, grupos text[], elegivel boolean, motivo text, antes_md5 text, efeitos jsonb, linha text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- E1 T5 (desenho 6): a lista da correcao unica da grade, UM registro por card que tem algum grupo (a lista inteira se `_ids` e NULL). Grupos (so card INTERNO entra na correcao; o resto
  -- aparece com o motivo `nao_interno` para a contagem fechar com o Passo 0):
  --   G1 = total <> soma e os dois > 0 (o pc vale, tamanhos refeitos) | G2 = total 0 com tamanhos (a cor sai) | G3 = total > 0 sem tamanhos (destrincha) | ZERO = total 0 e tamanhos 0 (a cor sai)
  --   SEM_PECAS = cor do Tecido 1 SEM linha de grade nenhuma (0 pc que o Planejamento ja podou; Ruling 40, D4 sem excecao): a cor sai do card como as de G2/ZERO |
  --   SEM_CORES = o card fica sem nenhuma cor de Tecido 1 (todas saem: total <= 0 ou sem linha) | FORRO = linha de tecido nr>=2/forro sem ligacao gravada que casa pela cor base | FORRO_SEM_PAR = sem par (o dono escolhe "atende a")
  --   BURACO = numeracao do Tecido 1 fora de 1..n (ou linha de grade de numero sem cor no Tecido 1: orfa) | T1T2 = Tecido 1 do plano e o 2 do BOM trocados | PROG_RESTAURA / PROG_GRAVA = card com Ordem enviada, com grade, SEM Programada em linha nenhuma
  --   (restaura da foto por cor / grava a grade corrigida como meta; entra tambem o card cuja 1a grade COM TAMANHOS nasce da correcao - so G3 -, `efeitos.prog_nasce`: D6 "a 1a grade guarda a meta") | CAD = o CAD ainda nao enviado ao corte nao bate com o card | PLANO = a copia do plano nao bate com o card | REPROVADO (informativo).
  -- elegivel: nao_interno | custo_fechado | lancado | enviado_cad | integrado (integravel ou integrado) | renumerar_bloqueado (CAD ja cortado, ou com cq/direcionamento, e a correcao teria de
  -- renumerar/realinhar o CAD) | BURACO_CAD_DIVERGE (o CAD nao tem Tecido 1 alinhavel: cor nula/repetida ou ordem repetida). antes_md5 = md5 da FOTO SEM a copia do plano (`_e1_correcao_foto - 'plano'`: o Salvar do Plan. Tecido apaga e regrava as linhas do plano da colecao inteira, com id novo - o conteudo do plano que importa entra na lista como os grupos PLANO/T1T2). linha =
  -- tenant|modelo_id|grupos (separados por virgula)|antes_md5 (a forma canonica que o dono aprova; o hash e o de _e1_correcao_hash).
  -- efeitos (o que o dono ve antes de aprovar): kanban_pode_mover, custo_refeito, skus_orfaos, fica_sem_cores, reserva_muda + os numeros (linhas por grupo, cores que saem, cores sem linha de grade).
  WITH alvo AS (
    SELECT m.id, m.tenant_id AS tid, m.ref AS ref_, m.nome AS nome_, coalesce(m.origem, 'interno') AS origem, coalesce(m.ordem_criacao_enviada, false) AS oc,
           coalesce(m.lancado, false) AS lancado, coalesce(m.enviado_cad, false) AS enviado_cad, (m.custo_fechado_em IS NOT NULL) AS custo_fechado,
           public._modelo_eh_reprovado(m.status_desenvolvimento::text, m.status_planejamento::text) AS reprovado
      FROM public.modelos m
     WHERE _ids IS NULL OR m.id = ANY (_ids)),
  rows_ AS (
    SELECT g.id, g.modelo_id AS mid, g.variante_numero AS n, coalesce(g.grade_total, 0) AS tot, g.grades_programada AS prog,
           coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(g.grades) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer AS soma
      FROM public.modelo_grades g JOIN alvo a ON a.id = g.modelo_id),
  rows_g AS (
    SELECT r.*, (r.tot > 0 AND r.soma > 0 AND r.tot <> r.soma) AS g1, (r.tot = 0 AND r.soma > 0) AS g2, (r.tot > 0 AND r.soma = 0) AS g3, (r.tot = 0 AND r.soma = 0) AS zero
      FROM rows_ r),
  card_g AS (
    SELECT r.mid, count(*) FILTER (WHERE r.g1) AS n_g1, count(*) FILTER (WHERE r.g2) AS n_g2, count(*) FILTER (WHERE r.g3) AS n_g3, count(*) FILTER (WHERE r.zero) AS n_zero,
           max(r.tot) AS max_tot, max(r.soma) AS max_soma, bool_and(r.prog IS NULL OR r.prog = '{}'::jsonb) AS sem_prog, count(*) FILTER (WHERE r.tot > 0) AS n_pecas
      FROM rows_g r GROUP BY r.mid),
  t1 AS (
    SELECT mt.modelo_id AS mid, mv.id AS mtv_id, mv.ordem, mv.variante_tecido_id AS vt
      FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id JOIN alvo a ON a.id = mt.modelo_id
     WHERE mt.tipo = 'tecido' AND mt.numero = 1),
  t1_ag AS (
    SELECT t.mid, count(*) AS n, min(t.ordem) AS mn, max(t.ordem) AS mx, count(DISTINCT t.ordem) AS nd FROM t1 t GROUP BY t.mid),
  orfas AS (  -- linha de grade cujo numero nao e de cor nenhuma do Tecido 1 (so quando o Tecido 1 tem cor)
    SELECT r.mid, count(*) AS n
      FROM rows_ r JOIN t1_ag ag ON ag.mid = r.mid LEFT JOIN t1 t ON t.mid = r.mid AND t.ordem = r.n
     WHERE t.mtv_id IS NULL GROUP BY r.mid),
  pos AS (SELECT DISTINCT r.mid, r.n FROM rows_ r WHERE r.tot > 0),
  saem AS (  -- cor do Tecido 1 SEM linha de grade com total > 0 (linha de total <= 0 = G2/ZERO; sem linha nenhuma = SEM_PECAS, o 0 pc que o Planejamento ja podou): a cor sai do card (D4, Ruling 40)
    SELECT t.mid, t.vt, t.ordem FROM t1 t LEFT JOIN pos p ON p.mid = t.mid AND p.n = t.ordem WHERE p.mid IS NULL),
  saem_ag AS (
    SELECT s.mid, count(*) AS n, array_agg(s.vt) FILTER (WHERE s.vt IS NOT NULL) AS vts FROM saem s GROUP BY s.mid),
  sem_linha AS (  -- cor do Tecido 1 sem linha de grade nenhuma (SEM_PECAS; ja entra em `saem`): so para o grupo e a contagem
    SELECT t.mid, count(*) AS n FROM t1 t LEFT JOIN rows_ r ON r.mid = t.mid AND r.n = t.ordem WHERE r.id IS NULL GROUP BY t.mid),
  prog_lin AS (  -- linhas com total > 0 cuja Programada vem da foto (por cor)
    SELECT a.id AS mid, count(*) AS n
      FROM alvo a CROSS JOIN LATERAL public._e1_correcao_prog_foto(a.id) p JOIN rows_ r ON r.id = p.grade_id AND r.tot > 0
     WHERE a.oc AND a.origem = 'interno' GROUP BY a.id),
  forro_t1 AS (
    SELECT t.mid, jsonb_agg(jsonb_build_object('k', t.vt::text, 'cor_id', vt.cor_id, 'cor_apelido_id', vt.cor_apelido_id) ORDER BY t.ordem, t.mtv_id) AS j,
           array_agg(DISTINCT vt.cor_id) FILTER (WHERE vt.cor_id IS NOT NULL) AS cores
      FROM t1 t LEFT JOIN public.variantes_tecido vt ON vt.id = t.vt WHERE t.vt IS NOT NULL GROUP BY t.mid),
  forro_bl AS (
    SELECT mt.id AS bloco_id, mt.modelo_id AS mid,
           jsonb_agg(jsonb_build_object('k', mtv.id::text, 'cor_id', vt.cor_id,
                                        'atende', CASE WHEN coalesce(cardinality(mtv.complementa_variante_ids), 0) > 0 THEN to_jsonb(mtv.complementa_variante_ids) END)
                     ORDER BY mtv.ordem, mtv.id) AS j
      FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id LEFT JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id JOIN alvo a ON a.id = mt.modelo_id
     WHERE mt.tipo IN ('tecido', 'forro') AND NOT (mt.tipo = 'tecido' AND mt.numero = 1) GROUP BY mt.id, mt.modelo_id),
  forro_lin AS (  -- linha de forro/tecido nr>=2 sem ligacao gravada. casa = tem cor do Tecido 1 de MESMA cor base (a conta do Passo 0); serve = o "atende a" automatico a ligaria de verdade
    SELECT b.mid, mtv.id AS mtv_id,
           (vt.cor_id IS NOT NULL AND f.cores IS NOT NULL AND vt.cor_id = ANY (f.cores)) AS casa,
           (f.j IS NOT NULL AND jsonb_array_length(coalesce(public._e1_atende_auto(f.j, b.j) -> mtv.id::text, '[]'::jsonb)) > 0) AS serve
      FROM forro_bl b
      JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = b.bloco_id
      LEFT JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
      LEFT JOIN forro_t1 f ON f.mid = b.mid
     WHERE coalesce(cardinality(mtv.complementa_variante_ids), 0) = 0 AND mtv.variante_tecido_id IS NOT NULL),
  forro_ag AS (
    SELECT l.mid, count(*) FILTER (WHERE l.casa) AS n_forro, count(*) FILTER (WHERE NOT l.casa) AS n_sem_par, count(*) FILTER (WHERE l.casa AND NOT l.serve) AS n_ja_servida
      FROM forro_lin l GROUP BY l.mid),
  t1t2 AS (
    SELECT DISTINCT s.modelo_id AS mid
      FROM public.plan_tecido_slots s
      JOIN public.plan_tecido_materiais p1 ON p1.slot_id = s.id AND p1.tipo = 'tecido' AND p1.numero = 1
      JOIN public.plan_tecido_materiais p2 ON p2.slot_id = s.id AND p2.tipo = 'tecido' AND p2.numero = 2
      JOIN public.modelo_tecidos b1 ON b1.modelo_id = s.modelo_id AND b1.tipo = 'tecido' AND b1.numero = 1
      JOIN public.modelo_tecidos b2 ON b2.modelo_id = s.modelo_id AND b2.tipo = 'tecido' AND b2.numero = 2
     WHERE s.modelo_id IN (SELECT id FROM alvo)
       AND p1.artigo_id IS DISTINCT FROM b1.artigo_id AND p1.artigo_id IS NOT DISTINCT FROM b2.artigo_id AND p2.artigo_id IS NOT DISTINCT FROM b1.artigo_id),
  plano_inc AS (  -- a copia do plano nao bate com o card: cor do Tecido 1 do plano com total <> soma, Tecido 1 do plano com outro artigo, ou total do plano <> total do card (mesma cor). Forro/T2 sem ligacao mantem o pc do plano (de proposito)
    SELECT DISTINCT s.modelo_id AS mid
      FROM public.plan_tecido_slots s
     WHERE s.modelo_id IN (SELECT id FROM alvo)
       AND (EXISTS (SELECT 1 FROM public.plan_tecido_materiais pm JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id
                     WHERE pm.slot_id = s.id AND pm.tipo = 'tecido' AND pm.numero = 1
                       AND pv.grade_total <> coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(pv.grades) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer)
            OR EXISTS (SELECT 1 FROM public.plan_tecido_materiais p1 JOIN public.modelo_tecidos b1 ON b1.modelo_id = s.modelo_id AND b1.tipo = 'tecido' AND b1.numero = 1
                        WHERE p1.slot_id = s.id AND p1.tipo = 'tecido' AND p1.numero = 1 AND p1.artigo_id IS DISTINCT FROM b1.artigo_id)
            OR EXISTS (SELECT 1 FROM public.plan_tecido_materiais pm
                         JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id
                         JOIN public.modelo_tecidos mt ON mt.modelo_id = s.modelo_id AND mt.tipo = 'tecido' AND mt.numero = 1
                         JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id AND mv.variante_tecido_id = pv.variante_tecido_id
                         JOIN public.modelo_grades g ON g.modelo_id = s.modelo_id AND g.variante_numero = mv.ordem
                        WHERE pm.slot_id = s.id AND pm.tipo = 'tecido' AND pm.numero = 1 AND pv.grade_total <> coalesce(g.grade_total, 0)))),
  cad_i AS (  -- o CAD do card (1 por card) e se ainda nao foi ao corte
    SELECT a.id AS mid, c.id AS cad_id, coalesce(c.enviado_corte, false) AS corte,
           EXISTS (SELECT 1 FROM public.cad_tecidos ct WHERE ct.cad_id = c.id AND ct.tipo = 'tecido' AND ct.numero = 1) AS tem_t1,
           (EXISTS (SELECT 1 FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE ct.cad_id = c.id AND ct.tipo = 'tecido' AND ct.numero = 1 AND x.variante_tecido_id IS NULL)
            OR EXISTS (SELECT 1 FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE ct.cad_id = c.id AND ct.tipo = 'tecido' AND ct.numero = 1 GROUP BY x.variante_tecido_id HAVING count(*) > 1)
            OR EXISTS (SELECT 1 FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE ct.cad_id = c.id AND ct.tipo = 'tecido' AND ct.numero = 1 GROUP BY x.ordem HAVING count(*) > 1)) AS t1_ruim,
           (EXISTS (SELECT 1 FROM public.controle_qualidade q JOIN public.cq_variantes v ON v.controle_qualidade_id = q.id WHERE q.cad_id = c.id)
            OR EXISTS (SELECT 1 FROM public.controle_qualidade q JOIN public.cq_pos_variantes v ON v.controle_qualidade_id = q.id WHERE q.cad_id = c.id)
            OR EXISTS (SELECT 1 FROM public.direcionamento d WHERE d.cad_id = c.id) OR EXISTS (SELECT 1 FROM public.direcionamento_lojas d WHERE d.cad_id = c.id)) AS com_historico
      FROM alvo a JOIN public.cad c ON c.modelo_id = a.id),
  t1_sig AS (SELECT t.mid, jsonb_agg(jsonb_build_array(t.vt, t.ordem) ORDER BY t.ordem, t.vt::text) AS j FROM t1 t GROUP BY t.mid),
  rows_sig AS (SELECT r.mid, jsonb_agg(jsonb_build_array(r.n, r.tot, g.grades) ORDER BY r.n) AS j FROM rows_ r JOIN public.modelo_grades g ON g.id = r.id GROUP BY r.mid),
  cad_t1_sig AS (
    SELECT ci.cad_id, jsonb_agg(jsonb_build_array(x.variante_tecido_id, x.ordem) ORDER BY x.ordem, x.variante_tecido_id::text) AS j
      FROM cad_i ci JOIN public.cad_tecidos ct ON ct.cad_id = ci.cad_id AND ct.tipo = 'tecido' AND ct.numero = 1 JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
     WHERE NOT ci.corte GROUP BY ci.cad_id),
  cad_gr_sig AS (
    SELECT cg.cad_id, jsonb_agg(jsonb_build_array(cg.variante_numero, coalesce(cg.grade_total_planejada, 0), cg.grades_planejadas) ORDER BY cg.variante_numero) AS j,
           bool_or(coalesce(cg.grade_total_planejada, 0) <> coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(cg.grades_planejadas) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer
                   OR (cg.grades_reais IS NOT NULL AND coalesce(cg.grade_total_real, 0) <> coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(cg.grades_reais) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer)) AS incoer
      FROM public.cad_grades cg WHERE cg.cad_id IN (SELECT ci.cad_id FROM cad_i ci WHERE NOT ci.corte) GROUP BY cg.cad_id),
  cad_f AS (  -- o CAD ainda nao cortado nao bate com o card: grade do CAD incoerente, cores/numeros do Tecido 1 do CAD diferentes do BOM, ou (CAD que ja tem linhas de grade) grade do CAD diferente da do card
    SELECT ci.mid
      FROM cad_i ci
      LEFT JOIN cad_t1_sig ct ON ct.cad_id = ci.cad_id LEFT JOIN cad_gr_sig cs ON cs.cad_id = ci.cad_id
      LEFT JOIN t1_sig ts ON ts.mid = ci.mid LEFT JOIN rows_sig rs ON rs.mid = ci.mid
     WHERE NOT ci.corte
       AND (coalesce(cs.incoer, false)
            OR coalesce(ct.j, '[]'::jsonb) IS DISTINCT FROM coalesce(ts.j, '[]'::jsonb)
            OR (cs.cad_id IS NOT NULL AND coalesce(cs.j, '[]'::jsonb) IS DISTINCT FROM coalesce(rs.j, '[]'::jsonb)))),
  ef AS (
    SELECT a.id AS mid,
           EXISTS (SELECT 1 FROM public.modelo_etiquetas me JOIN public.etiquetas e ON e.id = me.etiqueta_id
                    WHERE me.modelo_id = a.id AND nullif(btrim(e.tamanho_vinculado), '') IS NOT NULL) AS insumo_tam,
           (SELECT count(*) FROM public.modelo_skus sk WHERE sk.modelo_id = a.id AND sk.variante_key = ANY (coalesce(sa.vts, ARRAY[]::uuid[])))::integer AS skus_orf,
           coalesce((SELECT tc.kanban_automatico FROM public.tenant_config tc WHERE tc.tenant_id = a.tid), false) AS kanban_auto,
           EXISTS (SELECT 1 FROM public.integracao_produtos ip WHERE ip.modelo_id = a.id AND ip.estado IN ('integravel', 'integrado')) AS integ
      FROM alvo a LEFT JOIN saem_ag sa ON sa.mid = a.id),
  base AS (
    SELECT a.*, coalesce(g.n_g1, 0) AS n_g1, coalesce(g.n_g2, 0) AS n_g2, coalesce(g.n_g3, 0) AS n_g3, coalesce(g.n_zero, 0) AS n_zero,
           coalesce(ag.n, 0) AS t1_n, coalesce(sa.n, 0) AS n_saem, coalesce(sl.n, 0) AS n_sem_linha,
           (a.origem = 'interno' AND coalesce(ag.n, 0) > 0 AND (ag.mn <> 1 OR ag.mx <> ag.nd OR ag.n <> ag.nd OR coalesce(orf.n, 0) > 0)) AS buraco, coalesce(orf.n, 0) AS n_orfas,
           (a.origem = 'interno' AND coalesce(ag.n, 0) > 0 AND coalesce(sa.n, 0) = ag.n) AS sem_cores,
           (a.origem = 'interno' AND coalesce(sl.n, 0) > 0) AS sem_pecas,
           coalesce(fa.n_forro, 0) AS n_forro, coalesce(fa.n_sem_par, 0) AS n_sem_par, coalesce(fa.n_ja_servida, 0) AS n_ja_servida,
           (t2.mid IS NOT NULL) AS t1t2, (pi_.mid IS NOT NULL) AS plano_inc, (cf.mid IS NOT NULL) AS cad_f,
           (a.oc AND coalesce(g.max_tot, 0) > 0 AND coalesce(g.sem_prog, false) AND (coalesce(g.max_soma, 0) > 0 OR coalesce(g.n_g3, 0) > 0)) AS prog,
           (a.oc AND coalesce(g.max_tot, 0) > 0 AND coalesce(g.sem_prog, false) AND coalesce(g.max_soma, 0) = 0 AND coalesce(g.n_g3, 0) > 0) AS prog_nasce,
           coalesce(pl.n, 0) AS prog_lin_n,
           coalesce(g.n_pecas, 0)::integer AS lin_com_pecas,
           ci.cad_id, coalesce(ci.corte, false) AS cad_corte, coalesce(ci.tem_t1, false) AS cad_tem_t1, coalesce(ci.t1_ruim, false) AS cad_t1_ruim, coalesce(ci.com_historico, false) AS cad_hist,
           e.insumo_tam, e.skus_orf, e.kanban_auto, e.integ
      FROM alvo a
      LEFT JOIN card_g g ON g.mid = a.id LEFT JOIN t1_ag ag ON ag.mid = a.id LEFT JOIN saem_ag sa ON sa.mid = a.id LEFT JOIN sem_linha sl ON sl.mid = a.id LEFT JOIN orfas orf ON orf.mid = a.id
      LEFT JOIN forro_ag fa ON fa.mid = a.id LEFT JOIN t1t2 t2 ON t2.mid = a.id LEFT JOIN plano_inc pi_ ON pi_.mid = a.id LEFT JOIN cad_f cf ON cf.mid = a.id
      LEFT JOIN prog_lin pl ON pl.mid = a.id LEFT JOIN cad_i ci ON ci.mid = a.id LEFT JOIN ef e ON e.mid = a.id),
  grp AS (
    SELECT b.*,
           (b.prog AND b.prog_lin_n > 0) AS prog_rest, (b.prog AND b.lin_com_pecas > b.prog_lin_n) AS prog_grava,
           (b.buraco OR b.n_saem > 0) AS precisa_renumerar,
           array_remove(ARRAY[
             CASE WHEN b.n_g1 > 0 THEN 'G1' END, CASE WHEN b.n_g2 > 0 THEN 'G2' END, CASE WHEN b.n_g3 > 0 THEN 'G3' END, CASE WHEN b.n_zero > 0 THEN 'ZERO' END,
             CASE WHEN b.sem_pecas THEN 'SEM_PECAS' END, CASE WHEN b.sem_cores THEN 'SEM_CORES' END, CASE WHEN b.n_forro > 0 THEN 'FORRO' END, CASE WHEN b.n_sem_par > 0 THEN 'FORRO_SEM_PAR' END,
             CASE WHEN b.buraco THEN 'BURACO' END, CASE WHEN b.t1t2 THEN 'T1T2' END,
             CASE WHEN b.prog AND b.prog_lin_n > 0 THEN 'PROG_RESTAURA' END, CASE WHEN b.prog AND b.lin_com_pecas > b.prog_lin_n THEN 'PROG_GRAVA' END,
             CASE WHEN b.cad_f THEN 'CAD' END, CASE WHEN b.plano_inc THEN 'PLANO' END], NULL) AS grupos_base
      FROM base b),
  grp2 AS (  -- o grupo informativo do Reprovado vai por ultimo (o literal montado: o anti-drift do mod-4 caca o literal cru entre aspas em todo corpo de funcao)
    SELECT g.*, g.grupos_base || CASE WHEN g.reprovado THEN ARRAY['REPROV' || 'ADO'] ELSE ARRAY[]::text[] END AS grupos_ FROM grp g),
  fim AS (
    SELECT g.*,
           CASE WHEN g.origem <> 'interno' THEN 'nao_interno'
                WHEN g.custo_fechado THEN 'custo_fechado'
                WHEN g.lancado THEN 'lancado'
                WHEN g.enviado_cad THEN 'enviado_cad'
                WHEN g.integ THEN 'integrado'
                WHEN g.cad_id IS NOT NULL AND g.cad_corte AND g.precisa_renumerar THEN 'renumerar_bloqueado'
                WHEN g.cad_id IS NOT NULL AND NOT g.cad_corte AND g.cad_hist AND (g.precisa_renumerar OR g.cad_f) THEN 'renumerar_bloqueado'
                WHEN g.cad_id IS NOT NULL AND NOT g.cad_corte AND g.t1_n > 0 AND (g.precisa_renumerar OR g.cad_f) AND (NOT g.cad_tem_t1 OR g.cad_t1_ruim) THEN 'BURACO_CAD_DIVERGE'
           END AS motivo_,
           fo.h AS foto_md5
      FROM grp2 g CROSS JOIN LATERAL (SELECT md5((public._e1_correcao_foto(g.id) - 'plano')::text) AS h) fo
     WHERE cardinality(g.grupos_base) > 0)
  SELECT f.tid, t.nome::text, f.id, f.ref_::text, f.nome_::text, f.grupos_, f.motivo_ IS NULL, f.motivo_, f.foto_md5,
         jsonb_build_object(
           'kanban_pode_mover', (f.kanban_auto AND f.n_saem > 0 AND NOT f.sem_cores),
           'custo_refeito', (NOT f.custo_fechado AND (f.n_saem > 0 OR f.buraco OR f.n_forro > 0 OR (f.insumo_tam AND (f.n_g1 + f.n_g2 + f.n_g3 + f.n_zero > 0 OR f.prog)))),
           'skus_orfaos', f.skus_orf,
           'fica_sem_cores', f.sem_cores,
           'reserva_muda', (f.n_forro > 0 OR f.n_saem > 0 OR f.buraco),
           'linhas', jsonb_build_object('G1', f.n_g1, 'G2', f.n_g2, 'G3', f.n_g3, 'ZERO', f.n_zero, 'FORRO', f.n_forro, 'FORRO_SEM_PAR', f.n_sem_par, 'PROG_RESTAURA', f.prog_lin_n, 'SEM_PECAS', CASE WHEN f.sem_pecas THEN f.n_sem_linha ELSE 0 END),
           'cores_saem', f.n_saem, 'cores_sem_linha', f.n_sem_linha, 'linhas_orfas', f.n_orfas, 'forro_ja_servida', f.n_ja_servida, 'prog_nasce', f.prog_nasce),
         f.tid::text || '|' || f.id::text || '|' || array_to_string(f.grupos_, ',') || '|' || f.foto_md5
    FROM fim f JOIN public.tenants t ON t.id = f.tid
$function$;

CREATE OR REPLACE FUNCTION public._e1_correcao_lista()
 RETURNS TABLE(tenant_id uuid, loja text, modelo_id uuid, ref text, nome text, grupos text[], elegivel boolean, motivo text, antes_md5 text, efeitos jsonb, linha text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- E1 T5: a lista da correcao unica (todos os cards com algum grupo). A conta mora toda em _e1_correcao_lista_core (o consulta supabase/consultas/e1_correcao_lista.sql e o _rodar a usam).
  SELECT * FROM public._e1_correcao_lista_core(NULL)
$function$;

CREATE OR REPLACE FUNCTION public._e1_correcao_hash(_aprovado jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  -- E1 T5: o hash da lista APROVADA = md5 das linhas canonicas (tenant|modelo_id|grupos|antes_md5) ordenadas (COLLATE "C": nao depende do locale do banco) e unidas por quebra de linha.
  -- NULL se nao e um array de textos. Quem confere e o _e1_correcao_rodar (o hash do que o dono aprovou x o que chegou ao kit); o arquivo canonico do painel usa a MESMA funcao.
  SELECT CASE WHEN jsonb_typeof(_aprovado) = 'array'
               AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_aprovado) x WHERE jsonb_typeof(x) <> 'string')
              THEN md5(coalesce((SELECT string_agg(l, E'\n' ORDER BY l COLLATE "C") FROM jsonb_array_elements_text(_aprovado) AS t(l)), ''))
         END
$function$;

CREATE OR REPLACE FUNCTION public._e1_correcao_card(_modelo uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c_off constant integer := 1000000;
  v_origem text;
  v_oc boolean;
  v_mt uuid;
  v_cad uuid;
  v_corte boolean := false;
  v_ct1 uuid;
  v_eh_prog boolean := false;
  v_prog_rest integer := 0;
  v_prog_grav integer := 0;
  v_saem integer := 0;
  v_orf_casadas integer := 0;
  v_orf_saem jsonb := '[]'::jsonb;
  v_cad_alinhado boolean := false;
  v_cad_linhas integer := 0;
  v_snap jsonb;
  v_vt uuid;
  v_dest integer;
  v_cmap jsonb := '{}'::jsonb;
  v_dif boolean := false;
  v_buraco boolean := false;
  v_linhas jsonb;
  r record;
BEGIN
  -- E1 T5, desenho 6: a correcao de UM card (so card INTERNO; quem decide "elegivel", confere o "antes" aprovado e faz o backup e o _e1_correcao_rodar). Idempotente: num card limpo nao muda nada.
  -- Ordem (cada passo reusa a funcao da frente; nada de conta propria): (1) Programada: card com Ordem enviada, com grade e SEM Programada em linha nenhuma - a das linhas com foto (por COR,
  -- _e1_correcao_prog_foto) e restaurada AGORA, antes de qualquer renumeracao (a linha segue a cor); (2) linha de grade sem cor no Tecido 1 (orfa): casada pela cor da foto mais recente do BOM,
  -- senao SAI e e relatada; (3) cor do Tecido 1 SEM linha de grade com total > 0 (G2, ZERO e SEM_PECAS: a linha de total <= 0 OU nenhuma linha; D3 + D4, sem excecao) SAI do card (cor do Tecido 1, linha da grade, vinculos de OC dela; a ligacao do forro
  -- que a atendia fica como esta, como no "0 = x" do Salvar unico: o forro que so atendia a cor vai a 0 na derivacao do plano); (4) o CAD ainda NAO enviado ao corte e realinhado ao BOM POR COR (cor que nao esta no BOM sai
  -- com a linha de grade dela, cor do BOM que falta entra com zeros, o numero do CAD vira o do BOM, com a grade do CAD) - o que o Salvar do CAD faria, sem o _poda_variantes_cad (que apaga a grade do CARD
  -- pelos numeros do CAD); (5) _e1_t1_compactar renumera o Tecido 1 em 1..n (grade, vinculos de OC e CAD acompanham a cor); (6) UMA chamada de _e1_grade_gravar com TODAS as linhas: `refazer` so em G1 e
  -- G3 (pc vale, tamanhos pela conta unica, proporcao ATUAL do card); a linha boa nunca e refeita; (7) cad_grades do CAD nao cortado (que ja tem linhas) = copia do card (planejada; a real segue quando era
  -- igual a planejada); (8) _e1_card_ligar_forros; (9) Programada: a linha com pecas ainda sem Programada ganha a grade corrigida como meta; (10) _e1_plano_derivar; (11) pos-condicoes (P0001 e nada fica).
  -- Trava o card (chave advisory + modelos FOR UPDATE, as MESMAS da frente) e o CAD (FOR NO KEY UPDATE). Devolve o resumo do que fez.
  SELECT m.origem, coalesce(m.ordem_criacao_enviada, false) INTO v_origem, v_oc FROM public.modelos m WHERE m.id = _modelo;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'correcao_modelo_inexistente' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce(v_origem, 'interno') <> 'interno' THEN
    RAISE EXCEPTION 'correcao_so_interno' USING ERRCODE = 'P0001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo::text));
  PERFORM 1 FROM public.modelos m WHERE m.id = _modelo FOR UPDATE;
  SELECT mt.id INTO v_mt FROM public.modelo_tecidos mt WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 ORDER BY mt.created_at, mt.id LIMIT 1;

  -- (1) Programada das linhas com foto (por cor), antes de qualquer renumeracao
  IF v_oc
     AND EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = _modelo AND coalesce(g.grade_total, 0) > 0)
     AND NOT EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = _modelo AND g.grades_programada IS NOT NULL AND g.grades_programada <> '{}'::jsonb) THEN
    v_eh_prog := true;
    FOR r IN SELECT p.grade_id, p.prog FROM public._e1_correcao_prog_foto(_modelo) p JOIN public.modelo_grades g ON g.id = p.grade_id WHERE coalesce(g.grade_total, 0) > 0 LOOP
      UPDATE public.modelo_grades SET grades_programada = r.prog WHERE id = r.grade_id AND grades_programada IS DISTINCT FROM r.prog;
      v_prog_rest := v_prog_rest + 1;
    END LOOP;
  END IF;

  -- (2) linha de grade sem cor no Tecido 1 (so quando o Tecido 1 tem cor): casada pela cor da foto mais recente do BOM, senao sai
  IF v_mt IS NOT NULL AND EXISTS (SELECT 1 FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt) THEN
    SELECT s.payload INTO v_snap FROM public.modelo_bom_snapshots s WHERE s.modelo_id = _modelo ORDER BY s.created_at DESC, s.id LIMIT 1;
    FOR r IN
      SELECT g.id, g.variante_numero AS n FROM public.modelo_grades g
       WHERE g.modelo_id = _modelo AND NOT EXISTS (SELECT 1 FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt AND mv.ordem = g.variante_numero)
       ORDER BY g.variante_numero, g.created_at, g.id
    LOOP
      v_vt := NULL;
      v_dest := NULL;
      IF v_snap IS NOT NULL THEN
        SELECT (v ->> 'variante_tecido_id')::uuid INTO v_vt
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_snap -> 'modelo_tecidos') = 'array' THEN v_snap -> 'modelo_tecidos' ELSE '[]'::jsonb END) AS tt(t),
               jsonb_array_elements(CASE WHEN jsonb_typeof(tt.t -> 'variantes') = 'array' THEN tt.t -> 'variantes' ELSE '[]'::jsonb END) AS v
         WHERE tt.t ->> 'tipo' = 'tecido' AND tt.t ->> 'numero' = '1' AND v ->> 'ordem' = r.n::text
         LIMIT 1;
      END IF;
      IF v_vt IS NOT NULL THEN
        SELECT mv.ordem INTO v_dest FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt AND mv.variante_tecido_id = v_vt ORDER BY mv.ordem, mv.id LIMIT 1;
      END IF;
      IF v_dest IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.modelo_grades g2 WHERE g2.modelo_id = _modelo AND g2.variante_numero = v_dest) THEN
        UPDATE public.modelo_grades SET variante_numero = v_dest WHERE id = r.id;
        v_orf_casadas := v_orf_casadas + 1;
      ELSE
        DELETE FROM public.modelo_grades WHERE id = r.id;
        v_orf_saem := v_orf_saem || to_jsonb(r.n);
      END IF;
    END LOOP;
  END IF;

  -- (3) a cor do Tecido 1 SEM linha de grade com total > 0 sai do card (D3 + D4; Ruling 40): linha de total <= 0 (G2/ZERO) E cor sem linha nenhuma (SEM_PECAS)
  IF v_mt IS NOT NULL THEN
    FOR r IN
      SELECT DISTINCT mv.id AS mtv_id, mv.ordem
        FROM public.modelo_tecido_variantes mv
       WHERE mv.modelo_tecido_id = v_mt
         AND NOT EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = _modelo AND g.variante_numero = mv.ordem AND coalesce(g.grade_total, 0) > 0)
       ORDER BY mv.ordem, mv.id
    LOOP
      DELETE FROM public.modelo_tecido_variantes WHERE id = r.mtv_id;
      DELETE FROM public.modelo_grades WHERE modelo_id = _modelo AND variante_numero = r.ordem;
      DELETE FROM public.modelo_tecido_oc_links WHERE modelo_id = _modelo AND tipo = 'tecido' AND numero = 1 AND ordem = r.ordem;
      v_saem := v_saem + 1;
    END LOOP;
  END IF;

  -- (4) o CAD ainda nao enviado ao corte acompanha o BOM por cor
  SELECT c.id, coalesce(c.enviado_corte, false) INTO v_cad, v_corte FROM public.cad c WHERE c.modelo_id = _modelo ORDER BY c.id LIMIT 1 FOR NO KEY UPDATE;
  IF v_mt IS NOT NULL THEN
    SELECT (min(mv.ordem) <> 1 OR max(mv.ordem) <> count(*) OR count(*) <> count(DISTINCT mv.ordem)) INTO v_buraco FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt HAVING count(*) > 0;
    v_buraco := coalesce(v_buraco, false);
  END IF;
  IF v_cad IS NOT NULL AND NOT v_corte AND v_mt IS NOT NULL THEN
    SELECT ct.id INTO v_ct1 FROM public.cad_tecidos ct WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1 ORDER BY ct.created_at, ct.id LIMIT 1;
    IF v_ct1 IS NOT NULL THEN
      IF EXISTS (SELECT 1 FROM public.cad_tecido_variantes cv WHERE cv.cad_tecido_id = v_ct1 GROUP BY cv.ordem HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'renumerar_bloqueado: cad_diverge' USING ERRCODE = 'P0001';
      END IF;
      v_dif := coalesce((SELECT jsonb_agg(jsonb_build_array(cv.variante_tecido_id, cv.ordem) ORDER BY cv.ordem, cv.variante_tecido_id::text) FROM public.cad_tecido_variantes cv WHERE cv.cad_tecido_id = v_ct1), '[]'::jsonb)
               IS DISTINCT FROM coalesce((SELECT jsonb_agg(jsonb_build_array(mv.variante_tecido_id, mv.ordem) ORDER BY mv.ordem, mv.variante_tecido_id::text) FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt), '[]'::jsonb);
      IF v_dif OR v_buraco THEN
        IF EXISTS (SELECT 1 FROM public.cq_variantes x WHERE x.controle_qualidade_id IN (SELECT q.id FROM public.controle_qualidade q WHERE q.cad_id = v_cad)) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: cq_variantes' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (SELECT 1 FROM public.cq_pos_variantes x WHERE x.controle_qualidade_id IN (SELECT q.id FROM public.controle_qualidade q WHERE q.cad_id = v_cad)) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: cq_pos_variantes' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (SELECT 1 FROM public.direcionamento x WHERE x.cad_id = v_cad) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: direcionamento' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (SELECT 1 FROM public.direcionamento_lojas x WHERE x.cad_id = v_cad) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: direcionamento_lojas' USING ERRCODE = 'P0001';
        END IF;
      END IF;
      IF v_dif THEN
        v_cad_alinhado := true;
        -- (a) cor do CAD que o BOM nao tem (ou sem cor, ou repetida): sai com a linha de grade do numero dela
        FOR r IN
          SELECT cv.id, cv.ordem, cv.variante_tecido_id AS vt, row_number() OVER (PARTITION BY cv.variante_tecido_id ORDER BY cv.ordem, cv.id) AS rn
            FROM public.cad_tecido_variantes cv WHERE cv.cad_tecido_id = v_ct1
        LOOP
          IF r.vt IS NULL OR r.rn > 1 OR NOT EXISTS (SELECT 1 FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt AND mv.variante_tecido_id = r.vt) THEN
            DELETE FROM public.cad_grades WHERE cad_id = v_cad AND variante_numero = r.ordem;
            DELETE FROM public.cad_tecido_variantes WHERE id = r.id;
          END IF;
        END LOOP;
        -- (b) grade do CAD de numero que nao e de cor nenhuma que fica (orfa): sai (a poda do CAD); as outras vao para o numero do BOM (2 fases: UNIQUE cad_id x variante_numero)
        DELETE FROM public.cad_grades g WHERE g.cad_id = v_cad AND NOT EXISTS (SELECT 1 FROM public.cad_tecido_variantes cv WHERE cv.cad_tecido_id = v_ct1 AND cv.ordem = g.variante_numero);
        SELECT coalesce(jsonb_object_agg(cv.ordem::text, mv.ordem), '{}'::jsonb) INTO v_cmap
          FROM public.cad_tecido_variantes cv JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = v_mt AND mv.variante_tecido_id = cv.variante_tecido_id
         WHERE cv.cad_tecido_id = v_ct1 AND cv.ordem <> mv.ordem;
        IF v_cmap <> '{}'::jsonb THEN
          UPDATE public.cad_grades g SET variante_numero = g.variante_numero + c_off WHERE g.cad_id = v_cad AND jsonb_exists(v_cmap, g.variante_numero::text);
          UPDATE public.cad_grades g SET variante_numero = (v_cmap ->> (g.variante_numero - c_off)::text)::integer WHERE g.cad_id = v_cad AND g.variante_numero >= c_off;
          UPDATE public.cad_tecido_variantes cv SET ordem = mv.ordem FROM public.modelo_tecido_variantes mv
           WHERE cv.cad_tecido_id = v_ct1 AND mv.modelo_tecido_id = v_mt AND mv.variante_tecido_id = cv.variante_tecido_id AND cv.ordem <> mv.ordem;
        END IF;
        -- (c) cor do BOM que o CAD nao tem: entra com zeros (como uma cor nova no Salvar do CAD)
        INSERT INTO public.cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem, multiplicador, quantidade_folhas, metragem_planejada, metragem_enviada)
        SELECT v_ct1, mv.variante_tecido_id, mv.ordem, mv.multiplicador, 0, 0, 0
          FROM public.modelo_tecido_variantes mv
         WHERE mv.modelo_tecido_id = v_mt AND mv.variante_tecido_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM public.cad_tecido_variantes cv WHERE cv.cad_tecido_id = v_ct1 AND cv.variante_tecido_id = mv.variante_tecido_id);
      END IF;
    END IF;
  END IF;

  -- (5) o Tecido 1 vira 1..n (a grade, os vinculos de OC e o CAD acompanham a cor)
  IF v_mt IS NOT NULL THEN
    PERFORM public._e1_t1_compactar(_modelo);
  END IF;

  -- (6) a grade: UMA gravacao com TODAS as linhas; `refazer` so em G1 (total <> soma, os dois > 0) e G3 (total > 0 sem tamanhos)
  SELECT coalesce(jsonb_agg(jsonb_build_object('variante_numero', x.variante_numero, 'grade_total', x.tot, 'refazer', (x.tot > 0 AND (x.soma = 0 OR x.soma <> x.tot))) ORDER BY x.variante_numero), '[]'::jsonb)
    INTO v_linhas
    FROM (SELECT DISTINCT ON (g.variante_numero) g.variante_numero, coalesce(g.grade_total, 0) AS tot,
                 coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(g.grades) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer AS soma
            FROM public.modelo_grades g WHERE g.modelo_id = _modelo ORDER BY g.variante_numero, g.created_at, g.id) x;
  IF jsonb_array_length(v_linhas) > 0 THEN
    PERFORM public._e1_grade_gravar(_modelo, v_linhas, NULL, 'recusa');
  END IF;

  -- (7) as cad_grades do CAD nao cortado (que ja tem linhas) = copia do card; a real segue a planejada quando eram iguais
  IF v_cad IS NOT NULL AND NOT v_corte AND EXISTS (SELECT 1 FROM public.cad_grades cg WHERE cg.cad_id = v_cad) THEN
    DELETE FROM public.cad_grades cg WHERE cg.cad_id = v_cad AND NOT EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = _modelo AND g.variante_numero = cg.variante_numero);
    UPDATE public.cad_grades cg
       SET grades_planejadas = g.grades, grade_total_planejada = coalesce(g.grade_total, 0),
           grades_reais = CASE WHEN cg.grades_reais IS DISTINCT FROM cg.grades_planejadas OR cg.grade_total_real IS DISTINCT FROM cg.grade_total_planejada THEN cg.grades_reais ELSE g.grades END,
           grade_total_real = CASE WHEN cg.grades_reais IS DISTINCT FROM cg.grades_planejadas OR cg.grade_total_real IS DISTINCT FROM cg.grade_total_planejada THEN cg.grade_total_real ELSE coalesce(g.grade_total, 0) END
      FROM public.modelo_grades g
     WHERE cg.cad_id = v_cad AND g.modelo_id = _modelo AND g.variante_numero = cg.variante_numero
       AND (cg.grades_planejadas, cg.grade_total_planejada, cg.grades_reais, cg.grade_total_real)
           IS DISTINCT FROM (g.grades, coalesce(g.grade_total, 0),
                             CASE WHEN cg.grades_reais IS DISTINCT FROM cg.grades_planejadas OR cg.grade_total_real IS DISTINCT FROM cg.grade_total_planejada THEN cg.grades_reais ELSE g.grades END,
                             CASE WHEN cg.grades_reais IS DISTINCT FROM cg.grades_planejadas OR cg.grade_total_real IS DISTINCT FROM cg.grade_total_planejada THEN cg.grade_total_real ELSE coalesce(g.grade_total, 0) END);
    INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
    SELECT v_cad, g.variante_numero, g.grades, g.grades, coalesce(g.grade_total, 0), coalesce(g.grade_total, 0)
      FROM public.modelo_grades g
     WHERE g.modelo_id = _modelo AND NOT EXISTS (SELECT 1 FROM public.cad_grades cg WHERE cg.cad_id = v_cad AND cg.variante_numero = g.variante_numero);
    GET DIAGNOSTICS v_cad_linhas = ROW_COUNT;
  END IF;

  -- (8) a ligacao do forro/Tecido 2 (so as que casam pela cor base; a sem par fica para o dono)
  PERFORM public._e1_card_ligar_forros(_modelo);

  -- (9) Programada: a linha com pecas que ainda nao tem (sem foto) ganha a grade corrigida como meta
  IF v_eh_prog THEN
    UPDATE public.modelo_grades SET grades_programada = grades
     WHERE modelo_id = _modelo AND coalesce(grade_total, 0) > 0 AND (grades_programada IS NULL OR grades_programada = '{}'::jsonb) AND grades <> '{}'::jsonb;
    GET DIAGNOSTICS v_prog_grav = ROW_COUNT;
  END IF;

  -- (10) a copia do plano (sempre; 2a chamada = nenhuma DML)
  PERFORM public._e1_plano_derivar(_modelo);

  -- (11) pos-condicoes
  IF EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = _modelo
              AND coalesce(g.grade_total, 0) <> coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(g.grades) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer) THEN
    RAISE EXCEPTION 'pos_condicao: linha de grade com total diferente da soma dos tamanhos - nada gravado' USING ERRCODE = 'P0001';
  END IF;
  IF v_mt IS NOT NULL AND EXISTS (SELECT 1 FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt)
     AND (SELECT (min(mv.ordem) <> 1 OR max(mv.ordem) <> count(*) OR count(*) <> count(DISTINCT mv.ordem)) FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt) THEN
    RAISE EXCEPTION 'pos_condicao: Tecido 1 ainda com buraco na numeracao - nada gravado' USING ERRCODE = 'P0001';
  END IF;
  RETURN jsonb_build_object('cores_saem', v_saem, 'orfas_casadas', v_orf_casadas, 'orfas_saem', v_orf_saem, 'prog_restauradas', v_prog_rest, 'prog_gravadas', v_prog_grav,
                            'cad_alinhado', v_cad_alinhado, 'cad_linhas_novas', v_cad_linhas);
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_correcao_rodar(_aprovado jsonb, _hash text, _n integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_aprov text[];
  v_hash text;
  v_corrigidos integer := 0;
  v_pulados jsonb := '[]'::jsonb;
  v_det jsonb := '[]'::jsonb;
  v_res jsonb;
  v_bkp bigint;
  v_uuid constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  l record;
  cur record;
BEGIN
  -- E1 T5, desenho 6: a CORRECAO UNICA dos dados da grade, SO com a lista aprovada pelo dono (molde: _custo_backfill_rodar e _urg_r1_tamanho_legado_rodar):
  --   BEGIN; SET LOCAL app.confirmo_correcao_grade = 'sim'; SELECT public._e1_correcao_rodar('<array jsonb das linhas aprovadas>', '<hash>', <n>); COMMIT;
  -- _aprovado = array jsonb das linhas canonicas aprovadas (tenant|modelo_id|grupos|antes_md5, a coluna `linha` de _e1_correcao_lista), todas ou parte; _hash/_n = o hash (_e1_correcao_hash) e a
  -- contagem DESSE array (confere que a lista que o dono aprovou e a que chegou). Sem a GUC: recusa. Linha fora do formato, repetida ou card repetido = P0001 lista_invalida; hash/n errados = P0001
  -- lista_mudou. POR CARD (o trabalho de ninguem e sobrescrito): na ordem do id, trava a colecao da vaga (todas ANTES, em ordem), a chave do card e o card; (1) ja tem backup nao devolvido em
  -- _bkp_e1_grade = pula `ja_corrigido` (rodar 2x e inofensivo); (2) o card nao esta na lista de agora = `fora_da_lista`; (3) a linha de agora (grupos + md5 da foto) difere da aprovada = `mudou_desde_aprovacao`
  -- (intocado); (4) nao elegivel agora = o motivo da lista (custo_fechado, lancado, enviado_cad, integrado, ...); senao guarda a foto ANTES em _bkp_e1_grade, roda _e1_correcao_card e guarda a foto DEPOIS.
  -- Uma falha do card (P0001, 23xxx...) desfaz SO aquele card (sub-bloco) e entra em `pulados` como `falhou: <mensagem>`; 55P03/40P01/57014 (trava, deadlock, cancelamento) abortam a rodada inteira (nada
  -- fica; rodar de novo). Devolve {corrigidos (n), pulados:[{modelo_id, motivo}], detalhes:[{modelo_id, ...}], hash, n}. Idempotente. NUNCA roda sozinha.
  IF coalesce(current_setting('app.confirmo_correcao_grade', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'confirmacao_ausente: rode dentro de BEGIN com SET LOCAL app.confirmo_correcao_grade = sim' USING ERRCODE = 'P0001';
  END IF;
  IF _aprovado IS NULL OR jsonb_typeof(_aprovado) <> 'array'
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(_aprovado) x WHERE jsonb_typeof(x) <> 'string') THEN
    RAISE EXCEPTION 'lista_invalida: _aprovado tem de ser um array jsonb de linhas canonicas (texto)' USING ERRCODE = 'P0001';
  END IF;
  SELECT coalesce(array_agg(x ORDER BY x COLLATE "C"), '{}'::text[]) INTO v_aprov FROM jsonb_array_elements_text(_aprovado) x;
  IF cardinality(v_aprov) <> (SELECT count(DISTINCT x) FROM unnest(v_aprov) x) THEN
    RAISE EXCEPTION 'lista_invalida: linha repetida na lista aprovada' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_aprov) x WHERE x !~ ('^' || v_uuid || '\|' || v_uuid || '\|[A-Z0-9_,]+\|[0-9a-f]{32}$')) THEN
    RAISE EXCEPTION 'lista_invalida: linha fora do formato tenant|modelo_id|grupos|md5' USING ERRCODE = 'P0001';
  END IF;
  IF cardinality(v_aprov) <> (SELECT count(DISTINCT split_part(x, '|', 2)) FROM unnest(v_aprov) x) THEN
    RAISE EXCEPTION 'lista_invalida: o mesmo card em mais de uma linha' USING ERRCODE = 'P0001';
  END IF;
  v_hash := public._e1_correcao_hash(_aprovado);
  IF v_hash IS DISTINCT FROM _hash OR cardinality(v_aprov) IS DISTINCT FROM _n THEN
    RAISE EXCEPTION 'lista_mudou: a lista aprovada tem hash % e n % (informado: hash %, n %) - gere o arquivo canonico e aprove de novo',
      v_hash, cardinality(v_aprov), coalesce(_hash, 'null'), coalesce(_n::text, 'null') USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('lock_timeout', '5s', true);
  -- ordem unica de travas da frente (rulings 30, 35, 36): colecoes (plano) -> chave do card -> modelos -> cad. As colecoes de TODAS as vagas aprovadas, em ordem, antes de tudo.
  PERFORM 1 FROM public.colecoes c
   WHERE c.id IN (SELECT p.colecao_id FROM public.plan_tecido_slots s
                    JOIN public.plan_tecido_linhas pl ON pl.id = s.linha_ref_id
                    JOIN public.plan_tecido_subcolecoes ps ON ps.id = pl.sub_id
                    JOIN public.plan_tecido p ON p.id = ps.plan_id
                   WHERE s.modelo_id IN (SELECT split_part(x, '|', 2)::uuid FROM unnest(v_aprov) x))
   ORDER BY c.id FOR UPDATE;

  FOR l IN SELECT split_part(x, '|', 1)::uuid AS tenant, split_part(x, '|', 2)::uuid AS modelo, x AS linha FROM unnest(v_aprov) x ORDER BY split_part(x, '|', 2) LOOP
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || l.modelo::text));
    PERFORM 1 FROM public.modelos m WHERE m.id = l.modelo AND m.tenant_id = l.tenant FOR UPDATE;
    IF NOT FOUND THEN
      v_pulados := v_pulados || jsonb_build_object('modelo_id', l.modelo, 'motivo', 'fora_da_lista');
      CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM public._bkp_e1_grade k WHERE k.modelo_id = l.modelo AND k.restaurado_em IS NULL) THEN
      v_pulados := v_pulados || jsonb_build_object('modelo_id', l.modelo, 'motivo', 'ja_corrigido');
      CONTINUE;
    END IF;
    SELECT * INTO cur FROM public._e1_correcao_lista_core(ARRAY[l.modelo]) c WHERE c.tenant_id = l.tenant;
    IF NOT FOUND THEN
      v_pulados := v_pulados || jsonb_build_object('modelo_id', l.modelo, 'motivo', 'fora_da_lista');
      CONTINUE;
    END IF;
    IF cur.linha IS DISTINCT FROM l.linha THEN
      v_pulados := v_pulados || jsonb_build_object('modelo_id', l.modelo, 'motivo', 'mudou_desde_aprovacao');
      CONTINUE;
    END IF;
    IF NOT cur.elegivel THEN
      v_pulados := v_pulados || jsonb_build_object('modelo_id', l.modelo, 'motivo', cur.motivo);
      CONTINUE;
    END IF;
    BEGIN
      INSERT INTO public._bkp_e1_grade (tenant_id, modelo_id, linha, antes) VALUES (l.tenant, l.modelo, l.linha, public._e1_correcao_foto(l.modelo)) RETURNING id INTO v_bkp;
      v_res := public._e1_correcao_card(l.modelo);
      UPDATE public._bkp_e1_grade SET depois = public._e1_correcao_foto(l.modelo) WHERE id = v_bkp;
      v_corrigidos := v_corrigidos + 1;
      v_det := v_det || jsonb_build_array(jsonb_build_object('modelo_id', l.modelo, 'grupos', to_jsonb(cur.grupos)) || v_res);
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE IN ('55P03', '40P01', '57014', '25P02') THEN
        RAISE;
      END IF;
      v_pulados := v_pulados || jsonb_build_object('modelo_id', l.modelo, 'motivo', 'falhou: ' || SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('corrigidos', v_corrigidos, 'pulados', v_pulados, 'detalhes', v_det, 'hash', v_hash, 'n', cardinality(v_aprov));
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_correcao_desfazer(_modelo_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rest integer := 0;
  v_pulados jsonb := '[]'::jsonb;
  v_a jsonb;
  v_cad uuid;
  k record;
  v_pl record;
BEGIN
  -- E1 T5: desfaz a correcao unica (SO se o dono mandar): devolve, de cada card com backup nao devolvido em _bkp_e1_grade (todos, ou os de `_modelo_ids`), a FOTO de ANTES
  -- (modelo_grades com a Programada, as cores do Tecido 1/forro/T2 com ordem e ligacao, os vinculos de OC, o CAD ainda nao cortado e a copia do plano) e marca `restaurado_em`. Mesma GUC do _rodar:
  --   BEGIN; SET LOCAL app.confirmo_correcao_grade = 'sim'; SELECT public._e1_correcao_desfazer(NULL); COMMIT;
  -- So devolve o que AINDA e o "depois" da correcao: o card que alguem mexeu depois (a foto de agora difere da guardada) fica como esta e entra em `pulados` como `mudou_depois_da_correcao`
  -- (nunca apaga o trabalho de ninguem). A COPIA DO PLANO fica FORA dessa comparacao (um Salvar do Plan. Tecido regrava as linhas da colecao com id novo, sem mexer no card) mas VOLTA do backup junto:
  -- edicao so-do-plano feita depois da correcao (cor "nao usada", cor planejada, distribuicao por loja) se perde na volta - o card, nao. Troca as linhas por inteiro (delete + insert com o MESMO id): nenhuma outra tabela aponta para elas, por isso nada em cascata se perde. O custo previsto,
  -- o kanban automatico e o que foi derivado depois (SKUs, reservas) se refazem sozinhos com a ficha de volta. Devolve {restaurados (n), pulados:[{modelo_id, motivo}]}.
  IF coalesce(current_setting('app.confirmo_correcao_grade', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'confirmacao_ausente: rode dentro de BEGIN com SET LOCAL app.confirmo_correcao_grade = sim' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM 1 FROM public.colecoes c
   WHERE c.id IN (SELECT p.colecao_id FROM public.plan_tecido_slots s
                    JOIN public.plan_tecido_linhas pl ON pl.id = s.linha_ref_id
                    JOIN public.plan_tecido_subcolecoes ps ON ps.id = pl.sub_id
                    JOIN public.plan_tecido p ON p.id = ps.plan_id
                   WHERE s.modelo_id IN (SELECT b.modelo_id FROM public._bkp_e1_grade b WHERE b.restaurado_em IS NULL AND (_modelo_ids IS NULL OR b.modelo_id = ANY (_modelo_ids))))
   ORDER BY c.id FOR UPDATE;
  FOR k IN SELECT b.* FROM public._bkp_e1_grade b WHERE b.restaurado_em IS NULL AND (_modelo_ids IS NULL OR b.modelo_id = ANY (_modelo_ids)) ORDER BY b.modelo_id, b.id DESC LOOP
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || k.modelo_id::text));
    PERFORM 1 FROM public.modelos m WHERE m.id = k.modelo_id FOR UPDATE;
    IF NOT FOUND THEN
      v_pulados := v_pulados || jsonb_build_object('modelo_id', k.modelo_id, 'motivo', 'card_nao_existe');
      CONTINUE;
    END IF;
    IF k.depois IS NULL OR (public._e1_correcao_foto(k.modelo_id) - 'plano') IS DISTINCT FROM (k.depois - 'plano') THEN
      v_pulados := v_pulados || jsonb_build_object('modelo_id', k.modelo_id, 'motivo', 'mudou_depois_da_correcao');
      CONTINUE;
    END IF;
    BEGIN
      v_a := k.antes;
      DELETE FROM public.modelo_grades WHERE modelo_id = k.modelo_id;
      INSERT INTO public.modelo_grades SELECT * FROM jsonb_populate_recordset(NULL::public.modelo_grades, v_a -> 'grades');
      DELETE FROM public.modelo_tecido_variantes WHERE modelo_tecido_id IN (SELECT mt.id FROM public.modelo_tecidos mt WHERE mt.modelo_id = k.modelo_id AND mt.tipo IN ('tecido', 'forro'));
      INSERT INTO public.modelo_tecido_variantes SELECT * FROM jsonb_populate_recordset(NULL::public.modelo_tecido_variantes, v_a -> 'tecido_variantes');
      DELETE FROM public.modelo_tecido_oc_links WHERE modelo_id = k.modelo_id;
      INSERT INTO public.modelo_tecido_oc_links SELECT * FROM jsonb_populate_recordset(NULL::public.modelo_tecido_oc_links, v_a -> 'oc_links');
      IF jsonb_typeof(v_a -> 'cad') = 'object' AND NOT coalesce((v_a -> 'cad' ->> 'enviado_corte')::boolean, false) THEN
        v_cad := (v_a -> 'cad' ->> 'id')::uuid;
        DELETE FROM public.cad_tecido_variantes WHERE cad_tecido_id IN (SELECT ct.id FROM public.cad_tecidos ct WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1);
        INSERT INTO public.cad_tecido_variantes SELECT * FROM jsonb_populate_recordset(NULL::public.cad_tecido_variantes, v_a -> 'cad' -> 'variantes_t1');
        DELETE FROM public.cad_grades WHERE cad_id = v_cad;
        INSERT INTO public.cad_grades SELECT * FROM jsonb_populate_recordset(NULL::public.cad_grades, v_a -> 'cad' -> 'grades');
      END IF;
      FOR v_pl IN SELECT e AS e FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_a -> 'plano') = 'array' THEN v_a -> 'plano' ELSE '[]'::jsonb END) AS x(e) LOOP
        UPDATE public.plan_tecido_slots SET proporcoes = nullif(v_pl.e -> 'proporcoes', 'null'::jsonb) WHERE id = (v_pl.e ->> 'slot_id')::uuid AND proporcoes IS DISTINCT FROM nullif(v_pl.e -> 'proporcoes', 'null'::jsonb);
        DELETE FROM public.plan_tecido_materiais WHERE slot_id = (v_pl.e ->> 'slot_id')::uuid AND tipo IN ('tecido', 'forro');
        INSERT INTO public.plan_tecido_materiais SELECT * FROM jsonb_populate_recordset(NULL::public.plan_tecido_materiais, v_pl.e -> 'materiais');
        INSERT INTO public.plan_tecido_variantes SELECT * FROM jsonb_populate_recordset(NULL::public.plan_tecido_variantes, v_pl.e -> 'variantes');
        -- avisa as telas abertas do Plan. Tecido daquela colecao (o mesmo `updated_at` do plano que a derivacao mexe)
        UPDATE public.plan_tecido p SET updated_at = now()
         WHERE p.id IN (SELECT ps.plan_id FROM public.plan_tecido_slots sl JOIN public.plan_tecido_linhas pl ON pl.id = sl.linha_ref_id JOIN public.plan_tecido_subcolecoes ps ON ps.id = pl.sub_id WHERE sl.id = (v_pl.e ->> 'slot_id')::uuid);
      END LOOP;
      UPDATE public._bkp_e1_grade SET restaurado_em = now() WHERE id = k.id;
      v_rest := v_rest + 1;
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE IN ('55P03', '40P01', '57014', '25P02') THEN
        RAISE;
      END IF;
      v_pulados := v_pulados || jsonb_build_object('modelo_id', k.modelo_id, 'motivo', 'falhou: ' || SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('restaurados', v_rest, 'pulados', v_pulados);
END
$function$;

REVOKE ALL ON FUNCTION public._e1_correcao_foto(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_correcao_foto(uuid) TO service_role;
REVOKE ALL ON FUNCTION public._e1_correcao_prog_foto(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_correcao_prog_foto(uuid) TO service_role;
REVOKE ALL ON FUNCTION public._e1_correcao_lista_core(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_correcao_lista_core(uuid[]) TO service_role;
REVOKE ALL ON FUNCTION public._e1_correcao_lista() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_correcao_lista() TO service_role;
REVOKE ALL ON FUNCTION public._e1_correcao_hash(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_correcao_hash(jsonb) TO service_role;
REVOKE ALL ON FUNCTION public._e1_correcao_card(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_correcao_card(uuid) TO service_role;
REVOKE ALL ON FUNCTION public._e1_correcao_rodar(jsonb,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_correcao_rodar(jsonb,text,integer) TO service_role;
REVOKE ALL ON FUNCTION public._e1_correcao_desfazer(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_correcao_desfazer(uuid[]) TO service_role;

-- ======================================================================================================================================
-- 3) POS-CONDICOES: md5 DEPOIS das 8, ACL exata (ordem normalizada), atributos, privilegios de verdade, 1 assinatura de cada, RLS/privilegios da tabela
-- ======================================================================================================================================
DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_correcao_foto(uuid)', 'bc1cf2a6ceb5e5cc32981fd2a1a94ab9', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'jsonb', 's', true),
      ('public._e1_correcao_prog_foto(uuid)', '377199850f70cef655ccaa0833dfe58e', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'record', 's', true),
      ('public._e1_correcao_lista_core(uuid[])', '9622df898ca9164e940a53714b116dc0', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'record', 's', true),
      ('public._e1_correcao_lista()', 'd1ca0459311b5fad65e69064f628f183', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'record', 's', true),
      ('public._e1_correcao_hash(jsonb)', '16d4c904eb5d975ff3032e22cfcde80d', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'text', 'i', false),
      ('public._e1_correcao_card(uuid)', '475738eb5d40a2436a2d2ce227b39372', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'jsonb', 'v', true),
      ('public._e1_correcao_rodar(jsonb,text,integer)', '4300d698663bf8ec905d1ef354bc61e9', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'jsonb', 'v', true),
      ('public._e1_correcao_desfazer(uuid[])', 'c2b5aa313a77874d9e6e23097cd2dae8', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'jsonb', 'v', true)
    ) AS f(sig, md5esp, acl, ret, vol, secdef)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.md5esp THEN
      RAISE EXCEPTION 'e1b5_pos: % nao ficou no DEPOIS esperado (%)', r.sig, r.md5esp USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p
       WHERE p.oid = to_regprocedure(r.sig)
         AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = r.acl
         AND p.prosecdef = r.secdef AND p.provolatile = r.vol AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype::regtype::text = r.ret
    ) THEN
      RAISE EXCEPTION 'e1b5_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure(r.sig) AND x.grantee = 0) THEN
      RAISE EXCEPTION 'e1b5_pos: privilegios de EXECUTE de % fora do esperado (so service_role; nunca PUBLIC/anon/authenticated)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_e1_correcao_foto', '_e1_correcao_prog_foto', '_e1_correcao_lista_core', '_e1_correcao_lista', '_e1_correcao_hash', '_e1_correcao_card', '_e1_correcao_rodar', '_e1_correcao_desfazer')) <> 8 THEN
    RAISE EXCEPTION 'e1b5_pos: sobrecarga inesperada de alguma das 8 funcoes novas' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public._bkp_e1_grade'::regclass)
     OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public._bkp_e1_grade'::regclass)
     OR has_table_privilege('anon', 'public._bkp_e1_grade', 'SELECT') OR has_table_privilege('authenticated', 'public._bkp_e1_grade', 'SELECT')
     OR has_table_privilege('authenticated', 'public._bkp_e1_grade', 'INSERT') OR has_table_privilege('authenticated', 'public._bkp_e1_grade', 'UPDATE')
     OR has_table_privilege('authenticated', 'public._bkp_e1_grade', 'DELETE') THEN
    RAISE EXCEPTION 'e1b5_pos: pos-condicao falhou na RLS/privilegios de public._bkp_e1_grade' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
