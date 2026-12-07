# SuperStar 学习助手 · Electron 桌面端

把 SuperStar 学习通自动化脚本，重构为一个拥有完整本地后端和现代桌面界面的 Electron 应用。

登录后**自动获取学习通课程 ID 与章节进度**，一眼选课、一键学习；视频、文档、阅读、章节测验、直播与自动签到都在同一条任务流水线里完成，进度、日志、题库与通知都可以在界面内管理。

## 下载

Windows 便携版：[Releases](https://github.com/SharpBio/superstar-desktop/releases) → `SuperStar-Desktop-win32-x64-v2.0.0.zip`

解压后双击 `SuperStar.exe` 即可使用，**无需安装 Python**。受限/远程桌面环境请使用 `启动（兼容模式）.bat`。

![概览](docs/screenshots/dashboard.png)

---

## 功能

### 核心
- **学习通登录**：手机号 / 密码登录，或粘贴 Cookie 登录（适用于风控、验证码场景）。
- **自动发现课程**：登录成功后自动调用课程列表接口，读取 `courseId`、`clazzId`、`cpi`、教师与课程名，并在后台同步每门课的章节完成度。课程 ID 在卡片、详情、任务页中直接可见。
- **完整学习流水线**：视频 / 音频、文档、阅读、章节测验、直播任务点全部支持；已完成章节自动跳过。
- **任务编排**：可配置播放倍速（1.0x–2.0x）、章节并发、任务并发、未开放章节策略、失败重试次数、强制重做已完成章节。
- **实时进度**：视频观看进度、答题进度、当前章节、课程完成度、已用时间实时回传，任务可随时安全停止。
- **题库中心**：AI 大模型、硅基流动、言溪、GO、LIKE、TikuAdapter 多题库；支持拖拽式回退链、连接测试、覆盖率与提交策略、答题缓存。
- **自动签到 / 外部通知**：开始前可自动检查并签到；支持 Server 酱、Qmsg、Bark、Telegram。
- **运行日志**：后端与学习任务的实时日志、级别筛选、搜索、暂停、清空、打开日志文件。
- **本地优先**：所有数据只写入本机；Python 后端仅监听 `127.0.0.1` 随机端口，并使用每次启动生成的访问令牌。

### 附加功能（已完成）
- **登录后自动获取学习通课程 ID**：登录接口直接返回课程列表；后台线程并发同步章节进度；无需手动从浏览器地址栏复制 `courseid`。
- **演示模式**：`?demo=1` 可离线浏览完整界面，不接触真实账号（用于开发、截图和试用 UI）。

---

## 界面预览

| 登录 | 课程 |
| --- | --- |
| ![登录](docs/screenshots/login.png) | ![课程](docs/screenshots/courses.png) |

| 学习任务 | 题库中心 |
| --- | --- |
| ![学习任务](docs/screenshots/run.png) | ![题库](docs/screenshots/tiku.png) |

| 设置 | 运行日志 |
| --- | --- |
| ![设置](docs/screenshots/settings.png) | ![日志](docs/screenshots/logs.png) |

---

## 架构

```
┌────────────────────────────── Electron ──────────────────────────────┐
│  Renderer（HTML/CSS/JS，无框架）                                      │
│    ├─ 登录 / 概览 / 课程 / 任务 / 题库 / 日志 / 设置                  │
│    └─ fetch → http://127.0.0.1:<随机端口>/api/*（X-App-Token）        │
│                                                                         │
│  Preload（contextBridge，contextIsolation + sandbox）                 │
│    ├─ 后端地址 / 令牌                                                   │
│    ├─ 窗口控制                                                          │
│    └─ safeStorage 加密的账号凭据（Windows DPAPI）                      │
│                                                                         │
│  Main（electron/main.js）                                              │
│    ├─ 启动/重启/关闭 Python 子进程，监控健康检查                       │
│    ├─ 单实例锁、无边框标题栏、窗口状态持久化                           │
│    └─ 截图钩子（--screenshot=path，用于 UI 回归）                      │
└──────────────────────────────┬───────────────────────────────────────┘
                               │ stdio 启动
┌──────────────────────────────▼───────────────────────────────────────┐
│  Python 后端（FastAPI + uvicorn）                                      │
│    ├─ server.py   登录、课程、章节、设置、题库、签到、缓存、日志 API   │
│    ├─ engine.py   学习引擎：课程队列 / 章节并发 / 任务并发 / 取消      │
│    ├─ settings.py 本地设置与旧版配置转换                               │
│    └─ api/        复用并增强了原 SuperStar 的学习通接口实现            │
│         ├─ base.py     登录、视频、文档、测验、阅读、直播              │
│         ├─ answer.py   题库供应商、AI、回退链、缓存                    │
│         ├─ decode.py   课程 / 章节 / 任务点 / 题目解析                 │
│         ├─ cipher.py   AES 登录参数加密                                │
│         └─ notification.py 外部通知                                    │
└───────────────────────────────────────────────────────────────────────┘
```

后端复用原 SuperStar 项目的 Chaoxing API 实现，并做了这些关键增强：

- 新增 `StudyResult.CANCELLED` 与协作式停止：视频循环、答题循环、直播循环都可被安全打断。
- `study_video` / `study_work` 增加进度回调，向 UI 上报播放秒数、答题序号与进度百分比。
- `SessionManager.reset()`：切换账号 / 退出登录时彻底重建会话。
- 字体映射资源从 `backend/resource` 读取，兼容从任意数据目录启动。
- `logger` 支持 `SUPERSTAR_LOG_FILE`，并把日志流式写入内存环形缓冲区供 UI 查询。

---

## 目录结构

```
.
├── electron/
│   ├── main.js              # Electron 主进程
│   └── preload.js           # contextBridge 安全桥
├── renderer/
│   ├── index.html
│   ├── css/{base,views}.css
│   ├── js/{api,ui,demo,views,app,icons}.js
│   └── assets/
├── backend/
│   ├── server.py            # FastAPI 本地 API
│   ├── engine.py            # 学习任务引擎
│   ├── settings.py          # 设置持久化
│   ├── requirements.txt
│   ├── api/                 # 学习通接口实现（来自上游并增强）
│   └── resource/            # 字体映射表
├── scripts/
│   ├── launch.js            # Electron 启动器（支持本地缓存离线解压）
│   ├── check.js             # JS/Python/测试一键检查
│   └── setup-backend.ps1    # 创建 .venv 并安装依赖
├── tests/
│   ├── test_engine.py       # 无网络的学习引擎测试
│   └── test_server.py       # 无网络的 API 集成测试
├── docs/screenshots/
├── package.json
├── start.bat
└── README.md
```

---

## 快速开始（Windows）

### 0. 环境要求

- Windows 10 / 11（x64）
- Node.js 18+（用于 Electron 与启动器）
- Python 3.10+（后端）
- 可访问学习通（`*.chaoxing.com`）的网络

### 1. 准备 Python

需要 **Python 3.10+**。确认 `python --version` 可用；如果使用虚拟环境，应用会自动优先使用 `.venv\Scripts\python.exe`。

安装后端依赖：

```powershell
python -m pip install -r backend\requirements.txt
```

或者：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-backend.ps1
```

### 2. 准备 Electron

```powershell
npm install
```

如果当前机器无法访问 npm，但本地已有 Electron 缓存（`%LOCALAPPDATA%\electron\Cache`），启动器会自动解压缓存中的 `electron-v*-win32-x64.zip`：

```powershell
node scripts\launch.js --install-only
```

### 3. 启动

```powershell
npm start
```

或者双击 `start.bat`。

首次启动会：

1. 随机选择一个本地端口，启动 Python 后端；
2. 生成一次性访问令牌；
3. 打开桌面窗口；登录后自动获取课程 ID 与章节进度。

### 4. 首次使用

1. 在登录页输入学习通手机号与密码（或粘贴 Cookie）。
2. 登录成功后进入「概览」，课程会自动同步。
3. 在「我的课程」中勾选要学习的课程。
4. 在「题库中心」配置题库（不配置时会跳过章节测验）。
5. 在「学习任务」中调整倍速、并发与选项，点击「开始学习」。
6. 在「学习任务」与「运行日志」中查看实时进度。

---

## 数据与安全

| 内容 | 位置 |
| --- | --- |
| 设置 / 答题缓存 / Cookie / 日志 | 开发模式：`./data/`；打包后：Electron `userData` |
| 后端日志 | `data/backend.log`、`data/chaoxing.log` |
| 加密保存的账号 | `data/credentials.json`（Windows DPAPI，经 `safeStorage` 加密） |
| 任务状态 | 仅保存在后端内存中；关闭应用即结束 |

- 后端仅绑定 `127.0.0.1`，所有 `/api/*` 请求都要求 `X-App-Token`。
- 渲染进程启用 `contextIsolation`、禁用 `nodeIntegration`，通过 preload 暴露最小 API。
- 题库 API Key 与账号信息只保存在本机；请不要把 `data/` 目录上传到公开仓库。
- 本项目仅供学习交流，请遵守学校与平台规定，使用风险由使用者自行承担。

---

## 演示模式

无需账号即可浏览完整界面：

```
renderer/index.html?demo=1&auto=1&route=dashboard&still=1
```

- `demo=1`：使用内置模拟数据。
- `auto=1`：自动登录演示账号。
- `route=dashboard|courses|run|tiku|settings|logs|login`
- `run=1`：自动启动一次模拟学习任务。
- `still=1`：关闭动画（用于截图 / 低动态偏好）。

Electron 中也可以：

```powershell
npm start -- --demo
```

---

## 本地 API

后端启动后，可用 `X-App-Token` 访问：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查 |
| POST | `/api/auth/login` | 登录并自动返回课程列表 |
| POST | `/api/auth/logout` | 退出登录 |
| GET | `/api/auth/state` | 当前登录状态 |
| GET | `/api/courses` | 课程列表（含章节进度） |
| POST | `/api/courses/refresh` | 刷新课程并后台同步进度 |
| GET | `/api/courses/{id}/chapters` | 章节列表（`?refresh=true` 强制刷新） |
| POST | `/api/sign/run` | 立即检查并签到 |
| POST | `/api/study/start` | 启动学习任务 |
| POST | `/api/study/stop` | 停止学习任务 |
| GET | `/api/study/state` | 任务快照（`?detail=true` 含章节） |
| GET | `/api/logs` | 增量日志（`after`、`level`、`search`、`limit`） |
| GET / PUT | `/api/settings` | 读取 / 保存设置 |
| POST | `/api/tiku/test` | 测试题库连接 |
| POST | `/api/notification/test` | 测试外部通知 |
| GET / DELETE | `/api/cache` | 查看 / 清空答题缓存 |
| GET | `/api/meta` | 题库、通知与默认配置元数据 |
| GET | `/api/deps` | Python 依赖检查 |

---

## 测试与检查

```powershell
# 离线测试（使用 fake Chaoxing，不联网）
python tests\test_engine.py
python tests\test_server.py

# 全部检查：JS 语法 + Python 编译 + 离线测试
npm run check
```

开发调试：

- Electron 中按 `F12` 或 `Ctrl+Shift+I` 打开 DevTools。
- 后端日志：`data/backend.log`。
- 截图回归：

```powershell
node scripts\launch.js --demo --screenshot=artifacts\app.png
```

> 启动器会在 Electron 快速异常退出时自动使用兼容模式（`--no-sandbox --disable-gpu`）重试一次；也可以手动设置 `SUPERSTAR_NO_SANDBOX=1` 启动。普通 Windows 桌面无需此设置。

---

## 打包 Windows 便携版

```powershell
# 首次需要安装 PyInstaller（用于把 Python 后端打成独立 exe）
python -m pip install pyinstaller

# 一键构建：PyInstaller 后端 + Electron 运行时 + app 资源 + zip
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-portable.ps1
```

输出：

```
dist/SuperStar-学习助手-win32-x64/
dist/SuperStar-Desktop-win32-x64-v2.0.0.zip
```

说明：

- 打包时会把后端编译为 `resources/backend-runtime/superstar-backend.exe`，**最终用户无需安装 Python**。
- `resources/app` 放 Electron 主进程、preload 与 renderer；`backend` 源码作为有 Python 环境的回退方案一并保留。
- 发布包不包含 `data/`（账号、Cookie、缓存、日志），所有用户数据在首次运行时写入 `%APPDATA%\SuperStar 学习助手`。
- 如果杀毒软件短暂锁定 exe，脚本会自动重试一次 PyInstaller 构建。

---

## 常见问题

**登录失败：用户名或密码错误 / 账号已冻结**
- 学习通可能触发风控；等待一段时间，或改用「Cookie 登录」。
- Cookie 会过期，一般几天到几周。

**登录成功但课程列表为空**
- 点击「刷新课程」。
- 确认账号已加入课程（学习通网页端能看到课程）。

**章节测验被跳过**
- 「题库中心」未配置或初始化失败。配置 AI / 免费题库后重新开始任务。

**视频进度不涨 / 403**
- 降低并发章节与并发任务，或稍后重试；避免频繁切换 IP。
- 题库 / AI 请求过密也会触发 429，可调大 `min_interval_seconds`。

**后端启动失败**
- 确认 `python --version`、`python -m pip install -r backend\requirements.txt`。
- 也可设置环境变量 `SUPERSTAR_PYTHON` 指向 Python 解释器。
- 查看 `data/backend.log` 的末尾错误。

**Electron 启动崩溃**
- 先确认 `node_modules/electron/dist/electron.exe` 存在；不存在时运行 `node scripts\launch.js --install-only`。
- 受限环境可设置 `SUPERSTAR_NO_SANDBOX=1`（仅调试）。

---

## 致谢与声明

- 学习通接口实现来自原 SuperStar 项目（作者 Samueli924 / 上游贡献者），本仓库在其基础上增加了桌面端、后端编排与 UI。
- 本项目代码仅供学习与自动化技术研究，未附带任何商业授权。
- 灵感来源：[Samueli924/chaoxing](https://github.com/Samueli924/chaoxing)。
- 本项目仅供学习与自动化技术研究，请勿用于倒卖、代刷、二次传播等违规用途。使用本项目即表示你已了解并自行承担相关风险。