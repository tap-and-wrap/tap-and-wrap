import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, MessageCircle, Truck } from 'lucide-react';
import { commerceGet } from '../commerce/api.js';

const dateOptions = {
  sameDay: 'Same-day delivery for eligible orders',
  tomorrow: 'Tomorrow delivery',
  scheduled: 'Choose a preferred delivery date at checkout',
};

export default function ProductDelivery() {
  const [opened, setOpened] = useState(false);
  const policy = useQuery({
    queryKey: ['catalog','delivery-information'],
    queryFn: ({signal}) => commerceGet('/shipping', undefined, signal),
    enabled:opened,
    retry:false,
    staleTime:60_000,
  });
  const options = policy.data?.deliveryOptions;
  const dates = Object.entries(dateOptions).filter(([key]) => options?.[key]).map(([,label]) => label);
  const rates = policy.data?.rates;
  const fixed = Number.isSafeInteger(rates?.cairoGizaPiastres) && Number.isSafeInteger(rates?.otherGovernoratesPiastres);
  return <details onToggle={event => { if (event.currentTarget.open) setOpened(true); }}>
    <summary>Delivery</summary>
    <div className="product-delivery-info">
      <div><CalendarDays aria-hidden="true" size={20}/><section><h3>Request a date</h3>
        {dates.length > 0 && <ul>{dates.map(label => <li key={label}>{label}</li>)}</ul>}
        <p>{options ? dates.length > 0 ? 'Available dates depend on your gift and destination. The store confirms your request.' : 'Date requests are currently arranged with the store.' : 'Check your available options at checkout. When offered, you can request same-day, tomorrow or a preferred date. The store confirms your request.'}</p>
      </section></div>
      <div><MessageCircle aria-hidden="true" size={20}/><section><h3>Arrange with the store</h3><p>You can leave the date open and arrange delivery with Tap &amp; Wrap.</p></section></div>
      <div><Truck aria-hidden="true" size={20}/><section><h3>Delivery fee</h3><p>{fixed ? 'Your delivery fee is calculated at checkout after you choose your governorate.' : rates ? 'We’ll confirm the delivery fee with you on WhatsApp after you order.' : 'If checkout shows delivery as confirmed separately, we’ll confirm the fee on WhatsApp after you order.'}</p></section></div>
    </div>
  </details>;
}
