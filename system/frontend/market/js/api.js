// api.js
// Every read the marketplace needs goes straight to Postgres through the anon
// key, exactly like the business app reads items and sales: migration 015's
// row-level policies decide what a stranger can see, so there is no public
// "listing" endpoint to keep in step. Anything a stranger could spam (an
// application, a report) or that has to create an account goes through the
// backend instead, where it can be rate limited.

import { supabase } from '/js/config/supabaseClient.js?v=178';
import { BACKEND_URL } from '/js/config/backend.js?v=178';

export const PAGE_SIZE = 24;

// The shop is embedded with !inner, so a listing whose vendor is no longer
// approved simply stops appearing rather than showing a broken seller card.
// is_demo rides along because it belongs to the shop: a listing written by a
// sample seller has to be labelled with the same word as the seller itself.
// phone and email are the shop's published contact route — a buyer who would
// rather call than chat uses them, and the page that prints them skips a sample
// shop, whose numbers are invented. identity_status rides along because the tick
// beside a seller's name is the shop's fact, not the listing's: without it the
// card could only ever say "shop", and the shop page below the same card says
// more. Migration 027 put the column in, and every board read already needs it.
const LISTING_SELECT = `
    id, title, description, kind, condition, price_type, price, city, state,
    images, video_url, video_seconds, views, status, created_at, category_id,
    marketplace_categories ( slug, name ),
    marketplace_vendors!inner ( id, shop_slug, shop_name, city, state, phone, email, is_demo, identity_status, plan, plan_expires_at )
`;

function cleanTerm(term) {
    // Commas split PostgREST filters and % is its wildcard, so neither may
    // survive from a buyer's search box.
    return String(term || '').replace(/[,%()]/g, ' ').replace(/\s+/g, ' ').trim();
}

export async function getCategories() {
    const { data, error } = await supabase
        .from('marketplace_categories')
        .select('id, slug, name')
        .eq('active', true)
        .order('sort_order');
    if (error) throw error;
    return data || [];
}

export async function browseListings(params = {}) {
    const { term, categoryId, kind, state, maxPrice, sort = 'newest', offset = 0 } = params;

    let query = supabase
        .from('marketplace_listings')
        .select(LISTING_SELECT)
        .eq('status', 'live');

    const needle = cleanTerm(term);
    if (needle) query = query.or(`title.ilike.%${needle}%,description.ilike.%${needle}%`);
    if (categoryId) query = query.eq('category_id', categoryId);
    if (kind) query = query.eq('kind', kind);
    if (state) query = query.eq('state', state);
    if (maxPrice) query = query.lte('price', Number(maxPrice));

    if (sort === 'price_low') query = query.order('price', { ascending: true, nullsFirst: false });
    else if (sort === 'price_high') query = query.order('price', { ascending: false, nullsFirst: false });
    else query = query.order('created_at', { ascending: false });

    const { data, error } = await query.range(offset, offset + PAGE_SIZE);
    if (error) throw error;

    const items = data || [];
    return { items: items.slice(0, PAGE_SIZE), hasMore: items.length > PAGE_SIZE };
}

/* What the bar's search row offers as "popular". One cheap read of the newest listings,
   counted in the browser: the board is young, so a department's real total is a number
   nobody would recognise, while "the things shops are posting most" is both true and the
   more useful suggestion. No counts are printed for that reason. */
export async function getPopularCategories(limit = 5) {
    const { data, error } = await supabase
        .from('marketplace_listings')
        .select('category_id')
        .eq('status', 'live')
        .limit(500);
    if (error) throw error;

    const counts = new Map();
    for (const row of data || []) {
        if (!row.category_id) continue;
        counts.set(row.category_id, (counts.get(row.category_id) || 0) + 1);
    }
    return [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([id]) => id);
}

/* One read for a list of ids a buyer kept. Status is not filtered here: a shortlist has to be able to
   say "this one came down" rather than quietly drop the row the buyer is looking for. The row-level
   policy still decides what a stranger may read at all. */
export async function getListings(ids) {
    if (!ids.length) return [];
    const { data, error } = await supabase
        .from('marketplace_listings')
        .select(LISTING_SELECT)
        .in('id', ids);
    if (error) throw error;
    return data || [];
}

export async function getListing(id) {
    const { data, error } = await supabase
        .from('marketplace_listings')
        .select(LISTING_SELECT)
        .eq('id', id)
        .maybeSingle();
    if (error) throw error;
    return data;
}

export async function getRelated(listing) {
    if (!listing?.category_id) return [];
    const { data, error } = await supabase
        .from('marketplace_listings')
        .select(LISTING_SELECT)
        .eq('status', 'live')
        .eq('category_id', listing.category_id)
        .neq('id', listing.id)
        .order('created_at', { ascending: false })
        .limit(4);
    if (error) throw error;
    return data || [];
}

