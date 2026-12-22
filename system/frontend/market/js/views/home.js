// home.js
// The front page: what is on the board right now, under the campaign banners.

import { browseListings } from '../api.js?v=160';
import { esc } from '../format.js?v=160';
import { getRegion } from '../prefs.js?v=160';
import { listingGrid, loadingGrid, errorBox, readError, emptyBox, noteBoardResults } from './parts.js?v=160';
import { icon } from '../icons.js?v=160';

// Each slide is one printed banner: the words are part of the artwork, so there is nothing here to lay
// out and the panel is simply a link. A phone gets a taller banner rather than a different one — the
// same words, the same flat colour, in a 2.3:1 picture instead of a 3.5:1 one, because a strip that is
// 130px tall on a pocket is too thin to read as a campaign at all.
const SLIDES = [
    {
        tone: 'amber',
        href: '/start-selling',
        img: '/market/img/carousel-selling.jpg?v=160',
        imgM: '/market/img/carousel-selling-m.jpg?v=160',
        alt: 'Rent space free on the board — open a shop. Three traders holding baskets and basins, with a water dispenser, fan and fridge behind them.'
    },
    {
        tone: 'teal',
        href: '/search',
        img: '/market/img/carousel-verified.jpg?v=160',
        imgM: '/market/img/carousel-verified-m.jpg?v=160',
        alt: 'Shop people you can check — browse the board. A smiling couple beside a blender of fruit, a television, trainers, a handbag and a watch.'
    },
    {
        tone: 'plum',
        href: 'https://ads.kuikar.com',
        img: '/market/img/carousel-ads.jpg?v=160',
        imgM: '/market/img/carousel-ads-m.jpg?v=160',
        alt: 'Ads that reach buyers nearby — see KuikAR Ads. A woman in a green dress holding a blender of fruit and a man beside her holding up a phone, on an amber ground.'
    },
    {
        tone: 'ink',
        href: '/c/services',
        img: '/market/img/carousel-services.jpg?v=160',
        imgM: '/market/img/carousel-services-m.jpg?v=160',
        alt: 'Tailors, fixers, photographers too — see services. A seamstress, a mechanic and a photographer with a sewing machine, tools and a camera.'
    },
    {
        tone: 'ink',
        href: 'https://shorten.kuikar.com',
        img: '/market/img/carousel-links.jpg?v=160',
        imgM: '/market/img/carousel-links-m.jpg?v=160',
        alt: 'Shorten a link, keep your word — open KuikAR Short Links. Two people beside a chain link, an empty address bar, a paper plane and a stack of coins, on a green ground.'
    },
    {
        tone: 'coal',
        href: 'https://gliimu.com',
        img: '/market/img/carousel-gliimu.jpg?v=160',
        imgM: '/market/img/carousel-gliimu-m.jpg?v=160',
        alt: 'Gliimu Cohort 2026/2027 on Full-Stack Media Architecture — onboarding December 23, classes December 26. A tutor at a wall screen of layouts while students at laptops look on.'
    }
];

function board() {
    // The first slide is what the board opens on, so it is fetched at once; the rest are off
    // the edge of the track and can wait until a swipe brings them near.
    const slides = SLIDES.map((slide, n) => `
        <article class="carousel-slide slide-${slide.tone}">
            <a class="slide-link" href="${esc(slide.href)}">
                <picture>
                    <source media="(max-width: 760px)" srcset="${esc(slide.imgM)}" width="1400" height="602">
                    <img class="slide-art" src="${esc(slide.img)}" alt="${esc(slide.alt)}"
                        width="1600" height="458" loading="${n === 0 ? 'eager' : 'lazy'}"
                        ${n === 0 ? 'fetchpriority="high"' : ''}>
                </picture>
            </a>
        </article>`).join('');

    return `
        <section class="carousel" aria-label="Campaign banners" aria-roledescription="carousel">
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
                    : ''}
            </div>
            <div id="home-grid">${loadingGrid(8)}</div>
        </div>`;

    turnWheel(page.querySelector('.carousel'));

    const target = document.getElementById('home-grid');
    try {
        const { items } = await browseListings({ state: area });
        noteBoardResults(items.length);
        if (items.length) {
            target.innerHTML = listingGrid(items);
        } else if (area) {
            target.innerHTML = emptyBox(`Nothing posted in ${area} yet`,
                'No approved seller has listed from there. The rest of the board is open to you now.',
                `<button class="btn btn-primary" type="button" data-region-clear>${icon('globe', { class: 'mk-ico-sm' })}Show all of Nigeria</button>`, 'map-pin');
        } else {
            target.innerHTML = emptyBox('The board is being hung', 'Nothing is posted yet. Check back soon.',
                '<a class="link-more" href="/start-selling">Open a shop</a>', 'package');
        }
    } catch (error) {
        target.innerHTML = errorBox(readError(error, 'The listings could not be loaded.'));
        noteBoardResults(0);
    }
}
