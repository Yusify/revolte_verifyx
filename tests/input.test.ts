import assert from 'node:assert/strict';
import { test } from 'node:test';
import QRCode from 'qrcode';
import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from '@zxing/library';
import { createCouponInput, normalizeCoupon } from '../src/shared/coupon-input';

test('open-source generation and decoding round-trip the coupon payload', () => {
  const code = 'VX-A1B2C3D4E5F6A1B2C3D4E5F6';
  const { modules } = QRCode.create(code, { errorCorrectionLevel: 'M' });
  const size = (modules.size + 8) * 6;
  const pixels = new Uint8ClampedArray(size * size).fill(255);
  for (let y = 0; y < modules.size; y++)
    for (let x = 0; x < modules.size; x++) {
      if (!modules.get(y, x)) continue;
      for (let row = 0; row < 6; row++) {
        const start = ((y + 4) * 6 + row) * size + (x + 4) * 6;
        pixels.fill(0, start, start + 6);
      }
    }
  const text = new QRCodeReader()
    .decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels, size, size))))
    .getText();
  let captured = '';
  createCouponInput(
    (value) => {
      captured = value;
    },
    () => assert.fail('QR payload was rejected'),
  )('camera', text);
  assert.equal(captured, code);
});

test('coupon input ignores partial typing and does not treat arbitrary QR payloads as codes', () => {
  let invalid = 0;
  const submit = createCouponInput(
    () => assert.fail('Invalid input reached verification'),
    () => invalid++,
  );
  submit('manual', 'VX-A');
  submit('camera', 'https://example.test/not-a-coupon');
  submit('usb', 'another scanner format\n');
  assert.equal(invalid, 2);
  assert.equal(normalizeCoupon(' vx-a1b2c3d4e5f6a1b2c3d4e5f6 '), 'VX-A1B2C3D4E5F6A1B2C3D4E5F6');
});
