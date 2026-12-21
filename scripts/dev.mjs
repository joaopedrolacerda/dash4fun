import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const runBack = args.has('--back') || !args.has('--front');
const runFront = args.has('--front') || !args.has('--back');

function resolveCargo() {
  const homeCargo = join(homedir(), '.cargo', 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo');
  if (existsSync(homeCargo)) return homeCargo;
  return 'cargo';
}

const RESET = '\x1b[0m';
const colors = {
  back: '\x1b[36m', // cyan
  front: '\x1b[35m', // magenta
};

const children = [];
let shuttingDown = false;

function prefixStream(stream, tag, color, target) {
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      target.write(`${color}[${tag}]${RESET} ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      target.write(`${color}[${tag}]${RESET} ${buffer}\n`);
    }
  });
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (child && !child.killed) {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
  }
  setTimeout(() => {
    for (const child of children) {
      if (child && !child.killed) {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }
    process.exit(code);
  }, 1500).unref();
}

function startProcess(tag, command, cmdArgs, cwd) {
  const child = spawn(command, cmdArgs, {
    cwd,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
  });
  children.push(child);

  prefixStream(child.stdout, tag, colors[tag], process.stdout);
  prefixStream(child.stderr, tag, colors[tag], process.stderr);

  child.on('error', (err) => {
    process.stderr.write(`${colors[tag]}[${tag}]${RESET} Falha ao iniciar: ${err.message}\n`);
    shutdown(1);
  });

  child.on('exit', (code, signal) => {
    if (!shuttingDown) {
      process.stderr.write(
        `${colors[tag]}[${tag}]${RESET} Encerrado (code=${code ?? 'null'}, signal=${signal ?? 'none'}).\n`,
      );
      shutdown(code ?? 1);
    }
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

if (runBack) {
  console.log(`${colors.back}[back]${RESET} Iniciando API Rust em http://127.0.0.1:8080 ...`);
  startProcess('back', resolveCargo(), ['run', '-p', 'chart-api'], join(rootDir, 'backend'));
}

if (runFront) {
  console.log(`${colors.front}[front]${RESET} Iniciando Vite em http://localhost:5173 ...`);
  startProcess('front', 'npm', ['run', 'dev'], join(rootDir, 'frontend'));
}
