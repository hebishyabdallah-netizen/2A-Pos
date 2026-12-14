import { neon } from '@neondatabase/serverless';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const db = () => neon(process.env.DATABASE_URL);
export const users = async sql => {
  await sql`CREATE TABLE IF NOT EXISTS users (email text PRIMARY KEY, name text NOT NULL, pass text NOT NULL, role text NOT NULL)`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS branch text NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS perms jsonb NOT NULL DEFAULT '[]'`;
  await sql`CREATE TABLE IF NOT EXISTS branches (name text PRIMARY KEY)`;
};

export const same = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};
export const hash = (pw, salt = randomBytes(16).toString('hex')) => salt + ':' + scryptSync(pw, salt, 32).toString('hex');
export const check = (pw, stored) => same(hash(pw, stored.split(':')[0]), stored);

const mac = body => createHmac('sha256', process.env.POS_KEY).update(body).digest('base64url');
export const sign = email => {
  const body = Buffer.from(JSON.stringify({ email, exp: Date.now() + 30 * 864e5 })).toString('base64url');
  return body + '.' + mac(body);
};
export async function who(req, sql) {
  const [body, sig] = (req.headers.authorization || '').replace('Bearer ', '').split('.');
  if (!body || !sig || !same(sig, mac(body))) return null;
  const { email, exp } = JSON.parse(Buffer.from(body, 'base64url'));
  if (exp < Date.now()) return null;
  await users(sql);
  return (await sql`SELECT email, name, role, branch, perms FROM users WHERE email = ${email}`)[0] || null;
}
export function cors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization');
  if (req.method === 'OPTIONS') { res.status(204).end(); return true; }
  if (req.method !== 'POST') { res.status(405).end(); return true; }
  if (!process.env.POS_KEY || !process.env.DATABASE_URL) {
    res.status(500).json({ error: 'ناقص POS_KEY أو DATABASE_URL في Vercel' }); return true;
  }
  return false;
}
