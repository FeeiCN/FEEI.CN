#!/bin/sh
# Compare the public HTTPS response with the origin and local monitoring state.
set -eu
if [ "$#" -ne 0 ]; then
    echo "Usage: ${0##*/}" >&2
    exit 2
fi
curl -sS --max-time 10 -o /dev/null -H 'Accept-Encoding: br, gzip' \
    -w 'public feei.cn status=%{http_code} HTTP/%{http_version} TTFB_s=%{time_starttransfer} bytes=%{size_download}\n' \
    https://feei.cn/ || echo 'Public check failed. Checking origin separately.'
exec /usr/bin/ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o UpdateHostKeys=no \
    -o ConnectTimeout=8 -o ForwardAgent=no -o ClearAllForwardings=yes \
    -o ServerAliveInterval=10 -o ServerAliveCountMax=2 \
    -p 10022 root@feei.cn 'bash -s' <<'REMOTE'
set -eu
if [ "$(hostname -s)" != wff ] || [ "$(id -u)" != 0 ]; then
    echo 'Unexpected host or account. Check the connection.' >&2
    exit 1
fi
printf 'wff  '
date -Is
grep '^PRETTY_NAME=' /etc/os-release
printf 'vCPU=%s  ' "$(nproc)"
rpm -q nginx || true
free -h | head -n 3
df -h / /data
python3 - <<'PY'
import json, re, subprocess, time
from pathlib import Path

current = Path('/data/wufeifei.com-site/current')
rev = current.resolve().name
print('release:', rev if re.fullmatch(r'[0-9a-f]{40,64}', rev) and current.is_dir() else 'check current link')
units = ['sshd', 'nginx', 'crond', 'feei-firewall', 'feei-health.timer',
         'feei-cache-assets.path', 'feei-cache-assets.timer', 'feei-media', 'feei-media-intake.path',
         'feei-photo-sizes.timer', 'feei-security-check.timer', 'feei-site-probe.timer']
for unit in units:
    r = subprocess.run(['systemctl', 'is-active', unit], timeout=5, capture_output=True, text=True)
    print(unit, r.stdout.strip() or 'unknown')
for domain in ['feei.cn', 'www.feei.cn', 'wufeifei.com', 'www.wufeifei.com']:
    r = subprocess.run(['curl', '-sSI', '--noproxy', '*', '--max-time', '5',
                        '--resolve', domain + ':443:127.0.0.1', '-o', '/dev/null',
                        '-w', '%{http_code}', 'https://' + domain + '/'], capture_output=True, text=True)
    print('origin', domain, r.stdout if not r.returncode else f'curl exit {r.returncode}')

def summary(label, path, keys):
    try:
        data = json.loads(Path(path).read_text())
        age = int(time.time() - data['time'])
        values = {k: data.get(k) for k in keys if isinstance(data.get(k), (int, float, bool))}
        if label == 'public-via-server' and isinstance(data.get('measurement_time'), (int, float)):
            values['measurement_age_s'] = int(time.time() - data['measurement_time'])
        if label == 'health':
            values['alert_count'] = len(data.get('alerts', []))
            for name, days in data.get('cert_days', {}).items():
                if name in ('feei.cn', 'agent.feei.cn', 'terminal.feei.cn', 'wufeifei.com') and isinstance(days, int):
                    print('cert_days', name, days)
        print(label, 'age_s', age, values)
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        print(label, 'status missing or unreadable')

summary('health', '/run/feei-health/state.json', ['cpu_pct', 'available_mib', 'manual_renewal_stage'])
summary('public-via-server', '/var/lib/feei-site-probe/summary.json',
        ['status', 'consecutive_failures', 'samples', 'failures', 'last_ttfb_ms', 'p75_ttfb_ms', 'alarm'])
summary('security', '/var/lib/feei-security/status.json',
        ['packages', 'advisories', 'important', 'overdue', 'kernel_pending', 'managed_heic', 'unmanaged_media_tools'])
summary('intake', '/data/feei-media/control/status.json', ['pending', 'oldest', 'errors', 'moved'])
summary('media', '/data/feei-media/state/health.json',
        ['indexed', 'queued', 'oldest', 'retry', 'held', 'index_errors', 'missing_watches', 'worker_error'])
PY
REMOTE