/* A coordinate the database never set is no coordinate. `Number(null)` is 0, which is a point in the Gulf of
   Guinea, so an empty column must be turned into nothing before it is ever read as a number. */
const finite = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
    ? null
    : Number(value));

export async function getShop(slug) {
    const { data: vendor, error } = await supabase
        .from('marketplace_vendors')
        .select('id, shop_slug, shop_name, owner_name, city, state, category, description, logo_url, phone, email, status, is_demo, plan, plan_expires_at, created_at')
        .eq('shop_slug', slug)
        .eq('status', 'approved')
        .maybeSingle();
    if (error) throw error;
    if (!vendor) return null;

    /* Migration 027 adds the identity word, 049 the cover band and the square cut for an installed app, 053 the
       dealer word and 071 the shop's own pin. Read apart from the card select so a shop page keeps opening on a
       database that has not been given them yet: a missing answer is "new shop", "no picture", "not a dealer"
       and "not on the map", which is what the page draws anyway. One read, because each column costs the same
       request. */
    const { data: extras, error: extrasError } = await supabase
        .from('marketplace_vendors')
        .select('identity_status, banner_url, app_icon_url, is_dealer, latitude, longitude, pin_note')
        .eq('id', vendor.id)
        .maybeSingle();
    if (extrasError) vendor.identity_status = 'unknown';
    else {
        vendor.identity_status = extras?.identity_status || 'none';
        vendor.banner_url = extras?.banner_url || '';
        vendor.app_icon_url = extras?.app_icon_url || '';
        vendor.is_dealer = extras?.is_dealer === true;
        vendor.latitude = finite(extras?.latitude);
        vendor.longitude = finite(extras?.longitude);
        vendor.pin_note = extras?.pin_note || '';
    }

    const { data: listings, error: listError } = await supabase
        .from('marketplace_listings')
        .select(LISTING_SELECT)
        .eq('status', 'live')
        .eq('vendor_id', vendor.id)
        .order('created_at', { ascending: false })
        .limit(48);
    if (listError) throw listError;

    return { vendor, listings: listings || [] };
}

// ---------- Writes that must pass through the backend ----------

