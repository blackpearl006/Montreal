import * as THREE from 'three';
import type { CafeEntry, ChunkData } from '../types';
import type { TerrainHeightSampler } from '../terrainHeight';
import type { ArchitecturalMaterialSet } from '../textures';
import type { BuildingCollider } from '../collision';
import {
  buildChunkMeshFromBuffers,
  type BuiltChunk,
  type ChunkBuildPayload,
} from '../chunkBuilder';
import type { RoadSegmentIndex } from '../chunkConstants';
import { ChunkWorkerClient } from '../workers/ChunkWorkerClient';

let chunkBuffersModulePromise: Promise<typeof import('../workers/chunkBuffers')> | null = null;
function loadChunkBuffersModule(): Promise<typeof import('../workers/chunkBuffers')> {
  if (!chunkBuffersModulePromise) {
    chunkBuffersModulePromise = import('../workers/chunkBuffers');
  }
  return chunkBuffersModulePromise;
}

export interface NearbyCafe {
  name: string;
  kind: number;
  x: number;
  z: number;
  distanceM: number;
}

/**
 * External-I/O seam allowing custom/in-memory chunk loading in tests
 * while production streams off-thread via `ChunkWorkerClient`.
 */
export interface ChunkLoaderPort {
  load(key: string, signal: AbortSignal): Promise<BuiltChunk | null>;
}

export interface StreamAroundOptions {
  /** Prioritize immediate Ring-0 center chunk load & stricter unload clamp (e.g., on teleport/boot). */
  immediate?: boolean;
  /** Chunk streaming Chebyshev radius around center (1 => 3x3 mobile, 2 => 5x5 desktop). */
  radius?: number;
  /** Temporary override for unload Chebyshev distance. */
  unloadDist?: number;
  /** Rider heading in radians (0 = North -Z, pi/2 = East +X) to prioritize chunks ahead of bike. */
  headingRad?: number;
  /** When true, awaits all desired chunks and flushes the ready queue before resolving (useful in tests). */
  drainAll?: boolean;
}

export interface ChunkWorldStoreOptions {
  chunkSize: number;
  availableChunks: ReadonlySet<string>;
  terrain?: TerrainHeightSampler;
  materials?: ArchitecturalMaterialSet;
  chunksBaseUrl?: string;
  workerClient?: ChunkWorkerClient;
  /** Optional direct loader seam (overrides workerClient when provided). */
  loader?: ChunkLoaderPort;
  /** Chebyshev chunk distance beyond which loaded chunks are evicted (default 2). */
  unloadDist?: number;
  /** Max concurrent non-center builds (defaults to 2 for worker, 1 for fallback). */
  maxConcurrentLoads?: number;
  onChunkAdded?: (key: string, chunk: BuiltChunk) => void;
  onChunkRemoved?: (key: string) => void;
  /** Optional hook returning LOD2 footprint boxes `[minX, minZ, maxX, maxZ]` for Overture suppression. */
  getLod2Footprints?: (key: string) => ReadonlyArray<readonly [number, number, number, number]> | undefined;
  /** Invoked when a chunk is attached into the live world scene. */
  onChunkAttached?: (key: string) => void;
  /** Invoked when a chunk is detached/evicted from the live world scene. */
  onChunkDetached?: (key: string) => void;
  /** Invoked with the full active loaded-chunk key list whenever loaded chunks change (e.g. SkylineBackdrop mask sync). */
  onLoadedChunksChanged?: (keys: string[]) => void;
}

interface PendingDispatchItem {
  key: string;
  gx: number;
  gz: number;
  distSq: number;
  forwardDot: number;
  epoch: number;
}

interface ReadyQueueItem {
  key: string;
  gx: number;
  gz: number;
  epoch: number;
  payload?: ChunkBuildPayload;
  built?: BuiltChunk;
  lod2Suppressed?: boolean;
}

interface InFlightItem {
  key: string;
  gx: number;
  gz: number;
  epoch: number;
  isCenter: boolean;
  ac: AbortController;
  reqId?: number;
  promise: Promise<void>;
}

/**
 * Canonical world-XZ to chunk grid key helper (single source of truth).
 */
export function chunkKey(x: number, z: number, chunkSize: number): string {
  return `${Math.floor(x / chunkSize)}_${Math.floor(z / chunkSize)}`;
}

