export const levels = ['low', 'medium', 'high'] as const;
const effects = ['off', ...levels] as const;
export const limits = [0, 30, 60, 90, 120, 144, 165] as const;
export const choices = {
  distance: levels,
  environment: levels,
  cars: levels,
  shadows: effects,
  aa: ['off', 'fxaa', 'msaa2', 'msaa4'],
  filtering: [1, 2, 4, 8, 16],
  wetRoad: levels,
  rain: levels,
  spray: effects,
  particles: effects,
} as const;

export type Graphics = {
  [K in keyof typeof choices]: (typeof choices)[K][number];
};
type Level = (typeof levels)[number];

export function preset(level: Level): Graphics {
  return {
    distance: level,
    environment: level,
    cars: level,
    shadows: level === 'low' ? 'off' : level,
    aa: level === 'low' ? 'off' : level === 'medium' ? 'fxaa' : 'msaa4',
    filtering: level === 'low' ? 2 : level === 'medium' ? 8 : 16,
    wetRoad: level,
    rain: level,
    spray: level,
    particles: level,
  };
}

export function profile(graphics: Graphics) {
  return levels.find((level) =>
    Object.entries(preset(level)).every(
      ([key, value]) => graphics[key as keyof Graphics] === value
    )
  );
}

export function screenSettings(data: Record<string, unknown>) {
  // Old saves only contain quality. Their implicit resolution was never a user choice.
  const graphics = preset(levels.find((v) => v === data.quality) ?? 'medium');
  if (data.graphics && typeof data.graphics === 'object') {
    const saved = data.graphics as Record<string, unknown>;
    for (const [key, values] of Object.entries(choices)) {
      const value = values.find((v) => v === saved[key]);
      if (value !== undefined) Object.assign(graphics, { [key]: value });
    }
  }
  const scale = data.renderScale;
  return {
    graphics,
    renderScale:
      typeof scale === 'number' &&
      scale >= 50 &&
      scale <= 150 &&
      scale % 5 === 0
        ? scale
        : 100,
    fpsLimit: limits.find((v) => v === data.fpsLimit) ?? 0,
    showFps: data.showFps === true,
  };
}
