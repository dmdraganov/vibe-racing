import {
  choices,
  flashes,
  levels,
  limits,
  preset,
  profile,
  screenSettings,
  type Graphics,
} from '../settings/graphics.ts';
import { byId, required } from './dom.ts';

const key = 'afterlight.preferences';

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
    ...screenSettings(data as Record<string, unknown>),
    master: volume('master' in data && data.master, 75),
    effects: volume('effects' in data && data.effects, 85),
    music: volume('music' in data && data.music, 25),
    muted: 'muted' in data && data.muted === true,
  };
}

const current = load();
export const preferences: Readonly<typeof current> = current;
export const preferencesDialog = required(document, '#preferences', 'dialog');

const details: Record<keyof Graphics, [string, string]> = {
  distance: [
    'Дальность обзора',
    'Как далеко видна трасса. В дождь видимость снижается.',
  ],
  environment: [
    'Окружение',
    'Дальность детализации пальм и мастерских. На среднем и высоком уровне видны ореолы фонарей.',
  ],
  cars: [
    'Автомобили',
    'Дальность детализации кузова, колёс, зерна краски и капель воды.',
  ],
  shadows: [
    'Тени',
    'Тени машин и фонарей. На высоком уровне добавляются солнечные тени окружения.',
  ],
  aa: [
    'Сглаживание',
    'FXAA смягчает весь кадр. MSAA сглаживает края объектов.',
  ],
  filtering: [
    'Фильтрация текстур',
    'Чёткость дорожного покрытия вдали и под острым углом.',
  ],
  reflections: [
    'Отражения на авто',
    'На кузове отражаются до двух фонарей на среднем уровне и до четырёх на высоком. На низком остаются отражения окружения.',
  ],
  wetRoad: [
    'Отражения на дороге',
    'Яркость бликов и отражений на мокром асфальте.',
  ],
  bloom: [
    'Свечение',
    'Мягкое свечение вокруг ярких участков изображения во время езды.',
  ],
  rain: [
    'Плотность дождя',
    'Число видимых капель. Сцепление остаётся прежним.',
  ],
  spray: ['Брызги колёс', 'Количество брызг из-под колёс на мокрой дороге.'],
  particles: [
    'Дым и искры',
    'Дым при заносе на сухой дороге и искры при ударах и трении о стены.',
  ],
};

const labels = {
  off: 'Выкл.',
  on: 'Вкл.',
  fxaa: 'FXAA',
  msaa2: 'MSAA 2×',
  msaa4: 'MSAA 4×',
};

function optionText(id: keyof Graphics, value: Graphics[keyof Graphics]) {
  if (typeof value === 'number') return `${value}×`;
  if (value !== 'low' && value !== 'medium' && value !== 'high')
    return labels[value];
  const index = levels.indexOf(value);
  if (id === 'distance' || id === 'rain')
    return ['Низкая', 'Средняя', 'Высокая'][index]!;
  if (id === 'reflections') return ['Низкие', 'Средние', 'Высокие'][index]!;
  if (id === 'wetRoad' || id === 'spray' || id === 'particles')
    return ['Слабые', 'Средние', 'Сильные'][index]!;
  return ['Низкое', 'Среднее', 'Высокое'][index]!;
}

