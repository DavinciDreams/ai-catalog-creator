const { spawn } = require('node:child_process');
const electron = require('electron');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const args = process.argv.slice(2);
const rendererUrlFlag = args.indexOf('--renderer-url');
if (rendererUrlFlag !== -1) {
  const rendererUrl = args[rendererUrlFlag + 1];
  if (!rendererUrl) {
    console.error('Missing value for --renderer-url');
    process.exit(1);
  }
  env.ELECTRON_RENDERER_URL = rendererUrl;
  args.splice(rendererUrlFlag, 2);
} else {
  delete env.ELECTRON_RENDERER_URL;
}

const child = spawn(electron, args, {
  env,
  stdio: 'inherit',
  windowsHide: false,
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
