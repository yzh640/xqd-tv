# xqd-tv · 星海校园电视台后台

Cloudflare Pages + D1（单行 JSON 台账）+ R2（归档学年、值日照片）的校园电视台后台。

- 线上地址：https://xqd-tv.pages.dev
- 代码仓库：https://github.com/yzh640/xqd-tv （**公开**，`main` 开启「必须走 PR」）
- 管理端 `public/admin.html`，成员端 `public/index.html`，签到页 `public/sign.html`
- 当前版本号写在 `public/admin.html` 的 `CLIENT_BUILD` 与 `functions/api/health.js` 的 `build`，发布后 `/api/health` 会返回它

## 目录

| 路径 | 说明 |
| --- | --- |
| `public/` | 前端与静态资源；`admin.html` 是主后台（含全部前端逻辑与样式） |
| `public/demo-*.html` | 由 `工具脚本/_mk_demo.py` 生成的纯内存演示页，用来本地看界面 |
| `functions/api/` | Pages Functions：台账读写、签到、值班、报告、冷学年归档等 |
| `工具脚本/_mk_demo.py` | 从 `admin.html` / `index.html` 生成演示页，锚点断言失败会退出 |
| `工具脚本/_sync_github.ps1` | 把网站源码同步到 GitHub 仓库副本并推送 |
| `wrangler.toml` | Pages 配置与 D1 / R2 绑定（绑定名 `DB`、`PHOTOS`，代码里写死） |
| `schema.sql` | D1 建表语句 |
| `修改记录-306之后改动-20261117.md` | 每次改动按版本号追加一节，写清改了什么、影响什么 |

## 本地预览

```powershell
# 在 public 目录起静态服务
python -m http.server 8123 --bind 127.0.0.1
```

打开 `http://127.0.0.1:8123/demo-admin.html?dept=xw#/admin`（演示页是纯内存，`CLOUD=false`，不会碰线上数据库）。
改完 `public/admin.html` 后重新生成演示页：

```powershell
& python 工具脚本\_mk_demo.py
```

## 演示页（本地看界面用）

`工具脚本/_mk_demo.py` 从 `admin.html` / `index.html` 生成两个演示页。数据和接口都在本地，不读写线上 D1 / R2。

**管理端**：`http://127.0.0.1:8123/demo-admin.html?dept=station#/admin`

- `dept` 可取 `station`（全台）、`wenti`、`xw`、`jx`，决定演示哪个部门的视图
- 路由同线上：`#/home`、`#/meetings`、`#/admin`、`#/att` 等
- 已模拟登录态：侧栏底部显示「登录设备 / 刷新时间 / 学年」，手机端顶部「切换」在左、「退出登录」靠右
- 点「登录设备」只会提示「登录后才能查看登录设备」；「导出所有数据」会提示演示环境不提供导出——演示页没有真 token，这是预期反应

**成员端**：`http://127.0.0.1:8123/demo-member.html`

- 固定演示身份：叶知遥（id `p5`，文体部干事，2026 级，学号 20269806006）
- 签到、请假、投票只在内存 / `localStorage` 里变，刷新回到演示初始数据
- 值日照片上传会提示「演示环境不保存照片」

### 怎么换演示数据

直接改 `public/demo-data.js`，改完刷新页面即可（它被演示页以 `<script src>` 引入，不需要重新跑 `_mk_demo.py`）：

- 成员端身份：文件末尾导出对象里的 `memberId: 'p5'` 与 `memberName`，改成名单里另一个人的 id 与姓名
- 名单本身：`people()` 里的数组，每行 `['id', '姓名', '职务', '年级', '学号', '部门']`，部门取 `station` / `wenti` / `xw` / `jx`
- 演示日期以运行当天为基准生成，所以同一条活动每天"相对日期"不变、绝对日期会变
- 文件顶部 `DEMO_BUILD` 与正式 build 号同步，升号时一起改

### 演示页和线上的差别（不然容易误判）

- **样式是同一份代码**：`admin.html` 与 `demo-admin.html` 的全部差异只有 37 处 JS 配置（`CLOUD=false`、`DEMO=true`、KEY 改名、注入 `demo-data.js`、关闭登录门禁与引导浮层），CSS 一行没变。
- **数据全是假的**：固定 2026–2027 学年、45 人的虚构名单与活动，和线上真实数据无关。
- **没有真实登录**：管理员显示「演示管理员」；成员端固定叶知遥。
- **写操作被拦**：导出、值日照片、真实接口请求都不会打到线上。
- **视口不同**：手机 412px 和电脑宽屏本来就该是两套排布，不要拿手机截图和电脑页面对比。

