// success.js
// The card Paystack returns a payer to, at kuikar.com/successful. It sits on the
// apex, a different origin from the till, so it cannot read the till's session or
// its stored last page: the reference is settled through the API (which asks
// Paystack with its own secret), and the back arrow reads the page the till left
// in a cookie on the shared kuikar.com domain.
const POS_ORIGIN = 'https://pos.kuikar.com/';
const MONEY_ORIGIN = 'https://pay.kuikar.com';
const SKIP = /^#(thanks|login|set-password|signup|payments)(\?|$)/i;

function referenceOf() {
    const params = new URLSearchParams(window.location.search);
    return params.get('reference') || params.get('trxref') || '';
}

// A payer who left no usable trail was on the money host, not in the till: that is
// the only door that starts a payment.
function backDestination() {
    let value = '';
    const match = document.cookie.match(/(?:^|;\s*)kuikar_last_page=([^;]*)/);
    if (match) {
        try { value = decodeURIComponent(match[1]); } catch { value = ''; }
    }
    if (!/^#[a-z0-9-]+(\?[^#]*)?$/i.test(value) || SKIP.test(value)) return MONEY_ORIGIN;
    return POS_ORIGIN + value;
}

function show(heading, copy) {
    document.getElementById('success-heading').textContent = heading;
    document.getElementById('success-copy').textContent = copy;
    document.title = `${heading} — KuikAR`;
}

async function settle(reference) {
    let response;
    try {
        response = await fetch(`/api/paystack/verify/${encodeURIComponent(reference)}`);
    } catch {
        return show('We could not confirm that payment',
            'If you were charged, the bill updates by itself as soon as Paystack confirms — pay.kuikar.com shows it settled a moment later.');
    }
    const data = await response.json().catch(() => ({}));

    // A hidden tab, a stale static server or a stray fallback page can all answer
    // 200 without being the API; only the API's own shape may claim payment.
    if (response.ok && data.message) {
        const money = Number(data.amount) > 0 ? `₦${Number(data.amount).toLocaleString()}` : '';
        return show('Thank you — payment received',
            `${money ? `${money} is settled. ` : 'Your bill is settled. '}A new billing period starts tomorrow.`);
    }
    if (data.status && data.status !== 'success') {
        return show('Payment was not completed',
            'Nothing was charged. You can try again on pay.kuikar.com whenever you are ready.');
    }
    show('We could not confirm that payment',
        'If you were charged, the bill updates by itself as soon as Paystack confirms — pay.kuikar.com shows it settled a moment later.');
}

document.getElementById('success-back').href = backDestination();
const reference = referenceOf();
if (reference) settle(reference);
