/* Application controller: boot, routing, event delegation, live polling. */
(function () {
  window.SS = window.SS || {};
  const SS = window.SS;
  const SSApi = window.SSApi;
  const e = SS.esc;

  const FALLBACK_PROVIDERS = [
    { id: "AI", name: "AI 大模型", desc: "OpenAI 兼容接口，适合理解型题目" },
    { id: "SiliconFlow", name: "硅基流动", desc: "国内直连，模型便宜" },
    { id: "TikuYanxi", name: "言溪题库", desc: "免费题库，注册获取 Token" },
    { id: "TikuGo", name: "GO 题库", desc: "免费题库，可申请免限流 Token" },
    { id: "TikuLike", name: "LIKE 知识库", desc: "付费题库，支持图片题" },
    { id: "TikuAdapter", name: "TikuAdapter", desc: "自建题库服务" },
  ];
  const FALLBACK_NOTIFICATIONS = [
    { id: "ServerChan", name: "Server 酱", desc: "微信推送" },
    { id: "Qmsg", name: "Qmsg 酱", desc: "QQ 推送" },
    { id: "Bark", name: "Bark", desc: "iOS 推送" },
    { id: "Telegram", name: "Telegram", desc: "Bot 推送" },
  ];
  const DEFAULT_SETTINGS = {
    version: 1,
    account: { lastUsername: "" },
    learning: {
      speed: 2.0, jobs: 2, notopenAction: "retry", redoFinished: false,
      noCache: false, autoSign: true, maxTries: 5, taskConcurrency: 3,
    },
    tiku: {
      provider: "", check_llm_connection: "true", submit: "false", cover_rate: 0.9,
      delay: 1.0, use_cache: "true", true_list: "正确,对,√,是",
      false_list: "错误,错,×,否,不对,不正确", tokens: "", go_authorization: "", url: "",
      endpoint: "", key: "", model: "", min_interval_seconds: 3, http_proxy: "",
      siliconflow_key: "", siliconflow_model: "deepseek-ai/DeepSeek-V3",
      siliconflow_endpoint: "https://api.siliconflow.cn/v1/chat/completions",
      likeapi_search: "false", likeapi_vision: "true", likeapi_model: "glm-4.5-air",
      likeapi_retry: "true", likeapi_retry_times: 3, go_min_interval: 1.0,
      go_retry_times: 3, go_retry_backoff: 1.2,
    },
    notification: { provider: "", url: "", tg_chat_id: "" },
  };

  function emptyRun() {
    return {
      id: null, available: false, running: false, stopping: false, startedAt: null,
      finishedAt: null, elapsed: 0, settings: {}, courses: [], activeTasks: [],
      signins: [], errors: [], currentCourse: null,
      stats: {
        progress: 0, totalCourses: 0, completedCourses: 0, failedCourses: 0,
        totalChapters: 0, completedChapters: 0, failedChapters: 0,
        totalTasks: 0, completedTasks: 0, failedTasks: 0, runningTasks: 0, speed: 2,
      },
    };
  }

  const S = {
    booted: false,
    demo: false,
    info: null,
    version: "2.0.0",
    backendError: "",
    auth: { loggedIn: false, user: {}, tiku: { enabled: false, name: "", provider: "" } },
    user: {},
    courses: [],
    settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
    meta: { providers: FALLBACK_PROVIDERS, notifications: FALLBACK_NOTIFICATIONS },
    run: emptyRun(),
    logs: [],
    logSeq: 0,
    logLevel: "DEBUG",
    logSearch: "",
    logPaused: false,
    view: "login",
    loginTab: "password",
    savedUsername: "",
    savedPassword: "",
    savedCookie: "",
    selectedCourseIds: [],
    courseQuery: "",
    courseFilter: "all",
    cache: null,
    deps: null,
    chapterCache: {},
    starting: false,
    loginSubmitting: false,
    pollTimer: null,
  };

  const appRoot = () => document.getElementById("app-root");

  /* ------------------------------------------------------------------ */
  /* Boot                                                               */
  /* ------------------------------------------------------------------ */
  function setBootSub(text) {
    const el = document.getElementById("boot-sub");
    if (el) el.textContent = text;
  }

  function showBootError(message, canRetry = true) {
    setBootSub("本地学习引擎未能启动");
    const error = document.getElementById("boot-error");
    const retry = document.getElementById("boot-retry");
    const bar = document.getElementById("boot-bar");
    if (error) {
      error.textContent = message || "未知错误";
      error.classList.remove("hidden");
    }
    if (bar) bar.classList.add("hidden");
    if (retry) {
      retry.classList.remove("hidden");
      retry.onclick = retryBoot;
    }
    if (!canRetry && retry) retry.classList.add("hidden");
  }

  function hideBoot() {
    const boot = document.getElementById("boot");
    if (!boot) return;
    boot.classList.add("is-gone");
    setTimeout(() => boot.remove(), 520);
  }

  async function retryBoot() {
    const retry = document.getElementById("boot-retry");
    const error = document.getElementById("boot-error");
    if (retry) retry.disabled = true;
    if (error) error.classList.add("hidden");
    setBootSub("正在重启本地学习引擎…");
    const bar = document.getElementById("boot-bar");
    if (bar) bar.classList.remove("hidden");
    try {
      if (window.superstar) {
        const result = await window.superstar.restartBackend();
        if (!result.ok) throw new Error(result.error || "启动失败");
        S.info = { ...(S.info || {}), backendUrl: result.backendUrl, token: result.token, health: result.health };
        SSApi.configure(S.info);
        await loadRemoteState();
        hideBoot();
        S.backendError = "";
        S.booted = true;
        render();
        startPolling();
        SS.toast({ type: "success", title: "服务已恢复", message: "本地学习引擎重新连接成功" });
      } else {
        location.reload();
      }
    } catch (err) {
      showBootError(err.message || String(err));
      SS.toast({ type: "error", title: "启动失败", message: err.message || String(err) });
    } finally {
      if (retry) retry.disabled = false;
    }
  }

  function parseRoute() {
    const params = new URLSearchParams(location.search);
    const hash = location.hash.replace(/^#\/?/, "");
    const view = hash || params.get("route") || "dashboard";
    return SS.views.NAV.some((item) => item.id === view) ? view : "dashboard";
  }

  function setView(view, updateHash = true) {
    if (!SS.views.NAV.some((item) => item.id === view)) view = "dashboard";
    S.view = view;
    if (updateHash) {
      const target = "#/" + view;
      if (location.hash !== target) history.replaceState(null, "", target);
    }
    render({ scrollTop: 0 });
    if (view === "logs") reloadLogs();
    if (view === "tiku" || view === "settings") refreshSettingsAux();
  }

  async function boot() {
    const params = new URLSearchParams(location.search);
    if (params.get("still") === "1") document.body.classList.add("no-anim");
    S.demo = params.get("demo") === "1" || !window.superstar;
    setBootSub(S.demo ? "正在准备演示模式…" : "正在连接本地学习引擎…");

    if (S.demo) {
      await bootDemo(params);
      return;
    }

    try {
      const info = await window.superstar.getInfo();
      if (!info || info.error) throw new Error((info && info.error) || "无法获取本地服务信息");
      S.info = info;
      S.version = info.version || "2.0.0";
      SSApi.configure(info);
      await loadRemoteState();
      const saved = await window.superstar.getCredentials();
      if (saved && saved.credentials) {
        S.savedUsername = saved.credentials.username || "";
        S.savedPassword = saved.credentials.password || "";
      }
      S.view = S.auth.loggedIn ? (parseRoute() || "dashboard") : "login";
      if (!S.auth.loggedIn && S.view !== "login") S.view = "login";
      finishBoot();
    } catch (error) {
      showBootError(error.message || String(error));
    }
  }

  async function bootDemo(params) {
    S.demo = true;
    S.info = { backendUrl: "demo", token: "demo", version: "2.0.0", dataDir: "演示模式", health: { python: "3.11.9", platform: "demo" } };
    S.version = "2.0.0";
    S.meta = SS.demoApi.meta;
    S.settings = JSON.parse(JSON.stringify(SS.demoState.settings));
    const route = params.get("route") || parseRoute();
    const auto = params.get("auto") === "1" || (route && route !== "login");
    if (auto) {
      SS.demoApi.autoLogin();
      S.auth = {
        loggedIn: true,
        user: SS.demoState.user,
        tiku: { enabled: true, name: "AI 大模型答题", provider: S.settings.tiku.provider },
      };
      S.user = SS.demoState.user;
      S.courses = SS.demoState.courses;
      S.selectedCourseIds = defaultSelection(S.courses);
      S.view = route && route !== "login" ? route : "dashboard";
      try {
        await loadDemoAux();
        if (params.get("run") === "1") {
          const started = await SS.demoApi.post("/api/study/start", { courseIds: S.selectedCourseIds });
          S.run = started.run;
          S.view = "run";
        }
      } catch (_) {
        /* demo is best-effort */
      }
    } else {
      S.view = "login";
    }
    finishBoot();
  }

  async function loadDemoAux() {
    try {
      const logRes = await SS.demoApi.get("/api/logs?after=0&limit=500&level=DEBUG");
      S.logs = logRes.entries || [];
      S.logSeq = logRes.lastSeq || 0;
    } catch (_) {}
    try {
      S.cache = await SS.demoApi.get("/api/cache");
    } catch (_) {}
    try {
      S.deps = await SS.demoApi.get("/api/deps");
    } catch (_) {}
  }

  function finishBoot() {
    S.booted = true;
    hideBoot();
    render();
    startPolling();
  }

  async function loadRemoteState() {
    const api = SSApi;
    const [authRes, settingsRes, metaRes, coursesRes, cacheRes, depsRes, runRes] = await Promise.all([
      api.get("/api/auth/state"),
      api.get("/api/settings").catch(() => null),
      api.get("/api/meta").catch(() => null),
      api.get("/api/courses").catch(() => null),
      api.get("/api/cache").catch(() => null),
      api.get("/api/deps").catch(() => null),
      api.get("/api/study/state").catch(() => null),
    ]);
    S.auth = authRes || { loggedIn: false, user: {}, tiku: { enabled: false } };
    S.user = S.auth.user || {};
    if (settingsRes && settingsRes.settings) S.settings = mergeSettings(settingsRes.settings);
    if (metaRes) {
      S.meta = {
        ...metaRes,
        providers: metaRes.providers && metaRes.providers.length ? metaRes.providers : FALLBACK_PROVIDERS,
        notifications: metaRes.notifications && metaRes.notifications.length ? metaRes.notifications : FALLBACK_NOTIFICATIONS,
      };
    }
    if (coursesRes && coursesRes.courses) S.courses = coursesRes.courses;
    if (runRes && runRes.available) S.run = runRes;
    S.cache = cacheRes;
    S.deps = depsRes;
    if (S.auth.loggedIn) {
      S.selectedCourseIds = S.selectedCourseIds.length
        ? S.selectedCourseIds.filter((id) => S.courses.some((c) => c.courseId === id))
        : defaultSelection(S.courses);
      S.settings.account = S.settings.account || {};
      S.settings.account.lastUsername = S.auth.user && S.auth.user.username ? S.auth.user.username : S.settings.account.lastUsername;
      try {
        const logRes = await api.get("/api/logs?after=0&limit=500&level=DEBUG");
        S.logs = logRes.entries || [];
        S.logSeq = logRes.lastSeq || 0;
      } catch (_) {}
    } else {
      S.courses = [];
    }
  }

  function mergeSettings(raw) {
    const merged = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    if (!raw) return merged;
    Object.keys(raw).forEach((key) => {
      if (raw[key] && typeof raw[key] === "object" && !Array.isArray(raw[key])) merged[key] = { ...(merged[key] || {}), ...raw[key] };
      else merged[key] = raw[key];
    });
    return merged;
  }

  function defaultSelection(courses) {
    const incomplete = courses.filter((c) => Number(c.progress || 0) < 100);
    if (incomplete.length) return incomplete.map((c) => c.courseId);
    return courses.slice(0, 3).map((c) => c.courseId);
  }

  function refreshSettingsAux() {
    const api = SSApi;
    if (S.demo) {
      S.cache = SS.demoState ? { exists: true, count: 128, size: 48213, path: "演示模式/cache.json" } : S.cache;
      return;
    }
    api.get("/api/cache").then((res) => { S.cache = res; }).catch(() => {});
    api.get("/api/deps").then((res) => { S.deps = res; }).catch(() => {});
  }

  /* ------------------------------------------------------------------ */
  /* Render                                                             */
  /* ------------------------------------------------------------------ */
  function render(options = {}) {
    if (!S.booted) return;
    const scrollTop = options.scrollTop !== undefined
      ? options.scrollTop
      : (document.getElementById("main-scroll") ? document.getElementById("main-scroll").scrollTop : 0);
    let html;
    try {
      html = SS.views.render(S);
    } catch (error) {
      console.error(error);
      html = `<div class="main"><div class="empty"><div class="empty__title">界面渲染失败</div><div class="empty__sub">${e(error.message)}</div></div></div>`;
    }
    appRoot().innerHTML = html;
    if (S.backendError) injectConnectionBanner();
    const main = document.getElementById("main-scroll");
    if (main) main.scrollTop = options.scrollTop !== undefined ? options.scrollTop : scrollTop;
    if (S.view === "logs") {
      const consoleEl = document.getElementById("log-console");
      if (consoleEl && !S.logPaused) consoleEl.scrollTop = consoleEl.scrollHeight;
    }
    updateChrome();
  }

  function injectConnectionBanner() {
    const page = document.getElementById("page");
    if (!page) return;
    const banner = document.createElement("div");
    banner.className = "connection-banner";
    banner.innerHTML = `${SSIcon("alert-circle", 15)}<div style="flex:1">${e(S.backendError)}</div>
      <button class="btn btn--xs btn--danger" data-action="retry-backend">重新连接</button>`;
    page.insertBefore(banner, page.firstChild);
  }

  function updateChrome() {
    const dot = document.querySelector(".titlebar__status .status-dot");
    if (!dot) return;
    const running = S.run && S.run.running;
    dot.classList.toggle("is-busy", Boolean(running));
    dot.classList.toggle("is-err", Boolean(S.backendError));
    dot.classList.toggle("is-ok", !running && !S.backendError);
    const text = dot.parentElement;
    if (text) {
      const label = S.backendError ? "服务异常" : running ? "学习中" : "运行正常";
      text.childNodes[text.childNodes.length - 1].textContent = label;
    }
    document.querySelectorAll(".nav-item").forEach((item) => {
      const isRun = item.dataset.view === "run";
      let badge = item.querySelector(".nav-badge");
      if (isRun) {
        if (running && !badge) {
          badge = document.createElement("span");
          badge.className = "nav-badge is-live";
          badge.textContent = "运行中";
          item.appendChild(badge);
        } else if (!running && badge && badge.textContent === "运行中") {
          badge.remove();
        }
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Polling                                                            */
  /* ------------------------------------------------------------------ */
  function startPolling() {
    if (S.pollTimer) clearInterval(S.pollTimer);
    (S.pollTimers || []).forEach((timer) => clearInterval(timer));
    S.pollTimers = [
      setInterval(pollLogs, 1800),
      setInterval(pollRun, 1400),
      setInterval(pollCourses, 6000),
    ];
  }

  async function pollLogs() {
    if (document.hidden || !S.auth.loggedIn && !S.backendError) return;
    if (S.demo && !S.auth.loggedIn) return;
    const api = S.demo ? SS.demoApi : SSApi;
    try {
      const res = await api.get(
        `/api/logs?after=${S.logSeq}&limit=400&level=${encodeURIComponent(S.logLevel)}&search=${encodeURIComponent(S.logSearch)}`
      );
      if (!res) return;
      if ((res.lastSeq || 0) < S.logSeq) {
        // backend restarted
        S.logs = [];
        S.logSeq = 0;
      }
      const entries = res.entries || [];
      S.logSeq = res.lastSeq || S.logSeq;
      if (entries.length) {
        S.logs.push(...entries);
        if (S.logs.length > 3000) S.logs.splice(0, S.logs.length - 3000);
        appendLogs(entries);
      }
    } catch (_) {
      /* transient */
    }
  }

  async function reloadLogs() {
    const api = S.demo ? SS.demoApi : SSApi;
    if (!S.auth.loggedIn && !S.backendError) return;
    try {
      const res = await api.get(
        `/api/logs?after=0&limit=1000&level=${encodeURIComponent(S.logLevel)}&search=${encodeURIComponent(S.logSearch)}`
      );
      S.logs = (res && res.entries) || [];
      S.logSeq = (res && res.lastSeq) || 0;
      renderLogConsole();
      const mini = document.getElementById("run-mini-log");
      if (mini) mini.innerHTML = SS.logHtml(S.logs.slice(-40), "暂无日志");
    } catch (_) {}
  }

  function appendLogs(entries) {
    if (S.view === "logs") {
      const box = document.getElementById("log-console");
      if (!box) return;
      const nearBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 80;
      const empty = box.querySelector(".empty");
      if (empty) empty.remove();
      box.insertAdjacentHTML("beforeend", entries.map(SS.logLine).join(""));
      while (box.children.length > 2000) box.removeChild(box.firstElementChild);
      if (!S.logPaused && nearBottom) box.scrollTop = box.scrollHeight;
    }
    if (S.view === "run") {
      const mini = document.getElementById("run-mini-log");
      if (mini) {
        const nearBottom = mini.scrollTop + mini.clientHeight >= mini.scrollHeight - 40;
        mini.insertAdjacentHTML("beforeend", entries.slice(-20).map(SS.logLine).join(""));
        while (mini.children.length > 80) mini.removeChild(mini.firstElementChild);
        if (!S.logPaused && nearBottom) mini.scrollTop = mini.scrollHeight;
      }
    }
  }

  function renderLogConsole() {
    const box = document.getElementById("log-console");
    if (!box) return;
    box.innerHTML = SS.logHtml(S.logs, "暂无日志，运行任务后会在这里显示");
    if (!S.logPaused) box.scrollTop = box.scrollHeight;
  }

  async function pollRun() {
    if (!S.auth.loggedIn || document.hidden) return;
    if (S.view !== "run" && !(S.run && S.run.running)) return;
    const api = S.demo ? SS.demoApi : SSApi;
    try {
      const run = await api.get("/api/study/state");
      const wasRunning = Boolean(S.run && S.run.running);
      if (!run || typeof run !== "object") return;
      S.run = run;
      if (wasRunning && !run.running && run.available) {
        const ok = (run.stats.failedChapters || 0) === 0;
        SS.toast({
          type: ok ? "success" : "warning",
          title: ok ? "学习任务完成" : "学习任务结束",
          message: `${run.stats.completedChapters}/${run.stats.totalChapters} 章节 · ${run.stats.failedChapters} 个失败`,
        });
        setTimeout(refreshCoursesQuiet, 1500);
      }
      if (S.view === "run") SS.views.updateRun(S);
      if (S.view === "dashboard") SS.views.updateDashboardRun(S);
      updateChrome();
    } catch (_) {}
  }

  let coursesSyncTimer = null;
  async function pollCourses() {
    if (!S.auth.loggedIn || document.hidden) return;
    if (S.view !== "courses" && S.view !== "dashboard") return;
    const api = S.demo ? SS.demoApi : SSApi;
    try {
      const res = await api.get("/api/courses");
      if (!res || !res.courses) return;
      const before = JSON.stringify(S.courses);
      S.courses = res.courses;
      if (JSON.stringify(S.courses) !== before) {
        S.selectedCourseIds = S.selectedCourseIds.filter((id) => S.courses.some((c) => c.courseId === id));
        if (S.view === "courses") updateCourseGrid();
        if (S.view === "dashboard") updateDashboardCourses();
      }
    } catch (_) {}
  }

  async function refreshCoursesQuiet() {
    const api = S.demo ? SS.demoApi : SSApi;
    try {
      const res = await api.get("/api/courses");
      if (res && res.courses) {
        S.courses = res.courses;
        if (S.view === "courses") updateCourseGrid();
      }
    } catch (_) {}
  }

  /* ------------------------------------------------------------------ */
  /* Course UI                                                          */
  /* ------------------------------------------------------------------ */
  function updateCourseGrid() {
    const grid = document.getElementById("course-grid");
    if (!grid) return;
    const list = SS.views.filterCourses(S);
    grid.innerHTML = list.length
      ? `<div class="course-grid">${list.map((c) => SS.views.courseCard(c, S.selectedCourseIds.includes(c.courseId))).join("")}</div>`
      : SS.emptyState("没有匹配的课程", "换个关键词或筛选条件试试。", "search");
    const count = document.getElementById("course-count");
    if (count) count.textContent = `${list.length} 门`;
  }

  function updateDashboardCourses() {
    const grid = document.getElementById("dash-course-grid");
    if (!grid) return;
    const preview = S.courses.slice(0, 4);
    grid.innerHTML = `<div class="course-grid">${preview.map((c) => SS.views.courseCard(c, S.selectedCourseIds.includes(c.courseId), true)).join("")}</div>`;
  }

  function toggleCourse(courseId) {
    const id = String(courseId);
    if (S.selectedCourseIds.includes(id)) S.selectedCourseIds = S.selectedCourseIds.filter((x) => x !== id);
    else S.selectedCourseIds.push(id);
    render({ scrollTop: currentScroll() });
  }

  function currentScroll() {
    const main = document.getElementById("main-scroll");
    return main ? main.scrollTop : 0;
  }

  async function openCourseDetail(courseId) {
    const course = S.courses.find((c) => String(c.courseId) === String(courseId));
    if (!course) return;
    const root = SS.openDrawer({
      title: course.title,
      sub: `课程 ID ${course.courseId} · ${course.teacher || "未知教师"}`,
      body: `<div class="stack"><div class="skeleton" style="height:80px"></div><div class="skeleton" style="height:46px"></div><div class="skeleton" style="height:46px"></div><div class="skeleton" style="height:46px"></div></div>`,
      footer: `<button class="btn" data-close>关闭</button><button class="btn btn--primary" data-action="start-single" data-course-id="${e(course.courseId)}">${SSIcon("play", 14)} 学习本课程</button>`,
    });
    try {
      const data = await (S.demo ? SS.demoApi : SSApi).get(`/api/courses/${encodeURIComponent(course.courseId)}/chapters`);
      if (!root || !root.querySelector(".drawer__body")) return;
      root.querySelector(".drawer__body").innerHTML = SS.views.courseDetailBody(data, course);
      const target = S.courses.find((c) => c.courseId === course.courseId);
      if (target && data.summary) {
        target.chapterTotal = data.summary.total;
        target.chapterFinished = data.summary.finished;
        target.progress = data.summary.total ? Math.round((data.summary.finished / data.summary.total) * 100) : 0;
      }
      S.chapterCache[course.courseId] = data;
      if (S.view === "courses") updateCourseGrid();
    } catch (error) {
      if (root && root.querySelector(".drawer__body")) {
        root.querySelector(".drawer__body").innerHTML = SS.emptyState("读取章节失败", error.message, "alert-circle");
      }
    }
  }

  async function refreshChapterDrawer(courseId) {
    const body = document.querySelector(".drawer__body");
    if (!body) return;
    const course = S.courses.find((c) => String(c.courseId) === String(courseId));
    if (!course) return;
    body.innerHTML = `<div class="stack"><div class="skeleton" style="height:80px"></div><div class="skeleton" style="height:46px"></div><div class="skeleton" style="height:46px"></div></div>`;
    try {
      const data = await (S.demo ? SS.demoApi : SSApi).get(`/api/courses/${encodeURIComponent(courseId)}/chapters?refresh=true`);
      body.innerHTML = SS.views.courseDetailBody(data, course);
      const target = S.courses.find((c) => c.courseId === course.courseId);
      if (target && data.summary) {
        target.chapterTotal = data.summary.total;
        target.chapterFinished = data.summary.finished;
        target.progress = data.summary.total ? Math.round((data.summary.finished / data.summary.total) * 100) : 0;
      }
      updateCourseGrid();
      SS.toast({ type: "success", message: "章节已刷新" });
    } catch (error) {
      body.innerHTML = SS.emptyState("刷新失败", error.message, "alert-circle");
    }
  }

  /* ------------------------------------------------------------------ */
  /* Auth actions                                                       */
  /* ------------------------------------------------------------------ */
  function setLoginError(message) {
    const box = document.getElementById("login-error");
    if (!box) return;
    const text = box.querySelector("span");
    if (message) {
      if (text) text.textContent = message;
      box.classList.add("is-visible");
    } else {
      box.classList.remove("is-visible");
    }
  }

  function setLoginStep(step, done) {
    const steps = document.getElementById("login-steps");
    if (!steps) return;
    steps.classList.add("is-visible");
    steps.querySelectorAll(".login-step").forEach((el) => {
      const n = Number(el.dataset.step);
      el.classList.toggle("is-active", n === step);
      el.classList.toggle("is-done", n < step || done);
    });
  }

  async function submitLogin(event) {
    if (event) event.preventDefault();
    if (S.loginSubmitting) return;
    S.loginSubmitting = true;
    setLoginError("");
    const isCookie = S.loginTab === "cookie";
    let body;
    if (isCookie) {
      const cookie = (document.getElementById("login-cookie") || {}).value || "";
      if (!cookie.trim()) {
        setLoginError("请粘贴学习通 Cookie");
        S.loginSubmitting = false;
        return;
      }
      body = { useCookies: true, cookie: cookie.trim(), username: ((document.getElementById("login-remark") || {}).value || "").trim(), remember: false };
    } else {
      const username = (document.getElementById("login-username") || {}).value || "";
      const password = (document.getElementById("login-password") || {}).value || "";
      const remember = Boolean((document.getElementById("login-remember") || {}).checked);
      if (!username.trim() || !password) {
        setLoginError("请输入手机号和密码");
        S.loginSubmitting = false;
        return;
      }
      body = { username: username.trim(), password, remember };
      S.savedUsername = username.trim();
      S.savedPassword = remember ? password : "";
    }
    const button = document.getElementById("login-submit");
    if (button) button.classList.add("btn--loading");
    setLoginStep(1);
    setTimeout(() => setLoginStep(2), 700);
    setTimeout(() => setLoginStep(3), 1600);
    try {
      const api = S.demo ? SS.demoApi : SSApi;
      const res = await api.post("/api/auth/login", body, { timeout: 120000 });
      setLoginStep(4, true);
      S.auth = {
        loggedIn: true,
        user: res.user || { username: body.username || "学习通账号" },
        tiku: res.tiku || { enabled: false, name: "", provider: "" },
      };
      S.user = S.auth.user;
      S.courses = res.courses || [];
      S.selectedCourseIds = defaultSelection(S.courses);
      S.run = emptyRun();
      S.settings.account = S.settings.account || {};
      S.settings.account.lastUsername = body.username || "";
      if (!isCookie && window.superstar) {
        try {
          await window.superstar.saveCredentials({ username: body.username, password: body.password, remember: body.remember });
        } catch (_) {}
      }
      if (!S.demo && !isCookie) S.settings.account.lastUsername = body.username;
      S.view = "dashboard";
      history.replaceState(null, "", "#/dashboard");
      render({ scrollTop: 0 });
      SS.toast({ type: "success", title: "登录成功", message: `已自动获取 ${S.courses.length} 门课程` });
      (res.warnings || []).slice(0, 2).forEach((warning) => {
        setTimeout(() => SS.toast({ type: "info", title: "提示", message: warning, duration: 6000 }), 500);
      });
      setTimeout(reloadLogs, 600);
      setTimeout(refreshCoursesQuiet, 2500);
    } catch (error) {
      setLoginError(error.message || String(error));
      setLoginStep(0);
      SS.toast({ type: "error", title: "登录失败", message: error.message || String(error) });
    } finally {
      S.loginSubmitting = false;
      if (button) button.classList.remove("btn--loading");
      setTimeout(() => {
        const steps = document.getElementById("login-steps");
        if (steps) steps.classList.remove("is-visible");
      }, 800);
    }
  }

  async function logout() {
    const ok = await SS.confirm({
      title: "退出登录",
      message: "确定要退出当前学习通账号吗？正在运行的任务会被停止。",
      confirmText: "退出登录",
      danger: true,
    });
    if (!ok) return;
    try {
      const api = S.demo ? SS.demoApi : SSApi;
      await api.post("/api/auth/logout", {});
    } catch (_) {}
    S.auth = { loggedIn: false, user: {}, tiku: { enabled: false, name: "", provider: "" } };
    S.user = {};
    S.courses = [];
    S.selectedCourseIds = [];
    S.run = emptyRun();
    S.view = "login";
    history.replaceState(null, "", "#/login");
    render({ scrollTop: 0 });
    SS.toast({ type: "info", message: "已退出登录" });
  }

  /* ------------------------------------------------------------------ */
  /* Study actions                                                      */
  /* ------------------------------------------------------------------ */
  function learningPayload() {
    const learning = S.settings.learning || {};
    return {
      speed: Number(learning.speed || 2),
      jobs: Number(learning.jobs || 2),
      notopenAction: learning.notopenAction || "retry",
      redoFinished: Boolean(learning.redoFinished),
      noCache: Boolean(learning.noCache),
      autoSign: Boolean(learning.autoSign),
      maxTries: Number(learning.maxTries || 5),
      taskConcurrency: Number(learning.taskConcurrency || 3),
    };
  }

  async function startRun(courseIds) {
    if (S.starting) return;
    if (S.run && S.run.running) {
      SS.closeModal();
      setView("run");
      return;
    }
    SS.closeModal();
    const ids = (courseIds && courseIds.length ? courseIds : S.selectedCourseIds).map(String);
    if (!ids.length) {
      SS.toast({ type: "warning", title: "请选择课程", message: "至少选择一门课程后再开始学习" });
      return;
    }
    S.starting = true;
    S.selectedCourseIds = ids;
    const button = document.querySelector('[data-action="start-selected"]');
    if (button) button.classList.add("btn--loading");
    try {
      const api = S.demo ? SS.demoApi : SSApi;
      const res = await api.post("/api/study/start", { courseIds: ids, ...learningPayload() }, { timeout: 60000 });
      S.run = res.run || emptyRun();
      S.view = "run";
      history.replaceState(null, "", "#/run");
      render({ scrollTop: 0 });
      SS.toast({ type: "success", title: "任务已启动", message: `${ids.length} 门课程正在后台学习` });
      setTimeout(reloadLogs, 500);
    } catch (error) {
      if (error.status === 409) {
        await pollRunForce();
        S.view = "run";
        render({ scrollTop: 0 });
        SS.toast({ type: "warning", message: "已有任务在运行，已切换到任务页" });
      } else {
        SS.toast({ type: "error", title: "启动失败", message: error.message || String(error) });
      }
    } finally {
      S.starting = false;
      if (button) button.classList.remove("btn--loading");
    }
  }

  async function pollRunForce() {
    const api = S.demo ? SS.demoApi : SSApi;
    try {
      S.run = await api.get("/api/study/state");
    } catch (_) {}
  }

  async function stopRun() {
    const ok = await SS.confirm({
      title: "停止学习任务",
      message: "确定要停止当前学习任务吗？当前正在上报的进度会尽量完成，未开始的章节将标记为已停止。",
      confirmText: "停止任务",
      danger: true,
    });
    if (!ok) return;
    try {
      const api = S.demo ? SS.demoApi : SSApi;
      const res = await api.post("/api/study/stop", {});
      if (res.run) S.run = res.run;
      render({ scrollTop: currentScroll() });
      SS.toast({ type: "warning", title: "正在停止", message: "任务将在当前步骤完成后安全退出" });
      setTimeout(pollRun, 1200);
      setTimeout(refreshCoursesQuiet, 2000);
    } catch (error) {
      SS.toast({ type: "error", message: error.message || String(error) });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Tiku / settings                                                    */
  /* ------------------------------------------------------------------ */
  function tikuChain() {
    return String((S.settings.tiku && S.settings.tiku.provider) || "").split(",").map((s) => s.trim()).filter(Boolean);
  }

  function setTikuChain(chain) {
    S.settings.tiku.provider = chain.join(",");
  }

  function gatherTiku() {
    const tiku = JSON.parse(JSON.stringify(S.settings.tiku || {}));
    tiku.provider = tikuChain().join(",");
    document.querySelectorAll("[data-tiku]").forEach((el) => {
      const key = el.dataset.tiku;
      let value = el.value;
      if (["min_interval_seconds", "delay", "likeapi_retry_times", "go_min_interval", "go_retry_times", "go_retry_backoff"].includes(key)) value = Number(value) || 0;
      tiku[key] = value;
    });
    document.querySelectorAll("[data-tiku-bool]").forEach((el) => {
      tiku[el.dataset.tikuBool] = el.checked ? "true" : "false";
    });
    document.querySelectorAll("[data-tiku-range]").forEach((el) => {
      tiku[el.dataset.tikuRange] = Number(el.value);
    });
    return tiku;
  }

  function gatherSettings() {
    const patch = {
      learning: { ...(S.settings.learning || {}) },
      notification: { ...(S.settings.notification || {}) },
    };
    document.querySelectorAll("[data-setting]").forEach((el) => {
      const key = el.dataset.setting;
      const value = el.value;
      if (key === "notificationProvider") patch.notification.provider = value;
      else if (key === "notificationUrl") patch.notification.url = value;
      else if (key === "tgChatId") patch.notification.tg_chat_id = value;
      else if (["jobs", "taskConcurrency", "maxTries"].includes(key)) patch.learning[key] = Number(value) || 0;
      else patch.learning[key] = value;
    });
    document.querySelectorAll("[data-setting-bool]").forEach((el) => {
      patch.learning[el.dataset.settingBool] = el.checked;
    });
    document.querySelectorAll("[data-setting-range]").forEach((el) => {
      if (el.dataset.settingRange === "speed") patch.learning.speed = Number(el.value);
    });
    return patch;
  }

  async function saveSettings(silent) {
    const patch = gatherSettings();
    patch.tiku = gatherTiku();
    try {
      const api = S.demo ? SS.demoApi : SSApi;
      const res = await api.put("/api/settings", patch);
      if (res && res.settings) S.settings = mergeSettings(res.settings);
      else {
        S.settings.learning = { ...S.settings.learning, ...patch.learning };
        S.settings.notification = { ...S.settings.notification, ...patch.notification };
        S.settings.tiku = patch.tiku;
      }
      if (!silent) SS.toast({ type: "success", title: "设置已保存", message: res && res.note ? res.note : "将在下次学习任务中生效" });
      refreshSettingsAux();
      return true;
    } catch (error) {
      SS.toast({ type: "error", title: "保存失败", message: error.message || String(error) });
      return false;
    }
  }

  async function saveTiku() {
    const tiku = gatherTiku();
    const chain = tiku.provider;
    if (!chain) {
      SS.toast({ type: "warning", message: "请至少添加一个题库" });
      return;
    }
    try {
      const api = S.demo ? SS.demoApi : SSApi;
      const res = await api.put("/api/settings", { tiku });
      if (res && res.settings) S.settings = mergeSettings(res.settings);
      else S.settings.tiku = tiku;
      if (S.auth.tiku) {
        S.auth.tiku.provider = chain;
        S.auth.tiku.enabled = true;
        S.auth.tiku.name = (S.meta.providers.find((p) => p.id === chain.split(",")[0]) || {}).name || "自定义题库";
      }
      SS.toast({ type: "success", title: "题库已保存", message: "将在下次启动学习任务时生效" });
      render({ scrollTop: currentScroll() });
    } catch (error) {
      SS.toast({ type: "error", title: "保存失败", message: error.message || String(error) });
    }
  }

  async function testTiku() {
    const tiku = gatherTiku();
    if (!tiku.provider) {
      SS.toast({ type: "warning", message: "请先添加题库" });
      return;
    }
    SS.toast({ type: "info", title: "正在测试", message: "正在检查题库连接，请稍候…" });
    try {
      const api = S.demo ? SS.demoApi : SSApi;
      const res = await api.post("/api/tiku/test", { tiku }, { timeout: 60000 });
      SS.openModal({
        title: res.ok ? "连接检查成功" : "连接检查失败",
        sub: res.provider ? `Provider: ${res.provider}` : "",
        body: `<div class="banner ${res.ok ? "banner--success" : "banner--danger"}">${SSIcon(res.ok ? "check-circle" : "alert-circle", 17)}<div class="banner__body"><div class="banner__title">${escHtml(res.message || "")}</div><div class="field-hint">${res.name ? "题库：" + escHtml(res.name) : ""}</div></div></div>`,
        footer: `<button class="btn btn--primary" data-close>知道了</button>`,
      });
    } catch (error) {
      SS.toast({ type: "error", title: "测试失败", message: error.message || String(error) });
    }
  }

  async function testNotification() {
    const saved = await saveSettings(true);
    if (!saved) return;
    const api = S.demo ? SS.demoApi : SSApi;
    try {
      const res = await api.post("/api/notification/test", { notification: S.settings.notification }, { timeout: 30000 });
      if (res.ok) SS.toast({ type: "success", title: "通知已发送", message: res.message });
      else SS.toast({ type: "warning", title: "未发送", message: res.message });
    } catch (error) {
      SS.toast({ type: "error", title: "测试失败", message: error.message || String(error) });
    }
  }

  function escHtml(value) {
    return e(value);
  }

  async function runSignAll() {
    try {
      const api = S.demo ? SS.demoApi : SSApi;
      SS.toast({ type: "info", message: "正在检查签到活动…" });
      const res = await api.post("/api/sign/run", { courseIds: S.courses.map((c) => c.courseId) }, { timeout: 60000 });
      const records = res.records || [];
      const body = records.length
        ? `<div class="result-list">${records.map((r) => `<div class="result-row">${SSIcon(r.ok ? "check-circle" : "alert-circle", 15)}<div class="grow">${escHtml(r.courseTitle || "签到")} · ${escHtml(r.name || "")}<div class="field-hint">${escHtml(r.result || "")}</div></div><span class="badge ${r.ok ? "badge--success" : ""}">${r.ok ? "成功" : "未完成"}</span></div>`).join("")}</div>`
        : SS.emptyState("没有可签到的活动", "当前没有进行中的签到。", "check-circle");
      SS.openModal({ title: "签到结果", body, footer: `<button class="btn btn--primary" data-close>完成</button>` });
    } catch (error) {
      SS.toast({ type: "error", title: "签到失败", message: error.message || String(error) });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Event wiring                                                       */
  /* ------------------------------------------------------------------ */
  async function handleAction(event) {
    const target = event.target.closest("[data-action]");
    if (!target) return;
    const action = target.dataset.action;
    switch (action) {
      case "nav":
        event.preventDefault();
        setView(target.dataset.view || "dashboard");
        break;
      case "win-min":
        if (window.superstar) window.superstar.minimize();
        break;
      case "win-max":
        if (window.superstar) window.superstar.maximize();
        break;
      case "win-close":
        if (window.superstar) window.superstar.close();
        break;
      case "login-tab":
        S.loginTab = target.dataset.tab === "cookie" ? "cookie" : "password";
        render({ scrollTop: 0 });
        break;
      case "toggle-password": {
        const input = document.getElementById("login-password");
        if (!input) break;
        input.type = input.type === "password" ? "text" : "password";
        target.innerHTML = SSIcon(input.type === "password" ? "eye" : "eye-off", 16);
        break;
      }
      case "open-external": {
        const url = target.dataset.url;
        if (!url) break;
        event.preventDefault();
        if (window.superstar) window.superstar.openExternal(url);
        else window.open(url, "_blank", "noopener");
        break;
      }
      case "logout":
        await logout();
        break;
      case "go-run":
        setView("run");
        break;
      case "start-selected":
        await startRun(S.selectedCourseIds);
        break;
      case "start-single":
        await startRun([target.dataset.courseId]);
        break;
      case "stop-run":
        await stopRun();
        break;
      case "course-card":
      case "toggle-course":
        toggleCourse(target.dataset.courseId);
        break;
      case "course-detail":
        event.stopPropagation();
        await openCourseDetail(target.dataset.courseId);
        break;
      case "refresh-chapters":
        await refreshChapterDrawer(target.dataset.courseId);
        break;
      case "refresh-courses":
        await refreshCourses();
        break;
      case "select-all":
        S.selectedCourseIds = S.courses.map((c) => c.courseId);
        render({ scrollTop: currentScroll() });
        break;
      case "select-none":
        S.selectedCourseIds = [];
        render({ scrollTop: currentScroll() });
        break;
      case "course-filter":
        S.courseFilter = target.dataset.filter || "all";
        render({ scrollTop: currentScroll() });
        break;
      case "set-jobs":
        S.settings.learning.jobs = Number(target.dataset.value) || 2;
        render({ scrollTop: currentScroll() });
        break;
      case "set-task-concurrency":
        S.settings.learning.taskConcurrency = Number(target.dataset.value) || 3;
        render({ scrollTop: currentScroll() });
        break;
      case "set-notopen":
        S.settings.learning.notopenAction = target.dataset.value || "retry";
        render({ scrollTop: currentScroll() });
        break;
      case "provider-add": {
        const id = target.dataset.provider;
        const chain = tikuChain();
        if (!chain.includes(id)) {
          chain.push(id);
          setTikuChain(chain);
          render({ scrollTop: currentScroll() });
        }
        break;
      }
      case "provider-remove": {
        const index = Number(target.dataset.index);
        const chain = tikuChain();
        chain.splice(index, 1);
        setTikuChain(chain);
        render({ scrollTop: currentScroll() });
        break;
      }
      case "provider-up": {
        const index = Number(target.dataset.index);
        const chain = tikuChain();
        if (index > 0) [chain[index - 1], chain[index]] = [chain[index], chain[index - 1]];
        setTikuChain(chain);
        render({ scrollTop: currentScroll() });
        break;
      }
      case "provider-down": {
        const index = Number(target.dataset.index);
        const chain = tikuChain();
        if (index < chain.length - 1) [chain[index + 1], chain[index]] = [chain[index], chain[index + 1]];
        setTikuChain(chain);
        render({ scrollTop: currentScroll() });
        break;
      }
      case "save-tiku":
        await saveTiku();
        break;
      case "test-tiku":
        await testTiku();
        break;
      case "test-notification":
        await testNotification();
        break;
      case "save-settings":
        await saveSettings(false);
        break;
      case "clear-credentials":
        if (window.superstar) await window.superstar.clearCredentials();
        S.savedPassword = "";
        S.savedUsername = "";
        SS.toast({ type: "success", message: "已清除保存的账号密码" });
        break;
      case "clear-cache": {
        const ok = await SS.confirm({ title: "清空答题缓存", message: "缓存清空后，相同题目会重新查询题库。确定继续吗？", confirmText: "清空缓存", danger: true });
        if (!ok) break;
        try {
          const api = S.demo ? SS.demoApi : SSApi;
          const res = await api.del("/api/cache");
          SS.toast({ type: "success", message: res.message || "缓存已清空" });
          refreshSettingsAux();
          render({ scrollTop: currentScroll() });
        } catch (error) {
          SS.toast({ type: "error", message: error.message || String(error) });
        }
        break;
      }
      case "clear-logs": {
        const api = S.demo ? SS.demoApi : SSApi;
        try {
          await api.del("/api/logs");
          S.logs = [];
          S.logSeq = 0;
          renderLogConsole();
          SS.toast({ type: "success", message: "日志已清空" });
        } catch (error) {
          SS.toast({ type: "error", message: error.message || String(error) });
        }
        break;
      }
      case "toggle-log-pause":
        S.logPaused = !S.logPaused;
        render({ scrollTop: currentScroll() });
        if (!S.logPaused) {
          const box = document.getElementById("log-console");
          if (box) box.scrollTop = box.scrollHeight;
        }
        break;
      case "open-data":
        if (window.superstar) window.superstar.openDataDir();
        else SS.toast({ type: "info", message: "演示模式：数据目录不可用" });
        break;
      case "open-log":
        if (window.superstar) window.superstar.openLog();
        else SS.toast({ type: "info", message: "演示模式：日志文件不可用" });
        break;
      case "sign-all":
        await runSignAll();
        break;
      case "retry-backend":
        await retryBoot();
        break;
      default:
        break;
    }
  }

  document.addEventListener("click", (event) => {
    handleAction(event).catch((error) => {
      console.error(error);
      SS.toast({ type: "error", title: "操作失败", message: error.message || String(error) });
    });
  });

  document.addEventListener("submit", (event) => {
    if (event.target && event.target.id === "login-form") {
      event.preventDefault();
      submitLogin(event);
    }
  });

  document.addEventListener("input", (event) => {
    const el = event.target;
    if (!el) return;
    if (el.id === "course-search") {
      S.courseQuery = el.value;
      clearTimeout(el._searchTimer);
      el._searchTimer = setTimeout(() => {
        updateCourseGrid();
      }, 220);
      return;
    }
    if (el.id === "log-search") {
      S.logSearch = el.value;
      clearTimeout(el._logTimer);
      el._logTimer = setTimeout(reloadLogs, 300);
      return;
    }
    if (el.dataset && el.dataset.input === "speed") {
      S.settings.learning.speed = Number(el.value);
      const label = document.getElementById("speed-label");
      const value = document.getElementById("speed-value");
      const settingsValue = document.getElementById("settings-speed");
      if (label) label.textContent = Number(el.value).toFixed(1) + "x";
      if (value) value.textContent = Number(el.value).toFixed(1) + "x";
      if (settingsValue) settingsValue.textContent = Number(el.value).toFixed(1) + "x";
      return;
    }
    if (el.dataset && el.dataset.settingRange === "speed") {
      S.settings.learning.speed = Number(el.value);
      const value = document.getElementById("settings-speed");
      if (value) value.textContent = Number(el.value).toFixed(1) + "x";
      return;
    }
    if (el.dataset && el.dataset.tikuRange) {
      const label = document.getElementById("cover-rate-value");
      if (label) label.textContent = Math.round(Number(el.value) * 100) + "%";
    }
  });

  document.addEventListener("change", (event) => {
    const el = event.target;
    if (!el) return;
    if (el.dataset && el.dataset.input) {
      const key = el.dataset.input;
      if (key === "speed") S.settings.learning.speed = Number(el.value);
      else S.settings.learning[key] = el.checked;
      return;
    }
    if (el.dataset && el.dataset.setting) {
      const key = el.dataset.setting;
      if (key === "notificationProvider") S.settings.notification.provider = el.value;
      else if (key === "notificationUrl") S.settings.notification.url = el.value;
      else if (key === "tgChatId") S.settings.notification.tg_chat_id = el.value;
      else if (["jobs", "taskConcurrency", "maxTries"].includes(key)) S.settings.learning[key] = Number(el.value) || 0;
      else S.settings.learning[key] = el.value;
      return;
    }
    if (el.dataset && el.dataset.settingBool) {
      S.settings.learning[el.dataset.settingBool] = el.checked;
      return;
    }
    if (el.id === "log-level") {
      S.logLevel = el.value;
      reloadLogs();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target && event.target.id === "login-password") {
      submitLogin(event);
    }
  });

  window.addEventListener("hashchange", () => {
    if (!S.booted || !S.auth.loggedIn) return;
    const view = parseRoute();
    if (view !== S.view) {
      S.view = view;
      render({ scrollTop: 0 });
      if (view === "logs") reloadLogs();
    }
  });

  window.addEventListener("unhandledrejection", (event) => {
    console.error(event.reason);
  });

  if (window.superstar) {
    window.superstar.onBackendEvent((payload) => {
      if (!payload) return;
      if (payload.type === "error") {
        S.backendError = payload.message || "本地服务异常";
        SS.toast({ type: "error", title: "本地服务异常", message: S.backendError, duration: 8000 });
        if (S.booted) render({ scrollTop: currentScroll() });
      } else if (payload.type === "ready") {
        S.backendError = "";
        if (S.booted && !S.demo) {
          SS.toast({ type: "success", title: "服务已就绪", message: "本地学习引擎连接成功" });
          render({ scrollTop: currentScroll() });
        }
      }
    });
  }

  // Boot when the DOM is ready (scripts are at the end of body anyway).
  boot().catch((error) => {
    console.error(error);
    showBootError(error.message || String(error));
  });
})();