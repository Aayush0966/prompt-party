/** @type {import('next').NextConfig} */
const nextConfig = {
  // The browser only sees NEXT_PUBLIC_* variables, so the plain names from
  // .env are mapped across here. The anon key is designed to be public.
  env: {
    NEXT_PUBLIC_SUPABASE_URL:
      process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    NEXT_PUBLIC_SUPABASE_ANON_KEY:
      process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
  },
};

export default nextConfig;
