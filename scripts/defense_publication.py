"""Seal a reviewed defense draft, build it read-only, then publish the identical files."""
import argparse
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
from zoneinfo import ZoneInfo

import conversation as core
import issue_conversation as delivery
import security_knowledge as knowledge

TASK = knowledge.DEFAULT
DELIVERY = 'security-docs'
SECURITY = Path('docs/01-网络安全/01-网络空间安全')
SYSTEM = SECURITY / '03-安全体系'
CHAPTERS = {SYSTEM / name for name in (
    '02-风险发现治理', '03-风险防御对抗', '03-风险防御对抗/AI系统安全', '04-安全实战检验', '05-安全框架研究')}
THREATS = SECURITY / '01-安全威胁'
CHAPTERS.update({THREATS / '01-历史攻击事件', SECURITY / '02-安全组织'})
TECHNIQUES = THREATS / '02-攻击技术'
THREAT_GUIDE = THREATS / '01-安全威胁.md'
EXISTING = {THREAT_GUIDE} | {SECURITY / name for name in (
    '安全原理.md', '安全目标.md', '人工智能安全.md',
    '安全体系设计.md', '安全效果与持续演进.md', '02-安全组织/AI风险治理.md')}
ROOT = Path(__file__).resolve().parents[1]


def git(root, *args):
    return subprocess.check_output(['git', *args], cwd=root, text=True).strip()


def guide_for(path):
    if path.is_relative_to(TECHNIQUES):
        return THREAT_GUIDE
    return path.parent / (path.parent.name + '.md')


def check_paths(root, files):
    if not 1 <= len(files) <= 4:
        raise ValueError('每轮最多四个安全文档，含新文入口')
    for name in files:
        path = Path(name)
        technique = (path.parent.is_relative_to(TECHNIQUES) and path.parent != TECHNIQUES
                     and all(not part.startswith(('.', '_')) for part in path.relative_to(TECHNIQUES).parts))
        if (path.parent not in CHAPTERS and path not in EXISTING and not technique
                or not re.fullmatch(r'\w[\w .、（）()-]*\.md', path.name)
                or path.name.startswith('_') or not (root / path.parent).is_dir()):
            raise ValueError('自动写入只接受安全建设指定目录内的普通 Markdown 文件')
        core.target_path(root, name)


def check_scope(root, draft):
    files = core.files_mapping(draft['files'])
    check_paths(root, files)
    if core.baselines(root, files) != draft['baseline']:
        raise ValueError('目标文件已变化，需要在新基线上重新审稿')
    if any(draft['baseline'][k] == digest for k, digest in draft['file_hashes'].items()):
        raise ValueError('稿件包含无变化的文件')
    new = [Path(k) for k, v in draft['baseline'].items() if v is None]
    if new:
        article = new[0]
        guide = guide_for(article)
        if (len(new) != 1 or article == guide
                or str(guide) not in files):
            raise ValueError('新文章须同时补充所属目录的既有导读页')

    return files


def embeds(source):
    return [line for line in source.splitlines() if re.search(r'<[/!?a-zA-Z]', line)]


def check_markup(meta, text, original):
    if ('mdx' in meta or embeds(text) != embeds(original) or 'sidebar_badge' in meta or '@include' in text
            or re.search(r'(?i)^(?:import|export)\s|\b(?:javascript|vbscript|data)\s*:', text, re.M)):
        raise ValueError('自动发布仅限普通 Markdown，不支持演讲、嵌入代码、HTML 或外部文件包含')


def publication_day(meta):
    return datetime.fromisoformat(meta['prepared_at']).astimezone(ZoneInfo('Asia/Shanghai')).date().isoformat()


class RevisionRequired(ValueError):
    """A correctable manuscript error safe to return to the revision stage."""


def publication_feedback(root, result, meta):
    files = core.files_mapping(result['files'])
    try:
        check_content(root, files, publication_day(meta))
    except RevisionRequired as error:
        return f'未通过固定检查。{error}。修订后须重新审稿。'
    return ''


