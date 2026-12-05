export function commerceError(status, code, message) {
  const error = new Error(message); error.status = status; error.code = code; return error;
}
export function checkedMoney(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw commerceError(400, 'INVALID_AMOUNT', 'The calculated amount exceeds supported limits.');
  return value;
}

export function orderCancellationUnavailable() {
  return commerceError(410, 'ORDER_CANCELLATION_UNAVAILABLE', 'Contact Tap & Wrap on WhatsApp to request an order change or cancellation.');
}
