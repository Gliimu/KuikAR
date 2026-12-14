// subscription.js
import { supabase } from '../config/supabaseClient.js?v=117';

import { BACKEND_URL } from '../config/backend.js?v=117';

async function authHeader() {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {};
}

const cacheKey = (userId) => `kuikar:sub:${userId}`;
const CACHE_TTL = 5 * 60 * 1000;

export async function getSubscriptionStatus(userId, { force = false } = {}) {
  if (!userId) return null;

  if (!force) {
    try {
      const raw = sessionStorage.getItem(cacheKey(userId));
      if (raw) {
        const { at, data } = JSON.parse(raw);
        if (Date.now() - at < CACHE_TTL) return data;
      }
    } catch {
      /* ignore malformed cache */
    }
  }

  try {
    const response = await fetch(`${BACKEND_URL}/api/subscription/${userId}`, {
      headers: await authHeader()
    });
    const data = await response.json();
    try {
      sessionStorage.setItem(cacheKey(userId), JSON.stringify({ at: Date.now(), data }));
    } catch {
      /* storage full or unavailable */
    }
    return data;
  } catch (error) {
    console.error('Error fetching subscription:', error);
    return null;
  }
}

export function clearSubscriptionCache(userId) {
  if (userId) sessionStorage.removeItem(cacheKey(userId));
  else {
    Object.keys(sessionStorage)
      .filter(k => k.startsWith('kuikar:sub:'))
      .forEach(k => sessionStorage.removeItem(k));
  }
}

export async function initializePayment(userId) {
  try {
    const response = await fetch(`${BACKEND_URL}/api/paystack/initialize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify({ userId })
    });
    const data = await response.json();
    if (!response.ok) return { error: data.error || 'Payment could not be started.' };
    return data;
  } catch (error) {
    console.error('Error initializing payment:', error);
    return { error: error.message };
  }
}

export async function verifyPayment(reference) {
  try {
    const response = await fetch(`${BACKEND_URL}/api/paystack/verify/${reference}`, {
      headers: await authHeader()
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    return data;
  } catch (error) {
    console.error('Error verifying payment:', error);
    return null;
  }
}

// Ask the backend to look up what Paystack has actually settled for this business.
// The browser never sees a Paystack key and cannot name a business: the session says
// who is asking and the server decides whose bills may be re-checked.
export async function collectPayments() {
  try {
    const response = await fetch(`${BACKEND_URL}/api/paystack/collect`, {
      method: 'POST',
      headers: await authHeader()
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) return { error: data?.error || 'Paystack could not be reached.' };
    return data;
  } catch (error) {
    console.error('Error checking for a settled payment:', error);
    return { error: error.message };
  }
}

export function isSubscriptionActive(subscription) {
  if (!subscription) return false;
  return subscription.is_active === true;
}

export function getBill(subscription) {
  return subscription?.bill || null;
}

// Days until payment is expected on the 28th; negative once it is overdue.
export function getDaysUntilPaymentDue(subscription) {
  const due = subscription?.bill?.due_date;
  if (!due) return 0;
  return Math.ceil((new Date(due) - new Date()) / (1000 * 60 * 60 * 24));
}

// Bill reminders start three days before the bill closes and continue while it
// is unpaid. Nothing is shown during the free trial.
export function isWithinWarningPeriod(subscription) {
  const bill = subscription?.bill;
  if (!bill || bill.state === 'trial' || !bill.amount_due) return false;
  return bill.state !== 'current' || getDaysUntilPaymentDue(subscription) <= 3;
}
