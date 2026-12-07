/* In-memory backend used by ?demo=1.  It mirrors the FastAPI endpoints so the
   whole interface can be explored (and screenshotted) without an account. */
(function () {
  window.SS = window.SS || {};
  const SS = window.SS;

  const COURSE_TITLES = [
    "高等数学（上）", "大学英语（二）", "线性代数", "计算机网络",
    "马克思主义基本原理", "大学物理（下）",
  ];
  const TEACHERS = ["张明远", "李静", "王书言", "陈一鸣", "赵晓岚", "刘清和"];
  const IDS = ["2151141", "189191", "198198", "268741619", "268741620", "268741621"];
  const COUNTS = [12, 10, 8, 14, 9, 11];
  const PROGRESS = [58, 40, 25, 0, 75, 10];

  const CHAPTER_NAMES = [
    "课程导论与学习方法", "基本概念与定义", "核心定理与推导", "典型例题精讲",
    "综合应用训练", "章节自测与巩固", "拓展阅读与案例", "阶段测验",
    "重点难点回顾", "实践任务", "期中复习", "期末总复习",
    "专题一：模型建立", "专题二：算法分析",
  ];

  const DEFAULT_SETTINGS = {
    version: 1,
    account: { lastUsername: "" },
    learning: {
      speed: 2.0, jobs: 2, notopenAction: "retry", redoFinished: false,
      noCache: false, autoSign: true, maxTries: 5, taskConcurrency: 3,
    },
    tiku: {
      provider: "AI", check_llm_connection: "true", submit: "false", cover_rate: 0.9,
      delay: 1.0, use_cache: "true", true_list: "正确,对,√,是",
      false_list: "错误,错,×,否,不对,不正确", tokens: "", go_authorization: "", url: "",
      endpoint: "https://api.deepseek.com/v1", key: "sk-demo-key-****************",
      model: "deepseek-chat", min_interval_seconds: 3, http_proxy: "",
      siliconflow_key: "", siliconflow_model: "deepseek-ai/DeepSeek-V3",
      siliconflow_endpoint: "https://api.siliconflow.cn/v1/chat/completions",
      likeapi_search: "false", likeapi_vision: "true", likeapi_model: "glm-4.5-air",
      likeapi_retry: "true", likeapi_retry_times: 3, go_min_interval: 1.0,
      go_retry_times: 3, go_retry_backoff: 1.2,
    },
    notification: { provider: "", url: "", tg_chat_id: "" },
  };

  const META = {
    version: "2.0.0",
    providers: [
      { id: "AI", name: "AI 大模型", desc: "OpenAI 兼容接口，适合理解型题目", needs: ["endpoint", "key", "model"] },
      { id: "SiliconFlow", name: "硅基流动", desc: "国内直连，模型便宜", needs: ["siliconflow_key", "siliconflow_model"] },
      { id: "TikuYanxi", name: "言溪题库", desc: "免费题库，注册获取 Token", needs: ["tokens"] },
      { id: "TikuGo", name: "GO 题库", desc: "免费题库，可申请免限流 Token", needs: [] },
      { id: "TikuLike", name: "LIKE 知识库", desc: "付费题库，支持图片题", needs: ["tokens"] },
      { id: "TikuAdapter", name: "TikuAdapter", desc: "自建题库服务", needs: ["url"] },
    ],
    notifications: [
      { id: "ServerChan", name: "Server 酱", desc: "微信推送" },
      { id: "Qmsg", name: "Qmsg 酱", desc: "QQ 推送" },
      { id: "Bark", name: "Bark", desc: "iOS 推送" },
      { id: "Telegram", name: "Telegram", desc: "Bot 推送，需要 chat_id" },
    ],
    defaults: DEFAULT_SETTINGS,
    dataDir: "演示模式 · 数据不会写入磁盘",
  };

  const state = {
    loggedIn: false,
    user: null,
    courses: COURSE_TITLES.map((title, index) => ({
      courseId: IDS[index],
      id: IDS[index],
      clazzId: "clazz-" + IDS[index],
      cpi: "cpi-" + IDS[index],
      title,
      teacher: TEACHERS[index],
      desc: "2026 春季学期 · 校级精品课程",
      color: index,
      chapterTotal: COUNTS[index],
      chapterFinished: Math.round((COUNTS[index] * PROGRESS[index]) / 100),
      progress: PROGRESS[index],
    })),
    settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
    run: null,
    logs: [],
    logSeq: 0,
    chapterCache: {},
  };

  let runTimer = null;
  let runStart = 0;

  function now() {
    return Date.now() / 1000;
  }

  function timeText() {
    return new Date().toLocaleTimeString("zh-CN", { hour12: false });
  }

  function pushLog(level, message) {
    state.logSeq += 1;
    state.logs.push({
      seq: state.logSeq,
      time: now(),
      timeText: timeText(),
      level,
      levelNo: { TRACE: 5, DEBUG: 10, INFO: 20, SUCCESS: 25, WARNING: 30, ERROR: 40 }[level] || 20,
      module: "demo",
      message,
    });
    if (state.logs.length > 1200) state.logs.shift();
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function getCourse(id) {
    return state.courses.find((c) => String(c.courseId) === String(id));
  }

  function chaptersFor(course) {
    if (state.chapterCache[course.courseId]) return state.chapterCache[course.courseId];
    const finished = course.chapterFinished || 0;
    const points = Array.from({ length: course.chapterTotal || 10 }, (_, index) => ({
      id: course.courseId + "0" + (index + 1),
      title: `${String(index + 1).padStart(2, "0")} · ${CHAPTER_NAMES[index % CHAPTER_NAMES.length]}`,
      jobCount: (index % 3) + 1,
      has_finished: index < finished,
      need_unlock: index === finished + 1 && index < 10,
    }));
    const payload = {
      course: { ...course },
      points,
      hasLocked: points.some((p) => p.need_unlock),
      summary: {
        total: points.length,
        finished: points.filter((p) => p.has_finished).length,
        remaining: points.filter((p) => !p.has_finished).length,
        locked: points.some((p) => p.need_unlock),
      },
      cachedAt: now(),
    };
    state.chapterCache[course.courseId] = payload;
    return payload;
  }

  function buildRun(courseIds) {
    const selected = state.courses.filter((c) => courseIds.includes(c.courseId));
    const courses = selected.map((c) => ({
      courseId: c.courseId,
      title: c.title,
      teacher: c.teacher,
      clazzId: c.clazzId,
      cpi: c.cpi,
      status: "pending",
      chapterTotal: c.chapterTotal,
      chapterDone: c.chapterFinished,
      chapterFailed: 0,
      taskTotal: c.chapterTotal * 2,
      taskDone: c.chapterFinished * 2,
      taskFailed: 0,
      progress: c.progress,
      message: "等待开始",
      startedAt: null,
      finishedAt: null,
    }));
    return {
      id: "demo-run-" + Date.now(),
      available: true,
      running: true,
      stopping: false,
      startedAt: now(),
      finishedAt: null,
      elapsed: 0,
      settings: { ...state.settings.learning, speed: Number(state.settings.learning.speed) },
      courses,
      activeTasks: [],
      signins: [],
      errors: [],
      currentCourse: courses[0] ? { courseId: courses[0].courseId, title: courses[0].title, status: "running" } : null,
      stats: {
        progress: Math.round((courses.reduce((sum, c) => sum + c.chapterDone, 0) / Math.max(1, courses.reduce((sum, c) => sum + c.chapterTotal, 0))) * 100),
        totalCourses: courses.length,
        completedCourses: 0,
        failedCourses: 0,
        totalChapters: courses.reduce((sum, c) => sum + c.chapterTotal, 0),
        completedChapters: courses.reduce((sum, c) => sum + c.chapterDone, 0),
        failedChapters: 0,
        totalTasks: courses.reduce((sum, c) => sum + c.taskTotal, 0),
        completedTasks: courses.reduce((sum, c) => sum + c.taskDone, 0),
        failedTasks: 0,
        runningTasks: 1,
        speed: Number(state.settings.learning.speed),
      },
    };
  }

  function refreshRunStats(run) {
    let total = 0, done = 0, failed = 0, tasks = 0, doneTasks = 0;
    run.courses.forEach((c) => {
      total += c.chapterTotal;
      done += c.chapterDone;
      failed += c.chapterFailed;
      tasks += c.taskTotal;
      doneTasks += c.taskDone;
    });
    run.stats.progress = Math.round((done / Math.max(1, total)) * 100);
    run.stats.totalChapters = total;
    run.stats.completedChapters = done;
    run.stats.failedChapters = failed;
    run.stats.totalTasks = tasks;
    run.stats.completedTasks = doneTasks;
    run.stats.completedCourses = run.courses.filter((c) => c.status === "success").length;
    run.stats.failedCourses = run.courses.filter((c) => c.status === "failed" || c.status === "partial").length;
    run.stats.runningTasks = run.activeTasks.length;
    run.elapsed = now() - run.startedAt;
  }

  function tickRun() {
    const run = state.run;
    if (!run || !run.running) return;
    const speed = Number(state.settings.learning.speed) || 1;
    let advanced = false;
    // The real engine processes courses sequentially; keep the demo honest.
    const current = run.courses.find((c) => c.status === "running")
      || run.courses.find((c) => c.status === "pending");
    for (const course of run.courses) {
      if (course !== current && course.status === "running") course.status = "pending";
    }
    if (current) {
      if (current.status === "pending") {
        current.status = "running";
        current.startedAt = now();
        current.message = "正在读取章节";
        pushLog("INFO", `开始学习课程: ${current.title}`);
      }
      const step = speed >= 1.8 ? 2 : 1;
      if (current.chapterDone < current.chapterTotal) {
        current.chapterDone = Math.min(current.chapterTotal, current.chapterDone + step);
        current.taskDone = Math.min(current.taskTotal, current.taskDone + step * 2);
        current.progress = Math.round((current.chapterDone / current.chapterTotal) * 100);
        advanced = true;
      }
      if (current.chapterDone >= current.chapterTotal) {
        current.status = "success";
        current.progress = 100;
        current.message = "课程任务已完成";
        current.finishedAt = now();
        pushLog("SUCCESS", `课程「${current.title}」所有章节已完成`);
      }
    }
    const nextPending = run.courses.find((c) => c.status === "pending");
    run.currentCourse = current && current.status === "running"
      ? { courseId: current.courseId, title: current.title, status: "running" }
      : nextPending
        ? { courseId: nextPending.courseId, title: nextPending.title, status: "pending" }
        : null;
    if (current && current.status === "running") {
      const chapterIndex = Math.max(1, current.chapterDone + 1);
      const sequence = Math.round((run.elapsed * 17) % 100);
      run.activeTasks = [{
        key: "demo-task-" + current.courseId,
        courseId: current.courseId,
        courseTitle: current.title,
        chapterTitle: `第 ${chapterIndex} 章 · ${CHAPTER_NAMES[chapterIndex % CHAPTER_NAMES.length]}`,
        type: "video",
        typeLabel: "视频",
        title: "视频任务 · 第 " + chapterIndex + " 节",
        status: "running",
        progress: Math.min(96, 12 + sequence),
        message: `已观看 ${Math.floor(sequence * 2.4)} 分钟`,
        startedAt: now() - 60,
      }];
      if (current.chapterDone > 0 && sequence > 55) {
        run.activeTasks.push({
          key: "demo-quiz-" + current.courseId,
          courseId: current.courseId,
          courseTitle: current.title,
          chapterTitle: `第 ${chapterIndex} 章 · 章节测验`,
          type: "workid",
          typeLabel: "章节测验",
          title: "章节检测 · 共 12 题",
          status: "running",
          progress: Math.min(92, 18 + sequence),
          message: "正在答题 7/12",
          startedAt: now() - 30,
        });
      }
      if (advanced) {
        pushLog("INFO", `当前章节: ${run.activeTasks[0].chapterTitle}`);
        pushLog("INFO", `视频任务进度上报 ${run.activeTasks[0].progress}%`);
      }
    } else {
      run.activeTasks = [];
    }
    refreshRunStats(run);
    if (run.courses.every((c) => c.status === "success")) {
      run.running = false;
      run.finishedAt = now();
      run.currentCourse = null;
      run.activeTasks = [];
      run.stats.progress = 100;
      run.stats.completedCourses = run.courses.length;
      refreshRunStats(run);
      pushLog("SUCCESS", `学习任务完成：${run.courses.length}/${run.courses.length} 门课程`);
      if (runTimer) clearInterval(runTimer);
      runTimer = null;
    }
  }

  function startRun(courseIds) {
    if (state.run && state.run.running) throw new Error("已有学习任务正在运行");
    state.run = buildRun(courseIds);
    runStart = now();
    pushLog("INFO", `学习任务已启动：${state.run.courses.length} 门课程，${state.settings.learning.speed} 倍速`);
    pushLog("INFO", "自动签到检查完成，未发现进行中的签到活动");
    if (runTimer) clearInterval(runTimer);
    runTimer = setInterval(tickRun, 1250);
    tickRun();
    return JSON.parse(JSON.stringify(state.run));
  }

  function stopRun() {
    if (state.run && state.run.running) {
      state.run.running = false;
      state.run.stopping = false;
      state.run.finishedAt = now();
      state.run.activeTasks = [];
      state.run.courses.forEach((c) => {
        if (c.status === "pending" || c.status === "running") {
          c.status = "cancelled";
          c.message = "已手动停止";
        }
      });
      if (runTimer) clearInterval(runTimer);
      runTimer = null;
      pushLog("WARNING", "已请求停止学习任务，正在安全退出...");
    }
    return JSON.parse(JSON.stringify(state.run || {}));
  }

  const meta = META;

  async function login(body) {
    if (!body || !body.username || !body.password) throw new Error("请输入手机号和密码");
    await delay(650);
    state.loggedIn = true;
    state.user = { username: body.username, uid: "demo-1001", loginMode: "password", loginAt: now() };
    pushLog("SUCCESS", "登录成功（演示模式）");
    pushLog("INFO", "课程列表读取完毕，自动获取到 6 门课程");
    return {
      ok: true,
      user: state.user,
      courses: state.courses,
      warnings: ["演示模式：所有数据均为本地模拟，不会连接学习通"],
      tiku: { enabled: true, name: "AI 大模型答题", provider: state.settings.tiku.provider },
    };
  }

  function autoLogin() {
    state.loggedIn = true;
    state.user = { username: "138****8888", uid: "demo-1001", loginMode: "password", loginAt: now() - 3600 };
    pushLog("SUCCESS", "登录成功（演示模式）");
    pushLog("INFO", "课程列表读取完毕，自动获取到 6 门课程");
    pushLog("INFO", "正在后台同步 6 门课程的章节进度...");
    pushLog("SUCCESS", "课程章节进度同步完成");
  }

  function route(path) {
    const [pathname, queryString] = path.split("?");
    const query = new URLSearchParams(queryString || "");
    return { pathname, query };
  }

  async function get(path) {
    const { pathname, query } = route(path);
    if (pathname === "/api/health") return { ok: true, version: "2.0.0", python: "3.11.9", platform: "demo", loggedIn: state.loggedIn, engineRunning: Boolean(state.run && state.run.running), dataDir: "演示模式" };
    if (pathname === "/api/meta") return meta;
    if (pathname === "/api/deps") return { ok: true, modules: { requests: true, bs4: true, lxml: true, loguru: true, openai: true, httpx: true, tqdm: true, fontTools: true, pyaes: true, chardet: true }, python: "3.11.9" };
    if (pathname === "/api/auth/state") {
      return {
        loggedIn: state.loggedIn,
        user: state.user || {},
        courseCount: state.loggedIn ? state.courses.length : 0,
        tiku: { enabled: true, name: "AI 大模型答题", provider: state.settings.tiku.provider },
      };
    }
    if (pathname === "/api/settings") return { settings: state.settings };
    if (pathname === "/api/courses") return { courses: state.courses, count: state.courses.length, loggedIn: state.loggedIn };
    if (pathname === "/api/cache") return { exists: true, count: 128, size: 48213, path: "演示模式/cache.json" };
    if (pathname === "/api/logs") {
      const after = Number(query.get("after") || 0);
      const level = (query.get("level") || "DEBUG").toUpperCase();
      const min = { TRACE: 5, DEBUG: 10, INFO: 20, SUCCESS: 25, WARNING: 30, ERROR: 40 }[level] || 10;
      const search = (query.get("search") || "").toLowerCase();
      const entries = state.logs.filter((e) => e.seq > after && e.levelNo >= min && (!search || e.message.toLowerCase().includes(search)));
      return { entries: entries.slice(-Number(query.get("limit") || 300)), lastSeq: state.logSeq, count: entries.length };
    }
    if (pathname === "/api/study/state") {
      if (!state.run) {
        return {
          id: null, available: false, running: false, stopping: false, startedAt: null, finishedAt: null,
          elapsed: 0, settings: {}, courses: [], activeTasks: [], signins: [], errors: [], currentCourse: null,
          stats: { progress: 0, totalCourses: 0, completedCourses: 0, failedCourses: 0, totalChapters: 0, completedChapters: 0, failedChapters: 0, totalTasks: 0, completedTasks: 0, failedTasks: 0, runningTasks: 0, speed: 2 },
        };
      }
      refreshRunStats(state.run);
      return JSON.parse(JSON.stringify(state.run));
    }
    const chapterMatch = pathname.match(/^\/api\/courses\/([^/]+)\/chapters$/);
    if (chapterMatch) {
      const course = getCourse(decodeURIComponent(chapterMatch[1]));
      if (!course) throw new Error("课程不在列表中");
      return JSON.parse(JSON.stringify(chaptersFor(course)));
    }
    throw new Error("演示模式未实现的接口: " + pathname);
  }

  async function post(path, body) {
    const { pathname } = route(path);
    if (pathname === "/api/auth/login") return login(body);
    if (pathname === "/api/auth/logout") {
      state.loggedIn = false;
      state.user = null;
      state.run = null;
      if (runTimer) clearInterval(runTimer);
      runTimer = null;
      return { ok: true };
    }
    if (pathname === "/api/courses/refresh") {
      await delay(500);
      pushLog("INFO", "课程列表已刷新");
      return { ok: true, courses: state.courses, count: state.courses.length };
    }
    if (pathname === "/api/study/start") {
      const ids = (body && body.courseIds && body.courseIds.length) ? body.courseIds : state.courses.map((c) => c.courseId);
      return { ok: true, run: startRun(ids) };
    }
    if (pathname === "/api/study/stop") return { ok: true, run: stopRun() };
    if (pathname === "/api/tiku/test") {
      await delay(700);
      if (!state.settings.tiku.provider) return { ok: false, message: "尚未配置题库 provider" };
      return { ok: true, message: "连接检查成功（演示模式）", name: "AI 大模型答题", provider: state.settings.tiku.provider };
    }
    if (pathname === "/api/notification/test") {
      await delay(400);
      if (!state.settings.notification.provider || !state.settings.notification.url) {
        return { ok: false, message: "请先配置通知 provider 和 URL" };
      }
      return { ok: true, message: "测试通知已发送（演示模式）" };
    }
    if (pathname === "/api/sign/run") {
      await delay(600);
      return {
        ok: true,
        records: [
          { courseId: "2151141", courseTitle: "高等数学（上）", name: "签到", result: "签到成功", ok: true },
          { courseId: "189191", courseTitle: "大学英语（二）", name: "签到", result: "未发现可签到的活动", ok: false },
        ],
      };
    }
    throw new Error("演示模式未实现的接口: " + pathname);
  }

  function pickTiku(patch) {
    const merged = JSON.parse(JSON.stringify(state.settings));
    Object.assign(merged.tiku, patch || {});
    return merged.tiku;
  }

  async function put(path, body) {
    const { pathname } = route(path);
    if (pathname === "/api/settings") {
      if (body && body.learning) Object.assign(state.settings.learning, body.learning);
      if (body && body.tiku) Object.assign(state.settings.tiku, body.tiku);
      if (body && body.notification) Object.assign(state.settings.notification, body.notification);
      if (body && body.account) Object.assign(state.settings.account, body.account);
      return { ok: true, settings: state.settings, note: "设置已保存（演示模式）" };
    }
    throw new Error("演示模式未实现的接口: " + pathname);
  }

  async function del(path) {
    const { pathname } = route(path);
    if (pathname === "/api/cache") return { ok: true, message: "答题缓存已清空（演示模式）" };
    if (pathname === "/api/logs") { state.logs = []; return { ok: true }; }
    throw new Error("演示模式未实现的接口: " + pathname);
  }

  SS.demoApi = { get, post, put, del, autoLogin, isLoggedIn: () => state.loggedIn, meta };
  SS.demoState = state;
  pushLog("INFO", "SuperStar Desktop 演示模式已启动");
  pushLog("DEBUG", "后端服务就绪 127.0.0.1:8793");
  pushLog("INFO", "题库配置已加载：AI 大模型");
})();