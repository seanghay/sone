/** From Lucide (https://lucide.dev), ISC License. */
const icon = (content: string, size = 14, width = 1.75) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${content}</svg>`;

export const copyIcon = icon(
  '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
);
export const checkIcon = icon('<path d="M20 6 9 17l-5-5"/>', 14, 2);
export const playIcon = icon('<polygon points="6 3 20 12 6 21 6 3"/>');
export const fileIcon = icon(
  '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
);
export const searchIcon = icon(
  '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  14,
  2,
);
export const closeIcon = icon('<path d="M18 6 6 18M6 6l12 12"/>', 18, 2);
export const menuIcon = icon('<path d="M4 6h16M4 12h16M4 18h16"/>', 20);
export const downloadIcon = icon('<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>');
export const linkIcon = icon(
  '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
);

export const copyButton = `<button type="button" class="copy-button" data-copy title="Copy code" aria-label="Copy code">${copyIcon}</button>`;
export const githubIcon = icon(
  '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>',
);
