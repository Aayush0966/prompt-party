import { workerImage } from './providers/gpu';

export type ImageProvider = 'gpu';

export interface GeneratedImage {
  image: string;
  provider: ImageProvider;
}

export async function generateImage(prompt: string, sketch?: string): Promise<GeneratedImage | null> {
  const gpu = await workerImage(prompt, sketch);
  if (gpu) return { image: gpu, provider: 'gpu' };
  return null;
}
