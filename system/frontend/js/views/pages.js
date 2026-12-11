// pages.js
// Renders the admin-editable content pages (support, blog, training and any page
// added from the admin console). Terms and privacy are not here: they are written
// once at kuikar.com and the router sends anybody who asks for them there.
import { state } from '../state.js?v=101';
import { getSidebar } from '../layouts/sidebar.js?v=101';
import { getTopbar } from '../layouts/topbar.js?v=101';
import { getFooter } from '../layouts/footer.js?v=101';
import { supabase } from '../config/supabaseClient.js?v=101';
import { showModal } from '../utils/modal.js?v=101';
import { cached } from '../utils/cache.js?v=101';
import { avatarDisc } from '../utils/avatar.js?v=101';

import { BACKEND_URL } from '../config/backend.js?v=101';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderInfoPage(container, { slug, navKey, heading }) {
    return renderPage(container, slug, navKey, heading);
}

async function renderPage(container, slug, navKey, heading) {
    const user = state.user || { name: 'Guest', role: 'manager' };
    const isSupport = slug === 'support';

    let content = isSupport
        ? 'Response time: within 24 hours.\nSupport hours: Monday - Friday, 9am - 6pm WAT.'
        : 'This page has not been written yet.';
    const page = await cached(`kuikar:page:${slug}`, 5 * 60 * 1000, async () => {
        const { data } = await supabase
            .from('platform_pages')
            .select('title, content')
            .eq('slug', slug)
            .maybeSingle();
        return data || null;
    });
    if (page) {
        content = page.content || content;
    }

    const signedIn = !!state.user;
    // On the support page the admin text (contacts, hours) is its own card under
    // the chat/contact card instead of a card above it.
    const noteCard = `<div class="card support-note-card"><p class="muted small support-note">${esc(content).replace(/\n/g, '<br>')}</p></div>`;

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar(navKey, user.role, state.subscriptionActive)}
            </aside>
            ${getTopbar(heading)}
            <main class="main-content">
                ${isSupport ? '' : `
                <div class="card prose-card">
                    <div class="prose">${esc(content)}</div>
                </div>`}

                ${isSupport && signedIn ? `
                <div class="card support-chat-card">
                    <div class="card-head">
                        <h3>Message KuikAR directly</h3>
                        <button class="btn ghost sm" id="support-chat-refresh">Refresh</button>
                    </div>
                    <p class="muted small" style="margin-bottom: 14px;">A private conversation with the KuikAR team. Replies appear here — no need to email.</p>
                    <div id="support-chat-log" class="chat-log"><p class="muted">Loading...</p></div>
                    <form id="support-chat-form" class="chat-compose">
                        <textarea id="support-chat-input" rows="2" maxlength="4000" placeholder="Write to KuikAR support..." required></textarea>
                        <button type="submit" class="btn primary">Send</button>
                    </form>
                </div>` : ''}

                ${isSupport && !signedIn ? `
                <div class="card" style="margin-top: 20px;">
                    <h3 style="margin-bottom: 6px;">Send us a message</h3>
                    <p class="muted" style="font-size: 13px; margin-bottom: 16px;">No account needed — sign-in trouble included. Name the business and the username you sign in with and we can find you.</p>
                    <form id="query-form" class="stack-form">
                        <label>Your name<input type="text" id="query-name" required></label>
                        <div class="field-pair">
                            <label>Username<input type="text" id="query-username" placeholder="What you type at sign-in" autocomplete="off"></label>
                            <label>Business name or code<input type="text" id="query-company" placeholder="e.g. Gliimu Stores or 4821" autocomplete="off"></label>
                        </div>
                        <label>Email or phone (optional)<input type="text" id="query-contact" placeholder="How should we reach you?"></label>
                        <label>Message<textarea id="query-message" rows="5" placeholder="Tell us what you need" required></textarea></label>
                        <button type="submit" class="btn primary">Send message</button>
                    </form>
                </div>` : ''}

                ${isSupport ? noteCard : ''}

                ${getFooter()}
            </main>
        </div>
    `;


    const queryForm = document.getElementById('query-form');
    if (queryForm) {
        queryForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const button = e.target.querySelector('button[type="submit"]');
            button.disabled = true;
            try {
                const { data: { session } } = await supabase.auth.getSession();
                const response = await fetch(`${BACKEND_URL}/api/queries`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {})
                    },
                    body: JSON.stringify({
                        name: document.getElementById('query-name').value.trim(),
                        username: document.getElementById('query-username').value.trim(),
                        company: document.getElementById('query-company').value.trim(),
                        contact: document.getElementById('query-contact').value.trim(),
                        message: document.getElementById('query-message').value.trim()
                    })
                });
                const result = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(result.error || 'Could not send your message');
                await showModal(result.message || 'Message sent');
                e.target.reset();
            } catch (error) {
                await showModal(error.message);
            }
            button.disabled = false;
        });
    }

    if (document.getElementById('support-chat-form')) {
        setupSupportChat();
    }
}

async function supportRequest(path, options = {}) {
    const { data: { session } } = await supabase.auth.getSession();
    const response = await fetch(`${BACKEND_URL}${path}`, {
        ...options,
        headers: {
            'Content-Type': 'application/json',
            ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {})
        }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Request failed');
    return data;
}

let supportChatTimer = null;

function stopSupportChatPolling() {
    if (supportChatTimer) {
        clearInterval(supportChatTimer);
        supportChatTimer = null;
    }
}

window.addEventListener('hashchange', stopSupportChatPolling);

function chatRow(message, mine) {
    const when = new Date(message.created_at).toLocaleString([], {
        day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
    });
    // Every line carries a face: the sender's own picture when their profile has
    // one, an initial when it does not. A reply from KuikAR is then recognisable as
    // a particular person rather than a label on a bubble.
    const who = mine ? (state.user?.name || 'You') : (message.sender_name || 'KuikAR');
    const face = mine ? state.user?.avatarUrl : message.sender_avatar_url;
    return `
        <div class="chat-row ${mine ? 'mine' : ''}">
            <div class="chat-by">${avatarDisc(who, face, 'chat-avatar')}<span>${esc(mine ? 'You' : who)}</span></div>
            <div class="chat-bubble">${esc(message.body)}</div>
            <div class="chat-meta">${when}</div>
        </div>`;
}

function setupSupportChat() {
    const log = document.getElementById('support-chat-log');
    const form = document.getElementById('support-chat-form');
    const input = document.getElementById('support-chat-input');
    const refresh = document.getElementById('support-chat-refresh');
    stopSupportChatPolling();

    const load = async () => {
        try {
            const data = await supportRequest('/api/support/thread');
            if (!document.getElementById('support-chat-log')) return;
            const messages = data.messages || [];
            log.innerHTML = messages.length
                ? messages.map(m => chatRow(m, m.sender_role === 'business')).join('')
                : '<p class="muted">No messages yet. Say hello — we usually reply within a day.</p>';
            log.scrollTop = log.scrollHeight;
        } catch (error) {
            log.innerHTML = `<p style="color: var(--danger);">${esc(error.message)}</p>`;
        }
    };

    refresh.addEventListener('click', load);

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
            await supportRequest('/api/support/messages', {
                method: 'POST',
                body: JSON.stringify({ body: text })
            });
            input.value = '';
            await load();
        } catch (error) {
            await showModal('Could not send: ' + error.message);
        }
        button.disabled = false;
    });

    load();
    supportChatTimer = setInterval(() => {
        if (window.location.hash === '#support' || window.location.pathname === '/support') load();
    }, 15000);
}
