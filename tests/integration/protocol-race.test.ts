import {
  decodeCooldowns,
  encodeCooldowns,
  isInputPacket,
  raceNetwork,
  RacePlayerState,
  RaceRoomState,
  type InputFrame,
  type InputPacket,
} from '@game/protocol';
import { expect, test } from 'vitest';

test('задержки урона сохраняют порядок и формат снимка', () => {
  const contacts = [
    { barrier: 12, ticks: 30 },
    { barrier: 0, ticks: 1 },
  ] as const;
  expect(encodeCooldowns()).toBe('');
  expect(encodeCooldowns([])).toBe('');
  expect(decodeCooldowns('')).toEqual([]);
  expect(encodeCooldowns(contacts)).toBe('12:30,0:1');
  expect(decodeCooldowns('12:30,0:1')).toEqual(contacts);
});

test('повреждённая или неоднозначная запись отклоняет весь список задержек', () => {
  for (const value of [
    '0',
    ':1',
    '1:',
    '1:2:3',
    '1:2,',
    ',1:2',
    '1:2,,2:3',
    '1:2,1:3',
    '-1:1',
    '1:-1',
    '1:0',
    '01:2',
    '1:02',
    '1.1:2',
    '1:2.5',
    '1:2e1',
    ' 1:2',
    '1:2\n',
    '1:2,3:NaN',
    'Infinity:1',
    '1:9007199254740992',
    '9007199254740992:1',
  ]) {
    expect(decodeCooldowns(value)).toBeNull();
  }
});

test('пакет содержит ровно два шага ввода либо сброс', () => {
  const frame: InputFrame = {
    throttle: true,
    brake: false,
    handbrake: false,
    steering: 0,
    nitro: false,
  };
  const packet: InputPacket = { seq: 1, revision: 0, frames: [frame, frame] };
  expect(packet.frames.length).toBe(raceNetwork.stepsPerInput);
  expect(isInputPacket(packet)).toBe(true);
  expect(isInputPacket({ ...packet, frames: [] })).toBe(true);
  expect(isInputPacket({ ...packet, frames: [...packet.frames, frame] })).toBe(
    false
  );
  for (const index of packet.frames.keys()) {
    const frames = [...packet.frames];
    delete frames[index];
    expect(isInputPacket({ ...packet, frames })).toBe(false);
  }
});

test('комната и игрок начинают в свободной езде, ожидание доступно игроку', () => {
  const room = new RaceRoomState();
  const player = new RacePlayerState();
  expect(room.phase).toBe('free-drive');
  expect(player.status).toBe('free-drive');
  room.phase = 'racing';
  player.status = 'waiting';
  expect(player.status).toBe('waiting');
  expect(room.phase).toBe('racing');
});
