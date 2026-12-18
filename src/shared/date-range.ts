export function defaultFinancialRange() {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  now.setUTCDate(now.getUTCDate() - 29);
  return { from: now.toISOString().slice(0, 10), to };
}
