import type { Engine } from '@babylonjs/core/Engines/engine.js';

const scale = { low: 70, medium: 85, high: 100 };
type Quality = keyof typeof scale;
const key = 'afterlight.preferences';

function quality(value: unknown): Quality {
  return value === 'low' || value === 'high' ? value : 'medium';
}

function volume(value: unknown, fallback: number) {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 100
    ? value
    : fallback;
}

function load() {
  let saved: unknown;
  try {
    saved = JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    // Keep preferences in memory if storage is blocked or unreadable.
  }
  const data = typeof saved === 'object' && saved ? saved : {};
  return {
    quality: quality('quality' in data && data.quality),
    master: volume('master' in data && data.master, 75),
    effects: volume('effects' in data && data.effects, 85),
    music: volume('music' in data && data.music, 25),
    muted: 'muted' in data && data.muted === true,
  };
}

const current = load();
export const preferences: Readonly<typeof current> = current;
export const preferencesDialog =
  document.querySelector<HTMLDialogElement>('#preferences')!;

export function bindPreferences() {
  const dialog = preferencesDialog;
  for (const button of document.querySelectorAll(
    '[aria-controls="preferences"]'
  )) {
    button.addEventListener('click', () => dialog.showModal());
  }
  const summary = dialog.querySelector('#quality-summary')!;
  function describe() {
    summary.textContent = `Масштаб рендера ${scale[current.quality]}% · Тени, дождь и дальность обзора зависят от качества.`;
  }
  describe();
  for (const radio of dialog.querySelectorAll<HTMLInputElement>(
    '[name="quality"]'
  )) {
    radio.checked = radio.value === current.quality;
    radio.addEventListener('input', () => {
      current.quality = quality(radio.value);
      describe();
    });
  }
  for (const id of ['master', 'effects', 'music'] as const) {
    const slider = dialog.querySelector<HTMLInputElement>(`#${id}`)!;
    const label = dialog.querySelector<HTMLOutputElement>(
      `output[for="${id}"]`
    )!;
    slider.valueAsNumber = current[id];
    function update() {
      current[id] = slider.valueAsNumber;
      label.value = `${current[id]}%`;
    }
    update();
    slider.addEventListener('input', update);
  }
  const muted = dialog.querySelector<HTMLInputElement>('#muted')!;
  muted.checked = current.muted;
  muted.addEventListener('input', () => {
    current.muted = muted.checked;
  });
  dialog.addEventListener('input', () => {
    try {
      localStorage.setItem(key, JSON.stringify(current));
    } catch {
      // The current session still uses the selected values.
    }
  });
}

export function applyQuality(engine: Engine, signal: AbortSignal) {
  function resize() {
    engine.setHardwareScalingLevel(100 / scale[current.quality]);
  }
  resize();
  preferencesDialog
    .querySelector('.quality')!
    .addEventListener('input', resize, { signal });
}
