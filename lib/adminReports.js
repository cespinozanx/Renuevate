// lib/adminReports.js  (Fix 269)
// Reportes del panel de administracion: ventas (dia/semana), intentos de compra
// y clientes por contactar (se registraron o intentaron pagar y no compraron).
// Se atiende desde api/admin.js?resource=reports (tope de 12 funciones en Hobby).
// Solo lectura. Solo con sesion de administrador (la valida api/admin.js).

const DAY = 86400000;
function cancunDayStart(offsetDays = 0) {
  // America/Cancun = UTC-5 fijo. Devuelve el instante UTC de las 00:00 de Cancun.
  const now = new Date(Date.now() - 5 * 3600 * 1000);
  const d = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - offsetDays * DAY;
  return new Date(d + 5 * 3600 * 1000);
}
function dayKey(date) { return new Date(new Date(date).getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10); }
function envFilter(env, field) {
  if (env === 'prod') return { $or: [{ [field]: 'prod' }, { [field]: { $exists: false } }, { [field]: null }] };
  if (env === 'test') return { [field]: 'test' };
  return {};
}
function fullName(c) { return c ? ([c.first_name, c.last_name].filter(Boolean).join(' ') || c.name || null) : null; }
function orderNo(o) { return 'RNV-' + String(o._id || '').slice(-8).toUpperCase(); }

async function salesReport(db, env) {
  const weekStart = cancunDayStart(6), todayStart = cancunDayStart(0);
  const orders = await db.collection('orders').find({ created_at: { $gte: weekStart }, ...envFilter(env, 'payment_env') })
    .sort({ created_at: -1 }).limit(500).toArray();
  const days = [];
  for (let i = 6; i >= 0; i--) { const k = dayKey(cancunDayStart(i)); days.push({ day: k, total: 0, count: 0 }); }
  const byDay = Object.fromEntries(days.map((d) => [d.day, d]));
  const prod = {};
  let weekTotal = 0, weekCount = 0, todayTotal = 0, todayCount = 0, units = 0;
  for (const o of orders) {
    const t = Number(o.total || 0);
    weekTotal += t; weekCount++;
    if (o.created_at >= todayStart) { todayTotal += t; todayCount++; }
    const k = dayKey(o.created_at); if (byDay[k]) { byDay[k].total += t; byDay[k].count++; }
    for (const it of o.items || []) {
      const key = it.sku; prod[key] = prod[key] || { sku: it.sku, name: it.name, qty: 0, total: 0 };
      prod[key].qty += Number(it.qty || 0); prod[key].total += Number(it.qty || 0) * Number(it.unit_price || 0); units += Number(it.qty || 0);
    }
  }
  return {
    today: { total: todayTotal, count: todayCount },
    week: { total: weekTotal, count: weekCount, avg: weekCount ? weekTotal / weekCount : 0, units },
    days,
    top: Object.values(prod).sort((a, b) => b.total - a.total).slice(0, 5),
    orders: orders.slice(0, 100).map((o) => ({
      id: String(o._id), order_no: orderNo(o), created_at: o.created_at, total: o.total, env: o.payment_env || 'prod',
      status: o.fulfillment_status || o.status, receipt_no: o.clip_receipt_no || null,
      customer: o.customer_snapshot || null,
      ship_to: o.ship_to ? [o.ship_to.recipient_name, o.ship_to.city, o.ship_to.state].filter(Boolean).join(', ') : null,
      items: (o.items || []).map((it) => ({ name: it.name, qty: it.qty })),
      mail: o.notify_email ? { sent: !!o.notify_email.sent, reason: o.notify_email.reason || null, detail: o.notify_email.detail || null, provider: o.notify_email.provider || null } : null, // Fix 272
    })),
  };
}

async function attemptsReport(db, env) {
  const since = cancunDayStart(13);
  const sessions = await db.collection('checkout_sessions').find({ created_at: { $gte: since }, status: { $ne: 'completed' }, ...envFilter(env, 'clip_env') })
    .sort({ created_at: -1 }).limit(200).toArray();
  const ids = [...new Set(sessions.map((s) => String(s.customer_id)))];
  const custs = ids.length ? await db.collection('customers').find({ _id: { $in: sessions.map((s) => s.customer_id) } }, { projection: { first_name: 1, last_name: 1, email: 1, phone: 1 } }).toArray() : [];
  const cmap = Object.fromEntries(custs.map((c) => [String(c._id), c]));
  const statusLabel = { created: 'Abrió el pago', link_created: 'En página de Clip (no pagó)', failed: 'Pago rechazado / cancelado', expired: 'Link vencido', amount_mismatch: 'Revisar: monto no coincide' };
  return {
    count: sessions.length,
    amount: sessions.reduce((a, s) => a + Number(s.total || 0), 0),
    attempts: sessions.map((s) => {
      const c = cmap[String(s.customer_id)];
      return {
        created_at: s.created_at, status: s.status, status_label: statusLabel[s.status] || s.status, env: s.clip_env || 'prod',
        total: s.total, items: (s.items || []).map((it) => ({ name: it.name, qty: it.qty })),
        customer: { name: fullName(c) || (s.customer_snapshot && s.customer_snapshot.name) || null, email: (c && c.email) || (s.customer_snapshot && s.customer_snapshot.email) || null, phone: (c && c.phone) || (s.ship_to && s.ship_to.phone) || null },
        failure: s.clip_message || s.failure || null,
      };
    }),
  };
}

