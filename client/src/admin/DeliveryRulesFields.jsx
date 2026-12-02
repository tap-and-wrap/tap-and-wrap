export const emptyDeliveryRules = { sameDay: false, tomorrow: false, scheduled: false, cutoff: '', preparationDays: 0, madeToOrderDays: 0, horizonDays: 30, destinations: [], unavailableDates: '' };

export default function DeliveryRulesFields({ enabled, rules, governorates, onEnabled, onChange }) {
  const update = (key, value) => onChange({ ...rules, [key]: value });
  return <fieldset className="admin-form-fields">
    <legend>Delivery scheduling</legend>
    <label className="v11-delivery-toggle"><input type="checkbox" checked={enabled} onChange={event => onEnabled(event.target.checked)}/>Use configured scheduling rules</label>
    {!enabled ? <p>Customers can request a date. The store confirms timing separately.</p> : <>
      <div className="admin-form-grid">
        {[['sameDay', 'Same-day delivery'], ['tomorrow', 'Tomorrow'], ['scheduled', 'Future dates']].map(([key, label]) => <label className="v11-delivery-toggle" key={key}><input type="checkbox" checked={rules[key]} onChange={event => update(key, event.target.checked)}/>{label}</label>)}
        {rules.sameDay && <label>Same-day cutoff (Cairo time)<input name="cutoff" type="time" required value={rules.cutoff} onChange={event => update('cutoff', event.target.value)}/></label>}
        {[['preparationDays', 'Minimum preparation days', 0], ['madeToOrderDays', 'Preparation days for made-to-order items', 0], ['horizonDays', 'Scheduling horizon in days', 2]].map(([key, label, min]) =>
          <label key={key}>{label}<input name={key} type="number" min={min} max="90" required value={rules[key]} onChange={event => update(key, event.target.value)}/></label>)}
      </div>
      <fieldset data-validation-field="destinations" tabIndex={-1}><legend>Supported governorates</legend>
        <button className="admin-button admin-button-secondary" type="button" onClick={() => update('destinations', governorates.map(area => area.id))}>Select all governorates</button>
        <div className="admin-delivery-destinations">{governorates.map(area => <label className="v11-delivery-toggle" key={area.id}><input type="checkbox" checked={rules.destinations.includes(area.id)}
          onChange={event => update('destinations', event.target.checked ? [...rules.destinations, area.id] : rules.destinations.filter(id => id !== area.id))}/>{area.name}</label>)}</div>
      </fieldset>
      <label>Unavailable dates (YYYY-MM-DD, one per line)<textarea name="unavailableDates" rows="4" value={rules.unavailableDates} onChange={event => update('unavailableDates', event.target.value)}/></label>
    </>}
  </fieldset>;
}
