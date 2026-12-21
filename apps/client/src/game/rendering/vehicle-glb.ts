import '@babylonjs/loaders/glTF/2.0/glTFLoader.js';
import '@babylonjs/loaders/glTF/2.0/Extensions/KHR_materials_clearcoat.js';
import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { SceneDetail } from './detail.ts';
import { createVehicleLods, vehicleLodPath } from './vehicle-lods.ts';
import { createVehicleMaterials } from './vehicle-materials.ts';
import { forgetVehicleBytes, vehicleBytes } from './vehicle-bytes.ts';

function instantiate(asset: AssetContainer, car: TransformNode, level: number) {
  const root = new TransformNode(`${car.name} LOD${level}`, car.getScene());
  root.parent = car;
  root.setEnabled(false);
  // Our exported coordinates already use +X on the right. Undo the importer's X reflection.
  root.scaling.x = -1;
  try {
    const entries = asset.instantiateModelsToScene((name) => name, false, {
      doNotInstantiate: true,
    });
    for (const node of entries.rootNodes) node.parent = root;
    const nodes = new Map(
      root.getDescendants().map((node) => [node.name, node])
    );
    const wheels = ['fl', 'fr', 'rl', 'rr'].map((side) => {
      const hub = nodes.get(`steer_${side}`);
      const wheel = nodes.get(`wheel_${side}`);
      if (
        !(hub instanceof TransformNode) ||
        !(wheel instanceof TransformNode) ||
        hub.position.y <= 0
      )
        throw new Error(`Missing wheel: ${side}`);
      hub.rotationQuaternion = wheel.rotationQuaternion = null;
      return { hub, wheel, front: side.startsWith('f') };
    });
    let brakes: PBRMaterial | undefined;
    const meshes = root.getChildMeshes();
    for (const mesh of meshes) {
      mesh.isPickable = false;
      mesh.receiveShadows =
        mesh.material?.name === 'body_paint' ||
        mesh.material?.name === 'Laminated windshield';
      const material = mesh.material;
      if (!(material instanceof PBRMaterial)) continue;
      if (material.name === 'brake_lights') {
        brakes ??= material.clone('brake_lights');
        mesh.material = brakes;
        mesh.onDisposeObservable.addOnce(() => brakes?.dispose());
      }
    }
    if (!brakes) throw new Error('Missing brake lights');
    const brake = brakes;
    return {
      root,
      ready: () => meshes.every((mesh) => mesh.isReady(true)),
      animate(distance: number, braking: boolean, steering: number) {
        brake.emissiveColor.set(
          braking ? 1 : 0.08,
          braking ? 0.065 : 0,
          braking ? 0.025 : 0
        );
        for (const { hub, wheel, front } of wheels) {
          if (front) hub.rotation.y = steering * 0.44;
          wheel.rotation.x = (distance / hub.position.y) % (2 * Math.PI);
        }
      },
    };
  } catch (error) {
    root.dispose();
    throw error;
  }
}

export function createVehicleLoader(
  scene: Scene,
  detail?: SceneDetail,
  prepareMaterial = createVehicleMaterials(scene, detail).prepareImported
) {
  const cache = new Map<string, Promise<AssetContainer | null>>();
  // Headlights and tail lights share the scene clock. Brakes are per driver.
  const lights = new Map<PBRMaterial, Color3>();
  if (detail)
    scene.onBeforeRenderObservable.add(() => {
      for (const [material, emission] of lights) {
        emission.scaleToRef(
          0.18 + 0.82 * detail.runningLights,
          material.emissiveColor
        );
      }
    });
  function load(path: string, level: number) {
    let pending = cache.get(path);
    if (!pending) {
      pending = vehicleBytes(path)
        .then((bytes) =>
          scene.isDisposed
            ? null
            : LoadAssetContainerAsync(bytes, scene, { pluginExtension: '.glb' })
        )
        .then((asset) => {
          if (!asset) return null;
          if (scene.isDisposed) {
            asset.dispose();
            return null;
          }
          scene.onDisposeObservable.addOnce(() => asset.dispose());
          // Prepare once on the cached originals, before cloning any nodes.
          for (const material of asset.materials) {
            if (!(material instanceof PBRMaterial)) continue;
            prepareMaterial(material, level);
            if (
              detail &&
              (material.name === 'headlights' || material.name === 'taillights')
            ) {
              lights.set(material, material.emissiveColor.clone());
            }
          }
          return asset;
        })
        .catch(() => {
          cache.delete(path);
          forgetVehicleBytes(path);
          if (!scene.isDisposed)
            console.warn('Не удалось загрузить модель', path);
          return null;
        });
      cache.set(path, pending);
    }
    return pending;
  }

  return (
    car: TransformNode,
    path: string,
    ready: (loaded: boolean) => void,
    local: boolean
  ) => {
    let target = 0;
    let current: ReturnType<typeof instantiate> | undefined;
    let distance = 0;
    let braking = false;
    let steering = 0;

    function show(level: ReturnType<typeof instantiate> | null) {
      if (!level) return ready(false);
      if (current === level) return;
      // The first model compiles during hidden draws. Keep an existing LOD
      // visible until its replacement can render.
      if (current && !level.ready()) return;
      const first = !current;
      current?.root.setEnabled(false);
      current = level;
      current.animate(distance, braking, steering);
      current.root.setEnabled(true);
      if (first) ready(true);
    }
    const select = createVehicleLods<ReturnType<typeof instantiate>>(
      async (level) => {
        const url = vehicleLodPath(path, level);
        const asset = await load(url, level);
        if (scene.isDisposed || car.isDisposed()) return { status: 'disposed' };
        if (!asset) return { status: 'unavailable' };
        try {
          return { status: 'loaded', model: instantiate(asset, car, level) };
        } catch {
          console.warn('Неверная структура модели', url);
          return { status: 'invalid' };
        }
      },
      show,
      () => performance.now()
    );
    if (detail) {
      const observer = scene.onBeforeRenderObservable.add(() => {
        const eye = scene.activeCamera?.position;
        if (!eye) return;
        target = detail.carLevel(Vector3.Distance(eye, car.position), target);
        void select(target);
      });
      car.onDisposeObservable.addOnce(() => observer.remove());
    }
    if (!detail || local) void select(0);
    return (travel: number, brake: boolean, turn: number) => {
      distance += travel;
      braking = brake;
      steering = turn;
      current?.animate(distance, braking, steering);
    };
  };
}
