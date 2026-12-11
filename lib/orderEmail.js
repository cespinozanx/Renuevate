// lib/orderEmail.js  (Fix 268)
// Aviso por correo de cada venta confirmada (HTML), enviado con Resend
// (https://resend.com) por HTTPS -- sin dependencias nuevas. Vive en lib/ (no
// cuenta como funcion de Vercel). Si no hay RESEND_API_KEY no se envia nada y
// la venta igual queda registrada en Mongo (coleccion orders).
//
// Variables (Vercel > Environment Variables, Production):
//   RESEND_API_KEY        llave de Resend (Sensitive)
//   ORDER_NOTIFY_EMAIL    correo(s) que reciben el aviso de venta (separados por coma)
//   ORDER_EMAIL_FROM      opcional. Default "Renuevate <onboarding@resend.dev>"
//                         (sin dominio propio Resend solo entrega a tu propio correo de cuenta)
//
// Nunca incluye datos de tarjeta: Renuevate no los recibe (pago hospedado por Clip).

function esc(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function mxn(n) {
  return '$' + Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' MXN';
}
function cancunDate(d) {
  try {
    return new Date(d).toLocaleString('es-MX', { timeZone: 'America/Cancun', dateStyle: 'full', timeStyle: 'short' });
  } catch (e) { return new Date(d).toISOString(); }
}
function orderNo(order) {
  return order._sample ? 'RNV-MUESTRA' : 'RNV-' + String(order._id || '').slice(-8).toUpperCase();
}
function addressLines(a) {
  if (!a) return ['Sin dirección registrada'];
  const l1 = [a.street, a.ext_no ? '#' + a.ext_no : null, a.int_no ? 'Int. ' + a.int_no : null].filter(Boolean).join(' ');
  return [
    a.recipient_name ? a.recipient_name + (a.label ? ' (' + a.label + ')' : '') : a.label,
    l1,
    [a.neighborhood, a.city].filter(Boolean).join(', '),
    [a.state, a.zip ? 'C.P. ' + a.zip : null].filter(Boolean).join(', '),
    a.phone ? 'Tel. ' + a.phone : null,
    a.references ? 'Ref.: ' + a.references : null,
  ].filter(Boolean);
}

function buildOrderEmail(order) {
  const isTest = order.payment_env === 'test';
  const envBadge = isTest
    ? '<span style="background:#FFF1D6;color:#8A5300;border:1px solid #F5C97A;border-radius:999px;padding:4px 12px;font-size:12px;font-weight:700;">VENTA DE PRUEBA (sandbox)</span>'
    : '<span style="background:#E3F4E8;color:#1E6B3A;border:1px solid #B9E0C6;border-radius:999px;padding:4px 12px;font-size:12px;font-weight:700;">VENTA REAL (producción)</span>';
  const rows = (order.items || []).map((it) => `
      <tr>
        <td style="padding:10px 8px;border-bottom:1px solid #EEE8F5;font-size:14px;color:#1E1E1E;">${esc(it.name)}<div style="font-size:12px;color:#7A7A7A;">${esc(it.sku)}</div></td>
        <td style="padding:10px 8px;border-bottom:1px solid #EEE8F5;font-size:14px;text-align:center;">${esc(it.qty)}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #EEE8F5;font-size:14px;text-align:right;white-space:nowrap;">${mxn(it.unit_price)}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #EEE8F5;font-size:14px;text-align:right;white-space:nowrap;font-weight:700;">${mxn(Number(it.unit_price) * Number(it.qty))}</td>
      </tr>`).join('');
  const cust = order.customer_snapshot || {};
  const addr = addressLines(order.ship_to).map(esc).join('<br>');
  const no = orderNo(order);
  const subject = `${isTest ? '[PRUEBA] ' : ''}Nueva venta ${no} · ${mxn(order.total)}`;
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#F4F1F8;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F1F8;padding:24px 0;"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border-radius:14px;overflow:hidden;box-shadow:0 6px 24px rgba(60,30,100,.08);">
  <tr><td style="background:#6B3FA0;padding:22px 28px;color:#fff;">
    <div style="font-family:Georgia,serif;font-size:24px;letter-spacing:3px;">RENU<span style="color:#E9C979;font-style:italic;">É</span>VATE</div>
    <div style="font-size:13px;opacity:.85;margin-top:4px;">Aviso de venta confirmada</div>
  </td></tr>
  <tr><td style="padding:24px 28px 8px;">
    <div style="margin-bottom:12px;">${envBadge}</div>
    <div style="font-size:22px;font-weight:700;color:#1E1E1E;">¡Te compraron! ${esc(no)}</div>
    <div style="font-size:13px;color:#7A7A7A;margin-top:4px;">${esc(cancunDate(order.created_at))} (hora Cancún)</div>
  </td></tr>
  <tr><td style="padding:8px 28px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
      <tr style="background:#F7F3FC;">
        <th align="left" style="padding:9px 8px;font-size:12px;color:#5A2F8F;">Producto</th>
        <th style="padding:9px 8px;font-size:12px;color:#5A2F8F;">Cant.</th>
        <th align="right" style="padding:9px 8px;font-size:12px;color:#5A2F8F;">Precio</th>
        <th align="right" style="padding:9px 8px;font-size:12px;color:#5A2F8F;">Importe</th>
      </tr>${rows}
      <tr><td colspan="3" align="right" style="padding:14px 8px 4px;font-size:15px;font-weight:700;">Total cobrado</td>
          <td align="right" style="padding:14px 8px 4px;font-size:17px;font-weight:700;color:#6B3FA0;white-space:nowrap;">${mxn(order.total)}</td></tr>
    </table>
  </td></tr>
  <tr><td style="padding:16px 28px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td valign="top" width="50%" style="padding-right:10px;">
        <div style="font-size:12px;font-weight:700;color:#5A2F8F;letter-spacing:1px;margin-bottom:6px;">CLIENTE</div>
        <div style="font-size:14px;color:#1E1E1E;line-height:1.5;">${esc(cust.name || 'Sin nombre')}<br>${esc(cust.email || '')}</div>
      </td>
      <td valign="top" width="50%" style="padding-left:10px;">
        <div style="font-size:12px;font-weight:700;color:#5A2F8F;letter-spacing:1px;margin-bottom:6px;">ENVIAR A</div>
        <div style="font-size:14px;color:#1E1E1E;line-height:1.5;">${addr}</div>
      </td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:8px 28px 22px;">
    <div style="background:#FBFAF8;border:1px solid #ECE8E2;border-radius:10px;padding:14px 16px;font-size:13px;color:#3D3D3D;line-height:1.7;">
      <b>Comprobante de pago</b><br>
      Procesador: Clip (página de pago segura, https)<br>
      Recibo Clip: <b>${esc(order.clip_receipt_no || 'pendiente')}</b><br>
      Referencia Clip: ${esc(order.clip_payment_request_id || '')}<br>
      Ambiente: <b>${isTest ? 'PRUEBA (no se cobró dinero real)' : 'PRODUCCIÓN'}</b><br>
      <span style="color:#7A7A7A;">Renuévate no recibe ni guarda datos de la tarjeta.</span>
    </div>
  </td></tr>
  <tr><td style="background:#F7F3FC;padding:14px 28px;font-size:12px;color:#7A7A7A;">Entrega estimada: 4 días hábiles. Este aviso se generó automáticamente al confirmarse el pago.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html, orderNo: no };
}

