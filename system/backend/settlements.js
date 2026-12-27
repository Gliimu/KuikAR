// settlements.js
// Ask Paystack what has actually been paid for a business.
//
// A bill used to close in two ways only: the payer's browser came back from Paystack
// and the success card verified the reference, or Paystack's webhook told us first.
// The account this product pays into has one webhook field and it already points at
// another site, so the second door cannot be opened on request. That leaves the case
// of a payer who closes the tab between paying and returning: the money is taken and
// nothing on our side knows.
//
// This module reads the transaction list instead, which the same secret key is
// already allowed to do. It only *finds* candidates — nothing here credits a bill.
// Every reference found is handed back to be verified one at a time, because the list
// is a summary and a settlement has to be proven against the transaction itself.
//
// The key lives in the Render environment and never in this repository or in a request
// from a browser. Without it the read simply reports that it could not run, and the
// bill behaves exactly as it did before.

const BASE_URL = 'https://api.paystack.co';
const MAX_PER_PAGE = 100;
const MAX_PAGES = 5;
// A till asks for its bill before it opens, so this read sits in front of a person
// trying to sell. Give up rather than keep them waiting — a bill that was not
// re-checked stays exactly as it was and is tried again on the next look.
const REQUEST_TIMEOUT_MS = 6000;

export function paystackReadable() {
    return Boolean(process.env.PAYSTACK_SECRET_KEY);
}

// A bill payment is recognisable because `transaction/initialize` attaches it: the
// business, the window it settles and the amount asked for. Anything else on the
// account — another product's top-ups, a refund — carries other metadata and is left
// alone. `organization_id` has to match the business being collected for, so one
// tenant's check can never surface another tenant's payment.
export function isBillPayment(tx, organizationId) {
    const meta = tx?.metadata;
    return Boolean(
        tx?.reference
        && meta
        && meta.plan === 'postpaid'
        && meta.organization_id === organizationId
        && meta.bill_coverage_end
    );
}

export async function listSettledBillPayments({ organizationId, since, perPage = MAX_PER_PAGE }) {
    if (!organizationId) return { ok: false, reason: 'no business', rows: [] };
    return listSettled({ match: tx => isBillPayment(tx, organizationId), since, perPage });
}

// Newest first, so the walk stops as soon as it is older than the window it was asked
// to look back over. `since` is what keeps this cheap: a settled bill is days old, not
// years, and the page count grows with the account's whole history.
//
// `match` decides what counts as one of ours, because the same list carries every
// product's money: a bill, a shop plan, a partner's top-up. Nothing here interprets a
// row beyond handing its reference back — a settlement has to be proven against the
// transaction itself, one at a time, before anything is credited.
export async function listSettled({ match, since, perPage = MAX_PER_PAGE }) {
    const key = process.env.PAYSTACK_SECRET_KEY;
    if (!key) return { ok: false, reason: 'paystack key missing', rows: [] };

    const limit = Math.min(Math.max(Number(perPage) || 1, 1), MAX_PER_PAGE);
    const floor = since ? new Date(since).getTime() : null;
    const rows = [];

    for (let page = 1; page <= MAX_PAGES; page++) {
        const query = new URLSearchParams({ status: 'success', page: String(page), perPage: String(limit) });
        let response;
        try {
            response = await fetch(`${BASE_URL}/transaction?${query}`, {
                headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
            });
        } catch (error) {
            const why = error?.name === 'TimeoutError' ? 'did not answer in time' : `unreachable (${error.message})`;
            return { ok: false, reason: `Paystack ${why}`, rows };
        }
        if (!response.ok) {
            return { ok: false, reason: `Paystack answered ${response.status}`, rows };
        }

        const body = await response.json().catch(() => null);
        const batch = Array.isArray(body?.data) ? body?.data : [];
        for (const tx of batch) {
            const when = tx.paid_at || tx.create_date;
            if (floor && when && new Date(when).getTime() < floor) {
                return { ok: true, rows, stoppedAt: when };
            }
            if (match(tx)) {
                rows.push({
                    reference: tx.reference,
                    paid_at: tx.paid_at || null,
                    amount: (Number(tx.amount) || 0) / 100,
                    metadata: tx.metadata
                });
            }
        }

        const pageCount = Number(body?.meta?.pageCount) || page;
        if (page >= pageCount) break;
    }

    return { ok: true, rows };
}
