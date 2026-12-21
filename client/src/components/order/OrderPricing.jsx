import PriceBreakdown from '../cart/PriceBreakdown';

/** Adapts an Order's stored `pricing` (contract §2.8) to the PriceBreakdown component. */
export default function OrderPricing({ order }) {
  const p = order.pricing || {};
  return (
    <PriceBreakdown
      showDeliveryNote={false}
      couponCode={p.couponCode}
      pricing={{ ...p, fulfillmentType: order.fulfillment?.type, taxableAmount: p.taxableAmount ?? (p.subtotal || 0) - (p.discount || 0) }}
    />
  );
}
