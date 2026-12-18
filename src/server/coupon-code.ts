import { randomBytes } from 'node:crypto';

export const randomCoupon = () => `VX-${randomBytes(12).toString('hex').toUpperCase()}`;
