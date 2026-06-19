import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn('WARNING: NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY is not defined in environment variables.');
}

const isMockMode = !supabaseUrl || 
                   supabaseUrl.includes('placeholder') || 
                   supabaseUrl.includes('your-supabase-project') || 
                   supabaseUrl.includes('[') ||
                   supabaseUrl.includes(']');

export const supabase = createClient(
  isMockMode ? 'https://placeholder.supabase.co' : supabaseUrl,
  isMockMode ? 'placeholder' : supabaseAnonKey
);
