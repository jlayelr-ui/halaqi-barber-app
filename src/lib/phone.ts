const ARABIC_DIGITS: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function toWesternDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGITS[ch] ?? ch);
}

/**
 * Normalizes Libyan phone numbers:
 * - Converts Eastern Arabic/Persian numerals to ASCII
 * - Strips spaces, dashes, parentheses, plus sign
 * - Converts 00218... / 218... to local 0...
 */
export function normalizeLibyanPhone(input: string): string {
  let clean = toWesternDigits(input).replace(/[^\d]/g, '');
  if (clean.startsWith('00218') && clean.length >= 14) {
    clean = '0' + clean.slice(5);
  } else if (clean.startsWith('218') && clean.length >= 12) {
    clean = '0' + clean.slice(3);
  }
  return clean;
}

export function isValidLibyanPhone(input: string): boolean {
  const norm = normalizeLibyanPhone(input);
  return /^09\d{8}$/.test(norm) || (norm.length >= 7 && norm.length <= 15);
}

export function formatWhatsAppNumber(input: string): string | null {
  const norm = normalizeLibyanPhone(input);
  if (!norm || norm.length < 9) return null;
  if (norm.startsWith('0')) {
    return '218' + norm.slice(1);
  }
  if (norm.startsWith('218')) {
    return norm;
  }
  return '218' + norm;
}

export function buildWhatsAppUrl(phone: string, message: string): string | null {
  const wa = formatWhatsAppNumber(phone);
  if (!wa) return null;
  return `https://wa.me/${wa}?text=${encodeURIComponent(message)}`;
}

export function extractSalonSlugFromUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed, window.location.origin);
    const param = parsed.searchParams.get('salon') || parsed.searchParams.get('s');
    if (param) return param.trim();
    const match = parsed.pathname.match(/\/s\/([^/]+)/i);
    if (match?.[1]) return decodeURIComponent(match[1]);
  } catch {
    // Plain slug or phone number
  }
  const norm = normalizeLibyanPhone(trimmed);
  return norm || trimmed;
}

export function buildSalonShareUrl(slugOrPhone: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.hallaqi-app.com';
  return `${origin}/s/${encodeURIComponent(slugOrPhone)}`;
}
