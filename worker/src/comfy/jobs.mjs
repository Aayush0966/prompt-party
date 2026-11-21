import { sketchGraph, textGraph } from './graphs.mjs';

export async function generateImage(client, job) {
  if (typeof job.prompt !== 'string' || !job.prompt.trim()) throw new Error('empty prompt');
  const dims = { width: job.width, height: job.height, seed: job.seed, prompt: job.prompt.trim() };
  const graph = job.mode === 'sketch' ? await sketchJob(client, job, dims) : textJob(job, dims);
  const image = await client.run(graph);
  return client.jpegBase64(image);
}

async function sketchJob(client, job, dims) {
  if (typeof job.image !== 'string' || !job.image) throw new Error('sketch job without an image');
  const safeId = String(job.jobId).replace(/[^\w-]/g, '');
  const imageName = await client.upload(Buffer.from(job.image, 'base64'), `sketch-${safeId}.jpg`);
  return sketchGraph({ ...dims, imageName });
}

function textJob(job, dims) {
  if (job.mode !== 'text') throw new Error(`unknown mode ${job.mode}`);
  return textGraph(dims);
}
