import { execSync } from 'node:child_process';
import fs from 'node:fs';

const bump = process.argv[2] || 'prerelease'; // prerelease | prepatch | preminor | premajor | patch | minor | major
const msg = process.argv[3] || 'chore: release';

const run = (cmd) => execSync(cmd, { stdio: 'inherit' });

const status = execSync('git status --porcelain', { encoding: 'utf8' }).trim();
if (status) {
  console.error(
    '❌ Есть незакоммиченные изменения. Закоммитьте или откатите их перед релизом.'
  );
  process.exit(1);
}

run('npm run test');
run('npm run prod');

run('git add -A');

run(`npm version ${bump} --preid=beta --no-git-tag-version`);

const pkg = JSON.parse(fs.readFileSync('./package.json', 'utf8'));

run('git add -A');
run(
  `git commit -m "Release: v${pkg.version} \\"Отчёт о выполненных тестах и замеры. ${msg.replace(/"/g, '\\"')}\\""`
);

const versionTag = `v${pkg.version}`;
run(`git tag -a ${versionTag} -m "Release ${versionTag}"`);

run('git push --follow-tags');

const tag = pkg.version.includes('-beta') ? '--tag beta' : '';
run(`npm publish --access public ${tag}`.trim());
