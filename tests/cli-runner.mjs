// Unpackaged isolated-store injection for offline tests only.
import { main } from '../dist/cli.js';
import { StateStore } from '../dist/state.js';
process.exitCode = await main(['node', 'ra', ...process.argv.slice(3)], new StateStore(process.argv[2]));