def check_content(root, files, today):
    import yaml

    for name, text in files.items():
        # The SK Telecom incident's public slug shares the API key prefix.
        scan = text.replace('](/sk-telecom-usim-data-theft-incident)', '](/incident)')
        if re.search(r'-----BEGIN [^-]*PRIVATE KEY-----|\b(?:github_pat_|gh[pousr]_|sk-)[A-Za-z0-9_-]{16,}', scan):
            raise ValueError('稿件可能含敏感信息')
        path = root / name
        front, _, body = text.partition('\n---\n')
        try:
            meta = yaml.safe_load(front[4:])
        except yaml.YAMLError as error:
            raise RevisionRequired(f'{name} 的 YAML 文件头格式无效') from error
        if not isinstance(meta, dict) or not front.startswith('---\n') or not body.strip():
            raise RevisionRequired('稿件缺少文件头或正文')
        original = path.read_text() if path.exists() else ''
        try:
            check_markup(meta, text, original)
        except ValueError as error:
            raise RevisionRequired(f'{name} {error}。原有嵌入行须逐行保留，新增折叠内容改用普通 Markdown 小标题') from error
        if path.exists():
            old_front, old_body = original.split('\n---\n', 1)
            if front != old_front or body.strip() == old_body.strip():
                raise RevisionRequired(f'{name} 须逐字保留原文件头，包括字段顺序和空白，正文须有实质变化，不新增 revision_note')
            headings = set(re.findall(r'^#{1,6} .+$', old_body, re.M))
            if not headings.issubset(body.splitlines()):
                raise RevisionRequired('自动融入须保留原有章节')
        else:
            allowed = {'slug', 'title', 'sidebar_label', 'icon', 'description', 'published_at'}
            if path.parent == root / THREATS / '01-历史攻击事件' and 'sidebar_position' in meta:
                years = re.match(r'^(\d{4})(?:[-—–](\d{4}))?', path.name)
                year = int(years[2] or years[1]) if years else 0
                if (not 1900 <= year <= int(today[:4]) or type(meta['sidebar_position']) is not int
                        or meta['sidebar_position'] != -year):
                    raise RevisionRequired('事件排序须使用文件名中最近事件年份的负整数')
                allowed.add('sidebar_position')
            if set(meta) - allowed:
                raise RevisionRequired(f'{name} 文件头只允许以下字段：{", ".join(sorted(allowed))}')
            slug, icon = meta.get('slug'), meta.get('icon')
            if not isinstance(slug, str) or not re.fullmatch(r'/[a-z0-9]+(?:-[a-z0-9]+)*', slug):
                raise RevisionRequired(f'{name} 的 slug 须以 / 开头，使用小写英文、数字和连字符')
            if str(meta.get('published_at')) != today:
                raise RevisionRequired(f'{name} 的 published_at 须为 {today}（任务准备时的上海日期）')
            if (not isinstance(icon, str) or not re.fullmatch(r'[a-z0-9-]+', icon)
                    or not (root / 'src/components/ItsHoverIcon/icons' / (icon + '.tsx')).is_file()):
                raise RevisionRequired(f'{name} 的 icon 须使用 src/components/ItsHoverIcon/icons 下已有的图标名，省略 .tsx')
            guide = root / guide_for(Path(name))
            link = '](' + meta['slug'] + ')'
            if not guide.is_file() or link not in files.get(str(guide.relative_to(root)), '') or link in guide.read_text():
                raise RevisionRequired('导读页必须新增指向文章稳定地址的链接')


