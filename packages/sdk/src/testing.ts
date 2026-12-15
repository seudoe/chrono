/**
 * The pieces of the worker runtime that `@kalends/test` needs to build a context without a worker.
 * Not part of the extension API.
 */
export { createApi, createEvents, type Events, type Handlers } from './api.js';
export { createRpc, ENVELOPE, type Rpc } from './rpc.js';
