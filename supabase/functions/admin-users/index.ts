// Admin-only account management, so agents never depend on email delivery.
// Actions: create_login {agent_id} | create_admin {email, full_name} | reset_password {user_id} | set_role {user_id, role}
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

function tempPassword() {
  const words = ["Green", "Harbor", "Summit", "Anchor", "Beacon", "Cedar", "Falcon", "Meadow", "Pioneer", "Granite"];
  const b = crypto.getRandomValues(new Uint32Array(3));
  return `${words[b[0] % words.length]}-${words[b[1] % words.length]}-${1000 + (b[2] % 9000)}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: isAdmin } = await user.rpc("is_admin");
  if (isAdmin !== true) return json({ error: "admins only" }, 403);
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));

  if (body.action === "create_login") {
    const { data: agent } = await admin.from("agents").select("id, email, full_name, user_id").eq("id", body.agent_id).single();
    if (!agent) return json({ error: "agent not found" }, 404);
    if (agent.user_id) return json({ error: "agent already has a login" }, 400);
    const password = tempPassword();
    const { data, error } = await admin.auth.admin.createUser({ email: agent.email, password, email_confirm: true, app_metadata: { invited: "agent" }, user_metadata: { full_name: agent.full_name } });
    if (error) return json({ error: error.message }, 400);
    await admin.from("agents").update({ user_id: data.user.id }).eq("id", agent.id);
    await admin.from("profiles").update({ role: "agent" }).eq("id", data.user.id).eq("role", "none");
    return json({ email: agent.email, password });
  }
  if (body.action === "create_admin") {
    const email = String(body.email ?? "").trim().toLowerCase();
    if (!email.includes("@")) return json({ error: "valid email required" }, 400);
    const password = tempPassword();
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { invited: "admin" }, user_metadata: { full_name: body.full_name ?? null } });
    if (error) return json({ error: error.message }, 400);
    await admin.from("profiles").update({ role: "admin", full_name: body.full_name ?? null }).eq("id", data.user.id);
    return json({ email, password });
  }
  if (body.action === "reset_password") {
    const password = tempPassword();
    const { error } = await admin.auth.admin.updateUserById(body.user_id, { password });
    if (error) return json({ error: error.message }, 400);
    return json({ password });
  }
  if (body.action === "set_role") {
    if (!["admin", "agent", "none"].includes(body.role)) return json({ error: "bad role" }, 400);
    const { error } = await admin.from("profiles").update({ role: body.role }).eq("id", body.user_id);
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true });
  }
  return json({ error: "unknown action" }, 400);
});
