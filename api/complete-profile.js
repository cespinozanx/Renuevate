// api/complete-profile.js
// Segunda pieza obligatoria del login (ver db/schema.md, seccion 0): Google/Facebook
// nunca entregan telefono ni fecha de nacimiento, asi que este endpoint completa el
// perfil del `customer` ya creado por api/register.js. Solo cuando phone + birth_date +
// marketing_consent.email existen se marca profile_complete = true (formula identica
// a lib/promotionsEngine.js -> isProfileComplete, para que ambos coincidan siempre).
//
// POST /api/complete-profile { customerId, phone, birth_date, marketing_consent: { email, sms, whatsapp } }
//
// Seguridad (MVP, no produccion): no hay sesion de servidor todavia -- se confia en el
// customerId que el propio navegador recibio de api/register.js en el momento del login.
// Antes de trafico real, esto debe amarrarse a una sesion/cookie firmada (ver Marco de
// Cumplimiento Enterprise, Bloque A, control de acceso) para que nadie pueda mandar un
// customerId ajeno. Documentado tambien en README.md.
//
// Este archivo TAMBIEN atiende otros dos casos, sin relacion con lo anterior,
// ambos van a la coleccion separada `leads` (nunca a `customers`) para poder
// distinguir siempre quien se registro de verdad (customers) de quien solo
// dejo su contacto suelto (leads). Viven en este mismo archivo -- y no en uno
// nuevo cada uno -- porque el plan Hobby de Vercel limita a 12 Serverless
// Functions por deployment y ya estamos en el limite (ver commit "Fix 27",
// api/checkout.js):
//
// POST /api/complete-profile { source:'beauty_quiz', email, phone, quiz_answers }
// Contacto OPCIONAL que un visitante SIN cuenta deja al final del cuestionario de
// diagnostico de Belleza (index.html -> submitBeautyQuizLead()).
//
// POST /api/complete-profile { source:'newsletter', email }
// Fix 100: correo del formulario de boletin del home (index.html ->
// subscribeForm()). Antes este formulario solo mostraba el modal de "gracias"
// sin guardar el correo en ningun lado -- se detecto en auditoria y se cerro.
//
// POST /api/complete-profile { source:'omnilife_family', full_name, email, phone, consent:true }
// Fix 243: captacion "¿Quieres ser parte de la familia Omnilife?" (menu
// principal). Guarda en la coleccion propia `omnilife_leads` (sin validador
// obligatorio previo: funciona aunque no se haya corrido db/collections.js),
// genera un enlace personal /?familia=TOKEN y, SOLO si la WhatsApp Cloud API
// de Meta esta configurada en Vercel, lo envia por WhatsApp con una plantilla
// aprobada. Sin esa configuracion regresa whatsapp_status:'not_configured' y el
// frontend muestra el enlace + boton wa.me (nunca se simula un envio).
//   Variables (Vercel, Production, marcar Sensitive el token):
//     WHATSAPP_CLOUD_TOKEN       token permanente de un System User de Meta
//     WHATSAPP_PHONE_NUMBER_ID   id del numero en WhatsApp Manager
//     WHATSAPP_TEMPLATE_NAME     plantilla aprobada con 2 variables: {{1}} nombre, {{2}} enlace
//     WHATSAPP_TEMPLATE_LANG     opcional, default es_MX
// POST /api/complete-profile { source:'omnilife_family', action:'resolve', token }
// Valida el token al abrir el enlace y regresa solo el primer nombre.

const { MongoClient, ObjectId } = require('mongodb');
const { applyCors } = require('../lib/cors');
const { getSessionCustomerId } = require('../lib/session');
const { checkRateLimit } = require('../lib/rateLimit');
const crypto = require('crypto');

