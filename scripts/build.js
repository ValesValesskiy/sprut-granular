import { exec } from 'child_process';
import * as esbuild from 'esbuild';
import fs from 'fs';
import { fileURLToPath } from 'url';

const isWatch = process.argv.includes('--watch');
const isDev = process.argv.includes('--dev') || isWatch;
const isProd = process.argv.includes('--prod');

const pkg = JSON.parse(fs.readFileSync('./package.json', 'utf8'));
const globalName = pkg.name
  .replace(/^@[^/]+\//, '')
  .split(/[-_]+/)
  .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
  .join('');

const rootExport = pkg.exports?.['.'] ?? {};

const outPaths = {
  browserEsm: rootExport.browser?.import ?? pkg.module ?? 'dist/browser.esm.js',
  nodeEsm: rootExport.node?.import ?? 'dist/node.esm.js',
  nodeCjs: rootExport.node?.require ?? pkg.main ?? 'dist/node.cjs',
  bundleEsm: pkg.exports?.['./bundle.esm'] ?? 'dist/browser.bundle.esm.js',
  bundleIife:
    pkg.exports?.['./bundle.iife'] ??
    pkg.unpkg ??
    'dist/browser.bundle.iife.js',
};

const isDirectRun = process.argv[1] === fileURLToPath(import.meta.url);

if (!isDirectRun && !isWatch && fs.existsSync('dist')) {
  console.log(warn('\nОчистка папки dist...'));

  fs.rmSync('dist', { recursive: true, force: true });

  console.log(success('Готово'));
}

const common = {
  entryPoints: ['src/index.ts'],
  bundle: true,
  minify: !isDev,
  treeShaking: !isDev,
  drop: !isDev ? ['console', 'debugger'] : undefined,
  pure: ['myLogger.log'], // Пример для выкашивания чистых без вызовов(без записи результата)
  sourcemap: !isProd,
  resolveExtensions: ['.ts', '.js'],
  minifyIdentifiers: isProd,
  //mangleProps: /.*/, // Тут поля объектов для минификации
  mangleCache: {
    push: false,
    createElement: false,
    add: false,
    classList: false,
    style: false,
    whiteSpace: false,
    append: false,
    insertBefore: false,
    addEventListener: false,
    getContext: false,
    observe: false,
    height: false,
    width: false,
    contentRect: false,
    split: false,
    name: false,
    text: false,
    forEach: false,
    map: false,
    filter: false,
    call: false,
    set: false,
    get: false,
    delete: false,
    remove: false,
    log: false,
    substring: false,
    length: false,
    clearRect: false,
    values: false,
  },
};

const browserDefine = {
  IS_BROWSER: 'true',
  IS_PROD: isProd ? 'true' : 'false',
};
const nodeDefine = { IS_BROWSER: 'false', IS_PROD: isProd ? 'true' : 'false' };

async function build() {
  const configs = [
    // Модульные сборки для npm и сборщиков (зависимости внешние)
    {
      outfile: outPaths.browserEsm,
      format: 'esm',
      platform: 'browser',
      target: 'es2022',
      define: browserDefine,
      logLevel: 'silent',
      packages: 'external',
    },
    {
      outfile: outPaths.nodeEsm,
      format: 'esm',
      platform: 'node',
      target: 'node18',
      define: nodeDefine,
      logLevel: 'silent',
      packages: 'external',
    },
    {
      outfile: outPaths.nodeCjs,
      format: 'cjs',
      platform: 'node',
      target: 'node18',
      define: nodeDefine,
      logLevel: 'silent',
      packages: 'external',
    },

    // Полные автономные сборки для браузера без сборщика (все зависимости вшиты)
    {
      outfile: outPaths.bundleEsm,
      format: 'esm',
      platform: 'browser',
      target: 'es2022',
      define: browserDefine,
      logLevel: 'silent',
    },
    {
      outfile: outPaths.bundleIife,
      format: 'iife',
      globalName,
      platform: 'browser',
      target: 'es2022',
      define: browserDefine,
      logLevel: 'silent',
    },
  ];

  if (isWatch) {
    for (const conf of configs) {
      const ctx = await esbuild.context({ ...common, ...conf });
      await ctx.watch();
    }

    console.log(warn('Watching for changes...\n'));

    const tscWatch = exec(
      'npx tsc -p tsconfig.json --watch --preserveWatchOutput'
    );

    tscWatch.stdout.on('data', (data) => {
      const fn = /\.\.\.$/.test(data.trim())
        ? warn
        : /(error TS|[^0] (errors|error))/.test(data)
          ? error
          : success;

      console.log(`\n${fn('[TS]')}: ${fn(data.trim())}`);
    });
  } else {
    console.log(
      warn(`\nСборка бандлов для ${pkg.name} (global: ${globalName}):`)
    );

    for (const conf of configs) {
      console.log(warn(`\nСборка [${conf.outfile}]...`));

      await esbuild.build({ ...common, ...conf });

      console.log(success('Готово'));
    }

    console.log(warn('\nГенерация типов...'));

    const types = exec(
      'npx tsc -p tsconfig.browser.json && npx tsc -p tsconfig.node.json'
    );

    types.on('exit', () => console.log(success('\nСборка завершена')));
  }
}

if (isDirectRun) {
  build().catch(console.error);
}

function success(str) {
  return `\x1b[32m${str}\x1b[0m`;
}
function error(str) {
  return `\x1b[31m${str}\x1b[0m`;
}
function warn(str) {
  return `\x1b[33m${str}\x1b[0m`;
}

// Для сборки файлов, для тестов
export async function buildFileForTest(filePath) {
  const result = await esbuild.build({
    ...common,
    entryPoints: [filePath],
    write: false,
    minify: false,
    drop: undefined,
    format: 'cjs',
    platform: 'node',
    target: 'node18',
    define: nodeDefine,
    logLevel: 'silent',
    packages: 'external',
  });
  return result.outputFiles[0].text;
}