function resolveDefaultChunksBaseUrl(): string {
  if (typeof document !== 'undefined' && document.baseURI) {
    try {
      return new URL('./chunks/', document.baseURI).href;
    } catch {
      // Fallback below
    }
  }
  return './chunks/';
}

function pointToSegmentDistSq(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    return (px - x1) * (px - x1) + (pz - z1) * (pz - z1);
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  const cx = x1 + dx * t;
  const cz = z1 + dz * t;
  return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
}

/**
 * Deep module owning loaded spatial chunks, center-chunk-first streaming priority queue,
 * off-main-thread geometry loading via `ChunkWorkerClient`, 1-chunk-per-rAF hydration,
 * dynamic `unloadDist` tuning, spatial queries (roads, cafés, building colliders, street lookup),
 * and complete GPU disposal.
 */
export class ChunkWorldStore {
  readonly root = new THREE.Group();

  private readonly chunkSize: number;
  private readonly availableChunks: ReadonlySet<string>;
  private readonly terrain?: TerrainHeightSampler;
  private readonly materials?: ArchitecturalMaterialSet;
  private readonly chunksBaseUrl: string;
  private readonly loader?: ChunkLoaderPort;
  private readonly workerClient: ChunkWorkerClient | null;
  private readonly ownsWorkerClient: boolean;
  private readonly maxConcurrentOverride?: number;
  private readonly onChunkAdded?: (key: string, chunk: BuiltChunk) => void;
  private readonly onChunkRemoved?: (key: string) => void;
  private readonly getLod2Footprints?: (
    key: string,
  ) => ReadonlyArray<readonly [number, number, number, number]> | undefined;
  private readonly onChunkAttached?: (key: string) => void;
  private readonly onChunkDetached?: (key: string) => void;
  private readonly onLoadedChunksChanged?: (keys: string[]) => void;

  private readonly loadedChunks = new Map<string, BuiltChunk>();
  private readonly lod2SuppressedKeys = new Set<string>();
  private readonly inFlight = new Map<string, InFlightItem>();
  private readonly pendingDispatch: PendingDispatchItem[] = [];
  private readonly readyQueue: ReadyQueueItem[] = [];

  private unloadDist: number;
  private streamEpoch = 0;
  private centerGx = Number.NaN;
  private centerGz = Number.NaN;
  private lastFocusX = 0;
  private lastFocusZ = 0;
  private lastHeadingRad = 0;
  private disposed = false;

  constructor(opts: ChunkWorldStoreOptions) {
    this.chunkSize = opts.chunkSize;
    this.availableChunks = opts.availableChunks;
    this.terrain = opts.terrain;
    this.materials = opts.materials;
    const rawBase = opts.chunksBaseUrl ?? resolveDefaultChunksBaseUrl();
    this.chunksBaseUrl = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
    this.loader = opts.loader;
    this.unloadDist = Math.max(1, Math.floor(opts.unloadDist ?? 2));
    this.maxConcurrentOverride = opts.maxConcurrentLoads;
    this.onChunkAdded = opts.onChunkAdded;
    this.onChunkRemoved = opts.onChunkRemoved;
    this.getLod2Footprints = opts.getLod2Footprints;
    this.onChunkAttached = opts.onChunkAttached;
    this.onChunkDetached = opts.onChunkDetached;
    this.onLoadedChunksChanged = opts.onLoadedChunksChanged;

    if (opts.loader) {
      this.workerClient = null;
      this.ownsWorkerClient = false;
    } else if (opts.workerClient) {
      this.workerClient = opts.workerClient;
      this.ownsWorkerClient = false;
    } else if (opts.terrain) {
      this.workerClient = new ChunkWorkerClient({
        terrain: opts.terrain.grid,
        chunksBaseUrl: opts.chunksBaseUrl,
      });
      this.ownsWorkerClient = true;
    } else {
      throw new Error('ChunkWorldStore requires either `loader`, `workerClient`, or `terrain`');
    }
  }

  get loadedCount(): number {
    return this.loadedChunks.size;
  }

  get readyCount(): number {
    return this.readyQueue.length;
  }

  get pendingCount(): number {
    return this.inFlight.size + this.pendingDispatch.length + this.readyQueue.length;
  }

  get currentUnloadDist(): number {
    return this.unloadDist;
  }

