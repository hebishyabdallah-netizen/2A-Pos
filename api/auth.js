import { db, users, same, hash, check, sign, who, cors } from './_lib.js';

export default async function handler(req, res) {
  if (cors(req, res)) return;
  const fail = (code, error) => res.status(code).json({ error });
  try {
    const sql = db();
    await users(sql);
    const b = req.body || {};
    const email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
    const valid = email.includes('@') && password.length >= 8;

    if (b.action === 'login' || b.action === 'setup') {
      if (b.action === 'setup') {
        if (!same(b.key || '', process.env.POS_KEY)) return fail(403, 'مفتاح POS_KEY غلط');
        if (!valid) return fail(400, 'اكتب إيميل صحيح وباسورد 8 حروف على الأقل');
        await sql`INSERT INTO users (email, name, pass, role) VALUES (${email}, 'المدير', ${hash(password)}, 'admin')
          ON CONFLICT (email) DO UPDATE SET pass = EXCLUDED.pass, role = 'admin'`;
      }
      const u = (await sql`SELECT * FROM users WHERE email = ${email}`)[0];
      if (!u || !check(password, u.pass)) return fail(401, 'الإيميل أو الباسورد غلط');
      return res.json({ token: sign(u.email), email: u.email, name: u.name, role: u.role, branch: u.branch, perms: u.perms });
    }

    const me = await who(req, sql);
    if (!me) return fail(401, 'سجّل الدخول تاني');
    if (me.role !== 'admin') return fail(403, 'للمدير بس');
    const branch = String(b.branch || ''), perms = JSON.stringify(Array.isArray(b.perms) ? b.perms : []);
    const name = String(b.branchName || '').trim();
    if (b.action === 'addBranch' && name) await sql`INSERT INTO branches VALUES (${name}) ON CONFLICT DO NOTHING`;
    if (b.action === 'removeBranch') {
      const used = await sql`SELECT 1 FROM users WHERE branch = ${name} LIMIT 1`;
      if (used.length) return fail(400, 'انقل موظفين الفرع ده الأول');
      await sql`DELETE FROM branches WHERE name = ${name}`;
    }
    if (b.action === 'update') await sql`UPDATE users SET branch = ${branch}, perms = ${perms}::jsonb WHERE email = ${email} AND role <> 'admin'`;
    if (b.action === 'add') {
      if (!valid || !b.name) return fail(400, 'اكتب الاسم وإيميل صحيح وباسورد 8 حروف على الأقل');
      const added = await sql`INSERT INTO users VALUES (${email}, ${b.name}, ${hash(password)}, 'cashier', ${branch}, ${perms}::jsonb) ON CONFLICT DO NOTHING RETURNING email`;
      if (!added.length) return fail(400, 'الإيميل ده متسجل قبل كده');
    }
    if (b.action === 'remove') await sql`DELETE FROM users WHERE email = ${email} AND role <> 'admin'`;
    res.json({
      users: await sql`SELECT email, name, role, branch, perms FROM users ORDER BY name`,
      branches: (await sql`SELECT name FROM branches ORDER BY name`).map(r => r.name),
    });
  } catch (e) {
    console.error(e);
    fail(500, 'خطأ في السيرفر، راجع Logs في Vercel');
  }
}
