/**
 * create-kalends-extension: `npm create kalends-extension`.
 */
export { main as createExtension } from './main.js';
export { checkName, linkRepository, ScaffoldError, scaffold } from './scaffold.js';
export {
  projectFiles,
  TEMPLATES,
  type Language,
  type Project,
  type Template,
} from './templates.js';

/** Package identifier, used by smoke tests and diagnostics. */
export const PACKAGE_NAME = 'create-kalends-extension';
