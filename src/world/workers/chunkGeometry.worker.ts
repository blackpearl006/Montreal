import type { ChunkData } from '../types';
import { TerrainHeightSampler } from '../terrainHeight';
import {
  buildChunkBuffers,
  collectTransferables,
  type ChunkWorkerRequest,
  type ChunkWorkerResponse,
} from './chunkBuffers';

interface DedicatedWorkerScopeLike {
  onmessage: ((ev: MessageEvent<ChunkWorkerRequest>) => void) | null;
  postMessage: (message: ChunkWorkerResponse, transfer?: Transferable[]) => void;
}

const workerSelf = globalThis as unknown as DedicatedWorkerScopeLike;

let terrainSampler: TerrainHeightSampler | null = null;
let chunksBaseUrl = './chunks/';
let minEpoch = 0;

const inFlight = new Map<number, { ac: AbortController; key: string; epoch: number; reqId: number }>();

function cancelStale(minEp: number): void {
  for (const [id, entry] of inFlight.entries()) {
    if (entry.epoch < minEp) {
      entry.ac.abort();
      inFlight.delete(id);
    }
  }
}

async function handleLoad(reqId: number, key: string, epoch: number): Promise<void> {
  if (epoch < minEpoch) {
    workerSelf.postMessage({
      type: 'error',
      reqId,
      key,
      epoch,
      message: 'Cancelled (stale epoch)',
      retryable: false,
    });
    return;
  }

  if (!terrainSampler) {
    workerSelf.postMessage({
      type: 'error',
      reqId,
      key,
      epoch,
      message: 'Chunk geometry worker not initialized',
      retryable: true,
    });
    return;
  }

  const prev = inFlight.get(reqId);
  if (prev) {
    prev.ac.abort();
    inFlight.delete(reqId);
  }

  const ac = new AbortController();
  inFlight.set(reqId, { ac, key, epoch, reqId });

  try {
    const res = await fetch(`${chunksBaseUrl}${key}.json`, { signal: ac.signal });
    if (ac.signal.aborted || epoch < minEpoch) return;

    if (!res.ok) {
      workerSelf.postMessage({
        type: 'error',
        reqId,
        key,
        epoch,
        message: `HTTP ${res.status} loading chunk ${key}`,
        retryable: res.status >= 500 || res.status === 429,
      });
      return;
    }

    const data = (await res.json()) as ChunkData;
    if (ac.signal.aborted || epoch < minEpoch || !terrainSampler) return;

    const payload = buildChunkBuffers(data, terrainSampler);
    if (ac.signal.aborted || epoch < minEpoch) return;

    const transfer = collectTransferables(payload);
    workerSelf.postMessage(
      {
        type: 'chunk',
        reqId,
        key,
        epoch,
        payload,
      },
      transfer,
    );
  } catch (err) {
    if (ac.signal.aborted || epoch < minEpoch) return;
    if (err instanceof Error && err.name === 'AbortError') return;
    workerSelf.postMessage({
      type: 'error',
      reqId,
      key,
      epoch,
      message: err instanceof Error ? err.message : String(err),
      retryable: true,
    });
  } finally {
    const cur = inFlight.get(reqId);
    if (cur && cur.ac === ac) {
      inFlight.delete(reqId);
    }
  }
}

workerSelf.onmessage = (ev: MessageEvent<ChunkWorkerRequest>) => {
  const msg = ev.data;
  if (!msg) return;

  if (msg.type === 'init') {
    for (const entry of inFlight.values()) entry.ac.abort();
    inFlight.clear();
    minEpoch = 0;
    terrainSampler = new TerrainHeightSampler(msg.terrain);
    chunksBaseUrl = msg.chunksBaseUrl.endsWith('/')
      ? msg.chunksBaseUrl
      : `${msg.chunksBaseUrl}/`;
    workerSelf.postMessage({ type: 'ready' });
    return;
  }

  if (msg.type === 'cancel') {
    if (typeof msg.minEpoch === 'number' && msg.minEpoch > minEpoch) {
      minEpoch = msg.minEpoch;
      cancelStale(minEpoch);
    }
    if (typeof msg.reqId === 'number') {
      const entry = inFlight.get(msg.reqId);
      if (entry) {
        entry.ac.abort();
        inFlight.delete(msg.reqId);
      }
    } else if (msg.key) {
      for (const [id, entry] of inFlight.entries()) {
        if (entry.key === msg.key) {
          entry.ac.abort();
          inFlight.delete(id);
        }
      }
    }
    return;
  }

  if (msg.type === 'load') {
    void handleLoad(msg.reqId, msg.key, msg.epoch);
  }
};