def seal(result, meta, out, root):
    from run_automation_task import MAX_REVISIONS, digest, review_ready

    writing = out / 'writing'
    goal = json.loads((writing / 'goal.json').read_text())
    index = goal['selected_version']
    if (goal['task_id'] != TASK or goal['state'] != 'ready' or type(index) is not int
            or not 0 <= index <= MAX_REVISIONS or meta['commit'] != git(root, 'rev-parse', 'HEAD')):
        raise ValueError('安全研究稿未通过独立审稿或执行版本已变化')
    candidate = json.loads((writing / f'draft-{index}.json').read_text())
    review = json.loads((writing / f'review-{index}.json').read_text())
    if (candidate['status'] != 'completed' or digest(candidate) != digest(result)
            or candidate['sources'] != result['sources']
            or not review_ready(review, candidate, TASK) or result['artifacts']):
        raise ValueError('交接版本与审稿结果不一致')
    files = core.files_mapping(result['files'])
    check_paths(root, files)
    draft = core.draft_version(TASK, result['files'], core.git_baselines(meta['commit'], files, root), meta['commit'])
    check_scope(root, draft)
    check_content(root, files, publication_day(meta))
    number = meta.get('historical_issue')
    if number is not None:
        knowledge.check_historical_target(number, files, draft['baseline'])
        if (knowledge.lane() != 'security-knowledge-integration' or not knowledge.historical_issue(number)):
            raise ValueError('历史议题状态变化，停止交接')
    directory = Path(os.environ['RUNNER_TEMP']) / 'defense'
    directory.mkdir()
    payload = json.dumps({'run': os.environ['GITHUB_RUN_ID'], 'attempt': os.environ['GITHUB_RUN_ATTEMPT'],
                          'draft': draft, 'historical_issue': number}, ensure_ascii=False).encode()
    (directory / 'draft.json').write_bytes(payload)
    return hashlib.sha256(payload).hexdigest()


def deliver(result, meta, out, root):
    import continuous_improvement as goals
    from run_automation_task import digest

    status = result['status']
    duplicate = status == 'completed' and (
        digest(result) in meta['report_fingerprints']
        or knowledge.fingerprint(result) in meta.get('published_fingerprints', []))
    if duplicate:
        status = 'no_update'
    preview = os.getenv('GOAL_PREVIEW') == 'true'
    if status == 'completed' and knowledge.lane() == 'security-event-alerts' and any(
            not (root / item['path']).is_file() for item in result['files']):
        raise ValueError('事件进展只能修订已有文章')
    if status == 'completed' and knowledge.lane() == 'security-knowledge-evolution':
        raise ValueError('月度复盘只保留反馈，不发布流程建议')
    if status == 'completed' and not preview:
        checksum = seal(result, meta, out, root)
        with open(os.environ['GITHUB_OUTPUT'], 'a') as stream:
            stream.write(f'defense_digest={checksum}\n')
    meta['knowledge'] = knowledge.record(result, out, root)
    if meta.get('historical_issue'):
        meta['knowledge']['historical_issue'] = meta['historical_issue']
    meta.update(status=status, duplicate=duplicate, audit=result['audit'], sources=result['sources'],
                delivery_status='pending_validation' if status == 'completed' else status)
    if preview:
        meta['delivery_status'] = 'preview'
    (out / 'metadata.json').write_text(json.dumps(meta, ensure_ascii=False, indent=2))
    (out / 'report.md').write_text(result['report_markdown'])
    if goals.checkpoint(TASK, meta):
        with open(os.environ['GITHUB_OUTPUT'], 'a') as stream:
            stream.write('goal_record=true\n')
    label = {'completed': '审稿通过，等待构建验证', 'no_update': '没有实质增量', 'blocked': '本轮受阻'}[status]
    if preview:
        label = f'仅预览（{status}），未交接文稿或保存进度'
    with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as stream:
        stream.write(f'安全架构与防御创新 · {label}。未创建 Issue。\n')
    if status == 'blocked':
        raise ValueError('安全建设研究受阻，未提交文稿')


def stage(root, directory):
    payload = (directory / 'draft.json').read_bytes()
    if hashlib.sha256(payload).hexdigest() != os.environ['DEFENSE_DIGEST']:
        raise ValueError('交接文件摘要不符')
    envelope = json.loads(payload)
    if envelope['run'] != os.environ['GITHUB_RUN_ID'] or git(root, 'status', '--porcelain'):
        raise ValueError('运行来源或工作区状态异常')
    draft = core.validate_draft(TASK, envelope['draft'])
    files = check_scope(root, draft)
    delivery.apply_files({}, draft, root)
    delivery.verify_written(draft, root)
    git(root, '--literal-pathspecs', 'add', '--', *files)
    staged = set(git(root, 'diff', '--cached', '--name-only', '-z').rstrip('\0').split('\0'))
    if staged != set(files):
        raise ValueError('暂存文件与审稿范围不同')
    git(root, 'diff', '--cached', '--check')
    if envelope.get('historical_issue') is not None:
        number = envelope['historical_issue']
        knowledge.check_historical_target(number, files, draft['baseline'])
        draft['historical_issue'] = number
    return draft


