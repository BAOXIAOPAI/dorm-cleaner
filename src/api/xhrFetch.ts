// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 基于 XMLHttpRequest 的 fetch 兼容实现
// ==============================================================================
//
// 背景：RN 0.76 的全局 fetch 与 XMLHttpRequest 走不同的原生代码路径。
// 在部分 Android 设备上 fetch 会出现请求挂起后超时（Network request failed），
// 而同一 URL 在浏览器中可正常访问。本模块提供一个可注入的 fetch 实现，
// 底层使用 XMLHttpRequest，用于绕开 fetch 路径上的问题。
//
// 设计约束：
//   - 只做 fetch 的最小子集：method / headers / body / signal / text / json
//   - 不记录 URL、令牌或响应正文；错误只暴露阶段标记
//   - 超时可控，默认 15 秒（与 diagnostics.ts 的 15s 对齐）
//   - 可被完全关闭，回退到全局 fetch

export interface XhrFetchOptions {
  timeoutMs?: number;
}

/** 失败阶段，仅用于诊断分类，不包含任何请求内容。 */
export type XhrFetchStage = 'OPEN' | 'SEND' | 'TIMEOUT' | 'ABORT' | 'NETWORK' | 'PARSE';

export class XhrFetchError extends Error {
  readonly stage: XhrFetchStage;
  readonly status: number;
  constructor(message: string, stage: XhrFetchStage, status = 0) {
    super(message);
    this.name = 'XhrFetchError';
    this.stage = stage;
    this.status = status;
  }
}

/** 允许的请求头输入形式，避免依赖 DOM 的 HeadersInit 类型。 */
type HeaderInput = Record<string, string> | Iterable<[string, string]> | undefined | null;

/** 最小 Headers 兼容层：只实现 supabase-js 会用到的读取方式。 */
class SimpleHeaders {
  private readonly store = new Map<string, string>();
  constructor(init?: HeaderInput) {
    if (!init) return;
    if (typeof (init as Iterable<[string, string]>)[Symbol.iterator] === 'function') {
      for (const [key, value] of init as Iterable<[string, string]>) this.append(key, value);
      return;
    }
    for (const [key, value] of Object.entries(init as Record<string, string>)) {
      if (typeof value === 'string') this.append(key, value);
    }
  }
  append(key: string, value: string) {
    const name = key.toLowerCase();
    const previous = this.store.get(name);
    this.store.set(name, previous ? `${previous}, ${value}` : value);
  }
  get(key: string): string | null {
    return this.store.get(key.toLowerCase()) ?? null;
  }
  has(key: string): boolean {
    return this.store.has(key.toLowerCase());
  }
  forEach(callback: (value: string, key: string) => void) {
    this.store.forEach((value, key) => callback(value, key));
  }
}

/** 最小 Response 兼容层，避免依赖全局 Response（RN 环境下行为不一致）。 */
class SimpleResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly statusText: string;
  readonly headers: SimpleHeaders;
  readonly url: string;
  private readonly rawText: string;
  constructor(rawText: string, status: number, statusText: string, headers: SimpleHeaders, url: string) {
    this.rawText = rawText;
    this.status = status;
    this.statusText = statusText;
    this.headers = headers;
    this.url = url;
    this.ok = status >= 200 && status < 300;
  }
  async text(): Promise<string> {
    return this.rawText;
  }
  async json(): Promise<unknown> {
    try {
      return JSON.parse(this.rawText);
    } catch {
      throw new XhrFetchError('响应不是合法 JSON', 'PARSE', this.status);
    }
  }
}

/** 请求输入：URL 字符串或带 url 字段的请求对象。 */
type FetchInput = string | { url: string };

/** 与 fetch init 对齐的最小子集，避免依赖 DOM 的 RequestInit 类型。 */
export interface FetchInit {
  method?: string;
  headers?: HeaderInput;
  body?: unknown;
  signal?: AbortSignal | null;
}

type AnyResponse = Response | SimpleResponse;

const toUrl = (input: FetchInput): string => {
  if (typeof input === 'string') return input;
  if (typeof input === 'object' && input !== null && 'url' in input) return String((input as { url: unknown }).url);
  return String(input);
};

/**
 * 创建基于 XMLHttpRequest 的 fetch 实现。
 * 若运行环境没有 XMLHttpRequest，返回 null，调用方应回退到全局 fetch。
 */
export function createXhrFetch(options: XhrFetchOptions = {}): ((input: FetchInput, init?: FetchInit) => Promise<AnyResponse>) | null {
  const timeoutMs = options.timeoutMs && options.timeoutMs > 0 ? options.timeoutMs : 15000;
  if (typeof XMLHttpRequest === 'undefined') return null;

  return (input: FetchInput, init?: FetchInit): Promise<AnyResponse> => {
    return new Promise<AnyResponse>((resolve, reject) => {
      const url = toUrl(input);
      let xhr: XMLHttpRequest;
      try {
        xhr = new XMLHttpRequest();
      } catch {
        reject(new XhrFetchError('无法创建请求', 'OPEN'));
        return;
      }

      let settled = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        fn();
      };

      try {
        xhr.open(init?.method || 'GET', url, true);
      } catch {
        finish(() => reject(new XhrFetchError('请求未能建立', 'OPEN')));
        return;
      }

      xhr.timeout = timeoutMs;

      // 设置请求头。RN 的 XHR 会忽略不允许的头部，这里不额外过滤。
      const headers = new SimpleHeaders(init?.headers);
      headers.forEach((value, key) => {
        try {
          xhr.setRequestHeader(key, value);
        } catch {
          /* 单个头部失败不应中断请求 */
        }
      });

      xhr.onload = () => {
        finish(() => {
          const responseHeaders = new SimpleHeaders();
          const rawHeaders = xhr.getAllResponseHeaders() || '';
          for (const line of rawHeaders.split(/\r?\n/)) {
            const index = line.indexOf(':');
            if (index > 0) responseHeaders.append(line.slice(0, index).trim(), line.slice(index + 1).trim());
          }
          resolve(new SimpleResponse(
            typeof xhr.responseText === 'string' ? xhr.responseText : '',
            xhr.status,
            xhr.statusText || '',
            responseHeaders,
            url,
          ));
        });
      };

      xhr.onerror = () => finish(() => reject(new XhrFetchError('Network request failed', 'NETWORK')));
      xhr.ontimeout = () => finish(() => reject(new XhrFetchError('请求超时', 'TIMEOUT')));
      xhr.onabort = () => finish(() => reject(new XhrFetchError('请求已取消', 'ABORT')));

      // 支持 AbortSignal。
      const signal = init?.signal;
      const onAbort = () => {
        try {
          xhr.abort();
        } catch {
          /* 已结束的请求再 abort 会抛错，忽略 */
        }
        finish(() => reject(new XhrFetchError('请求已取消', 'ABORT')));
      };
      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort);
      }

      try {
        xhr.send((init?.body as string | null | undefined) ?? null);
      } catch {
        finish(() => reject(new XhrFetchError('请求未能发送', 'SEND')));
      }
    });
  };
}

/** 诊断分类：把 XhrFetchError 的阶段映射到既有白名单错误码。 */
export function xhrFetchErrorCode(error: unknown): 'NETWORK' | 'TIMEOUT' | 'ABORTED' | 'UNKNOWN' {
  const stage = (error as { stage?: unknown } | null)?.stage;
  if (stage === 'NETWORK' || stage === 'OPEN' || stage === 'SEND') return 'NETWORK';
  if (stage === 'TIMEOUT') return 'TIMEOUT';
  if (stage === 'ABORT') return 'ABORTED';
  return 'UNKNOWN';
}
