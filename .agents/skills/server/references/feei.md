# FEEI.CN 生产服务器

2027-01-01（北京时间）核对过 SSH、源站、systemd 和部署工作流。地址与登录命令见[服务器清单](../SKILL.md)。公网 SSH 端口为 `10022`，机器内部 sshd 监听 `22`。登录后核对 `hostname -s` 为 `wff`、`id -u` 为 `0`。此前通过腾讯云 DNSPod 管理域名解析。

[只读巡检脚本](../scripts/feei-status.sh)检查源站响应、服务、磁盘、发布版本和监控摘要。公网访问从客户端另测，避免把源站响应当成公网结果。

## 站点、域名与证书

| 对象 | 位置和核对方法 |
| --- | --- |
| 主站 | Nginx 静态托管 Docusaurus。主配置 `/etc/nginx/nginx.conf`，主站和旧域名都在 `/etc/nginx/conf.d/wufeifei.com.conf`。配置检查用 `nginx -t`。 |
| 日志 | `/var/log/nginx/feei.cn.access.log`、`/var/log/nginx/feei.cn.error.log`。按时间、状态码或目标服务过滤，避免输出完整 URL 和查询参数。 |
| 证书 | Certbot 管理 Let's Encrypt 证书。`/etc/cron.d/certbot-renew` 每天 03:17 执行续期检查。部署钩子 `/etc/letsencrypt/renewal-hooks/deploy/45-feei-nginx` 检查配置后重载 Nginx。 |
| 续期差异 | 核对时 `feei.cn`、`agent.feei.cn` 和 `terminal.feei.cn` 使用 webroot。`wufeifei.com` 使用手动 DNS 验证，续期配置里没有自动验证钩子。处理到期问题时单独确认旧域名续期结果。 |
| 其他子域名 | `agent.feei.cn.conf` 和 `terminal.feei.cn.conf` 分别代理本机 8080 和 8001。核对时这两个端口没有监听，配置和证书仍在。 |

源站期望 `https://feei.cn/` 返回 200，`www.feei.cn`、`wufeifei.com`、`www.wufeifei.com` 通过 HTTPS 301 跳转主站。核对时两个旧域名在源站跳转正常，本机公网访问均遇到连接重置。过去曾见接入商白名单提示，当前原因需结合 DNS、接入商和 Nginx 日志判断。

在服务器上用 `curl -sSI --noproxy '*' --resolve wufeifei.com:443:127.0.0.1 --max-time 8 https://wufeifei.com/` 保留域名和证书校验，直接检查源站。在本地用 `curl -sSI --max-time 8 https://wufeifei.com/` 检查公网。两个结果分开报告。

## 发布与文件位置

- 仓库 `FeeiCN/FEEI.CN`。主流程由 `.github/workflows/check.yml` 的「网站严格检查」调用 `deploy.yml`。在调用方运行里找 `publish / deploy` → `Deploy on server`，另查手动运行的「网站部署」。日志中 `[deploy-scope]` 区分页面构建与数据更新，`[deploy-timing]`、`[split-timing]`、`[incremental-ssg]` 分别记录各阶段耗时、编译耗时、页面重用情况。
- 核对时服务器从 `main` 拉取到 `/data/wufeifei.com`，在服务器上构建。本地压缩上传做过测速，未切换为正式发布方式。工作流可能更新共享数据后跳过页面构建。
- 站点目录 `/data/wufeifei.com-site`。发布版本在 `releases/<提交 SHA>`，Nginx 读取 `current` 软链接。用 `readlink -f /data/wufeifei.com-site/current` 判断实际页面版本。构建缓存为 `build-cache/`，部署锁为 `.deploy.lock`。锁文件存在不代表锁被占用。不要直接编辑发布产物。
- `current/{data,media,music}` 分别链接到 `/data/wufeifei-assets/` 下的同名目录。按年月组织的日记媒体由 Nginx 单独映射，排查照片时看下节。
- 旧 WordPress 目录 `/var/www/feei.cn` 已链接到 `/data/feei-private-archive/feei.cn-wordpress-20261231`。它是同机历史归档，不能当作异机备份。

