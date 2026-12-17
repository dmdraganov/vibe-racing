import type { RoadWorldConfig } from '../types/track.ts';

export const afterlightBay = {
  id: 'afterlight-bay',
  name: 'Afterlight Bay',
  halfSize: 1500,
  // Each cut names the node and the district of the outgoing section.
  circuit: [
    { id: 'waterfront', distance: 0, district: 'coast' },
    { id: 'north-straight', distance: 550, district: 'center' },
    { id: 'north-junction', distance: 1280, district: 'center' },
    { id: 'south-junction', distance: 1350, district: 'center' },
    { id: 'port-entrance', distance: 1740, district: 'port' },
    { id: 'quay', distance: 2290, district: 'coast' },
  ],
  link: {
    from: 'north-junction',
    to: 'south-junction',
    points: [
      {
        x: 470,
        z: 107.756,
        radius: 0,
        node: { id: 'highway', district: 'outskirts' },
      },
      { x: 1070, z: 107.756, radius: 125 },
      { x: 1380, z: 490, radius: 100 },
      { x: 1380, z: 985, radius: 85 },
      { x: 1170, z: 1270, radius: 95 },
      {
        x: 940,
        z: 1270,
        radius: 0,
        node: { id: 'observatory', district: 'mountains' },
      },
      { x: 400, z: 1270, radius: 82 },
      { x: 155, z: 1050, radius: 64 },
      { x: 400, z: 831, radius: 53 },
      { x: -110, z: 770, radius: 58 },
      { x: 28, z: 555, radius: 58 },
      { x: -430, z: 620, radius: 81 },
      { x: -870, z: 930, radius: 117 },
      { x: -1230, z: 650, radius: 105 },
      { x: -1230, z: -715, radius: 125 },
      { x: -920, z: -1020, radius: 100 },
      {
        x: -680,
        z: -1020,
        radius: 0,
        node: { id: 'west-quay', district: 'coast' },
      },
      { x: 620, z: -1020, radius: 122 },
      { x: 947, z: -750, radius: 100 },
      { x: 947, z: -215, radius: 104 },
      { x: 666, z: 37.756, radius: 70 },
      {
        x: 470,
        z: 37.756,
        radius: 0,
        node: { id: 'south-approach', district: 'center' },
      },
    ],
  },
} satisfies RoadWorldConfig;
