// support.js
// The marketplace's own help page. It lives on shop.kuikar.com rather than inside the
// header because a buyer who needs it is usually part-way through something — an enquiry
// they cannot send, a shop they do not trust — and an answer buried in a flyout they have
// to keep open is not an answer. Every sentence here describes the board as it works today:
// there are no orders, no refunds and no Kuikar-held payments to explain, because there are
// none.

import { esc } from '../format.js?v=41';
import { icon } from '../icons.js?v=41';
import { CURRENCIES, LANGUAGES_SOON, getCurrency, getRegion } from '../prefs.js?v=41';

const FAQS = [
    [
        'Why does a shop have to be checked before it opens?',
        'Because a stranger is about to give that shop a phone number. Kuikar looks at the details an applicant gives, and only an approved shop can post listings. The tick on a listing means a person saw the application — it is not a guarantee of the goods, the price, or what happens after you agree a deal.'
    ],
    [
        'Can I pay through Kuikar?',
        'No. Today Kuikar is not in the payment path at all: you agree the price with the shop, you see the item, then you pay the shop directly. Anyone who says Kuikar will hold your money, or asks for a deposit to "reserve" a listing, is not using this board the way it works.'
    ],
    [
        'How does a buyer contact a shop?',
        'Open the listing and use its enquiry form. The message arrives in that shop\'s dashboard, and the shop replies on the phone number or email address you left. There is no chat inside Kuikar yet, so keep the details you give reachable.'
    ],
    [
        'I asked a question and nobody answered. What now?',
        'Nothing on this board obliges a shop to reply. Prices move and stock runs out, so a listing being older than a few days is not a fault. Use the board\'s search to find another shop for the same thing, and tell us through the report form if you think the listing is dead or dishonest.'
    ],
    [
        'How long does a shop application take, and how do I hear about it?',
        'A person reviews it, which takes as long as it takes. Nothing is emailed to you: come back to /sign-in with the shop name, username and password you applied with, and that page will tell you whether the shop is pending, approved, rejected or on hold — with the note our reviewer left if there is one.'
    ],
    [
        'What can a shop post?',
        'Goods and services a real shop can actually deliver in Nigeria, in the departments the board lists. Weapons, prescription medicine, live animals for slaughter, land without documents and anything else illegal are not posted here, and a listing we see breaking that comes down.'
    ],
    [
        'Does Kuikar charge a shop today?',
        'No rent and no commission while the marketplace is filling. If that changes, the rate goes on the Terms page before any charge appears, and a shop is told on its dashboard.'
    ],
    [
        'I forgot my shop password.',
        'There is no self-service reset for a marketplace shop yet. Write to support@kuikar.com from the email address on the shop\'s own record, with your shop name and username, and Kuikar will verify you and set a new password by hand.'
    ]
];

function faq([q, a]) {
    return `
        <details class="faq">
            <summary><span>${esc(q)}</span>${icon('chevron-down', { class: 'mk-ico-sm' })}</summary>
            <p>${esc(a)}</p>
        </details>`;
}

function helpCard(id, kicker, title, rows) {
    return `
        <section class="help-card" id="${id}">
            <p class="help-kicker">${esc(kicker)}</p>
            <h2>${esc(title)}</h2>
            <ol class="help-steps">
                ${rows.map(step => `<li>${esc(step)}</li>`).join('')}
            </ol>
        </section>`;
}

