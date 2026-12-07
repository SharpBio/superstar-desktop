/* HTML views.  Interactions are wired in app.js through data-action attributes. */
(function () {
  window.SS = window.SS || {};
  const SS = window.SS;
  const icon = window.SSIcon;
  const e = SS.esc;

  const NAV = [
    { id: "dashboard", label: "概览", icon: "home" },
    { id: "courses", label: "我的课程", icon: "book" },
    { id: "run", label: "学习任务", icon: "play" },
    { id: "tiku", label: "题库中心", icon: "database" },
    { id: "logs", label: "运行日志", icon: "terminal" },
    { id: "settings", label: "设置", icon: "settings" },
  ];

  function pageHead(eyebrow, title, sub, actions) {
    return `<div class="page-head">
      <div>
        <div class="eyebrow">${icon("sparkles", 12)} ${e(eyebrow)}</div>
        <h1 class="page-title">${title}</h1>
        <p class="page-sub">${sub}</p>
      </div>
      ${actions ? `<div class="page-actions">${actions}</div>` : ""}
    </div>`;
  }

  function titlebar(state) {
    const nav = NAV.find((n) => n.id === state.view);
    const running = state.run && state.run.running;
    const statusClass = state.backendError ? "is-err" : running ? "is-busy" : "is-ok";
    const statusText = state.backendError ? "服务异常" : running ? "学习中" : "运行正常";
    return `<header class="titlebar">
      <div class="titlebar__left">
        <div class="titlebar__mark"><img src="assets/logo.png" alt="" /></div>
        <div class="titlebar__name">SuperStar 学习助手</div>
        <div class="titlebar__divider"></div>
        <div class="titlebar__page">${e(nav ? nav.label : "概览")}</div>
        <div class="titlebar__status"><span class="status-dot ${statusClass}"></span>${statusText}</div>
      </div>
      <div class="window-controls">
        <button data-action="win-min" title="最小化">${icon("minus", 16)}</button>
        <button data-action="win-max" title="最大化">${icon("maximize", 14)}</button>
        <button data-action="win-close" class="close" title="关闭">${icon("x", 16)}</button>
      </div>
    </header>`;
  }

  function sidebar(state) {
    const user = state.user || {};
    const name = user.username || "未登录";
    const sub = user.loginMode === "cookie" ? "Cookie 登录" : user.uid ? "UID " + user.uid : "学习通账号";
    const running = state.run && state.run.running;
    const navHtml = NAV.map((item) => {
      let badge = "";
      if (item.id === "run" && running) badge = `<span class="nav-badge is-live">运行中</span>`;
      if (item.id === "courses" && state.courses.length) badge = `<span class="nav-badge">${state.courses.length}</span>`;
      if (item.id === "settings" && state.backendError) badge = `<span class="nav-badge is-err">!</span>`;
      return `<button class="nav-item ${state.view === item.id ? "is-active" : ""}" data-action="nav" data-view="${item.id}">
        ${icon(item.icon, 19)}<span class="nav-text">${e(item.label)}</span>${badge}
      </button>`;
    }).join("");
    return `<aside class="sidebar">
      <div class="sidebar__brand">
        <div class="mark"><img src="assets/logo.png" alt="" /></div>
        <div><div class="name">SuperStar</div><div class="sub">Study Studio</div></div>
      </div>
      <nav class="sidebar__nav">
        <div class="nav-label">工作台</div>
        ${navHtml}
      </nav>
      <div class="sidebar__bottom">
        <div class="account-card">
          <div class="avatar">${e(SS.avatarText(name))}</div>
          <div class="meta">
            <div class="name">${e(name)}</div>
            <div class="sub">${e(sub)}</div>
          </div>
          <button class="logout" data-action="logout" title="退出登录">${icon("logout", 16)}</button>
        </div>
      </div>
    </aside>`;
  }

  function shell(state, content) {
    return `${titlebar(state)}
      <div class="shell">${sidebar(state)}<main class="main" id="main-scroll">${content}</main></div>
      ${state.demo ? `<div class="demo-ribbon">${icon("sparkles", 12)} 演示模式 · 数据均为本地模拟</div>` : ""}`;
  }

  /* ------------------------------------------------------------------ */
  /* Login                                                              */
  /* ------------------------------------------------------------------ */
  function login(state) {
    return `<div class="login-screen">
      <section class="login-hero">
        <div class="login-hero__top">
          <div class="login-hero__mark"><img src="assets/logo.png" alt="" /></div>
          <div class="login-hero__name">SuperStar <span>Study Studio</span></div>
        </div>
        <div class="login-hero__float">
          <div class="floating-chip"><span class="dot"></span> 课程已自动同步</div>
          <div class="floating-chip">${icon("video", 13)} 视频 · 2.0x</div>
          <div class="floating-chip">${icon("check-circle", 13)} 章节测验 · 92%</div>
        </div>
        <div class="login-hero__main">
          <div class="login-hero__badge">${icon("zap", 12)} 学习通桌面自动化工作台</div>
          <h1>让学习<br /><span class="grad">自动发生。</span></h1>
          <p class="login-hero__desc">
            登录后自动读取你的学习通课程 ID，视频、文档、阅读与章节测验统一编排。
            实时进度、题库回退、运行日志，都在一个优雅的桌面界面里。
          </p>
          <div class="login-features">
            <div class="login-feature">
              <div class="login-feature__icon">${icon("book", 17)}</div>
              <div><div class="login-feature__title">课程自动发现</div><div class="login-feature__sub">登录即同步课程 ID 与章节进度</div></div>
            </div>
            <div class="login-feature">
              <div class="login-feature__icon">${icon("activity", 17)}</div>
              <div><div class="login-feature__title">实时任务编排</div><div class="login-feature__sub">视频进度、答题状态实时可见</div></div>
            </div>
            <div class="login-feature">
              <div class="login-feature__icon">${icon("database", 17)}</div>
              <div><div class="login-feature__title">多题库回退</div><div class="login-feature__sub">免费题库优先，AI 兜底</div></div>
            </div>
            <div class="login-feature">
              <div class="login-feature__icon">${icon("shield", 17)}</div>
              <div><div class="login-feature__title">本地安全存储</div><div class="login-feature__sub">系统级加密，数据不离开本机</div></div>
            </div>
          </div>
        </div>
        <div class="login-hero__foot">
          <span>${icon("server", 12)} 本地服务</span>
          <span>${icon("lock", 12)} 仅回环地址</span>
          <span>${icon("heart", 12)} 仅供学习交流</span>
        </div>
      </section>
      <section class="login-panel">
        <div class="login-card">
          <div class="login-card__eyebrow">Welcome back</div>
          <h2>登录学习通</h2>
          <div class="login-card__sub">登录后将自动获取课程 ID 并同步章节进度</div>
          <div class="login-tabs">
            <button class="${state.loginTab !== "cookie" ? "is-active" : ""}" data-action="login-tab" data-tab="password">账号密码</button>
            <button class="${state.loginTab === "cookie" ? "is-active" : ""}" data-action="login-tab" data-tab="cookie">Cookie 登录</button>
          </div>
          <form class="login-form" id="login-form" autocomplete="off">
            ${state.loginTab === "cookie" ? `
              <div class="field">
                <label class="field-label">Cookie 字符串</label>
                <textarea class="textarea" id="login-cookie" placeholder="粘贴浏览器中学习通的 Cookie，例如：_uid=...; fid=...; ...">${e(state.savedCookie || "")}</textarea>
                <div class="field-hint">适用于账号被风控或登录需要验证码的情况。Cookie 会过期，一般几天到几周。</div>
              </div>
              <div class="field">
                <label class="field-label">备注（可选）</label>
                <input class="input" id="login-remark" placeholder="例如：我的账号" />
              </div>
            ` : `
              <div class="field">
                <label class="field-label">手机号 / 学习通账号</label>
                <div class="input-wrap">${icon("user", 17)}<input class="input input--lg" id="login-username" value="${e(state.savedUsername || state.settings?.account?.lastUsername || "")}" placeholder="请输入手机号" autocomplete="username" /></div>
              </div>
              <div class="field">
                <label class="field-label">密码</label>
                <div class="input-wrap">${icon("lock", 17)}
                  <input class="input input--lg" id="login-password" type="password" value="${e(state.savedPassword || "")}" placeholder="请输入密码" autocomplete="current-password" />
                  <button type="button" class="trail" data-action="toggle-password" title="显示密码">${icon("eye", 16)}</button>
                </div>
              </div>
            `}
            <div class="login-options">
              <label class="toggle"><input type="checkbox" id="login-remember" checked><span class="track"></span><span class="toggle-text">记住账号</span></label>
              <a href="https://passport2.chaoxing.com/login" data-action="open-external" data-url="https://passport2.chaoxing.com/login">忘记密码？</a>
            </div>
            <div class="login-error" id="login-error">${icon("alert-circle", 15)}<span></span></div>
            <button class="btn btn--primary btn--lg login-submit" type="submit" data-action="login-submit" id="login-submit">
              ${icon("zap", 17)} 登录并获取课程
            </button>
            <div class="login-steps" id="login-steps">
              <div class="login-step" data-step="1"><span class="step-dot"></span>正在验证账号</div>
              <div class="login-step" data-step="2"><span class="step-dot"></span>正在读取课程列表</div>
              <div class="login-step" data-step="3"><span class="step-dot"></span>同步课程 ID 与章节进度</div>
            </div>
          </form>
          <div class="login-foot">
            ${state.demo ? "当前为演示模式，任意账号密码均可进入。" : "账号密码只在本机使用，可通过 Windows DPAPI 加密保存。"}<br />
            SuperStar Desktop v${e(state.version || "2.0.0")} · 仅供学习交流
          </div>
        </div>
      </section>
    </div>`;
  }

  /* ------------------------------------------------------------------ */
  /* Dashboard                                                          */
  /* ------------------------------------------------------------------ */
  function courseCard(course, selected, compact) {
    const progress = course.progress;
    const hasProgress = course.chapterTotal > 0 && typeof progress === "number";
    const meta = [
      course.teacher ? e(course.teacher) : "",
      course.chapterTotal ? `${course.chapterTotal} 章节` : "",
    ].filter(Boolean).join('<span class="divider-dot"></span>');
    return `<article class="course-card ${selected ? "is-selected" : ""}" data-action="course-card" data-course-id="${e(course.courseId)}">
      <div class="course-cover" data-color="${Number(course.color) % 6}">
        <div class="course-cover__initials">${e(SS.initials(course.title))}</div>
        <div class="course-cover__id">ID ${e(course.courseId)}</div>
        <button class="course-check" data-action="toggle-course" data-course-id="${e(course.courseId)}" title="选择课程">${icon("check", 14)}</button>
      </div>
      <div class="course-body">
        <div class="course-title">${e(course.title)}</div>
        <div class="course-meta">${meta || "学习通课程"}</div>
        <div class="course-progress">
          <div class="course-progress__row"><span>${hasProgress ? "章节进度" : "进度同步中"}</span><span>${hasProgress ? Math.round(progress) + "%" : "—"}</span></div>
          <div class="progress ${compact ? "progress--sm" : ""}"><div class="progress__bar" style="width:${hasProgress ? Math.max(2, progress) : 0}%"></div></div>
        </div>
        <div class="course-actions">
          <button class="btn btn--sm" data-action="course-detail" data-course-id="${e(course.courseId)}">${icon("list-checks", 14)} 详情</button>
          <button class="btn btn--sm btn--primary" data-action="start-single" data-course-id="${e(course.courseId)}">${icon("play", 13)} 学习</button>
        </div>
      </div>
    </article>`;
  }

  function overviewPercent(state) {
    let total = 0;
    let done = 0;
    state.courses.forEach((c) => {
      if (c.chapterTotal) {
        total += c.chapterTotal;
        done += c.chapterFinished || 0;
      }
    });
    if (!total) {
      const list = state.courses.filter((c) => c.progress !== null && c.progress !== undefined);
      if (!list.length) return 0;
      return Math.round(list.reduce((sum, c) => sum + Number(c.progress || 0), 0) / list.length);
    }
    return Math.round((done / total) * 100);
  }

  function recentActivity(state) {
    const items = (state.logs || [])
      .filter((log) => ["INFO", "SUCCESS", "WARNING", "ERROR"].includes(log.level))
      .slice(-6)
      .reverse();
    if (!items.length) return `<div class="empty" style="padding:26px 10px"><div class="empty__sub">暂无运行记录</div></div>`;
    return `<div class="activity-list">${items.map((log) => {
      const iconName = log.level === "SUCCESS" ? "check-circle" : log.level === "ERROR" ? "alert-circle" : log.level === "WARNING" ? "alert-triangle" : "info";
      const color = log.level === "SUCCESS" ? "text-success" : log.level === "ERROR" ? "text-danger" : log.level === "WARNING" ? "text-warning" : "";
      return `<div class="activity-item">
        <div class="activity-icon ${color}">${icon(iconName, 14)}</div>
        <div class="activity-body"><div class="activity-title ellipsis">${e(log.message)}</div><div class="activity-sub">${e(log.module || "backend")}</div></div>
        <div class="activity-time">${e(log.timeText || "")}</div>
      </div>`;
    }).join("")}</div>`;
  }

  function dashboard(state) {
    const totalChapters = state.courses.reduce((sum, c) => sum + (c.chapterTotal || 0), 0);
    const doneChapters = state.courses.reduce((sum, c) => sum + (c.chapterFinished || 0), 0);
    const selected = state.selectedCourseIds.length;
    const tikuEnabled = Boolean(state.auth && state.auth.tiku && state.auth.tiku.enabled);
    const running = state.run && state.run.running;
    const progress = state.run && state.run.available ? Math.round(state.run.stats.progress) : overviewPercent(state);
    const preview = state.courses.slice(0, 4);
    return `${pageHead("Overview", `${SS.greeting()}，${e((state.user && state.user.username) || "同学")}`, SS.formatDate(new Date()) + " · 今天也要保持节奏", `<button class="btn btn--primary" data-action="go-run">${icon("play", 16)} 开始学习</button>`)}
      ${running ? `<div class="run-strip" data-action="go-run">
        <div class="run-strip__pulse"></div>
        <div class="run-strip__body">
          <div class="run-strip__title">正在学习 · ${e((state.run.currentCourse && state.run.currentCourse.title) || "任务运行中")}</div>
          <div class="run-strip__sub">已完成 ${state.run.stats.completedChapters}/${state.run.stats.totalChapters} 章节 · ${state.run.activeTasks.length} 个任务点进行中</div>
        </div>
        <div class="run-strip__progress"><div class="progress"><div class="progress__bar" style="width:${state.run.stats.progress}%"></div></div></div>
        ${icon("chevron-right", 18)}
      </div>` : ""}
      <div class="dash-top">
        <section class="card overview-card">
          <div class="overview-ring">
            ${SS.ring(progress, 156, 10, "OVERALL")}
            <div class="overview-ring__caption">课程整体完成度</div>
          </div>
          <div class="overview-stats">
            <div class="overview-stat"><div class="label">课程总数</div><div class="value">${state.courses.length}<small>门</small></div></div>
            <div class="overview-stat"><div class="label">已完成章节</div><div class="value">${doneChapters}<small>/ ${totalChapters || "—"}</small></div></div>
            <div class="overview-stat"><div class="label">已选课程</div><div class="value">${selected}<small>门</small></div></div>
            <div class="overview-stat"><div class="label">题库状态</div><div class="value" style="font-size:15px;color:${tikuEnabled ? "var(--success)" : "var(--warning)"}">${tikuEnabled ? "已就绪" : "未配置"}</div></div>
          </div>
        </section>
        <section class="card quick-card">
          <div class="quick-card__head"><div class="quick-card__title">快速开始</div>${icon("rocket", 18)}</div>
          <div class="quick-card__sub">已选择 ${selected} 门课程。视频、文档、阅读与测验会按章节自动编排。</div>
          <div class="quick-metrics">
            <div class="quick-metric"><b>${(state.settings?.learning?.speed || 2).toFixed ? Number(state.settings?.learning?.speed || 2).toFixed(1) : state.settings?.learning?.speed || 2}x</b> 倍速</div>
            <div class="quick-metric"><b>${state.settings?.learning?.jobs || 2}</b> 并发章节</div>
            <div class="quick-metric"><b>${state.settings?.learning?.taskConcurrency || 3}</b> 并发任务</div>
          </div>
          <button class="btn btn--primary btn--block" data-action="start-selected" ${selected ? "" : "disabled"}>${icon("zap", 16)} ${running ? "查看运行中的任务" : "开始学习所选课程"}</button>
        </section>
      </div>
      <div class="stat-grid" style="margin-bottom:16px">
        <div class="card stat-card"><div class="stat-icon stat-icon--violet">${icon("book", 19)}</div><div><div class="stat-value">${state.courses.length}</div><div class="stat-label">学习通课程</div></div></div>
        <div class="card stat-card"><div class="stat-icon stat-icon--green">${icon("check-circle", 19)}</div><div><div class="stat-value">${doneChapters}</div><div class="stat-label">已学完章节</div></div></div>
        <div class="card stat-card"><div class="stat-icon stat-icon--amber">${icon("database", 19)}</div><div><div class="stat-value" style="font-size:16px">${tikuEnabled ? "已启用" : "待配置"}</div><div class="stat-label">${tikuEnabled ? e((state.auth.tiku.name || "AI 大模型")) : "前往题库中心配置"}</div></div></div>
        <div class="card stat-card"><div class="stat-icon stat-icon--rose">${icon("clock", 19)}</div><div><div class="stat-value">${state.run && state.run.available ? SS.formatDuration(state.run.elapsed) : "00:00"}</div><div class="stat-label">${state.run && state.run.available ? (running ? "本次学习时长" : "上次学习时长") : "尚未开始学习"}</div></div></div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin:22px 0 12px">
        <h2 class="section-title">我的课程</h2>
        <button class="btn btn--sm btn--ghost" data-action="nav" data-view="courses">查看全部 ${icon("arrow-right", 14)}</button>
      </div>
      ${preview.length ? `<div id="dash-course-grid"><div class="course-grid">${preview.map((c) => courseCard(c, state.selectedCourseIds.includes(c.courseId), true)).join("")}</div></div>` : SS.emptyState("还没有课程", "登录后会自动获取学习通课程列表。", "book")}
      <div style="display:grid;grid-template-columns:minmax(0,1.4fr) minmax(280px,.6fr);gap:16px;margin-top:16px" class="dash-bottom">
        <section class="card card--pad">
          <div class="card__head"><div class="card__title">${icon("activity", 16)} 最近动态</div><span class="card__sub">来自运行日志</span></div>
          ${recentActivity(state)}
        </section>
        <section class="card card--pad">
          <div class="card__head"><div class="card__title">${icon("flag", 16)} 学习小贴士</div></div>
          <div class="stack stack--sm" style="font-size:11.5px;color:var(--muted);line-height:1.7">
            <div>${icon("check-circle", 13)} <span class="text-success">已完成</span> 的章节会自动跳过，节省时间。</div>
            <div>${icon("video", 13)} 2 倍速下进度上报间隔更短，但仍建议保持网络稳定。</div>
            <div>${icon("database", 13)} 章节测验依赖题库；未配置时会自动跳过测验。</div>
            <div>${icon("bell", 13)} 任务结束可推送到手机，在设置中配置通知。</div>
          </div>
        </section>
      </div>`;
  }

  /* ------------------------------------------------------------------ */
  /* Courses                                                            */
  /* ------------------------------------------------------------------ */
  function filterCourses(state) {
    const query = (state.courseQuery || "").trim().toLowerCase();
    const filter = state.courseFilter || "all";
    return state.courses.filter((c) => {
      if (query && !(`${c.title} ${c.teacher} ${c.courseId}`.toLowerCase().includes(query))) return false;
      if (filter === "running") return Number(c.progress || 0) > 0 && Number(c.progress || 0) < 100;
      if (filter === "done") return Number(c.progress) >= 100;
      if (filter === "new") return !c.progress;
      return true;
    });
  }

  function courses(state) {
    const list = filterCourses(state);
    const selected = state.selectedCourseIds.length;
    return `${pageHead("Courses", "我的课程", "登录后自动同步课程 ID 与章节进度，选择课程即可开始", `
      <button class="btn" data-action="sign-all">${icon("check-circle", 15)} 一键签到</button>
      <button class="btn" data-action="refresh-courses">${icon("refresh", 15)} 刷新课程</button>
      <button class="btn btn--primary" data-action="start-selected" ${selected ? "" : "disabled"}>${icon("play", 15)} 开始所选 (${selected})</button>`)}
      <div class="toolbar">
        <div class="toolbar__left">
          <div class="search-box">${icon("search", 16)}<input class="input" id="course-search" value="${e(state.courseQuery || "")}" placeholder="搜索课程名称 / 老师 / ID" /></div>
          <div class="filter-chips">
            ${[["all", "全部"], ["running", "进行中"], ["done", "已完成"], ["new", "未开始"]].map(([id, label]) => `<button class="chip ${state.courseFilter === id ? "is-active" : ""}" data-action="course-filter" data-filter="${id}">${label}</button>`).join("")}
          </div>
        </div>
        <div class="toolbar__right">
          <button class="btn btn--sm btn--ghost" data-action="select-all">${icon("check", 14)} 全选</button>
          <button class="btn btn--sm btn--ghost" data-action="select-none">清空</button>
          <span class="badge badge--primary" id="course-count">${list.length} 门</span>
        </div>
      </div>
      <div id="course-grid">${list.length ? `<div class="course-grid">${list.map((c) => courseCard(c, state.selectedCourseIds.includes(c.courseId))).join("")}</div>` : SS.emptyState("没有匹配的课程", "换个关键词或筛选条件试试。", "search")}</div>`;
  }

  function courseDetailBody(data, course) {
    const points = data.points || [];
    const summary = data.summary || {};
    return `<div class="detail-hero">
      <div class="detail-hero__initials">${e(SS.initials(course.title))}</div>
      <div style="min-width:0">
        <div class="detail-hero__title">${e(course.title)}</div>
        <div class="detail-hero__sub">
          <span class="badge badge--accent">ID ${e(course.courseId)}</span>
          <span>${e(course.teacher || "未知教师")}</span>
          <span>·</span><span>${summary.total || 0} 章节</span>
          <span>·</span><span>${summary.finished || 0} 已完成</span>
          ${data.hasLocked ? `<span class="badge badge--warning">${icon("lock", 11)} 含锁定章节</span>` : ""}
        </div>
      </div>
    </div>
    <div class="card__head" style="margin-bottom:10px"><div class="card__title">${icon("list-checks", 15)} 章节目录</div><button class="btn btn--xs btn--ghost" data-action="refresh-chapters" data-course-id="${e(course.courseId)}">${icon("refresh", 12)} 刷新</button></div>
    <div class="chapter-list">${points.length ? points.map((point, index) => {
      const status = point.has_finished ? "done" : point.need_unlock ? "lock" : "";
      const statusIcon = point.has_finished ? "check" : point.need_unlock ? "lock" : "play";
      return `<div class="chapter-item">
        <div class="chapter-item__status ${status}">${icon(statusIcon, 11)}</div>
        <div class="chapter-item__body">
          <div class="chapter-item__title">${String(index + 1).padStart(2, "0")} · ${e(point.title)}</div>
          <div class="chapter-item__sub">${point.jobCount || 1} 个任务点${point.has_finished ? " · 已完成" : point.need_unlock ? " · 需要完成前置章节" : ""}</div>
        </div>
        <div class="chapter-item__tags">${point.has_finished ? `<span class="badge badge--success">已完成</span>` : point.need_unlock ? `<span class="badge badge--warning">未解锁</span>` : `<span class="badge">待学习</span>`}</div>
      </div>`;
    }).join("") : SS.emptyState("没有章节", "该课程暂未读取到章节信息。", "book")}</div>`;
  }

  /* ------------------------------------------------------------------ */
  /* Run                                                                */
  /* ------------------------------------------------------------------ */
  function courseSelector(state) {
    if (!state.courses.length) return SS.emptyState("暂无课程", "登录后自动同步课程。", "book");
    return `<div class="setup-course-list">${state.courses.map((c) => {
      const checked = state.selectedCourseIds.includes(c.courseId);
      return `<div class="setup-course ${checked ? "is-selected" : ""}" data-action="toggle-course" data-course-id="${e(c.courseId)}">
        <span class="check">${icon("check", 12)}</span>
        <span class="name">${e(c.title)}</span>
        <span class="id">${e(c.courseId)}</span>
      </div>`;
    }).join("")}</div>`;
  }

  function runSetup(state) {
    const learning = state.settings.learning || {};
    return `<div class="run-layout">
      <section class="card setup-card">
        <div class="card__head"><div class="card__title">${icon("play", 17)} 新建学习任务</div><span class="badge badge--primary">${state.selectedCourseIds.length} 门已选</span></div>
        <div class="field" style="margin-bottom:16px">
          <label class="field-label">选择课程 <span class="field-hint">已完成的章节会自动跳过</span></label>
          ${courseSelector(state)}
        </div>
        <div class="setup-options">
          <div class="option-block span-2">
            <label class="field-label">${icon("zap", 14)} 播放倍速 <span class="field-hint" id="speed-label">${Number(learning.speed || 2).toFixed(1)}x</span></label>
            <div class="range-row"><input class="range" type="range" min="1" max="2" step="0.1" value="${Number(learning.speed || 2)}" data-input="speed" /><span class="range-value" id="speed-value">${Number(learning.speed || 2).toFixed(1)}x</span></div>
          </div>
          <div class="option-block">
            <label class="field-label">${icon("layers", 14)} 并发章节</label>
            <div class="segmented" data-segmented="jobs">${[1, 2, 3, 4].map((n) => `<button class="${Number(learning.jobs) === n ? "is-active" : ""}" data-action="set-jobs" data-value="${n}">${n}</button>`).join("")}</div>
          </div>
          <div class="option-block">
            <label class="field-label">${icon("cpu", 14)} 并发任务</label>
            <div class="segmented" data-segmented="taskConcurrency">${[1, 2, 3, 4].map((n) => `<button class="${Number(learning.taskConcurrency) === n ? "is-active" : ""}" data-action="set-task-concurrency" data-value="${n}">${n}</button>`).join("")}</div>
          </div>
          <div class="option-block span-2">
            <label class="field-label">${icon("flag", 14)} 遇到未开放章节</label>
            <div class="segmented">
              <button class="${learning.notopenAction !== "continue" ? "is-active" : ""}" data-action="set-notopen" data-value="retry">自动重试</button>
              <button class="${learning.notopenAction === "continue" ? "is-active" : ""}" data-action="set-notopen" data-value="continue">跳过并继续</button>
            </div>
          </div>
          <div class="option-block span-2">
            <div class="toggle-grid">
              <label class="toggle"><input type="checkbox" ${learning.redoFinished ? "checked" : ""} data-input="redoFinished"><span class="track"></span><span class="toggle-text">重做已完成章节<span class="toggle-desc">只重做章节测验</span></span></label>
              <label class="toggle"><input type="checkbox" ${learning.noCache ? "checked" : ""} data-input="noCache"><span class="track"></span><span class="toggle-text">禁用答题缓存<span class="toggle-desc">每题重新查询题库</span></span></label>
              <label class="toggle"><input type="checkbox" ${learning.autoSign ? "checked" : ""} data-input="autoSign"><span class="track"></span><span class="toggle-text">自动签到<span class="toggle-desc">开始前检查签到活动</span></span></label>
            </div>
          </div>
        </div>
        <div class="row row--between" style="margin-top:20px">
          <div class="field-hint">${icon("shield", 12)} 任务将在本地后台运行，可随时停止</div>
          <button class="btn btn--primary btn--lg" data-action="start-selected" ${state.selectedCourseIds.length ? "" : "disabled"}>${icon("zap", 17)} 开始学习</button>
        </div>
      </section>
      <div class="stack">
        <section class="card card--pad">
          <div class="card__head"><div class="card__title">${icon("info", 15)} 运行前检查</div></div>
          <div class="kv-list">
            <div class="kv"><span class="k">登录状态</span><span class="v ${state.auth.loggedIn ? "text-success" : "text-danger"}">${state.auth.loggedIn ? "已登录" : "未登录"}</span></div>
            <div class="kv"><span class="k">题库</span><span class="v ${state.auth.tiku.enabled ? "text-success" : "text-warning"}">${state.auth.tiku.enabled ? e(state.auth.tiku.name || "已启用") : "未配置"}</span></div>
            <div class="kv"><span class="k">课程数量</span><span class="v">${state.courses.length}</span></div>
            <div class="kv"><span class="k">已选课程</span><span class="v">${state.selectedCourseIds.length}</span></div>
            <div class="kv"><span class="k">答题缓存</span><span class="v">${state.cache ? state.cache.count + " 条" : "—"}</span></div>
          </div>
        </section>
        <section class="card card--pad">
          <div class="card__head"><div class="card__title">${icon("terminal", 15)} 最近日志</div><button class="btn btn--xs btn--ghost" data-action="nav" data-view="logs">全部</button></div>
          <div class="log-mini">${SS.logHtml((state.logs || []).slice(-30), "暂无日志")}</div>
        </section>
      </div>
    </div>`;
  }

  function runHero(state) {
    const run = state.run;
    if (!run || !run.available) return "";
    const running = run.running;
    const status = run.stopping ? "正在停止" : running ? "正在学习" : run.finishedAt ? "任务已结束" : "任务已创建";
    return `<section class="card run-hero" id="run-hero">
      <div class="run-hero__ring">
        ${SS.ring(run.stats.progress, 146, 9, running ? "RUNNING" : "FINISHED")}
        <div class="run-hero__state"><span class="status-dot ${running ? "is-busy" : "is-ok"}"></span>${status}</div>
      </div>
      <div>
        <div class="eyebrow" style="margin-bottom:4px">${icon("activity", 12)} LIVE SESSION</div>
        <div class="run-hero__title">${e(run.currentCourse ? run.currentCourse.title : (run.courses.length ? "学习任务" : "等待任务"))}</div>
        <div class="run-hero__sub">${running ? "视频、文档与章节测验正在自动处理" : "任务已结束，可查看下方结果或再次开始"} · 已运行 ${SS.formatDuration(run.elapsed)}</div>
        <div class="run-hero__stats">
          <div class="run-stat"><div class="label">章节进度</div><div class="value">${run.stats.completedChapters}<small style="font-size:10px;color:var(--muted)"> / ${run.stats.totalChapters}</small></div></div>
          <div class="run-stat"><div class="label">课程完成</div><div class="value">${run.stats.completedCourses}<small style="font-size:10px;color:var(--muted)"> / ${run.stats.totalCourses}</small></div></div>
          <div class="run-stat"><div class="label">进行中任务</div><div class="value">${run.activeTasks.length}<small style="font-size:10px;color:var(--muted)"> 个</small></div></div>
        </div>
        <div class="row" style="margin-top:16px">
          ${running ? `<button class="btn btn--danger" data-action="stop-run" ${run.stopping ? "disabled" : ""}>${icon("stop", 15)} ${run.stopping ? "正在停止…" : "停止学习"}</button>` : `<button class="btn btn--primary" data-action="start-selected">${icon("rotate", 15)} 再次学习</button>`}
          <button class="btn btn--ghost" data-action="nav" data-view="courses">${icon("book", 15)} 管理课程</button>
          <span class="field-hint" style="margin-left:auto">${icon("zap", 12)} ${Number(run.settings.speed || 2).toFixed(1)}x · ${run.settings.jobs || 2} 并发章节</span>
        </div>
      </div>
    </section>`;
  }

  function runTasks(state) {
    const run = state.run;
    if (!run || !run.available) return "";
    const tasks = run.activeTasks || [];
    return `<section class="card card--pad" id="run-tasks">
      <div class="card__head"><div class="card__title">${icon("activity", 16)} 进行中的任务点</div><span class="badge ${run.running ? "badge--accent" : ""}">${tasks.length} 个</span></div>
      ${tasks.length ? `<div class="active-tasks">${tasks.map((task) => `<div class="active-task">
        <div class="active-task__head">
          <div class="active-task__name">${e(task.title)}</div>
          <span class="badge badge--primary">${e(task.typeLabel || task.type)}</span>
        </div>
        <div class="progress"><div class="progress__bar" style="width:${Math.max(2, task.progress)}%"></div></div>
        <div class="active-task__msg"><span>${e(task.chapterTitle || "")}</span><span>${Math.round(task.progress)}%</span></div>
        <div class="active-task__msg"><span>${e(task.message || "处理中")}</span><span>${e(task.courseTitle || "")}</span></div>
      </div>`).join("")}</div>` : SS.emptyState(run.running ? "等待任务调度" : "没有进行中的任务", run.running ? "章节队列正在准备下一个任务点。" : "任务已结束。", "activity")}
    </section>`;
  }

  function runCourses(state) {
    const run = state.run;
    if (!run || !run.available) return "";
    return `<section class="card card--pad" id="run-courses">
      <div class="card__head"><div class="card__title">${icon("layers", 16)} 课程进度</div><span class="card__sub">共 ${run.courses.length} 门</span></div>
      <div class="run-course-list">${run.courses.map((course) => {
        const meta = SS.statusMeta(course.status);
        return `<div class="run-course-row">
          <div class="chapter-item__status ${course.status === "success" ? "is-done" : ""}">${icon(meta.icon, 11)}</div>
          <div class="run-course-row__body">
            <div class="run-course-row__title">${e(course.title)} <span class="badge ${meta.badge}">${meta.label}</span></div>
            <div class="run-course-row__sub">${course.chapterDone}/${course.chapterTotal} 章节 · ${e(course.message || "")}</div>
          </div>
          <div class="run-course-row__progress"><div class="progress progress--sm"><div class="progress__bar ${course.status === "failed" ? "progress__bar--danger" : ""}" style="width:${Math.max(2, course.progress || 0)}%"></div></div></div>
        </div>`;
      }).join("")}</div>
    </section>`;
  }

  function runView(state) {
    const run = state.run;
    const hasRun = run && run.available;
    return `${pageHead("Run", "学习任务", hasRun ? (run.running ? "任务正在后台运行，进度会实时刷新" : "本次任务已结束，可查看结果或再次开始") : "配置并启动一次自动学习任务", hasRun ? `<button class="btn" data-action="nav" data-view="logs">${icon("terminal", 15)} 查看完整日志</button>` : "")}
      ${!hasRun ? runSetup(state) : `<div class="run-layout">
        <div class="stack">
          ${runHero(state)}
          ${runTasks(state)}
          ${runCourses(state)}
        </div>
        <div class="stack">
          <section class="card card--pad">
            <div class="card__head"><div class="card__title">${icon("sliders", 15)} 本次配置</div></div>
            <div class="kv-list">
              <div class="kv"><span class="k">播放倍速</span><span class="v">${Number(run.settings.speed || 2).toFixed(1)}x</span></div>
              <div class="kv"><span class="k">并发章节</span><span class="v">${run.settings.jobs || 2}</span></div>
              <div class="kv"><span class="k">并发任务</span><span class="v">${run.settings.task_concurrency || 3}</span></div>
              <div class="kv"><span class="k">未开放章节</span><span class="v">${run.settings.notopen_action === "continue" ? "跳过" : "重试"}</span></div>
              <div class="kv"><span class="k">答题缓存</span><span class="v">${run.settings.no_cache ? "已禁用" : "已启用"}</span></div>
              <div class="kv"><span class="k">自动签到</span><span class="v">${run.settings.auto_sign ? "开启" : "关闭"}</span></div>
            </div>
          </section>
          <section class="card card--pad">
            <div class="card__head"><div class="card__title">${icon("terminal", 15)} 实时日志</div><button class="btn btn--xs btn--ghost" data-action="nav" data-view="logs">全部</button></div>
            <div class="log-mini" id="run-mini-log">${SS.logHtml((state.logs || []).slice(-40), "暂无日志")}</div>
          </section>
        </div>
      </div>`}`;
  }

  /* ------------------------------------------------------------------ */
  /* Tiku                                                               */
  /* ------------------------------------------------------------------ */
  const TIKU_FIELDS = {
    AI: [
      ["endpoint", "API Endpoint", "https://api.deepseek.com/v1", "OpenAI 兼容地址，通常以 /v1 结尾"],
      ["key", "API Key", "sk-...", "仅保存在本机"],
      ["model", "模型名称", "deepseek-chat", "例如 deepseek-chat / gpt-4o-mini"],
      ["min_interval_seconds", "请求间隔（秒）", "3", "避免触发限流的两次请求最小间隔"],
      ["http_proxy", "HTTP 代理（可选）", "http://127.0.0.1:7890", "没有代理留空"],
    ],
    SiliconFlow: [
      ["siliconflow_key", "硅基流动 API Key", "sk-...", "在硅基流动控制台获取"],
      ["siliconflow_model", "模型", "deepseek-ai/DeepSeek-V3", "填写模型代号"],
      ["siliconflow_endpoint", "接口地址", "https://api.siliconflow.cn/v1/chat/completions", "一般无需修改"],
    ],
    TikuYanxi: [["tokens", "题库 Token", "多个 Token 用英文逗号分隔", "在言溪题库注册后获取"]],
    TikuGo: [["go_authorization", "免限流 Token（可选）", "", "公众号申请，可留空"]],
    TikuLike: [["tokens", "LIKE Token", "多个 Token 用英文逗号分隔", "按次计费，注意用量"]],
    TikuAdapter: [["url", "服务地址", "http://127.0.0.1:5000", "你自建的 TikuAdapter 地址"]],
  };

  function providerChain(state) {
    return String(state.settings.tiku.provider || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function tiku(state) {
    const chain = providerChain(state);
    const providers = state.meta.providers || [];
    const fieldSections = chain.map((id) => {
      const meta = providers.find((p) => p.id === id) || { name: id };
      const fields = TIKU_FIELDS[id] || [];
      return `<div class="provider-section">
        <div class="provider-section__head">${icon("database", 15)}<span class="provider-section__title">${e(meta.name)}</span><span class="badge badge--primary provider-section__tag">${e(id)}</span></div>
        <div class="stack--sm" style="display:flex;flex-direction:column;gap:12px">
          ${fields.map(([key, label, placeholder, hint]) => `<div class="field">
            <label class="field-label">${e(label)}</label>
            <input class="input" data-tiku="${e(key)}" value="${e(state.settings.tiku[key] || "")}" placeholder="${e(placeholder)}" />
            <div class="field-hint">${e(hint)}</div>
          </div>`).join("")}
        </div>
      </div>`;
    }).join("");
    return `${pageHead("Question Bank", "题库中心", "为章节测验配置题库；支持多个题库按顺序回退", `<button class="btn" data-action="test-tiku">${icon("wifi", 15)} 测试连接</button><button class="btn btn--primary" data-action="save-tiku">${icon("check", 15)} 保存配置</button>`)}
      <div class="tiku-layout">
        <div class="stack">
          <section class="card card--pad">
            <div class="card__head"><div class="card__title">${icon("layers", 16)} 题库回退链</div><span class="card__sub">按顺序查询，前一个没命中时自动换下一个</span></div>
            ${chain.length ? `<div class="chain-list">${chain.map((id, index) => {
              const item = providers.find((p) => p.id === id) || { name: id, desc: "" };
              return `<div class="chain-item">
                <span class="chain-num">${index + 1}</span>
                <div style="flex:1;min-width:0"><div class="chain-name">${e(item.name)}</div><div class="field-hint">${e(item.desc || "")}</div></div>
                <div class="chain-actions">
                  <button data-action="provider-up" data-index="${index}" title="上移" ${index === 0 ? "disabled" : ""}>${icon("chevron-up", 13)}</button>
                  <button data-action="provider-down" data-index="${index}" title="下移" ${index === chain.length - 1 ? "disabled" : ""}>${icon("chevron-down", 13)}</button>
                  <button data-action="provider-remove" data-index="${index}" title="移除">${icon("x", 13)}</button>
                </div>
              </div>`;
            }).join("")}</div>` : SS.emptyState("还没有配置题库", "从下方选择一个题库加入回退链。", "database")}
            <hr class="divider" />
            <div class="field-label" style="margin-bottom:9px">${icon("plus", 14)} 添加题库</div>
            <div class="provider-grid">${providers.map((p) => `<button class="provider-option" data-action="provider-add" data-provider="${p.id}">
              <div class="provider-option__name">${e(p.name)}</div><div class="provider-option__desc">${e(p.desc)}</div>
            </button>`).join("")}</div>
          </section>
          <section class="card card--pad">
            <div class="card__head"><div class="card__title">${icon("wrench", 16)} 题库参数</div></div>
            ${fieldSections || SS.emptyState("尚未选择题库", "先在上方添加一个题库。", "database")}
          </section>
          <section class="card card--pad">
            <div class="card__head"><div class="card__title">${icon("sliders", 16)} 答题策略</div></div>
            <div class="form-grid">
              <div class="field"><label class="field-label">最低题库覆盖率 <span class="field-hint">达到后才提交</span></label><div class="range-row"><input class="range" type="range" min="0" max="1" step="0.05" value="${Number(state.settings.tiku.cover_rate || 0.9)}" data-tiku-range="cover_rate" /><span class="range-value" id="cover-rate-value">${Math.round(Number(state.settings.tiku.cover_rate || 0.9) * 100)}%</span></div></div>
              <div class="field"><label class="field-label">搜题间隔（秒）</label><input class="input" data-tiku="delay" value="${e(state.settings.tiku.delay || 1)}" /></div>
              <label class="toggle"><input type="checkbox" data-tiku-bool="submit" ${String(state.settings.tiku.submit) === "true" ? "checked" : ""}><span class="track"></span><span class="toggle-text">到达覆盖率后自动提交<span class="toggle-desc">关闭则只保存答案</span></span></label>
              <label class="toggle"><input type="checkbox" data-tiku-bool="use_cache" ${String(state.settings.tiku.use_cache) !== "false" ? "checked" : ""}><span class="track"></span><span class="toggle-text">使用答题缓存<span class="toggle-desc">相同题目只查询一次</span></span></label>
              <label class="toggle"><input type="checkbox" data-tiku-bool="check_llm_connection" ${String(state.settings.tiku.check_llm_connection) !== "false" ? "checked" : ""}><span class="track"></span><span class="toggle-text">启动时检查大模型连接<span class="toggle-desc">会消耗少量 Token</span></span></label>
              <div class="field"><label class="field-label">判断题「正确」关键词</label><input class="input" data-tiku="true_list" value="${e(state.settings.tiku.true_list)}" /></div>
              <div class="field"><label class="field-label">判断题「错误」关键词</label><input class="input" data-tiku="false_list" value="${e(state.settings.tiku.false_list)}" /></div>
            </div>
          </section>
        </div>
        <div class="stack">
          <section class="card card--pad">
            <div class="card__head"><div class="card__title">${icon("shield", 16)} 当前状态</div></div>
            <div class="kv-list">
              <div class="kv"><span class="k">题库状态</span><span class="v ${chain.length ? "text-success" : "text-warning"}">${chain.length ? "已配置" : "未配置"}</span></div>
              <div class="kv"><span class="k">当前题库</span><span class="v">${e((providers.find((p) => p.id === chain[0]) || {}).name || "未配置")}</span></div>
              <div class="kv"><span class="k">回退链长度</span><span class="v">${chain.length}</span></div>
              <div class="kv"><span class="k">提交模式</span><span class="v">${String(state.settings.tiku.submit) === "true" ? "自动提交" : "仅保存"}</span></div>
            </div>
            ${chain.length
              ? `<div class="banner banner--success" style="margin-top:14px">${icon("check-circle", 15)}<div class="banner__body">题库已配置。点击「测试连接」确认接口可用，保存后将在下次任务中生效。</div></div>`
              : `<div class="banner banner--warning" style="margin-top:14px">${icon("info", 15)}<div class="banner__body">未配置题库时，章节测验任务会被跳过，不会随机作答。</div></div>`}
          </section>
          <section class="card card--pad">
            <div class="card__head"><div class="card__title">${icon("info", 15)} 使用建议</div></div>
            <div class="stack stack--sm" style="font-size:11.5px;color:var(--muted);line-height:1.7">
              <div>· 免费题库放前面，AI 放最后，可显著降低 Token 消耗。</div>
              <div>· AI 接口需填写 base_url（一般以 <span class="mono">/v1</span> 结尾）。</div>
              <div>· 图片题建议使用 LIKE 知识库或支持视觉的模型。</div>
              <div>· 题库答案并非 100% 正确，提交前请自行评估风险。</div>
            </div>
          </section>
        </div>
      </div>`;
  }

  /* ------------------------------------------------------------------ */
  /* Settings                                                           */
  /* ------------------------------------------------------------------ */
  function settings(state) {
    const learning = state.settings.learning || {};
    const notification = state.settings.notification || {};
    const auth = state.auth || { user: {}, tiku: {} };
    const cache = state.cache || { count: 0, size: 0 };
    return `${pageHead("Preferences", "设置", "账号、学习默认值、通知与本地数据", `<button class="btn btn--primary" data-action="save-settings">${icon("check", 15)} 保存设置</button>`)}
      <div class="settings-grid">
        <div class="stack">
          <section class="card settings-card">
            <div class="settings-card__head"><div class="settings-card__icon">${icon("user", 17)}</div><div><div class="settings-card__title">账号</div><div class="settings-card__sub">当前登录的学习通账号</div></div></div>
            <div class="row" style="gap:14px;margin-bottom:12px">
              <div class="avatar avatar--lg">${e(SS.avatarText(auth.user.username))}</div>
              <div style="min-width:0"><div style="font-size:14px;font-weight:700">${e(auth.user.username || "未登录")}</div><div class="field-hint">UID ${e(auth.user.uid || "—")} · ${auth.user.loginMode === "cookie" ? "Cookie 登录" : "账号密码登录"}</div></div>
            </div>
            <div class="row" style="margin-top:8px">
              <button class="btn btn--sm" data-action="clear-credentials">${icon("key", 13)} 清除已保存密码</button>
              <button class="btn btn--sm btn--ghost" data-action="logout">${icon("logout", 13)} 退出登录</button>
            </div>
          </section>
          <section class="card settings-card">
            <div class="settings-card__head"><div class="settings-card__icon">${icon("sliders", 17)}</div><div><div class="settings-card__title">学习默认值</div><div class="settings-card__sub">新建任务时使用的默认参数</div></div></div>
            <div class="field" style="margin-bottom:14px"><label class="field-label">默认播放倍速</label><div class="range-row"><input class="range" type="range" min="1" max="2" step="0.1" value="${Number(learning.speed || 2)}" data-setting-range="speed" /><span class="range-value" id="settings-speed">${Number(learning.speed || 2).toFixed(1)}x</span></div></div>
            <div class="form-grid">
              <div class="field"><label class="field-label">并发章节</label><select class="select" data-setting="jobs">${[1, 2, 3, 4].map((n) => `<option value="${n}" ${Number(learning.jobs) === n ? "selected" : ""}>${n}</option>`).join("")}</select></div>
              <div class="field"><label class="field-label">并发任务</label><select class="select" data-setting="taskConcurrency">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${Number(learning.taskConcurrency) === n ? "selected" : ""}>${n}</option>`).join("")}</select></div>
              <div class="field"><label class="field-label">最大重试次数</label><select class="select" data-setting="maxTries">${[1, 2, 3, 4, 5, 6, 8, 10].map((n) => `<option value="${n}" ${Number(learning.maxTries) === n ? "selected" : ""}>${n}</option>`).join("")}</select></div>
              <div class="field"><label class="field-label">未开放章节</label><select class="select" data-setting="notopenAction"><option value="retry" ${learning.notopenAction !== "continue" ? "selected" : ""}>自动重试</option><option value="continue" ${learning.notopenAction === "continue" ? "selected" : ""}>跳过</option></select></div>
            </div>
            <div style="margin-top:10px">
              ${SS.toggleRow("重做已完成章节", "仅重做章节测验", Boolean(learning.redoFinished), 'data-setting-bool="redoFinished"')}
              ${SS.toggleRow("禁用答题缓存", "每题重新查询题库", Boolean(learning.noCache), 'data-setting-bool="noCache"')}
              ${SS.toggleRow("自动签到", "开始学习前检查签到活动", Boolean(learning.autoSign), 'data-setting-bool="autoSign"')}
            </div>
          </section>
        </div>
        <div class="stack">
          <section class="card settings-card">
            <div class="settings-card__head"><div class="settings-card__icon">${icon("bell", 17)}</div><div><div class="settings-card__title">外部通知</div><div class="settings-card__sub">任务完成或异常时推送到手机</div></div></div>
            <div class="form-grid">
              <div class="field"><label class="field-label">通知服务</label><select class="select" data-setting="notificationProvider"><option value="">不启用</option>${(state.meta.notifications || []).map((n) => `<option value="${n.id}" ${notification.provider === n.id ? "selected" : ""}>${e(n.name)}</option>`).join("")}</select></div>
              <div class="field"><label class="field-label">Chat ID（Telegram）</label><input class="input" data-setting="tgChatId" value="${e(notification.tg_chat_id || "")}" placeholder="仅 Telegram 需要" /></div>
              <div class="field span-2"><label class="field-label">推送 URL</label><input class="input" data-setting="notificationUrl" value="${e(notification.url || "")}" placeholder="https://api.day.app/你的KEY/" /></div>
            </div>
            <div class="row" style="margin-top:12px"><button class="btn btn--sm" data-action="test-notification">${icon("wifi", 13)} 发送测试通知</button><span class="field-hint">配置后点保存，再发送测试</span></div>
          </section>
          <section class="card settings-card">
            <div class="settings-card__head"><div class="settings-card__icon">${icon("database", 17)}</div><div><div class="settings-card__title">本地数据</div><div class="settings-card__sub">缓存、日志与运行目录</div></div></div>
            <div class="kv-list">
              <div class="kv"><span class="k">答题缓存</span><span class="v">${cache.count || 0} 条 · ${SS.formatBytes(cache.size || 0)}</span></div>
              <div class="kv"><span class="k">数据目录</span><span class="v">${e(state.info.dataDir || "—")}</span></div>
              <div class="kv"><span class="k">后端服务</span><span class="v">${e(state.info.backendUrl || "—")}</span></div>
            </div>
            <div class="row" style="margin-top:12px;flex-wrap:wrap">
              <button class="btn btn--sm btn--danger" data-action="clear-cache">${icon("trash", 13)} 清空答题缓存</button>
              <button class="btn btn--sm" data-action="open-data">${icon("folder", 13)} 打开数据目录</button>
              <button class="btn btn--sm" data-action="open-log">${icon("file-text", 13)} 打开运行日志</button>
            </div>
          </section>
          <section class="card settings-card">
            <div class="settings-card__head"><div class="settings-card__icon">${icon("info", 17)}</div><div><div class="settings-card__title">关于</div><div class="settings-card__sub">SuperStar Desktop</div></div></div>
            <div class="kv-list">
              <div class="kv"><span class="k">版本</span><span class="v">v${e(state.version)}</span></div>
              <div class="kv"><span class="k">运行模式</span><span class="v">${state.demo ? "演示模式" : "本地后端"}</span></div>
              <div class="kv"><span class="k">Python</span><span class="v">${e((state.info.health && state.info.health.python) || "—")}</span></div>
              <div class="kv"><span class="k">依赖状态</span><span class="v ${state.deps && state.deps.ok ? "text-success" : "text-warning"}">${state.deps ? (state.deps.ok ? "完整" : "缺少依赖") : "检查中"}</span></div>
            </div>
            <div class="banner" style="margin-top:14px">${icon("heart", 15)}<div class="banner__body">本项目仅供学习交流使用，请遵守学校与平台规定。使用产生的风险由使用者自行承担。</div></div>
          </section>
        </div>
      </div>`;
  }

  /* ------------------------------------------------------------------ */
  /* Logs                                                               */
  /* ------------------------------------------------------------------ */
  function logs(state) {
    return `${pageHead("Logs", "运行日志", "实时查看后端与学习任务输出", `
      <button class="btn" data-action="toggle-log-pause">${icon(state.logPaused ? "play" : "pause", 14)} ${state.logPaused ? "继续" : "暂停"}</button>
      <button class="btn" data-action="open-log">${icon("file-text", 14)} 打开日志文件</button>
      <button class="btn btn--danger" data-action="clear-logs">${icon("trash", 14)} 清空</button>`)}
      <div class="log-toolbar">
        <select class="select" style="width:140px" id="log-level" data-action="log-level">
          ${[["DEBUG", "DEBUG 及以上"], ["INFO", "INFO 及以上"], ["SUCCESS", "SUCCESS"], ["WARNING", "WARNING"], ["ERROR", "ERROR"]].map(([v, l]) => `<option value="${v}" ${state.logLevel === v ? "selected" : ""}>${l}</option>`).join("")}
        </select>
        <div class="search-box">${icon("search", 15)}<input class="input" id="log-search" value="${e(state.logSearch || "")}" placeholder="搜索日志内容" /></div>
        <span class="field-hint">共 ${state.logs ? state.logs.length : 0} 条缓存 · 自动滚动 ${state.logPaused ? "已暂停" : "开启"}</span>
      </div>
      <div class="log-console" id="log-console">${SS.logHtml(state.logs || [], "暂无日志，运行任务后会在这里显示")}</div>`;
  }

  function render(state) {
    if (!state.auth || !state.auth.loggedIn) return login(state);
    let content = "";
    switch (state.view) {
      case "courses": content = courses(state); break;
      case "run": content = runView(state); break;
      case "tiku": content = tiku(state); break;
      case "settings": content = settings(state); break;
      case "logs": content = logs(state); break;
      default: content = dashboard(state); break;
    }
    return shell(state, `<div class="page" id="page">${content}</div>`);
  }

  /* Partial updates keep live polling from re-rendering inputs / scroll. */
  function updateRun(state) {
    if (state.view !== "run") return;
    const hero = document.getElementById("run-hero");
    const tasks = document.getElementById("run-tasks");
    const coursesEl = document.getElementById("run-courses");
    const mini = document.getElementById("run-mini-log");
    if (hero) hero.outerHTML = runHero(state);
    if (tasks) tasks.outerHTML = runTasks(state);
    if (coursesEl) coursesEl.outerHTML = runCourses(state);
    if (mini) mini.innerHTML = SS.logHtml((state.logs || []).slice(-40), "暂无日志");
  }

  function updateDashboardRun(state) {
    const strip = document.querySelector(".run-strip");
    if (!strip) return;
    const running = state.run && state.run.running;
    if (!running) {
      strip.remove();
      return;
    }
    const title = strip.querySelector(".run-strip__title");
    const sub = strip.querySelector(".run-strip__sub");
    const bar = strip.querySelector(".progress__bar");
    if (title) title.textContent = `正在学习 · ${(state.run.currentCourse && state.run.currentCourse.title) || "任务运行中"}`;
    if (sub) sub.textContent = `已完成 ${state.run.stats.completedChapters}/${state.run.stats.totalChapters} 章节 · ${state.run.activeTasks.length} 个任务点进行中`;
    if (bar) bar.style.width = `${state.run.stats.progress}%`;
  }

  SS.views = {
    render, login, dashboard, courses, runView, tiku, settings, logs,
    updateRun, updateDashboardRun, courseDetailBody, providerChain,
    filterCourses, courseCard, NAV,
  };
})();