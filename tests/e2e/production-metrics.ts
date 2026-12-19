/// <reference lib="dom" />

// Runs entirely inside the page. Only the test holds a handle to the sampler.
export function observeProduction() {
  function loading() {
    const entries = [
      ...performance.getEntriesByType('navigation'),
      ...performance.getEntriesByType('resource'),
    ].filter(
      (entry): entry is PerformanceResourceTiming =>
        entry instanceof PerformanceResourceTiming &&
        /^https?:/.test(entry.name)
    );
    return {
      elapsedMs: performance.now(),
      responses: entries.length,
      zeroTransfer: entries.filter((entry) => !entry.transferSize).length,
      transferBytes: entries.reduce(
        (sum, entry) => sum + entry.transferSize,
        0
      ),
      encodedBytes: entries.reduce(
        (sum, entry) => sum + entry.encodedBodySize,
        0
      ),
      decodedBytes: entries.reduce(
        (sum, entry) => sum + entry.decodedBodySize,
        0
      ),
    };
  }

  const menu = loading();
  let firstMotion: ReturnType<typeof loading> | null = null;
  const intervals: number[] = [];
  const moving: number[] = [];
  const inputToFrame: number[] = [];
  const heap: { elapsedMs: number; usedJSHeapBytes: number }[] = [];
  const timing = performance as Performance & {
    memory?: { usedJSHeapSize: number };
  };
  const hud = document.querySelector('#drive-speed');
  if (!hud) throw new Error('Missing speed display');
  const readSpeed = () => Number(hud.textContent);
  let lastFrame = 0;
  let activeMs = 0;
  let lastChange = 0;
  let kmh = 0;
  let peakKmh = 0;
  let lastReset = 0;
  let resets = 0;
  let hidden = false;
  let start = 0;
  let wallStart = 0;
  let longFrame = false;
  let frameId = 0;
  let firstThrottle = 0;
  const pending: number[] = [];
  function onKey(event: KeyboardEvent) {
    if (event.repeat) return;
    pending.push(performance.now());
    if (event.code === 'ArrowUp' && !firstThrottle)
      firstThrottle = performance.now();
    if (event.code === 'KeyR') {
      lastReset = performance.now();
      resets++;
    }
  }

  function sampleHeap(now: number) {
    const memory = timing.memory;
    if (memory)
      heap.push({
        elapsedMs: now - start,
        usedJSHeapBytes: memory.usedJSHeapSize,
      });
  }

  function frame() {
    const now = performance.now();
    longFrame ||= now - lastFrame > 5000;
    const next = readSpeed();
    if (!firstMotion && next > 0) firstMotion = loading();
    if (next !== kmh) lastChange = now;
    if (lastFrame && firstMotion) {
      const dt = now - lastFrame;
      intervals.push(dt);
      if (kmh >= 5 && next >= 5) {
        moving.push(dt);
        // Keep long pauses in the percentiles, but don't credit a frozen HUD.
        if (dt <= 1000 && now - lastChange < 3000) activeMs += dt;
      }
    }
    for (const at of pending) inputToFrame.push(now - at);
    pending.length = 0;
    if (heap.length && now - start >= heap.length * 30_000) sampleHeap(now);
    kmh = next;
    peakKmh = Math.max(peakKmh, next);
    lastFrame = now;
    frameId = requestAnimationFrame(frame);
  }

  return {
    begin() {
      start = lastChange = lastReset = performance.now();
      wallStart = Date.now();
      lastFrame = start;
      sampleHeap(start);
      window.addEventListener('keydown', onKey);
      document.addEventListener('visibilitychange', () => {
        hidden ||= document.hidden;
      });
      frameId = requestAnimationFrame(frame);
    },
    status() {
      const now = performance.now();
      // Some platforms pause the monotonic timer while the computer sleeps.
      const clockDrift = Date.now() - wallStart - (now - start);
      return {
        activeMs,
        elapsedMs: now - start,
        interrupted:
          hidden ||
          !document.hasFocus() ||
          longFrame ||
          now - lastFrame > 5000 ||
          Math.abs(clockDrift) > 5000,
        reset:
          kmh >= 65 ||
          (now - lastReset > 2500 && (kmh < 5 || now - lastChange > 2000)),
      };
    },
    finish() {
      cancelAnimationFrame(frameId);
      window.removeEventListener('keydown', onKey);
      sampleHeap(performance.now());
      const canvas = document.querySelector<HTMLCanvasElement>('#drive-canvas');
      const gl = canvas?.getContext('webgl2') ?? canvas?.getContext('webgl');
      const debug = gl?.getExtension('WEBGL_debug_renderer_info');
      return {
        menu,
        firstMotion,
        intervals,
        moving,
        inputToFrame,
        heap,
        activeMs,
        wallElapsedMs: Date.now() - wallStart,
        elapsedMs: performance.now() - start,
        peakKmh,
        resets,
        throttleToHudMs:
          firstMotion && firstThrottle
            ? firstMotion.elapsedMs - firstThrottle
            : null,
        environment: {
          userAgent: navigator.userAgent,
          logicalCores: navigator.hardwareConcurrency,
          viewport: [innerWidth, innerHeight],
          dpr: devicePixelRatio,
          render: [canvas?.width, canvas?.height],
          renderer: debug
            ? String(gl?.getParameter(debug.UNMASKED_RENDERER_WEBGL))
            : null,
        },
      };
    },
  };
}
