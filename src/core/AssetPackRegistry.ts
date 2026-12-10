import { TauriBridge } from '@/bridge/TauriBridge';
import type {
  MapPack,
  MapPackManifest,
  MapRouteData,
  MountData,
  MountPack,
  MountPackManifest,
} from '@/types';

const bundledMapManifests = import.meta.glob<MapPackManifest>(
  '../../packs/maps/*/manifest.json',
  { eager: true, import: 'default' }
);
const bundledMapRoutes = import.meta.glob<MapRouteData>(
  '../../packs/maps/*/route.json',
  { eager: true, import: 'default' }
);
const bundledMountManifests = import.meta.glob<MountPackManifest>(
  '../../packs/mounts/*/manifest.json',
  { eager: true, import: 'default' }
);
const bundledMountData = import.meta.glob<MountData>(
  '../../packs/mounts/*/mount.json',
  { eager: true, import: 'default' }
);

/**
 * Automatically discovers and registers map & mount asset packs from:
 * 1. Bundled `packs/maps/*` and `packs/mounts/*` directories (via Vite glob)
 * 2. Runtime external `packs/` directories scanned by Rust (`scan_external_packs`)
 *
 * Adding a new city or mount requires only dropping a new folder into `packs/`.
 */
export class AssetPackRegistry {
  private readonly maps = new Map<string, MapPack>();
  private readonly mounts = new Map<string, MountPack>();
  private unlockedIds = new Set<string>(['chengdu_base', 'walk_default']);

  constructor() {
    this.registerBundledPacks();
  }

  private registerBundledPacks(): void {
    for (const [manifestPath, manifest] of Object.entries(bundledMapManifests)) {
      const folderPrefix = manifestPath.replace(/manifest\.json$/, '');
      const route = bundledMapRoutes[`${folderPrefix}${manifest.routeFile || 'route.json'}`];
      if (!route) continue;
      this.maps.set(manifest.id, { manifest, route });
      if (manifest.isFree) {
        this.unlockedIds.add(manifest.id);
      }
    }

    for (const [manifestPath, manifest] of Object.entries(bundledMountManifests)) {
      const folderPrefix = manifestPath.replace(/manifest\.json$/, '');
      const data = bundledMountData[`${folderPrefix}${manifest.mountFile || 'mount.json'}`];
      if (!data) continue;
      this.mounts.set(manifest.id, { manifest, data });
      if (manifest.isFree) {
        this.unlockedIds.add(manifest.id);
      }
    }
  }

  /**
   * Scans external disk packs via Tauri and refreshes unlocked entitlements.
   */
  public async syncExternalPacksAndEntitlements(): Promise<void> {
    const [externalPacks, entitlements] = await Promise.all([
      TauriBridge.scanExternalPacks(),
      TauriBridge.listUnlockedEntitlements(),
    ]);

    for (const ext of externalPacks) {
      if (ext.kind === 'map') {
        const manifest = ext.manifest as unknown as MapPackManifest;
        const route = ext.data as unknown as MapRouteData;
        if (manifest?.id && route?.totalTU) {
          this.maps.set(manifest.id, { manifest, route });
          if (manifest.isFree) this.unlockedIds.add(manifest.id);
        }
      } else if (ext.kind === 'mount') {
        const manifest = ext.manifest as unknown as MountPackManifest;
        const data = ext.data as unknown as MountData;
        if (manifest?.id && data?.id) {
          this.mounts.set(manifest.id, { manifest, data });
          if (manifest.isFree) this.unlockedIds.add(manifest.id);
        }
      }
    }

    this.setUnlockedPacks(entitlements);
  }

  public setUnlockedPacks(ids: string[]): void {
    for (const id of ids) {
      this.unlockedIds.add(id);
    }
  }

  public isUnlocked(packId: string): boolean {
    const map = this.maps.get(packId);
    if (map?.manifest.isFree) return true;
    const mount = this.mounts.get(packId);
    if (mount?.manifest.isFree) return true;
    return this.unlockedIds.has(packId);
  }

  public getUnlockedIds(): string[] {
    return Array.from(this.unlockedIds);
  }

  public getMap(id: string): MapPack | undefined {
    return this.maps.get(id);
  }

  public getDefaultMap(): MapPack {
    return (
      this.maps.get('chengdu_base') ??
      Array.from(this.maps.values())[0]
    );
  }

  public listMaps(): MapPack[] {
    return Array.from(this.maps.values());
  }

  public getMount(id: string): MountPack | undefined {
    return this.mounts.get(id);
  }

  public getDefaultMount(): MountPack {
    return (
      this.mounts.get('walk_default') ??
      Array.from(this.mounts.values())[0]
    );
  }

  public listMounts(): MountPack[] {
    return Array.from(this.mounts.values());
  }
}
