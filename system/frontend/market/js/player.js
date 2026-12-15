// player.js
// The board's own video controls. The browser's native bar cannot be styled, so
// it is replaced by a row of KuikAR glyphs over a gradient; the <video> element
// still does the decoding and playing.

import { esc } from './format.js?v=125';
import { icon } from './icons.js?v=125';
import { BACKEND_URL } from '/js/config/backend.js?v=125';

// A listing keeps one ordered list of addresses, photos and video together, so
// which is which is read from the address itself.
export function isVideoUrl(url) {
    return /\.(mp4|m4v|webm|mov)(\?|#|$)/i.test(String(url || ''));
}

// Rows saved while the bucket's public base was the S3 host carry an address
// that refuses an unsigned read. The API has a signed streaming door, so those
// addresses are rewritten here rather than by touching saved rows.
const BUCKET_ADDRESS = /^https?:\/\/[a-z0-9]+\.r2\.cloudflarestorage\.com\/[^/]+\/(.+)$/i;

export function videoSrc(url) {
    const match = String(url || '').match(BUCKET_ADDRESS);
    if (!match) return url || '';
    return `${BACKEND_URL}/api/market/video/${match[1].replace(/^market-video\//, '')}`;
}

export function videoPlayerMarkup({ src, poster = '', label = 'the video' }) {
    return `
        <div class="mk-player" data-player>
            <video src="${esc(src)}" preload="metadata" playsinline${poster ? ` poster="${esc(poster)}"` : ''}></video>
            <button class="mk-player-big" type="button" data-big aria-label="Play ${esc(label)}">${icon('play', { fill: 'currentColor' })}</button>
            <div class="mk-player-bar">
                <button class="mk-player-btn" type="button" data-toggle aria-label="Play">${icon('play')}</button>
                <span class="mk-player-time" data-time>0:00 / 0:00</span>
                <div class="mk-player-seek" data-seek role="slider" tabindex="0"
                    aria-label="Position in the video" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0">
                    <span data-fill></span>
                </div>
                <button class="mk-player-btn" type="button" data-mute aria-label="Mute">${icon('volume-2')}</button>
                <button class="mk-player-btn" type="button" data-full aria-label="Full screen">${icon('maximize')}</button>
            </div>
        </div>`;
}

function clock(seconds) {
    const whole = Math.max(0, Math.floor(seconds || 0));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

// One listener for every player on the page: a preview that is redrawn would
// otherwise leave a dead document listener behind for each draw.
document.addEventListener('fullscreenchange', () => {
    document.querySelectorAll('[data-player]').forEach(player => {
        const full = player.querySelector('[data-full]');
        if (!full) return;
        const on = document.fullscreenElement === player;
        full.innerHTML = icon(on ? 'minimize' : 'maximize');
        full.setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen');
    });
});

export function initVideoPlayers(root = document) {
    root.querySelectorAll('[data-player]').forEach(player => {
        if (player.dataset.ready) return;
        player.dataset.ready = '1';

        const video = player.querySelector('video');
        const big = player.querySelector('[data-big]');
        const toggle = player.querySelector('[data-toggle]');
        const time = player.querySelector('[data-time]');
        const seek = player.querySelector('[data-seek]');
        const fill = player.querySelector('[data-fill]');
        const mute = player.querySelector('[data-mute]');
        const full = player.querySelector('[data-full]');

        const paintPlay = () => {
            const paused = video.paused;
            big.hidden = !paused;
            toggle.innerHTML = icon(paused ? 'play' : 'pause');
            toggle.setAttribute('aria-label', paused ? 'Play' : 'Pause');
        };
        const paintTime = () => {
            const total = Number.isFinite(video.duration) ? video.duration : 0;
            const at = Number.isFinite(video.currentTime) ? video.currentTime : 0;
            time.textContent = `${clock(at)} / ${clock(total)}`;
            fill.style.width = total ? `${Math.min(100, (at / total) * 100)}%` : '0%';
            seek.setAttribute('aria-valuemax', String(Math.round(total)));
            seek.setAttribute('aria-valuenow', String(Math.round(at)));
        };
        const togglePlay = () => {
            if (video.paused) video.play().catch(() => {});
            else video.pause();
        };

        big.addEventListener('click', togglePlay);
        toggle.addEventListener('click', togglePlay);
        video.addEventListener('click', togglePlay);
        video.addEventListener('play', paintPlay);
        video.addEventListener('pause', paintPlay);
        video.addEventListener('ended', paintPlay);
        video.addEventListener('timeupdate', paintTime);
        video.addEventListener('loadedmetadata', paintTime);
        video.addEventListener('durationchange', paintTime);

        let dragging = false;
        const seekTo = event => {
            const total = video.duration;
            if (!Number.isFinite(total) || total <= 0) return;
            const box = seek.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
            video.currentTime = ratio * total;
            paintTime();
        };
        seek.addEventListener('pointerdown', event => {
            dragging = true;
            seek.setPointerCapture(event.pointerId);
            seekTo(event);
        });
        seek.addEventListener('pointermove', event => {
            if (dragging) seekTo(event);
        });
        seek.addEventListener('pointerup', event => {
            dragging = false;
            seek.releasePointerCapture?.(event.pointerId);
        });
        seek.addEventListener('pointercancel', () => {
            dragging = false;
        });
        seek.addEventListener('keydown', event => {
            const total = Number.isFinite(video.duration) ? video.duration : 0;
            if (event.key === 'ArrowLeft') video.currentTime = Math.max(0, video.currentTime - 5);
            else if (event.key === 'ArrowRight') video.currentTime = Math.min(total, video.currentTime + 5);
            else if (event.key === 'Home') video.currentTime = 0;
            else if (event.key === 'End') video.currentTime = total;
            else return;
            event.preventDefault();
            paintTime();
        });

        mute.addEventListener('click', () => {
            video.muted = !video.muted;
            mute.innerHTML = icon(video.muted ? 'volume-x' : 'volume-2');
            mute.setAttribute('aria-label', video.muted ? 'Unmute' : 'Mute');
            mute.setAttribute('aria-pressed', String(video.muted));
        });

        full.addEventListener('click', () => {
            if (document.fullscreenElement === player) document.exitFullscreen?.();
            else player.requestFullscreen?.().catch(() => {});
        });

        paintPlay();
        paintTime();
    });
}
