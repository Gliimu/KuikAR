// training.js
// Short in-app lessons for the profile page. Finishing a lesson awards its
// points; progress is stored per user on this device.

export const TRAINING_LESSONS = [
    {
        id: 'start',
        title: 'Getting started',
        points: 10,
        steps: [
            'Sign in with your business code (or business name) and your username, then your password.',
            'The sidebar shows the pages your business has: Analytics, Point of Sale and Inventory are always included.',
            'Open Settings to switch on dark mode and change your password.'
        ]
    },
    {
        id: 'sell',
        title: 'Taking a sale at the till',
        points: 20,
        steps: [
            'Open Point of Sale and pick a category, or scan an item barcode with the search box focused.',
            'Tap an item to add it to the cart; adjust quantity or remove it before checkout.',
            'Choose the payment mode — Transfer, Cash, Card or Others. Others asks for a short note (for example "POS machine down").',
            'Press Checkout to save the sale and print the receipt. The payment note appears on the receipt.'
        ]
    },
    {
        id: 'stock',
        title: 'Keeping stock up to date',
        points: 20,
        steps: [
            'Open Inventory to see every item, its price and how many are left.',
            'Add an item with its name, category, price, quantity and barcode so scanning works at the till.',
            'Use the search box to find an item quickly, then edit the price or stock when it changes.'
        ]
    },
    {
        id: 'port',
        title: 'Showing items away from the counter (Port)',
        points: 15,
        steps: [
            'Port is an optional add-on for phones and tablets. A manager turns it on at pay.kuikar.com.',
            'Open Port in the sidebar and scan the code with the phone or tablet you want to use.',
            'Type your password on that device — the code never contains it. The device opens on your account, so sales stay under your name.',
            'Codes last 3 hours for attendants; managers can pick a longer validity or end a device early from the Port page.'
        ]
    },
    {
        id: 'analytics',
        title: 'Reading your numbers',
        points: 15,
        steps: [
            'Analytics shows revenue and transactions for Today by default.',
            'Use Today / date and All Members to narrow the history by period and by staff member.',
            'Export CSV downloads the filtered transactions for Excel or accounting.'
        ]
    },
    {
        id: 'team',
        title: 'Team, roles and access',
        points: 15,
        steps: [
            'Management is an optional add-on that unlocks the team page.',
            'Add staff with a username and role, and set their department.',
            'Roles decide what people can open: managers and admins see Management and Inventory, while POS attendants only sell.'
        ]
    },
    {
        id: 'billing',
        title: 'Add-ons and billing',
        points: 10,
        steps: [
            'Analytics, Point of Sale and Inventory are one workspace billed monthly, and it already includes a few staff; everyone after that is counted on the bill.',
            'Optional add-ons — Management, Forum and Port — are switched on at pay.kuikar.com for one flat price per business, the same figure with two staff or twenty.',
            'The till is also metered: a share of what you ring through it each month, capped, and Market orders are excluded because the shop plan already bills them.',
            'Billing is post-paid: usage accrues daily at each day\'s own team and switches, the bill closes on the 28th of the month, and the rates it opened with are the rates it settles at. Pay within the grace days or selling pauses.',
            'What every feature costs and what you owe are the figures on pay.kuikar.com; the rules behind them are at kuikar.com/terms.'
        ]
    },
    {
        id: 'branding',
        title: 'Making the app yours (admins)',
        points: 10,
        steps: [
            'An admin can open Settings and change the business name, app name, brand and button colors, layout and receipt details.',
            'Upload a logo so the sidebar and receipts carry your brand.',
            'Everyone else keeps the business look but cannot change it.'
        ]
    }
];
