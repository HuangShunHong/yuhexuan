# 雨弦轻站

一个手写的个人博客 + 生活账本。Node.js + Express + EJS，数据存在本地 JSON 文件里，不依赖数据库，部署简单，备份就是复制 `data/` 目录。

![首页](docs/preview-home.jpg)

## 功能

**博客**

- 文章列表 / 详情（Markdown 渲染、自动目录、阅读进度）
- 标签、归档、站内搜索、RSS、sitemap
- 评论（登录后发言）、留言板
- 文章置顶、草稿、封面图、阅读量统计
- 深色 / 浅色主题，移动端适配

**账号**

- 注册 / 登录 / 退出，scrypt 密码哈希
- 角色：站长（管理员）/ 普通用户
- 个人资料、头像上传、修改密码
- 登录限流、CSRF 防护、HttpOnly + SameSite Cookie

**生活账本（每个用户独立）**

- 收入 / 支出记账，分类管理（可自定义）
- 月度汇总、结余、预算与进度
- 近 6 个月收支柱状图、支出构成
- 账单筛选、编辑、删除，导出 CSV

**后台**

- 站点概览、文章管理（Markdown 编辑器 + 实时预览 + 封面上传）
- 评论 / 留言管理、用户管理（角色、停用、删除）
- 站点设置：站名、标语、首页文案、关于页、ICP 备案号、注册与评论开关

**软考成绩监控（`/ruankao`）**

- 服务器后台定时抓取软考官网，识别 2026 年下半年成绩公告
- 命中后全站顶部提示，并可发送 QQ 邮件通知
- 页面可手动检测、暂停/开启、调整间隔、查看检测记录
- 邮件使用 QQ 邮箱 SMTP，需要在后台填入 16 位授权码（不是 QQ 密码）

**AI 旅行规划（`/travel`，登录后可用）**

- 输入目的地、天数、人数、预算、偏好和节奏，生成逐日行程（Markdown）
- 支持 DeepSeek / 通义 / OpenAI 等 OpenAI 兼容接口，Key 在「后台 → 旅行设置」配置
- 可选 SerpAPI 搜索真实网页作为参考
- 行程自动保存、可导出 `.ics` 日历；未配置 Key 时生成可预览的示例模板

**站内通知（`/notifications`）**

- 站长可在「后台 → 通知」一键发给全部用户，或搜索用户后精准发送
- 支持 Markdown，用户顶部铃铛显示未读数，可一键已读

**留言隐私（`/guestbook`）**

- 必须登录后才能留言
- 可选择公开 / 仅站长可见，可匿名
- 站长后台能看到全部留言（含匿名真实昵称和仅管理员留言），用户能在「我的留言」里看到自己发的

## 本地运行

需要 Node.js 18+（推荐 20 / 22）。

```bash
npm install
npm start
# 打开 http://127.0.0.1:3000
```

第一次打开会进入 `/setup` 初始化页面，创建站长账号即可。初始化会自动写入几篇示例文章和默认记账分类。

## 目录结构

```
server.js            启动入口
src/
  app.js             Express 应用、中间件、路由挂载
  db.js              JSON 数据层（原子写入）
  auth.js            scrypt 密码、签名 Cookie 会话、CSRF、限流
  models.js          数据查询与业务模型
  markdown.js        Markdown 渲染 + 目录抽取
  seed.js            初始化示例内容
  routes/            public / auth / admin / ledger / api
views/               EJS 模板
public/              静态资源（css / js / img / uploads）
data/                运行时数据（自动生成，勿提交）
scripts/             素材生成、截图、冒烟测试
deploy/              部署脚本与 Nginx 示例
```

## 部署到服务器（宝塔面板）

> 服务器：Ubuntu 20.04 · 已有宝塔面板 · 域名 `yuhexuan.cn`

### 1. 安装 Node.js

宝塔「软件商店」→ 搜「Node.js版本管理器」→ 安装 → 版本选 **v20 或 v22**。

### 2. 上传代码

宝塔「文件」→ 进入 `/www/wwwroot/` → 新建目录 `yuhexuan` → 上传项目压缩包 → 解压到该目录。

也可以直接在「终端」里操作：

```bash
cd /www/wwwroot
unzip yuhexuan-site.zip -d yuhexuan
cd yuhexuan
```

### 3. 安装依赖并启动

