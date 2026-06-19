'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';

export default function LoginPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const isMockMode = !supabaseUrl || 
                     supabaseUrl.includes('placeholder') || 
                     supabaseUrl.includes('your-supabase-project');

  useEffect(() => {
    if (!authLoading && user) {
      router.push('/chat');
    }
  }, [user, authLoading, router]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      if (isMockMode) {
        const mockUser = {
          id: `user-${Math.random().toString(36).substring(2, 9)}`,
          email,
          user_metadata: {
            name: name || email.split('@')[0],
          }
        };
        localStorage.setItem('uaitzap_mock_user', JSON.stringify(mockUser));
        window.dispatchEvent(new Event('mock-login'));
        router.push('/chat');
        return;
      }

      if (isSignUp) {
        // Sign up with Supabase Auth
        const { error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              name: name || email.split('@')[0],
            },
          },
        });

        if (signUpError) throw signUpError;
        setMessage('Cadastro realizado com sucesso! Verifique seu e-mail para confirmar a conta ou tente fazer o login.');
      } else {
        // Sign in with Supabase Auth
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (signInError) throw signInError;
        router.push('/chat');
      }
    } catch (err: any) {
      setError(err.message || 'Ocorreu um erro ao processar a requisição.');
    } finally {
      setLoading(false);
    }
  };

  if (authLoading || (user && !loading)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 font-sans text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50">
        <div className="text-center">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent mx-auto"></div>
          <p className="mt-4 text-sm font-medium text-zinc-500 dark:text-zinc-400">Carregando...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-50 font-sans text-zinc-900 p-4 dark:bg-zinc-950 dark:text-zinc-50">
      <div className="w-full max-w-md bg-white border border-zinc-200 rounded-lg p-6 dark:bg-zinc-900 dark:border-zinc-800">
        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-500">Uaitzap</h1>
          <p className="text-sm mt-1 text-zinc-500 dark:text-zinc-400">
            {isSignUp ? 'Crie sua conta para começar' : 'Faça login para entrar no chat'}
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-600 text-sm rounded-md dark:bg-red-950/30 dark:border-red-900 dark:text-red-400">
            {error}
          </div>
        )}

        {message && (
          <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 text-emerald-600 text-sm rounded-md dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-400">
            {message}
          </div>
        )}

        <form onSubmit={handleAuth} className="space-y-4">
          {isSignUp && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1 dark:text-zinc-400">
                Nome
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Seu nome completo"
                className="w-full border border-zinc-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-emerald-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                required
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1 dark:text-zinc-400">
              E-mail
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="seu-email@exemplo.com"
              className="w-full border border-zinc-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-emerald-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1 dark:text-zinc-400">
              Senha
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full border border-zinc-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-emerald-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              required
              minLength={6}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white rounded-md py-2 text-sm font-semibold transition-colors disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            {loading ? 'Aguarde...' : isSignUp ? 'Cadastrar' : 'Entrar'}
          </button>
        </form>

        <div className="mt-6 text-center border-t border-zinc-100 pt-4 dark:border-zinc-800">
          <button
            onClick={() => {
              setIsSignUp(!isSignUp);
              setError(null);
              setMessage(null);
            }}
            className="text-sm font-medium text-emerald-600 hover:text-emerald-700 hover:underline dark:text-emerald-400 dark:hover:text-emerald-300"
          >
            {isSignUp ? 'Já tem uma conta? Entrar' : 'Não tem conta? Cadastrar-se'}
          </button>
        </div>
      </div>
    </div>
  );
}
