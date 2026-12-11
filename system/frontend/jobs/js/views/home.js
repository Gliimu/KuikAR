// home.js
// The front page: the newest vacancies, and the way in for a company that wants to hire.
//
// The marketplace opens with printed campaign art; this board deliberately does not, because no such
// art exists for jobs yet and a picture of a stranger is a lie on a board whose whole promise is that
// the companies are checked. The hero is set in type instead, on the same tokens as the rest of KuikAR.

import { browsePostings } from '../api.js?v=100';
import { esc } from '../format.js?v=100';
import { getRegion } from '/market/js/prefs.js?v=100';
import { icon } from '/market/js/icons.js?v=100';
import { errorBox, loadingRows, postingGrid, emptyBox, readError, safetyStrip } from './parts.js?v=100';

function hero() {
    return `
        <section class="jobs-hero">
            <p class="jobs-kicker">KuikAR jobs · Nigeria</p>
            <h1>Work from companies that proved who they are.</h1>
            <p class="jobs-lede">Before a vacancy appears here, the company behind it passes a one-time identity check
                — a name, an ID number and a face against the Nigerian record.
                Applications go straight to the company, and KuikAR never asks you to pay for a job —
                not for a form, not for training, not for transport.</p>
            <div class="jobs-actions">
                <button class="btn btn-primary" type="button" data-search-toggle>
                    ${icon('search', { class: 'mk-ico-sm' })}Search for work
                </button>
                <a class="btn" href="/start-hiring">${icon('building-2', { class: 'mk-ico-sm' })}Hire with us</a>
            </div>
            <ul class="jobs-facts">
                <li>${icon('shield-check', { class: 'mk-ico-sm' })}<span>Identity checked before the first vacancy</span></li>
                <li>${icon('banknote', { class: 'mk-ico-sm' })}<span>Free for candidates, free to post today</span></li>
                <li>${icon('mail', { class: 'mk-ico-sm' })}<span>Your details go to that company only</span></li>
            </ul>
        </section>`;
}

export async function renderHome(page, { categories }) {
    // The area on the bar scopes the front board too, so the heading has to name it: an empty column
    // under a heading that promises everything is a bug report waiting to happen.
    const area = getRegion();
    page.innerHTML = `
        <div class="wrap">
            ${hero()}
            <div class="section-head">
                <h2>Fresh on the board${area ? ` in ${esc(area)}` : ''}</h2>
                ${area
                    ? `<button class="btn btn-sm" type="button" data-region-clear>${icon('globe', { class: 'mk-ico-sm' })}All Nigeria</button>`
                    : ''}
            </div>
            <div id="home-list">${loadingRows(6)}</div>
            ${categories.length ? `
                <div class="field-chips" aria-label="Fields to browse">
                    ${categories.slice(0, 10).map(cat => `<a class="pill" href="/c/${esc(cat.slug)}">${esc(cat.name)}</a>`).join('')}
                </div>` : ''}
            <div class="card card-gap">
                <h2>Hiring? Post the vacancy free</h2>
                <p class="muted">KuikAR is filling the job board first and charging later, so a company costs nothing
                    to register today. Register who you are, pass one identity check, then post vacancies and read
                    the applications they receive.</p>
                <ul class="point-list">
                    <li>${icon('banknote', { class: 'mk-ico-sm' })}<span><strong>No fee per applicant.</strong>
                        The people who apply are yours to contact, on whatever terms you agree.</span></li>
                    <li>${icon('shield-check', { class: 'mk-ico-sm' })}<span><strong>We check the person behind it.</strong>
                        A vacancy appears only after the owner's identity check passes — a name, an ID number and
                        a face — which is what makes your listing
                        worth trusting.</span></li>
                    <li>${icon('users', { class: 'mk-ico-sm' })}<span><strong>Applications land in your dashboard.</strong>
                        Reply on the phone or email each person left, and mark what you have already read.</span></li>
                    <li>${icon('building-2', { class: 'mk-ico-sm' })}<span><strong>Your own page.</strong>
                        Every company gets an address candidates can return to and read you at.</span></li>
                </ul>
                <div class="form-actions">
                    <a class="btn btn-primary" href="/start-hiring">${icon('plus', { class: 'mk-ico-sm' })}Register a company</a>
                    <a class="btn" href="/sign-in">${icon('user', { class: 'mk-ico-sm' })}I already have one</a>
                </div>
            </div>
        </div>`;

    const target = document.getElementById('home-list');
    try {
        const { items } = await browsePostings({ state: area });
        if (items.length) {
            target.innerHTML = postingGrid(items) + safetyStrip();
        } else if (area) {
            target.innerHTML = emptyBox(`Nothing posted in ${area} yet`,
                'No company has listed from there yet. The rest of the board is open to you now, and a company that needs work done can post it itself.',
                `<button class="btn btn-primary" type="button" data-region-clear>${icon('globe', { class: 'mk-ico-sm' })}Show all of Nigeria</button>
                 <a class="btn" href="/start-hiring">Register a company</a>`, 'map-pin');
        } else {
            target.innerHTML = emptyBox('The board is being hung',
                'No company has posted a vacancy yet. A company can register and post today.',
                '<a class="btn btn-primary" href="/start-hiring">Be the first to hire</a>', 'briefcase');
        }
    } catch (error) {
        target.innerHTML = errorBox(readError(error, 'The vacancies could not be loaded.'));
    }
}
