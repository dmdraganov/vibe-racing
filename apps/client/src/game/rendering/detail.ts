import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Graphics } from '../../ui/graphics.ts';

const scale = { low: 0.6, medium: 1, high: 1.5 };
const trimRange = { low: 45, medium: 85, high: 150 };

export class SceneDetail {
  private readonly palms = new Set<Mesh>();
  private readonly trim = new Set<Mesh>();
  private carRange = trimRange.medium;
  private environmentScale = scale.medium;

  addPalm(near: Mesh, far: Mesh) {
    near.addLODLevel(125 * this.environmentScale, far);
    this.palms.add(near);
  }

  addTrim(mesh: Mesh) {
    mesh.addLODLevel(this.carRange, null);
    this.trim.add(mesh);
    mesh.onDisposeObservable.addOnce(() => this.trim.delete(mesh));
  }

  workshopLevel(distance: number) {
    const adjusted = distance / this.environmentScale;
    return adjusted < 65 ? 0 : adjusted < 170 ? 1 : 2;
  }

  update({ environment, cars }: Graphics) {
    // Each registered mesh has one distance threshold, so ordering is fixed.
    if (this.environmentScale !== scale[environment]) {
      this.environmentScale = scale[environment];
      for (const mesh of this.palms)
        mesh.getLODLevels()[0]!.distanceOrScreenCoverage =
          125 * this.environmentScale;
    }
    if (this.carRange !== trimRange[cars]) {
      this.carRange = trimRange[cars];
      for (const mesh of this.trim)
        mesh.getLODLevels()[0]!.distanceOrScreenCoverage = this.carRange;
    }
  }
}
