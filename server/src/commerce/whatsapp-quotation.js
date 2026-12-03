import { engravingCollectionAllowed } from '../engraving/payment-policy.js';
const money = value => `EGP ${(value / 100).toFixed(2)}`;
// Derived only from saved records. Opening the link never records send/delivery/acceptance.
export function whatsappQuotation(order, accounting) {
  if (order.accountingVersion === 2) {
    const lines = [`Tap & Wrap | Order #${order.orderNumber}`];
    for (const group of accounting?.groups || []) lines.push(`${group.label}: ${money(group.outstandingPiastres)} outstanding. ${!group.authorized ? 'Deferred until inspection, final design acceptance and payment authorization. Do not transfer this amount.' : group.method === 'cod' ? 'Cash at the agreed delivery / handoff. A commitment is not cash collected.' : 'Authorized InstaPay obligation. Transfer only its outstanding amount using your order reference.'}`);
    for (const charge of accounting?.charges || []) {
      if (charge.kind === 'pending_merchandise') {
        const item = charge.merchandise;
        const label = `${charge.label} × ${item.quantity} (for ${item.hostName})`;
        const method = charge.collectionMethod === 'cod' ? 'collect with delivery' : 'separate InstaPay payment';
        if (charge.state === 'offered') lines.push(`${label}: ${money(charge.unitPricePiastres)} each, ${money(charge.amountPiastres)} total, ${method}. Please confirm on WhatsApp before paying.`);
        else if (charge.state === 'accepted') lines.push(`${label}: ${money(charge.outstandingPiastres)} outstanding, ${method}.`);
        else if (charge.state === 'removed') lines.push(`${label}: removed from the order.`);
        else lines.push(`${label}: price or availability to be confirmed.`);
        continue;
      }
      lines.push(`${charge.label}: ${charge.state === 'accepted' ? `${money(charge.outstandingPiastres)} outstanding (${charge.collectionMethod})` : charge.state === 'offered' ? `${money(charge.amountPiastres)} proposed. Please confirm before paying.` : 'Pending customer agreement; not payable.'}`);
    }
    if (accounting?.amountDueNowPiastres > 0) lines.push(`Authorized InstaPay outstanding total: ${money(accounting.amountDueNowPiastres)}. Destination 01060673073. Submit proof against its payment obligation on your secure order page. Never pay deferred engraving or repeat a transfer after a failed response.`);
    lines.push(`Recorded collections: ${money(accounting?.collectedPiastres || 0)}. Recorded refunds: ${money(accounting?.refundedPiastres || 0)}.`);
    const text = lines.join('\n'), phone = String(order.customer?.phone || '').replace(/\D/g, '');
    return {text,url:/^201[0125][0-9]{8}$/.test(phone) ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : null,deliveryConfirmed:false};
  }
  if (!engravingCollectionAllowed(order)) {
    const text = `Tap & Wrap | Order #${order.orderNumber}\nEngraving service: ${money(order.totals.totalPiastres)}. Payment is not authorized. Do not transfer yet. Physical inspection and final design acceptance are required first.`;
    const phone = String(order.customer?.phone || '').replace(/\D/g, '');
    return { text, url: /^201[0125][0-9]{8}$/.test(phone) ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : null, deliveryConfirmed: false };
  }
  const lines = [`Tap & Wrap | Order #${order.orderNumber}`, `Merchandise: ${money(order.totals.totalPiastres)}`];
  for (const charge of accounting?.charges || []) {
    lines.push(`${charge.label}: ${charge.amountPiastres === null ? 'Pending confirmation' : charge.pricing === 'free' ? 'Explicitly free' : money(charge.amountPiastres)} (${charge.state}; quotation version ${charge.quotationVersion || 0})`);
    if (charge.allowedPaymentMethods?.length) lines.push(`Available payment: ${charge.allowedPaymentMethods.map(method => method === 'cod' ? 'Cash on Delivery' : 'InstaPay').join(' / ')}`);
  }
  lines.push(`Original merchandise payment: ${order.paymentMethod === 'cod' ? 'Cash on Delivery' : 'InstaPay'}.`);
  if (accounting) lines.push(`Recorded collections: ${money(accounting.collectedPiastres)}. Recorded refunds: ${money(accounting.refundedPiastres)}. Agreed outstanding: ${money(accounting.outstandingPiastres)}.`);
  lines.push('Please confirm the quoted amounts and payment method in WhatsApp. Additional charges become agreed only after your acceptance is recorded. Do not pay an unconfirmed charge.', 'After acceptance, agreed InstaPay payments go to 01060673073. Include your order reference. Payments are verified against the actual receiving account.', 'Tap & Wrap will contact you within 12 hours about pending delivery or quotations.');
  const text = lines.join('\n');
  const phone = String(order.customer?.phone || '').replace(/\D/g, '');
  return { text, url: /^201[0125][0-9]{8}$/.test(phone) ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : null, deliveryConfirmed: false };
}
