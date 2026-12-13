/* tslint:disable */
/* eslint-disable */

export function analyze_page_wasm(url: string, final_url: string, status: number, ttfb_ms: number, size_bytes: number, html: string, base_host: string, x_robots_tag: string, redirect_chain_json: string, click_depth: number): string;

export function compile_report_wasm(input_json: string): string;

export function export_csv_wasm(report_json: string): string;

export function export_markdown_wasm(report_json: string): string;

export function export_pdf_wasm(report_json: string): Uint8Array;

export function parse_sitemap_wasm(xml: string): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly analyze_page_wasm: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number, p: number) => [number, number];
    readonly compile_report_wasm: (a: number, b: number) => [number, number];
    readonly export_csv_wasm: (a: number, b: number) => [number, number];
    readonly export_markdown_wasm: (a: number, b: number) => [number, number];
    readonly export_pdf_wasm: (a: number, b: number) => [number, number];
    readonly parse_sitemap_wasm: (a: number, b: number) => [number, number];
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