async function post(path, body) {
    const res = await fetch(`${BACKEND_URL}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {})
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
    return data;
}

/* Telling KuikAR a shop or a listing is wrong. Through the backend because the
   address can be rate limited there, and because the shop the report belongs to
   is looked up from the listing rather than typed in. It is the one write a
   signed-out visitor still has on the board: chat and orders need an account. */
export function sendReport(payload) {
    return post('/api/market/report', payload);
}

export function applyAsVendor(payload) {
    return post('/api/market/apply', payload);
}

export function resolveShop(shop) {
    return post('/api/market/resolve-shop', { shop });
}

export function countView(id) {
    // A view is a nicety, never worth an error message on the page.
    post('/api/market/view', { id }).catch(() => {});
}

// ---------- Vendor dashboard (PostgREST under the 015 vendor policies) ----------

export async function loadVendorListings(vendorId) {
    const { data, error } = await supabase
        .from('marketplace_listings')
        .select('id, title, kind, condition, price_type, price, city, state, images, video_url, status, views, created_at, category_id')
        .eq('vendor_id', vendorId)
        .order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
}

export async function getOwnListing(id, vendorId) {
    const { data, error } = await supabase
        .from('marketplace_listings')
        .select('id, title, description, kind, condition, price_type, price, city, state, images, video_url, video_seconds, status, category_id')
        .eq('id', id)
        .eq('vendor_id', vendorId)
        .maybeSingle();
    if (error) throw error;
    return data;
}

export async function saveListing(row) {
    const { data, error } = await supabase
        .from('marketplace_listings')
        .upsert(row, { onConflict: 'id' })
        .select('id')
        .single();
    if (error) throw error;
    return data;
}

export async function setListingStatus(id, vendorId, status) {
    const { error } = await supabase
        .from('marketplace_listings')
        .update({ status })
        .eq('id', id)
        .eq('vendor_id', vendorId);
    if (error) throw error;
}

export async function removeListing(id, vendorId) {
    const { error } = await supabase
        .from('marketplace_listings')
        .delete()
        .eq('id', id)
        .eq('vendor_id', vendorId);
    if (error) throw error;
}

export async function loadEnquiries(vendorId) {
    const { data, error } = await supabase
        .from('marketplace_enquiries')
        .select(`
            id, listing_id, buyer_name, buyer_contact, message, status,
            vendor_reply, created_at,
            marketplace_listings ( id, title, status )
        `)
        .eq('vendor_id', vendorId)
        .order('created_at', { ascending: false })
        .limit(200);
    if (error) throw error;
    return data || [];
}

export async function markEnquiry(id, vendorId, patch) {
    const { error } = await supabase
        .from('marketplace_enquiries')
        .update(patch)
        .eq('id', id)
        .eq('vendor_id', vendorId);
    if (error) throw error;
}

/* Returns the fields the database refused to take. A column the shop has not been
   given yet — the directory switch before migration 029, a shop's own pictures before
   049 — is dropped and tried again rather than failing the whole save, because the rest
   of the card is what the seller came to change. The caller is told which ones fell out
   so it can say so plainly instead of reporting a save that never landed. */
export async function saveShopDetails(vendorId, patch) {
    const skipped = [];
    let { error } = await supabase
        .from('marketplace_vendors')
        .update(patch)
        .eq('id', vendorId);
    while (error && /column|schema cache/i.test(error.message)) {
        const named = Object.keys(patch).find(field => error.message.includes(field));
        if (!named) break;
        delete patch[named];
        skipped.push(named);
        ({ error } = await supabase.from('marketplace_vendors').update(patch).eq('id', vendorId));
    }
    if (error) throw error;
    return { skipped };
}

// ---------- Shop chat (migrations 042 and 047) ----------
// A buyer opens a thread with market_chat_open and a shop answers an order with
// market_chat_open_order. Both doors live in the database, which is where the
// "who are you and which shop is this" answers come from. Everything after that
// is PostgREST under the party policies.

const CHAT_SELECT = `
    id, vendor_id, listing_id, listing_title, buyer_user_id, buyer_name,
    buyer_seen_at, vendor_seen_at, last_message_at, created_at,
    marketplace_vendors ( id, shop_slug, shop_name, logo_url, phone, email, is_demo )
`;

export async function openChat(vendorId, listingId, listingTitle) {
    const { data, error } = await supabase.rpc('market_chat_open', {
        p_vendor: vendorId,
        p_listing: listingId || null,
        p_title: listingTitle || null
    });
    if (error) {
        if (/sign in/i.test(error.message)) throw new Error('Sign in to message a shop.');
        if (/slow down/i.test(error.message)) throw new Error(error.message);
        throw new Error('The chat could not be opened. Try again.');
    }
    return data;
}

/* The shop's own door, so an order with no phone number is not a dead end. The
   thread is the shop-wide one and already exists in most cases — the buyer had
   to be signed in to order — so this mostly finds it. */
export async function openOrderChat(orderId) {
    const { data, error } = await supabase.rpc('market_chat_open_order', { p_order: orderId });
    if (error) {
        if (/sign in/i.test(error.message)) throw new Error('Sign in with the shop that holds this order.');
        if (/not on your shop/i.test(error.message)) throw new Error('That order is not on your shop.');
        throw new Error('The chat could not be opened. Try again.');
    }
    return data;
}

export async function myChats(userId) {
    const { data, error } = await supabase
        .from('marketplace_chats')
        .select(CHAT_SELECT)
        .eq('buyer_user_id', userId)
        .order('last_message_at', { ascending: false })
        .limit(100);
    if (error) throw error;
    return data || [];
}

export async function vendorChats(vendorId) {
    const { data, error } = await supabase
        .from('marketplace_chats')
        .select(CHAT_SELECT)
        .eq('vendor_id', vendorId)
        .order('last_message_at', { ascending: false })
        .limit(100);
    if (error) throw error;
    return data || [];
}

export async function getChat(chatId) {
    const { data, error } = await supabase
        .from('marketplace_chats')
        .select(CHAT_SELECT)
        .eq('id', chatId)
        .maybeSingle();
    if (error) throw error;
    return data;
}

/* The numbers behind a shop's shelf: how many threads each listing started, and
   how many carry a buyer message the shop has not opened. An empty thread — a
   page that was opened and never written to — is not counted as waiting, because
   the buyer never answered nothing. */
export async function chatSummary(vendorId) {
    const { data: threads, error } = await supabase
        .from('marketplace_chats')
        .select('id, listing_id, vendor_seen_at, last_message_at')
        .eq('vendor_id', vendorId)
        .limit(200);
    if (error) throw error;

    const rows = threads || [];
    const latest = await latestMessages(rows.map(thread => thread.id)).catch(() => []);
    const newest = new Map();
    for (const message of latest) {
        if (!newest.has(message.chat_id)) newest.set(message.chat_id, message);
    }

    const perListing = new Map();
    let waiting = 0;
    for (const thread of rows) {
        if (thread.listing_id) {
            perListing.set(thread.listing_id, (perListing.get(thread.listing_id) || 0) + 1);
        }
        const last = newest.get(thread.id);
        if (last?.sender === 'buyer'
            && (!thread.vendor_seen_at || new Date(last.created_at) > new Date(thread.vendor_seen_at))) {
            waiting += 1;
        }
    }
    return { threads: rows.length, waiting, perListing };
}

// One read per list, not per row: the newest messages of every thread on
// screen, from which the inbox keeps the first for each chat.
export async function latestMessages(chatIds) {
    if (!chatIds.length) return [];
    const { data, error } = await supabase
        .from('marketplace_chat_messages')
        .select('chat_id, sender, body, created_at')
        .in('chat_id', chatIds)
        .order('created_at', { ascending: false })
        .limit(400);
    if (error) throw error;
    return data || [];
}

export async function chatMessages(chatId) {
    const { data, error } = await supabase
        .from('marketplace_chat_messages')
        .select('id, chat_id, sender, body, created_at')
        .eq('chat_id', chatId)
        .order('created_at', { ascending: true })
        .limit(300);
    if (error) throw error;
    return data || [];
}

export async function sendChatMessage(chatId, sender, body) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Sign in first.');
    const { error } = await supabase
        .from('marketplace_chat_messages')
        .insert({
            chat_id: chatId,
            sender,
            sender_user_id: session.user.id,
            body: String(body || '').trim().slice(0, 2000)
        });
    if (error) {
        if (/slow down/i.test(error.message)) throw new Error(error.message);
        throw new Error('That message was not sent.');
    }
}

// Seen marks are the only write a party may make to the thread row itself.
export async function markChatSeen(chatId, side) {
    const patch = side === 'vendor'
        ? { vendor_seen_at: new Date().toISOString() }
        : { buyer_seen_at: new Date().toISOString() };
    const { error } = await supabase.from('marketplace_chats').update(patch).eq('id', chatId);
    if (error) throw error;
}

// The public shops list on KuikAR POS lists an approved shop automatically.
// This reads its one opt-out; null means the column does not exist yet.
export async function directoryVisibility(vendorId) {
    const { data, error } = await supabase
        .from('marketplace_vendors')
        .select('hide_from_directory')
        .eq('id', vendorId)
        .maybeSingle();
    return error ? null : !!data?.hide_from_directory;
}

/* The shops KuikAR is carrying today because their plan buys the reach (migration 056) — no campaign, no
   budget, nothing for the shop to set up. Asked of the backend rather than read from the shops table because
   which shop is shown rotates by visitor and by day, and that rotation is a database rule the plan is billed
   against. An empty list is the normal answer on a board where nobody has bought the plan yet, and every
   failure returns empty too: a missing advertisement must never cost a buyer their board. */
export async function marketedShops(count = 1) {
    try {
        const response = await fetch(`${BACKEND_URL}/api/market/marketed?count=${Number(count) || 1}`, {
            headers: { accept: 'application/json' }
        });
        if (!response.ok) return [];
        // A product host answers an unknown path with the app shell at 200, so the shape has to be checked
        // rather than the status.
        if (!String(response.headers.get('content-type') || '').includes('json')) return [];
        const data = await response.json();
        return Array.isArray(data?.spots) ? data.spots : [];
    } catch {
        return [];
    }
}

/* The bell. One table holds what a person has been told, and migration 057's policies let only the
   addressee read a row — so a signed-out visit simply comes back empty and the board never has to
   decide whether to ask. Every failure here is silence rather than a thrown word: a board that
   cannot show its notices is still a board, and until 057 has run the table is not even there. */
export async function getNotices(limit = 80) {
    try {
        const { data, error } = await supabase
            .from('market_notifications')
            .select('id, kind, tone, title, body, href, created_at, read_at')
            .order('created_at', { ascending: false })
            .limit(Math.min(Number(limit) || 80, 120));
        if (error) return [];
        return data || [];
    } catch {
        return [];
    }
}

// Counted in the database rather than off the rows above, because a person can hold more unread
// notices than one page carries. The function takes no argument on purpose: it answers for whoever
// is asking and for nobody else, which is what makes it safe to hand to a stranger.
export async function noticeUnread() {
    try {
        const { data, error } = await supabase.rpc('market_notifications_unread');
        if (error || !Array.isArray(data)) return { total: 0, byKind: {} };
        const byKind = {};
        let total = 0;
        for (const row of data) {
            const count = Number(row.unread) || 0;
            byKind[row.kind] = count;
            total += count;
        }
        return { total, byKind };
    } catch {
        return { total: 0, byKind: {} };
    }
}

// No ids means everything of mine, which is what "Mark all read" is. The answer is only ever a
// number, so the caller treats a failure as "the badge did not change" and stays on the page.
export async function markNoticesRead(ids) {
    try {
        const { data, error } = await supabase.rpc('market_notifications_mark_read',
            { p_ids: Array.isArray(ids) && ids.length ? ids : null });
        return error ? 0 : Number(data) || 0;
    } catch {
        return 0;
    }
}
