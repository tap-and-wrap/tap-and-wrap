const unitLimit = 20;
const pendingChoiceLimit = 20;
export const extraSource = row => row.kind + ':' + row.id;

export function extraIncrementProblem(item, current, other, configuration, hostQuantity) {
  if (item.stockLimit != null && (current + 1) * hostQuantity > item.stockLimit)
    return item.stockLimit === 1 ? 'Only 1 of this item is currently available.' : 'Only ' + item.stockLimit + ' of this item are currently available.';
  if (item.available === false) return 'This extra is unavailable for the current number of boxes.';
  const perSource = item.sharedMaxQuantity == null ? 0 : other
    .filter(row => extraSource(row) === extraSource(item)).reduce((sum, row) => sum + row.quantity, 0);
  const limit = Math.min(item.maxQuantity ?? unitLimit, item.sharedMaxQuantity ?? unitLimit);
  if (current + perSource >= limit) return limit === 1 ? 'You can add 1 unit of this extra per box.'
    : 'You can add up to ' + limit + ' units of this extra per box.';
  if (other.length >= (configuration.maxRows ?? 20)) return 'You’ve reached the maximum number of different extras.';
  if (item.priceState === 'pending' && other.filter(row => row.priceState === 'pending').length >= pendingChoiceLimit)
    return 'Your order can include up to ' + pendingChoiceLimit + ' extras requiring price confirmation.';
  if (current + other.reduce((sum, row) => sum + row.quantity, 0) >= configuration.maxPerBox)
    return 'You’ve reached the maximum of ' + configuration.maxPerBox + ' extras per box.';
  return null;
}
