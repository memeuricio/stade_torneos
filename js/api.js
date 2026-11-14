(function () {
  'use strict';

  var env = window.MT1000_ENV || {};
  var params = new URLSearchParams(window.location.search);
  var override = params.get('api');
  var hostname = window.location.hostname;
  var isLocal =
    window.location.protocol === 'file:' ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]' ||
    /^10\./.test(hostname) ||
    /^192\.168\./.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostname) ||
    /\.local$/i.test(hostname);

  var selected = '';
  if (override && /^https?:\/\//i.test(override)) {
    selected = override;
  } else if (isLocal && env.API_URL_DEV) {
    selected = env.API_URL_DEV;
  } else {
    selected = env.API_URL_PROD || env.API_URL || env.API_URL_DEV || '';
  }

  var baseUrl = String(selected || '').replace(/\/+$/, '');
  var placeholder = /(^|\/\/)api\.example\.com(\/|$)/i.test(baseUrl);

  function abortError() {
    try {
      return new DOMException('Aborted', 'AbortError');
    } catch (error) {
      var fallback = new Error('Aborted');
      fallback.name = 'AbortError';
      return fallback;
    }
  }

  class ApiError extends Error {
    constructor(message, options) {
      super(message);
      this.name = 'ApiError';
      options = options || {};
      this.status = options.status || 0;
      this.code = options.code || 'api';
      this.retryAfterMs = options.retryAfterMs || 0;
      this.url = options.url || '';
    }
  }

  function parseRetryAfter(value) {
    if (!value) return 0;
    var seconds = Number(value);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    var date = Date.parse(value);
    if (Number.isFinite(date)) return Math.max(0, date - Date.now());
    return 0;
  }

  function friendlyHttpDetail(body) {
    if (!body || typeof body !== 'object') return '';
    return String(body.error || body.message || '').trim();
  }

  async function request(path, options) {
    options = options || {};
    var url = baseUrl + path;
    var signal = options.signal;
    var timeoutMs = options.timeout || 20000;

    if (!baseUrl) {
      throw new ApiError('No hay una URL de API configurada.', {
        code: 'config',
        url: url,
      });
    }

    if (placeholder) {
      throw new ApiError(
        'La URL de producción todavía es un placeholder. Configura API_URL_PROD en .env.',
        { code: 'config', url: url }
      );
    }

    if (signal && signal.aborted) throw abortError();

    var controller = new AbortController();
    var timedOut = false;
    var timer = setTimeout(function () {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    function onAbort() {
      controller.abort();
    }

    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    try {
      var response;
      try {
        response = await fetch(url, {
          method: 'GET',
          mode: 'cors',
          credentials: 'omit',
          cache: 'no-cache',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
      } catch (error) {
        if (timedOut) {
          throw new ApiError('La API tardó demasiado en responder.', {
            code: 'timeout',
            url: url,
          });
        }
        if (signal && signal.aborted) throw abortError();
        throw new ApiError('No se pudo conectar con la API pública.', {
          code: 'network',
          url: url,
        });
      }

      if (response.status === 429) {
        var retryAfterMs = parseRetryAfter(response.headers.get('Retry-After'));
        throw new ApiError('Se alcanzó el límite de solicitudes. Reintentaremos en unos segundos.', {
          status: 429,
          code: 'rate-limit',
          retryAfterMs: retryAfterMs || 15000,
          url: url,
        });
      }

      if (!response.ok) {
        var detail = '';
        try {
          detail = friendlyHttpDetail(await response.json());
        } catch (error) {
          detail = '';
        }
        if (timedOut) {
          throw new ApiError('La API tardó demasiado en responder.', {
            code: 'timeout',
            url: url,
          });
        }
        if (signal && signal.aborted) throw abortError();
        throw new ApiError(detail || 'La API respondió con un error (' + response.status + ').', {
          status: response.status,
          code: 'http',
          url: url,
        });
      }

      try {
        return await response.json();
      } catch (error) {
        if (timedOut) {
          throw new ApiError('La API tardó demasiado en responder.', {
            code: 'timeout',
            url: url,
          });
        }
        if (signal && signal.aborted) throw abortError();
        throw new ApiError('La API respondió con un formato inválido.', {
          code: 'parse',
          url: url,
        });
      }
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  async function getArray(path, signal) {
    var data = await request(path, { signal: signal });
    if (!Array.isArray(data)) {
      throw new ApiError('La API respondió con una estructura inesperada.', {
        code: 'parse',
        url: baseUrl + path,
      });
    }
    return data;
  }

  var api = {
    get baseUrl() {
      return baseUrl;
    },
    get isLocal() {
      return isLocal;
    },
    get isPlaceholder() {
      return placeholder;
    },
    getPartidos: function (signal) {
      return getArray('/partidos', signal);
    },
    getResultados: function (signal) {
      return getArray('/partidos/resultados', signal);
    },
    getProximos: function (signal) {
      return getArray('/partidos/proximos', signal);
    },
    getPendientes: function (signal) {
      return getArray('/partidos/pendientes', signal);
    },
    getLlaves: function (signal) {
      return getArray('/partidos/llaves', signal);
    },
    request: request,
  };

  Object.defineProperty(api, 'ApiError', { value: ApiError });

  window.MT1000Api = api;

  if (isLocal) {
    console.info('[MT1000] API pública:', baseUrl || '(sin configurar)');
  }
})();
