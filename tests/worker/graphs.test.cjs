const { test } = require('node:test');
const assert = require('node:assert/strict');

test('Worker graphs are complete FLUX.2 klein 4B workflows, and the model list matches them', async () => {
  const { textGraph, sketchGraph, OUTPUT_NODE } = await import('../../worker/src/comfy/graphs.mjs');
  const { COMFY_REPO } = await import('../../worker/src/comfy/install.mjs');
  const { MODELS } = await import('../../worker/src/models/catalog.mjs');
  const dims = { prompt: 'a dragon', width: 512, height: 512, seed: 42 };
  const wired = (graph) => {
    for (const [id, node] of Object.entries(graph)) {
      for (const value of Object.values(node.inputs)) {
        if (Array.isArray(value)) assert.ok(graph[value[0]], `node ${id} links to missing node ${value[0]}`);
      }
    }
  };
  const text = textGraph(dims);
  wired(text);
  assert.equal(text[OUTPUT_NODE].class_type, 'PreviewImage');
  assert.equal(text[2].inputs.type, 'flux2');
  assert.equal(text[7].inputs.sampler_name, 'euler');
  assert.equal(text[8].inputs.steps, 4);
  assert.equal(text[9].inputs.cfg, 1);
  assert.ok(Object.values(text).every((node) => node.class_type !== 'LoadImage'), 'text mode takes no input image');

  const sketch = sketchGraph({ ...dims, imageName: 'sketch-1.jpg' });
  wired(sketch);
  assert.equal(sketch[20].inputs.image, 'sketch-1.jpg');
  assert.equal(sketch[9].inputs.positive[0], '23');
  assert.equal(sketch[9].inputs.negative[0], '24');
  assert.equal(sketch[8].inputs.steps, 4);

  const used = [text[1].inputs.unet_name, text[2].inputs.clip_name, text[3].inputs.vae_name].sort();
  assert.deepEqual(MODELS.map((m) => m.name).sort(), used);
  assert.ok(MODELS.every((m) => Number.isInteger(m.bytes) && m.url.startsWith('https://huggingface.co/')));
  assert.ok(COMFY_REPO.startsWith('https://github.com/'));
});
