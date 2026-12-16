// chats.js
// Shop chat: a buyer's inbox at /messages, a shop's inbox under its dashboard,
// and the one thread both sides open. The database decides who reads what
// (042); this file only draws it.

import { myChats, vendorChats, getChat, latestMessages, chatMessages, sendChatMessage, markChatSeen } from '../api.js?v=140';
import { esc, timeAgo } from '../format.js?v=140';
import { icon } from '../icons.js?v=140';
import { tabs } from './tabs.js?v=140';
import { emptyBox, errorBox, shopContact } from './parts.js?v=140';

const POLL_MS = 8000;

function preview(body) {
    const line = String(body || '').replace(/\s+/g, ' ').trim();
    return line.length > 70 ? `${line.slice(0, 70)}…` : line;
}

async function inbox(page, { side, vendor, account }) {
    const isVendor = side === 'vendor';
    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>${isVendor ? 'Shop chat' : 'Your messages'}</h1>
                <p class="muted">${isVendor
                    ? 'A buyer who writes from one of your listings lands here, and the thread stays open whatever your plan is. Nothing here costs anything, and a buyer never has to leave you a phone number.'
                    : 'Conversations with the shops you wrote to. A shop answers here, so you do not have to give anyone your phone number or email address.'}</p>
            </div>
            ${isVendor ? tabs('chats') : ''}
            <div id="chat-rows" class="rows"><p class="muted">Loading&hellip;</p></div>
        </div>`;

    const target = document.getElementById('chat-rows');
    let chats;
    try {
        chats = isVendor ? await vendorChats(vendor.id) : await myChats(account.user_id);
    } catch (error) {
        target.innerHTML = errorBox(error.message || 'Your conversations could not be loaded.');
        return;
    }

    if (!chats.length) {
        target.innerHTML = isVendor
            ? emptyBox('No conversations yet',
                'A buyer taps “Ask the shop” on one of your listings and the thread lands here. Nothing about that costs you anything.',
                '<a class="btn" href="/dashboard">Back to your shelf</a>', 'message-square')
            : emptyBox('No conversations yet',
                'Find something you like and tap “Ask the shop” on its page. You keep your number private and the shop answers right here.',
                '<a class="btn btn-primary" href="/">Browse the board</a>', 'message-square');
        return;
    }

    // One read for the newest message of every thread on screen; the inbox
    // keeps the first one it sees per chat.
    let latest = [];
    try {
        latest = await latestMessages(chats.map(chat => chat.id));
    } catch {
        // The preview is a nicety; the rows still open without it.
    }
    const lastByChat = new Map();
    for (const message of latest) {
        if (!lastByChat.has(message.chat_id)) lastByChat.set(message.chat_id, message);
    }

    const otherSide = isVendor ? 'buyer' : 'vendor';
    target.innerHTML = chats.map(chat => {
        const shop = chat.marketplace_vendors || {};
        const last = lastByChat.get(chat.id);
        const seenAt = isVendor ? chat.vendor_seen_at : chat.buyer_seen_at;
        const unread = !!last && last.sender === otherSide
            && (!seenAt || new Date(last.created_at) > new Date(seenAt));
        const who = isVendor ? (chat.buyer_name || 'A buyer') : (shop.shop_name || 'Shop');
        const about = chat.listing_title
            ? (chat.listing_id
                ? `<a href="/l/${esc(chat.listing_id)}">${esc(chat.listing_title)}</a>`
                : esc(chat.listing_title))
            : 'about the shop';
        return `
            <div class="row${unread ? ' is-unread' : ''}">
                <div class="row-main">
                    <p class="row-title"><a href="/chat/${esc(chat.id)}">${esc(who)}</a>
                        ${unread ? '<span class="pill pill-verified">New</span>' : ''}</p>
                    <p class="row-sub">${about} &middot; ${esc(last ? preview(last.body) : 'No messages yet')} &middot; ${esc(timeAgo(chat.last_message_at))}</p>
                </div>
                <div class="row-side">
                    <a class="btn btn-sm" href="/chat/${esc(chat.id)}">${icon('message-square', { class: 'mk-ico-sm' })}Open</a>
                </div>
            </div>`;
    }).join('');
}

export function renderBuyerChats(page, { account }) {
    return inbox(page, { side: 'buyer', account });
}

export function renderVendorChats(page, { vendor }) {
    return inbox(page, { side: 'vendor', vendor });
}

export async function renderChat(page, { id, vendor, account }) {
    page.innerHTML = '<div class="wrap"><div class="card">Opening the chat&hellip;</div></div>';

    if (!vendor && !account) {
        page.innerHTML = `<div class="wrap">${emptyBox('Sign in to see this chat',
            'A conversation belongs to the buyer who opened it and the shop it was sent to. It takes a username and a '
            + 'password — no email address, no phone number.',
            `<a class="btn btn-primary" href="/sign-in?next=${encodeURIComponent(`/chat/${id}`)}">Sign in</a>
             <a class="btn" href="/join?next=${encodeURIComponent(`/chat/${id}`)}">Create an account</a>`, 'message-square')}</div>`;
        return;
    }

    let chat;
    try {
        chat = await getChat(id);
    } catch (error) {
        page.innerHTML = `<div class="wrap">${errorBox(error.message || 'That chat could not be opened.')}</div>`;
        return;
    }
    if (!chat) {
        page.innerHTML = `<div class="wrap">${emptyBox('No chat at this address',
            'The link may be wrong, or the conversation belongs to another account.',
            '<a class="btn btn-primary" href="/">Back to the board</a>', 'message-square')}</div>`;
        return;
    }

    const side = vendor && chat.vendor_id === vendor.id
        ? 'vendor'
        : account && chat.buyer_user_id === account.user_id ? 'buyer' : null;
    if (!side) {
        page.innerHTML = `<div class="wrap">${emptyBox('This chat is not yours',
            'A conversation is between the buyer who opened it and the shop it was sent to.',
            '<a class="btn btn-primary" href="/">Back to the board</a>', 'message-square')}</div>`;
        return;
    }

    const shop = chat.marketplace_vendors || {};
    const isVendor = side === 'vendor';
    const back = isVendor ? '/dashboard/chats' : '/messages';
    const about = chat.listing_title
        ? (chat.listing_id
            ? `<a href="/l/${esc(chat.listing_id)}">${esc(chat.listing_title)}</a>`
            : esc(chat.listing_title))
        : 'The shop in general';

    page.innerHTML = `
        <div class="wrap">
            <p><a class="btn btn-sm btn-ghost" href="${back}">${icon('arrow-left', { class: 'mk-ico-sm' })}All chats</a></p>
            <div class="card chat-card">
                <div class="chat-head">
                    <div>
                        <h1>${esc(isVendor ? (chat.buyer_name || 'A buyer') : (shop.shop_name || 'Shop'))}</h1>
                        <p class="small muted">${icon(chat.listing_title ? 'package' : 'store', { class: 'mk-ico-sm' })}${about}</p>
                    </div>
                    ${!isVendor && shop.shop_slug
                        ? `<a class="btn btn-sm" href="/shop/${esc(shop.shop_slug)}">${icon('store', { class: 'mk-ico-sm' })}Visit the shop</a>` : ''}
                </div>
                ${!isVendor ? shopContact(shop) : ''}
                <div class="chat-log" id="chat-log" aria-live="polite"><p class="muted">Loading&hellip;</p></div>
                <form class="chat-form" id="chat-form">
                    <textarea class="input box chat-input" name="body" maxlength="2000" rows="2"
                        placeholder="Write a message&hellip;" required></textarea>
                    <button class="btn btn-primary" type="submit">${icon('send', { class: 'mk-ico-sm' })}Send</button>
                </form>
                <p class="small muted chat-note">Text for now — voice notes and file attachments are coming. Never send
                    a deposit before you have seen the item.</p>
                <p class="small muted" id="chat-state"></p>
            </div>
        </div>`;

    const log = document.getElementById('chat-log');
    const form = document.getElementById('chat-form');
    const input = form.querySelector('textarea');
    const state = document.getElementById('chat-state');
    let shown = [];
    let seenMarked = isVendor ? chat.vendor_seen_at : chat.buyer_seen_at;

    function paint(messages) {
        log.innerHTML = messages.length
            ? messages.map(message => `
                <div class="chat-msg ${message.sender === side ? 'is-mine' : 'is-theirs'}">
                    <div class="chat-bubble">${esc(message.body)}</div>
                    <span class="chat-when" title="${esc(new Date(message.created_at).toLocaleString('en-GB'))}">${esc(timeAgo(message.created_at))}</span>
                </div>`).join('')
            : `<p class="chat-empty muted">No messages yet. Say hello — the ${isVendor ? 'buyer' : 'shop'} sees it the next time this page is opened.</p>`;
        log.scrollTop = log.scrollHeight;
    }

    async function pull() {
        const messages = await chatMessages(chat.id);
        const changed = messages.length !== shown.length
            || (messages.length && shown.length
                && messages[messages.length - 1].id !== shown[shown.length - 1].id);
        shown = messages;
        if (changed || !log.querySelector('.chat-msg')) paint(messages);

        const last = messages[messages.length - 1];
        if (last && last.sender !== side
            && (!seenMarked || new Date(last.created_at) > new Date(seenMarked))) {
            seenMarked = last.created_at;
            markChatSeen(chat.id, side).catch(() => {});
        }
    }

    try {
        await pull();
    } catch (error) {
        log.innerHTML = `<p class="muted">${esc(error.message || 'The messages could not be loaded.')}</p>`;
    }

    // Polling stops itself once navigation throws this thread away.
    const timer = setInterval(() => {
        if (!document.contains(log)) {
            clearInterval(timer);
            return;
        }
        pull().catch(() => {});
    }, POLL_MS);

    let busy = false;
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const body = input.value.trim();
        if (!body || busy) return;
        busy = true;
        state.textContent = 'Sending…';
        try {
            await sendChatMessage(chat.id, side, body);
            input.value = '';
            state.textContent = '';
            await pull();
            input.focus();
        } catch (error) {
            state.textContent = error.message || 'That message was not sent.';
        } finally {
            busy = false;
        }
    });
    input.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            form.requestSubmit();
        }
    });
}
