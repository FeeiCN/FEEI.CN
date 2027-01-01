#!/bin/sh
set -eu
if [ "$#" -ne 0 ]; then
    echo "Usage: ${0##*/}" >&2
    exit 2
fi

export LC_ALL=C
if [ "$(uname -s)" != Darwin ] ||
    [ "$(/usr/sbin/scutil --get LocalHostName)" != MacBook-Pro ] ||
    [ "$(/usr/sbin/sysctl -n hw.model)" != MacBookPro18,4 ] ||
    [ "$(/usr/bin/id -un)" != feei ]; then
    echo 'Unexpected local MacBook Pro or account. Check the execution host.' >&2
    exit 1
fi

printf 'feei@MacBook-Pro  '
date '+%F %T %z'
printf 'macOS %s\n' "$(sw_vers -productVersion)"
sysctl hw.model machdep.cpu.brand_string hw.logicalcpu hw.perflevel0.physicalcpu hw.perflevel1.physicalcpu hw.memsize vm.swapusage
/usr/sbin/system_profiler SPDisplaysDataType | awk '/Chipset Model:|Total Number of Cores:/ {print "GPU", $0}'
uptime
top -l 2 -s 1 -n 0 | awk '/^CPU usage:/ {cpu=$0} END {if (cpu) print cpu; else print "CPU sample unavailable"}'
/usr/sbin/diskutil info /System/Volumes/Data | awk '/Container (Total|Free) Space:/ {print $1, $2, $3, $4, $5}'
/bin/launchctl print-disabled system | awk '
    /"com.openssh.sshd"/ {state=$NF}
    END {print "com.openssh.sshd", (state ? state : "unknown")}'
if sockets=$(/usr/sbin/netstat -an -p tcp); then
    printf '%s\n' "$sockets" | awk '$6=="LISTEN" && $4~/\.22$/ {n++} END {print "TCP 22 listeners", n+0}'
else
    echo 'TCP 22 listener count unavailable'
fi
