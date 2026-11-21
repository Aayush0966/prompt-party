import { TEXT_ENCODER, UNET, VAE } from '../models/catalog.mjs';

export const OUTPUT_NODE = '13';
const STEPS = 4;
const CFG = 1.0;

function baseNodes({ prompt, width, height, seed }) {
  return {
    1: { class_type: 'UNETLoader', inputs: { unet_name: UNET.name, weight_dtype: 'default' } },
    2: { class_type: 'CLIPLoader', inputs: { clip_name: TEXT_ENCODER.name, type: 'flux2', device: 'default' } },
    3: { class_type: 'VAELoader', inputs: { vae_name: VAE.name } },
    4: { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['2', 0] } },
    5: { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['4', 0] } },
    6: { class_type: 'EmptyFlux2LatentImage', inputs: { width, height, batch_size: 1 } },
    7: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
    8: { class_type: 'Flux2Scheduler', inputs: { steps: STEPS, width, height } },
    9: { class_type: 'CFGGuider', inputs: { model: ['1', 0], positive: ['4', 0], negative: ['5', 0], cfg: CFG } },
    10: { class_type: 'RandomNoise', inputs: { noise_seed: seed } },
    11: {
      class_type: 'SamplerCustomAdvanced',
      inputs: { noise: ['10', 0], guider: ['9', 0], sampler: ['7', 0], sigmas: ['8', 0], latent_image: ['6', 0] },
    },
    12: { class_type: 'VAEDecode', inputs: { samples: ['11', 0], vae: ['3', 0] } },
    13: { class_type: 'PreviewImage', inputs: { images: ['12', 0] } },
  };
}

export function textGraph(job) {
  return baseNodes(job);
}

// ReferenceLatent is FLUX.2's image-edit conditioning: the sketch shapes the
// layout while the full denoise still follows the prompt.
export function sketchGraph({ imageName, width, height, ...rest }) {
  const graph = baseNodes({ ...rest, width, height });
  graph[20] = { class_type: 'LoadImage', inputs: { image: imageName } };
  graph[21] = { class_type: 'ImageScale', inputs: { image: ['20', 0], upscale_method: 'lanczos', width, height, crop: 'center' } };
  graph[22] = { class_type: 'VAEEncode', inputs: { pixels: ['21', 0], vae: ['3', 0] } };
  graph[23] = { class_type: 'ReferenceLatent', inputs: { conditioning: ['4', 0], latent: ['22', 0] } };
  graph[24] = { class_type: 'ReferenceLatent', inputs: { conditioning: ['5', 0], latent: ['22', 0] } };
  graph[9].inputs.positive = ['23', 0];
  graph[9].inputs.negative = ['24', 0];
  return graph;
}
