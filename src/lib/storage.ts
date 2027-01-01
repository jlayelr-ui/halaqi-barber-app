import type { TicketToken } from '../types';

const MY_TICKET_TOKENS_KEY = 'halaqi_my_ticket_tokens_v2';
const LEGACY_MY_APPTS_KEY = 'halaqi_my_appointment_ids';
const BARBER_SESSION_KEY = 'halaqi_barber_session_v2';
const CLEARED_CUSTOMER_NOTIFS_KEY = 'halaqi_cleared_cust_notifs_v2';
const READ_CUSTOMER_NOTIFS_KEY = 'halaqi_read_cust_notifs_v2';
const SEEN_NOTIFS_KEY = 'halaqi_seen_notif_ids_v1';
const ALERTED_TICKETS_KEY = 'halaqi_alerted_tickets_v1';

export interface StoredBarberSession {
  salonId: string;
  token: string;
}

export function loadTicketTokens(): TicketToken[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(MY_TICKET_TOKENS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TicketToken =>
        Boolean(item && typeof item.id === 'string' && typeof item.cancel_token === 'string')
    );
  } catch {
    return [];
  }
}

export function saveTicketTokens(tokens: TicketToken[]): void {
  if (typeof window === 'undefined') return;
  try {
    // Keep last 40 tickets so localStorage stays compact
    window.localStorage.setItem(MY_TICKET_TOKENS_KEY, JSON.stringify(tokens.slice(-40)));
  } catch {
    // Ignore storage errors
  }
}

export function loadLegacyMyIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(LEGACY_MY_APPTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function saveLegacyMyIds(ids: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LEGACY_MY_APPTS_KEY, JSON.stringify([...ids].slice(-60)));
  } catch {
    // Ignore
  }
}

export function loadBarberSession(): StoredBarberSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(BARBER_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredBarberSession>;
    if (parsed.salonId && parsed.token) {
      return { salonId: String(parsed.salonId), token: String(parsed.token) };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveBarberSession(session: StoredBarberSession | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!session) {
      window.localStorage.removeItem(BARBER_SESSION_KEY);
    } else {
      window.localStorage.setItem(BARBER_SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore
  }
}

export function loadStringSet(key: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function saveStringSet(key: string, set: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify([...set].slice(-200)));
  } catch {
    // Ignore
  }
}

export const CUSTOMER_NOTIF_KEYS = {
  cleared: CLEARED_CUSTOMER_NOTIFS_KEY,
  read: READ_CUSTOMER_NOTIFS_KEY,
  seen: SEEN_NOTIFS_KEY,
  alertedTickets: ALERTED_TICKETS_KEY,
};

const CUSTOMER_PROFILE_KEY = 'halaqi_customer_profile_v1';

export interface StoredCustomerProfile {
  name: string;
  phone: string;
}

export function loadCustomerProfile(): StoredCustomerProfile {
  if (typeof window === 'undefined') return { name: '', phone: '' };
  try {
    const raw = window.localStorage.getItem(CUSTOMER_PROFILE_KEY);
    if (!raw) return { name: '', phone: '' };
    const parsed = JSON.parse(raw) as Partial<StoredCustomerProfile>;
    return {
      name: typeof parsed.name === 'string' ? parsed.name : '',
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
    };
  } catch {
    return { name: '', phone: '' };
  }
}

export function saveCustomerProfile(profile: StoredCustomerProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CUSTOMER_PROFILE_KEY,
      JSON.stringify({ name: profile.name.trim(), phone: profile.phone.trim() })
    );
  } catch {
    // Ignore storage errors
  }
}
const RECENT_SALONS_KEY = 'halaqi_recent_salons_v1';

export function loadRecentSalonIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SALONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String).slice(0, 3) : [];
  } catch {
    return [];
  }
}

export function saveRecentSalonId(salonId: string): string[] {
  if (typeof window === 'undefined') return [];
  const next = [salonId, ...loadRecentSalonIds().filter((id) => id !== salonId)].slice(0, 3);
  try {
    window.localStorage.setItem(RECENT_SALONS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}