const MONGODB_URI = process.env.MONGODB_URI;
const MONGODB_DB_RAW = process.env.MONGODB_DB || 'azura';
// Misma defensa que register.js/phone-auth.js: un MONGODB_DB mal configurado en
// Vercel (ej. con la connection string completa en vez del nombre de la base)
// revienta el driver de Mongo con un error interno; lo validamos aqui.
const MONGODB_DB_NAME_RE = /^[^/\\. "$*<>:|?]{1,64}$/;
const MONGODB_DB = MONGODB_DB_NAME_RE.test(MONGODB_DB_RAW) ? MONGODB_DB_RAW : null;

let cachedClient = null;
async function getDb() {
  if (!MONGODB_DB) {
    throw new Error(
      `MONGODB_DB tiene un valor invalido ("${MONGODB_DB_RAW}"). Revisa Vercel > Project Settings > ` +
      'Environment Variables: MONGODB_DB debe ser solo el nombre de la base (ej. "azura"), sin URL, ' +
      'dominio, puntos ni espacios.'
    );
  }
  if (cachedClient) return cachedClient.db(MONGODB_DB);
  if (!MONGODB_URI) throw new Error('Falta MONGODB_URI en las variables de entorno.');
  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  cachedClient = client;
  return client.db(MONGODB_DB);
}

// E.164: + seguido de 8 a 15 digitos, el primero distinto de 0.
const E164_RE = /^\+[1-9]\d{7,14}$/;

function monthDay(date) {
  const d = new Date(date);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${mm}-${dd}`;
}

module.exports = async (req, res) => {
  applyCors(req, res, 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }

  const body = req.body || {};

  // Lead opcional del cuestionario de Belleza -- visitante sin cuenta, no lleva
  // customerId. Se resuelve aparte del flujo normal de abajo (que SIEMPRE exige
  // un customerId valido de un customer ya existente).
  if (body.source === 'beauty_quiz') { return handleBeautyQuizLead(req, res, body); }
  if (body.source === 'newsletter') { return handleNewsletterLead(req, res, body); }
  if (body.source === 'omnilife_family') { return handleOmnilifeFamily(req, res, body); }

  try {
    const db = await getDb();
    if (!(await checkRateLimit(req, res, db, { scope: 'complete-profile', limit: 10, windowSec: 60 }))) return;

    const { phone, birth_date, marketing_consent } = body;

    // Fix 109: este flujo (completar perfil de una cuenta ya logueada) ahora
    // exige sesion de servidor -- antes confiaba en el customerId que
    // mandaba el navegador, igual que el resto del backend pre-Fix-109. Los
    // dos sub-flujos anonimos (beauty_quiz, newsletter) de abajo siguen
    // sin sesion a proposito, son leads sueltos, no cuentas.
    const sessionCid = getSessionCustomerId(req);
    if (!sessionCid || !ObjectId.isValid(sessionCid)) {
      res.status(401).json({ error: 'Tu sesion expiro o no has iniciado sesion. Inicia sesion de nuevo.', code: 'SESSION_REQUIRED' });
      return;
    }
    const customerId = sessionCid;
    if (!phone || !E164_RE.test(phone)) {
      res.status(400).json({ error: 'Telefono invalido. Usa formato E.164, ej. +525512345678.' });
      return;
    }
    const parsedBirthDate = birth_date ? new Date(birth_date) : null;
    if (!parsedBirthDate || isNaN(parsedBirthDate.getTime())) {
      res.status(400).json({ error: 'Fecha de nacimiento invalida.' });
      return;
    }
    const now = new Date();
    if (parsedBirthDate > now) {
      res.status(400).json({ error: 'La fecha de nacimiento no puede ser en el futuro.' });
      return;
    }

    const consent = marketing_consent || {};
    const consentDoc = {
      email: Boolean(consent.email),
      sms: Boolean(consent.sms),
      whatsapp: Boolean(consent.whatsapp),
      consent_at: now,
      consent_version: 'v1',
    };

    // Misma formula que lib/promotionsEngine.js -> isProfileComplete, para que
    // profile_complete y la elegibilidad real de promos nunca queden desincronizados.
    const profileComplete = Boolean(phone && parsedBirthDate && consentDoc.email === true);

    const customers = db.collection('customers');

    const result = await customers.findOneAndUpdate(
      { _id: new ObjectId(customerId) },
      {
        $set: {
          phone,
          birth_date: parsedBirthDate,
          birth_month_day: monthDay(parsedBirthDate),
          marketing_consent: consentDoc,
          profile_complete: profileComplete,
          updated_at: now,
        },
      },
      // includeResultMetadata:true -- ver nota en register.js: el driver mongodb v6
      // cambio el default a false y rompia "result.value".
      { returnDocument: 'after', includeResultMetadata: true }
    );

    if (!result.value) {
      res.status(404).json({ error: 'Cliente no encontrado.' });
      return;
    }

    res.status(200).json({
      ok: true,
      profile_complete: result.value.profile_complete,
      requires_email_consent_note: !consentDoc.email
        ? 'Sin consentimiento de correo, el perfil no califica a promociones de cumpleanos ni lealtad (ver db/schema.md, seccion 5).'
        : null,
    });
  } catch (err) {
    if (err && err.code === 11000) {
      res.status(409).json({ error: 'Ese telefono ya esta registrado en otra cuenta.' });
      return;
    }
    // Igual que en register.js: el detalle tecnico (config/infra) solo va al log del
    // servidor, nunca al navegador.
    console.error('complete-profile.js error:', err);
    res.status(500).json({ error: 'No pudimos guardar tu perfil en este momento. Intenta de nuevo en unos minutos.' });
  }
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Guarda el contacto opcional que un visitante SIN cuenta deja al final del
// cuestionario de diagnostico de Belleza. A proposito NO toca la coleccion
// `customers` -- va a `leads`, con lead_source:'beauty_quiz', para que siempre
// se pueda distinguir un registro real (customers) de un contacto suelto
// dejado en el diagnostico (leads). Si el visitante ya tiene sesion iniciada,
// el frontend ni siquiera muestra este formulario (ver index.html, CURRENT_CUSTOMER.id).
async function handleBeautyQuizLead(req, res, body) {
  try {
    const db = await getDb();
    // Fix 109: flujo anonimo, alcanzable sin cuenta -- limite mas holgado
    // que el flujo principal pero igual presente, para frenar spam masivo.
    if (!(await checkRateLimit(req, res, db, { scope: 'complete-profile-lead', limit: 20, windowSec: 60 }))) return;

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim() : '';

    if (!email && !phone) {
      res.status(400).json({ error: 'Captura al menos un correo o un telefono.' });
      return;
    }
    if (email && !EMAIL_RE.test(email)) {
      res.status(400).json({ error: 'Correo invalido.' });
      return;
    }
    if (phone && !E164_RE.test(phone)) {
      res.status(400).json({ error: 'Telefono invalido. Usa formato E.164, ej. +525512345678.' });
      return;
    }

    const now = new Date();

    // Idempotente por email+telefono: si la misma persona vuelve a dejar su
    // contacto (ej. repite el diagnostico), se actualiza el mismo lead en vez
    // de acumular duplicados.
    const dedupeKey = {};
    if (email) dedupeKey.email = email;
    if (phone) dedupeKey.phone = phone;

    const update = {
      $set: {
        email: email || null,
        phone: phone || null,
        lead_source: 'beauty_quiz',
        quiz_answers: body.quiz_answers && typeof body.quiz_answers === 'object' ? body.quiz_answers : null,
        updated_at: now,
      },
      $setOnInsert: { created_at: now },
    };

    await db.collection('leads').updateOne(dedupeKey, update, { upsert: true });

    res.status(201).json({ ok: true });
  } catch (err) {
    console.error('complete-profile.js (beauty_quiz lead) error:', err);
    res.status(500).json({ error: 'No pudimos guardar tu contacto en este momento. Intenta de nuevo en unos minutos.' });
  }
}

// Fix 100: correo del formulario de boletin del home (index.html ->
// subscribeForm()). Antes solo abria el modal de "gracias" sin mandar el
// correo a ningun lado -- se detecto en auditoria (Carlos: "podemos tener el
// correo para cuando se suscribe al boletin") y se cerro aqui. Va a `leads`
// con lead_source:'newsletter', igual que el lead del cuestionario de
// Belleza -- nunca se mezcla con `customers`.
async function handleNewsletterLead(req, res, body) {
  try {
    const db = await getDb();
    // Fix 109: ver rationale en handleBeautyQuizLead.
    if (!(await checkRateLimit(req, res, db, { scope: 'complete-profile-lead', limit: 20, windowSec: 60 }))) return;

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

    if (!email || !EMAIL_RE.test(email)) {
      res.status(400).json({ error: 'Correo invalido.' });
      return;
    }

    const now = new Date();

    // Idempotente por email: si la misma persona se suscribe otra vez (ej.
    // reintenta tras un error de red), se actualiza el mismo lead en vez de
    // acumular duplicados.
    await db.collection('leads').updateOne(
      { email },
      {
        $set: { email, phone: null, lead_source: 'newsletter', quiz_answers: null, updated_at: now },
        $setOnInsert: { created_at: now },
      },
      { upsert: true }
    );

    res.status(201).json({ ok: true });
  } catch (err) {
    console.error('complete-profile.js (newsletter lead) error:', err);
    res.status(500).json({ error: 'No pudimos guardar tu correo en este momento. Intenta de nuevo en unos minutos.' });
  }
}

// ===================== Fix 243: Familia Omnilife =====================
const OMNI_NAME_RE = /^[A-Za-zÀ-ÿñÑ' .-]{5,80}$/;
const OMNI_TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;
const OMNI_CODE_RE = /^[A-Za-z0-9]{4,20}$/;
// Fix 245: email mas estricto que EMAIL_RE (sin puntos dobles, TLD de 2+ letras).
const OMNI_EMAIL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._%+-]{0,62}[A-Za-z0-9_%+-])?@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;
const OMNI_RESEND_HOURS = 24; // no reenviar WhatsApp al mismo numero antes de 24 h (costo y acoso)

function siteUrl() {
  const raw = (process.env.SITE_URL || 'https://renuevatehoy.vercel.app').trim().replace(/\/+$/, '');
  return /^https:\/\//.test(raw) ? raw : 'https://renuevatehoy.vercel.app';
}

// Fix 245: enlace amigable que se envia por WhatsApp. vercel.json redirige
// /unete/<codigo> a https://portal.omnilife.com/registro?distributor_code=<codigo>.
function omniJoinLink() {
  const code = (process.env.OMNILIFE_DISTRIBUTOR_CODE || '4868161BAA').trim();
  return `${siteUrl()}/unete/${OMNI_CODE_RE.test(code) ? code : '4868161BAA'}`;
}

function whatsappConfigured() {
  return Boolean(process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_TEMPLATE_NAME);
}

// Envio real por WhatsApp Cloud API (Meta). Mensaje iniciado por el negocio =>
// solo con plantilla aprobada. Nunca se registran token, telefono ni payload.
async function sendWhatsappTemplate(phoneE164, firstName, link) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const url = `https://graph.facebook.com/v20.0/${encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID)}/messages`;
    const r = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: controller.signal,
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_CLOUD_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phoneE164.replace(/^\+/, ''),
        type: 'template',
        template: {
          name: process.env.WHATSAPP_TEMPLATE_NAME,
          language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'es_MX' },
          components: [{ type: 'body', parameters: [{ type: 'text', text: firstName }, { type: 'text', text: link }] }],
        },
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j && Array.isArray(j.messages) && j.messages[0] && j.messages[0].id) {
      return { ok: true, message_id: String(j.messages[0].id) };
    }
    const code = j && j.error ? String(j.error.code || r.status) : String(r.status);
    console.error('omnilife whatsapp send failed, code:', code);
    return { ok: false, error_code: code };
  } catch (err) {
    console.error('omnilife whatsapp send error:', err && err.name);
    return { ok: false, error_code: err && err.name === 'AbortError' ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

async function handleOmnilifeFamily(req, res, body) {
  try {
    const db = await getDb();
    const leads = db.collection('omnilife_leads');

    if (body.action === 'click') {
      // Fix 245: medicion de conversion -- clic en "Registrarme ahora".
      if (!(await checkRateLimit(req, res, db, { scope: 'omnilife-click', limit: 30, windowSec: 60 }))) return;
      const token = typeof body.token === 'string' ? body.token : '';
      if (!OMNI_TOKEN_RE.test(token)) { res.status(400).json({ error: 'Token invalido.' }); return; }
      const now = new Date();
      await leads.updateOne({ token }, { $set: { status: 'register_clicked', register_clicked_at: now, updated_at: now }, $inc: { register_clicks: 1 } });
      res.status(204).end();
      return;
    }

    if (body.action === 'resolve') {
      if (!(await checkRateLimit(req, res, db, { scope: 'omnilife-resolve', limit: 30, windowSec: 60 }))) return;
      const token = typeof body.token === 'string' ? body.token : '';
      if (!OMNI_TOKEN_RE.test(token)) { res.status(400).json({ error: 'Enlace invalido.' }); return; }
      const now = new Date();
      const r = await leads.findOneAndUpdate(
        { token },
        { $set: { status: 'link_opened', last_opened_at: now, updated_at: now }, $inc: { opened_count: 1 } },
        { returnDocument: 'after', includeResultMetadata: true, projection: { first_name: 1 } }
      );
      if (!r.value) { res.status(404).json({ error: 'Enlace no encontrado.' }); return; }
      res.status(200).json({ ok: true, first_name: r.value.first_name });
      return;
    }

    // Alta: limite estricto por IP (cada alta puede disparar un WhatsApp con costo).
    if (!(await checkRateLimit(req, res, db, { scope: 'omnilife-lead', limit: 5, windowSec: 600 }))) return;

    const fullName = typeof body.full_name === 'string' ? body.full_name.replace(/\s+/g, ' ').trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim() : '';

    if (!OMNI_NAME_RE.test(fullName) || fullName.split(' ').length < 2) { res.status(400).json({ error: 'Escribe tu nombre completo (nombre y apellido).' }); return; }
    if (!OMNI_EMAIL_RE.test(email) || email.includes('..') || email.length > 120) { res.status(400).json({ error: 'Correo invalido.' }); return; }
    if (!E164_RE.test(phone)) { res.status(400).json({ error: 'Celular invalido.' }); return; }
    if (body.consent !== true) { res.status(400).json({ error: 'Para continuar acepta el Aviso de privacidad.' }); return; }

    const firstName = fullName.split(' ')[0].slice(0, 40);
    const now = new Date();

    // Idempotente por celular: la misma persona conserva su enlace.
    const existing = await leads.findOne({ phone }, { projection: { token: 1, whatsapp: 1 } });
    const token = existing && existing.token ? existing.token : crypto.randomBytes(18).toString('base64url');
    // Fix 263: solicitud de inscripcion SEYTU atendida por Renuevate (sin enlaces externos).
    const link = 'https://portal.omnilife.com/registro?distributor_code=4868161BAA'; // Fix 267: link que se le entrega al cliente
    const state = typeof body.state === 'string' ? body.state.replace(/[^A-Za-zÀ-ÿñÑ .-]/g, '').trim().slice(0, 40) : null;
    const channel = ['login','home'].indexOf(body.channel) !== -1 ? body.channel : 'web';

    let whatsapp = { status: 'not_configured' };
    const lastSent = existing && existing.whatsapp && existing.whatsapp.sent_at ? new Date(existing.whatsapp.sent_at) : null;
    if (lastSent && (now - lastSent) < OMNI_RESEND_HOURS * 3600 * 1000) {
      whatsapp = { status: 'recently_sent', sent_at: lastSent, message_id: existing.whatsapp.message_id || null };
    } else if (whatsappConfigured()) {
      const sent = await sendWhatsappTemplate(phone, firstName, link);
      whatsapp = sent.ok ? { status: 'sent', sent_at: now, message_id: sent.message_id } : { status: 'failed', error_code: sent.error_code, failed_at: now };
    }

    await leads.updateOne(
      { phone },
      {
        $set: {
          full_name: fullName,
          first_name: firstName,
          email,
          phone,
          lang: ['es', 'en', 'fr'].includes(body.lang) ? body.lang : 'es',
          consent: { privacy: true, whatsapp: true, at: now, version: 'v1' },
          state: state || null,
          channel,
          request: 'seytu_membership',
          link,
          status: whatsapp.status === 'sent' || whatsapp.status === 'recently_sent' ? 'whatsapp_sent' : 'link_created',
          whatsapp,
          updated_at: now,
        },
        $setOnInsert: { token, created_at: now, opened_count: 0 },
      },
      { upsert: true }
    );

    res.status(201).json({ ok: true, link, token, first_name: firstName, whatsapp_status: whatsapp.status });
  } catch (err) {
    console.error('complete-profile.js (omnilife_family) error:', err && err.message);
    res.status(500).json({ error: 'No pudimos generar tu enlace en este momento. Intenta de nuevo en unos minutos.' });
  }
}
