// support.js
// The job board's own help page. It lives on the board rather than inside the header because a reader
// who needs it is usually part-way through something — a vacancy they cannot apply to, a company they do
// not trust — and an answer buried in a flyout they have to keep open is not an answer. Every sentence
// here describes the board as it works today: there are no interviews, no offers and no KuikAR-held
// money to explain, because there are none.

import { esc } from '../format.js?v=102';
import { icon } from '/market/js/icons.js?v=102';
import { CURRENCIES, LANGUAGES_SOON, getCurrency, getRegion } from '/market/js/prefs.js?v=102';
import { reportButton } from './parts.js?v=102';

const FAQS = [
    [
        'Are the companies on this board real?',
        'Some are and some are ours. A company marked Example was written by KuikAR to show what a company page looks like while employers are still arriving — nobody works there and an application sent to it goes nowhere. Every other company registered itself and opened on the board at once, unread by a person. What it must pass before its first vacancy is an identity check.'
    ],
    [
        'Why does a company need an identity check to post?',
        'Because a stranger is about to hand that company a phone number and a CV. A company opens on the board the moment it registers, but before its first vacancy the owner passes one identity check: the name on their ID, an identity number, and a selfie matched to it. The tick beside a company\'s name means that check passed — it is not a guarantee of the salary, the job, or what happens after you are hired.'
    ],
    [
        'Does it cost anything to apply?',
        'Nothing, and it never will. KuikAR does not charge a candidate to read a vacancy, to apply, or to be considered. A company that asks for money before an interview — for a form, for training, for transport, for a background check — is breaking the one rule of this board. Report it and send nothing.'
    ],
    [
        'How does a company contact me after I apply?',
        'On the phone number or email address you left in the form. KuikAR does not relay messages and has no chat inside the board, so keep the details you give reachable. Nothing about your application is visible to any company but that one.'
    ],
    [
        'I applied and nobody answered. What now?',
        'Nothing on this board obliges a company to reply, and most receive more applications than they read. Keep applying elsewhere, and treat a vacancy whose closing date has passed as gone. If a company posted something dishonest, tell us through the report form.'
    ],
    [
        'How long does it take to open a company?',
        'There is no application to wait on: the company is on the board as soon as you register it, labelled a new company. Posting a vacancy waits on one identity check, taken from your dashboard. Nothing is emailed to you — the dashboard says whether that check is waiting, passed or refused.'
    ],
    [
        'What kind of vacancy may be posted?',
        'Real work a company can actually offer in Nigeria, in the fields the board lists. Paid "jobs" that are really recruitment scams, foreign-work visas sold as employment, MLM and "bring two friends" schemes, pyramid and money-doubling offers, and anything illegal are not posted here — and a vacancy we see breaking that comes down, with the company put on hold.'
    ],
    [
        'Does KuikAR charge a company today?',
        'Nothing per vacancy and nothing per applicant while the board is filling. If that changes, the price is written on the Terms page before any charge appears, and a company already posting is told on its dashboard.'
    ],
    [
        'I forgot my company password.',
        'There is no self-service reset for a company account yet. Use the form at kuikar.com/contact with your company name and username, from a contact detail on the company\'s own record, and KuikAR will verify you and set a new password by hand.'
    ]
];

function faq([q, a]) {
    return `
        <details class="faq">
            <summary><span>${esc(q)}</span>${icon('chevron-down', { class: 'mk-ico-sm' })}</summary>
            <p>${esc(a)}</p>
        </details>`;
}

