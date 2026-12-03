// pages.js
// Renders the admin-editable content pages (terms, privacy, support, blog,
// training and any page added from the admin console).
import { state } from '../state.js?v=32';
import { getSidebar } from '../layouts/sidebar.js?v=32';
import { getTopbar } from '../layouts/topbar.js?v=32';
import { getFooter } from '../layouts/footer.js?v=32';
import { supabase } from '../config/supabaseClient.js?v=32';
import { showModal } from '../utils/modal.js?v=32';
import { cached } from '../utils/cache.js?v=32';

import { BACKEND_URL } from '../config/backend.js?v=32';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Rates come from the platform settings so this page cannot drift away from what
// the backend actually charges; these are used only if the backend is unreachable.
const PRICING_FALLBACK = {
    price_per_feature_member: 1000,
    price_per_addon_member: 500,
    min_monthly: 5000,
    trial_days: 3,
    features: {
        analytics: { label: 'Analytics', group: 'basic' },
        pos: { label: 'Point of Sale', group: 'basic' },
        inventory: { label: 'Inventory', group: 'basic' },
        management: { label: 'Management', group: 'addon' },
        forum: { label: 'Forum', group: 'addon' },
        port: { label: 'Port', group: 'addon' }
    },
    billing: { due_day: 28, grace_days: 3, days_per_month: 30, free_member_every: 9 }
};

async function loadPricing() {
    try {
        return await cached('kuikar:pricing', 30 * 60 * 1000, async () => {
            const response = await fetch(`${BACKEND_URL}/api/pricing`);
            if (!response.ok) throw new Error('pricing unavailable');
            const data = await response.json();
            if (!data?.price_per_feature_member) throw new Error('pricing incomplete');
            return { ...PRICING_FALLBACK, ...data, billing: { ...PRICING_FALLBACK.billing, ...(data.billing || {}) } };
        });
    } catch (error) {
        console.error('Error loading pricing:', error);
        return null;
    }
}

function ordinal(n) {
    const words = { 1: 'st', 2: 'nd', 3: 'rd' };
    return `${n}${words[n % 10] || 'th'}`;
}

async function billingCard() {
    const p = await loadPricing() || PRICING_FALLBACK;
    const naira = (value) => `₦${Number(value || 0).toLocaleString()}`;
    const names = (group) => Object.values(p.features).filter(f => f.group === group).map(f => f.label).join(', ');
    const b = p.billing;
    return `
        <div class="card" style="margin-top: 20px;">
            <h3 style="margin-bottom: 6px;">What you pay for</h3>
            <p class="muted small" style="margin-bottom: 16px;">
                Charges are per person on your team, per month, and only for the days that person could use the feature.
            </p>
            <table class="bill-lines">
                <tr>
                    <td>Workspace — ${names('basic')}</td>
                    <td>${naira(p.price_per_feature_member)} per member, per feature</td>
                </tr>
                <tr>
                    <td>Add-ons — ${names('addon')}</td>
                    <td>${naira(p.price_per_addon_member)} per member, per add-on</td>
                </tr>
                <tr>
                    <td>Free members</td>
                    <td>every ${ordinal(b.free_member_every)} member is not billed</td>
                </tr>
                <tr>
                    <td>Monthly minimum</td>
                    <td>${naira(p.min_monthly)}</td>
                </tr>
                <tr>
                    <td>Trial</td>
                    <td>${p.trial_days} days before billing starts</td>
                </tr>
            </table>

            <h3 style="margin: 22px 0 6px;">When the bill is paid</h3>
            <ul class="rule-list">
                <li>KuikAR is post-paid: you use the app first and settle the bill after. The amount grows daily and closes on the ${ordinal(b.due_day)} of each month. Once it is paid, a fresh count starts the next day.</li>
                <li>Usage after the due date is billed for ${b.grace_days} more days. If the bill is still unpaid then, selling stops — the Point of Sale, Port and Forum stay closed until it is settled.</li>
                <li>A business that starts mid-month pays for the days it ran, counted against a ${b.days_per_month}-day month.</li>
                <li>An add-on you switch off stops being charged on the next bill; the tab it opens closes once that bill is settled.</li>
                <li>Payments are processed by Paystack. Cards, bank transfer and USSD are accepted.</li>
            </ul>
        </div>`;
}

export function renderInfoPage(container, { slug, navKey, heading }) {
    return renderPage(container, slug, navKey, heading);
}

async function renderPage(container, slug, navKey, heading) {
    const user = state.user || { name: 'Guest', role: 'manager' };
    const isSupport = slug === 'support';
    const isTerms = slug === 'terms';

    let content = isSupport
        ? 'Response time: within 24 hours.\nSupport hours: Monday - Friday, 9am - 6pm WAT.'
        : 'This page has not been written yet.';
    const [page, billingHtml] = await Promise.all([
        cached(`kuikar:page:${slug}`, 5 * 60 * 1000, async () => {
            const { data } = await supabase
                .from('platform_pages')
                .select('title, content')
                .eq('slug', slug)
                .maybeSingle();
            return data || null;
        }),
        isTerms ? billingCard().catch(() => '') : ''
    ]);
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

                ${billingHtml}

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
                    <p class="muted" style="font-size: 13px; margin-bottom: 16px;">Questions, feedback or a problem to report? We read every message.</p>
                    <form id="query-form" class="stack-form">
                        <label>Your name<input type="text" id="query-name" required></label>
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
    return `
        <div class="chat-row ${mine ? 'mine' : ''}">
            <div class="chat-bubble">${esc(message.body)}</div>
            <div class="chat-meta">${esc(mine ? 'You' : (message.sender_name || 'KuikAR'))} · ${when}</div>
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
