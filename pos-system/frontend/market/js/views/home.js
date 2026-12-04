// home.js
// The front page: what is on the board right now, and the way in for a seller.

import { browseListings } from '../api.js?v=37';
import { esc } from '../format.js?v=37';
import { getRegion } from '../prefs.js?v=37';
import { listingGrid, loadingGrid, errorBox, emptyBox, safetyStrip } from './parts.js?v=37';
import { icon } from '../icons.js?v=37';

// Three things a stranger needs to believe before they hand over a phone number,
// each one already true of the board. Nothing here invents stock or prices.
// Each slide carries a picture of the kind of thing on the board rather than a stock
// smile, so the image says "goods and services" and never names a shop or a price.
const SLIDES = [
    {
        kicker: 'For sellers',
        title: 'Rent space free while the board fills',
        body: 'One form, checked by a person, then your listings go live. No rent and no commission today.',
        link: ['/start-selling', 'Open a shop'],
        img: '/market/img/carousel-selling.jpg?v=37',
        alt: 'Empty market crates and basins stacked ready for goods'
    },
    {
        kicker: 'For buyers',
        title: 'Every shop is checked before it opens',
        body: 'Look for the tick, then deal with the shop yourself. Kuikar holds no money and never asks for a deposit.',
        link: ['/search', 'Browse the board'],
        img: '/market/img/carousel-verified.jpg?v=37',
        alt: 'A stall of household goods laid out on a table'
    },
    {
        kicker: 'Not only goods',
        title: 'Tailors, plumbers and photographers list too',
        body: 'A service gets the same shop page, the same enquiry inbox and the same search as a crate of tomatoes.',
        link: ['/c/services', 'See services'],
        img: '/market/img/carousel-services.jpg?v=37',
        alt: 'A sewing machine and folded cloth in a small workshop'
    }
];

function board() {
    // The first slide is what the board opens on, so it is fetched at once; the other two are off
    // the edge of the track and can wait until a swipe brings them near.
    // The picture is the slide — it runs the whole width, the way a Jumia or Temu banner does — and
    // the sentence sits over its lower edge on the same neutral glass the bar uses, so the words stay
    // readable whatever the photograph is doing behind them. The image carries the link too, but as a
    // duplicate a keyboard and a screen reader never meet: the panel's own link is the one stop.
    const slides = SLIDES.map((slide, n) => `
        <article class="carousel-slide">
            <a class="carousel-shot" href="${esc(slide.link[0])}" tabindex="-1" aria-hidden="true">
                <img class="carousel-img" src="${esc(slide.img)}" alt="${esc(slide.alt)}" width="1600" height="700"
                    loading="${n === 0 ? 'eager' : 'lazy'}"${n === 0 ? ' fetchpriority="high"' : ''}>
            </a>
            <div class="carousel-copy">
                <p class="carousel-kicker">${esc(slide.kicker)}</p>
                <h2>${esc(slide.title)}</h2>
                <p class="muted">${esc(slide.body)}</p>
                <a class="carousel-link" href="${esc(slide.link[0])}">${esc(slide.link[1])}${icon('arrow-up-right', { class: 'mk-ico-sm' })}</a>
            </div>
        </article>`).join('');

    return `
        <section class="carousel" aria-label="Working the board" aria-roledescription="carousel">
            <p class="visually-hidden">${esc(SLIDES[0].alt)}</p>
            <div class="carousel-track" tabindex="0">
                ${slides}
            </div>
            <div class="carousel-nav">
                ${SLIDES.map((_, n) => `<button class="carousel-dot${n === 0 ? ' is-active' : ''}" type="button"
                    data-to="${n}" aria-label="Message ${n + 1} of ${SLIDES.length}"></button>`).join('')}
            </div>
        </section>`;
}

