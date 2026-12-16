// home.js
// The front page: what is on the board right now, and the way in for a seller.

import { browseListings } from '../api.js?v=139';
import { esc } from '../format.js?v=139';
import { getRegion } from '../prefs.js?v=139';
import { listingGrid, loadingGrid, errorBox, readError, emptyBox, safetyStrip } from './parts.js?v=139';
import { icon } from '../icons.js?v=139';

// Three things a stranger needs to believe before they hand over a phone number,
// each one already true of the board. Nothing here invents stock or prices.
// Each slide is one printed banner: the words are part of the artwork, so there is nothing here to lay
// out and the panel is simply a link. A phone gets a taller banner rather than a different one — the
// same two groups of words, the same flat colour, in a 2:1 picture instead of a 3:1 one, because a
// strip that is 130px tall on a pocket is too thin to read as a campaign at all.
const SLIDES = [
    {
        tone: 'amber',
        href: '/start-selling',
        img: '/market/img/carousel-selling.jpg?v=139',
        imgM: '/market/img/carousel-selling-m.jpg?v=139',
        alt: 'Rent space free on the board — open a shop. Three traders holding baskets and basins, with a water dispenser, fan and fridge behind them.'
    },
    {
        tone: 'teal',
        href: '/search',
        img: '/market/img/carousel-verified.jpg?v=139',
        imgM: '/market/img/carousel-verified-m.jpg?v=139',
        alt: 'Shop people you can check — browse the board. A smiling couple beside a blender of fruit, a television, trainers, a handbag and a watch.'
    },
    {
        tone: 'ink',
        href: '/c/services',
        img: '/market/img/carousel-services.jpg?v=139',
        imgM: '/market/img/carousel-services-m.jpg?v=139',
        alt: 'Tailors, fixers, photographers too — see services. A seamstress, a mechanic and a photographer with a sewing machine, tools and a camera.'
    }
];

function board() {
    // The first slide is what the board opens on, so it is fetched at once; the other two are off
    // the edge of the track and can wait until a swipe brings them near.
    const slides = SLIDES.map((slide, n) => `
        <article class="carousel-slide slide-${slide.tone}">
            <a class="slide-link" href="${esc(slide.href)}">
                <picture>
                    <source media="(max-width: 760px)" srcset="${esc(slide.imgM)}" width="1400" height="700">
                    <img class="slide-art" src="${esc(slide.img)}" alt="${esc(slide.alt)}"
                        width="1600" height="533" loading="${n === 0 ? 'eager' : 'lazy'}"
                        ${n === 0 ? 'fetchpriority="high"' : ''}>
                </picture>
            </a>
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
            <p class="board-summary">Open a free stall and sell goods or services nearby.</p>
            ${board()}
            <div class="section-head">
                <h2>Fresh on the board${area ? ` in ${esc(area)}` : ''}</h2>
                ${area
                    ? `<button class="btn btn-sm" type="button" data-region-clear>${icon('globe', { class: 'mk-ico-sm' })}All Nigeria</button>`
                    : ''}
            </div>
            <div id="home-grid">${loadingGrid(8)}</div>
            <div class="card card-gap">
                <h2>Selling? Rent space free</h2>
                <p class="muted">Opening a shop costs nothing. One identity check, then post goods and services.</p>
                <ul class="point-list">
                    <li>${icon('banknote', { class: 'mk-ico-sm' })}<span><strong>No commission.</strong>
                        The buyer pays you.</span></li>
                    <li>${icon('shield-check', { class: 'mk-ico-sm' })}<span><strong>One identity check</strong>
                        before your first listing.</span></li>
                    <li>${icon('message-square', { class: 'mk-ico-sm' })}<span><strong>Buyers chat with you</strong>
                        without giving you their number.</span></li>
                </ul>
                <div class="form-actions">
                    <a class="btn btn-primary" href="/start-selling">${icon('plus', { class: 'mk-ico-sm' })}Start selling</a>
                    <a class="link-more" href="/sign-in">I already have a shop</a>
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
        target.innerHTML = errorBox(readError(error, 'The listings could not be loaded.'));
    }
}
