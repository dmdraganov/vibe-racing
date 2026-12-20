import type { RoadWorld } from '@game/core';

const size = 240;
const inset = 12;
const range = 400;
const scale = (size / 2 - inset) / range;
const center = { x: size / 2, y: size / 2 };

interface MapCar {
  x: number;
  z: number;
  yaw: number;
}

interface MapRival extends MapCar {
  color: number;
}

type Point = { x: number; y: number };
const offsets = [
  [-17, 0],
  [17, 0],
  [0, -17],
  [0, 17],
  [-14, -14],
  [14, -14],
  [-14, 14],
  [14, 14],
  [-32, 0],
  [32, 0],
  [0, -32],
  [0, 32],
] as const;

// Keep the triangle on the true position. If the convoy fits under it, use
// short leader lines instead of silently covering one or more opponents.
export function placeRivalDot(
  origin: Point,
  occupied: readonly Point[]
): Point {
  const clear = (x: number, y: number) =>
    occupied.every((p) => (p.x - x) ** 2 + (p.y - y) ** 2 >= 12 ** 2);
  if (clear(origin.x, origin.y)) return origin;
  for (const [dx, dy] of offsets) {
    const x = origin.x + dx;
    const y = origin.y + dy;
    if (Math.hypot(x - center.x, y - center.y) <= 111 && clear(x, y))
      return { x, y };
  }
  return origin;
}

export function minimapPoint(x: number, z: number, halfSize: number) {
  const radius = size / 2 - inset;
  return {
    x: size / 2 + (x / halfSize) * radius,
    y: size / 2 - (z / halfSize) * radius,
  };
}

export function radarPoint(dx: number, dz: number) {
  return minimapPoint(dx, dz, Math.max(range, Math.hypot(dx, dz)));
}

function drawRepair(layer: CanvasRenderingContext2D, point: Point) {
  layer.save();
  layer.translate(point.x, point.y);
  layer.fillStyle = '#161a29';
  layer.beginPath();
  layer.arc(0, 0, 9, 0, Math.PI * 2);
  layer.fill();
  layer.strokeStyle = '#ffc078';
  layer.lineWidth = 3;
  layer.beginPath();
  layer.moveTo(-5, 5);
  layer.lineTo(1, -1);
  layer.stroke();
  layer.beginPath();
  layer.arc(2, -2, 3, 0, 1.5 * Math.PI);
  layer.stroke();
  layer.restore();
}

function drawFlag(layer: CanvasRenderingContext2D, event: Point) {
  const flagLeft = Math.round(event.x) - 5;
  const flagTop = Math.round(event.y) - 9;
  layer.fillStyle = '#161a29';
  layer.fillRect(flagLeft - 1, flagTop - 1, 15, 13);
  layer.fillStyle = '#fff3e6';
  layer.fillRect(flagLeft, flagTop, 2, 11);
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 4; column++) {
      if ((row + column) % 2 !== 0) continue;
      layer.fillRect(flagLeft + 2 + column * 3, flagTop + row * 3, 3, 3);
    }
  }
}