**方式 A：宝塔 Node 项目（推荐）**

宝塔「网站」→「Node 项目」→「添加 Node 项目」：

| 项目 | 填写 |
| --- | --- |
| 项目名称 | yuhexuan |
| 项目目录 | /www/wwwroot/yuhexuan |
| 启动选项 | server.js |
| 运行端口 | 3000 |
| 运行用户 | root |
| 绑定域名 | yuhexuan.cn, www.yuhexuan.cn |
| 开机自启 | 勾选 |

创建后宝塔会自动 `npm install`、启动进程并配置反向代理。

**方式 B：一条命令（systemd）**

```bash
cd /www/wwwroot/yuhexuan
bash deploy/install.sh
```

脚本会安装依赖、写入 `/etc/systemd/system/yuhexuan.service`、开机自启并启动在 3000 端口。

### 4. 配置反向代理

如果使用方式 B（或 Node 项目没有自动绑定域名），在宝塔「网站」→ `yuhexuan.cn` →「反向代理」→ 添加：

- 代理名称：`yuhexuan`
- 目标 URL：`http://127.0.0.1:3000`
- 发送域名：`$host`

或者直接使用 `deploy/nginx.conf.example` 里的配置。

### 5. HTTPS

宝塔「网站」→ `yuhexuan.cn` →「SSL」→「Let's Encrypt」→ 申请证书 → 开启「强制 HTTPS」。

### 6. 域名解析与备案

- 在阿里云 DNS 添加两条 A 记录：`@` 和 `www` 都指向 `120.27.150.214`。
- 国内服务器绑定域名需要完成 **ICP 备案**，否则 80/443 可能被拦截；备案通过前可以先用 `http://120.27.150.214:3000` 本地验证（记得在安全组放行 3000，验证完关闭）。

### 7. 初始化站点

浏览器打开 `https://yuhexuan.cn/setup`，创建站长账号（用户名、密码请记好），完成后会自动跳转后台。

## 运维

**查看日志**

```bash
journalctl -u yuhexuan -f        # systemd
# 或宝塔 Node 项目 → 日志
```

**重启**

```bash
systemctl restart yuhexuan
```

**备份**（数据都在 `data/` 和 `public/uploads/`）

```bash
bash deploy/backup.sh
# 生成 /www/backup/yuhexuan-时间.tar.gz
```

**升级代码**：覆盖 `src/`、`views/`、`public/`（不要覆盖 `data/`），然后 `systemctl restart yuhexuan`。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `DATA_DIR` | `./data` | 数据目录 |
| `SITE_URL` | `https://yuhexuan.cn` | RSS / sitemap 使用的站点地址 |

## 常见问题

**Q：打开是 502？**
反向代理没配好，或 Node 进程没启动。先 `curl http://127.0.0.1:3000` 确认本地能通，再检查 Nginx 代理地址。

**Q：上传图片失败？**
检查 `public/uploads` 目录是否有写权限；图片限制 3MB。

**Q：忘记密码？**
删除 `data/users.json` 里对应用户的记录会丢失账号，更稳妥的方式是停掉服务后用 Node 重置：

```bash
node -e "const a=require('./src/auth');const db=require('./src/db');const u=db.collection('users').find(x=>x.username==='yuhexuan');db.update('users',u.id,{passwordHash:a.hashPassword('新密码')});db.flush();console.log('ok')"
```

**Q：数据会不会丢？**
每次写入都会先写临时文件再原子替换。建议每天用宝塔「计划任务」跑一次 `deploy/backup.sh`。

## 技术说明

- 无数据库：`src/db.js` 提供集合式 JSON 存储，单进程写入，适合个人站点规模；后续要换 SQLite / MySQL 只需替换这一层。
- 会话：HMAC 签名的无状态 Cookie，重启服务不掉登录。
- 密码：Node 内置 `crypto.scrypt`，不引入 bcrypt 原生依赖。
- 安全：CSRF Token、登录限流、HttpOnly/SameSite Cookie、CSP、输入长度限制、Markdown 禁用原始 HTML。

## 后续可以加

- 相册 / 书单 / 友链页面
- 账本图表按年查看、导入账单
- 文章定时发布、草稿预览链接
- 邮件通知、评论审核
- 图片压缩与 WebP

—— 愿你我都在自己的节奏里，慢慢生长。
