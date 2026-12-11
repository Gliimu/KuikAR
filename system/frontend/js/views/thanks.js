// thanks.js
// Paystack has no idea which page of the till a manager started from, so it cannot
// send them back to it. It sends every payer here instead: one card that settles the
// reference, says so plainly, and offers the one thing the redirect took away — an
// arrow back to the page they left (router.js records that on every real page).
import { state } from '../state.js?v=100';
import { verifyPayment, clearSubscriptionCache } from '../utils/subscription.js?v=100';
import { invalidate } from '../utils/cache.js?v=100';
import { DEFAULT_LOGO } from '../utils/theme.js?v=100';

export const BACK_KEY = 'kuikar:lastPage';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Paystack appends ?reference=… to the callback, and the callback is a hash route,
// so the query arrives inside the fragment (window.location.search stays empty).
function referenceFromHash() {
    const hash = window.location.hash;
    const at = hash.indexOf('?');
    if (at === -1) return '';
    const params = new URLSearchParams(hash.slice(at + 1));
    return params.get('reference') || params.get('trxref') || '';
}

function backDestination() {
    let last = '#payments';
    try { last = sessionStorage.getItem(BACK_KEY) || last; } catch { /* storage unavailable */ }
    // The card itself is never a place to return to.
    return last.split('?')[0] === '#thanks' ? '#payments' : last;
}

export async function renderThanks(container) {
    const reference = referenceFromHash();
    let verified = null;

    if (reference) {
        verified = await verifyPayment(reference);
        if (verified) {
            clearSubscriptionCache(state.user?.id);
            invalidate('kuikar:usage');
        }
    }

    const money = verified && Number(verified.amount) > 0
        ? `₦${Number(verified.amount).toLocaleString()}`
        : '';
    const heading = verified ? 'Thank you — payment received' : reference ? 'We could not confirm that payment' : 'Thank you';
    const copy = verified
        ? `${money ? `${money} is settled. ` : 'Your bill is settled. '}A new billing period starts tomorrow.`
        : reference
            ? 'If you were charged, the bill updates by itself as soon as Paystack confirms — open Usage in a moment to check.'
            : 'Payments end here. Open Usage to see your bill.';

    container.innerHTML = `
        <div class="login-container">
            <div class="login-card">
                <div class="login-header">
                    <img src="${DEFAULT_LOGO}" alt="KuikAR">
                    <h1>${esc(heading)}</h1>
                    <p>${esc(copy)}</p>
                </div>
                <div class="login-form">
                    <button type="button" id="thanks-back" style="display: flex; align-items: center; justify-content: center; gap: 8px;">
                        <svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>
                        Back to where you were
                    </button>
                </div>
            </div>
        </div>
    `;

    const back = document.getElementById('thanks-back');
    back.addEventListener('click', () => {
        window.location.hash = backDestination();
    });
}
