#!/usr/bin/env python3
"""Publish the fixed wallpaper files before handing the report to Issue delivery."""
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
from xml.etree import ElementTree

import automation_tasks as automation
from scheduled_issue_review import wallpaper_request

MEDIA = '/data/wufeifei-assets/media'
PUBLIC = 'https://feei.cn/media/weight-wallpaper'
NAMES = ('wallpaper.png', 'wallpaper.svg')


def command(args, **kwargs):
    return subprocess.check_output(args, stderr=subprocess.DEVNULL, **kwargs)


def publish(out, digests, recheck, connection):
    host, port, user, private_key = connection
    if (not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9.-]*', host)
            or not re.fullmatch(r'[0-9]{1,5}', port) or not 1 <= int(port) <= 65535
            or not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]*', user) or not private_key):
        raise ValueError('缺少有效的站点 SSH 配置')
    with TemporaryDirectory() as directory:
        key = Path(directory) / 'key'
        known_hosts = Path(directory) / 'known_hosts'
        key.touch(mode=0o600)
        key.write_text(private_key.rstrip() + '\n')
        known_hosts.write_bytes(command(['ssh-keyscan', '-T', '10', '-p', port, host]))
        options = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15',
                   '-o', 'ServerAliveInterval=10', '-o', 'ServerAliveCountMax=2',
                   '-o', 'IdentitiesOnly=yes', '-o', 'StrictHostKeyChecking=yes',
                   '-o', f'UserKnownHostsFile={known_hosts}', '-i', str(key)]
        target = f'{user}@{host}'
        ssh = ['ssh', *options, '-p', port, target]
        stage = command([*ssh, f'mktemp -d {MEDIA}/.weight-wallpaper.XXXXXXXX'], text=True).strip()
        if not re.fullmatch(re.escape(MEDIA) + r'/\.weight-wallpaper\.[A-Za-z0-9]{8}', stage):
            raise ValueError('服务器暂存路径格式无效')
        try:
            command(['scp', *options, '-P', port, *(str(out / name) for name in NAMES),
                     f'{target}:{stage}/'])
            recheck()
            manifest = ''.join(f'{digests[name]}  {name}\n' for name in NAMES)
            stage_arg = shlex.quote(stage)
            public_dir = f'{MEDIA}/weight-wallpaper'
            command([*ssh, f'set -eu; cd {stage_arg}; sha256sum -c --status; '
                     f'test ! -L {public_dir}; mkdir -p -m 755 -- {public_dir}; '
                     f'test ! -d {public_dir}/wallpaper.png; test ! -d {public_dir}/wallpaper.svg; '
                     f'chmod 644 -- {" ".join(NAMES)}; '
                     f'mv -fT -- wallpaper.png {public_dir}/wallpaper.png; '
                     f'mv -fT -- wallpaper.svg {public_dir}/wallpaper.svg'],
                    input=manifest.encode())
        finally:
            command([*ssh, f'rm -f -- {stage}/wallpaper.png {stage}/wallpaper.svg; rmdir -- {stage}'])


def verify_public(digests):
    for name in NAMES:
        url = f'{PUBLIC}/{name}'
        for attempt in range(4):
            try:
                served = command(['curl', '-q', '--fail', '--silent', '--max-time', '15',
                                  '--max-filesize', '20000000', '--header', 'Cache-Control: no-cache', url])
            except subprocess.CalledProcessError:
                served = b''
            if hashlib.sha256(served).hexdigest() == digests[name]:
                break
            if attempt == 3:
                raise ValueError(f'站点未返回本轮壁纸文件：{name}')
            time.sleep(3)


def main():
    connection = tuple(os.environ.pop('SERVER_' + name, '') for name in ('HOST', 'PORT', 'USER', 'SSH_KEY'))
    out = automation.ROOT / 'output'
    task = next(task for task in automation.tasks() if task['id'] == 'update-weight-wallpaper')
    if (os.environ.get('TASK_PROMPT_SOURCE') != task['prompt_source']
            or os.environ.get('TASK_DELIVERY') != task['delivery']):
        raise ValueError('壁纸交付参数与 workflow 不一致')
    result_path = out / 'result.json'
    result = json.loads(result_path.read_text())
    status, report = automation.validate_result(task, result, out)
    if status != 'completed':
        automation.deliver(task, out)
        return

    repo = automation.destination(task)
    meta_path = out / 'metadata.json'
    meta = json.loads(meta_path.read_text())
    if (meta.get('delivery_repository') != repo or meta.get('task_id') != task['id']
            or meta.get('run_url') != f"https://github.com/{repo}/actions/runs/{os.environ['GITHUB_RUN_ID']}"):
        raise ValueError('壁纸交付元数据与本轮运行不一致')
    for field in ('WALLPAPER_ARTIFACT_ID', 'GITHUB_RUN_ID'):
        if not re.fullmatch(r'[1-9][0-9]*', os.environ.get(field, '')):
            raise ValueError('缺少壁纸 Actions 下载附件或运行 ID')
    if set(result['artifacts']) != {f'output/{name}' for name in NAMES}:
        raise ValueError('壁纸产物必须为固定的两份图片')
    from PIL import Image
    with Image.open(out / 'wallpaper.png') as image:
        if image.format != 'PNG':
            raise ValueError('壁纸 PNG 格式无效')
        image.verify()
    if ElementTree.parse(out / 'wallpaper.svg').getroot().tag != '{http://www.w3.org/2000/svg}svg':
        raise ValueError('壁纸 SVG 格式无效')

    request = tuple(os.environ.get(name, '') for name in
                    ('REVIEW_ISSUE', 'REVIEW_COMMENT', 'REVIEW_REQUEST_DIGEST'))
    reply_to = meta.get('reply_to')

    def recheck():
        if any(request) or reply_to:
            if not all(request) or wallpaper_request(repo, *request) != reply_to:
                raise ValueError('壁纸原 Issue 或本人意见已变化，停止发布')

    recheck()
    digests = {name: hashlib.sha256((out / name).read_bytes()).hexdigest() for name in NAMES}
    publish(out, digests, recheck, connection)
    verify_public(digests)
    meta['wallpaper_public'] = {f'{PUBLIC}/{name}': digests[name] for name in NAMES}
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2))
    result['report_markdown'] = (
        f'{report}\n\n网站最新版：[PNG]({PUBLIC}/wallpaper.png) · [SVG]({PUBLIC}/wallpaper.svg)。'
        '这两个地址会随下一次发布更新，下载本轮文件可使用下方 Actions 附件。')
    result_path.write_text(json.dumps(result, ensure_ascii=False))
    automation.deliver(task, out)


if __name__ == '__main__':
    try:
        main()
    except (OSError, KeyError, subprocess.CalledProcessError, ValueError, ElementTree.ParseError) as error:
        detail = str(error) if type(error) is ValueError else '请核对产物、SSH 配置或站点状态'
        sys.exit(f'壁纸交付失败：{detail}')
