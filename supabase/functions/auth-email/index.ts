// Supabase "Send Email" Auth Hook: Supabase creates and verifies every sign-in code; GHL only delivers the email.
// Privacy: agents get a 6-digit code and a plain link to the portal login page. The login token itself is never
// put in a link, so GHL click tracking can't rewrite or pre-open it, and nothing is written to contact fields.
// Codes are single use and expire (Supabase OTP expiry). Nothing here logs the code.
import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";

const SITE = "https://llg-probation-hub.vercel.app";
const GHL = "https://services.leadconnectorhq.com";

type HookPayload = {
  user: { id: string; email: string };
  email_data: { token: string; token_hash: string; redirect_to: string; email_action_type: string; site_url: string };
};

const fail = (status: number, message: string) =>
  new Response(JSON.stringify({ error: { http_code: status, message } }), { status, headers: { "Content-Type": "application/json" } });

function emailHtml(heading: string, lead: string, code: string, note: string) {
  return `<!doctype html><html><body style="margin:0;background:#f6f6f4;font-family:Inter,Arial,sans-serif;color:#0a0a0a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border-radius:14px;overflow:hidden">
<tr><td style="background:#000;padding:20px 28px;border-bottom:4px solid #FFDD58;color:#fff;font-weight:800;letter-spacing:.04em">LARSEN LIFE GROUP</td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 10px;font-size:22px">${heading}</h1>
<p style="margin:0 0 18px;color:#3d3d3d;line-height:1.5">${lead}</p>
<div style="font-size:34px;font-weight:800;letter-spacing:.3em;background:#fff8da;border:1px solid #f3e3a0;border-radius:10px;padding:14px;text-align:center">${code}</div>
<p style="margin:18px 0 0;color:#6e6e6e;font-size:13px;line-height:1.5">${note}</p>
</td></tr></table>
<p style="color:#9a9a9a;font-size:12px">100 Days to Success · ${SITE.replace("https://", "")}</p>
</td></tr></table></body></html>`;
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("SEND_EMAIL_HOOK_SECRET");
  const token = Deno.env.get("GHL_PRIVATE_TOKEN");
  const locationId = Deno.env.get("GHL_LOCATION_ID");
  const from = Deno.env.get("GHL_AUTH_EMAIL_FROM");   // a sending address already verified in GHL
  if (!secret || !token || !locationId) return fail(500, "Sign-in email is not configured yet. Ask your administrator for a sign-in link.");

  let payload: HookPayload;
  try {
    const body = await req.text();
    payload = new Webhook(secret.replace("v1,whsec_", "")).verify(body, Object.fromEntries(req.headers)) as HookPayload;
  } catch {
    return fail(401, "invalid hook signature");
  }
  const { user, email_data: d } = payload;
  const email = user.email.toLowerCase();
  const kind = d.email_action_type;

  let subject: string, html: string;
  if (kind === "magiclink" || kind === "email" || kind === "signup" || kind === "invite") {
    subject = "Your 100 Days to Success sign-in code";
    html = emailHtml("Your sign-in code", `Enter this code on the sign-in page at <b>${SITE.replace("https://", "")}</b>. It works once and expires in one hour.`, d.token,
      "Didn't ask to sign in? You can ignore this email. Never share this code with anyone.");
  } else if (kind === "recovery") {
    subject = "Reset your administrator password";
    html = emailHtml("Password reset code", "Enter this code on the administrator password reset screen. It works once and expires in one hour.", d.token,
      "Didn't request a reset? Ignore this email; your password stays the same.");
  } else {
    subject = "Your 100 Days to Success verification code";
    html = emailHtml("Verification code", "Use this code to confirm the change to your account.", d.token, "Didn't request this? Contact your LLG administrator.");
  }

  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" };
  // Find the existing GHL contact for this email (never created or edited here).
  const look = await fetch(`${GHL}/contacts/search/duplicate?locationId=${encodeURIComponent(locationId)}&email=${encodeURIComponent(email)}`,
    { headers: { ...headers, Version: "2021-07-28" } });
  const found = look.ok ? await look.json() : null;
  const contactId = found?.contact?.id;
  if (!contactId) {
    console.error("auth-email: no GHL contact for this address", look.status);
    return fail(400, "We couldn't email your sign-in code. Ask your LLG administrator for a sign-in link.");
  }
  const send = await fetch(`${GHL}/conversations/messages`, {
    method: "POST",
    headers: { ...headers, Version: "2021-04-15" },
    body: JSON.stringify({ type: "Email", contactId, subject, html, emailTo: email, ...(from ? { emailFrom: from } : {}) }),
  });
  if (!send.ok) {
    console.error("auth-email: GHL send failed", send.status);
    return fail(502, "We couldn't email your sign-in code right now. Try again in a minute, or ask your administrator for a sign-in link.");
  }
  return new Response(JSON.stringify({}), { status: 200, headers: { "Content-Type": "application/json" } });
});
