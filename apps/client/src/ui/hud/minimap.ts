import type { RoadWorld } from '@game/core';

const size = 240;
const inset = 12;

interface MapCar {
  x: number;
  z: number;
  yaw: number;
}

interface MapRival extends MapCar {
  color: number;
}

export function minimapPoint(x: number, z: number, halfSize: number) {
  const radius = size / 2 - inset;
  return {
    x: size / 2 + (x / halfSize) * radius,
    y: size / 2 - (z / halfSize) * radius,
  };
}

export function createMinimap(canvas: HTMLCanvasElement, world: RoadWorld) {
  const context = canvas.getContext('2d')!;
  const background = document.createElement('canvas');
  background.width = canvas.width = size;
  background.height = canvas.height = size;
  const layer = background.getContext('2d')!;
  const project = (x: number, z: number) => minimapPoint(x, z, world.halfSize);

  layer.fillStyle = '#161a29';
  layer.fillRect(0, 0, size, size);
  layer.strokeStyle = '#5c6075';
  layer.lineWidth = 3.5;
  layer.lineCap = layer.lineJoin = 'round';
  const raceRoads = new Set(world.circuitSections);
  for (const section of world.graph.sections) {
    layer.strokeStyle = raceRoads.has(section) ? '#ac9b8a' : '#687891';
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
  const [x, , z] = world.gates.at(-1)!.position;
  const event = project(x, z);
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

  canvas.hidden = false;
  return {
    draw(car: MapCar, rivals: readonly MapRival[] = []) {
      context.drawImage(background, 0, 0);
      for (const rival of rivals) {
        const point = project(rival.x, rival.z);
        context.beginPath();
        context.arc(point.x, point.y, 6, 0, Math.PI * 2);
        context.fillStyle =
          ['#ff9361', '#69d3ff', '#ffd87c', '#a8e994'][rival.color] ??
          '#e9c2ff';
        context.fill();
        context.lineWidth = 1.5;
        context.strokeStyle = '#161a29';
        context.stroke();
      }
      const point = project(car.x, car.z);
      context.save();
      context.translate(point.x, point.y);
      context.rotate(car.yaw);
      context.beginPath();
      context.moveTo(0, -8);
      context.lineTo(5.5, 5);
      context.lineTo(0, 3);
      context.lineTo(-5.5, 5);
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
