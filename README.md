# xqd-tv · 星海校园电视台后台

Cloudflare Pages + D1（单行 JSON 台账）+ R2（归档学年、值日照片）的校园电视台后台。

- 线上地址：https://xqd-tv.pages.dev
- 管理端 `public/admin.html`，成员端 `public/index.html`，签到页 `public/sign.html`
- 当前版本号写在 `public/admin.html` 的 `CLIENT_BUILD` 与 `functions/api/health.js` 的 `build`，发布后 `/api/health` 会返回它

## 目录

| 路径 | 说明 |
| --- | --- |
| `public/` | 前端与静态资源；`admin.html` 是主后台（含全部前端逻辑与样式） |
| `public/demo-*.html` | 由 `工具脚本/_mk_demo.py` 生成的纯内存演示页，用来本地看界面 |
| `functions/api/` | Pages Functions：台账读写、签到、值班、报告、冷学年归档等 |
| `工具脚本/_mk_demo.py` | 从 `admin.html` / `index.html` 生成演示页，锚点断言失败会退出 |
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

## 部署

```powershell
npx wrangler pages deploy public --project-name xqd-tv --branch=main --commit-dirty=true
```

部署后确认：

```powershell
Invoke-RestMethod "https://xqd-tv.pages.dev/api/health?t=<随机数>"
```

需要 `ok:true`、`build` 是新版本号、`r2:true`、`rows:1`。

## 密钥与环境变量

仓库里不含任何口令和密钥。以下都配在 Cloudflare Pages 项目的环境变量里（本地开发放 `.env`，已被 `.gitignore` 忽略）：

- `ADMIN_KEY`：管理员口令
- `TURNSTILE_SECRET`：人机验证 secret（`ALLOW_NO_TURNSTILE=1` 时不启用）
- D1 / R2 通过 `wrangler.toml` 的 binding 绑定，不需要单独密钥

`.env.example` 只是模板，可以提交；`.env` 绝对不要提交。

## 协作约定

- `main` 只接受 Pull Request，改动先在自己分支上验证。
- 提交前至少做三件事：语法检查（`node --check`）、重新生成演示页（`_mk_demo.py` 锚点全过）、把改动追加到修改记录。
- 不要提交 `data/`（本地 sqlite 与值日照片）、`node_modules/`、`.wrangler/`、视频素材与成片。
