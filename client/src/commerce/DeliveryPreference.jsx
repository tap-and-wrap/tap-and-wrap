const labels = { same_day: 'Same-day delivery', tomorrow: 'Tomorrow', scheduled: 'Pick a date' };
const dateFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', dateStyle: 'long' });
const labelDate = date => dateFormatter.format(new Date(date + 'T00:00:00Z'));

export function RequestedDelivery({ delivery }) {
  if (!delivery?.date) return null;
  return <p className="order-delivery-date"><strong>{delivery.state === 'confirmed' ? 'Confirmed delivery' : 'Requested delivery'}</strong> · <time dateTime={delivery.date}>{labelDate(delivery.date)}</time>{delivery.state === 'requested' && ' · Awaiting store confirmation'}</p>;
}

export default function DeliveryPreference({ choices, value, onChange, disabled, loading, hasDestination }) {
  const choiceFor = method => choices.find(choice => choice.method === method);
  const scheduled = choices.filter(choice => choice.method === 'scheduled');
  const method = value?.method || '';
  return <fieldset className="checkout-delivery-preference" disabled={disabled}>
    <legend>Delivery preference</legend>
    <p>Tap &amp; Wrap will confirm the delivery date separately.</p>
    <label>Delivery option
      <select value={method} onChange={event => onChange(choiceFor(event.target.value) || null)}>
        <option value="">Arrange with the store</option>
        {Object.entries(labels).map(([key, label]) => <option key={key} value={key} disabled={!choiceFor(key)}>
          {label}{key !== 'scheduled' && choiceFor(key) ? ' · ' + labelDate(choiceFor(key).date) : ''}
        </option>)}
      </select>
    </label>
    {method === 'scheduled' && <label>Requested date
      <select value={value.date} onChange={event => onChange({ method: 'scheduled', date: event.target.value })}>
        {!scheduled.some(choice => choice.date === value.date) && <option value={value.date} disabled>{labelDate(value.date)}</option>}
        {scheduled.map(choice => <option key={choice.date} value={choice.date}>{labelDate(choice.date)}</option>)}
      </select>
    </label>}
    {loading && <p role="status">Checking delivery dates…</p>}
    {!choices.length && !loading && <p>{hasDestination ? 'No date choices are available for this order.' : 'Choose a governorate to check delivery dates.'}</p>}
  </fieldset>;
}
