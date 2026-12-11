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

// Fix 269: destinatarios configurables (TO + BCC) y dos proveedores:
//   BREVO_API_KEY  (brevo.com) -> permite enviar a cualquier correo con un remitente verificado
//                                  (ORDER_EMAIL_FROM), sin dominio propio. Recomendado hoy.
//   RESEND_API_KEY (resend.com) -> sin dominio propio solo entrega al correo de la cuenta.
//   ORDER_NOTIFY_EMAIL  destinatario(s) principal(es), separados por coma
//   ORDER_NOTIFY_BCC    copia oculta, separados por coma
function emailList(v) { return String(v || '').split(',').map((s) => s.trim()).filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)); }

async function sendOrderNotification(order) {
  const to = emailList(process.env.ORDER_NOTIFY_EMAIL);
  const bcc = emailList(process.env.ORDER_NOTIFY_BCC).filter((x) => !to.includes(x));
  if (!to.length) return { sent: false, reason: 'not_configured' };
  const { subject, html } = buildOrderEmail(order);
  const brevo = (process.env.BREVO_API_KEY || '').trim();
  const resend = (process.env.RESEND_API_KEY || '').trim();
  if (!brevo && !resend) return { sent: false, reason: 'not_configured' };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    let r;
    if (brevo) {
      const from = (process.env.ORDER_EMAIL_FROM || '').trim();
      const m = from.match(/^(.*)<([^>]+)>$/);
      const sender = m ? { name: m[1].trim() || 'Renuévate', email: m[2].trim() } : { name: 'Renuévate', email: from };
      if (!sender.email) return { sent: false, reason: 'missing_ORDER_EMAIL_FROM' };
      r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST', signal: ctrl.signal, redirect: 'error',
        headers: { 'api-key': brevo, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ sender, to: to.map((email) => ({ email })), ...(bcc.length ? { bcc: bcc.map((email) => ({ email })) } : {}), subject, htmlContent: html }),
      });
    } else {
      r = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: ctrl.signal, redirect: 'error',
        headers: { Authorization: `Bearer ${resend}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: (process.env.ORDER_EMAIL_FROM || 'Renuevate <onboarding@resend.dev>').trim(), to, ...(bcc.length ? { bcc } : {}), subject, html }),
      });
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { sent: false, provider: brevo ? 'brevo' : 'resend', reason: 'http_' + r.status, detail: String((j && (j.message || j.name || j.code)) || '').slice(0, 160) };
    return { sent: true, provider: brevo ? 'brevo' : 'resend', id: j && (j.id || j.messageId) ? String(j.id || j.messageId) : null };
  } catch (e) {
    return { sent: false, reason: e && e.name === 'AbortError' ? 'timeout' : 'network' };
  } finally { clearTimeout(t); }
}

module.exports = { buildOrderEmail, sendOrderNotification, orderNo, addressLines };
