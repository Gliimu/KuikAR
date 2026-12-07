// access.js
// One table says who may open a page. The sidebar builds its links from it and
// the router refuses anything the table does not allow, so a page a POS attendant
// is not shown is also a page they cannot reach by typing the address.
// Public pages (#support, #page/…) and the sign-in flow are deliberately
// absent: an unlisted page is open to anyone. Terms and privacy are not routes at all —
// they are documents at kuikar.com, which every product links to.
import { state } from '../state.js?v=56';

const EVERYONE = ['manager', 'admin', 'pos_attendant'];
const BACK_OFFICE = ['manager', 'admin'];

export const PAGE_ROLES = {
    '#dashboard': BACK_OFFICE,
    '#inventory': BACK_OFFICE,
    '#payments': BACK_OFFICE,
    // The roster, the roles, the departments and the item categories belong to the
    // manager alone. An admin runs the floor, not the team.
    '#team': ['manager'],
    '#pos': EVERYONE,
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
