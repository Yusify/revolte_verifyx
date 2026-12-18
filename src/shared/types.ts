export type Role = 'super_admin' | 'business_admin' | 'cashier';
export type User = {
  id: string;
  email: string;
  name: string;
  role: Role;
  business_id: string | null;
  business_name: string | null;
};
export type Account = Omit<User, 'business_name'> & { enabled: boolean };
export type Business = { id: string; name: string; enabled: boolean };
export type CouponStatus = 'active' | 'redeemed' | 'expired';
export type Coupon = {
  id: string;
  business_id: string;
  business: string;
  discount: number;
  is_test: boolean;
  status: CouponStatus;
  created_at: string;
  expires_at: string;
};
export type Redemption = {
  coupon_id: string;
  business: string;
  cashier: string;
  discount: number;
  is_test: boolean;
  redeemed_at: string;
};
export type BillAmounts = { bill_amount: number; discount_amount: number; amount_to_pay: number };
export type BillPreview = BillAmounts & { discount: number };
export type Receipt = BillPreview & {
  business: string;
  is_test: boolean;
  redeemed_at: string;
  reference: string;
  coupon_last4: string;
};
export type Page<T> = { items: T[]; hasMore: boolean };
export type Analytics = {
  counts: Record<CouponStatus | 'total', number>;
  daily: { day: string; count: number }[];
  businesses: { id: string; name: string; total: number; redeemed: number }[];
};
export type BusinessFinancials = {
  id: string;
  name: string;
  redemptions: number;
  recorded_bills: number;
  total_bill_amount: string | null;
  total_discount_amount: string | null;
  average_bill_amount: string | null;
};
