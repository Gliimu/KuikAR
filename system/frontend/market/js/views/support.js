// support.js
// The marketplace's own help page. It lives on shop.kuikar.com rather than inside the
// header because a buyer who needs it is usually part-way through something — a chat that
// will not open, a shop they do not trust — and an answer buried in a flyout they have
// to keep open is not an answer. Every sentence here describes the board as it works today:
// a buyer can chat with a shop or place an order, KuIKAR never holds the money, and there is no
// returns desk to explain.

import { esc } from '../format.js?v=167';
import { icon } from '../icons.js?v=167';
import { reportButton } from './parts.js?v=167';
import { CURRENCIES, LANGUAGES_SOON, getCurrency, getRegion } from '../prefs.js?v=167';

const FAQS = [
    [
        'Are the shops on this board real?',
        'Some are and some are ours. A shop marked Example was written by KuikAR to show what a shop page looks like while sellers are still arriving. A shop marked Identity verified passed an identity check: its owner matched a selfie to a government identity number before posting. A shop marked New shop has opened and has not posted yet. A shop that fails the check is marked Not verified and cannot post.'
    ],
    [
        'Why does a shop have to verify its identity before the first listing?',
        'Because a stranger is about to give that shop a phone number. A shop opens as soon as it is written — nobody reads an application first — but posting waits on an identity check, so nobody sells behind a made-up name. The mark beside a shop\'s name means that check passed; it is not a guarantee of the goods, the price, or what happens after you agree a deal.'
    ],
    [
        'Can I pay through KuikAR?',
        'No — KuIKAR never holds your money. You can place an order on a listing and pay the shop when you collect or receive the item, by bank transfer with the receipt attached, or through the shop\'s own Paystack link if it offers one. Anyone who says KuikAR will hold your money, or asks for a deposit before you have seen the item, is not using this board the way it works.'
    ],
    [
        'What happens after I place an order?',
        'The shop confirms it, prepares it and marks it ready; you collect it or it is delivered, then the order is completed and recorded on the shop\'s side. You can cancel while it is still new, and attach a transfer receipt from your orders page. Delivery is paid to the shop or its rider on arrival, never to KuIKAR.'
    ],
    [
        'How does a buyer contact a shop?',
        'Two ways. Press Ask the shop on the listing and a conversation opens inside KuikAR Market — it takes a free account and you never have to give the shop your phone number or email address. Every shop also publishes its own number and email on its listings, which you can call or write to without signing in at all.'
    ],
    [
        'I asked a question and nobody answered. What now?',
        'Nothing on this board obliges a shop to reply. Prices move and stock runs out, so a listing being older than a few days is not a fault. Use the board\'s search to find another shop for the same thing, and tell us through the report form if you think the listing is dead or dishonest.'
    ],
    [
        'How long does a shop application take, and how do I hear about it?',
        'There is no application to wait for: the shop opens the moment you write it and appears as a new shop. The one wait is the identity check before your first listing — the provider usually answers in seconds, and if it cannot, a person checks it and the dashboard shows the answer. Nothing is emailed to you.'
    ],
    [
        'What can a shop post?',
        'Goods and services a real shop can actually deliver in Nigeria, in the departments the board lists. Weapons, prescription medicine, live animals for slaughter, land without documents and anything else illegal are not posted here, and a listing we see breaking that comes down.'
    ],
    [
        'Does KuikAR charge a shop today?',
        'Opening a shop, posting, selling and chatting with buyers are free, with no rent and no commission. A free shop posts for the seven days after it opens, and keeps one post back if it used none of that week. Three optional plans exist. Regular and Pro add room on a listing: ten photos instead of three, and one video on Regular or two on Pro. Promax carries the same room and adds a shop of its own — no KuikAR bar across the top of your pages, an Add to Home Screen button under your own name and picture, and your newest listing placed in front of buyers on the board and on partner pages for as long as the plan runs, with no campaign to set up and no ad budget to spend. Their prices are shown on the shop\'s own plan page, not here.'
    ],
    [
        'What happens when a paid plan runs out?',
        'The shop goes back to Free when the paid months end. Listings already on the board stay up; the smaller photo and video limits apply the next time a listing is saved, and so does the seven-day posting window — counted from the day the plan ended, so a lapsed shop still gets its week. Buying more months stacks them on whatever time is left, so renewing early loses nothing.'
    ],
    [
        'I forgot my shop password.',
        'There is no self-service reset for a market shop yet. Use the form at kuikar.com/contact from the email address on the shop\'s own record, with your shop name and username, and KuikAR will verify you and set a new password by hand.'
    ]
];

function faq([q, a]) {
    return `
        <details class="faq">
            <summary><span>${esc(q)}</span>${icon('chevron-down', { class: 'mk-ico-sm' })}</summary>
            <p>${esc(a)}</p>
        </details>`;
}

