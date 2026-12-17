import { idleDrivingInput, type DrivingInput } from '@game/core';

const drivingKeys = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'ShiftLeft',
  'ShiftRight',
  'KeyR',
]);

export function bindDrivingKeyboard(onReset: () => void, signal: AbortSignal) {
  const pressed = new Set<string>();
  const input = { ...idleDrivingInput };
  let enabled = false;

  function update() {
    const left = pressed.has('KeyA') || pressed.has('ArrowLeft');
    const right = pressed.has('KeyD') || pressed.has('ArrowRight');
    input.steering = left === right ? 0 : right ? 1 : -1;
    input.throttle = pressed.has('KeyW') || pressed.has('ArrowUp');
    input.brake = pressed.has('KeyS') || pressed.has('ArrowDown');
    input.handbrake = pressed.has('Space');
    input.nitro = pressed.has('ShiftLeft') || pressed.has('ShiftRight');
  }

  window.addEventListener(
    'keydown',
    (event) => {
      if (!enabled || !drivingKeys.has(event.code)) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      // A held key must be pressed again after pausing or losing focus.
      if (event.repeat) return;
      if (event.code === 'KeyR') {
        onReset();
      } else {
        pressed.add(event.code);
        update();
      }
    },
    { signal }
  );
  window.addEventListener(
    'keyup',
    (event) => {
      if (pressed.delete(event.code)) update();
    },
    { signal }
  );

  return {
    input: input as Readonly<DrivingInput>,
    setEnabled(value: boolean) {
      enabled = value;
      pressed.clear();
      update();
    },
  };
}