function turnWheel(root) {
    const track = root.querySelector('.carousel-track');
    const count = track.children.length;
    if (count < 2) return;

    const dots = [...root.querySelectorAll('.carousel-dot')];
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let index = 0;
    let held = false;

    const mark = () => dots.forEach((dot, n) => dot.classList.toggle('is-active', n === index));
    const goTo = (i) => {
        index = (i + count) % count;
        track.scrollTo({ left: index * track.clientWidth, behavior: still ? 'auto' : 'smooth' });
        mark();
    };

    dots.forEach((dot, n) => dot.addEventListener('click', () => goTo(n)));

    // A swipe is as good as a click, so the dots follow the scroll rather than
    // telling it what to do.
    let settle;
    track.addEventListener('scroll', () => {
        cancelAnimationFrame(settle);
        settle = requestAnimationFrame(() => {
            const landed = Math.round(track.scrollLeft / track.clientWidth);
            if (landed !== index) { index = landed; mark(); }
        });
    });

    track.addEventListener('keydown', event => {
        if (event.key === 'ArrowRight') { event.preventDefault(); goTo(index + 1); }
        if (event.key === 'ArrowLeft') { event.preventDefault(); goTo(index - 1); }
    });

    ['pointerenter', 'focusin'].forEach(name => root.addEventListener(name, () => { held = true; }));
    ['pointerleave', 'focusout'].forEach(name => root.addEventListener(name, () => { held = false; }));

    if (still) return;

    // The router throws this node away without asking, so the timer watches for
    // its own orphaning instead of expecting a teardown hook that does not exist.
    const timer = setInterval(() => {
        if (!root.isConnected) {
            clearInterval(timer);
            return;
        }
        if (!held && !document.hidden) goTo(index + 1);
    }, 6500);
}

export async function renderHome(page) {
    // The area chosen on the bar scopes the front board too, which is why the heading says
    // what is being shown: an empty column under a heading that promises everything is a bug
    // report waiting to happen.
    const area = getRegion();
    page.innerHTML = `
        <div class="wrap">
            ${board()}
            <div class="section-head">
                <h2>Fresh on the board${area ? ` in ${esc(area)}` : ''}</h2>
                ${area
                    ? `<button class="btn btn-sm" type="button" data-region-clear>${icon('globe', { class: 'mk-ico-sm' })}All Nigeria</button>`
                    : `<a class="btn btn-sm" href="/search">${icon('search', { class: 'mk-ico-sm' })}See everything</a>`}
            </div>
            <div id="home-grid">${loadingGrid(8)}</div>
            <div class="card card-gap">
                <h2>Selling something? Rent space free</h2>
                <p class="muted">Kuikar is filling the marketplace first and charging later, so a shop costs nothing
                    to open today. Tell us who you are, we check you, then you can post goods and services.</p>
                <ul class="point-list">
                    <li>${icon('banknote', { class: 'mk-ico-sm' })}<span><strong>No commission on a sale.</strong>
                        The buyer pays you, not us.</span></li>
                    <li>${icon('shield-check', { class: 'mk-ico-sm' })}<span><strong>We check you first.</strong>
                        A shop opens only after Kuikar has seen the details.</span></li>
                    <li>${icon('message-square', { class: 'mk-ico-sm' })}<span><strong>Enquiries land in your dashboard.</strong>
                        Reply on the phone or email the buyer leaves.</span></li>
                    <li>${icon('store', { class: 'mk-ico-sm' })}<span><strong>Your own page.</strong>
                        Every shop gets an address buyers can return to.</span></li>
                </ul>
                <div class="form-actions">
                    <a class="btn btn-primary" href="/start-selling">${icon('plus', { class: 'mk-ico-sm' })}Start selling</a>
                    <a class="btn" href="/sign-in">${icon('user', { class: 'mk-ico-sm' })}I already have a shop</a>
                </div>
            </div>
        </div>`;

    turnWheel(page.querySelector('.carousel'));

    const target = document.getElementById('home-grid');
    try {
        const { items } = await browseListings({ state: area });
        if (items.length) {
            target.innerHTML = listingGrid(items) + safetyStrip();
        } else if (area) {
            target.innerHTML = emptyBox(`Nothing posted in ${area} yet`,
                'No approved shop has listed from there. The rest of the board is open to you now, and you can post what you sell yourself.',
                `<button class="btn btn-primary" type="button" data-region-clear>${icon('globe', { class: 'mk-ico-sm' })}Show all of Nigeria</button>
                 <a class="btn" href="/start-selling">Open a shop</a>`, 'map-pin');
        } else {
            target.innerHTML = emptyBox('The board is being hung', 'No shop has posted a listing yet. Sellers can start today from the card below.',
                '<a class="btn btn-primary" href="/start-selling">Be the first to sell</a>', 'package');
        }
    } catch (error) {
        target.innerHTML = errorBox(error.message || 'The listings could not be loaded.');
    }
}
