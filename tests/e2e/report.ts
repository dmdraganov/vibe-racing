import { writeFile } from 'node:fs/promises';
import type { TestInfo } from '@playwright/test';

// Keep a standalone JSON next to the test artifacts as well as an attachment
// in the HTML report. Repetitions have independent Playwright output paths.
export async function saveMetrics(info: TestInfo, name: string, report: object) {
  const path = info.outputPath(`${name}.json`);
  await writeFile(path, JSON.stringify(report, null, 2));
  await info.attach(name, { path, contentType: 'application/json' });
}
