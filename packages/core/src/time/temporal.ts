/**
 * The single import site of the Temporal polyfill (prompt 01 §4). Switching to native Temporal
 * is a change to this file only. Everything else in core imports `Temporal` from here.
 */
export { Temporal } from 'temporal-polyfill';
