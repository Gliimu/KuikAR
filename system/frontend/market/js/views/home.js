// home.js
// The front page: what is on the board right now, under the campaign banners.

import { browseListings, marketedShops } from '../api.js?v=166';
import { esc } from '../format.js?v=166';
import { getRegion } from '../prefs.js?v=166';
import { listingGrid, loadingGrid, errorBox, readError, emptyBox, noteBoardResults } from './parts.js?v=166';
import { icon } from '../icons.js?v=166';

// Each slide is one printed banner: the words are part of the artwork, so there is nothing here to lay
// out and the panel is simply a link. A phone gets a taller banner rather than a different one — the
// same words, the same flat colour, in a 2.3:1 picture instead of a 3.5:1 one, because a strip that is
// 130px tall on a pocket is too thin to read as a campaign at all.
const SLIDES = [
    {
        tone: 'amber',
        href: '/start-selling',
        img: '/market/img/carousel-selling.jpg?v=166',
        imgM: '/market/img/carousel-selling-m.jpg?v=166',
        alt: 'Rent space free on the board — open a shop. Three traders holding baskets and basins, with a water dispenser, fan and fridge behind them.'
    },
    {
        tone: 'teal',
        href: '/search',
        img: '/market/img/carousel-verified.jpg?v=166',
        imgM: '/market/img/carousel-verified-m.jpg?v=166',
        alt: 'Shop people you can check — browse the board. A smiling couple beside a blender of fruit, a television, trainers, a handbag and a watch.'
    },
    {
        tone: 'plum',
        href: 'https://ads.kuikar.com',
        img: '/market/img/carousel-ads.jpg?v=166',
        imgM: '/market/img/carousel-ads-m.jpg?v=166',
        alt: 'Ads that reach buyers nearby — see KuikAR Ads. A woman in a green dress holding a blender of fruit and a man beside her holding up a phone, on an amber ground.'
    },
    {
        tone: 'ink',
        href: '/c/services',
        img: '/market/img/carousel-services.jpg?v=166',
        imgM: '/market/img/carousel-services-m.jpg?v=166',
        alt: 'Tailors, fixers, photographers too — see services. A seamstress, a mechanic and a photographer with a sewing machine, tools and a camera.'
    },
    {
        tone: 'ink',
        href: 'https://shorten.kuikar.com',
        img: '/market/img/carousel-links.jpg?v=166',
        imgM: '/market/img/carousel-links-m.jpg?v=166',
        alt: 'Shorten a link, keep your word — open KuikAR Short Links. Two people beside a chain link, an empty address bar, a paper plane and a stack of coins, on a green ground.'
    },
    {
        tone: 'coal',
        href: 'https://gliimu.com',
        img: '/market/img/carousel-gliimu.jpg?v=166',
        imgM: '/market/img/carousel-gliimu-m.jpg?v=166',
        alt: 'Gliimu Cohort 2026/2027 on Full-Stack Media Architecture — onboarding December 23, classes December 26. A tutor at a wall screen of layouts while students at laptops look on.'
    }
];

/* The wheel is printed banners plus, when the board is carrying one, the shop KuikAR is marketing today. A
   printed slide is artwork with its words already drawn into it; a marketed shop has no artwork of ours, so it
   wears its own picture and the words are laid here — which is also why it says it is promoted. Nothing about
   it costs the shop a campaign: migration 056 puts these shops here because their month is paid for. */
function promotedSlide(spot) {
    if (!spot?.title || !spot?.href) return null;
    return {
        tone: 'amber',
        href: spot.href,
        img: spot.image || '',
        alt: spot.image
            ? `Promoted: ${spot.title} at ${spot.shop}, pictured on the shop's own listing.`
            : `Promoted: ${spot.title} at ${spot.shop}.`,
        over: {
            tag: 'Promoted',
            brand: spot.shop || 'KuikAR Market',
            title: spot.title,
            price: spot.price || '',
            town: spot.town || '',
            cta: 'Open the shop'
        }
    };
}

function slideMarkup(slide, n) {
    const art = slide.img
        ? `<picture>
               <source media="(max-width: 760px)" srcset="${esc(slide.imgM || slide.img)}" width="1400" height="602">
               <img class="slide-art" src="${esc(slide.img)}" alt="${esc(slide.alt)}"
                   width="1600" height="458" loading="${n === 0 ? 'eager' : 'lazy'}"
                   ${n === 0 ? 'fetchpriority="high"' : ''}>
           </picture>`
        // A marketed shop with no picture on its listing yet still holds the slide: the words are the offer.
        : `<span class="slide-blank" aria-hidden="true"></span>`;
    const over = slide.over
        ? `<span class="slide-over">
               <span class="slide-tag">${esc(slide.over.tag)}</span>
               <strong class="slide-title">${esc(slide.over.title)}</strong>
               <span class="slide-words">${esc(slide.over.brand)}${slide.over.price ? ` · ${esc(slide.over.price)}` : ''}${slide.over.town ? ` · ${esc(slide.over.town)}` : ''}</span>
               <span class="slide-cta">${esc(slide.over.cta)}${icon('arrow-right', { class: 'mk-ico-sm' })}</span>
           </span>`
        : '';
    return `
        <article class="carousel-slide slide-${slide.tone}${over ? ' has-words' : ''}">
            <a class="slide-link" href="${esc(slide.href)}">${art}${over}</a>
        </article>`;
}

function board(promo) {
    const slides = [promotedSlide(promo), ...SLIDES].filter(Boolean);
    return `
        <section class="carousel" aria-label="Campaign banners" aria-roledescription="carousel">
            <div class="carousel-track" tabindex="0">
                ${slides.map(slideMarkup).join('')}
            </div>
            <div class="carousel-nav">
                ${slides.map((_, n) => `<button class="carousel-dot${n === 0 ? ' is-active' : ''}" type="button"
                    data-to="${n}" aria-label="Message ${n + 1} of ${slides.length}"></button>`).join('')}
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
            ${board(null)}
            <div class="section-head">
                <h2>Fresh on the board${area ? ` in ${esc(area)}` : ''}</h2>
                ${area
                    ? `<button class="btn btn-sm" type="button" data-region-clear>${icon('globe', { class: 'mk-ico-sm' })}All Nigeria</button>`
                    : ''}
            </div>
            <div id="home-grid">${loadingGrid(8)}</div>
        </div>`;

    let wheel = page.querySelector('.carousel');
    turnWheel(wheel);
    /* Asked for after the wheel is on the screen rather than before it: a board waits for its own goods, not
       for an advertisement. When an answer comes the wheel is rebuilt with the shop at the front, and the timer
       on the node being thrown away clears itself when it finds itself orphaned. */
    marketedShops(1).then(rows => {
        const spot = rows[0];
        if (!spot || !wheel.isConnected) return;
        wheel.outerHTML = board(spot);
        wheel = page.querySelector('.carousel');
        turnWheel(wheel);
    });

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
