// home.js
// The front page: the newest vacancies, and the way in for a company that wants to hire.
//
// The marketplace opens with printed campaign art; this board deliberately does not, because no such
// art exists for jobs yet and a picture of a stranger is a lie on a board whose whole promise is that
// the companies are checked. The hero is set in type instead, on the same tokens as the rest of KuikAR.

import { browsePostings } from '../api.js?v=161';
import { esc } from '../format.js?v=161';
import { getRegion } from '/market/js/prefs.js?v=161';
import { icon } from '/market/js/icons.js?v=161';
import { errorBox, loadingRows, postingGrid, emptyBox, readError, safetyStrip, noteBoardResults } from './parts.js?v=161';

function hero() {
    return `
        <section class="jobs-hero">
            <p class="jobs-kicker">KuikAR jobs · Nigeria</p>
            <h1>Work for companies we checked.</h1>
            <p class="jobs-lede">Find work or hire. Companies checked by ID before their first vacancy, applications go
                straight to them, and a job never costs you money.</p>
            <div class="jobs-actions">
                <button class="btn btn-primary" type="button" data-search-toggle>
                    ${icon('search', { class: 'mk-ico-sm' })}Search for work
                </button>
                <a class="link-more" href="/start-hiring">Hire with us</a>
            </div>
            <ul class="jobs-facts">
                <li>${icon('shield-check', { class: 'mk-ico-sm' })}<span>ID checked first</span></li>
                <li>${icon('banknote', { class: 'mk-ico-sm' })}<span>Free for candidates</span></li>
                <li>${icon('mail', { class: 'mk-ico-sm' })}<span>Details go to that company only</span></li>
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
                <h2>Hiring? Post free</h2>
                <p class="muted">Register your company, pass one identity check, then post and read applications.</p>
                <ul class="point-list">
                    <li>${icon('banknote', { class: 'mk-ico-sm' })}<span><strong>No fee per applicant.</strong>
                        You contact them on your own terms.</span></li>
                    <li>${icon('shield-check', { class: 'mk-ico-sm' })}<span><strong>Owner ID checked</strong>
                        before your first vacancy.</span></li>
                    <li>${icon('users', { class: 'mk-ico-sm' })}<span><strong>Applications land in your dashboard.</strong>
                        Reply by phone or email, and mark what you have read.</span></li>
                    <li>${icon('building-2', { class: 'mk-ico-sm' })}<span><strong>Your own company page.</strong></span></li>
                </ul>
                <div class="form-actions">
                    <a class="btn btn-primary" href="/start-hiring">${icon('plus', { class: 'mk-ico-sm' })}Register a company</a>
                    <a class="link-more" href="/sign-in">I already have one</a>
                </div>
            </div>
        </div>`;

    const target = document.getElementById('home-list');
    try {
        const { items } = await browsePostings({ state: area });
        noteBoardResults(items.length);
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
        noteBoardResults(0);
    }
}
