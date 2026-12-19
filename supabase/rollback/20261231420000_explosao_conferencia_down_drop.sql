-- DROP opcional dos 3 helpers da 20261231420000_explosao_conferencia: _explosao_semente_vazia(), _explosao_exige_conferencia(uuid), _explosao_foto(uuid).
-- Rode SO depois do _down (20261231420000_explosao_conferencia_down.sql: as 4 funcoes ja no texto de antes) e com a 430000 (que chama a chave e a foto) JA desfeita. Nao apaga dado (so funcoes sem uso).
-- Exige confirmacao: psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_explosao_conferencia='sim'" -f <este arquivo> (SET de SESSAO, nao SET LOCAL: este arquivo tem o proprio BEGIN). Recusa (P0001) enquanto alguma OUTRA funcao de public citar um dos 3 nomes (comentario incluido).
-- So catalogo, qualquer hora. Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
  n text;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_explosao_conferencia', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'lossg420_down_drop: confirme com um SET de SESSAO (nao SET LOCAL): psql -c "SET app.confirmo_apagar_explosao_conferencia=''sim''" -f <este arquivo> (APAGA os 3 helpers da Explosao)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_explosao_aviamento_separar_core(uuid,jsonb)', '8a80a182942dc55f5bdf46de7aa759a0'),
      ('public._salvar_explosao_etiqueta_enviar_core(uuid,jsonb)', '3eae6b9b7ef286e1eef9956895b1dd25'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'c64e79a7bb2fb8aafcf7e297fafa4940'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', '599d3e6fee1c6876aefdbec6777fbc4b')
    ) AS t(sig, antes)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'lossg420_down_drop: rode o _down antes (% ainda nao esta no texto de antes; md5 %)', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname NOT IN ('_explosao_semente_vazia', '_explosao_exige_conferencia', '_explosao_foto')
     AND p.prosrc ~ '_explosao_(semente_vazia|exige_conferencia|foto)';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'lossg420_down_drop: funcoes ainda citam um dos helpers (%) - desfaca a 430000 antes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public._explosao_semente_vazia();
DROP FUNCTION IF EXISTS public._explosao_exige_conferencia(uuid);
DROP FUNCTION IF EXISTS public._explosao_foto(uuid);

NOTIFY pgrst, 'reload schema';

COMMIT;