function bindGraphics(dialog: HTMLDialogElement) {
  const scale = required(dialog, '#render-scale', 'input');
  const brightness = required(dialog, '#brightness', 'input');
  const brightnessLabel = required(dialog, 'output[for="brightness"]', 'output');
  const lightning = document.createElement('select');
  lightning.id = 'graphics-flashes';
  const flashLabels = { off: 'Выкл.', reduced: 'Слабые', normal: 'Обычные' };
  for (const value of flashes)
    lightning.add(new Option(flashLabels[value], value));
  lightning.oninput = () => {
    const value = flashes[lightning.selectedIndex];
    if (value) current.flashes = value;
  };
  const limit = required(dialog, '#fps-limit', 'select');
  const fps = required(dialog, '#show-fps', 'input');
  const fullscreen = required(dialog, '#fullscreen', 'input');
  const canvas = required(document, '#drive-canvas', 'canvas');
  const radios = levels.map((level) => ({
    level,
    input: required(dialog, `input[name="quality"][value="${level}"]`, 'input'),
  }));
  const options = new Map<keyof Graphics, HTMLSelectElement>();
  const summary = byId('quality-summary', dialog);
  const scaleLabel = required(dialog, 'output[for="render-scale"]', 'output');
  const resolutionLabel = byId('resolution', dialog);
  const error = byId('screen-error', dialog);
  function resolution() {
    const ratio = current.renderScale / 100;
    const active = canvas.clientWidth > 0;
    const width = active ? canvas.width : Math.floor(innerWidth * ratio);
    const height = active ? canvas.height : Math.floor(innerHeight * ratio);
    scaleLabel.value = `${current.renderScale}%`;
    resolutionLabel.textContent = `${width} × ${height} · Профиль графики не меняет масштаб.`;
  }
  function applyBrightness() {
    brightnessLabel.value = `${current.brightness}%`;
    document.documentElement.style.setProperty(
      '--scene-brightness',
      current.brightness === 100 ? '' : `brightness(${current.brightness}%)`
    );
  }
  function sync() {
    const selected = profile(current.graphics);
    for (const { level, input } of radios) input.checked = level === selected;
    summary.textContent = selected ? '' : 'Пользовательские настройки';
    for (const [id, control] of options)
      control.value = String(current.graphics[id]);
    scale.valueAsNumber = current.renderScale;
    brightness.valueAsNumber = current.brightness;
    applyBrightness();
    lightning.value = current.flashes;
    fps.checked = current.showFps;
    limit.value = String(current.fpsLimit);
    resolution();
  }
  for (const value of limits)
    limit.add(new Option(value ? String(value) : 'Без лимита', String(value)));
  limit.oninput = () => {
    const value = limits[limit.selectedIndex];
    if (value !== undefined) current.fpsLimit = value;
  };
  fps.oninput = () => {
    current.showFps = fps.checked;
  };
  scale.oninput = () => {
    current.renderScale = scale.valueAsNumber;
    resolution();
  };
  brightness.oninput = () => {
    current.brightness = brightness.valueAsNumber;
    applyBrightness();
  };
  new MutationObserver(resolution).observe(canvas, {
    attributes: true,
    attributeFilter: ['width', 'height'],
  });
  window.addEventListener('resize', resolution);
  fullscreen.disabled = !document.fullscreenEnabled;
  document.addEventListener('fullscreenchange', () => {
    fullscreen.checked = !!document.fullscreenElement;
  });
  fullscreen.onchange = async () => {
    error.textContent = '';
    try {
      if (fullscreen.checked)
        await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      fullscreen.checked = !!document.fullscreenElement;
      error.textContent = 'Браузер не разрешил сменить режим экрана.';
    }
  };
  for (const { level, input } of radios)
    input.oninput = () => {
      current.graphics = preset(level);
      sync();
    };
  function addControl(
    group: string,
    select: HTMLSelectElement,
    title: string,
    hint: string
  ) {
    const label = document.createElement('label');
    label.append(title, select);
    label.title = hint;
    select.setAttribute('aria-description', hint);
    byId(group, dialog).append(label);
  }
  for (const id of Object.keys(choices) as (keyof Graphics)[]) {
    const select = document.createElement('select');
    select.id = `graphics-${id}`;
    for (const value of choices[id]) {
      select.add(new Option(optionText(id, value), String(value)));
    }
    select.oninput = () => {
      const value = choices[id][select.selectedIndex];
      if (value === undefined) return;
      current.graphics = {
        ...current.graphics,
        [id]: value,
      };
      sync();
    };
    const group = ['reflections', 'wetRoad', 'bloom'].includes(id)
      ? 'lighting-options'
      : ['rain', 'spray', 'particles'].includes(id)
        ? 'effect-options'
        : 'detail-options';
    addControl(group, select, ...details[id]);
    options.set(id, select);
  }
  addControl(
    'effect-options',
    lightning,
    'Вспышки молний',
    'Яркость вспышек во время грозы. На гром, погоду и сцепление не влияет.'
  );
  const reset = required(dialog, '#reset-graphics', 'button');
  reset.onclick = () => {
    Object.assign(current, screenSettings({}));
    sync();
    reset.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const tabs = (['graphics-panel', 'audio-panel'] as const).map((id) => ({
    id,
    button: required(
      dialog,
      `.settings-tabs button[aria-controls="${id}"]`,
      'button'
    ),
    panel: byId(id, dialog),
  }));
  const body = required(dialog, '.settings-body');
  for (const tab of tabs)
    tab.button.onclick = () => {
      for (const item of tabs) {
        item.button.setAttribute('aria-pressed', String(tab === item));
        item.panel.hidden = tab !== item;
      }
      reset.hidden = tab.id !== 'graphics-panel';
      body.scrollTop = 0;
    };
  sync();
  return () => {
    required(
      dialog,
      '.settings-tabs button[aria-controls="graphics-panel"]',
      'button'
    ).click();
    resolution();
  };
}

export function bindPreferences() {
  const dialog = preferencesDialog;
  const openGraphics = bindGraphics(dialog);
  const hint = byId('setting-hint', dialog);
  const hints = {
    'graphics-panel':
      'Выберите профиль графики или настройте каждый параметр отдельно.',
    'audio-panel': 'Общая громкость влияет и на музыку, и на эффекты.',
    'render-scale':
      'Чем выше масштаб, тем чётче изображение и больше нагрузка на видеокарту.',
    brightness: 'Меняет яркость всей 3D-картинки. При 100% изображение остаётся исходным. Яркость интерфейса не меняется.',
    'fps-limit': 'Ограничивает число кадров в секунду.',
    'show-fps': 'Показывает текущую частоту кадров во время езды.',
    fullscreen: 'Развернуть игру на весь экран.',
    master: 'Громкость всех звуков игры.',
    effects: 'Громкость двигателя, шин и звуков окружения.',
    music: 'Громкость музыки.',
    muted: 'Отключить звук, сохранив уровни громкости.',
    'reset-graphics': 'Вернуть исходные параметры графики.',
  } satisfies Record<string, string>;
  function describe(event: Event) {
    if (!(event.target instanceof Element)) return;
    const control =
      event.target.closest('button, input, select') ??
      event.target.closest('label')?.control;
    if (!control) return;
    const id = control.getAttribute('aria-controls') ?? control.id;
    hint.textContent =
      control.getAttribute('aria-description') ??
      (Object.hasOwn(hints, id)
        ? hints[id as keyof typeof hints]
        : undefined) ??
      (control.closest('#audio-panel')
        ? hints['audio-panel']
        : hints['graphics-panel']);
  }
  dialog.addEventListener('focusin', describe);
  dialog.addEventListener('pointerover', describe);
  for (const button of document.querySelectorAll(
    '[aria-controls="preferences"]'
  )) {
    button.addEventListener('click', () => {
      openGraphics();
      hint.textContent = hints['graphics-panel'];
      dialog.showModal();
    });
  }
  for (const id of ['master', 'effects', 'music'] as const) {
    const slider = required(dialog, `#${id}`, 'input');
    const label = required(dialog, `output[for="${id}"]`, 'output');
    slider.valueAsNumber = current[id];
    function update() {
      current[id] = slider.valueAsNumber;
      label.value = `${current[id]}%`;
    }
    update();
    slider.addEventListener('input', update);
  }
  const muted = required(dialog, '#muted', 'input');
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
