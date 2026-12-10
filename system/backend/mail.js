// mail.js
// The one place KuikAR can post a message outward: the six-digit code that
// proves a recovery address is reachable. Nothing else is sent, and nothing is
// kept after it leaves.
//
// Two free senders are understood, tried in this order:
//   RESEND_API_KEY — resend.com  (free tier: 3,000 a month)
//   BREVO_API_KEY  — brevo.com   (free tier: 300 a day)
// MAIL_FROM is the sending address and must sit on a domain verified with
// whichever sender is used. All three are Render environment secrets: never in
// this repository, never in a request, never logged.
//
// With no key, mailConfigured() is false and nothing breaks — the recovery
// questions still work, and the page says plainly that a code cannot be sent
// yet instead of offering a button that fails. Same arrangement as kyc.js.

const RESEND_URL = 'https://api.resend.com/emails';
const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const TIMEOUT_MS = 10000;

function sender() {
    if (process.env.RESEND_API_KEY) return 'resend';
    if (process.env.BREVO_API_KEY) return 'brevo';
    return null;
}

export function mailConfigured() {
    return Boolean(sender());
}

function fromLine() {
    return process.env.MAIL_FROM || 'KuikAR <no-reply@kuikar.com>';
}

function addressOf(from) {
    const match = /<([^>]+)>/.exec(from);
    return (match ? match[1] : from).trim();
}

function nameOf(from) {
    const match = /^([^<]+)</.exec(from);
    return (match ? match[1] : 'KuikAR').trim() || 'KuikAR';
}

// Never throws: a failed send is a value the caller can report truthfully.
export async function sendMail({ to, subject, text }) {
    const which = sender();
    if (!which) return { ok: false, error: 'No email sender is configured' };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = which === 'resend'
            ? await fetch(RESEND_URL, {
                method: 'POST',
                signal: controller.signal,
                headers: {
                    Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ from: fromLine(), to: [to], subject, text })
            })
            : await fetch(BREVO_URL, {
                method: 'POST',
                signal: controller.signal,
                headers: {
                    'api-key': process.env.BREVO_API_KEY,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    sender: { name: nameOf(fromLine()), email: addressOf(fromLine()) },
                    to: [{ email: to }],
                    subject,
                    textContent: text
                })
            });

        if (!response.ok) {
            const body = await response.text().catch(() => '');
            return { ok: false, error: `${which} answered ${response.status}: ${body.slice(0, 300)}` };
        }
        return { ok: true };
    } catch (error) {
        return {
            ok: false,
            error: error?.name === 'AbortError' ? 'The sender timed out' : String(error?.message || error)
        };
    } finally {
        clearTimeout(timer);
    }
}
