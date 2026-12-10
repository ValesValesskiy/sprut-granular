import { runTestSuite } from 'sprut-check';

import { buildFileForTest } from './build.js';

await runTestSuite({
  rootDir: './src', // найдёт все *.test.ts (или передай files: ['./src/state.test.ts'])
  buildFile: buildFileForTest,
  isSync: true,
  saveHtmlResultTo: './test-result.html',
  //viewerTemplatePath: '../sprut-check-view/_testViewer2.html',
  onComplete: (reports) => {
    let isError = false;

    for (const r of reports) {
      console.log(
        `${r.result ? '✅' : '❌'} [${r.testIndex}] (${r.fileName}) ${r.testName} (${(r.finishTime ?? 0) - r.startTime}ms)`
      );

      if (!r.result) {
        isError = true;
      }
    }

    if (isError) {
      //rocess.exit(1);
    }
  },
});
