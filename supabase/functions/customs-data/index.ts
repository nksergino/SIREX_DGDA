import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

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
