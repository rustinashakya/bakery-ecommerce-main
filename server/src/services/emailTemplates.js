import { formatNPR } from '../utils/helpers.js';
import { peekSettings } from './settings.service.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Store name / pickup address come from StoreSettings (SPEC §17.1); orders use their own snapshot.
const storeName = () => peekSettings().storeName;
const pickupAddress = () => peekSettings().pickupAddress;

function layout(title, bodyHtml) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#FAF7F2;font-family:Helvetica,Arial,sans-serif;color:#1F1916;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF7F2;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #EAE2D6;border-radius:12px;">
<tr><td style="padding:24px 28px;border-bottom:3px solid #C85A32;"><span style="font-family:Georgia,serif;font-size:22px;color:#1F1916;">${esc(storeName())}</span></td></tr>
<tr><td style="padding:24px 28px;font-size:15px;line-height:1.6;">${bodyHtml}</td></tr>
<tr><td style="padding:16px 28px;font-size:12px;color:#7a6e66;border-top:1px solid #EAE2D6;">${esc(storeName())} · ${esc(pickupAddress())} · This is an automated message.</td></tr>
</table></td></tr></table></body></html>`;
}

const vatLabel = (p) => {
  const pct = Math.round((p.taxRate ?? 0) * 10000) / 100;
  return p.pricesIncludeTax ? `VAT ${pct}% (included)` : `VAT ${pct}%`;
};

const button = (href, label) =>
  `<p style="margin:24px 0;"><a href="${esc(href)}" style="background:#C85A32;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;display:inline-block;font-weight:bold;">${esc(label)}</a></p>`;

export function welcomeTemplate({ name, shopUrl }) {
  const subject = `Welcome to ${storeName()}`;
  const html = layout(subject, `<h1 style="font-family:Georgia,serif;font-size:24px;margin:0 0 12px;">Welcome, ${esc(name)}!</h1>
<p>Thanks for joining ${esc(storeName())}. Fresh breads, pastries and celebration cakes are just a click away.</p>${button(shopUrl, 'Start shopping')}`);
  const text = `Welcome, ${name}!\nThanks for joining ${storeName()}. Start shopping: ${shopUrl}`;
  return { subject, html, text };
}

export function emailVerificationTemplate({ name, verifyUrl }) {
  const subject = `Welcome to ${storeName()} — confirm your email`;
  const html = layout(subject, `<h1 style="font-family:Georgia,serif;font-size:24px;margin:0 0 12px;">Welcome, ${esc(name)}!</h1>
<p>Thanks for joining ${esc(storeName())}. Please confirm your email address. This link expires in 24 hours.</p>${button(verifyUrl, 'Confirm email')}
<p style="font-size:13px;color:#7a6e66;">If you didn't create this account, you can ignore this email.</p>`);
  const text = `Welcome, ${name}!\nThanks for joining ${storeName()}. Confirm your email (expires in 24 hours): ${verifyUrl}\nIf you didn't create this account, ignore this email.`;
  return { subject, html, text };
}

export function passwordResetTemplate({ name, resetUrl }) {
  const subject = `Reset your ${storeName()} password`;
  const html = layout(subject, `<h1 style="font-family:Georgia,serif;font-size:22px;margin:0 0 12px;">Password reset</h1>
<p>Hi ${esc(name)}, we received a request to reset your password. This link expires in 30 minutes.</p>${button(resetUrl, 'Reset password')}
<p style="font-size:13px;color:#7a6e66;">If you didn't request this, you can ignore this email.</p>`);
  const text = `Hi ${name},\nReset your password (expires in 30 minutes): ${resetUrl}\nIf you didn't request this, ignore this email.`;
  return { subject, html, text };
}

