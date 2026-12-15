import { db, who, cors } from './_lib.js';

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const sql = db();
    const me = await who(req, sql);
    if (!me) return res.status(401).end();
    await sql`CREATE TABLE IF NOT EXISTS orders (id text PRIMARY KEY, ts bigint NOT NULL, data jsonb NOT NULL)`;
    await sql`CREATE TABLE IF NOT EXISTS menu (id int PRIMARY KEY, ts bigint NOT NULL, items jsonb NOT NULL)`;
    await sql`ALTER TABLE menu ADD COLUMN IF NOT EXISTS fees jsonb`;
    const { orders = [], menu, known = 0 } = req.body || {};
    const boss = me.role === 'admin';
    if (!boss) for (const o of orders) o.branch = me.branch;
    await sql`CREATE TABLE IF NOT EXISTS customers (phone text PRIMARY KEY, name text NOT NULL, addresses jsonb NOT NULL)`;
    for (const o of orders) {
      const added = await sql`INSERT INTO orders VALUES (${o.id}, ${o.ts}, ${JSON.stringify(o)}) ON CONFLICT (id) DO NOTHING RETURNING id`;
      const c = o.cust;
      if (added.length && c?.phone)
        await sql`INSERT INTO customers VALUES (${c.phone}, ${c.name}, ${JSON.stringify([c.address])}::jsonb)
          ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name, addresses = (customers.addresses - ${c.address}::text) || EXCLUDED.addresses`;
    }
    await sql`CREATE TABLE IF NOT EXISTS moves (id text PRIMARY KEY, ts bigint NOT NULL, data jsonb NOT NULL)`;
    const cash = boss || me.perms.includes('money');
    if (cash) for (const m of req.body.moves || []) {
      if (!boss) m.branch = me.branch;
      await sql`INSERT INTO moves VALUES (${m.id}, ${m.ts}, ${JSON.stringify(m)}) ON CONFLICT (id) DO NOTHING`;
    }
    const totals = cash ? await sql`SELECT branch, pay, SUM(v)::float AS v FROM (
        SELECT COALESCE(o.data->>'branch', '') AS branch,
          CASE WHEN x->>'m' = 'فودافون كاش' THEN 'محفظة' ELSE x->>'m' END AS pay, (x->>'amt')::numeric AS v
          FROM orders o, jsonb_array_elements(COALESCE(o.data->'pays', jsonb_build_array(jsonb_build_object('m', o.data->>'pay', 'amt', o.data->'total')))) x
        UNION ALL SELECT COALESCE(data->>'branch', ''), CASE WHEN data->>'pay' = 'فودافون كاش' THEN 'محفظة' ELSE data->>'pay' END, (data->>'amount')::numeric FROM moves
      ) t WHERE (${boss} OR branch = ${me.branch}) GROUP BY branch, pay` : [];
    const moves = cash ? (await sql`SELECT data FROM moves WHERE (${boss} OR COALESCE(data->>'branch', '') = ${me.branch}) ORDER BY ts DESC LIMIT 200`).map(r => r.data) : [];
    const customers = await sql`SELECT phone, name, addresses FROM customers LIMIT 5000`;
    if (menu && (boss || me.perms.includes('menu')))
      await sql`INSERT INTO menu (id, ts, items, fees) VALUES (1, ${menu.ts}, ${JSON.stringify(menu.items)}, ${JSON.stringify(menu.fees ?? null)})
        ON CONFLICT (id) DO UPDATE SET ts = EXCLUDED.ts, items = EXCLUDED.items, fees = EXCLUDED.fees WHERE EXCLUDED.ts > menu.ts`;
    const since = boss || me.perms.includes('report') ? 0 : Date.now() - 2 * 864e5;
    const rows = await sql`SELECT data FROM orders WHERE ts > ${since} AND (${boss} OR COALESCE(data->>'branch', '') = ${me.branch}) ORDER BY ts DESC LIMIT 3000`;
    const branches = (await sql`SELECT name FROM branches ORDER BY name`).map(r => r.name);
    const m = await sql`SELECT ts, items, fees FROM menu WHERE id = 1`;
    res.json({ me, branches, customers, totals, moves, orders: rows.map(r => r.data), menu: m[0] && Number(m[0].ts) > Number(known) ? { ts: Number(m[0].ts), items: m[0].items, fees: m[0].fees } : null });
  } catch (e) {
    console.error(e);
    res.status(500).end();
  }
}
