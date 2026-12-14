import { createClient } from "npm:@supabase/supabase-js@2";
import postgres from "npm:postgres@3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS public.sirex_customs_dcl_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_line integer NOT NULL CHECK(source_line>0),
  record_date date NOT NULL,
  office_code text NOT NULL,
  office_name text,
  nif text,
  importer_name text,
  reference text NOT NULL,
  code_add text,
  hs_code text,
  description text,
  amount numeric(18,2),
  currency text,
  source_key text NOT NULL UNIQUE,
  extra jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.sirex_customs_recettes_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_line integer NOT NULL CHECK(source_line>0),
  record_date date NOT NULL,
  office_code text NOT NULL,
  office_name text,
  nif text,
  importer_name text,
  reference text NOT NULL,
  code_add text,
  hs_code text,
  description text,
  amount numeric(18,2),
  currency text,
  source_key text NOT NULL UNIQUE,
  extra jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.sirex_customs_prise_en_charge_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_line integer NOT NULL CHECK(source_line>0),
  record_date date NOT NULL,
  office_code text NOT NULL,
  office_name text,
  nif text,
  importer_name text,
  reference text NOT NULL,
  code_add text,
  hs_code text,
  description text,
  amount numeric(18,2),
  currency text,
  source_key text NOT NULL UNIQUE,
  extra jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.sirex_customs_accises_locales_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_line integer NOT NULL CHECK(source_line>0),
  record_date date NOT NULL,
  office_code text NOT NULL,
  office_name text,
  nif text,
  importer_name text,
  reference text NOT NULL,
  code_add text,
  hs_code text,
  description text,
  amount numeric(18,2),
  currency text,
  source_key text NOT NULL UNIQUE,
  extra jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.sirex_customs_imports (
  id uuid PRIMARY KEY,
  data_type text NOT NULL CHECK(data_type IN ('dcl','recettes','prise_en_charge','accises_locales')),
  file_name text NOT NULL CHECK(length(btrim(file_name)) BETWEEN 1 AND 240),
  source_sha256 text NOT NULL CHECK(source_sha256 ~ '^[a-f0-9]{64}$'),
  rows_read integer NOT NULL DEFAULT 0,
  rows_added integer NOT NULL DEFAULT 0,
  rows_duplicate integer NOT NULL DEFAULT 0,
  rows_rejected integer NOT NULL DEFAULT 0,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION public.sirex_is_super_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(SELECT 1 FROM public.sirex_members m WHERE m.user_id = auth.uid() AND m.active AND m.role = 'super_admin');
$$;

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['sirex_customs_dcl_rows','sirex_customs_recettes_rows','sirex_customs_prise_en_charge_rows','sirex_customs_accises_locales_rows','sirex_customs_imports'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM anon',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO authenticated',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO service_role',t);
  EXECUTE format('DROP POLICY IF EXISTS customs_super_admin_read ON public.%I',t);
  EXECUTE format('DROP POLICY IF EXISTS customs_rows_select ON public.%I',t);
  EXECUTE format('DROP POLICY IF EXISTS customs_rows_insert ON public.%I',t);
  EXECUTE format('DROP POLICY IF EXISTS customs_rows_update ON public.%I',t);
  EXECUTE format('DROP POLICY IF EXISTS customs_rows_delete ON public.%I',t);
  EXECUTE format('DROP POLICY IF EXISTS customs_imports_select ON public.%I',t);
  EXECUTE format('DROP POLICY IF EXISTS customs_imports_insert ON public.%I',t);
  EXECUTE format('DROP POLICY IF EXISTS customs_imports_update ON public.%I',t);
  EXECUTE format('DROP POLICY IF EXISTS customs_imports_delete ON public.%I',t);
 END LOOP;
END $$;

GRANT USAGE ON SCHEMA public TO authenticated;

CREATE POLICY "customs_imports_select" ON public.sirex_customs_imports FOR SELECT TO authenticated
  USING (public.sirex_is_super_admin());
CREATE POLICY "customs_imports_insert" ON public.sirex_customs_imports FOR INSERT TO authenticated
  WITH CHECK (public.sirex_is_super_admin());
CREATE POLICY "customs_imports_update" ON public.sirex_customs_imports FOR UPDATE TO authenticated
  USING (public.sirex_is_super_admin()) WITH CHECK (public.sirex_is_super_admin());
CREATE POLICY "customs_imports_delete" ON public.sirex_customs_imports FOR DELETE TO authenticated
  USING (public.sirex_is_super_admin());

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['sirex_customs_dcl_rows','sirex_customs_recettes_rows','sirex_customs_prise_en_charge_rows','sirex_customs_accises_locales_rows'] LOOP
  EXECUTE format('CREATE POLICY "customs_rows_select" ON public.%I FOR SELECT TO authenticated USING (
    public.sirex_is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.sirex_customs_offices co
      WHERE co.code = %I.office_code
        AND co.province = (SELECT mem.province FROM public.sirex_members mem WHERE mem.user_id = auth.uid() AND mem.active LIMIT 1)
    ))', t, t);
  EXECUTE format('CREATE POLICY "customs_rows_insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.sirex_is_super_admin())', t);
  EXECUTE format('CREATE POLICY "customs_rows_update" ON public.%I FOR UPDATE TO authenticated USING (public.sirex_is_super_admin()) WITH CHECK (public.sirex_is_super_admin())', t);
  EXECUTE format('CREATE POLICY "customs_rows_delete" ON public.%I FOR DELETE TO authenticated USING (public.sirex_is_super_admin())', t);
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.sirex_import_customs_data(p_type text,p_batch_id uuid,p_source_name text,p_source_sha256 text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 v_table text; v_read integer:=0; v_added integer:=0; v_dup integer:=0; v_rejected integer:=0;
 v_errors jsonb:='[]'::jsonb; r jsonb; v_key text; v_date date; v_amount numeric; v_msg text;
 v_office text; v_reference text;
BEGIN
 IF NOT public.sirex_is_super_admin() THEN RAISE EXCEPTION 'Module réservé au super-administrateur.'; END IF;
 IF p_type NOT IN ('dcl','recettes','prise_en_charge','accises_locales') THEN RAISE EXCEPTION 'Type d''import inconnu.'; END IF;
 IF p_batch_id IS NULL OR p_source_sha256 IS NULL OR p_source_sha256 !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Informations du fichier source manquantes.'; END IF;
 IF jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 20000 THEN RAISE EXCEPTION 'Le fichier doit contenir entre 1 et 20 000 lignes.'; END IF;
 v_table:='sirex_customs_'||p_type||'_rows';
 PERFORM pg_advisory_xact_lock(hashtext(p_batch_id::text||p_type));
 IF EXISTS(SELECT 1 FROM public.sirex_customs_imports WHERE id=p_batch_id) THEN
   RETURN jsonb_build_object('batch_id',p_batch_id,'already_imported',true,
     'rows_read',(SELECT rows_read FROM public.sirex_customs_imports WHERE id=p_batch_id),
     'rows_added',(SELECT rows_added FROM public.sirex_customs_imports WHERE id=p_batch_id),
     'rows_duplicate',(SELECT rows_duplicate FROM public.sirex_customs_imports WHERE id=p_batch_id),
     'rows_rejected',(SELECT rows_rejected FROM public.sirex_customs_imports WHERE id=p_batch_id),
     'errors','[]'::jsonb);
 END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
   v_read:=v_read+1; v_msg:=NULL; v_amount:=NULL;
   v_date:=(r->>'record_date')::date;
   v_office:=btrim(coalesce(r->>'office_code',''));
   v_reference:=btrim(coalesce(r->>'reference',''));
   IF v_date IS NULL THEN v_msg:='Date invalide ou manquante.';
   ELSIF v_reference='' THEN v_msg:='Numéro principal manquant (déclaration, quittance ou référence).';
   ELSIF v_office='' THEN v_msg:='Code bureau manquant.';
   ELSE
     v_amount:=nullif(btrim(coalesce(r->>'amount','')),'')::numeric;
     IF v_amount IS NULL OR v_amount<0 THEN v_msg:='Montant invalide.'; END IF;
   END IF;
   IF v_msg IS NOT NULL THEN
     v_rejected:=v_rejected+1;
     IF jsonb_array_length(v_errors)<50 THEN v_errors:=v_errors||jsonb_build_array(jsonb_build_object('line',v_read,'message',v_msg)); END IF;
     CONTINUE;
   END IF;
   v_key:=CASE p_type
     WHEN 'dcl' THEN concat_ws('|',v_reference,btrim(coalesce(r->>'nif','')),btrim(coalesce(r->>'code_add','')),btrim(coalesce(r->>'hs_code','')))
     WHEN 'recettes' THEN v_reference||'|'||btrim(coalesce(r->>'tax_type',''))
     WHEN 'prise_en_charge' THEN v_reference
     ELSE v_reference||'|'||btrim(coalesce(r->>'hs_code',''))||'|'||v_date::text END;
   EXECUTE format('SELECT 1 FROM public.%I WHERE source_key=$1',v_table) INTO v_office USING v_key;
   IF FOUND THEN v_dup:=v_dup+1; ELSE
     EXECUTE format('INSERT INTO public.%I(source_line,record_date,office_code,office_name,nif,importer_name,reference,code_add,hs_code,description,amount,currency,source_key,extra) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',v_table)
     USING v_read,v_date,v_office,btrim(coalesce(r->>'office_name','')),nullif(btrim(coalesce(r->>'nif','')),''),nullif(btrim(coalesce(r->>'importer_name','')),''),v_reference,nullif(btrim(coalesce(r->>'code_add','')),''),nullif(btrim(coalesce(r->>'hs_code','')),''),nullif(btrim(coalesce(r->>'description','')),''),v_amount,nullif(btrim(coalesce(r->>'currency','')),''),v_key,coalesce(r->'extra','{}'::jsonb);
     v_added:=v_added+1;
   END IF;
 END LOOP;
 INSERT INTO public.sirex_customs_imports(id,data_type,file_name,source_sha256,rows_read,rows_added,rows_duplicate,rows_rejected)
 VALUES(p_batch_id,p_type,btrim(p_source_name),p_source_sha256,v_read,v_added,v_dup,v_rejected);
 RETURN jsonb_build_object('batch_id',p_batch_id,'already_imported',false,'rows_read',v_read,'rows_added',v_added,'rows_duplicate',v_dup,'rows_rejected',v_rejected,'errors',v_errors);
END $$;
REVOKE ALL ON FUNCTION public.sirex_import_customs_data(text,uuid,text,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.sirex_import_customs_data(text,uuid,text,text,jsonb) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.sirex_customs_import_history()
RETURNS TABLE(id uuid,data_type text,file_name text,rows_read integer,rows_added integer,rows_duplicate integer,rows_rejected integer,agent text,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT i.id,i.data_type,i.file_name,i.rows_read,i.rows_added,i.rows_duplicate,i.rows_rejected,
 coalesce((SELECT m.full_name FROM public.sirex_members m WHERE m.user_id=i.created_by),'—'),i.created_at
 FROM public.sirex_customs_imports i
 WHERE public.sirex_is_super_admin()
 ORDER BY i.created_at DESC,i.id LIMIT 50;
$$;
REVOKE ALL ON FUNCTION public.sirex_customs_import_history() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.sirex_customs_import_history() TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.sirex_customs_overview(
 p_from date DEFAULT NULL,p_to date DEFAULT NULL,p_type text DEFAULT NULL,
 p_office text DEFAULT NULL,p_nif text DEFAULT NULL,p_importer text DEFAULT NULL,
 p_code_add text DEFAULT NULL,p_hs_code text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF NOT public.sirex_is_super_admin() THEN RAISE EXCEPTION 'Module réservé au super-administrateur.'; END IF;
 WITH scoped AS (
   SELECT 'dcl'::text AS data_type,record_date,office_code,office_name,nif,importer_name,reference,code_add,hs_code,amount,currency FROM public.sirex_customs_dcl_rows
   UNION ALL SELECT 'recettes',record_date,office_code,office_name,nif,importer_name,reference,code_add,hs_code,amount,currency FROM public.sirex_customs_recettes_rows
   UNION ALL SELECT 'prise_en_charge',record_date,office_code,office_name,nif,importer_name,reference,code_add,hs_code,amount,currency FROM public.sirex_customs_prise_en_charge_rows
   UNION ALL SELECT 'accises_locales',record_date,office_code,office_name,nif,importer_name,reference,code_add,hs_code,amount,currency FROM public.sirex_customs_accises_locales_rows
 ), filtered AS (
   SELECT * FROM scoped
   WHERE (p_from IS NULL OR record_date>=p_from)
   AND (p_to IS NULL OR record_date<=p_to)
   AND (p_type IS NULL OR p_type='tous' OR data_type=p_type)
   AND (p_office IS NULL OR btrim(p_office)='' OR office_code ILIKE '%'||btrim(p_office)||'%')
   AND (p_nif IS NULL OR btrim(p_nif)='' OR nif ILIKE '%'||btrim(p_nif)||'%')
   AND (p_importer IS NULL OR btrim(p_importer)='' OR importer_name ILIKE '%'||btrim(p_importer)||'%')
   AND (p_code_add IS NULL OR btrim(p_code_add)='' OR code_add ILIKE '%'||btrim(p_code_add)||'%')
   AND (p_hs_code IS NULL OR btrim(p_hs_code)='' OR hs_code ILIKE '%'||btrim(p_hs_code)||'%')
 )
 SELECT jsonb_build_object(
   'kpis',jsonb_build_object('rows',count(*),'total',coalesce(sum(amount),0),'declarations',count(DISTINCT reference)),
   'by_type',(SELECT coalesce(jsonb_agg(jsonb_build_object('data_type',data_type,'rows',rows,'total',total) ORDER BY data_type),'[]'::jsonb) FROM (SELECT data_type,count(*) rows,coalesce(sum(amount),0) total FROM filtered GROUP BY data_type) x),
   'by_office',(SELECT coalesce(jsonb_agg(jsonb_build_object('office_code',office_code,'office_name',office_name,'rows',rows,'total',total) ORDER BY rows DESC),'[]'::jsonb) FROM (SELECT office_code,max(office_name) office_name,count(*) rows,coalesce(sum(amount),0) total FROM filtered GROUP BY office_code) x),
   'by_importer',(SELECT coalesce(jsonb_agg(jsonb_build_object('nif',nif,'importer_name',importer_name,'rows',rows,'total',total) ORDER BY total DESC),'[]'::jsonb) FROM (SELECT nif,max(importer_name) importer_name,count(*) rows,coalesce(sum(amount),0) total FROM filtered GROUP BY nif) x),
   'by_code_add',(SELECT coalesce(jsonb_agg(jsonb_build_object('code_add',code_add,'rows',rows,'total',total) ORDER BY rows DESC),'[]'::jsonb) FROM (SELECT code_add,count(*) rows,coalesce(sum(amount),0) total FROM filtered WHERE code_add IS NOT NULL GROUP BY code_add) x),
   'by_hs',(SELECT coalesce(jsonb_agg(jsonb_build_object('hs_code',hs_code,'rows',rows,'total',total) ORDER BY rows DESC),'[]'::jsonb) FROM (SELECT hs_code,count(*) rows,coalesce(sum(amount),0) total FROM filtered WHERE hs_code IS NOT NULL GROUP BY hs_code) x),
   'by_period',(SELECT coalesce(jsonb_agg(jsonb_build_object('period',period,'rows',rows,'total',total) ORDER BY period),'[]'::jsonb) FROM (SELECT date_trunc('month',record_date)::date period,count(*) rows,coalesce(sum(amount),0) total FROM filtered GROUP BY 1) x)
 ) INTO result FROM filtered;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.sirex_customs_overview(date,date,text,text,text,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.sirex_customs_overview(date,date,text,text,text,text,text,text) TO authenticated,service_role;

REVOKE ALL ON FUNCTION public.sirex_is_super_admin() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.sirex_is_super_admin() TO authenticated,service_role;

NOTIFY pgrst, 'reload schema';
`;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData?.user) {
      return new Response(JSON.stringify({ error: "Session invalide." }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const { data: member, error: memberError } = await supabase
      .from("sirex_members")
      .select("role, active")
      .eq("user_id", userData.user.id)
      .maybeSingle();
    if (memberError || !member?.active || member.role !== "super_admin") {
      return new Response(JSON.stringify({ error: "Module réservé au super-administrateur." }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const body = await req.json().catch(() => null);
    const action = body?.action;

    if (action === "bootstrap") {
      const dbUrl = Deno.env.get("SUPABASE_DB_URL") ?? "";
      if (!dbUrl) return new Response(JSON.stringify({ error: "Connexion base indisponible." }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const sql = postgres(dbUrl, { prepare: false, max: 1, timeout: 60 });
      try {
        await sql.unsafe(BOOTSTRAP_SQL);
        const check = await sql`
          SELECT table_name FROM information_schema.tables
          WHERE table_schema='public' AND table_name LIKE 'sirex_customs%' ORDER BY 1`;
        await sql.end();
        return new Response(JSON.stringify({ ok: true, tables: check.map(r => r.table_name) }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      } catch (dbError) {
        try { await sql.end(); } catch { /* ignore */ }
        return new Response(JSON.stringify({ error: dbError instanceof Error ? dbError.message : "Erreur base." }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    if (action === "import") {
      const { p_type, p_batch_id, p_source_name, p_source_sha256, p_rows } = body;
      const { data, error } = await admin.rpc("sirex_import_customs_data", {
        p_type, p_batch_id, p_source_name, p_source_sha256, p_rows,
      });
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify(data), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "history") {
      const { data, error } = await admin.rpc("sirex_customs_import_history");
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify(data), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "overview") {
      const { data, error } = await admin.rpc("sirex_customs_overview", {
        p_from: body.p_from ?? null,
        p_to: body.p_to ?? null,
        p_type: body.p_type ?? null,
        p_office: body.p_office ?? null,
        p_nif: body.p_nif ?? null,
        p_importer: body.p_importer ?? null,
        p_code_add: body.p_code_add ?? null,
        p_hs_code: body.p_hs_code ?? null,
      });
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify(data), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    return new Response(JSON.stringify({ error: "Action inconnue." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : "Erreur interne." }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
