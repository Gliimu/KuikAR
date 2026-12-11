// prefs.js
// Three things a buyer can decide about how the board reads: which part of Nigeria to
// look at, what money is written in, and which language the page speaks. They are saved on
// the device, and on the person's own KuikAR account when one is signed in — a shop owner's
// listings must not change shape because a stranger set a preference.

import { pullAccountPrefs, pushAccountPrefs } from '/js/utils/accountPrefs.js?v=101';

const STORE_KEY = 'market-prefs';
const RATE_KEY = 'market-rates';
// An FX quote older than this is not "today's rate" any more, so it is fetched again.
const RATE_TTL = 12 * 60 * 60 * 1000;

// Naira is the only money a deal on this board is actually made in. The others are a
// reading aid, and nothing here pretends otherwise: the converted figure is never the
// price, only a shape a diaspora buyer can hold in their head.
export const CURRENCIES = [
    { code: 'NGN', symbol: '₦', name: 'Nigerian naira', group: 'en-NG' },
    { code: 'USD', symbol: '$', name: 'US dollar', group: 'en-US' },
    { code: 'GBP', symbol: '£', name: 'British pound', group: 'en-GB' },
    { code: 'EUR', symbol: '€', name: 'Euro', group: 'de-DE' }
];

export const LANGUAGES = [{ code: 'en', name: 'English' }];
export const LANGUAGES_SOON = ['Hausa', 'Yoruba', 'Igbo', 'French'];

// Nothing is fetched until a second money is asked for. The board's own language is
// naira, and a page that never leaves it should never wait on a third party.
const RATE_URL = 'https://open.er-api.com/v6/latest/NGN';

let memory = null;

function read() {
    if (memory) return memory;
    let raw = null;
    try {
        raw = localStorage.getItem(STORE_KEY);
    } catch {
        /* private mode: the choice lasts for the visit */
    }
    const saved = raw ? JSON.parse(raw) : {};
    memory = {
        state: typeof saved.state === 'string' ? saved.state : '',
        currency: CURRENCIES.some(c => c.code === saved.currency) ? saved.currency : 'NGN',
        language: LANGUAGES.some(l => l.code === saved.language) ? saved.language : 'en'
    };
    return memory;
}

function write(patch) {
    Object.assign(read(), patch);
    try {
        localStorage.setItem(STORE_KEY, JSON.stringify(memory));
    } catch {
        /* the copy above already holds it for this visit */
    }
}

export function getRegion() {
    return read().state;
}

export function setRegion(state) {
    write({ state: state || '' });
    pushAccountPrefs({ region: state || '' });
}

export function getCurrency() {
    return read().currency;
}

export function setCurrency(code) {
    write({ currency: CURRENCIES.some(c => c.code === code) ? code : 'NGN' });
    pushAccountPrefs({ currency: getCurrency() });
    if (getCurrency() !== 'NGN') loadRates();
}

// The account's own answer, read once when the board boots. Where the account
// has a choice it wins over the device; a device that has never signed in is
// left exactly as it was. The theme comes back with it so the caller can set
// the lights (the board has its own setTheme).
export async function syncAccountPrefs() {
    const stored = await pullAccountPrefs();
    if (!stored) return null;
    const patch = {};
    if (typeof stored.region === 'string') patch.state = stored.region;
    if (CURRENCIES.some(c => c.code === stored.currency)) patch.currency = stored.currency;
    if (LANGUAGES.some(l => l.code === stored.language)) patch.language = stored.language;
    if (Object.keys(patch).length) write(patch);
    return stored;
}

export { pushAccountPrefs };

export function getLanguage() {
    return read().language;
}

export function currencyOf(code) {
    return CURRENCIES.find(c => c.code === code) || CURRENCIES[0];
}

let rates = null;
let ratesPromise = null;

function cachedRates() {
    try {
        const raw = JSON.parse(localStorage.getItem(RATE_KEY) || 'null');
        if (raw && raw.at && Date.now() - raw.at < RATE_TTL && raw.rates) return raw;
    } catch {
        /* a corrupt entry is simply no entry */
    }
    return null;
}

// One request, cached on the device for twelve hours. A failure is not an error message:
// the board still shows naira, which is the truth, and the sheet says the other figures
// are unavailable.
export function loadRates() {
    if (rates) return Promise.resolve(rates);
    const hit = cachedRates();
    if (hit) {
        rates = hit;
        return Promise.resolve(rates);
    }
    if (!ratesPromise) {
        ratesPromise = fetch(RATE_URL)
            .then(res => (res.ok ? res.json() : Promise.reject(new Error('rate lookup failed'))))
            .then(body => {
                const pick = {};
                for (const { code } of CURRENCIES) {
                    const value = Number(body?.rates?.[code]);
                    if (Number.isFinite(value) && value > 0) pick[code] = value;
                }
                if (!Object.keys(pick).length) throw new Error('rate lookup failed');
                rates = { at: Date.now(), rates: pick };
                try {
                    localStorage.setItem(RATE_KEY, JSON.stringify(rates));
                } catch {
                    /* kept in memory for the visit */
                }
                return rates;
            })
            .catch(() => {
                ratesPromise = null;
                return null;
            });
    }
    return ratesPromise;
}

export function rateFor(code) {
    return rates?.rates?.[code] || 0;
}

export function ratesReady() {
    return !!rates;
}

export function ratesWhen() {
    if (!rates) return '';
    return new Date(rates.at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
}

// Called by the sheet as soon as a non-naira money is chosen, and again by nothing else:
// the first paint stays on the server's own data.
export function primeCurrency() {
    if (getCurrency() !== 'NGN') loadRates().then(() => true);
}
