export type InputSource = 'camera' | 'usb' | 'manual';
export const couponPattern = /^VX-[A-F0-9]{24}$/;

export function normalizeCoupon(value: string) {
  const code = value.trim().toUpperCase();
  return couponPattern.test(code) ? code : null;
}

export function createCouponInput(verify: (code: string) => void, invalid: () => void) {
  return (source: InputSource, value: string) => {
    const code = normalizeCoupon(value);
    if (code) verify(code);
    else if (source !== 'manual' || value.trim().length >= 27) invalid();
  };
}
