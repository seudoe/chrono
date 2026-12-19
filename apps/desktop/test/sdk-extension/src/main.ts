/** The bundle's entry: this wrapper is what the CLI will generate. */
import { runExtension } from '@synqroy/sdk/runtime';
import * as extension from './extension.js';

runExtension(extension);
