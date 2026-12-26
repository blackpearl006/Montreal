import type { ChunkData, TerrainGrid } from '../types';
import { TerrainHeightSampler } from '../terrainHeight';
import {
  buildChunkBuffers,
  type ChunkBuildPayload,
  type ChunkWorkerRequest,
  type ChunkWorkerResponse,
} from './chunkBuffers';

export interface ChunkWorkerClientOptions {
  terrain: TerrainGrid;
  chunksBaseUrl?: string;
  readyTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface PendingRequest {
  reqId: number;
  key: string;
  epoch: number;
  signal?: AbortSignal;
  onAbort?: () => void;
  resolve: (payload: ChunkBuildPayload | null) => void;
  sentToWorker: boolean;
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

/**
 * Manages the off-main-thread Vite module chunk geometry Web Worker with an
 * automatic one-way fallback latch to main-thread `fetch + buildChunkBuffers`
 * when Workers are unavailable (e.g. Node/Vitest) or fail at runtime.
 */
export class ChunkWorkerClient {
  private readonly terrainSampler: TerrainHeightSampler;
  private readonly chunksBaseUrl: string;
  private readonly fetchImpl: typeof fetch;

  private worker: Worker | null = null;
  private useWorker = false;
  private workerReady = false;
  private readyTimer: ReturnType<typeof setTimeout> | null = null;
  private nextReqId = 1;
  private disposed = false;

  private readonly pending = new Map<number, PendingRequest>();
  private readonly fallbackControllers = new Map<number, AbortController>();

  constructor(opts: ChunkWorkerClientOptions) {
    this.terrainSampler = new TerrainHeightSampler(opts.terrain);
    const rawBase = opts.chunksBaseUrl ?? resolveDefaultChunksBaseUrl();
    this.chunksBaseUrl = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);

    this.initWorker(opts.terrain, opts.readyTimeoutMs ?? 3000);
  }

  get usingWorker(): boolean {
    return this.useWorker && this.worker !== null && !this.disposed;
  }

  private initWorker(terrain: TerrainGrid, readyTimeoutMs: number): void {
    if (typeof Worker === 'undefined') {
      this.useWorker = false;
      return;
    }

    try {
      const worker = new Worker(new URL('./chunkGeometry.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker = worker;
      this.useWorker = true;
      this.workerReady = false;

      worker.onmessage = (ev: MessageEvent<ChunkWorkerResponse>) => {
        this.handleWorkerMessage(ev.data);
      };
      worker.onerror = () => {
        this.latchFallback();
      };
      worker.onmessageerror = () => {
        this.latchFallback();
      };

      this.readyTimer = setTimeout(() => {
        if (!this.workerReady && !this.disposed) {
          this.latchFallback();
        }
      }, readyTimeoutMs);

      const initMsg: ChunkWorkerRequest = {
        type: 'init',
        terrain,
        chunksBaseUrl: this.chunksBaseUrl,
      };
      worker.postMessage(initMsg);
    } catch {
      this.latchFallback();
    }
  }

  private clearReadyTimer(): void {
    if (this.readyTimer !== null) {
      clearTimeout(this.readyTimer);
      this.readyTimer = null;
    }
  }

  /**
   * One-way latch: permanently terminates a failing worker (never restart-loops)
   * and seamlessly replays any pending non-aborted requests on the main thread.
   */
  private latchFallback(): void {
    this.clearReadyTimer();
    this.useWorker = false;
    this.workerReady = false;

    if (this.worker) {
      try {
        this.worker.onmessage = null;
        this.worker.onerror = null;
        this.worker.onmessageerror = null;
        this.worker.terminate();
      } catch {
        // Ignore teardown errors
      }
      this.worker = null;
    }

    if (this.disposed) return;

    // Replay all in-flight worker requests on the main-thread fallback
    for (const req of this.pending.values()) {
      if (req.signal?.aborted) {
        this.finishPending(req.reqId, null);
        continue;
      }
      void this.runMainThreadFallback(req);
    }
  }

  private handleWorkerMessage(msg: ChunkWorkerResponse): void {
    if (this.disposed || !msg) return;

    if (msg.type === 'ready') {
      this.clearReadyTimer();
      this.workerReady = true;
      if (this.worker) {
        for (const req of this.pending.values()) {
          if (!req.sentToWorker && !req.signal?.aborted) {
            req.sentToWorker = true;
            this.worker.postMessage({
              type: 'load',
              reqId: req.reqId,
              key: req.key,
              epoch: req.epoch,
            } satisfies ChunkWorkerRequest);
          }
        }
      }
      return;
    }

    if (msg.type === 'chunk') {
      this.finishPending(msg.reqId, msg.payload);
      return;
    }

    if (msg.type === 'error') {
      this.finishPending(msg.reqId, null);
    }
  }

  private finishPending(reqId: number, payload: ChunkBuildPayload | null): void {
    const req = this.pending.get(reqId);
    if (!req) return;
    this.pending.delete(reqId);

    const fbAc = this.fallbackControllers.get(reqId);
    if (fbAc) {
      this.fallbackControllers.delete(reqId);
    }

    if (req.signal && req.onAbort) {
      req.signal.removeEventListener('abort', req.onAbort);
    }
    req.resolve(payload);
  }

  private async runMainThreadFallback(req: PendingRequest): Promise<void> {
    if (this.disposed || req.signal?.aborted || !this.pending.has(req.reqId)) {
      this.finishPending(req.reqId, null);
      return;
    }

    const ac = new AbortController();
    this.fallbackControllers.set(req.reqId, ac);

    try {
      const res = await this.fetchImpl(`${this.chunksBaseUrl}${req.key}.json`, {
        signal: ac.signal,
      });
      if (this.disposed || ac.signal.aborted || req.signal?.aborted || !res.ok) {
        this.finishPending(req.reqId, null);
        return;
      }
      const data = (await res.json()) as ChunkData;
      if (this.disposed || ac.signal.aborted || req.signal?.aborted) {
        this.finishPending(req.reqId, null);
        return;
      }

      // Yield briefly in browser environments so main-thread fallback doesn't starve input
      if (typeof setTimeout === 'function' && typeof window !== 'undefined') {
        await new Promise<void>((r) => setTimeout(r, 0));
      }
      if (this.disposed || ac.signal.aborted || req.signal?.aborted) {
        this.finishPending(req.reqId, null);
        return;
      }

      const payload = buildChunkBuffers(data, this.terrainSampler);
      this.finishPending(req.reqId, payload);
    } catch {
      this.finishPending(req.reqId, null);
    }
  }

  /**
   * Allocate a unique request ID so callers sharing a worker can correlate
   * `loadChunk` and targeted `cancel({ reqId })` calls without touching other stores.
   */
  allocateReqId(): number {
    return this.nextReqId++;
  }

  /**
   * Fetch and build a chunk's transferable geometry buffers off the main thread
   * (or via main-thread fallback if Worker is unavailable/failed).
   */
  loadChunk(
    key: string,
    epoch: number,
    signal?: AbortSignal,
    explicitReqId?: number,
  ): Promise<ChunkBuildPayload | null> {
    if (this.disposed || signal?.aborted) {
      return Promise.resolve(null);
    }

    const reqId =
      typeof explicitReqId === 'number'
        ? ((this.nextReqId = Math.max(this.nextReqId, explicitReqId + 1)), explicitReqId)
        : this.nextReqId++;
    return new Promise<ChunkBuildPayload | null>((resolve) => {
      const req: PendingRequest = {
        reqId,
        key,
        epoch,
        signal,
        resolve,
        sentToWorker: false,
      };

      if (signal) {
        req.onAbort = () => {
          const fbAc = this.fallbackControllers.get(reqId);
          if (fbAc) fbAc.abort();
          if (this.worker && this.useWorker) {
            this.worker.postMessage({ type: 'cancel', reqId, key } satisfies ChunkWorkerRequest);
          }
          this.finishPending(reqId, null);
        };
        signal.addEventListener('abort', req.onAbort, { once: true });
      }

      this.pending.set(reqId, req);

      if (this.useWorker && this.worker) {
        if (this.workerReady) {
          req.sentToWorker = true;
          this.worker.postMessage({
            type: 'load',
            reqId,
            key,
            epoch,
          } satisfies ChunkWorkerRequest);
        }
        // Otherwise queued until 'ready' arrives (or timeout latches fallback)
      } else {
        void this.runMainThreadFallback(req);
      }
    });
  }

  /**
   * Cancel in-flight chunk builds by specific `reqId`, `key`, and/or minimum `minEpoch`.
   * When `reqId` is supplied, only that exact request is cancelled (leaving sibling loads for
   * the same chunk key untouched).
   */
  cancel(opts: { reqId?: number; key?: string; minEpoch?: number }): void {
    if (this.disposed) return;

    if (this.useWorker && this.worker) {
      this.worker.postMessage({
        type: 'cancel',
        reqId: opts.reqId,
        key: opts.key,
        minEpoch: opts.minEpoch,
      } satisfies ChunkWorkerRequest);
    }

    for (const [reqId, req] of Array.from(this.pending.entries())) {
      const matchesReqId = opts.reqId !== undefined && reqId === opts.reqId;
      const matchesKey =
        opts.reqId === undefined && opts.key !== undefined && req.key === opts.key;
      const matchesEpoch = opts.minEpoch !== undefined && req.epoch < opts.minEpoch;
      if (matchesReqId || matchesKey || matchesEpoch) {
        const fbAc = this.fallbackControllers.get(reqId);
        if (fbAc) fbAc.abort();
        this.finishPending(reqId, null);
      }
    }
  }

  /**
   * Permanently terminate the worker and abort all in-flight loads.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearReadyTimer();

    for (const ac of this.fallbackControllers.values()) {
      ac.abort();
    }
    this.fallbackControllers.clear();

    for (const reqId of Array.from(this.pending.keys())) {
      this.finishPending(reqId, null);
    }
    this.pending.clear();

    if (this.worker) {
      try {
        this.worker.onmessage = null;
        this.worker.onerror = null;
        this.worker.onmessageerror = null;
        this.worker.terminate();
      } catch {
        // Ignore teardown errors
      }
      this.worker = null;
    }
    this.useWorker = false;
    this.workerReady = false;
  }
}
