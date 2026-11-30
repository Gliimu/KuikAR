// footer.js
export function getFooter() {
    const link = (href, label) =>
        `<a href="${href}" style="color: var(--primary); text-decoration: none; font-size: 13px;">${label}</a>`;
    return `
        <div style="display: flex; flex-direction: column; align-items: center; gap: 10px; margin-top: 30px; padding: 20px 0 10px; border-top: 1px solid var(--border);">
            <div style="display: flex; gap: 18px; flex-wrap: wrap; justify-content: center;">
                ${link('#terms', 'Terms of Usage')}
                ${link('#privacy', 'Privacy Policy')}
                ${link('#support', 'Support')}
                ${link('#blog', 'Blog')}
                ${link('#training', 'Training')}
            </div>
            <p style="color: var(--text-muted); font-size: 12px; margin: 0;">© ${new Date().getFullYear()} KuikAR. All rights reserved.</p>
        </div>
    `;
}