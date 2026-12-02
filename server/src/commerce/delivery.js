import { z } from 'zod';
import { GOVERNORATES } from './promotions.js';
import { commerceError } from './errors.js';

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric',
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateOnly = z.iso.date();
export const deliveryInput = z.object({ method: z.enum(['same_day', 'tomorrow', 'scheduled']), date: dateOnly }).strict();
export const deliveryRules = z.object({
  sameDay: z.boolean(), tomorrow: z.boolean(), scheduled: z.boolean(),
  cutoff: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).nullable(),
  preparationDays: z.number().int().min(0).max(90),
  madeToOrderDays: z.number().int().min(0).max(90),
  horizonDays: z.number().int().min(2).max(90),
  destinations: z.array(z.enum(GOVERNORATES.map(area => area.id))).min(1).max(GOVERNORATES.length),
  unavailableDates: z.array(dateOnly).max(180),
}).strict().superRefine((value, ctx) => {
  if (value.sameDay && !value.cutoff) ctx.addIssue({ code: 'custom', path: ['cutoff'], message: 'Enter a Cairo cutoff for same-day delivery.' });
  if (Math.max(value.preparationDays, value.madeToOrderDays) > value.horizonDays)
    ctx.addIssue({ code: 'custom', path: ['horizonDays'], message: 'The horizon must cover the preparation time.' });
});

export function deliveryChoices(governorate, rules, lines, now = new Date()) {
  const parts = Object.fromEntries(clock.formatToParts(now).map(({ type, value }) => [type, value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const dates = [];
  if (!governorate || rules && !rules.destinations.includes(governorate)) return dates;
  const madeToOrder = lines.some(line => line.inventoryClaims?.some(claim => claim.mode === 'made_to_order'));
  const lead = rules ? Math.max(rules.preparationDays, madeToOrder ? rules.madeToOrderDays : 0) : 0;
  // UTC is used only to increment a Cairo calendar date, independent of DST.
  for (let offset = lead; offset <= (rules?.horizonDays ?? 30); offset++) {
    const instant = new Date(`${today}T00:00:00Z`);
    instant.setUTCDate(instant.getUTCDate() + offset);
    const date = instant.toISOString().slice(0, 10);
    if (rules?.unavailableDates.includes(date)) continue;
    if (offset === 0 && rules && (!rules.sameDay || `${parts.hour}:${parts.minute}` >= rules.cutoff)) continue;
    if (offset === 1 && rules && !rules.tomorrow) continue;
    if (offset >= 2 && rules && !rules.scheduled) continue;
    dates.push({ date, method: offset === 0 ? 'same_day' : offset === 1 ? 'tomorrow' : 'scheduled' });
  }
  return dates;
}

export function resolveDelivery(input, governorate, configuration, lines) {
  const rules = configuration?.deliveryRules;
  if (rules && governorate && !rules.destinations.includes(governorate))
    throw commerceError(409, 'DELIVERY_DESTINATION_UNAVAILABLE', 'Delivery is unavailable for this governorate.');
  const choices = deliveryChoices(governorate, rules, lines);
  if (!input) return { choices, selection: null };
  if (!choices.some(choice => choice.method === input.method && choice.date === input.date)) {
    const error = commerceError(409, 'DELIVERY_DATE_UNAVAILABLE', 'That delivery date is no longer available. Choose another date.');
    error.deliveryChoices = choices;
    throw error;
  }
  return { choices, selection: { ...input, governorate, state: 'requested', configurationRevision: configuration?.__v ?? null } };
}
