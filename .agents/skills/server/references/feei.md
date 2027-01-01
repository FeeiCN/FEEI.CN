# FEEI.CN 生产服务器

2027-01-01（北京时间）核对过 SSH、源站、systemd 和部署工作流。地址与登录命令见[服务器清单](../SKILL.md)。公网 SSH 端口为 `10022`，机器内部 sshd 监听 `22`。登录后核对 `hostname -s` 为 `wff`、`id -u` 为 `0`。此前通过腾讯云 DNSPod 管理域名解析。

[只读巡检脚本](../scripts/feei-status.sh)先从调用端访问公网首页，再登录服务器检查源站响应、服务、磁盘、发布版本和监控摘要。公网失败时仍要核对源站。

## 站点、域名与证书

| 对象 | 位置和核对方法 |
| --- | --- |
| 主站 | Nginx 静态托管 Docusaurus。主配置 `/etc/nginx/nginx.conf`，主站和旧域名都在 `/etc/nginx/conf.d/wufeifei.com.conf`。配置检查用 `nginx -t`。 |
| 日志 | `/var/log/nginx/feei.cn.access.log`、`/var/log/nginx/feei.cn.error.log`。按时间、状态码或目标服务过滤，避免输出完整 URL 和查询参数。 |
| 证书 | Certbot 管理 Let's Encrypt 证书。`/etc/cron.d/certbot-renew` 每天 03:17 执行续期检查。部署钩子 `/etc/letsencrypt/renewal-hooks/deploy/45-feei-nginx` 检查配置后重载 Nginx。 |
| 续期差异 | `feei.cn`、`agent.feei.cn` 和 `terminal.feei.cn` 使用 webroot。旧域名的公网 HTTP 验证曾失败，`wufeifei.com` 和 `www.wufeifei.com` 保留 DNSPod 手动验证。检查 `cert_days` 和 `manual_renewal_stage`，到期前 45、30、14、7、3、1 天分级提醒。提醒写入服务器日志和登录提示。续期后核对两个域名在源站实际送出的证书和到期日。 |
| 其他子域名 | `agent.feei.cn.conf` 和 `terminal.feei.cn.conf` 分别代理本机 8080 和 8001。核对时这两个端口没有监听，配置和证书仍在。 |

源站期望 `https://feei.cn/` 返回 200，`www.feei.cn`、`wufeifei.com`、`www.wufeifei.com` 通过 HTTPS 301 跳转主站。核对时两个旧域名在源站跳转正常，本机公网访问均遇到连接重置。过去曾见接入商白名单提示，当前原因需结合 DNS、接入商和 Nginx 日志判断。

在服务器上用 `curl -sSI --noproxy '*' --resolve wufeifei.com:443:127.0.0.1 --max-time 8 https://wufeifei.com/` 保留域名和证书校验，直接检查源站。在本地用 `curl -sSI --max-time 8 https://wufeifei.com/` 检查公网。两个结果分开报告。

## 传输与缓存验收

- 先用浏览器网络面板核实实际协议。HTTP/3 需要公网 UDP 443 能到达 Nginx，响应中的 `Alt-Svc` 只是提示。另测不能走 QUIC 的客户端是否仍能通过 HTTP/2 访问。调整前先验证安装包签名、旧版回退包和配置，切换时避开部署锁。
- 构建在页面样式处理完成后生成 `index.html.br`。对同一路由分别请求 `br`、`gzip`、`identity` 和 `br;q=0, gzip`，核对解压后的字节、`Content-Type`、`Vary`、ETag 和条件请求的 304。直接请求内部压缩文件应返回 404。检查首页、文章、图片与错误页的安全响应头，子级 `add_header` 可能覆盖上级继承。
- 确认资源 404 时，把脱敏统计与当前 HTML 的 `src`、`srcset` 和 `href` 逐项核对，再看上一版和缓存。缓存保留近期发布的哈希资源，无法补回已经消失的旧文件。不要把普通文本中的路径示例计作缺失引用。

## 发布与文件位置

