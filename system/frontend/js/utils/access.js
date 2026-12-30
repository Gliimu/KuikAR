// access.js
// One table says who may open a page. The sidebar builds its links from it and
// the router refuses anything the table does not allow, so a page a POS attendant
// is not shown is also a page they cannot reach by typing the address.
// Public pages (#page/…) and the sign-in flow are deliberately
// absent: an unlisted page is open to anyone. Terms and privacy are not routes at all —
// they are documents at kuikar.com, which every product links to.
//
// #support is the one exception that is listed and still public: the router only
// asks this table for someone who has a session, so a signed-out visitor keeps the
// "send us a message" form while an attendant, who does have one, is sent home.
import { state } from '../state.js?v=170';

const EVERYONE = ['manager', 'admin', 'pos_attendant'];
const BACK_OFFICE = ['manager', 'admin'];

export const PAGE_ROLES = {
    '#dashboard': BACK_OFFICE,
    '#inventory': BACK_OFFICE,
    '#payments': BACK_OFFICE,
    // The roster, the roles, the departments and the item categories belong to the
    // manager alone. An admin runs the floor, not the team.
    '#team': ['manager'],
    // The line to KuikAR belongs to the people who run the business. An attendant
    // with a problem takes it to their manager, who already sees every thread.
    '#support': BACK_OFFICE,
    '#pos': EVERYONE,
    // An attendant attests what they counted or received, so the door is open to every
    // role. Who may then read those proofs is decided by the ledger's own policy: a
    // till member sees their own, the business owners see all of them.
    '#records': EVERYONE,
    '#forum': EVERYONE,
    '#port': EVERYONE,
    '#settings': EVERYONE,
    '#profile': EVERYONE,
    '#training': EVERYONE
};

export function canOpen(page, role = state.user?.role) {
    if (state.isPlatformAdmin) return true;
    const allowed = PAGE_ROLES[page];
    return !allowed || allowed.includes(role);
}

// True for the roles that pay for and steer the business.
export function isBackOffice(role = state.user?.role) {
    return state.isPlatformAdmin || BACK_OFFICE.includes(role);
}

export function homePage(role = state.user?.role) {
    return canOpen('#dashboard', role) ? '#dashboard' : '#pos';
}
