#!/bin/sh
set -eu
if [ "$#" -ne 0 ]; then
    echo "Usage: ${0##*/}" >&2
    exit 2
fi

exec /usr/bin/ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o UpdateHostKeys=no \
    -o ConnectTimeout=8 -o ForwardAgent=no -o ClearAllForwardings=yes \
    -o ServerAliveInterval=10 -o ServerAliveCountMax=2 \
    -p 22 feei@macmini.local '/bin/sh -s' <<'REMOTE'
set -eu
export LC_ALL=C
if [ "$(/usr/sbin/scutil --get LocalHostName)" != macmini ] || [ "$(/usr/bin/id -un)" != feei ]; then
    echo 'Unexpected Mac mini host or account. Check the connection.' >&2
    exit 1
fi

printf 'feei@macmini  '
date '+%F %T %z'
printf 'macOS %s\n' "$(sw_vers -productVersion)"
sysctl hw.model hw.logicalcpu hw.memsize vm.swapusage
sysctl kern.waketime 2>/dev/null || echo 'Wake time unavailable'
uptime
top -l 2 -s 1 -n 0 | awk '/^CPU usage:/ {cpu=$0} END {if (cpu) print cpu; else print "CPU sample unavailable"}'
df -h /System/Volumes/Data
ps -Ac -o pid=,lstart=,comm= | awk '
    BEGIN { n=split("WindowServer netdata Runner.Listener Runner.Worker Orca", names) }
    NF==7 && (!($7 in pid) || $1 < pid[$7]) {
        pid[$7]=$1
        started[$7]=$2 " " $3 " " $4 " " $5 " " $6
    }
    END {
        for (i=1; i<=n; i++) {
            name=names[i]
            print name, (name in started ? "started " started[name] : "not observed")
        }
    }'
curl --noproxy '*' -sS --max-time 4 -o /dev/null -w 'Netdata load API HTTP %{http_code}\n' \
    'http://127.0.0.1:19999/api/v1/data?chart=system.load&after=-60&points=1&format=json' \
    || echo 'Netdata load API unavailable'
/usr/bin/python3 -I - <<'PY'
import datetime, json, pathlib, time

try:
    probe = json.loads((pathlib.Path.home() / 'Library/Application Support/feei-site-probe/summary.json').read_text())
    fields = ('status', 'consecutive_failures', 'samples', 'failures', 'last_ttfb_ms', 'p75_ttfb_ms', 'alarm')
    values = {k: probe[k] for k in fields if isinstance(probe.get(k), (int, float, bool))}
    if isinstance(probe.get('measurement_time'), (int, float)):
        values['measurement_age_s'] = int(time.time() - probe['measurement_time'])
    print('public-via-mini', 'age_s', int(time.time() - probe['time']), values)
except (OSError, ValueError, KeyError, TypeError, AttributeError):
    print('public-via-mini unavailable')

base = pathlib.Path.home() / 'Library/Application Support/feei-backup'
for file, fields in (
    ('scheduler', ('state', 'updated')),
    ('status', ('phase', 'updated', 'bytes_done', 'failure')),
    ('last-success', ('finished', 'restore_verified', 'verified_versions')),
):
    try:
        data = json.loads((base / (file + '.json')).read_text())
        summary = {k: data[k] for k in fields if k in data}
        if file == 'last-success':
            age = datetime.datetime.now().astimezone() - datetime.datetime.fromisoformat(data['finished'])
            summary['overdue'] = age.total_seconds() > 36 * 3600
        print('backup', file, json.dumps(summary, ensure_ascii=True))
    except (OSError, ValueError, KeyError, TypeError):
        print('backup', file, 'unavailable')
PY
REMOTE
