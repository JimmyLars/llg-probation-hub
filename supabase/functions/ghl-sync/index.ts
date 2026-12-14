// GHL integration boundary. App -> GHL, one way. See GH-001 contract.
// Live calls happen ONLY when env GHL_SYNC_ENABLED=true AND settings.ghl_sync_enabled = true
// AND secrets GHL_PRIVATE_TOKEN + GHL_LOCATION_ID exist (contract: /mnt/project-files/ghl/integration-contract.md).
// Otherwise every call is a dry run that returns the exact requests it would send.
import { createClient } from "npm:@supabase/supabase-js@2";

const GHL_BASE = "https://services.leadconnectorhq.com";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function ghl(path: string, method: string, token: string, body?: unknown) {
  const r = await fetch(GHL_BASE + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, Version: "2021-07-28", "Content-Type": "application/json", Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let data: unknown = text; try { data = JSON.parse(text); } catch { /* keep text */ }
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status}: ${text.slice(0, 300)}`);
  return data as any;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, service);

  // Caller must be an app admin (or the service role, for a scheduled reconcile).
  const auth = req.headers.get("Authorization") ?? "";
  const isService = auth === `Bearer ${service}`;
  if (!isService) {
    const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data } = await user.rpc("is_admin");
    if (data !== true) return json({ error: "admins only" }, 403);
  }

  const body = await req.json().catch(() => ({}));
  if (body.reconcile) await admin.rpc("ghl_reconcile_all");

  const { data: setting } = await admin.from("settings").select("value").eq("key", "ghl_sync_enabled").maybeSingle();
  const token = Deno.env.get("GHL_PRIVATE_TOKEN");
  const envEnabled = Deno.env.get("GHL_SYNC_ENABLED") === "true";
  const locationId = Deno.env.get("GHL_LOCATION_ID");
  const live = envEnabled && setting?.value === true && !!token && !!locationId && body.dry_run !== true;

  const { data: rows, error } = await admin
    .from("ghl_sync_queue").select("*, agents(id, full_name, email, phone, ghl_contact_id)")
    .eq("status", "pending").order("id").limit(200);
  if (error) return json({ error: error.message }, 500);

  const results = [];
  for (const row of rows ?? []) {
    const a = row.agents;
    const plan = [
      ...(a.ghl_contact_id ? [] : [{ method: "POST", path: "/contacts/upsert", body: { locationId: locationId ?? "<GHL_LOCATION_ID>", email: a.email, phone: a.phone ?? undefined, firstName: a.full_name.split(" ")[0], lastName: a.full_name.split(" ").slice(1).join(" ") } }]),
      { method: "POST", path: `/contacts/${a.ghl_contact_id ?? "{contactId}"}/tags`, body: { tags: row.add_tags } },
      { method: "DELETE", path: `/contacts/${a.ghl_contact_id ?? "{contactId}"}/tags`, body: { tags: row.remove_tags } },
    ];
    if (!live) { results.push({ id: row.id, agent: a.full_name, mode: "dry_run", plan }); continue; }
    try {
      let contactId = a.ghl_contact_id;
      if (!contactId) {
        const up = await ghl("/contacts/upsert", "POST", token!, plan[0].body);
        contactId = up?.contact?.id;
        if (!contactId) throw new Error("upsert returned no contact id");
        await admin.from("agents").update({ ghl_contact_id: contactId }).eq("id", a.id);
      }
      const added = row.add_tags.length ? await ghl(`/contacts/${contactId}/tags`, "POST", token!, { tags: row.add_tags }) : null;
      const removed = row.remove_tags.length ? await ghl(`/contacts/${contactId}/tags`, "DELETE", token!, { tags: row.remove_tags }) : null;
      await admin.from("agents").update({ last_synced_at: new Date().toISOString(), last_sync_error: null }).eq("id", a.id);
      await admin.from("ghl_sync_queue").update({ status: "sent", processed_at: new Date().toISOString(), attempts: row.attempts + 1, response: { added, removed }, last_error: null }).eq("id", row.id);
      results.push({ id: row.id, agent: a.full_name, mode: "live", ok: true });
    } catch (e) {
      // stays retryable: failed rows are re-queued by the next reconcile
      await admin.from("agents").update({ last_sync_error: String(e) }).eq("id", a.id);
      await admin.from("ghl_sync_queue").update({ status: "failed", attempts: row.attempts + 1, last_error: String(e) }).eq("id", row.id);
      results.push({ id: row.id, agent: a.full_name, mode: "live", ok: false, error: String(e) });
    }
  }
  return json({ live, env_enabled: envEnabled, sync_enabled_setting: setting?.value === true, secrets_present: !!token && !!locationId, processed: results.length, results });
});
