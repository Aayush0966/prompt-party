import { pollinationsImage } from './providers/pollinations';
import { workerImage } from './providers/gpu';
import { workersAiImage } from './providers/workers-ai';

export type ImageProvider = 'gpu' | 'workers-ai' | 'pollinations';

export interface GeneratedImage {
  image: string;
  provider: ImageProvider;
}

export async function generateImage(prompt: string, sketch?: string): Promise<GeneratedImage | null> {
  const gpu = await workerImage(prompt, sketch);
  if (gpu) return { image: gpu, provider: 'gpu' };

  const cloud = await workersAiImage(prompt, sketch);
  if (cloud) return { image: cloud, provider: 'workers-ai' };

  // Sketches never reach Pollinations: it would paint the subject from scratch and
  // reveal the answer in draw mode.
  if (!sketch) {
    const fallback = await pollinationsImage(prompt);
    if (fallback) return { image: fallback, provider: 'pollinations' };
  }
  return null;
}
