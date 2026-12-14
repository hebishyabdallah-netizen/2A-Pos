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
        await sql`INSERT INTO users VALUES (${email}, 'المدير', ${hash(password)}, 'admin')
          ON CONFLICT (email) DO UPDATE SET pass = EXCLUDED.pass, role = 'admin'`;
      }
      const u = (await sql`SELECT * FROM users WHERE email = ${email}`)[0];
      if (!u || !check(password, u.pass)) return fail(401, 'الإيميل أو الباسورد غلط');
      return res.json({ token: sign(u.email), email: u.email, name: u.name, role: u.role });
    }

    const me = await who(req, sql);
    if (!me) return fail(401, 'سجّل الدخول تاني');
    if (me.role !== 'admin') return fail(403, 'للمدير بس');
    if (b.action === 'add') {
      if (!valid || !b.name) return fail(400, 'اكتب الاسم وإيميل صحيح وباسورد 8 حروف على الأقل');
      const added = await sql`INSERT INTO users VALUES (${email}, ${b.name}, ${hash(password)}, 'cashier') ON CONFLICT DO NOTHING RETURNING email`;
      if (!added.length) return fail(400, 'الإيميل ده متسجل قبل كده');
    }
    if (b.action === 'remove') await sql`DELETE FROM users WHERE email = ${email} AND role <> 'admin'`;
    res.json({ users: await sql`SELECT email, name, role FROM users ORDER BY name` });
  } catch (e) {
    console.error(e);
    fail(500, 'خطأ في السيرفر، راجع Logs في Vercel');
  }
}
