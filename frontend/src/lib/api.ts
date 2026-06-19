import { supabase } from './supabase';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

async function getHeaders(): Promise<HeadersInit> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const isMockMode = !supabaseUrl || 
                     supabaseUrl.includes('placeholder') || 
                     supabaseUrl.includes('your-supabase-project');

  let token: string | undefined;

  if (isMockMode) {
    if (typeof window !== 'undefined') {
      const localUserStr = localStorage.getItem('uaitzap_mock_user');
      if (localUserStr) {
        try {
          const u = JSON.parse(localUserStr);
          token = `mock-user:${u.id}:${u.email}:${u.user_metadata?.name || ''}`;
        } catch (e) {
          console.error('Failed to parse mock user:', e);
        }
      }
    }
  } else {
    const { data: { session } } = await supabase.auth.getSession();
    token = session?.access_token;
  }

  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export async function apiFetch<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers = await getHeaders();
  
  const res = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers: {
      ...headers,
      ...options.headers,
    },
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `Request failed with status ${res.status}`);
  }

  return res.json() as Promise<T>;
}