  get usingWorker(): boolean {
    return this.workerClient?.usingWorker ?? false;
  }

  hasChunk(key: string): boolean {
    return this.loadedChunks.has(key);
  }

  getChunk(key: string): BuiltChunk | undefined {
    return this.loadedChunks.get(key);
  }

  getLoadedChunkKeys(): string[] {
    return Array.from(this.loadedChunks.keys());
  }

  isLod2Suppressed(key: string): boolean {
    return this.lod2SuppressedKeys.has(key);
  }

  /**
   * Re-build an already-loaded chunk with LOD2 footprint suppression and atomically swap
   * its procedural meshes in place (used if `lod2/index.json` resolves after cold boot).
   */
  async rebuildChunkWithLod2(key: string): Promise<boolean> {
    if (this.disposed || this.loader || !this.terrain || !this.materials) return false;
    if (!this.loadedChunks.has(key) || this.lod2SuppressedKeys.has(key)) return false;

    const lod2Footprints = this.getLod2Footprints?.(key);
    if (!lod2Footprints || lod2Footprints.length === 0) return false;
    if (typeof globalThis.fetch !== 'function') return false;

    try {
      const res = await globalThis.fetch(`${this.chunksBaseUrl}${key}.json`);
      if (this.disposed || !res.ok || !this.loadedChunks.has(key)) return false;
      const data = (await res.json()) as ChunkData;
      if (this.disposed || !this.loadedChunks.has(key)) return false;

      const { buildChunkBuffers } = await loadChunkBuffersModule();
      if (this.disposed || !this.loadedChunks.has(key)) return false;

      const payload = buildChunkBuffers(data, this.terrain, { lod2Footprints });
      if (this.disposed || !this.loadedChunks.has(key)) return false;

      const next = buildChunkMeshFromBuffers(payload, this.terrain, this.materials);
      const prev = this.loadedChunks.get(key);
      if (!prev || this.disposed) {
        next.dispose();
        return false;
      }

      this.root.remove(prev.group);
      this.onChunkRemoved?.(key);
      prev.dispose();

      this.loadedChunks.set(key, next);
      this.lod2SuppressedKeys.add(key);
      this.root.add(next.group);
      this.onChunkAdded?.(key, next);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Dynamically tune `unloadDist` (e.g. from AdaptiveQuality tiers) and immediately
   * evict any loaded chunks outside the new Chebyshev distance.
   */
  setUnloadDist(dist: number): number {
    const next = Math.max(1, Math.floor(dist));
    this.unloadDist = next;
    if (this.disposed || Number.isNaN(this.centerGx) || Number.isNaN(this.centerGz)) {
      return 0;
    }
    return this.evictOutOfRange(this.centerGx, this.centerGz, next, false);
  }

  private getMaxConcurrent(): number {
    if (this.maxConcurrentOverride !== undefined) {
      return Math.max(1, this.maxConcurrentOverride);
    }
    if (this.loader) return 2;
    return this.workerClient?.usingWorker ? 3 : 1;
  }

  private isWithinRange(gx: number, gz: number, cgx: number, cgz: number, maxDist: number): boolean {
    return Math.max(Math.abs(gx - cgx), Math.abs(gz - cgz)) <= maxDist;
  }

  private evictOutOfRange(cgx: number, cgz: number, maxDist: number, cancelStaleEpoch: boolean): number {
    let evicted = 0;

    for (const [key, built] of Array.from(this.loadedChunks.entries())) {
      if (!this.isWithinRange(built.gx, built.gz, cgx, cgz, maxDist)) {
        this.root.remove(built.group);
        this.onChunkRemoved?.(key);
        this.onChunkDetached?.(key);
        built.dispose();
        this.loadedChunks.delete(key);
        this.lod2SuppressedKeys.delete(key);
        evicted++;
      }
    }
    if (evicted > 0) {
      this.onLoadedChunksChanged?.(this.getLoadedChunkKeys());
    }

    // Abort out-of-range (or stale-epoch on teleport) in-flight loads
    for (const [key, item] of Array.from(this.inFlight.entries())) {
      const outOfRange = !this.isWithinRange(item.gx, item.gz, cgx, cgz, maxDist);
      const stale = cancelStaleEpoch && item.epoch < this.streamEpoch;
      if (outOfRange || stale) {
        if (item.reqId !== undefined) {
          this.workerClient?.cancel({ reqId: item.reqId });
        } else if (this.ownsWorkerClient) {
          this.workerClient?.cancel({ key });
        }
        item.ac.abort();
        this.inFlight.delete(key);
      }
    }

    if (cancelStaleEpoch && this.ownsWorkerClient) {
      this.workerClient?.cancel({ minEpoch: this.streamEpoch });
    }

    // Purge pending dispatch & ready queue items out of range
    for (let i = this.pendingDispatch.length - 1; i >= 0; i--) {
      const p = this.pendingDispatch[i];
      if (!this.isWithinRange(p.gx, p.gz, cgx, cgz, maxDist) || (cancelStaleEpoch && p.epoch < this.streamEpoch)) {
        this.pendingDispatch.splice(i, 1);
      }
    }

    for (let i = this.readyQueue.length - 1; i >= 0; i--) {
      const r = this.readyQueue[i];
      if (!this.isWithinRange(r.gx, r.gz, cgx, cgz, maxDist) || (cancelStaleEpoch && r.epoch < this.streamEpoch)) {
        r.built?.dispose();
        this.readyQueue.splice(i, 1);
      }
    }

    return evicted;
  }

  private commitReadyItem(item: ReadyQueueItem): boolean {
    if (this.disposed) {
      item.built?.dispose();
      return false;
    }
    if (this.loadedChunks.has(item.key)) {
      item.built?.dispose();
      return false;
    }
    if (
      !Number.isNaN(this.centerGx) &&
      !this.isWithinRange(item.gx, item.gz, this.centerGx, this.centerGz, this.unloadDist)
    ) {
      item.built?.dispose();
      return false;
    }

    let built: BuiltChunk | null = null;
    if (item.built) {
      built = item.built;
    } else if (item.payload && this.terrain && this.materials) {
      built = buildChunkMeshFromBuffers(item.payload, this.terrain, this.materials);
    }

    if (!built) return false;

    this.loadedChunks.set(item.key, built);
    if (item.lod2Suppressed) {
      this.lod2SuppressedKeys.add(item.key);
    }
    this.root.add(built.group);
    this.onChunkAdded?.(item.key, built);
    this.onChunkAttached?.(item.key);
    this.onLoadedChunksChanged?.(this.getLoadedChunkKeys());
    return true;
  }

  private dispatchLoad(
    key: string,
    gx: number,
    gz: number,
    epoch: number,
    isCenter: boolean,
    commitImmediately: boolean,
  ): Promise<void> {
    const existing = this.inFlight.get(key);
    if (existing) {
      return existing.promise;
    }
    if (this.loadedChunks.has(key) || this.disposed) {
      return Promise.resolve();
    }

    const ac = new AbortController();
    const lod2Footprints = !this.loader ? this.getLod2Footprints?.(key) : undefined;
    const useLod2Build = Boolean(
      !this.loader &&
        lod2Footprints &&
        lod2Footprints.length > 0 &&
        this.terrain &&
        typeof globalThis.fetch === 'function',
    );
    const reqId =
      !this.loader &&
      !useLod2Build &&
      this.workerClient &&
      typeof this.workerClient.allocateReqId === 'function'
        ? this.workerClient.allocateReqId()
        : undefined;
    const run = async (): Promise<void> => {
      try {
        if (this.loader) {
          const built = await this.loader.load(key, ac.signal);
          if (this.disposed || ac.signal.aborted || !built) {
            built?.dispose();
            return;
          }
          const ready: ReadyQueueItem = { key, gx, gz, epoch, built };
          if (commitImmediately) {
            this.commitReadyItem(ready);
          } else {
            this.enqueueReady(ready);
          }
        } else if (useLod2Build && this.terrain && lod2Footprints) {
          const res = await globalThis.fetch(`${this.chunksBaseUrl}${key}.json`, {
            signal: ac.signal,
          });
          if (this.disposed || ac.signal.aborted || !res.ok) return;
          const data = (await res.json()) as ChunkData;
          if (this.disposed || ac.signal.aborted) return;

          if (!commitImmediately && typeof setTimeout === 'function' && typeof window !== 'undefined') {
            await new Promise<void>((r) => setTimeout(r, 0));
          }
          if (this.disposed || ac.signal.aborted) return;

          const { buildChunkBuffers } = await loadChunkBuffersModule();
          if (this.disposed || ac.signal.aborted) return;

          const payload = buildChunkBuffers(data, this.terrain, { lod2Footprints });
          if (this.disposed || ac.signal.aborted) return;

          const ready: ReadyQueueItem = { key, gx, gz, epoch, payload, lod2Suppressed: true };
          if (commitImmediately) {
            this.commitReadyItem(ready);
          } else {
            this.enqueueReady(ready);
          }
        } else if (this.workerClient) {
          let payload: ChunkBuildPayload | null = null;
          try {
            payload = await this.workerClient.loadChunk(key, epoch, ac.signal, reqId);
          } catch {
            if (
              this.terrain &&
              typeof globalThis.fetch === 'function' &&
              !this.disposed &&
              !ac.signal.aborted
            ) {
              const res = await globalThis.fetch(`${this.chunksBaseUrl}${key}.json`, {
                signal: ac.signal,
              });
              if (res.ok && !this.disposed && !ac.signal.aborted) {
                const data = (await res.json()) as ChunkData;
                const { buildChunkBuffers } = await loadChunkBuffersModule();
                if (!this.disposed && !ac.signal.aborted) {
                  payload = buildChunkBuffers(data, this.terrain);
                }
              }
            }
          }
          if (this.disposed || ac.signal.aborted || !payload) return;
          const ready: ReadyQueueItem = { key, gx, gz, epoch, payload };
          if (commitImmediately) {
            this.commitReadyItem(ready);
          } else {
            this.enqueueReady(ready);
          }
        }
      } catch {
        // Transient load failures are non-fatal; chunk can retry on next stream pass
      } finally {
        const cur = this.inFlight.get(key);
        if (cur && cur.ac === ac) {
          this.inFlight.delete(key);
        }
        this.pumpPendingDispatch();
      }
    };

    const promise = run();
    this.inFlight.set(key, { key, gx, gz, epoch, isCenter, ac, reqId, promise });
    return promise;
  }

  private enqueueReady(item: ReadyQueueItem): void {
    if (this.loadedChunks.has(item.key)) {
      item.built?.dispose();
      return;
    }
    const dupIdx = this.readyQueue.findIndex((r) => r.key === item.key);
    if (dupIdx >= 0) {
      this.readyQueue[dupIdx].built?.dispose();
      this.readyQueue[dupIdx] = item;
      return;
    }
    this.readyQueue.push(item);
  }

  private countNonCenterInFlight(): number {
    let count = 0;
    for (const item of this.inFlight.values()) {
      if (!item.isCenter) count++;
    }
    return count;
  }

  private pumpPendingDispatch(): void {
    if (this.disposed) return;
    const cap = this.getMaxConcurrent();
    while (this.pendingDispatch.length > 0 && this.countNonCenterInFlight() < cap) {
      const next = this.pendingDispatch.shift()!;
      if (this.loadedChunks.has(next.key) || this.inFlight.has(next.key)) continue;
      if (this.readyQueue.some((r) => r.key === next.key)) continue;
      if (!this.isWithinRange(next.gx, next.gz, this.centerGx, this.centerGz, this.unloadDist)) {
        continue;
      }
      void this.dispatchLoad(next.key, next.gx, next.gz, next.epoch, false, false);
    }
  }

  /**
   * Center-chunk-first streaming around world position `(x, z)`.
   * Ring 0 `(cgx, cgz)` is always dispatched first and bypasses concurrency caps;
   * Ring 1+ neighbors are sorted by distance and tie-broken by rider forward heading.
   * Returns `true` if any chunk was evicted or committed during this call.
   */
  async streamAround(x: number, z: number, opts?: StreamAroundOptions): Promise<boolean> {
    if (this.disposed) return false;

    const cs = this.chunkSize;
    const cgx = Math.floor(x / cs);
    const cgz = Math.floor(z / cs);
    const immediate = opts?.immediate ?? false;
    const radius = opts?.radius ?? 1;
    const headingRad = opts?.headingRad ?? this.lastHeadingRad;
    const immediateFloor = Math.max(1, Math.min(radius, this.unloadDist));
    const activeUnloadDist = immediate
      ? Math.min(opts?.unloadDist ?? this.unloadDist, immediateFloor)
      : (opts?.unloadDist ?? this.unloadDist);

    this.lastFocusX = x;
    this.lastFocusZ = z;
    this.lastHeadingRad = headingRad;

    const centerChanged = cgx !== this.centerGx || cgz !== this.centerGz;
    if (immediate || centerChanged) {
      this.streamEpoch++;
      this.centerGx = cgx;
      this.centerGz = cgz;
    }

    const epoch = this.streamEpoch;
    const evicted = this.evictOutOfRange(cgx, cgz, activeUnloadDist, immediate);
    let mutated = evicted > 0;

    // Rider forward unit vector in XZ (0 = North -Z, pi/2 = East +X)
    const fwdX = Math.sin(headingRad);
    const fwdZ = -Math.cos(headingRad);

    const effectiveRadius = Math.max(1, Math.min(radius, activeUnloadDist));
    const desired: PendingDispatchItem[] = [];
    for (let dx = -effectiveRadius; dx <= effectiveRadius; dx++) {
      for (let dz = -effectiveRadius; dz <= effectiveRadius; dz++) {
        const gx = cgx + dx;
        const gz = cgz + dz;
        const key = `${gx}_${gz}`;
        if (!this.availableChunks.has(key)) continue;
        const distSq = dx * dx + dz * dz;
        const len = Math.hypot(dx, dz);
        const forwardDot = len > 0 ? (dx * fwdX + dz * fwdZ) / len : 2;
        desired.push({ key, gx, gz, distSq, forwardDot, epoch });
      }
    }

    // Ring 0 first, then ascending distSq, tie-broken by descending ahead-of-bike dot product
    desired.sort((a, b) => {
      if (a.distSq !== b.distSq) return a.distSq - b.distSq;
      return b.forwardDot - a.forwardDot;
    });

    let centerPromise: Promise<void> | null = null;
    const queuedKeys = new Set<string>();
    for (const r of this.readyQueue) queuedKeys.add(r.key);

    // Replace pending dispatch queue with newly prioritized outer ring
    this.pendingDispatch.length = 0;

    for (const item of desired) {
      if (this.loadedChunks.has(item.key)) continue;

      if (item.distSq === 0) {
        // If center chunk is already waiting in readyQueue, commit immediately on immediate=true
        const rqIdx = this.readyQueue.findIndex((r) => r.key === item.key);
        if (rqIdx >= 0) {
          if (immediate || opts?.drainAll) {
            const [ready] = this.readyQueue.splice(rqIdx, 1);
            if (this.commitReadyItem(ready)) mutated = true;
          }
          continue;
        }
        // Always dispatch center chunk immediately, bypassing non-center concurrency cap
        centerPromise = this.dispatchLoad(
          item.key,
          item.gx,
          item.gz,
          epoch,
          true,
          immediate,
        );
      } else if (!queuedKeys.has(item.key) && !this.inFlight.has(item.key)) {
        this.pendingDispatch.push(item);
      }
    }

    // Kick off outer ring up to concurrency cap
    this.pumpPendingDispatch();

    if (immediate && centerPromise) {
      const before = this.loadedChunks.size;
      await centerPromise;
      if (this.loadedChunks.size > before) mutated = true;
    }

    if (opts?.drainAll) {
      if (centerPromise) await centerPromise;
      // Wait for all queued/in-flight chunks for this epoch to finish
      while (!this.disposed && (this.inFlight.size > 0 || this.pendingDispatch.length > 0)) {
        this.pumpPendingDispatch();
        const active = Array.from(this.inFlight.values()).map((i) => i.promise);
        if (active.length === 0) break;
        await Promise.all(active);
      }
      if (this.flushReadyQueue() > 0) mutated = true;
    }

    return mutated;
  }

  /**
   * 1-chunk-per-rAF GPU hydration.
   * Re-sorts `readyQueue` by live distance to focus, discards stale/duplicate entries
   * before GPU upload, commits at most 1 chunk per call (center chunk bypasses the
   * `dtMs > 33` frame-budget guard), and returns the number of chunks committed (0 or 1).
   */
  drainReadyQueue(
    dtMs = 16,
    focusX = this.lastFocusX,
    focusZ = this.lastFocusZ,
  ): number {
    if (this.disposed || this.readyQueue.length === 0) return 0;

    const cs = this.chunkSize;
    const cgx = Number.isNaN(this.centerGx) ? Math.floor(focusX / cs) : this.centerGx;
    const cgz = Number.isNaN(this.centerGz) ? Math.floor(focusZ / cs) : this.centerGz;

    // Discard stale or duplicate entries before GPU upload
    for (let i = this.readyQueue.length - 1; i >= 0; i--) {
      const r = this.readyQueue[i];
      if (
        this.loadedChunks.has(r.key) ||
        !this.isWithinRange(r.gx, r.gz, cgx, cgz, this.unloadDist)
      ) {
        r.built?.dispose();
        this.readyQueue.splice(i, 1);
      }
    }
    if (this.readyQueue.length === 0) return 0;

    // Sort by live distance to focus; missing center chunk always comes first
    this.readyQueue.sort((a, b) => {
      const aCenter = a.gx === cgx && a.gz === cgz ? 0 : 1;
      const bCenter = b.gx === cgx && b.gz === cgz ? 0 : 1;
      if (aCenter !== bCenter) return aCenter - bCenter;

      const ax = (a.gx + 0.5) * cs - focusX;
      const az = (a.gz + 0.5) * cs - focusZ;
      const bx = (b.gx + 0.5) * cs - focusX;
      const bz = (b.gz + 0.5) * cs - focusZ;
      return ax * ax + az * az - (bx * bx + bz * bz);
    });

    const head = this.readyQueue[0];
    const isMissingCenter = head.gx === cgx && head.gz === cgz;
    if (!isMissingCenter && dtMs > 33) {
      return 0;
    }

    this.readyQueue.shift();
    return this.commitReadyItem(head) ? 1 : 0;
  }

  /**
   * Synchronously hydrate all currently-ready in-range chunks (e.g. for tests or headless batching).
   */
  flushReadyQueue(): number {
    let committed = 0;
    while (!this.disposed && this.readyQueue.length > 0) {
      const n = this.drainReadyQueue(0, this.lastFocusX, this.lastFocusZ);
      if (n === 0) break;
      committed += n;
    }
    return committed;
  }

  /**
   * Collect all road & REV bike-lane segments across currently loaded chunks.
   */
  getLoadedRoads(): RoadSegmentIndex[] {
    const out: RoadSegmentIndex[] = [];
    for (const chunk of this.loadedChunks.values()) {
      for (let i = 0; i < chunk.roads.length; i++) {
        out.push(chunk.roads[i]);
      }
    }
    return out;
  }

  /** Alias matching `codebase_neon.md` deep-module contract. */
  getRoads(): RoadSegmentIndex[] {
    return this.getLoadedRoads();
  }

  getRoadsInChunk(x: number, z: number): readonly RoadSegmentIndex[] {
    return this.loadedChunks.get(chunkKey(x, z, this.chunkSize))?.roads ?? [];
  }

  /**
   * Return road segments in the current chunk plus border-adjacent chunks
   * when `(x, z)` is within `margin` meters (default 60m) of a chunk boundary,
   * so Cruise road-following transitions seamlessly across chunk borders.
   */
  getNearbyRoads(x: number, z: number, margin = 60): readonly RoadSegmentIndex[] {
    const chunks = this.getChunksWithinMargin(x, z, margin);
    if (chunks.length === 0) return [];
    if (chunks.length === 1) return chunks[0].roads;
    const out: RoadSegmentIndex[] = [];
    for (let c = 0; c < chunks.length; c++) {
      const roads = chunks[c].roads;
      for (let i = 0; i < roads.length; i++) out.push(roads[i]);
    }
    return out;
  }

  /**
   * Collect all real named Montreal cafés across currently loaded chunks.
   */
  getLoadedCafes(): CafeEntry[] {
    const out: CafeEntry[] = [];
    for (const chunk of this.loadedChunks.values()) {
      for (let i = 0; i < chunk.cafes.length; i++) {
        out.push(chunk.cafes[i]);
      }
    }
    return out;
  }

  private getChunksWithinMargin(x: number, z: number, margin: number): BuiltChunk[] {
    const cs = this.chunkSize;
    const gx = Math.floor(x / cs);
    const gz = Math.floor(z / cs);
    const lx = x - gx * cs;
    const lz = z - gz * cs;

    const dxs = [0];
    if (lx < margin) dxs.push(-1);
    else if (lx > cs - margin) dxs.push(1);

    const dzs = [0];
    if (lz < margin) dzs.push(-1);
    else if (lz > cs - margin) dzs.push(1);

    const out: BuiltChunk[] = [];
    for (let ix = 0; ix < dxs.length; ix++) {
      for (let iz = 0; iz < dzs.length; iz++) {
        const chunk = this.loadedChunks.get(`${gx + dxs[ix]}_${gz + dzs[iz]}`);
        if (chunk) out.push(chunk);
      }
    }
    return out;
  }

  /**
   * Return ground-level building colliders in the current chunk plus border-adjacent chunks
   * when `(x, z)` is within `margin` meters (default 24m) of a chunk boundary.
   */
  getNearbyBuildingColliders(x: number, z: number, margin = 24): BuildingCollider[] {
    const chunks = this.getChunksWithinMargin(x, z, margin);
    if (chunks.length === 0) return [];
    if (chunks.length === 1) return chunks[0].colliders;

    const out: BuildingCollider[] = [];
    for (let c = 0; c < chunks.length; c++) {
      const cols = chunks[c].colliders;
      for (let i = 0; i < cols.length; i++) out.push(cols[i]);
    }
    return out;
  }

  /** Alias matching `codebase_neon.md` deep-module contract. */
  getNearbyColliders(x: number, z: number, margin = 24): BuildingCollider[] {
    return this.getNearbyBuildingColliders(x, z, margin);
  }

  /**
   * Look up the nearest named street within `maxDist` meters (default 55m),
   * seamlessly checking border neighbor chunks and exact point-to-segment distance.
   */
  lookupNearestStreet(x: number, z: number, maxDist = 55): string {
    const chunks = this.getChunksWithinMargin(x, z, maxDist);
    if (chunks.length === 0) return '';

    let bestName = '';
    let bestSq = maxDist * maxDist;
    for (let c = 0; c < chunks.length; c++) {
      const roads = chunks[c].roads;
      for (let i = 0; i < roads.length; i++) {
        const r = roads[i];
        if (!r.name) continue;
        const sq = pointToSegmentDistSq(x, z, r.x1, r.z1, r.x2, r.z2);
        if (sq < bestSq) {
          bestSq = sq;
          bestName = r.name;
        }
      }
    }
    return bestName;
  }

  /**
   * Find the nearest real named Montreal café within `maxDist` meters,
   * checking border neighbor chunks when close to a chunk edge.
   */
  findNearbyCafe(x: number, z: number, maxDist: number): NearbyCafe | null {
    const chunks = this.getChunksWithinMargin(x, z, maxDist);
    if (chunks.length === 0) return null;

    let bestD = maxDist;
    let found: NearbyCafe | null = null;
    for (let c = 0; c < chunks.length; c++) {
      const cafes = chunks[c].cafes;
      for (let i = 0; i < cafes.length; i++) {
        const [cx, cz, , cname, ckind] = cafes[i];
        const d = Math.hypot(cx - x, cz - z);
        if (d < bestD) {
          bestD = d;
          found = { name: cname, kind: ckind, x: cx, z: cz, distanceM: d };
        }
      }
    }
    return found;
  }

  /**
   * Full teardown: aborts in-flight loads, disposes worker client (if owned),
   * disposes queued/loaded chunks and clears the scene root.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.workerClient && this.ownsWorkerClient) {
      this.workerClient.dispose();
    }

    for (const item of this.inFlight.values()) {
      if (!this.ownsWorkerClient && item.reqId !== undefined) {
        this.workerClient?.cancel({ reqId: item.reqId });
      }
      item.ac.abort();
    }
    this.inFlight.clear();
    this.pendingDispatch.length = 0;

    for (const ready of this.readyQueue) {
      ready.built?.dispose();
    }
    this.readyQueue.length = 0;

    const hadLoaded = this.loadedChunks.size > 0;
    for (const [key, built] of Array.from(this.loadedChunks.entries())) {
      this.root.remove(built.group);
      this.onChunkRemoved?.(key);
      this.onChunkDetached?.(key);
      built.dispose();
      this.loadedChunks.delete(key);
      this.lod2SuppressedKeys.delete(key);
    }
    if (hadLoaded) {
      this.onLoadedChunksChanged?.([]);
    }
  }
}