export async function renderSupport(page) {
    const region = getRegion() || 'All Nigeria';
    const currency = CURRENCIES.find(c => c.code === getCurrency());

    page.innerHTML = `
        <div class="wrap wrap-wide">
            <div class="page-head">
                <h1>Support</h1>
                <p>How the board works for a buyer, how it works for a shop, and what to do when
                    something on it is wrong. Written for the marketplace at shop.kuikar.com —
                    for the KuikAR business app, use the support desk inside your account.</p>
            </div>

            <div class="help-grid">
                ${helpCard('buying', 'For buyers', 'Finding something and asking about it', [
                    'Search, or open Categories and pick a department. Both lead to the same list of live listings.',
                    'Narrow it with the filters on the results page: goods or services, the state, a maximum price, and the order the list comes back in.',
                    'Open a listing to see the shop, the location and what the seller wrote. A shop with a tick has been checked by Kuikar before being allowed to post.',
                    'Use the enquiry form on the listing to ask your question. The shop answers on the phone or email you give, not inside Kuikar.',
                    'Agree the price, see the item, then pay the shop. Kuikar does not hold money on a listing.'
                ])}
                ${helpCard('selling', 'For shops', 'Opening a shop and posting listings', [
                    'Apply at Start selling. You give the shop name, who owns it, where it is, what it sells, and how a buyer reaches you.',
                    'A person at Kuikar reviews the application. Until it is approved nothing you write goes live.',
                    'Sign in with the shop name, your username and your password. Handles on this board end in @shop.kuikar.com.',
                    'Post a listing from your dashboard: title, what it is, price or "price on request", photos, department, city and state.',
                    'Buyer enquiries arrive in Enquiries. You can mark one read or archive it, and reply to the buyer directly.',
                    'Everything is free today: no rent for the space and no commission on a sale.'
                ])}
                ${helpCard('safety', 'Before you pay', 'Staying safe on a board of strangers', [
                    'Deal with one shop at a time and keep the conversation about the thing you are buying.',
                    'Never pay a deposit to "hold" an item you have not seen, and never pay to be allowed to enquire.',
                    'Meet in a public place, or collect from the shop\'s own address. The location on a listing is the address the shop gave us.',
                    'Keep the receipts, and keep your side of the agreement in messages rather than only in a call.',
                    'If a price is far under what the same thing costs everywhere else, that is the warning, not the bargain.'
                ])}
                ${helpCard('report', 'When something is wrong', 'Telling Kuikar about a shop or a listing', [
                    'Write to support@kuikar.com with the listing address (it starts with /l/) or the shop name, and say what happened.',
                    'A screenshot of what you were asked for helps, especially if money was requested before anything was seen.',
                    'Kuikar can hide a listing and put a shop on hold without waiting for the buyer and the shop to agree. A shop on hold stops appearing on the board.',
                    'Kuikar is not a court: it cannot refund a payment made directly to a shop. For a paid dispute, the police or the payment provider you used is the route.'
                ])}
            </div>

            <div class="card card-gap" id="your-device">
                <h2>Your region, language and prices</h2>
                <p class="muted">Three settings live on the device you are using, not in a shop account, so
                    they are remembered for a buyer who never signs in. Open them from
                    <strong>Region and language</strong> in the account menu, or from the globe button in the bar.</p>
                <dl class="set-list">
                    <div><dt>Area</dt><dd>${icon('map-pin', { class: 'mk-ico-sm' })}${esc(region)}</dd></div>
                    <div><dt>Language</dt><dd>${icon('languages', { class: 'mk-ico-sm' })}English${LANGUAGES_SOON.length ? ` — ${esc(LANGUAGES_SOON.join(', '))} are on the way` : ''}</dd></div>
                    <div><dt>Prices shown in</dt><dd>${icon('coins', { class: 'mk-ico-sm' })}${esc(currency.name)}${currency.code === 'NGN' ? '' : ' (indicative — the shop is still paid naira)'}</dd></div>
                </dl>
                <p class="small muted">A converted price is a reading aid. It is calculated from a public
                    reference rate that is refreshed on your device, and it is never what a shop is owed.</p>
            </div>

            <div class="card card-gap">
                <h2>Questions people ask</h2>
                <div class="faq-list">
                    ${FAQS.map(faq).join('')}
                </div>
            </div>

            <div class="card card-gap" id="contact">
                <h2>Still stuck?</h2>
                <p class="muted">Everything on this page describes what the board does today. If what you
                    are seeing is different, that is worth telling us.</p>
                <ul class="point-list">
                    <li>${icon('mail', { class: 'mk-ico-sm' })}<span><strong>Email</strong> <a href="mailto:support@kuikar.com">support@kuikar.com</a> — say whether you are a buyer or a shop, and include the listing or shop name.</span></li>
                    <li>${icon('store', { class: 'mk-ico-sm' })}<span><strong>Running a business on KuikAR?</strong> Your app support desk is at <a href="https://pos.kuikar.com/support">pos.kuikar.com/support</a>, where an agent can see your tenant.</span></li>
                    <li>${icon('shield-check', { class: 'mk-ico-sm' })}<span><strong>The rules</strong> are at <a href="https://pos.kuikar.com/terms">Terms</a> and <a href="https://pos.kuikar.com/privacy">Privacy</a>.</span></li>
                </ul>
            </div>
        </div>`;
}