async function contactsReport(db) {
  const since = new Date(Date.now() - 90 * DAY);
  const buyers = new Set((await db.collection('orders').distinct('customer_id', { $or: [{ payment_env: 'prod' }, { payment_env: { $exists: false } }] })).map(String));
  const out = new Map();
  const add = (key, base, reason, extra) => {
    const cur = out.get(key) || { ...base, reasons: [], last_at: null, cart: [] };
    if (!cur.reasons.includes(reason)) cur.reasons.push(reason);
    if (extra && extra.at && (!cur.last_at || extra.at > cur.last_at)) cur.last_at = extra.at;
    if (extra && extra.cart && extra.cart.length) cur.cart = extra.cart;
    for (const f of ['name', 'email', 'phone']) if (!cur[f] && base[f]) cur[f] = base[f];
    out.set(key, cur);
  };
  // 1) Carritos con productos de clientes que no han comprado
  const carts = await db.collection('carts').find({ status: 'active', updated_at: { $gte: since }, 'items.0': { $exists: true } }).limit(300).toArray();
  const custIds = new Set(carts.map((c) => String(c.customer_id)));
  // 2) Intentos de pago sin completar
  const sess = await db.collection('checkout_sessions').find({ created_at: { $gte: since }, status: { $ne: 'completed' } }).project({ customer_id: 1, created_at: 1, total: 1 }).limit(300).toArray();
  sess.forEach((s) => custIds.add(String(s.customer_id)));
  // 3) Registrados recientes
  const recent = await db.collection('customers').find({ created_at: { $gte: since } }, { projection: { _id: 1 } }).limit(300).toArray();
  recent.forEach((c) => custIds.add(String(c._id)));
  const { ObjectId } = require('mongodb');
  const cdocs = custIds.size ? await db.collection('customers').find({ _id: { $in: [...custIds].filter((x) => ObjectId.isValid(x)).map((x) => new ObjectId(x)) } }, { projection: { first_name: 1, last_name: 1, email: 1, phone: 1, created_at: 1 } }).toArray() : [];
  const cmap = Object.fromEntries(cdocs.map((c) => [String(c._id), c]));
  const base = (id) => { const c = cmap[id] || {}; return { name: fullName(c), email: c.email || null, phone: c.phone || null }; };
  for (const c of carts) { const id = String(c.customer_id); if (buyers.has(id)) continue; add(id, base(id), 'Carrito abandonado', { at: c.updated_at, cart: (c.items || []).map((it) => ({ sku: it.sku, qty: it.qty, shade: it.shade || null })) }); }
  for (const s of sess) { const id = String(s.customer_id); if (buyers.has(id)) continue; add(id, base(id), 'Intentó pagar', { at: s.created_at }); }
  for (const c of cdocs) { const id = String(c._id); if (buyers.has(id) || !c.created_at || c.created_at < since) continue; add(id, base(id), 'Se registró sin comprar', { at: c.created_at }); }
  // 4) Solicitudes SEYTU y leads (boletin / diagnostico)
  const omni = await db.collection('omnilife_leads').find({ created_at: { $gte: since } }).limit(200).toArray().catch(() => []);
  for (const l of omni) add('omni:' + (l.email || l.phone), { name: l.full_name || null, email: l.email || null, phone: l.phone || null }, 'Solicitó inscripción SEYTÚ', { at: l.updated_at || l.created_at });
  const leads = await db.collection('leads').find({ created_at: { $gte: since } }).limit(300).toArray().catch(() => []);
  for (const l of leads) add('lead:' + (l.email || l.phone), { name: null, email: l.email || null, phone: l.phone || null }, l.lead_source === 'newsletter' ? 'Se suscribió al boletín' : 'Hizo el diagnóstico', { at: l.updated_at || l.created_at });
  const list = [...out.values()].sort((a, b) => new Date(b.last_at || 0) - new Date(a.last_at || 0));
  return { count: list.length, contacts: list.slice(0, 300) };
}

async function handleReports(req, res, db) {
  const type = String((req.query && req.query.type) || 'sales');
  const env = ['prod', 'test', 'all'].includes(req.query && req.query.env) ? req.query.env : 'all';
  if (type === 'sales') return res.status(200).json({ ok: true, env, ...(await salesReport(db, env)) });
  if (type === 'attempts') return res.status(200).json({ ok: true, env, ...(await attemptsReport(db, env)) });
  if (type === 'contacts') return res.status(200).json({ ok: true, ...(await contactsReport(db)) });
  res.status(400).json({ error: 'type debe ser sales|attempts|contacts' });
}

module.exports = { handleReports };
