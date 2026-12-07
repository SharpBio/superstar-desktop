/* Backend API client.  Real mode talks to the local FastAPI sidecar; demo
   mode is implemented in js/demo.js and exposed through the same surface. */
(function () {
  window.SS = window.SS || {};

  class ApiError extends Error {
    constructor(message, status, payload) {
      super(message);
      this.name = "ApiError";
      this.status = status || 0;
      this.payload = payload || null;
    }
  }

  const api = {
    info: null,

    configure(info) {
      this.info = info;
      return this;
    },

    get baseUrl() {
      return (this.info && this.info.backendUrl) || "";
    },

    headers() {
      return {
        "Content-Type": "application/json",
        "X-App-Token": (this.info && this.info.token) || "",
      };
    },

    async request(path, options = {}) {
      if (!this.baseUrl) throw new ApiError("本地服务尚未就绪", 0);
      const method = options.method || "GET";
      const timeout = options.timeout || 45000;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      let response;
      try {
        response = await fetch(this.baseUrl + path, {
          method,
          headers: this.headers(),
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
          signal: controller.signal,
        });
      } catch (error) {
        clearTimeout(timer);
        if (error.name === "AbortError") {
          throw new ApiError("请求超时，请检查网络后重试", 0);
        }
        throw new ApiError("无法连接本地服务：" + error.message, 0);
      }
      clearTimeout(timer);
      const text = await response.text();
      let payload = null;
      try {
        payload = text ? JSON.parse(text) : null;
      } catch (_) {
        payload = { detail: text };
      }
      if (!response.ok) {
        const detail = (payload && (payload.detail || payload.message)) || `请求失败（${response.status}）`;
        throw new ApiError(detail, response.status, payload);
      }
      return payload;
    },

    get(path, options) {
      return this.request(path, { ...(options || {}), method: "GET" });
    },
    post(path, body, options) {
      return this.request(path, { ...(options || {}), method: "POST", body: body || {} });
    },
    put(path, body, options) {
      return this.request(path, { ...(options || {}), method: "PUT", body: body || {} });
    },
    del(path, options) {
      return this.request(path, { ...(options || {}), method: "DELETE" });
    },

    getInfo() {
      return this.info;
    },
  };

  window.SSApi = api;
  window.SSApiError = ApiError;
})();