- 仓库 `FeeiCN/FEEI.CN`。主流程由 `.github/workflows/check.yml` 的「网站严格检查」调用 `deploy.yml`。在调用方运行里找 `publish / deploy` → `Deploy on server`，另查手动运行的「网站部署」。日志中 `[deploy-scope]` 区分页面构建与数据更新，`[deploy-timing]`、`[split-timing]`、`[incremental-ssg]` 分别记录各阶段耗时、编译耗时、页面重用情况。
- 核对时服务器从 `main` 拉取到 `/data/wufeifei.com`，在服务器上构建。本地压缩上传做过测速，未切换为正式发布方式。工作流可能更新共享数据后跳过页面构建。
- 站点目录 `/data/wufeifei.com-site`。发布版本在 `releases/<提交 SHA>`，Nginx 读取 `current` 软链接。用 `readlink -f /data/wufeifei.com-site/current` 判断实际页面版本。构建缓存为 `build-cache/`，部署锁为 `.deploy.lock`。锁文件存在不代表锁被占用。不要直接编辑发布产物。
- `current/{data,media,music}` 分别链接到 `/data/wufeifei-assets/` 下的同名目录。按年月组织的日记媒体由 Nginx 单独映射，排查照片时看下节。
- 旧 WordPress 目录 `/var/www/feei.cn` 已链接到 `/data/feei-private-archive/feei.cn-wordpress-20261231`。它是同机历史归档，不能当作异机备份。

回滚演练用隔离目录和仅监听回环地址的 Nginx，在副本链接上依次指向当前版、上一版、当前版，比对实际响应和各版本磁盘文件。保持生产 `current` 不变。应用回滚、异机文件恢复和 SSH 失联后的主机救援分别验证。重启、调整启动策略或收紧唯一管理入口前，核对本次授权和独立恢复途径。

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

`feei-photo-sizes.timer` 驱动低优先级任务，按需在 `/data/feei-photo-sizes` 生成 360、720、1440 像素的 WebP，不放大小图。查看服务最近一次结果和日志中的总数。用浏览器核对 `currentSrc`，同时确认放大仍取原图、缺少缩略图时能回退、原图已撤下时不能再访问缩略图。更新 HEIC 工具后，以媒体服务账号用合成样本跑完整转换，检查实际加载的库和解码插件。只看软件包版本容易漏掉优先加载的本地旧库。

## 系统与日常检查

- 核对时为 CentOS Stream 9，Asia/Shanghai，8 vCPU，约 7.5 GiB 内存、4 GiB 交换空间，根分区 55 GiB，独立 `/data` 分区 98 GiB。Nginx 使用 AppStream 1.26。用 `systemctl show nginx -p ProtectSystem -p ProtectHome -p NoNewPrivileges` 核对隔离，改动后验证重载、日志和证书读取。
- `feei-security-check.timer` 每日刷新软件源，检查安全公告、内核待激活状态和媒体工具。巡检输出的 `important` 合并重要和严重公告，`overdue` 表示首次发现超过 72 小时。报告超过 36 小时未刷新会告警。安全公告为零时仍需单查系统基础包可用版本。
- `feei-site-probe.timer` 和 [Mac mini](macmini.md#状态与负载)每分钟检查公网首页，连续三次失败记录告警。每 15 分钟收一次完整响应，其余时间只查响应头。对照两端的 `status` 和 `consecutive_failures` 判断连通性。`samples`、`failures`、`p75_ttfb_ms` 只统计近 7 天的完整请求，区分最近检查与最近性能采样的时间。这两个探测点不能代表不同省份和运营商的用户体验。
- 公网和 SSH 同时超时时，对齐源站回环探测、外部请求记录、服务启动时间和异地巡检。连续两次性能采样成功也可能漏掉中间几分钟的中断。外部访问日志的空档只能作为线索，不能单凭它判定中断时长或原因。首字节耗时突然变长时，先拆分 DNS、TCP、TLS 和首字节各阶段，再判断是否要调整源站。
- `feei-health.timer` 每 30 秒触发 `/usr/local/sbin/feei-health`，摘要在 `/run/feei-health/state.json`，历史告警用 `journalctl -t feei-health`。看时间戳确认状态新鲜。静态文件缓存由 `feei-cache-assets.path` 和 `feei-cache-assets.timer` 触发 `/usr/local/sbin/feei-cache-assets`。
- SSH、Nginx 和 crond 均已启用。`feei-firewall.service` 加载 `/etc/nftables/feei-input.nft`。改动管理通道前区分公网端口和主机监听端口。
- 当时已停用 `open-webui`、`agent-canvas`、`cptr`、`php-fpm`、`mariadb`、`redis`、`zerotier-one`，ZeroTier 配置保留。整机重启和系统补丁按当前任务授权执行。
- [异机备份由 Mac mini 发起](macmini.md#异机备份)。源端 `/usr/local/libexec/feei-backup/source.py` 检查 `/data` 挂载，采集分区布局、软件包和服务清单，通过 SQLite 在线备份接口生成 `/var/lib/feei-backup/media.sqlite3`。恢复媒体任务时优先核验这份一致性副本，避免直接混用运行中的数据库和日志文件。若重新启用 MariaDB、Redis 或 PostgreSQL，要先补充对应的在线备份方法，脚本检测到这些服务运行时会停止。
