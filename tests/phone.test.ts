import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  toWesternDigits,
  normalizeLibyanPhone,
  isValidLibyanPhone,
  formatWhatsAppNumber,
  buildWhatsAppUrl,
  buildSalonShareUrl,
} from '../src/lib/phone.ts';

describe('phone helpers', () => {
  it('converts Eastern Arabic and Persian digits to ASCII', () => {
    assert.equal(toWesternDigits('٠٩٢٥٠٧٩٢٨٧'), '0925079287');
    assert.equal(toWesternDigits('۰۹۲۵۰۷۹۲۸۷'), '0925079287');
  });

  it('normalizes Libyan phone formats to local 0... form', () => {
    assert.equal(normalizeLibyanPhone('+218 92-507-9287'), '0925079287');
    assert.equal(normalizeLibyanPhone('00218925079287'), '0925079287');
    assert.equal(normalizeLibyanPhone('٠٩٢ ٥٠٧ ٩٢٨٧'), '0925079287');
    assert.equal(normalizeLibyanPhone('0925079287'), '0925079287');
  });

  it('validates Libyan phone numbers', () => {
    assert.equal(isValidLibyanPhone('0925079287'), true);
    assert.equal(isValidLibyanPhone('+218925079287'), true);
    assert.equal(isValidLibyanPhone('123'), false);
    assert.equal(isValidLibyanPhone(''), false);
  });

  it('formats WhatsApp numbers and builds URLs', () => {
    assert.equal(formatWhatsAppNumber('0925079287'), '218925079287');
    assert.equal(formatWhatsAppNumber('+218 92 507 9287'), '218925079287');
    assert.equal(formatWhatsAppNumber('12345'), null);
    assert.equal(
      buildWhatsAppUrl('0925079287', 'مرحباً'),
      'https://wa.me/218925079287?text=%D9%85%D8%B1%D8%AD%D8%A8%D8%A7%D9%8B'
    );
  });

  it('builds salon share URLs with fallback origin', () => {
    assert.equal(
      buildSalonShareUrl('0925079287'),
      'https://www.hallaqi-app.com/s/0925079287'
    );
  });
});
