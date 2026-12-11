// format.js
// The words a vacancy is described with. Escaping, money, dates and place names come from
// the marketplace's own module — both boards are written by strangers, and both speak naira —
// so only what a job has that a product does not is written here: a pay period, an employment
// type, a way of working, and a closing date.

import { esc, money, naira, timeAgo, place, initials, NIGERIAN_STATES } from '/market/js/format.js?v=100';
import { getCurrency, rateFor, ratesWhen, currencyOf } from '/market/js/prefs.js?v=100';

export { esc, money, naira, timeAgo, place, initials, NIGERIAN_STATES };

const PERIODS = {
    hourly: 'per hour',
    daily: 'per day',
    weekly: 'per week',
    monthly: 'per month',
    yearly: 'per year',
    total: 'for the job'
};

const TYPES = {
    full_time: 'Full-time',
    part_time: 'Part-time',
    contract: 'Contract',
    internship: 'Internship',
    temporary: 'Temporary'
};

const MODES = {
    onsite: 'On-site',
    remote: 'Remote',
    hybrid: 'Hybrid'
};

export const EMPLOYMENT_TYPES = Object.entries(TYPES).map(([value, label]) => ({ value, label }));
export const WORK_MODES = Object.entries(MODES).map(([value, label]) => ({ value, label }));
export const SALARY_PERIODS = Object.entries(PERIODS).map(([value, label]) => ({ value, label }));

export function employmentLabel(value) {
    return TYPES[value] || 'Full-time';
}

export function modeLabel(value) {
    return MODES[value] || 'On-site';
}

export function periodLabel(value) {
    return PERIODS[value] || 'per month';
}

/* Three pay intentions, one label, and a period on the end of every number: "₦120,000" is
   a different offer per month and per week, and a candidate deserves to know which. A
   vacancy that named no figure never reads as zero. */
export function salaryLabel(posting) {
    if (!posting) return '';
    if (posting.salary_type === 'on_request' || posting.salary === null || posting.salary === undefined) {
        return 'Salary on request';
    }
    const figure = money(posting.salary);
    if (posting.salary_type === 'negotiable') return `${figure} ${periodLabel(posting.salary_period)} · negotiable`;
    return `${figure} ${periodLabel(posting.salary_period)}`;
}

// The naira figure stays reachable when a reader is viewing pay in another money, with the
// period written into the same sentence.
export function salaryNote(posting) {
    const n = Number(posting?.salary);
    if (posting?.salary_type === 'on_request' || !Number.isFinite(n)) return '';
    if (getCurrency() === 'NGN' || !rateFor(getCurrency())) {
        return `${naira(n)} ${periodLabel(posting.salary_period)}.`;
    }
    return `${naira(n)} ${periodLabel(posting.salary_period)} — what the company wrote down, shown in ${currencyOf(getCurrency()).name} at the indicative rate of ${ratesWhen()}.`;
}

export function plainSalary(posting) {
    const note = salaryNote(posting);
    if (!note || posting?.salary_type === 'on_request') return '';
    return `${naira(posting.salary)} ${periodLabel(posting.salary_period)} is what the company wrote down. They pay in naira.`;
}

export function expLabel(years) {
    const n = Number(years);
    if (!Number.isFinite(n) || n <= 0) return 'No experience needed';
    return `${n} ${n === 1 ? 'year' : 'years'} experience`;
}

export function openingsLabel(openings) {
    const n = Number(openings);
    if (!Number.isFinite(n) || n <= 1) return 'One opening';
    return `${n} openings`;
}

/* A closing date is the one deadline on a job board, so it is worded as what it means for the
   reader rather than as a date to decipher. Nothing here claims the vacancy will be gone: an
   employer can reopen it, and the board cannot see into their hiring. */
export function closesLabel(value) {
    if (!value) return '';
    const then = new Date(`${value}T23:59:59`).getTime();
    if (!Number.isFinite(then)) return '';
    const days = Math.ceil((then - Date.now()) / 86400000);
    if (days < 0) return 'Applications closed';
    if (days === 0) return 'Closes today';
    if (days === 1) return 'Closes tomorrow';
    if (days <= 14) return `${days} days left to apply`;
    return `Closes ${new Date(value).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}`;
}

export function closesSoon(value) {
    if (!value) return false;
    const then = new Date(`${value}T23:59:59`).getTime();
    return Number.isFinite(then) && then - Date.now() < 7 * 86400000;
}
