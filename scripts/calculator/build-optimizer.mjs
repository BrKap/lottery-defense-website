import { execFileSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
const cwd = 'rust/sp-optimizer';
execFileSync('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown'], { cwd, stdio:'inherit' });
copyFileSync(cwd + '/target/wasm32-unknown-unknown/release/sp_optimizer.wasm', 'src/core/calculator/spOptimizer.wasm');