## 照片和视频

按“上传目录 → 私有队列 → 转换 → 公开成品 → 月度索引 → 日记页面”定位。跨年补传按拍摄时间归档，查上传月份和落盘月份。除非用户要求核对单个文件，优先用计数、时间和错误类别。

| 环节 | 对应位置 |
| --- | --- |
| 手机上传 | `/data/wufeifei-assets/media/YYYY/MM/`。接收成功后文件会移入私有队列，上传目录为空时还要看队列和索引。 |
| 接收与转换 | `feei-media-intake.path` 触发短时 `feei-media-intake.service` 检查文件是否已关闭。`feei-media.service` 以 `feei-media` 用户常驻，脚本 `/usr/local/sbin/feei-media`，每 5 分钟复查。接收服务空闲时可以是 inactive。 |
| 私有状态 | `/data/feei-media/control/status.json` 看接收，`state/health.json` 看积压、重试、隔离和索引错误，`state/media.sqlite3` 记录任务、去重与尺寸。上述相对路径均在 `/data/feei-media/` 下。 |
| 私有文件 | `/data/feei-media/{handoff,queue,work,hold,legacy}`。失败任务在 `hold/`，旧的截断 HEIC 和两段不完整视频在 `legacy/`。不得映射到公网。 |
| 公开成品 | `/data/feei-media/public/media/YYYY/MM/` 中的 WebP、MP4、`-poster.webp` 和 `index.json`，网址沿用 `https://feei.cn/media/YYYY/MM/`。日记组件 `src/components/DailyRecordPhotos.tsx` 按 `days[YYYY-MM-DD].files` 取记录。 |

排障可在服务器上查 `journalctl -u feei-media -u feei-media-intake --since "30 min ago" --no-pager`。旧的 `iphone-photo-webp-watch` 和 `iphone-video-mp4-watch` 已停用，避免两套监听器同时消费上传。保留现有规则，成品经解码、索引和源站 HTTP 验证后才清理上传源文件。检查重复时也要看是否已存在相同内容的成品。

## 系统与日常检查

- 核对时为 CentOS Stream 9，Asia/Shanghai，8 vCPU，约 7.5 GiB 内存、4 GiB 交换空间，根分区 55 GiB，独立 `/data` 分区 98 GiB。Nginx 软件包当时为 `1.20.1-33.el9`。
- `feei-health.timer` 每 30 秒触发 `/usr/local/sbin/feei-health`，摘要在 `/run/feei-health/state.json`，历史告警用 `journalctl -t feei-health`。看时间戳确认状态新鲜。静态文件缓存由 `feei-cache-assets.path` 和 `feei-cache-assets.timer` 触发 `/usr/local/sbin/feei-cache-assets`。
- SSH、Nginx 和 crond 均已启用。`feei-firewall.service` 加载 `/etc/nftables/feei-input.nft`。改动管理通道前区分公网端口和主机监听端口。
- 当时已停用 `open-webui`、`agent-canvas`、`cptr`、`php-fpm`、`mariadb`、`redis`、`zerotier-one`，ZeroTier 配置保留。整机重启和系统补丁按当前任务授权执行。
- [异机备份由 Mac mini 发起](macmini.md#异机备份)。源端 `/usr/local/libexec/feei-backup/source.py` 检查 `/data` 挂载，采集分区布局、软件包和服务清单，通过 SQLite 在线备份接口生成 `/var/lib/feei-backup/media.sqlite3`。恢复媒体任务时优先核验这份一致性副本，避免直接混用运行中的数据库和日志文件。若重新启用 MariaDB、Redis 或 PostgreSQL，要先补充对应的在线备份方法，脚本检测到这些服务运行时会停止。
