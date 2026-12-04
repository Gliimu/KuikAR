// home.js
// The front page: what is on the board right now, and the way in for a seller.

import { browseListings } from '../api.js?v=40';
import { esc } from '../format.js?v=40';
import { getRegion } from '../prefs.js?v=40';
import { listingGrid, loadingGrid, errorBox, emptyBox, safetyStrip } from './parts.js?v=40';
import { icon } from '../icons.js?v=40';

// Three things a stranger needs to believe before they hand over a phone number,
// each one already true of the board. Nothing here invents stock or prices.
// Each slide is a campaign banner: a flat colour carrying the message on one side and the goods on the
// other. The words are laid here rather than painted into the picture, so they stay editable, they can
// be translated, and their contrast is a number we chose rather than a lottery in a photograph. `tone`
// picks the colour pair in market.css; `pill` is the one detail the banner is remembered by.
// Two pictures per slide, because one cannot serve both shapes: `img` is the 3:1 band the wide panel
// crops to, and `imgM` is the same scene at 2:1 with its top and bottom kept, which is what a phone
// shows whole. Slicing the 3:1 file down to a phone's band is what left only the appliances in view.
const SLIDES = [
    {
        tone: 'amber',
        kicker: 'For sellers',
        title: 'Rent space free while the board fills',
        line: 'One form, checked by a person, then your listings go live.',
        pill: 'No commission on a sale',
        cta: ['Open a shop', '/start-selling'],
        img: '/market/img/carousel-selling.jpg?v=40',
        imgM: '/market/img/carousel-selling-m.jpg?v=40',
        alt: 'Traders holding a woven basket and two basins, with a water dispenser, fan and fridge behind them'
    },
    {
        tone: 'teal',
        kicker: 'For buyers',
        title: 'Shop people you can check',
        line: 'Every shop is looked at before it opens. Kuikar holds no money and never asks for a deposit.',
        pill: 'Verified vendors',
        cta: ['Browse the board', '/search'],
        img: '/market/img/carousel-verified.jpg?v=40',
        imgM: '/market/img/carousel-verified-m.jpg?v=40',
        alt: 'A smiling couple beside a blender of fruit, a television, trainers, a handbag and a watch'
    },
    {
        tone: 'ink',
        kicker: 'Not only goods',
        title: 'Tailors, fixers and photographers too',
        line: 'A service gets the same shop page, the same enquiry inbox and the same search as a crate of tomatoes.',
        pill: 'Services near you',
        cta: ['See services', '/c/services'],
        img: '/market/img/carousel-services.jpg?v=40',
        imgM: '/market/img/carousel-services-m.jpg?v=40',
        alt: 'A seamstress, a mechanic and a photographer with a sewing machine, tools and a camera'
    }
];

function board() {
    // The first slide is what the board opens on, so it is fetched at once; the other two are off
    // the edge of the track and can wait until a swipe brings them near.
    // The panel is one destination, so the whole banner is clickable — but the picture link is hidden
    // from a keyboard and a screen reader, because the sentence already has its own link to the same
    // place and two stops for one destination is two chances to land somewhere unexpected.
    const slides = SLIDES.map((slide, n) => `
        <article class="carousel-slide slide-${slide.tone}">
            <picture>
                <source media="(max-width: 760px)" srcset="${esc(slide.imgM)}" width="1400" height="700">
                <img class="slide-art" src="${esc(slide.img)}" alt="${esc(slide.alt)}" width="1600" height="533"
                    loading="${n === 0 ? 'eager' : 'lazy'}"${n === 0 ? ' fetchpriority="high"' : ''}>
            </picture>
            <a class="slide-hit" href="${esc(slide.cta[1])}" tabindex="-1" aria-hidden="true"></a>
            <div class="slide-copy">
                <p class="slide-kicker">${esc(slide.kicker)}</p>
                <h2>${esc(slide.title)}</h2>
                <p class="slide-line">${esc(slide.line)}</p>
                <span class="slide-pill">${esc(slide.pill)}</span>
                <a class="slide-cta" href="${esc(slide.cta[1])}">${esc(slide.cta[0])}${icon('arrow-right', { class: 'mk-ico-sm' })}</a>
            </div>
        </article>`).join('');

    return `
        <section class="carousel" aria-label="Working the board" aria-roledescription="carousel">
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
