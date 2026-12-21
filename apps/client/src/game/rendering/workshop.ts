import '@babylonjs/loaders/glTF/2.0/glTFLoader.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { SceneDetail } from './detail.ts';

interface Site {
  root: TransformNode;
  color: Color3;
}

export async function loadWorkshops(
  scene: Scene,
  sites: Site[],
  paths: readonly string[],
  detail: SceneDetail,
  shell: TransformNode
) {
  if (scene.isDisposed) return;
  const levels = new Map<number, TransformNode[]>();
  let shellVisible = true;
  scene.onBeforeRenderObservable.add(() => {
    const eye = scene.activeCamera?.position;
    const fallback = levels.get(1) ?? levels.values().next().value;
    if (!eye || !fallback) return;
    sites.forEach(({ root }, index) => {
      const distance = Math.hypot(
        eye.x - root.position.x,
        eye.z - root.position.z
      );
      const best = levels.get(detail.workshopLevel(distance)) ?? fallback;
      for (const models of levels.values())
        models[index]?.setEnabled(models === best);
    });
    if (shellVisible) {
      shell.dispose();
      shellVisible = false;
    }
  });
  await Promise.all(
    paths.map(async (path, level) => {
      const asset = await LoadAssetContainerAsync(path, scene);
      if (scene.isDisposed) {
        asset.dispose();
        return;
      }
      scene.onDisposeObservable.addOnce(() => asset.dispose());
      const models = sites.map(({ root, color }) => {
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
        return model;
      });
      levels.set(level, models);
    })
  );
}
