# 局域网 Mac mini

2027-01-01 核对时机型标识为 `Mac16,10`。地址与登录命令见[服务器清单](../SKILL.md)。登录后用 `scutil --get LocalHostName` 和 `id -un` 核对主机名 `macmini` 和账号 `feei`。

## 局域网连接

- 只问能否访问时，在发起连接的 Mac 上依次检查 `dscacheutil -q host -a name macmini.local`、`ping -c 3 macmini.local` 和 `nc -G 3 -vz macmini.local 22`。分别报告解析、网络和端口结果，端口通不代表已登录。
- 域名可解析却立即报 `No route to host` 时，检查是否在同一局域网，再查发起连接的应用在「系统设置 → 隐私与安全性 → 本地网络」中的权限。此前 Orca 曾被系统拒绝访问局域网，诊断结果为 `Local network prohibited`。

## 状态与负载

登录后，用户级 LaunchAgent `cn.feei.site-probe` 每 15 分钟用 HTTPS 访问主站首页。`macmini-status.sh` 从 `~/Library/Application Support/feei-site-probe/summary.json` 读取近 7 天的成功请求 TTFB 第 75 百分位和失败数。机器休眠或用户没有登录时可能缺测。与[公网服务器的采样](feei.md#系统与日常检查)对照时先看样本数和距最后采样的秒数。

[只读巡检脚本](../scripts/macmini-status.sh)检查唤醒时间、负载、CPU 空闲率、交换空间、磁盘余量、桌面和后台进程启动时间，并在远端访问 Netdata。检查时保留休眠、FileVault 和服务配置。

- **负载偏高**时，在远端用 `iostat -w 2 -c 6` 查看后五次采样，配合 `ps -Acr -o pid,%cpu,time,comm | head -12` 区分持续占用与短时启动。Netdata 的历史负载可在 Mac mini 本机查询 `curl --noproxy '*' -fsS --max-time 5 'http://127.0.0.1:19999/api/v1/data?chart=system.load&after=-900&points=30&format=json'`。按返回的时间和字段名读数，缺失的数据不能按零处理。
- **刚唤醒或解锁**时，对照 `sysctl kern.waketime`、服务启动时间与事件附近的系统日志。2027-01-01 解锁 FileVault 后，内核记录了 `userspace reboot`，随后桌面、Spotlight 索引和 Biome 同步进程集中启动，负载在几分钟内回落。再次遇到高负载要重新取证，不能仅凭 `uptime` 推断后台服务连续在线。
- **数据同步异常**时，核对 `.github/workflows/macnimi-data-sync.yml` 的 `sync` 作业。Runner 标签确实拼作 `macnimi`，SSH 主机名仍为 `macmini.local`。`Runner.Listener` 是监听进程，空闲时可以没有 `Runner.Worker`。结合 GitHub 上的 Runner 在线状态、作业排队与运行结果判断同步是否成功。

## 异机备份

Mac mini 的用户级 LaunchAgent `cn.feei.backup` 在北京时间每天 04:30 启动。登录、挂载磁盘和每小时也会检查是否漏跑。重启后须先登录 `feei`。MacBook Pro 无需在线。

- **范围**　通过现有 SSH 连接从 [FEEI.CN](feei.md) 备份 `/` 和 `/data` 的持久文件，包括系统配置、网站、媒体、历史归档和关停的数据库。排除虚拟文件系统、临时目录和源端 `excludes` 列明的缓存及构建产物。文件在运行中采集，无法保证跨文件同一时刻的一致性。裸机恢复还需准备分区和引导环境。
- **存储**　FEEI Backup 核对外置盘卷标识后使用 `/Volumes/Data/FEEI.CN-backups/origin`。源端只能通过本轮专用的 SSH 套接字追加加密数据。恢复密钥按本人要求只保存在 mini 内置盘私有目录，丢失后外置盘无法独立恢复。不要打印、复制密钥或在外置盘旁保存密钥。
- **验证**　每次备份检查仓库结构，抽取系统版本、分区表、媒体状态和 SQLite 一致性副本到临时目录恢复，执行数据库完整性检查。通过验证后才标记 `feei-verified`，按最近 14 个日版本、8 个周版本和 12 个月版本保留，周日回收无引用数据。保留周期可重叠。
- **排查**　先运行[巡检脚本](../scripts/macmini-status.sh)。在 mini 上用 `launchctl print "gui/$(id -u)/cn.feei.backup"` 核对调度。任务目录为 `~/Library/Application Support/feei-backup`，`scheduler.json` 记录调度，`status.json` 记录最近尝试，`last-success.json` 记录最近验证成功的版本。缺少成功记录或超过 36 小时应排查。等待授权时，在 mini 的「隐私与安全性 → 文件与文件夹」核对 FEEI Backup 的可移动宗卷权限。盘未挂载或标识不符时不改写其他路径。
- **恢复**　先核对目标卷、日期和已验证版本。使用 mini 的 Restic 和内置盘密钥文件，在有外置盘权限的会话中用 `snapshots --host wff --tag feei-verified` 选定快照，先用 `restore <快照ID> --target <新建的隔离目录> --verify` 验证所需文件。涉及生产覆盖、服务切换或清理时另行确认。
