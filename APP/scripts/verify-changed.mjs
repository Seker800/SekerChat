import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
const files = [
  ...git('diff', '--name-only', '--no-renames', '-z', process.argv[2] ?? 'HEAD', '--', '..'),
  ...git('ls-files', '-z', '--others', '--exclude-standard', '--full-name', '--', '..'),
];
const onlyAndroid = files.length && files.every((name) => name.startsWith('APP/android/'));
const onlyWeb = files.length && files.every((name) => name.startsWith('APP/apps/frontend-react/'));
const onlyBackend = files.length && files.every((name) => name.startsWith('APP/apps/backend/src/'));
const run = (...args) => execFileSync('npm', ['run', ...args], { cwd: root, stdio: 'inherit' });

run('verify:quick');
if (onlyBackend || onlyWeb) {
  const workspace = onlyWeb ? '@sekerchat/frontend-react' : '@sekerchat/backend';
  run('typecheck', '--workspace', workspace);
  run('test', '--workspace', workspace);
} else {
  // A shared contract, configuration change or clean checkout needs coverage across clients.
  if (!onlyAndroid) {
    run('typecheck');
    run('test:unit');
  }
  run('verify:android');
}
