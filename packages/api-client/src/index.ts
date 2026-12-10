/**
 * @chrono/api-client: the typed calls to the Chrono server. The only way an app reaches it.
 */

/** Package identifier, used by smoke tests and diagnostics. */
export const PACKAGE_NAME = '@chrono/api-client';

export {
  ApiError,
  type AiChatBody,
  type AiEvent,
  type AiInfo,
  createApiClient,
  type AccountInfo,
  type AiAnswer,
  type ApiClient,
  type ClientOptions,
  type Device,
  type Tokens,
} from './client.js';
