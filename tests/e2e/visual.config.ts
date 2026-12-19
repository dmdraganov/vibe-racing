process.env.E2E_VISUAL = '1';
process.env.E2E_LIGHTING = '1';
export default (await import('../../playwright.config.ts')).default;