// Fix 274: proveedores de correo, en este orden (el primero configurado gana):
//   1) Gmail SMTP  GMAIL_USER + GMAIL_APP_PASSWORD (contrasena de aplicacion de Google, 16 letras).
//                  Gratis, sin terceros; se envia desde ese Gmail. Limite de Google ~500/dia.
//   2) Brevo       BREVO_API_KEY + ORDER_EMAIL_FROM (remitente verificado)
//   3) Resend      RESEND_API_KEY (sin dominio propio solo entrega al dueno de la cuenta)
// Destinatarios del aviso interno: ORDER_NOTIFY_EMAIL (TO) y ORDER_NOTIFY_BCC (copia oculta).
// Correo al cliente: al email de su cuenta (customer_snapshot.email); se apaga con CUSTOMER_EMAIL=off.
function emailList(v) { return String(v || '').split(',').map((s) => s.trim()).filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)); }

function mailProvider() {
  if ((process.env.GMAIL_USER || '').trim() && (process.env.GMAIL_APP_PASSWORD || '').trim()) return 'gmail';
  if ((process.env.BREVO_API_KEY || '').trim()) return 'brevo';
  if ((process.env.RESEND_API_KEY || '').trim()) return 'resend';
  return null;
}

async function deliver({ to, bcc, subject, html, replyTo }) {
  const provider = mailProvider();
  if (!provider) return { sent: false, reason: 'not_configured' };
  bcc = (bcc || []).filter((x) => !to.includes(x));
  try {
    if (provider === 'gmail') {
      const nodemailer = require('nodemailer');
      const user = process.env.GMAIL_USER.trim();
      const tx = nodemailer.createTransport({
        host: 'smtp.gmail.com', port: 465, secure: true,
        auth: { user, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, '') },
        connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10000,
      });
      const info = await tx.sendMail({ from: { name: 'Renuévate', address: user }, to, bcc: bcc.length ? bcc : undefined, replyTo, subject, html });
      return { sent: true, provider, id: info && info.messageId ? String(info.messageId) : null };
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    try {
      let r;
      if (provider === 'brevo') {
        const from = (process.env.ORDER_EMAIL_FROM || '').trim();
        const m = from.match(/^(.*)<([^>]+)>$/);
        const sender = m ? { name: m[1].trim() || 'Renuévate', email: m[2].trim() } : { name: 'Renuévate', email: from };
        if (!sender.email) return { sent: false, provider, reason: 'missing_ORDER_EMAIL_FROM' };
        r = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST', signal: ctrl.signal, redirect: 'error',
          headers: { 'api-key': process.env.BREVO_API_KEY.trim(), 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ sender, to: to.map((email) => ({ email })), ...(bcc.length ? { bcc: bcc.map((email) => ({ email })) } : {}), subject, htmlContent: html }),
        });
      } else {
        r = await fetch('https://api.resend.com/emails', {
          method: 'POST', signal: ctrl.signal, redirect: 'error',
          headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: (process.env.ORDER_EMAIL_FROM || 'Renuevate <onboarding@resend.dev>').trim(), to, ...(bcc.length ? { bcc } : {}), subject, html }),
        });
      }
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { sent: false, provider, reason: 'http_' + r.status, detail: String((j && (j.message || j.name || j.code)) || '').slice(0, 160) };
      return { sent: true, provider, id: j && (j.id || j.messageId) ? String(j.id || j.messageId) : null };
    } finally { clearTimeout(t); }
  } catch (e) {
    const code = e && (e.responseCode || e.code);
    if (provider === 'gmail' && (code === 535 || code === 'EAUTH')) return { sent: false, provider, reason: 'gmail_auth', detail: 'Google rechazo el usuario o la contrasena de aplicacion' };
    return { sent: false, provider, reason: e && e.name === 'AbortError' ? 'timeout' : 'network', detail: String(code || (e && e.message) || '').slice(0, 120) };
  }
}

