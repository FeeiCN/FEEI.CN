# 本地服务器 MacBook Pro

这台 Mac 用于开发、构建和管理另两台服务器。配置与局域网地址见[服务器清单](../SKILL.md)。2027-01-01 核对时，系统远程登录已关闭，TCP 22 未监听。在这台 Mac 的项目目录中直接运行[只读巡检脚本](../scripts/macbook-status.sh)，无需 SSH。

## 身份与访问

- 核对 `scutil --get LocalHostName` 为 `MacBook-Pro`、`sysctl -n hw.model` 为 `MacBookPro18,4`、`id -un` 为 `feei`。身份不符时停止本机检查，报告当前环境无法核验该机。
- Wi-Fi 地址可能变化。需要核对时用 `ipconfig getifaddr en0` 查看当前地址。脚本分别检查系统 SSH 服务开关和 TCP 22 监听状态，局域网可达性需从另一台设备验证。巡检不启用远程登录。

## 资源对比

- 比较 CPU 时，在两台 Mac 上运行 `iostat -w 1 -c 6`，在 FEEI.CN 上运行 `vmstat 1 6`。略过第一组累计值，取后五组 `id` 的平均值，用 100% 减去它得到非空闲占比。短时占用仅反映当时的任务，比较构建速度需使用相同版本和缓存条件。
- 用 `diskutil info /System/Volumes/Data` 查看 APFS 容器总量和可用空间。同一容器的多个卷共享空间，只计一次。构建前后对比时注明采样时间。
