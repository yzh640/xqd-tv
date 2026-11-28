# xqd-tv · 星海校园电视台后台

Cloudflare Pages + D1（单行 JSON 台账）+ R2（归档学年、值日照片）的校园电视台后台。

- 线上地址：https://xqd-tv.pages.dev
- 代码仓库：https://github.com/yzh640/xqd-tv（私有）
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

## 部署（重要：合并不会自动上线）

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

## 协作流程（免费私有仓库的做法）

这个仓库是 GitHub 免费账号下的私有仓库，**分支保护规则（Branch protection）在免费私有仓库里开不了**，所以不能靠规则拦住别人直推。用下面这套替代，效果一样：

1. **邀请协作者时权限选 Read**（Settings → Collaborators → Add people → Read）。
   Read 权限的人没有本仓库的写权限，推不动 `main`，只能 fork 出去改。
2. **对方在自己账号下 fork**：打开 https://github.com/yzh640/xqd-tv → 右上 Fork（私有仓库的 fork 也是私有的，只有双方可见）。
3. **对方在 fork 里开分支、改文件、提交**（网页上直接编辑也行）。
4. **从 fork 发 PR**：回到 yzh640/xqd-tv → Pull requests → New pull request → `compare across forks`，base 选 `yzh640/xqd-tv:main`，head 选对方 fork 上的分支。
5. **合并前看 diff**：确认只动了预期文件（`public/`、`functions/`、文档），没有碰 `.env`、`data/`、`node_modules`、视频素材。
6. **合并后立刻部署**：合并只是代码进了仓库，界面不会变。由站长（或让豆包）执行：

   ```powershell
   # 1. 把 GitHub 上的改动拉到同步副本
   cd "E:\桌面\杂项\新起点电视台\网站-github"
   git pull origin main
   # 2. 把副本同步回网站目录（部署用的那份），再部署
   # 3. 跑检查 → 升 build 号 → 部署 → /api/health 确认
   ```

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
