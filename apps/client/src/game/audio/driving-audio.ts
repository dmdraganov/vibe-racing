import type { DriveSnapshot, Environment, RaceState } from '@game/core';
import { preferences } from '../../ui/preferences.ts';
import { soundtrack } from './music.ts';

// Called synchronously by the menu gesture, before loading a scene or joining.
export function openAudio() {
  try {
    const context = new AudioContext();
    void context.resume().catch(() => {});
    return context;
  } catch {
    return undefined;
  }
}

export function drivingAudio(
  context: AudioContext | OfflineAudioContext | undefined,
  signal: AbortSignal
) {
  if (!context) return;
  const audio = context;
  const master = audio.createGain();
  master.gain.value = 0;
  master.connect(audio.destination);
  const effects = audio.createGain();
  effects.connect(master);
  const music = audio.createGain();
  music.connect(master);
  const track = audio.createBufferSource();
  track.buffer = soundtrack(audio);
  track.loop = true;
  track.connect(music);
  track.start();

  const noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  function band(frequency: number, q: number) {
    const source = audio.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const filter = audio.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = audio.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(effects);
    source.start();
    return { level: gain.gain, frequency: filter.frequency };
  }
  const tires = band(1300, 9);
  const boost = band(2100, 0.7);
  const rain = band(3400, 0.6);
  const thunder = band(95, 0.55);
  const impact = band(230, 0.65);
  const engine = audio.createGain();
  engine.gain.value = 0;
  engine.connect(effects);
  const motor = audio.createOscillator();
  motor.type = 'triangle';
  const exhaust = audio.createOscillator();
  exhaust.type = 'sawtooth';
  const muffler = audio.createBiquadFilter();
  muffler.type = 'lowpass';
  motor.connect(engine);
  exhaust.connect(muffler).connect(engine);
  motor.start();
  exhaust.start();

  function tone(hz: number, duration: number, delay = 0, end = hz) {
    const oscillator = audio.createOscillator();
    const envelope = audio.createGain();
    const start = audio.currentTime + delay;
    oscillator.frequency.setValueAtTime(hz, start);
    oscillator.frequency.exponentialRampToValueAtTime(end, start + duration);
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(0.28, start + 0.008);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(envelope).connect(effects);
    oscillator.start(start);
    oscillator.stop(start + duration);
  }

  function silence() {
    master.gain.setTargetAtTime(0, audio.currentTime, 0.01);
  }
  window.addEventListener('blur', silence, { signal });
  document.addEventListener('visibilitychange', silence, { signal });
  function resume() {
    if (audio instanceof AudioContext && audio.state === 'suspended')
      void audio.resume().catch(() => {});
  }
  window.addEventListener('pointerdown', resume, { signal });
  window.addEventListener('keydown', resume, { signal });
  let countdown = 0;
  let finished = false;
  let nitro = false;
  let lastImpact = -1;

  return {
    silence,
    update(
      car: DriveSnapshot,
      throttle: boolean,
      hit: number,
      weather: Pick<Environment, 'wetness' | 'downpour' | 'thunder'>,
      state: RaceState,
      outcome: 'finished' | 'dnf' | undefined,
      paused: boolean
    ) {
      const now = audio.currentTime;
      const quiet =
        paused || !document.hasFocus() || document.hidden || preferences.muted;
      master.gain.setTargetAtTime(
        quiet ? 0 : preferences.master / 100,
        now,
        0.015
      );
      effects.gain.setTargetAtTime(preferences.effects / 100, now, 0.015);
      music.gain.setTargetAtTime(preferences.music / 100, now, 0.015);
      // Approximate four-cylinder firing frequency, with virtual upshifts.
      const gearRatio =
        car.speed < 12 ? 13 : car.speed < 22 ? 8 : car.speed < 32 ? 5.7 : 4.4;
      const hz = 30 + car.speed * gearRatio + (throttle ? 12 : 0);
      motor.frequency.setTargetAtTime(hz, now, 0.06);
      exhaust.frequency.setTargetAtTime(hz / 2, now, 0.06);
      muffler.frequency.setTargetAtTime(hz * (throttle ? 4 : 2), now, 0.05);
      engine.gain.setTargetAtTime(
        outcome ? 0 : throttle ? 0.16 : 0.065,
        now,
        0.04
      );
      const slip = Math.abs(
        car.velocityX * Math.cos(car.yaw) - car.velocityZ * Math.sin(car.yaw)
      );
      tires.frequency.setTargetAtTime(
        950 + Math.min(900, slip * 80),
        now,
        0.04
      );
      tires.level.setTargetAtTime(
        outcome ? 0 : Math.min(0.52, Math.max(0, slip - 2) * 0.08),
        now,
        0.035
      );
      boost.level.setTargetAtTime(
        car.nitroActive && !outcome ? 0.32 : 0,
        now,
        0.08
      );
      rain.level.setTargetAtTime(
        weather.wetness * 0.085 + weather.downpour * 0.075,
        now,
        0.1
      );
      // Solo results freeze world time; let a rumble decay behind the finish cue.
      thunder.level.setTargetAtTime(
        state.phase === 'results' ? 0 : weather.thunder * 0.95,
        now,
        0.04
      );
      if (hit > 1.3 && now - lastImpact > 0.22) {
        lastImpact = now;
        impact.level.setValueAtTime(Math.min(1.7, hit * 0.17), now);
        impact.level.setTargetAtTime(0, now + 0.015, 0.07);
        tone(115, 0.19, 0, 32);
      }
      if (outcome) nitro = false;
      else if (car.nitroActive !== nitro) {
        nitro = car.nitroActive;
        tone(nitro ? 200 : 550, 0.24, 0, nitro ? 750 : 140);
      }
      const seconds =
        state.phase === 'countdown' ? Math.ceil(state.secondsRemaining) : 0;
      if (seconds !== countdown) {
        if (seconds) tone(554, 0.23);
        else if (state.phase === 'racing') tone(1108, 0.52);
        countdown = seconds;
      }
      if (outcome === 'finished' && !finished) {
        tone(659, 0.35);
        tone(831, 0.35, 0.12);
        tone(988, 0.6, 0.24);
      }
      finished = outcome === 'finished';
    },
  };
}
