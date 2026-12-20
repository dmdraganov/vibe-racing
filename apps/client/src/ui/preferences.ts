import {
  choices,
  levels,
  limits,
  preset,
  profile,
  screenSettings,
  type Graphics,
} from './graphics.ts';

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
export const preferencesDialog =
  document.querySelector<HTMLDialogElement>('#preferences')!;

const details: Record<keyof Graphics, [string, string]> = {
  distance: [
    'Дальность обзора',
    'Как далеко видна трасса. В дождь видимость снижается.',
  ],
  environment: [
    'Окружение',
    'На каком расстоянии пальмы и мастерские переходят на упрощённые модели.',
  ],
  cars: [
    'Автомобили',
    'На каком расстоянии видны мелкие детали отделки машин.',
  ],
  shadows: [
    'Тени',
    'Дальность теней фонарей. При отключении исчезают и тени машин.',
  ],
  aa: [
    'Сглаживание',
    'FXAA смягчает весь кадр. MSAA сглаживает края объектов.',
  ],
  filtering: [
    'Фильтрация текстур',
    'Чёткость дорожного покрытия вдали и под острым углом.',
  ],
  wetRoad: ['Блики на асфальте', 'Яркость бликов на мокрой дороге.'],
  rain: [
    'Плотность дождя',
    'Число видимых капель. Сцепление остаётся прежним.',
  ],
  spray: ['Брызги колёс', 'Количество брызг из-под колёс на мокрой дороге.'],
  particles: [
    'Дым при заносе',
    'Количество дыма при скольжении на сухой дороге.',
  ],
};

const labels = {
  off: 'Выкл.',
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
  if (id === 'wetRoad' || id === 'spray')
    return ['Слабые', 'Средние', 'Сильные'][index]!;
  if (id === 'particles') return ['Слабый', 'Средний', 'Сильный'][index]!;
  return ['Низкое', 'Среднее', 'Высокое'][index]!;
}

function bindGraphics(dialog: HTMLDialogElement) {
  const scale = dialog.querySelector<HTMLInputElement>('#render-scale')!;
  const limit = dialog.querySelector<HTMLSelectElement>('#fps-limit')!;
  const fps = dialog.querySelector<HTMLInputElement>('#show-fps')!;
  const fullscreen = dialog.querySelector<HTMLInputElement>('#fullscreen')!;
  const canvas = document.querySelector<HTMLCanvasElement>('#drive-canvas')!;
  const radios = dialog.querySelectorAll<HTMLInputElement>('[name="quality"]');
  const options = new Map<keyof Graphics, HTMLSelectElement>();
  const summary = dialog.querySelector('#quality-summary')!;
  function resolution() {
    const ratio = current.renderScale / 100;
    const active = canvas.clientWidth > 0;
    const width = active ? canvas.width : Math.floor(innerWidth * ratio);
    const height = active ? canvas.height : Math.floor(innerHeight * ratio);
    dialog.querySelector('output[for="render-scale"]')!.textContent =
      `${current.renderScale}%`;
    dialog.querySelector('#resolution')!.textContent =
      `${width} × ${height} · Профиль графики не меняет масштаб.`;
  }
  function sync() {
    const selected = profile(current.graphics);
    for (const radio of radios) radio.checked = radio.value === selected;
    summary.textContent = selected ? '' : 'Пользовательские настройки';
    for (const [id, control] of options)
      control.value = String(current.graphics[id]);
    scale.valueAsNumber = current.renderScale;
    fps.checked = current.showFps;
    limit.value = String(current.fpsLimit);
    resolution();
  }
  for (const value of limits)
    limit.add(new Option(value ? String(value) : 'Без лимита', String(value)));
  limit.oninput = () => {
    current.fpsLimit = limits[limit.selectedIndex]!;
  };
  fps.oninput = () => {
    current.showFps = fps.checked;
  };
  scale.oninput = () => {
    current.renderScale = scale.valueAsNumber;
    resolution();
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
    const error = dialog.querySelector('#screen-error')!;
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
  for (const radio of radios)
    radio.oninput = () => {
      current.graphics = preset(levels.find((v) => v === radio.value)!);
      sync();
    };
  for (const id of Object.keys(choices) as (keyof Graphics)[]) {
    const select = document.createElement('select');
    select.id = `graphics-${id}`;
    for (const value of choices[id]) {
      select.add(new Option(optionText(id, value), String(value)));
    }
    select.oninput = () => {
      current.graphics = {
        ...current.graphics,
        [id]: choices[id][select.selectedIndex],
      };
      sync();
    };
    const label = document.createElement('label');
    const [title, hint] = details[id];
    label.append(title, select);
    label.title = hint;
    select.setAttribute('aria-description', hint);
    const effect = ['wetRoad', 'rain', 'spray', 'particles'].includes(id);
    dialog
      .querySelector(effect ? '#effect-options' : '#detail-options')!
      .append(label);
    options.set(id, select);
  }
  const reset = dialog.querySelector<HTMLButtonElement>('#reset-graphics')!;
  reset.onclick = () => {
    Object.assign(current, screenSettings({}));
    sync();
    reset.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const tabs = dialog.querySelectorAll<HTMLButtonElement>(
    '.settings-tabs button'
  );
  for (const tab of tabs)
    tab.onclick = () => {
      for (const button of tabs) {
        button.setAttribute('aria-pressed', String(tab === button));
        document.getElementById(button.getAttribute('aria-controls')!)!.hidden =
          tab !== button;
      }
      reset.hidden = tab.getAttribute('aria-controls') !== 'graphics-panel';
      dialog.querySelector('.settings-body')!.scrollTop = 0;
    };
  sync();
  return () => {
    tabs[0]!.click();
    resolution();
  };
}

export function bindPreferences() {
  const dialog = preferencesDialog;
  const openGraphics = bindGraphics(dialog);
  const hint = dialog.querySelector('#setting-hint')!;
  const hints: Record<string, string> = {
    'graphics-panel':
      'Выберите профиль графики или настройте каждый параметр отдельно.',
    'audio-panel': 'Общая громкость влияет и на музыку, и на эффекты.',
    'render-scale':
      'Чем выше масштаб, тем чётче изображение и больше нагрузка на видеокарту.',
    'fps-limit': 'Ограничивает число кадров в секунду.',
    'show-fps': 'Показывает текущую частоту кадров во время езды.',
    fullscreen: 'Развернуть игру на весь экран.',
    master: 'Громкость всех звуков игры.',
    effects: 'Громкость двигателя, шин и звуков окружения.',
    music: 'Громкость музыки.',
    muted: 'Отключить звук, сохранив уровни громкости.',
    'reset-graphics': 'Вернуть исходные параметры графики.',
  };
  function describe(event: Event) {
    if (!(event.target instanceof Element)) return;
    const control =
      event.target.closest('button, input, select') ??
      event.target.closest('label')?.control;
    if (!control) return;
    const id = control.getAttribute('aria-controls') ?? control.id;
    hint.textContent =
      control.getAttribute('aria-description') ??
      hints[id] ??
      (control.closest('#audio-panel')
        ? hints['audio-panel']!
        : hints['graphics-panel']!);
  }
  dialog.addEventListener('focusin', describe);
  dialog.addEventListener('pointerover', describe);
  for (const button of document.querySelectorAll(
    '[aria-controls="preferences"]'
  )) {
    button.addEventListener('click', () => {
      openGraphics();
      hint.textContent = hints['graphics-panel']!;
      dialog.showModal();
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
