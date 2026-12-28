// stores.js
// The public face of the shops running on KuikAR POS: anyone can walk in,
// no sign-in. A card opens the shop on the board, where buying actually
// happens; the staff door is the only part that asks for a password.

import { BACKEND_URL } from '../config/backend.js?v=167';
import { productOrigin } from '../utils/env.js?v=167';

const marketOrigin = () => productOrigin('shop');
const jobsOrigin = () => productOrigin('jobs');

function esc(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function initials(name) {
    return String(name || '?').trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
}

function naira(amount) {
    return `₦${Number(amount || 0).toLocaleString()}`;
}

function storeCard(shop) {
    const town = [shop.city, shop.state].filter(Boolean).join(', ');
    const items = Array.isArray(shop.sample_items) ? shop.sample_items : [];
    const href = `${marketOrigin()}/shop/${encodeURIComponent(shop.slug)}`;
    return `
        <a class="store-card" href="${esc(href)}">
            <div class="store-top">
                ${shop.logo_url
                    ? `<img class="store-mark" src="${esc(shop.logo_url)}" alt="">`
                    : `<span class="store-mark" aria-hidden="true">${esc(initials(shop.name))}</span>`}
                <div>
                    <h2>${esc(shop.name)}</h2>
                    <p class="store-meta">${town ? esc(town) : 'Nigeria'}${shop.category ? ` · ${esc(shop.category)}` : ''}</p>
                </div>
            </div>
            <p class="store-desc">${esc(shop.description || 'This shop has not written a description yet.')}</p>
            ${items.length ? `
            <ul class="store-items">
                ${items.map(item => `<li><span>${esc(item.title)}</span><strong>${esc(item.price_type === 'fixed' ? naira(item.price) : 'Ask')}</strong></li>`).join('')}
            </ul>` : '<p class="store-meta">Nothing on the board right now.</p>'}
            <div class="store-foot">
                <span>${shop.is_demo ? 'Example shop · ' : ''}${shop.listing_count ? `${esc(String(shop.listing_count))} listing${shop.listing_count === 1 ? '' : 's'}` : 'Sold out for now'}</span>
                <span class="store-cta">Visit store</span>
            </div>
        </a>`;
}

export async function renderStores(container) {
    container.innerHTML = `
        <div class="stores-page">
            <header class="stores-bar">
                <a class="stores-brand" href="/">
                    <img src="/assets/platform-pos-favicon.png" alt="">
                    <span>KuikAR <strong>POS / Terminal</strong></span>
                </a>
                <nav class="stores-nav">
                    <a href="${esc(jobsOrigin())}">Jobs</a>
                    <a href="${esc(marketOrigin())}">Market</a>
                    <a class="stores-signin" href="/#login">Sign in</a>
                </nav>
            </header>

            <section class="stores-hero">
                <h1>Businesses selling on KuikAR</h1>
                <p>These are businesses running their sales on KuikAR. Open a shop to see everything it
                   sells, then buy directly or collect it yourself. Every card is an approved shop, and the ones
                   with something to buy right now come first — a shop reading <strong>Sold out for now</strong>
                   has traded here before and is waiting on its next item. One marked
                   <strong>Example shop</strong> was seeded by us to show the board.</p>
            </section>

            <div id="stores-list" class="stores-list">
                <p class="store-meta">Loading the shops&hellip;</p>
            </div>

            <section class="stores-staff">
                <div>
                    <h2>Run one of these shops?</h2>
                    <p>Sign in to open your dashboard: inventory, sales, orders and the shop's own page.</p>
                </div>
                <a class="stores-button" href="/#login">Staff sign in</a>
            </section>
        </div>`;

    const list = container.querySelector('#stores-list');
    let shops = [];
    try {
        const response = await fetch(`${BACKEND_URL}/api/pos/directory`);
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || 'The shops could not be loaded.');
        shops = Array.isArray(body.shops) ? body.shops : [];
    } catch (error) {
        list.innerHTML = `<div class="stores-empty">
            <h2>The shops are not answering</h2>
            <p>${esc(error.message)}</p>
            <a class="stores-button" href="/stores">Try again</a>
        </div>`;
        return;
    }

    list.innerHTML = shops.length
        ? `<div class="store-grid">${shops.map(storeCard).join('')}</div>`
        : `<div class="stores-empty">
            <h2>No shops are open yet</h2>
            <p>Shops appear here the moment KuikAR approves them, and a shop keeps its card even when
               everything it listed has sold.</p>
            <a class="stores-button" href="${esc(marketOrigin())}">Browse KuikAR Market</a>
        </div>`;
}