## 部署（重要：合并不会自动上线）

**只有本仓库的所有者yzh640才拥有真正的部署权，其余的合作者只能通过PR提交给所有者审核帮忙部署，无需运行此部分命令。**

```powershell
npx wrangler pages deploy public --project-name xqd-tv --branch=main --commit-dirty=true
```

部署后确认：

```powershell
Invoke-RestMethod "https://xqd-tv.pages.dev/api/health?t=<随机数>"
```

需要 `ok:true`、`build` 是新版本号、`r2:true`、`rows:1`。

`xqd-tv` 这个 Pages 项目是「直接上传（Direct Upload）」类型，没有接 GitHub 的自动部署。所以：

> **在 GitHub 上合并 PR，线上不会自动变化。** 必须有人在本机跑上面的 `wrangler pages deploy` 才会生效。

## 密钥与环境变量

仓库里不含任何口令和密钥。以下都配在 Cloudflare Pages 项目的环境变量里（本地开发放 `.env`，已被 `.gitignore` 忽略）：

- `ADMIN_KEY`：管理员口令
- `TURNSTILE_SECRET`：人机验证 secret（`ALLOW_NO_TURNSTILE=1` 时不启用）
- D1 / R2 通过 `wrangler.toml` 的 binding 绑定，不需要单独密钥

`.env.example` 只是模板，可以提交；`.env` 绝对不要提交。

## 协作流程（公开仓库 + main 强制 PR）

仓库是公开的，任何人都能看、能 Fork、能提 PR；`main` 已开启「Require a pull request before merging」。

- 外部贡献者**不需要邀请、不需要协作权限**：打开链接 → Fork → 在自己 fork 里开分支改 → 从 fork 发 PR。
- 站长账号能直推 `main`（管理员绕过规则，推送时远端会提示 `Bypassed rule violations`），同步脚本就是靠这个身份推的；其他人没有绕过权限，推 `main` 会被拒。
- 合并前看 diff：只应改动 `public/`、`functions/`、文档；不应出现 `.env`、`data/`、`node_modules`、视频素材。
- 合并后不会自动上线，必须部署（见上一节）。

### 公开之后要接受的暴露面

以下内容现在对所有人可见。都不是密钥，但属于内部信息：

- `wrangler.toml` 里的 D1 `database_id` 与 R2 `bucket_name`：没有账号权限拿不到数据，但暴露了资源标识。
- `functions/api/*` 的全部接口路径、参数、签到与管理员会话机制：等于把后台结构摊开。
- `修改记录…md` 与审计清单：能看到历史改动和已修/未修的问题。

口令与 Turnstile secret 只存在 Cloudflare 环境变量里，仓库里没有。哪天想收回这些信息，把仓库改回私有即可（已经 Fork 出去的公开副本会继续存在，这是 fork 的固有限制）。

### 关于两份目录

| 目录 | 作用 |
| --- | --- |
| `E:\桌面\杂项\新起点电视台\网站` | 实际开发与部署用的目录，含视频素材（240 MB）与本地 `data/`；它自己另有一套 git 历史，**不连 GitHub** |
| `E:\桌面\杂项\新起点电视台\网站-github` | 只有源码的干净副本，remote 指向 GitHub 仓库；推送从这里走 |

日常改代码在 `网站`，改完用 `工具脚本\_sync_github.ps1` 同步到 `网站-github` 再 push。
别人在 GitHub 上改完、你合并之后，要反过来把 `网站-github` 拉下来、覆盖回 `网站` 里对应的源码文件，否则下次从 `网站` 同步会把别人的改动盖掉。

### 提交前固定做三件事

- 语法检查：抽 `public/admin.html` 最大 `<script>` 跑 `node --check`；`functions/api/*.js` 复制成 `.mjs` 跑 `node --check`
- 重新生成演示页：`工具脚本\_mk_demo.py`，锚点断言必须全过
- 改动追加到 `修改记录-306之后改动-20261117.md`，然后升 build 号、部署、`/api/health` 确认

不要提交 `data/`（本地 sqlite 与值日照片）、`node_modules/`、`.wrangler/`、视频素材与成片。