function addBusinessDays(d, n) {
  const x = new Date(d.getTime());
  while (n > 0) { x.setUTCDate(x.getUTCDate() + 1); const wd = x.getUTCDay(); if (wd !== 0 && wd !== 6) n--; }
  return x;
}
function etaText(order) {
  const paid = new Date(order.paid_at || order.created_at || Date.now());
  const local = new Date(paid.getTime() - 5 * 3600 * 1000); // Cancun UTC-5
  const eta = addBusinessDays(local, local.getUTCHours() >= 14 ? 5 : 4);
  return eta.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

// Fix 274: correo de confirmacion para el cliente (sin datos internos).
function buildCustomerEmail(order) {
  const isTest = order.payment_env === 'test';
  const cust = order.customer_snapshot || {};
  const first = String(cust.name || '').trim().split(/\s+/)[0] || '';
  const no = orderNo(order);
  const site = (process.env.SITE_URL || 'https://renuevatehoy.vercel.app').replace(/\/+$/, '');
  const wa = String(process.env.WHATSAPP_NUMBER || '').replace(/\D/g, '');
  const rows = (order.items || []).map((it) => `
      <tr><td style="padding:10px 0;border-bottom:1px solid #EEE8F5;font-size:14px;color:#1E1E1E;">${esc(it.name)} <span style="color:#7A7A7A;">×${esc(it.qty)}</span></td>
          <td align="right" style="padding:10px 0;border-bottom:1px solid #EEE8F5;font-size:14px;white-space:nowrap;">${mxn(Number(it.unit_price) * Number(it.qty))}</td></tr>`).join('');
  const addr = addressLines(order.ship_to).map(esc).join('<br>');
  const subject = `${isTest ? '[PRUEBA] ' : ''}¡Gracias por tu compra! Pedido ${no}`;
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#F4F1F8;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F1F8;padding:24px 0;"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:14px;overflow:hidden;">
  <tr><td style="background:#6B3FA0;padding:22px 28px;color:#fff;">
    <div style="font-family:Georgia,serif;font-size:24px;letter-spacing:3px;">RENU<span style="color:#E9C979;font-style:italic;">É</span>VATE</div>
  </td></tr>
  <tr><td style="padding:26px 28px 6px;">
    ${isTest ? '<div style="background:#FFF1D6;color:#8A5300;border-radius:8px;padding:8px 12px;font-size:12px;font-weight:700;margin-bottom:14px;">Compra de prueba: no se cobró dinero real.</div>' : ''}
    <div style="font-size:22px;font-weight:700;color:#1E1E1E;">¡Gracias${first ? ', ' + esc(first) : ''}! Tu pedido está confirmado</div>
    <div style="font-size:14px;color:#5E5E5E;margin-top:6px;">Pedido <b>${esc(no)}</b> · ${esc(cancunDate(order.paid_at || order.created_at))}</div>
  </td></tr>
  <tr><td style="padding:14px 28px 0;">
    <div style="background:#F7F3FC;border-radius:10px;padding:14px 16px;font-size:14px;color:#3D2266;">Llega aproximadamente el <b>${esc(etaText(order))}</b>.</div>
  </td></tr>
  <tr><td style="padding:16px 28px 4px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}
      <tr><td style="padding:14px 0 0;font-size:15px;font-weight:700;">Total pagado</td>
          <td align="right" style="padding:14px 0 0;font-size:17px;font-weight:700;color:#6B3FA0;white-space:nowrap;">${mxn(order.total)}</td></tr>
    </table>
  </td></tr>
  <tr><td style="padding:18px 28px 6px;">
    <div style="font-size:12px;font-weight:700;color:#5A2F8F;letter-spacing:1px;margin-bottom:6px;">SE ENVÍA A</div>
    <div style="font-size:14px;color:#1E1E1E;line-height:1.5;">${addr}</div>
  </td></tr>
  <tr><td style="padding:12px 28px 6px;font-size:13px;color:#5E5E5E;line-height:1.6;">
    Pago procesado de forma segura por Clip. Recibo: <b>${esc(order.clip_receipt_no || 'en proceso')}</b>.
  </td></tr>
  <tr><td style="padding:16px 28px 24px;">
    <a href="${site}/" style="display:inline-block;background:#6B3FA0;color:#fff;text-decoration:none;border-radius:8px;padding:12px 20px;font-size:14px;font-weight:700;">Ver mis pedidos</a>
    ${wa ? `<a href="https://wa.me/${wa}?text=${encodeURIComponent('Hola, tengo una duda sobre mi pedido ' + no)}" style="display:inline-block;margin-left:8px;background:#25D366;color:#fff;text-decoration:none;border-radius:8px;padding:12px 20px;font-size:14px;font-weight:700;">Ayuda por WhatsApp</a>` : ''}
  </td></tr>
  <tr><td style="background:#F7F3FC;padding:14px 28px;font-size:12px;color:#7A7A7A;">Recibiste este correo porque compraste en Renuévate. Guárdalo como comprobante de tu pedido.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html };
}

// Aviso interno (TO/BCC) + confirmacion al cliente. Devuelve el resultado de ambos.
async function sendOrderNotification(order, opts = {}) {
  const to = emailList(process.env.ORDER_NOTIFY_EMAIL);
  const bcc = emailList(process.env.ORDER_NOTIFY_BCC);
  let result;
  if (!to.length) result = { sent: false, reason: 'not_configured' };
  else { const { subject, html } = buildOrderEmail(order); result = await deliver({ to, bcc, subject, html }); }
  const custEmail = emailList(order.customer_snapshot && order.customer_snapshot.email)[0];
  if (opts.customer !== false && custEmail && String(process.env.CUSTOMER_EMAIL || 'on').toLowerCase() !== 'off') {
    const c = buildCustomerEmail(order);
    result.customer = await deliver({ to: [custEmail], subject: c.subject, html: c.html, replyTo: to[0] });
  }
  return result;
}

module.exports = { buildOrderEmail, buildCustomerEmail, sendOrderNotification, mailProvider, orderNo, addressLines };