// `extra` is raw markup placed under the steps — the one place a help card needs to hand
// the reader an action rather than an instruction (the report sheet lives on this page, so a
// card can open it instead of telling someone to write an email).
function helpCard(id, kicker, title, rows, extra = '') {
    return `
        <section class="help-card" id="${id}">
            <p class="help-kicker">${esc(kicker)}</p>
            <h2>${esc(title)}</h2>
            <ol class="help-steps">
                ${rows.map(step => `<li>${esc(step)}</li>`).join('')}
            </ol>
            ${extra}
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
                    something on it is wrong. Written for the market at shop.kuikar.com —
                    for the KuikAR business app, use the support desk inside your account.</p>
            </div>

            <div class="help-grid">
                ${helpCard('buying', 'For buyers', 'Finding something and asking about it', [
                    'Search, or open Categories and pick a department. Both lead to the same list of live listings.',
                    'Narrow it with the filters on the results page: goods or services, the state, a maximum price, and the order the list comes back in.',
                    'Open a listing to see the shop, the location and what the seller wrote. Anyone who posts passed an identity check, so the mark reads Identity verified; a shop that has not posted yet is marked New shop, and one marked Example is ours.',
                    'Press Ask the shop to open a conversation inside KuikAR Market. It needs a free account — a username and a password, nothing else. You never give a shop your phone number or email address. Prefer to call? The number on the listing is the shop\'s own and needs no account at all.',
                    'Fixed price? Press Buy now: choose pickup or delivery, and pay the shop when you collect or receive the item — cash, transfer with the receipt attached, or the shop\'s own Paystack link.',
                    'Your orders live on your orders page. Cancel while an order is still new, attach a transfer receipt, and see what the shop has confirmed.'
                ])}
                ${helpCard('selling', 'For shops', 'Opening a shop and posting listings', [
                    'Start selling. You give the shop name, who owns it, where it is, what it sells, and how a buyer reaches you.',
                    'The shop opens at once and appears on the board as a new shop. Nobody reviews it first.',
                    'Sign in with the shop name, your username and your password — or with the KuIKAR account that opened it.',
                    'Before the first listing, verify your identity: the name on your ID, a NIN, a driver\'s licence or an international passport, the document photo and a selfie. Never a bank number. The pictures are deleted as soon as the check is answered.',
                    'Post a listing from your dashboard: title, what it is, price or "price on request", photos, department, city and state.',
                    'Buyers message you in Shop chat, and you answer there. A buyer who would rather call uses the phone number you publish on your listings — you set it under Shop details.',
                    'Orders arrive in your Orders tab: confirm, mark ready, then complete when the buyer has the item. Completing an order records the sale, and in a POS shop it lands in your takings.',
                    'Opening, posting and selling are free — no rent and no commission. The optional Regular, Pro and Promax plans are described on your own plan page.'
                ])}
                ${helpCard('safety', 'Before you pay', 'Staying safe on a board of strangers', [
                    'Deal with one shop at a time and keep the conversation about the thing you are buying.',
                    'Never pay a deposit to "hold" an item you have not seen, and never pay to be allowed to message a shop.',
                    'Meet in a public place, or collect from the shop\'s own address. The location on a listing is the address the shop gave us.',
                    'Keep the receipts, and keep your side of the agreement in messages rather than only in a call.',
                    'If a price is far under what the same thing costs everywhere else, that is the warning, not the bargain.'
                ])}
                ${helpCard('report', 'When something is wrong', 'Telling KuikAR about a shop or a listing', [
                    'Use the report form on the listing or the shop page: say what is wrong, and add the shop or listing if the form did not already know it.',
                    'Say plainly what happened, including whether money was asked for before anything was seen. A quote from the message is worth more than a summary.',
                    'A person reads every report. KuikAR can hide a listing and put a shop on hold without waiting for the buyer and the shop to agree, and a shop on hold stops appearing on the board.',
                    'KuikAR is not a court: it cannot refund a payment made directly to a shop. For a paid dispute, the police or the payment provider you used is the route.'
                ], `<p class="help-act">${reportButton({ primary: true })}</p>`)}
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
                    <li>${icon('mail', { class: 'mk-ico-sm' })}<span><strong>Write to us</strong> at <a href="https://kuikar.com/contact">kuikar.com/contact</a> — say whether you are a buyer or a shop, and include the listing or shop name.</span></li>
                    <li>${icon('store', { class: 'mk-ico-sm' })}<span><strong>Running a business on KuikAR?</strong> Your app support desk is at <a href="https://pos.kuikar.com/support">pos.kuikar.com/support</a>, where an agent can see your tenant.</span></li>
                    <li>${icon('shield-check', { class: 'mk-ico-sm' })}<span><strong>The rules</strong> are at <a href="https://kuikar.com/terms">Terms</a> and <a href="https://kuikar.com/privacy">Privacy</a>.</span></li>
                </ul>
            </div>
        </div>`;
}
