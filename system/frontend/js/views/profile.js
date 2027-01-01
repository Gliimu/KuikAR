// profile.js
// The signed-in user's own page: who they are and the training lessons that
// teach them how to use the platform. Signing a phone in moved to the Port
// add-on page.
import { state } from '../state.js?v=180';
import { getSidebar } from '../layouts/sidebar.js?v=180';
import { getTopbar } from '../layouts/topbar.js?v=180';
import { supabase } from '../config/supabaseClient.js?v=180';
import { getFooter } from '../layouts/footer.js?v=180';
import { BACKEND_URL } from '../config/backend.js?v=180';
import { TRAINING_LESSONS } from '../utils/training.js?v=180';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ROLE_LABELS = { manager: 'Manager', admin: 'Admin', pos_attendant: 'POS Attendant' };

function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function progressKey(userId) {
    return `kuikar:training:${userId}`;
}

function readProgress(userId) {
    try {
        const list = JSON.parse(localStorage.getItem(progressKey(userId)) || '[]');
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}

function writeProgress(userId, list) {
    try {
        localStorage.setItem(progressKey(userId), JSON.stringify(list));
    } catch {
        /* storage unavailable */
    }
}

export async function renderProfile(container) {
    const user = state.user || { name: 'Guest', role: 'pos_attendant' };

    const { data: { session } } = await supabase.auth.getSession();
    const userId = session?.user?.id || 'guest';
    let profile = { full_name: user.name, email: session?.user?.email || '', role: user.role, avatar_url: null };
    if (session?.user?.id) {
        const { data } = await supabase
            .from('profiles')
            .select('full_name, email, role, avatar_url')
            .eq('id', session.user.id)
            .maybeSingle();
        if (data) profile = { ...profile, ...data };
    }

    // The owner's name, picture and personal handle come from the shared
    // account overlay so this page agrees with every other product.
    if (user.username) {
        profile = { ...profile, full_name: user.name || profile.full_name, avatar_url: user.avatarUrl || null };
    }
    const username = user.username || (profile.email ? profile.email.split('@')[0].split('.').pop() : profile.full_name);
    const roleLabel = ROLE_LABELS[profile.role] || profile.role || 'Member';
    // What's new is KuikAR's own news, not a page an owner wrote, so this shelf asks the same public
    // door blog.kuikar.com asks. null means the door could not be reached: printing "nothing new" for
    // that would tell the member something the website does not know.
    const news = await latestNews();

    const done = readProgress(userId);
    const totalPoints = TRAINING_LESSONS.reduce((sum, l) => sum + l.points, 0);

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar('profile', user.role)}
            </aside>
            ${getTopbar('My Profile')}
            <main class="main-content">

                <div class="card profile-header" style="margin-bottom: 20px;">
                    ${profile.avatar_url
                        ? `<img class="profile-avatar" src="${esc(profile.avatar_url)}" alt="${esc(profile.full_name)}">`
                        : `<span class="profile-avatar fallback">${esc(initials(profile.full_name))}</span>`}
                    <div style="min-width: 0;">
                        <h3 style="margin-bottom: 4px;">${esc(profile.full_name)}</h3>
                        <p class="muted small" style="margin-bottom: 2px;">Username: <strong>${esc(username)}</strong></p>
                        <p class="muted small">${esc(roleLabel)}${state.organization ? ` at ${esc(state.organization.name || '')}` : ''}</p>
                    </div>
                    <a class="btn ghost sm" href="#settings" style="margin-left: auto;">Edit picture and name</a>
                </div>

                <div class="card" style="margin-bottom: 20px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
                        <div>
                            <h3 style="margin-bottom: 4px;">Training</h3>
                            <p class="muted small">Short lessons on using the platform. Open a lesson, read it and mark it done to earn its points.</p>
                        </div>
                        <span class="badge ok" id="training-points">${donePoints(done)} of ${totalPoints} points</span>
                    </div>
                    <div class="training-bar"><span id="training-progress" style="width: ${Math.round(donePoints(done) / totalPoints * 100)}%;"></span></div>

                    <div style="margin-top: 18px;">
                        ${TRAINING_LESSONS.map(l => `
                        <details class="lesson ${done.includes(l.id) ? 'done' : ''}" data-lesson="${l.id}">
                            <summary>
                                <span>${esc(l.title)}</span>
                                <span class="lesson-points">${done.includes(l.id) ? 'Completed' : `+${l.points} pts`}</span>
                            </summary>
                            <div class="lesson-body">
                                <ol>${l.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
                                <button type="button" class="btn sm ${done.includes(l.id) ? 'ghost' : 'primary'} lesson-toggle" data-lesson="${l.id}" style="margin-top: 14px;">
                                    ${done.includes(l.id) ? 'Mark as not done' : `Mark lesson done (+${l.points})`}
                                </button>
                            </div>
                        </details>`).join('')}
                    </div>
                    <p class="muted small" style="margin-top: 12px;">Progress is saved on this device.</p>
                </div>

                ${news === null ? '' : `
                <div class="card" style="margin-bottom: 20px;">
                    <div class="news-head">
                        <h3>What's new at KuikAR</h3>
                        <a class="btn ghost sm" href="https://blog.kuikar.com">All news</a>
                    </div>
                    ${news.length ? news.map(n => `
                    <a class="news-row" href="https://blog.kuikar.com/${encodeURIComponent(n.slug)}">
                        <span class="news-title">${esc(n.title)}</span>
                        <span class="news-when">${esc(newsDate(n.date))}</span>
                    </a>`).join('') : '<p class="muted small">Nothing has been published yet.</p>'}
                </div>`}

                ${getFooter()}
            </main>
        </div>
    `;

    container.querySelectorAll('.lesson-toggle').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.dataset.lesson;
            const list = readProgress(userId);
            const isDone = list.includes(id);
            const next = isDone ? list.filter(x => x !== id) : [...list, id];
            writeProgress(userId, next);
            refreshTraining(container, userId, totalPoints, next);
        });
    });
}

// Three headlines, dated. The full entry is one click away on the website, which is where news belongs.
async function latestNews() {
    try {
        const res = await fetch(`${BACKEND_URL}/api/blog`);
        if (!(res.headers.get('content-type') || '').includes('application/json')) return null;
        const body = await res.json();
        return Array.isArray(body.entries) ? body.entries.slice(0, 3) : null;
    } catch {
        return null;
    }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function newsDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

function donePoints(done) {
    return TRAINING_LESSONS.filter(l => done.includes(l.id)).reduce((sum, l) => sum + l.points, 0);
}

function refreshTraining(container, userId, totalPoints, done) {
    const points = donePoints(done);
    const badge = container.querySelector('#training-points');
    if (badge) badge.textContent = `${points} of ${totalPoints} points`;
    const bar = container.querySelector('#training-progress');
    if (bar) bar.style.width = `${Math.round(points / totalPoints * 100)}%`;

    container.querySelectorAll('details.lesson').forEach(el => {
        const id = el.dataset.lesson;
        const lesson = TRAINING_LESSONS.find(l => l.id === id);
        const isDone = done.includes(id);
        el.classList.toggle('done', isDone);
        const pointsLabel = el.querySelector('.lesson-points');
        if (pointsLabel) pointsLabel.textContent = isDone ? 'Completed' : `+${lesson.points} pts`;
        const btn = el.querySelector('.lesson-toggle');
        if (btn) {
            btn.className = `btn sm ${isDone ? 'ghost' : 'primary'} lesson-toggle`;
            btn.textContent = isDone ? 'Mark as not done' : `Mark lesson done (+${lesson.points})`;
        }
    });
}
