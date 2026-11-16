// Test-only loader: TypeScript and the @/ alias without a build step.
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = path.join(__dirname, '..', '..');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (id, ...rest) {
  return resolve.call(this, id.startsWith('@/') ? path.join(root, id.slice(2)) : id, ...rest);
};

const compile = (compilerOptions) => (module, file) => {
  const source = fs.readFileSync(file, 'utf8');
  module._compile(ts.transpileModule(source, { compilerOptions }).outputText, file);
};
const base = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 };
require.extensions['.ts'] = compile(base);
require.extensions['.tsx'] = compile({ ...base, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true });