// `extra` is raw markup placed under the steps — the one place a help card needs to hand the reader an
// action rather than an instruction (the report sheet lives on this page, so a card can open it instead
// of telling someone to write an email).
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
                <p>How the board works for someone looking for work, how it works for a company that is
                    hiring, and what to do when something on it is wrong. Written for jobs.kuikar.com —
                    for the KuikAR business app, use the support desk inside your account.</p>
            </div>

            <div class="help-grid">
                ${helpCard('finding', 'For candidates', 'Finding a vacancy and applying for it', [
                    'Search, or open Fields and pick the kind of work. Both lead to the same list of live vacancies.',
                    'Narrow it with the filter sheet: kind of work, whether it is on-site or remote, the state, a lowest monthly pay, and the order the list comes back in.',
                    'Open a vacancy to read the company, the pay, the years asked for and the last day to apply. A company marked Identity verified passed an identity check before posting; one marked New company has not posted yet; one marked Example is ours.',
                    'Press Send application. Your name, your contact, an optional CV link and what you wrote arrive in that company\'s dashboard and nowhere else.',
                    'Keeping a vacancy with the bookmark puts it on your shortlist in this browser. It reserves nothing and the company is not told.'
                ])}
                ${helpCard('hiring', 'For companies', 'Registering and posting a vacancy', [
                    'Register at Hire with us. You give the company name, who you are, where the company works, what it does, and how candidates reach you. The company is on the board at once, labelled a new company.',
                    'Before your first vacancy, verify your identity from the dashboard: the name on your ID, an identity number, and a selfie to match. The check passes and posting opens; nothing is emailed to you.',
                    'Sign in with the company name, your username and your password. Handles on this board end in @jobs.kuikar.com.',
                    'Post a vacancy from your dashboard: title, what the work is, what you are looking for, the field, the pay and how often it is paid, the openings, the place, and the last day to apply.',
                    'Applications arrive in the Applications tab. Mark one read or close it, then call or write to the candidate yourself.',
                    'Mark a vacancy filled when someone has the job — a stale opening is the thing candidates complain about most, and it is your own button, not ours.',
                    'Everything is free today: nothing per vacancy and nothing per applicant.']
                )}
                ${helpCard('safety', 'Before you send anything', 'Staying safe on a board of strangers', [
                    'Never pay to be considered. No application fee, no training fee, no ID or registration charge, no money for transport to an interview.',
                    'Never pay for equipment, a uniform, a background check or a visa. A real employer pays those, or tells you to bring your own laptop.',
                    'Meet at the company\'s stated address, in daylight, in a place with other people. A first interview in a house, a hotel room or a car is a reason to leave.',
                    'Do not hand over your BVN, your bank login, your card PIN, or photographs of your ID before an offer exists.',
                    'If the pay is far above what the same work earns and none of your experience was asked about, that is the warning, not the opportunity.',
                    'A company asking you to recruit friends, deposit money and withdraw it, or "process payments" from home is running a scam. Report it.']
                )}
                ${helpCard('report', 'When something is wrong', 'Telling KuikAR about a company or a vacancy', [
                    'Use the Report link on the vacancy or the company page, or the button below: say what is wrong, and add the company or the vacancy if the form did not already know it.',
                    'Say plainly what happened, including whether money was asked for and at what stage. A quote from the message is worth more than a summary.',
                    'A person reads every report. KuikAR can take a vacancy down and put a company on hold without waiting for both sides to agree, and a company on hold stops appearing on the board.',
                    'KuikAR is not a court: it cannot refund money you sent a company, and it cannot force anyone to hire or to reply. For a theft, the police and your bank are the route.'
                ], `<p class="help-act">${reportButton({ primary: true })}</p>`)}
            </div>

            <div class="card card-gap" id="your-device">
                <h2>Your area, language and pay</h2>
                <p class="muted">Three settings live on the device you are using, not in a company account, so they
                    are remembered for a candidate who never signs in. Open them from
                    <strong>Filter the board</strong> in the bar.</p>
                <dl class="set-list">
                    <div><dt>Area</dt><dd>${icon('map-pin', { class: 'mk-ico-sm' })}${esc(region)}</dd></div>
                    <div><dt>Language</dt><dd>${icon('languages', { class: 'mk-ico-sm' })}English${LANGUAGES_SOON.length ? ` — ${esc(LANGUAGES_SOON.join(', '))} are on the way` : ''}</dd></div>
                    <div><dt>Pay shown in</dt><dd>${icon('coins', { class: 'mk-ico-sm' })}${esc(currency.name)}${currency.code === 'NGN' ? '' : ' (indicative — the company pays naira)'}</dd></div>
                </dl>
                <p class="small muted">A converted figure is a reading aid. It comes from a public reference rate
                    refreshed on your device, and it is never what a company has offered. The naira amount is on
                    every vacancy you hover.</p>
            </div>

            <div class="card card-gap">
                <h2>Questions people ask</h2>
                <div class="faq-list">
                    ${FAQS.map(faq).join('')}
                </div>
            </div>

            <div class="card card-gap" id="contact">
                <h2>Still stuck?</h2>
                <p class="muted">Everything on this page describes what the board does today. If what you are
                    seeing is different, that is worth telling us.</p>
                <ul class="point-list">
                    <li>${icon('mail', { class: 'mk-ico-sm' })}<span><strong>Write to us</strong> at <a href="https://kuikar.com/contact">kuikar.com/contact</a> — say whether you are a candidate or a company, and include the vacancy or company name.</span></li>
                    <li>${icon('building-2', { class: 'mk-ico-sm' })}<span><strong>Buying and selling too?</strong> The market is at <a href="https://shop.kuikar.com">shop.kuikar.com</a>, and it has its own help page.</span></li>
                    <li>${icon('briefcase', { class: 'mk-ico-sm' })}<span><strong>Running a business on KuikAR?</strong> Your app support desk is at <a href="https://pos.kuikar.com/support">pos.kuikar.com/support</a>, where an agent can see your tenant.</span></li>
                    <li>${icon('shield-check', { class: 'mk-ico-sm' })}<span><strong>The rules</strong> are at <a href="https://kuikar.com/terms">Terms</a> and <a href="https://kuikar.com/privacy">Privacy</a>.</span></li>
                </ul>
            </div>
        </div>`;
}
