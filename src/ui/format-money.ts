import type { Locale } from './words';

export function formatAzn(minorUnits: number | string, locale: Locale) {
  const value = BigInt(minorUnits);
  const fraction = new Intl.NumberFormat(locale, {
    minimumIntegerDigits: 2,
    useGrouping: false,
  }).format(value % 100n);
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'AZN',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .formatToParts(value / 100n)
    .map((part) => (part.type === 'fraction' ? fraction : part.value))
    .join('');
}
