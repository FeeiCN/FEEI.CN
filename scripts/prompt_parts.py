"""Validated Markdown fragments shared by the execution and audit paths."""
from pathlib import Path

SKILLS = Path('docs/05-吴飞飞/01-关于/关于FEEI.CN/SKILL')
START = '<!-- automation-prompt:start -->'
END = '<!-- automation-prompt:end -->'


def fragment(path, content, section=None, *, group='task-prompt'):
    start, end = START, END
    if section:
        start, end = f'<!-- {group}:{section}:start -->', f'<!-- {group}:{section}:end -->'
    if content.count(start) != 1 or content.count(end) != 1 or content.index(start) >= content.index(end):
        raise ValueError(f'{path}: 必须有且仅有一对提示词标记 {start}')
    body = content.split(start)[1].split(end)[0].strip()
    if not body:
        raise ValueError(f'{path}: 提示词为空')
    return body
