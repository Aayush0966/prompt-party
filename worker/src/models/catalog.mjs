import { join } from 'node:path';
import { existsSync, statSync } from 'node:fs';

// Exact byte sizes let a finished download be told apart from a partial one.
export const UNET = {
  folder: 'diffusion_models',
  name: 'flux-2-klein-4b-fp8.safetensors',
  bytes: 4070624520,
  url: 'https://huggingface.co/black-forest-labs/FLUX.2-klein-4b-fp8/resolve/main/flux-2-klein-4b-fp8.safetensors',
};

export const TEXT_ENCODER = {
  folder: 'text_encoders',
  name: 'qwen_3_4b.safetensors',
  bytes: 8044982048,
  url: 'https://huggingface.co/Comfy-Org/Flux-2-Klein-4B/resolve/main/split_files/text_encoders/qwen_3_4b.safetensors',
};

export const VAE = {
  folder: 'vae',
  name: 'flux2-vae.safetensors',
  bytes: 336211292,
  url: 'https://huggingface.co/Comfy-Org/Flux-2-Klein-4B/resolve/main/split_files/vae/flux2-vae.safetensors',
};

export const MODELS = [UNET, TEXT_ENCODER, VAE];

export function modelPath(comfyDir, model) {
  return join(comfyDir, 'models', model.folder, model.name);
}

export function isComplete(comfyDir, model) {
  const file = modelPath(comfyDir, model);
  return existsSync(file) && statSync(file).size === model.bytes;
}
