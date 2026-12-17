import { Rectangle, Texture } from 'pixi.js';
import { TauriBridge } from '@/bridge/TauriBridge';

const bundledPackImages = import.meta.glob<string>('../../packs/**/*.{png,webp,jpg,jpeg}', {
  eager: true,
  query: '?url',
  import: 'default',
});

const bundledPackVideos = import.meta.glob<string>('../../packs/**/*.mp4', {
  eager: true,
  query: '?url',
  import: 'default',
});

const bundledWorkspaceFrames = import.meta.glob<string>('../../assets/**/*.{png,webp,jpg,jpeg}', {
  eager: true,
  query: '?url',
  import: 'default',
});

/**
 * Loads optional PNG / WebP / JPG textures and sprite sheets from `packs/maps/<id>/`
 * and `packs/mounts/<id>/`. Missing files return `null` silently without triggering
 * network 404 console errors so stages and entities fall back gracefully.
 */
export class PackAssetLoader {
  private static readonly textureCache = new Map<string, Texture | null>();
  private static readonly inflight = new Map<string, Promise<Texture | null>>();

  public static clearCache(): void {
    for (const tex of this.textureCache.values()) {
      if (tex) {
        tex.destroy(true);
      }
    }
    this.textureCache.clear();
    this.inflight.clear();
  }

  public static listPackImagePaths(
    kind: 'maps' | 'mounts',
    packId: string,
    dirPrefix: string
  ): string[] {
    const cleanDir = dirPrefix.trim().replace(/^\.\//, '').replace(/\/+$/, '');
    if (!cleanDir) return [];
    const basePrefix = `../../packs/${kind}/${packId}/`;
    const fullPrefix = `${basePrefix}${cleanDir}/`;
    const matches: string[] = [];
    for (const key of Object.keys(bundledPackImages)) {
      if (key.startsWith(fullPrefix)) {
        matches.push(key.slice(basePrefix.length));
      }
    }
    matches.sort();
    return matches;
  }

  public static listWorkspaceFrameUrls(dirPrefix: string): string[] {
    const cleanDir = dirPrefix.trim().replace(/^\.\//, '').replace(/\/+$/, '');
    if (!cleanDir) return [];
    const fullPrefix = `../../${cleanDir}/`;
    const entries = Object.entries(bundledWorkspaceFrames)
      .filter(([key]) => key.startsWith(fullPrefix))
      .sort(([a], [b]) => a.localeCompare(b));
    return entries.map(([, url]) => url);
  }

  public static async loadTransientUrlTexture(url: string): Promise<Texture | null> {
    if (!url) return null;
    try {
      const img = await this.loadImage(url);
      const texture = Texture.from(img);
      texture.source.scaleMode = 'linear';
      return texture;
    } catch {
      return null;
    }
  }

  public static resolvePackVideoUrl(
    kind: 'maps' | 'mounts',
    packId: string,
    relativePath?: string
  ): string | null {
    if (!relativePath) return null;
    const cleanRel = relativePath.trim().replace(/^\.\//, '');
    if (!cleanRel) return null;
    const globKey = `../../packs/${kind}/${packId}/${cleanRel}`;
    return bundledPackVideos[globKey] ?? null;
  }

  public static async loadTransientTexture(
    kind: 'maps' | 'mounts',
    packId: string,
    relativePath?: string
  ): Promise<Texture | null> {
    if (!relativePath) return null;
    const cleanRel = relativePath.trim().replace(/^\.\//, '');
    if (!cleanRel) return null;

    const globKey = `../../packs/${kind}/${packId}/${cleanRel}`;
    let srcUrl: string | null = bundledPackImages[globKey] ?? null;
    if (!srcUrl) {
      srcUrl = await TauriBridge.readPackAssetDataUrl(kind, packId, cleanRel);
    }
    if (!srcUrl) return null;

    try {
      const img = await this.loadImage(srcUrl);
      const texture = Texture.from(img);
      texture.source.scaleMode = 'linear';
      return texture;
    } catch {
      return null;
    }
  }

  public static async loadPackTexture(
    kind: 'maps' | 'mounts',
    packId: string,
    relativePath?: string
  ): Promise<Texture | null> {
    if (!relativePath) return null;
    const cleanRel = relativePath.trim().replace(/^\.\//, '');
    if (!cleanRel) return null;

    const cacheKey = `${kind}:${packId}:${cleanRel}`;
    if (this.textureCache.has(cacheKey)) {
      return this.textureCache.get(cacheKey) ?? null;
    }

    const existingPromise = this.inflight.get(cacheKey);
    if (existingPromise) {
      return existingPromise;
    }

    const promise = this.resolveAndDecodeTexture(kind, packId, cleanRel, cacheKey).finally(() => {
      this.inflight.delete(cacheKey);
    });
    this.inflight.set(cacheKey, promise);
    return promise;
  }

  private static async resolveAndDecodeTexture(
    kind: 'maps' | 'mounts',
    packId: string,
    cleanRel: string,
    cacheKey: string
  ): Promise<Texture | null> {
    // 1. Check Vite-bundled asset URLs first (no HTTP fetch if file does not exist)
    const globKey = `../../packs/${kind}/${packId}/${cleanRel}`;
    let srcUrl: string | null = bundledPackImages[globKey] ?? null;

    // 2. Fall back to Tauri disk read for hot-dropped external packs
    if (!srcUrl) {
      srcUrl = await TauriBridge.readPackAssetDataUrl(kind, packId, cleanRel);
    }

    if (!srcUrl) {
      this.textureCache.set(cacheKey, null);
      return null;
    }

    if (import.meta.env.DEV && !srcUrl.startsWith('data:')) {
      const sep = srcUrl.includes('?') ? '&' : '?';
      srcUrl = `${srcUrl}${sep}v=${Date.now()}`;
    }

    try {
      const img = await this.loadImage(srcUrl);
      const texture = Texture.from(img);
      texture.source.scaleMode = 'linear';
      this.textureCache.set(cacheKey, texture);
      return texture;
    } catch {
      this.textureCache.set(cacheKey, null);
      return null;
    }
  }

  private static loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to decode pack image'));
      img.src = url;
    });
  }

  /**
   * Slices a horizontal row of frames from a sprite sheet texture with bounds clamping.
   */
  public static sliceSpriteSheet(
    sheet: Texture,
    frameWidth: number,
    frameHeight: number,
    row: number,
    frameCount: number,
    startCol = 0
  ): Texture[] {
    const texW = Math.max(1, sheet.width);
    const texH = Math.max(1, sheet.height);
    const safeW = Math.max(1, Math.min(frameWidth, texW));
    const safeH = Math.max(1, Math.min(frameHeight, texH));

    const maxCols = Math.max(1, Math.floor(texW / safeW));
    const maxRows = Math.max(1, Math.floor(texH / safeH));
    const clampedRow = Math.max(0, Math.min(row, maxRows - 1));
    const clampedStart = Math.max(0, Math.min(startCol, maxCols - 1));
    const count = Math.max(1, Math.min(frameCount, maxCols - clampedStart));

    const frames: Texture[] = [];
    for (let i = 0; i < count; i++) {
      const col = clampedStart + i;
      const insetX = safeW > 4 ? 1 : 0;
      const insetY = safeH > 4 ? 1 : 0;
      const rect = new Rectangle(
        col * safeW + insetX,
        clampedRow * safeH + insetY,
        safeW - insetX * 2,
        safeH - insetY * 2
      );
      frames.push(new Texture({ source: sheet.source, frame: rect }));
    }
    return frames;
  }
}
