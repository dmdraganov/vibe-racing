import type { Page } from '@playwright/test';

// ANGLE reports invalid draws as warnings even when Babylon falls back to
// another shader and the page remains interactive.
export function collectRenderingErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error' && message.type() !== 'warning') return;
    const text = message.text();
    if (/Unable to compile effect|SHADER ERROR|GL_INVALID_OPERATION/.test(text))
      errors.push(text.slice(0, 200));
  });
  return errors;
}