function itemsTable(order) {
  const rows = order.items
    .map((i) => {
      const opts = [i.variantLabel, i.flavor, i.sponge, i.frosting].filter(Boolean).map(esc).join(' · ');
      const insc = i.inscription
        ? `<div style="margin-top:6px;padding:6px 10px;background:#FDF1EA;border-left:3px solid #C85A32;font-size:13px;"><strong>Inscription:</strong> “${esc(i.inscription)}”</div>`
        : '';
      return `<tr><td style="padding:10px 0;border-bottom:1px solid #EAE2D6;"><strong>${esc(i.name)}</strong> × ${i.quantity}<div style="font-size:13px;color:#7a6e66;">${opts}</div>${insc}</td>
<td style="padding:10px 0;border-bottom:1px solid #EAE2D6;text-align:right;white-space:nowrap;">${formatNPR(i.lineTotal)}</td></tr>`;
    })
    .join('');
  const p = order.pricing;
  const line = (label, value) =>
    `<tr><td style="padding:4px 0;">${label}</td><td style="padding:4px 0;text-align:right;">${value}</td></tr>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;">${rows}
${line('Subtotal', formatNPR(p.subtotal))}
${p.discount ? line(`Discount${p.couponCode ? ` (${esc(p.couponCode)})` : ''}`, `− ${formatNPR(p.discount)}`) : ''}
${line(vatLabel(p), formatNPR(p.tax))}
${line('Delivery', p.deliveryFee ? formatNPR(p.deliveryFee) : 'Free')}
<tr><td style="padding:8px 0;font-weight:bold;border-top:2px solid #1F1916;">Total</td><td style="padding:8px 0;text-align:right;font-weight:bold;border-top:2px solid #1F1916;">${formatNPR(p.total)}</td></tr></table>`;
}

function fulfillmentBlock(order) {
  const f = order.fulfillment;
  const where =
    f.type === 'delivery' && f.address
      ? `${esc(f.address.fullName)}, ${esc(f.address.street)}, ${esc(f.address.area)}, ${esc(f.address.city)}${f.address.landmark ? ` (${esc(f.address.landmark)})` : ''}`
      : esc(f.pickupLocation || pickupAddress());
  return `<p><strong>${f.type === 'delivery' ? 'Local delivery' : 'Pickup'}</strong> on <strong>${esc(f.scheduledDate)}</strong>, ${esc(f.timeSlot)}<br>${where}</p>`;
}

export function orderConfirmationTemplate({ order, orderUrl }) {
  const subject = `Order ${order.orderNumber} confirmed — ${storeName()}`;
  const html = layout(subject, `<h1 style="font-family:Georgia,serif;font-size:22px;margin:0 0 8px;">Thank you for your order!</h1>
<p>Order <strong>${esc(order.orderNumber)}</strong> · Payment: ${esc(order.paymentMethod)} (${esc(order.paymentStatus)})</p>
${fulfillmentBlock(order)}${itemsTable(order)}${button(orderUrl, 'View your order')}`);
  const text = [
    `Thank you for your order ${order.orderNumber}.`,
    `${order.fulfillment.type} on ${order.fulfillment.scheduledDate} ${order.fulfillment.timeSlot}`,
    ...order.items.map((i) => `- ${i.name} (${i.variantLabel}) x${i.quantity}: ${formatNPR(i.lineTotal)}${i.inscription ? ` | Inscription: "${i.inscription}"` : ''}`),
    `Total: ${formatNPR(order.pricing.total)} · Payment: ${order.paymentMethod} (${order.paymentStatus})`,
    `View: ${orderUrl}`,
  ].join('\n');
  return { subject, html, text };
}

export function orderStatusUpdateTemplate({ order, orderUrl, note, variant }) {
  let heading = `Your order is now ${order.status}`;
  if (variant === 'paymentReceived') heading = 'Payment received';
  if (variant === 'refundProcessed') heading = 'Refund processed';
  const subject = `${heading} — ${order.orderNumber}`;
  const timeline = (order.statusHistory || [])
    .map((h) => `<li>${esc(h.status)} — ${esc(new Date(h.at).toISOString().replace('T', ' ').slice(0, 16))} UTC${h.note ? ` · ${esc(h.note)}` : ''}</li>`)
    .join('');
  const html = layout(subject, `<h1 style="font-family:Georgia,serif;font-size:22px;margin:0 0 8px;">${esc(heading)}</h1>
<p>Order <strong>${esc(order.orderNumber)}</strong> · Status: <strong>${esc(order.status)}</strong> · Payment: ${esc(order.paymentStatus)}</p>
${note ? `<p style="padding:8px 12px;background:#F3F7F4;border-left:3px solid #3D6B52;">${esc(note)}</p>` : ''}
<ul style="padding-left:18px;font-size:13px;color:#4a403a;">${timeline}</ul>${button(orderUrl, 'View your order')}`);
  const text = `${heading}\nOrder ${order.orderNumber} · Status: ${order.status} · Payment: ${order.paymentStatus}\n${note ? `Note: ${note}\n` : ''}View: ${orderUrl}`;
  return { subject, html, text };
}
