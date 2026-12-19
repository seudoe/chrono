/**
 * @synqroy/api-client: the typed calls to the Synqroy server. The only way an app reaches it.
 */

/** Package identifier, used by smoke tests and diagnostics. */
export const PACKAGE_NAME = '@synqroy/api-client';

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
  type MarketDetail,
  type MarketListing,
  type MarketUpdate,
  type Tokens,
} from './client.js';
