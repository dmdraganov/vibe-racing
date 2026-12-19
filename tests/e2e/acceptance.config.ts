process.env.E2E_ACCEPTANCE = '1';
export default (await import('../../playwright.config.ts')).default;
