// legal.js
// The one piece of script on kuikar.com's legal pages: the contact form.
//
// It posts to /api/queries, the same endpoint the business app's support desk uses, which files the message in the
// platform console and rate limits it per address. The form therefore has no account behind it and no data model of
// its own — one queue for the whole company rather than a second inbox nobody watches.
//
// BACKEND_URL is imported rather than repeated: the Render hostname is a moving thing (it is renamed when the service
// is renamed) and worker.js keeps one narrow passthrough for this file on the apex host precisely so that a host
// change stays a one-line edit.

import { BACKEND_URL } from '/js/config/backend.js?v=103';

const form = document.getElementById('kuikar-contact');
const status = document.getElementById('query-status');
const send = document.getElementById('query-send');

if (form && status && send) {
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const name = document.getElementById('query-name').value.trim();
        const contact = document.getElementById('query-contact').value.trim();
        const message = document.getElementById('query-message').value.trim();
        if (!name || !message) {
            status.textContent = 'Your name and your message are both needed.';
            status.dataset.state = 'bad';
            return;
        }
        send.disabled = true;
        send.textContent = 'Sending…';
        status.textContent = '';
        try {
            const response = await fetch(`${BACKEND_URL}/api/queries`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                // Read defensively: the page and this script carry the same cache token
                // but are fetched separately, so an old shell can outlive one reload.
                body: JSON.stringify({
                    name,
                    contact,
                    message,
                    username: document.getElementById('query-username')?.value.trim() || '',
                    company: document.getElementById('query-company')?.value.trim() || ''
                })
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) {
                status.textContent = response.status === 429
                    ? 'Several messages have already come from this connection. Please try again a little later.'
                    : (result.error || 'The message could not be sent.');
                status.dataset.state = 'bad';
            } else {
                status.textContent = result.message || 'Sent. A person reads it, usually the same day.';
                status.dataset.state = 'good';
                form.reset();
            }
        } catch (error) {
            // A failure to reach the backend looks the same as the backend being down, so the sentence has to offer
            // the route that works without us rather than a retry that fails the same way.
            console.error('[kuikar]', error);
            status.textContent = 'The message could not be sent. The support page inside the product you are using '
                + 'is another way through, and it is listed beside this form.';
            status.dataset.state = 'bad';
        }
        send.disabled = false;
        send.textContent = 'Send message';
    });
}