export function createMinimap(canvas: HTMLCanvasElement, world: RoadWorld) {
  const context = canvas.getContext('2d')!;
  const background = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const extent = Math.ceil(world.halfSize * scale) + size / 2;
  background.width = background.height = 2 * extent;
  const layer = background.getContext('2d')!;
  const project = (x: number, z: number) => ({
    x: extent + x * scale,
    y: extent - z * scale,
  });

  layer.fillStyle = '#161a29cb';
  layer.fillRect(0, 0, background.width, background.height);
  layer.fillStyle = '#ffffff30';
  for (let x = 0; x < background.width; x += 27)
    for (let y = 0; y < background.height; y += 27)
      layer.fillRect(x, y, 1.5, 1.5);
  layer.lineCap = layer.lineJoin = 'round';
  const raceRoads = new Set(world.circuitSections);
  for (const section of world.graph.sections) {
    const race = raceRoads.has(section);
    layer.strokeStyle = race ? '#76ffed' : '#a9b5c8';
    layer.lineWidth = race ? 6 : 3.5;
    layer.beginPath();
    for (const [index, [x, , z]] of section.centerline.entries()) {
      const point = project(x, z);
      if (index === 0) layer.moveTo(point.x, point.y);
      else layer.lineTo(point.x, point.y);
    }
    layer.stroke();
  }
  layer.beginPath();
  for (const { centerline } of world.graph.sections) {
    let drawing = false;
    for (const [index, [x, y, z]] of centerline.slice(1).entries()) {
      const [px, py, pz] = centerline[index]!;
      if (y === 0 && py === 0) {
        drawing = false;
        continue;
      }
      if (!drawing) {
        const start = project(px, pz);
        layer.moveTo(start.x, start.y);
        drawing = true;
      }
      const end = project(x, z);
      layer.lineTo(end.x, end.y);
    }
  }
  layer.lineWidth = 5.5;
  layer.strokeStyle = '#161a29';
  layer.stroke();
  layer.lineWidth = 3.5;
  layer.strokeStyle = '#9da7bc';
  layer.stroke();
  layer.fillStyle = '#ffe1a9';
  for (const { route, openings } of world.roads) {
    for (const { station } of openings) {
      const [x, , z] = route.at(station).position;
      const point = project(x, z);
      layer.beginPath();
      layer.arc(point.x, point.y, 2.2, 0, Math.PI * 2);
      layer.fill();
    }
  }
  const [x, , z] = world.gates.at(-1)!.position;

  canvas.hidden = false;
  const occupied: Point[] = [];
  return {
    draw(car: MapCar, rivals: readonly MapRival[] = []) {
      const local = project(car.x, car.z);
      context.clearRect(0, 0, size, size);
      context.drawImage(background, center.x - local.x, center.y - local.y);
      const event = radarPoint(x - car.x, z - car.z);
      if (Math.hypot(event.x - center.x, event.y - center.y) < 20) {
        // Keep the flag beside the arrow, with a leader to the actual start.
        context.beginPath();
        context.moveTo(event.x, event.y);
        event.x = center.x + 20;
        event.y = center.y - 12;
        context.lineTo(event.x - 4, event.y);
        context.strokeStyle = '#fff3e6';
        context.lineWidth = 1.5;
        context.stroke();
      }
      occupied.length = 0;
      occupied.push(center, event);
      for (const { position: [sx, , sz] } of world.repairStations) {
        const origin = radarPoint(sx - car.x, sz - car.z);
        const marker = placeRivalDot(origin, occupied);
        occupied.push(marker);
        if (marker !== origin) {
          context.beginPath();
          context.moveTo(origin.x, origin.y);
          context.lineTo(marker.x, marker.y);
          context.strokeStyle = '#ffc078';
          context.lineWidth = 1.5;
          context.stroke();
        }
        drawRepair(context, marker);
      }
      for (const rival of rivals) {
        const origin = radarPoint(rival.x - car.x, rival.z - car.z);
        const dot = placeRivalDot(origin, occupied);
        occupied.push(dot);
        if (dot !== origin) {
          context.beginPath();
          context.moveTo(origin.x, origin.y);
          context.lineTo(dot.x, dot.y);
          context.strokeStyle = '#fff3e6';
          context.lineWidth = 1.5;
          context.stroke();
        }
        context.beginPath();
        context.arc(dot.x, dot.y, 6, 0, Math.PI * 2);
        context.fillStyle =
          ['#ff9361', '#69d3ff', '#ffd87c', '#a8e994'][rival.color] ??
          '#e9c2ff';
        context.fill();
        context.lineWidth = 1.5;
        context.strokeStyle = '#161a29';
        context.stroke();
      }
      drawFlag(context, event);
      context.save();
      context.translate(center.x, center.y);
      context.rotate(car.yaw);
      context.beginPath();
      context.moveTo(0, -11);
      context.lineTo(8, 8);
      context.lineTo(0, 5);
      context.lineTo(-8, 8);
      context.closePath();
      context.fillStyle = '#f6ffff';
      context.strokeStyle = '#161a29';
      context.lineWidth = 2;
      context.stroke();
      context.fill();
      context.restore();
    },
    dispose() {
      canvas.hidden = true;
      context.clearRect(0, 0, size, size);
    },
  };
}