def verify_entry(root, draft):
    new = next((key for key, before in draft['baseline'].items() if before is None), None)
    if not new:
        return
    guide = str(guide_for(Path(new)))

    def page(name):
        slug = re.search(r"""(?m)^slug:\s*['"]?(/[\w-]+)['"]?\s*$""", (root / name).read_text())
        if not slug:
            raise ValueError('无法确认构建页面地址')
        return slug[1], root / 'build' / slug[1][1:] / 'index.html'

    slug, article = page(new)
    _, index = page(guide)
    body = re.search(r'<article\b[^>]*>(.*?)</article>', index.read_text(), re.S)
    if (not article.is_file() or not body
            or not re.search(r"""<a\b[^>]*\bhref=['"]?""" + re.escape(slug) + r"""/?['"\s>]""", body[1])):
        raise ValueError('构建结果缺少新文章或导读正文链接')


def push_reviewed(root, base, draft):
    attempt = int(os.environ.get('PUBLISH_ROUND', '3'))
    if attempt not in (1, 2, 3):
        raise ValueError('无效的发布轮次')
    result = subprocess.run(['git', 'push', '--porcelain', 'origin', 'HEAD:refs/heads/main'],
                            cwd=root, text=True, stdout=subprocess.PIPE, env={**os.environ, 'LC_ALL': 'C'})
    if not result.returncode:
        return True
    rejected = re.search(r'^!\tHEAD:refs/heads/main\t\[rejected\] \((?:fetch first|non-fast-forward)\)$',
                         result.stdout, re.M)
    if not rejected or attempt == 3:
        result.check_returncode()
    git(root, 'fetch', '--no-tags', '--no-recurse-submodules', 'origin', 'refs/heads/main')
    latest = git(root, 'rev-parse', 'FETCH_HEAD')
    if latest == base or git(root, 'merge-base', base, latest) != base:
        raise ValueError('未确认 main 正常前进，停止发布')
    if core.git_baselines(latest, draft['baseline'], root) != draft['baseline']:
        raise ValueError('目标文件已变化，需要在新基线上重新审稿')
    with open(os.environ['GITHUB_OUTPUT'], 'a') as stream:
        stream.write('rebuild=true\n')
    with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as stream:
        stream.write(f'第 {attempt} 轮推送未写入。main 从 {base[:9]} 前进至 {latest[:9]}，'
                     f'目标文件未变，第 {attempt + 1} 轮将从最新 main 重新构建同一份审定稿。\n')
    return False


def run(mode, root, directory):
    base = git(root, 'rev-parse', 'HEAD')
    if mode == 'publish' and os.environ['CHECKED_BASE'] != base:
        raise ValueError('推送版本与验证基线不同')
    draft = stage(root, directory)
    if mode == 'verify':
        subprocess.run(['node', 'scripts/test_ai_navigation.mjs'], cwd=root, check=True)
        delivery.build(root, directory)
        verify_entry(root, draft)
        delivery.verify_written(draft, root)
        with open(os.environ['GITHUB_OUTPUT'], 'a') as stream:
            stream.write(f'base={base}\n')
        return
    if mode != 'publish' or os.environ['GITHUB_REF'] != 'refs/heads/main':
        raise ValueError('仅允许在 main 上执行已验证的发布')
    reference = ['-m', f"Fixes #{draft['historical_issue']}"] if 'historical_issue' in draft else []
    git(root, '-c', 'user.name=github-actions[bot]',
        '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
        'commit', '-m', '更新网络安全专题与防御实践', *reference, '-m', 'Security-Run: ' + os.environ['GITHUB_RUN_ID'])
    if not push_reviewed(root, base, draft):
        return
    commit = git(root, 'rev-parse', 'HEAD')
    with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as stream:
        stream.write(f"已推送 [`{commit[:9]}`](https://github.com/{os.environ['GITHUB_REPOSITORY']}/commit/{commit})，待网站检查与部署。\n")
        for name in draft['file_hashes']:
            stream.write(f'- `{name}`\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=('verify', 'publish'))
    run(parser.parse_args().mode, ROOT, Path(os.environ['RUNNER_TEMP']) / 'defense')
