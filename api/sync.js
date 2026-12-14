import { neon } from '@neondatabase/serverless';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, x-pos-key');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).end();
  if (!process.env.POS_KEY || req.headers['x-pos-key'] !== process.env.POS_KEY) return res.status(401).end();
  try {
    const sql = neon(process.env.DATABASE_URL);
    await sql`CREATE TABLE IF NOT EXISTS orders (id text PRIMARY KEY, ts bigint NOT NULL, data jsonb NOT NULL)`;
    await sql`CREATE TABLE IF NOT EXISTS menu (id int PRIMARY KEY, ts bigint NOT NULL, items jsonb NOT NULL)`;
    const { orders = [], menu } = req.body || {};
    for (const o of orders)
      await sql`INSERT INTO orders VALUES (${o.id}, ${o.ts}, ${JSON.stringify(o)}) ON CONFLICT (id) DO NOTHING`;
    if (menu)
      await sql`INSERT INTO menu VALUES (1, ${menu.ts}, ${JSON.stringify(menu.items)})
        ON CONFLICT (id) DO UPDATE SET ts = EXCLUDED.ts, items = EXCLUDED.items WHERE EXCLUDED.ts > menu.ts`;
    const rows = await sql`SELECT data FROM orders ORDER BY ts DESC LIMIT 1000`;
    const m = await sql`SELECT ts, items FROM menu WHERE id = 1`;
    res.json({ orders: rows.map(r => r.data), menu: m[0] ? { ts: Number(m[0].ts), items: m[0].items } : null });
  } catch (e) {
    console.error(e);
    res.status(500).end();
  }
}
