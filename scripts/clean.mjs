// Empties dist/ before a build, so that the package never ships a compiled file whose
// source is gone.
import { rmSync } from 'node:fs';
rmSync(new URL('../dist/', import.meta.url), { recursive: true, force: true });
