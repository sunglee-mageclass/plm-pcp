-- Inverso da 20261231650000_auditoria_leitura (Auditoria global, Task 4): apaga as 17 funcoes de leitura. A extensao pg_trgm FICA (o indice da 660000 depende dela; o inverso dos
-- indices e o _down_drop da 660000, que sai ANTES deste). Guarda: cada funcao ou nao existe ou esta no texto DEPOIS (md5); texto desconhecido = P0001 `audg650_down_texto`, NADA muda.
-- Volta LIFO: SITE -> 20261231660000_down_drop (se foi aplicada) -> ESTE. Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._auditoria_area(text)', '8ee7861b2df3a8b3aeadf4355534a1ea', '_auditoria_area'),
      ('public._auditoria_campo_sensivel(text,text)', 'f354464a997b3d61a91b4ad4b52d4449', '_auditoria_campo_sensivel'),
      ('public._auditoria_sem_valor(text)', '098a59667acf8fedaa82908f99e1f161', '_auditoria_sem_valor'),
      ('public._auditoria_dados_mascarados(text,jsonb,integer)', '1b6c20791b51ec77ca9e88414dc88177', '_auditoria_dados_mascarados'),
      ('public._auditoria_rotulo_ef(text,text)', '1b7467e4f96ba1ab45b4db1f10dff00d', '_auditoria_rotulo_ef'),
      ('public._auditoria_descricao_segura(text,text,text,text)', '0f9a0dd8f9d97a4a864678f2b43d8163', '_auditoria_descricao_segura'),
      ('public._auditoria_origem_ef(text,uuid)', '82c514c73786cc117e91f0d64434e027', '_auditoria_origem_ef'),
      ('public._auditoria_pessoa_nome(uuid,text,text,text,text)', 'b17a9580cfcf02b8d059a731287f92bb', '_auditoria_pessoa_nome'),
      ('public._auditoria_chave(uuid,timestamp with time zone,uuid,text,uuid)', '866f573c94fe1fc939d60366fc0ccd9e', '_auditoria_chave'),
      ('public._auditoria_verbo_ef(text,text,text,jsonb)', '8ad42d761e8daf02791b8a3bf6d21506', '_auditoria_verbo_ef'),
      ('public._auditoria_verbo_grupo(text[])', '0831cf92981523ef65af49c43e82c4e7', '_auditoria_verbo_grupo'),
      ('public._auditoria_where(jsonb,boolean,uuid,boolean)', '1a6b4214ab7975150ad54f55bcf7112e', '_auditoria_where'),
      ('public._auditoria_sql_chaves(text,timestamp with time zone,timestamp with time zone,timestamp with time zone,text,integer)', 'dd18aed86c4ea3ef86645d3a19228e9a', '_auditoria_sql_chaves'),
      ('public._auditoria_sql_linhas(text,text[],timestamp with time zone,timestamp with time zone,boolean,integer)', '7307e976065fab5f53a30136e3148160', '_auditoria_sql_linhas'),
      ('public.auditoria_listar(jsonb,jsonb,integer)', 'b9505e5919b560d1fd48b3ce00a04fc7', 'auditoria_listar'),
      ('public.auditoria_pessoas(uuid)', '9684d2518098168ee24ec61eafa6c875', 'auditoria_pessoas'),
      ('public.auditoria_falhas_listar(integer,uuid)', 'ab5c2139c88b80e1aee8c7a599f2a03d', 'auditoria_falhas_listar')
    ) AS x(sig, depois, nome) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v <> r.depois THEN
        RAISE EXCEPTION 'audg650_down_texto: % esta com texto desconhecido (md5 %) - nada foi mudado', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

DROP FUNCTION IF EXISTS public.auditoria_falhas_listar(integer,uuid);
DROP FUNCTION IF EXISTS public.auditoria_pessoas(uuid);
DROP FUNCTION IF EXISTS public.auditoria_listar(jsonb,jsonb,integer);
DROP FUNCTION IF EXISTS public._auditoria_sql_linhas(text,text[],timestamp with time zone,timestamp with time zone,boolean,integer);
DROP FUNCTION IF EXISTS public._auditoria_sql_chaves(text,timestamp with time zone,timestamp with time zone,timestamp with time zone,text,integer);
DROP FUNCTION IF EXISTS public._auditoria_where(jsonb,boolean,uuid,boolean);
DROP FUNCTION IF EXISTS public._auditoria_verbo_grupo(text[]);
DROP FUNCTION IF EXISTS public._auditoria_verbo_ef(text,text,text,jsonb);
DROP FUNCTION IF EXISTS public._auditoria_chave(uuid,timestamp with time zone,uuid,text,uuid);
DROP FUNCTION IF EXISTS public._auditoria_pessoa_nome(uuid,text,text,text,text);
DROP FUNCTION IF EXISTS public._auditoria_origem_ef(text,uuid);
DROP FUNCTION IF EXISTS public._auditoria_descricao_segura(text,text,text,text);
DROP FUNCTION IF EXISTS public._auditoria_rotulo_ef(text,text);
DROP FUNCTION IF EXISTS public._auditoria_dados_mascarados(text,jsonb,integer);
DROP FUNCTION IF EXISTS public._auditoria_sem_valor(text);
DROP FUNCTION IF EXISTS public._auditoria_campo_sensivel(text,text);
DROP FUNCTION IF EXISTS public._auditoria_area(text);

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('_auditoria_area', '_auditoria_campo_sensivel', '_auditoria_sem_valor', '_auditoria_dados_mascarados', '_auditoria_rotulo_ef', '_auditoria_descricao_segura', '_auditoria_origem_ef', '_auditoria_pessoa_nome', '_auditoria_chave', '_auditoria_verbo_ef', '_auditoria_verbo_grupo', '_auditoria_where', '_auditoria_sql_chaves', '_auditoria_sql_linhas', 'auditoria_listar', 'auditoria_pessoas', 'auditoria_falhas_listar')) THEN
    RAISE EXCEPTION 'audg650_down_pos: sobrou funcao da 650000' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
