'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { User } from '@supabase/supabase-js';

export function useAuth() {
  const [user, setUser] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const isMockMode = !supabaseUrl || 
                     supabaseUrl.includes('placeholder') || 
                     supabaseUrl.includes('your-supabase-project');

  useEffect(() => {
    if (isMockMode) {
      if (typeof window !== 'undefined') {
        const localUserStr = localStorage.getItem('uaitzap_mock_user');
        if (localUserStr) {
          try {
            setUser(JSON.parse(localUserStr));
          } catch (e) {
            setUser(null);
          }
        }
      }
      setLoading(false);
      
      // Setup a window listener to update session if localStorage changes (for login redirection)
      const handleStorageChange = () => {
        const localUserStr = localStorage.getItem('uaitzap_mock_user');
        if (localUserStr) {
          try {
            setUser(JSON.parse(localUserStr));
          } catch (e) {
            setUser(null);
          }
        } else {
          setUser(null);
        }
      };
      window.addEventListener('storage', handleStorageChange);
      // Custom event helper for login pages running in same tab
      window.addEventListener('mock-login', handleStorageChange);
      return () => {
        window.removeEventListener('storage', handleStorageChange);
        window.removeEventListener('mock-login', handleStorageChange);
      };
    }

    // Get initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });

    // Listen to changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [isMockMode]);

  const signOut = async () => {
    setLoading(true);
    if (isMockMode) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('uaitzap_mock_user');
      }
      setUser(null);
    } else {
      await supabase.auth.signOut();
      setUser(null);
    }
    setLoading(false);
  };

  return {
    user,
    loading,
    signOut,
  };
}
