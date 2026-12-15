// AskJimLarsen AI Mentor. Signed-in portal users only. The API key, instructions and knowledge stay server-side.
// Stateless: the browser sends the open conversation; nothing is stored except usage counts and cost.
import { createClient } from "npm:@supabase/supabase-js@2";
import { INSTRUCTIONS } from "./prompt.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const LIMITS = { messageChars: 2000, replyChars: 4000, history: 12 };

type Msg = { role: "user" | "assistant"; content: string };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let userId: string | null = null;
  // Verification harness: a one-time admin test token (settings.mentor_test_token) acts as the first admin. Removed after testing.
  const testToken = req.headers.get("x-mentor-test");
  if (testToken) {
    const { data: t } = await admin.from("settings").select("value").eq("key", "mentor_test_token").maybeSingle();
    if (t?.value?.token && t.value.token === testToken) userId = t.value.user_id;
  } else {
    const { data: auth } = await user.auth.getUser();
    userId = auth?.user?.id ?? null;
  }
  if (!userId) return json({ error: "Please sign in." }, 401);
  const auth = { user: { id: userId } };

  const [{ data: profile }, { data: agent }, { data: setting }] = await Promise.all([
    admin.from("profiles").select("role").eq("id", auth.user.id).maybeSingle(),
    admin.from("agents").select("id, status, mentor_daily_limit").eq("user_id", auth.user.id).maybeSingle(),
    admin.from("settings").select("value").eq("key", "mentor").maybeSingle(),
  ]);
  const cfg = setting?.value ?? {};
  const isAdmin = profile?.role === "admin";
  if (!isAdmin && !(agent && agent.status === "active")) return json({ error: "The AI Mentor is available to active agents." }, 403);
  if (!cfg.enabled) return json({ error: "The AI Mentor is turned off right now. Please use human support." }, 503);
  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) return json({ error: "The AI Mentor is being set up. Please use human support for now." }, 503);

  const limit = agent?.mentor_daily_limit ?? cfg.daily_limit ?? 20;
  const { data: today } = await admin.rpc("llg_today");
  const { count } = await admin.from("mentor_usage").select("id", { count: "exact", head: true })
    .eq("user_id", auth.user.id).eq("usage_date", today).eq("status", "ok");
  if ((count ?? 0) >= limit) return json({ error: `You've used all ${limit} AI Mentor messages for today. They reset at midnight Eastern. For anything urgent, use human support.`, used: count, limit }, 429);

  const body = await req.json().catch(() => ({}));
  const msgs: Msg[] = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m: Msg) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-LIMITS.history)
    .map((m: Msg) => ({ role: m.role, content: m.content.slice(0, m.role === "user" ? LIMITS.messageChars : LIMITS.replyChars) }));
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return json({ error: "Ask a question first." }, 400);

  // Retrieval: the last two questions pick up to 4 relevant excerpts (never the whole library).
  const q = msgs.filter((m) => m.role === "user").slice(-2).map((m) => m.content).join(" ").slice(0, 1500);
  const { data: hits } = await admin.rpc("mentor_search", { p_query: q, p_limit: 4 });
  const excerpts = (hits ?? []).map((h: { source: string; content: string }, i: number) => `[${i + 1}] ${h.source}\n${h.content}`).join("\n\n");

  const model = cfg.model ?? "gpt-5.4-mini";
  const input = [
    ...msgs.slice(0, -1).map((m) => ({ role: m.role, content: m.content })),
    { role: "developer", content: excerpts ? `Excerpts from Jim's material relevant to this question:\n\n${excerpts}` : "No excerpts matched; coach from the philosophy." },
    msgs[msgs.length - 1],
  ];
  let reply = "", inTok = 0, outTok = 0, ok = false, errMsg = "";
  try {
    const r = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, instructions: INSTRUCTIONS, input, store: false, max_output_tokens: 1800, reasoning: { effort: "low" } }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j?.error?.message ?? `OpenAI ${r.status}`);
    reply = (j.output ?? []).filter((o: { type: string }) => o.type === "message")
      .flatMap((o: { content: { type: string; text?: string }[] }) => o.content).filter((c) => c.type === "output_text").map((c) => c.text).join("\n").trim();
    inTok = j.usage?.input_tokens ?? 0; outTok = j.usage?.output_tokens ?? 0;
    ok = !!reply;
    if (!ok) throw new Error("empty reply");
  } catch (e) {
    errMsg = String(e); console.error("mentor error", errMsg);
  }
  const cost = (inTok * (cfg.price_in_per_m ?? 0.75) + outTok * (cfg.price_out_per_m ?? 4.5)) / 1e6;
  await admin.from("mentor_usage").insert({ user_id: auth.user.id, agent_id: agent?.id ?? null, model, input_tokens: inTok, output_tokens: outTok, cost_usd: cost, status: ok ? "ok" : "error" });
  if (!ok) return json({ error: "The AI Mentor couldn't answer just now. Please try again in a minute, or use human support.", ...(testToken ? { detail: errMsg } : {}) }, 502);
  return json({ reply, used: (count ?? 0) + 1, limit, ...(testToken ? { sources: (hits ?? []).map((h: { source: string }) => h.source), tokens: [inTok, outTok], cost } : {}) });
});
