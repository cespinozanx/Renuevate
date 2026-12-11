// api/orders.js
// Contrato de datos minimo viable para ordenes (ver db/schema.md, seccion 6, y
// db/collections.js -> VALIDATORS.orders). Al confirmar una orden, inserta el
// documento y dispara lib/promotionsEngine.js -> recordPurchaseForLoyalty para
// que el programa de lealtad tenga de donde contar.
//
// IMPORTANTE - lo que este endpoint NO hace (a proposito, por instruccion explicita):
//   - No procesa pagos ni se conecta a una pasarela (Stripe/Conekta/etc).
//   - No valida ni reserva inventario.
//   - No calcula envio ni impuestos.
//   - No aplica automaticamente los descuentos de loyalty_progress "reward_ready"
//     (eso es una decision de negocio/UX pendiente: si se aplica en esta orden o
//     en la siguiente). Este endpoint solo informa cuales reglas quedaron listas.
//
// POST /api/orders { customerId, items: [{sku, name, vertical, unit_price, qty}], currency }
//
// Fix 109: ya no se confia en el customerId que manda el navegador -- se usa
// la cookie de sesion firmada (lib/session.js), igual que cart.js/addresses.js.

const { MongoClient, ObjectId } = require('mongodb');
const { applyCors } = require('../lib/cors');
const { getSessionCustomerId } = require('../lib/session');
const { checkRateLimit } = require('../lib/rateLimit');
const { recordPurchaseForLoyalty } = require('../lib/promotionsEngine');

const MONGODB_URI = process.env.MONGODB_URI;
const MONGODB_DB = process.env.MONGODB_DB || 'azura';

let cachedClient = null;
async function getDb() {
  if (cachedClient) return cachedClient.db(MONGODB_DB);
  if (!MONGODB_URI) throw new Error('Falta MONGODB_URI en las variables de entorno.');
  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  cachedClient = client;
  return client.db(MONGODB_DB);
}

// Fix 268: este endpoint ahora SOLO lee el historial de pedidos del cliente con sesion
// (pantalla "Mis pedidos"). El POST viejo (crear orden con precios enviados por el
// navegador, riesgo R14 del registro de riesgos) se deshabilita: las ordenes solo
// nacen de un pago confirmado por Clip (api/checkout.js -> settleClipSession).
const { orderNo, addressLines } = require('../lib/orderEmail');

module.exports = async (req, res) => {
  applyCors(req, res, 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method === 'POST') { res.status(410).json({ error: 'Las ordenes se crean solo al confirmarse el pago.' }); return; }
  if (req.method !== 'GET') { res.status(405).json({ error: 'Method not allowed' }); return; }
  try {
    const sessionCid = getSessionCustomerId(req);
    if (!sessionCid || !ObjectId.isValid(sessionCid)) {
      res.status(401).json({ error: 'Tu sesion expiro o no has iniciado sesion. Inicia sesion de nuevo.', code: 'SESSION_REQUIRED' });
      return;
    }
    const db = await getDb();
    if (!(await checkRateLimit(req, res, db, { scope: 'orders-list', limit: 30, windowSec: 60 }))) return;
    const docs = await db.collection('orders')
      .find({ customer_id: new ObjectId(sessionCid) })
      .sort({ created_at: -1 })
      .limit(50)
      .toArray();
    const orders = docs.map((o) => ({
      id: String(o._id),
      order_no: orderNo(o),
      created_at: o.created_at,
      status: o.fulfillment_status || o.status || 'confirmed',
      total: o.total,
      currency: o.currency || 'MXN',
      payment_provider: o.payment_provider || null,
      payment_env: o.payment_env || 'prod',
      receipt_no: o.clip_receipt_no || null,
      ship_to: o.ship_to ? { label: o.ship_to.label || null, recipient_name: o.ship_to.recipient_name || null, lines: addressLines(o.ship_to) } : null,
      items: (o.items || []).map((it) => ({ sku: it.sku, name: it.name, qty: it.qty, unit_price: it.unit_price, shade: it.shade || null })),
    }));
    res.status(200).json({ ok: true, orders });
  } catch (err) {
    console.error('orders.js error:', err && err.message);
    res.status(500).json({ error: 'No pudimos cargar tus pedidos. Intenta de nuevo.' });
  }
};
