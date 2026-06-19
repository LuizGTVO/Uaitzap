import { Request, Response, NextFunction } from 'express';
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

const isMockMode = !supabaseUrl || 
                   supabaseUrl.includes('placeholder') || 
                   supabaseUrl.includes('your-supabase-project') || 
                   supabaseUrl.includes('[') ||
                   supabaseUrl.includes(']');

if (isMockMode) {
  console.log('Uaitzap Backend starting in LOCAL MOCK MODE (SQLite). Supabase connection bypassed.');
} else {
  console.log('Uaitzap Backend starting in PRODUCTION MODE (Supabase Auth).');
}

export const supabase = createClient(
  isMockMode ? 'https://placeholder.supabase.co' : supabaseUrl!, 
  isMockMode ? 'placeholder' : supabaseAnonKey!
);

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email?: string;
  };
}

export async function authMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid authorization header' });
  }

  const token = authHeader.split(' ')[1];
  
  // Local Mock Mode Handling
  if (isMockMode) {
    if (token.startsWith('mock-user:')) {
      const parts = token.split(':');
      const id = parts[1];
      const email = parts[2] || 'mock@example.com';
      const name = parts[3] || email.split('@')[0];

      try {
        // Auto-create/upsert the user in local SQLite database
        const { prisma } = await import('../lib/prisma.js');
        await prisma.user.upsert({
          where: { id },
          update: { name, email },
          create: { id, name, email }
        });
      } catch (err) {
        console.error('Error auto-syncing mock user to SQLite:', err);
      }

      req.user = { id, email };
      return next();
    }
    return res.status(401).json({ error: 'Invalid mock token format' });
  }
  
  try {
    const { data: { user }, error } = await supabase.auth.getUser(token);
    
    if (error || !user) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    req.user = {
      id: user.id,
      email: user.email,
    };
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    return res.status(401).json({ error: 'Authentication failed' });
  }
}
