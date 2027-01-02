"""Check trusted instructions only. Never scan user records as prompt rules."""
from collections import Counter
import re


def duplicates(body):
    sentences = (s.strip() for s in re.split(r'[。！？\n]', body))
    return [s for s, count in Counter(sentences).items() if len(s) >= 18 and count > 1]


def validate(lane, phase, body, skills):
    def fail(reason):
        raise ValueError(f'{lane}/{phase} {reason}')

    if not body.strip() or re.search(r'<!-- (task-prompt|writing-stage|automation-prompt):', body):
        fail('提示词为空或混入了其他阶段标记')
    for sentence in duplicates(body):
        sources = [p.name for p in sorted(skills.glob('*.md')) if sentence in p.read_text()]
        fail(f'重复指令「{sentence}」来自 {"、".join(sources) or "执行脚本"}')
    online = re.search(r'主动联网|必须联网|独立检索并打开', body)
    offline = re.search(r'禁止联网|不要访问网页|仅使用下方提供', body)
    if lane in {'personal-health-trend-research', 'weekly-reading-review'} and re.search(
            r'每轮[^。\n]{0,32}检索|本轮主动联网检索|no_update 的 sources 都要有本轮核验的站外原文', body):
        fail('个人记录核对混入无条件站外检索')
    if (online and offline) or (phase in {'goal-review', 'verify-range', 'challenge-range',
                                          'format-public', 'review-public', 'adjudicate'} and online):
        fail('联网与离线要求冲突')
    if phase in {'review', 'revise', 'goal-review'} and re.search(
            r'## 选题与研究|## 选一件值得复盘的事|## 哪些值得写|初稿阶段未指定|读 output/context.md 和 output/history.json', body):
        fail('复核或修订混入初稿选题')
    if phase in {'draft', 'revise'} and 'report_markdown 写交付正文' in body:
        fail('完整源码与报告正文交付冲突')
    if phase == 'revise' and ('no_update' in body or '只返回 completed 或 blocked' not in body):
        fail('修订状态与协议不符')
    if phase == 'goal-review' and ('禁止联网' not in body or '仓库只读' not in body):
        fail('缺少独立复核边界')
    if '本轮交付方式为公开 Issue' in body and '本轮由 security-docs 自动入库' in body:
        fail('交付渠道冲突')


def delta(previous, lane, phase, size):
    if previous is None:
        return ''
    before = previous.get(lane, {}).get(phase)
    return '（新增）' if before is None else f'（{size - before:+d}）'
