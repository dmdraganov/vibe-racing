import type { VehicleId } from '@game/content';
import { required } from './dom.ts';

export function bindCarPreview(stage: HTMLElement, room: 'studio' | 'garage') {
  const canvas = required(stage, 'canvas', 'canvas');
  const status = required(stage, '.car-preview-status');
  let preview:
    | ReturnType<typeof import('../game/rendering/preview.ts').createPreview>
    | undefined;
  let pending: AbortController | undefined;

  return {
    show(id: VehicleId) {
      delete stage.dataset.rendered;
      pending?.abort();
      const request = new AbortController();
      pending = request;
      const { signal } = request;
      status.textContent = 'Загрузка 3D-модели…';
      canvas.setAttribute('aria-busy', 'true');
      function unavailable() {
        if (signal.aborted) return;
        request.abort();
        preview?.dispose();
        preview = undefined;
        canvas.setAttribute('aria-busy', 'false');
        status.textContent = '3D-предпросмотр недоступен';
      }
      function start() {
        if (signal.aborted) return;
        const timer = setTimeout(unavailable, 15_000);
        signal.addEventListener('abort', () => clearTimeout(timer), {
          once: true,
        });
        void import('../game/rendering/preview.ts')
          .then(({ createPreview }) => {
            if (signal.aborted) return;
            preview ??= createPreview(canvas, room);
            preview.show(
              id,
              () => {
                if (signal.aborted) return;
                clearTimeout(timer);
                stage.dataset.rendered = '';
                canvas.setAttribute('aria-busy', 'false');
                status.textContent = '';
              },
              unavailable
            );
          })
          .catch(() => {
            if (!signal.aborted) unavailable();
          });
      }

      // Paint the screen and controls before evaluating the rendering modules.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (signal.aborted) return;
          if (room === 'studio' && 'requestIdleCallback' in window) {
            const task = requestIdleCallback(start, { timeout: 500 });
            signal.addEventListener('abort', () => cancelIdleCallback(task), {
              once: true,
            });
          } else start();
        })
      );
    },
    stop() {
      pending?.abort();
      preview?.dispose();
      preview = undefined;
      delete stage.dataset.rendered;
      canvas.removeAttribute('aria-busy');
      status.textContent = '';
    },
  };
}
