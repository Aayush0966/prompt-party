// Server-side only. Re-exports the local GPU relay client.
export { gpuConfig, workerImage, workerImageResult, workerStatus } from '../gpu';
export type { WorkerImageResult } from '../gpu';
