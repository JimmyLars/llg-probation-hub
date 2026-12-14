// Public client settings, read from Vercel environment variables at build time.
// The publishable key is designed to be public; data is protected by row level security and invite-only sign-up.
export default {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL ?? 'https://fyhclstxrxmzxsmbqjxh.supabase.co',
  supabaseKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_P-Fhny78K4_cnnh22_8V1A_Q2r4T50p',
}
