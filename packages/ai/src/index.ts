/**
 * @chrono/ai: provider interface and normalised types. Adapters live in the backend.
 */

/** Package identifier, used by smoke tests and diagnostics. */
export const PACKAGE_NAME = '@chrono/ai';

export {
  ChatMessageSchema,
  ProviderError,
  ToolCallSchema,
  ToolDefSchema,
  type AiProvider,
  type ChatEvent,
  type ChatMessage,
  type ChatRequest,
  type ProviderErrorKind,
  type ToolCall,
  type ToolDef,
} from './types.js';
