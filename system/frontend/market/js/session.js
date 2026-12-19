// session.js
// A vendor signs in the way a business signs into the app: shop name plus
// username plus password. The account lives in its own @shop.kuikar.com
// namespace, so a marketplace vendor can never be mistaken for a member of a
// business, and the two kinds of account cannot collide on a username. The
// address is a handle, not a mailbox: the business app signs people in from
// @pos.kuikar.com, and nothing is ever sent to either.

import { supabase } from '/js/config/supabaseClient.js?v=152';
import { resolveShop } from './api.js?v=152';
import { forgetSharedSession, rememberSession } from '/js/utils/sessionBridge.js?v=152';

const VENDOR_EMAIL_DOMAIN = '@shop.kuikar.com';

const VENDOR_FIELDS = 'id, user_id, business_id, shop_slug, username, shop_name, owner_name, phone, email, city, state, category, description, logo_url, status, review_note, created_at';

export async function currentVendor() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;

    const { data: vendor, error } = await supabase
        .from('marketplace_vendors')
        .select(VENDOR_FIELDS)
        .eq('user_id', session.user.id)
        .maybeSingle();
    if (error) throw error;
    if (!vendor) return null;

    // Kept out of the main select so a session still opens before migration 027
    // adds the column. Until it is pasted the status is "unknown" and posting
    // stays open under the old rules, because the database is what enforces the gate.
    const { data: identity, error: identityError } = await supabase
        .from('marketplace_vendors')
        .select('identity_status')
        .eq('id', vendor.id)
        .maybeSingle();
    vendor.identity_status = identityError ? 'unknown' : (identity?.identity_status || 'none');

    /* The shop's own pictures arrive with migration 049, so they are read on their own: a dashboard on a
       database that has not been given them still opens, with nothing to preview, rather than refusing to
       sign the shop in. */
    const { data: art } = await supabase
        .from('marketplace_vendors')
        .select('banner_url, app_icon_url')
        .eq('id', vendor.id)
        .maybeSingle();
    vendor.banner_url = art?.banner_url || '';
    vendor.app_icon_url = art?.app_icon_url || '';
    return vendor;
}

export async function signIn(shop, username, password) {
    const rawName = String(username || '').toLowerCase().replace(/\s+/g, '');
    const resolved = await resolveShop(shop);
    const localPart = resolved.namespace ? `${resolved.namespace}.${rawName}` : rawName;
    // A shop opened from account.kuikar.com is part of a business, and its login
    // is that business handle (<slug>.<username>@kuikar.com). resolveShop says
    // which; a shop that applied here directly keeps the @shop.kuikar.com one.
    const domain = resolved.domain || VENDOR_EMAIL_DOMAIN;

    const { error } = await supabase.auth.signInWithPassword({
        email: `${localPart}${domain}`,
        password
    });
    if (error) throw new Error('Shop name, username or password is not right');

    const vendor = await currentVendor();
    if (!vendor) {
        await supabase.auth.signOut();
        throw new Error('No shop is linked to that login yet');
    }
    await rememberSession();
    return vendor;
}

export async function signOut() {
    // Signing out on the board ends a shared personal sign-in on every product.
    await forgetSharedSession();
    await supabase.auth.signOut();
}
