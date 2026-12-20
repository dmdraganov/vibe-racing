import '@babylonjs/loaders/glTF/2.0/glTFLoader.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { SceneDetail } from './detail.ts';

interface Site {
  root: TransformNode;
  shell: TransformNode;
  color: Color3;
}

export async function loadWorkshops(
  scene: Scene,
  sites: Site[],
  paths: readonly string[],
  detail: SceneDetail
) {
  if (scene.isDisposed) return;
  const levels = sites.map(() => new Map<number, TransformNode>());
  scene.onBeforeRenderObservable.add(() => {
    const eye = scene.activeCamera?.position;
    if (!eye) return;
    sites.forEach(({ root, shell }, index) => {
      const distance = Math.hypot(
        eye.x - root.position.x,
        eye.z - root.position.z
      );
      const models = levels[index]!;
      const best =
        models.get(detail.workshopLevel(distance)) ??
        models.get(1) ??
        models.get(2) ??
        models.get(0);
      shell.setEnabled(!best);
      for (const model of models.values()) model.setEnabled(model === best);
    });
  });
  await Promise.all(
    paths.map(async (path, level) => {
      const asset = await LoadAssetContainerAsync(path, scene);
      if (scene.isDisposed) {
        asset.dispose();
        return;
      }
      sites.forEach(({ root, color }, index) => {
        const model = new TransformNode(`workshop LOD${level}`, scene);
        model.parent = root;
        model.setEnabled(false);
        const { rootNodes } = asset.instantiateModelsToScene(
          (name) => name,
          false,
          { doNotInstantiate: true }
        );
        for (const node of rootNodes) node.parent = model;
        let accent: PBRMaterial | undefined;
        for (const mesh of model.getChildMeshes()) {
          mesh.isPickable = false;
          const material = mesh.material;
          if (material instanceof PBRMaterial && material.name === 'accent') {
            accent ??= material.clone(`accent ${root.name}`);
            accent.albedoColor = color.toLinearSpace();
            mesh.material = accent;
          }
        }
        levels[index]!.set(level, model);
      });
      scene.onDisposeObservable.addOnce(() => asset.dispose());
    })
  );
}
