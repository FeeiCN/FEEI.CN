#!/usr/bin/env python3
"""Execute documented tasks and bound research writing by explicit review results."""
from contextlib import nullcontext
from copy import deepcopy
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import tempfile

from codex_runner import run_codex
from prompt_parts import fragment
import personal_research
import security_knowledge as knowledge
import continuous_improvement as goals
import defense_publication as defense
from automation_tasks import (COMMON, ROOT, SCHEMA, WRITING_TASKS, goal_schema, prompt as read_prompt,
                              goal_review, security_prompt, writing_quality, historical_prompt,
                              reading_review_preflight, research_sources, validate_result)
from conversation import source_preview


MAX_REVISIONS = 2
TIME_BUDGET = 1800
WRITING_TIME_BUDGET = 5400
PHASE_TIMEOUTS = {'draft': 1200, 'review': 720, 'revise': 900}
CHECKS = ('facts', 'logic', 'readability', 'preservation')


class WritingBudgetError(TimeoutError):
    def __init__(self, phase, remaining, reserved):
        super().__init__('剩余时间不足以完成当前阶段并保留必要复核预算')
        self.phase, self.remaining, self.reserved = phase, remaining, reserved


def object_schema(properties):
    return {'type': 'object', 'additionalProperties': False,
            'properties': properties, 'required': list(properties)}


TEXT = {'type': 'string'}
BRIEF_SCHEMA = object_schema({key: TEXT for key in ('reader', 'question', 'takeaway', 'scope')})
WRITING_SCHEMA = goal_schema()
REVISION_SCHEMA = {**WRITING_SCHEMA, 'properties': {
    **WRITING_SCHEMA['properties'], 'status': {'type': 'string', 'enum': ['completed', 'blocked']},
}}
DRAFT_SCHEMA = object_schema({'brief': BRIEF_SCHEMA, 'result': WRITING_SCHEMA})


def format_audit_summary(fields):
    parts = []
    for key in ('检索', '核验', '融入'):
        value = re.sub(rf'^(?:{key}\s*[：:]\s*)+', '', fields[key].strip())
        if not value.strip(' ；;。\n\t'):
            raise ValueError('研究摘要字段没有实质内容')
        # Reserve unspaced labels for the three section boundaries.
        value = re.sub(r'(检索|核验|融入)([：:])', r'\1 \2', value)
        parts.append(f'{key}：{value}')
    return '；'.join(parts)


def review_schema(task_id):
    keys = (*CHECKS, 'integration') if task_id == defense.TASK else CHECKS
    finding = object_schema({
        'id': TEXT,
        'category': {'type': 'string', 'enum': list(keys)},
        'priority': {'type': 'string', 'enum': ['blocking', 'improve', 'optional']},
        **{key: TEXT for key in ('location', 'problem', 'requested_change', 'acceptance')},
    })
    return object_schema({
        'draft_sha256': TEXT,
        'checks': object_schema({key: object_schema({'passed': {'type': 'boolean'}, 'evidence': TEXT})
                                 for key in keys}),
        'findings': {'type': 'array', 'items': finding},
        'summary': TEXT,
    })


class ReviewValidationError(ValueError):
    def __init__(self, code, message, review):
        super().__init__(message)
        self.code = code
        self.review = review


def validate_shape(value, schema):
    kind = schema['type']
    if kind == 'object':
        if not isinstance(value, dict) or set(value) != set(schema['required']):
            raise ValueError('模型结果字段不符合阶段 schema')
        for key, child in schema['properties'].items():
            validate_shape(value[key], child)
    elif kind == 'array':
        if not isinstance(value, list):
            raise ValueError('模型结果必须为数组')
        for child in value:
            validate_shape(child, schema['items'])
    elif kind == 'boolean':
        if not isinstance(value, bool):
            raise ValueError('复核结果必须为布尔值')
    elif kind == 'string':
        if not isinstance(value, str) or not value.strip():
            raise ValueError('模型结果包含空字符串')
    if 'enum' in schema and value not in schema['enum']:
        raise ValueError('模型结果包含无效枚举值')


def output_path(out, relative):
    path = out / relative
    if not path.resolve().is_relative_to(out.resolve()):
        raise ValueError('阶段文件不能离开 output/')
    if any(part.is_symlink() for part in [path, *path.parents] if part != out.parent):
        raise ValueError('阶段文件不能使用符号链接')
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def save(out, relative, value):
    path = output_path(out, relative)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return path


def digest(result):
    value = with_files(result)
    return hashlib.sha256(json.dumps({'report': value['report_markdown'], 'files': value['files']}, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def with_files(result):
    if 'files' in result:
        return result
    from scheduled_issue_review import draft_contents
    contents = draft_contents(result['report_markdown']) if result['status'] == 'completed' else {}
    return {**result, 'files': [{'path': name, 'content': content} for name, content in contents.items()]}


def prepare_review_copy(result, task_id=None):
    if result['status'] != 'completed':
        return result
    result = json.loads(json.dumps(result))
    if task_id == defense.TASK:
        from conversation import files_mapping
        files = files_mapping(result['files'])
        result['files'] = [{'path': path, 'content': text} for path, text in files.items()]
        return result
    lines = result['report_markdown'].splitlines(keepends=True)
    for index, line in enumerate(lines):
        if line.startswith('# '):
            break
        if line.lstrip().startswith('完整'):
            for notice in ('待后续模型复核', '待下一阶段复核', '尚待后续复核'):
                line = line.replace(notice, '待本人审阅')
            lines[index] = line
    result['report_markdown'] = ''.join(lines)
    return result


def stage_instructions(stage):
    source = (ROOT / COMMON).read_text(encoding='utf-8')
    return fragment(COMMON, source, stage, group='writing-stage')


def writing_instructions(task_id, base, *, lane=None):
    quality = writing_quality()
    shared = [read_prompt(COMMON)]
    if task_id == defense.TASK:
        shared.extend([stage_instructions('defense'), security_prompt(lane or knowledge.lane(), draft=False)])
    elif task_id == 'ai-coding-rd-efficiency':
        shared.append(stage_instructions('efficiency'))
    review = [*shared, stage_instructions('review')]
    if task_id == defense.TASK:
        review.append(stage_instructions('defense-review'))
    return {
        'draft': '\n\n'.join([base, quality, stage_instructions('draft')]),
        'review': '\n\n'.join(review),
        'revise': '\n\n'.join([*shared, quality, research_sources(), stage_instructions('revise')]),
    }


def review_input(candidate, version, previous=None, parent=None):
    text = (f'\n读取 output/writing/brief.json、output/writing/draft-{candidate}.json。'
            f'返回 draft_sha256={version}。')
    if previous is not None:
        text += (f'上次意见为 output/writing/review-{previous}.json；'
                 '核对问题是否解决，并与上一版比较是否丢失证据或引入错误。')
    if parent is not None:
        text += f'本版编辑基线为 output/writing/draft-{parent}.json，必须核对重要内容是否保留。'
    return text


def revision_input(candidate, previous, feedback):
    return (f'\n写作目标在 output/writing/brief.json；编辑基线为 output/writing/draft-{candidate}.json；'
            f'本轮意见为 output/writing/review-{previous}.json。{feedback}')


class CodexExecutor:
    def __init__(self, out, time_budget=TIME_BUDGET, target='', goal_session=None):
        self.goal_session = goal_session
        self.target = target
        self.out = out
        self.deadline = time.monotonic() + time_budget
        self.attempts = {}

    def __call__(self, phase, prompt, schema):
        remaining = int(self.deadline - time.monotonic())
        reserved = PHASE_TIMEOUTS['review'] if phase.startswith('revise-') else 0
        reserved = {'research': 780, 'verify-range': 960, 'format-public': 630, 'review-public': 480,
                    'challenge': 420, 'challenge-lookup': 300, 'challenge-cite': 180, 'challenge-range': 540}.get(phase, reserved)
        if phase == 'improve':
            reserved = 300
        if remaining <= 0:
            raise WritingBudgetError(phase, remaining, reserved)
        if remaining <= reserved:
            raise WritingBudgetError(phase, remaining, reserved)
        structured_audit = schema is DRAFT_SCHEMA or schema is REVISION_SCHEMA
        if structured_audit:
            schema = deepcopy(schema)
            result_schema = schema['properties']['result'] if phase == 'draft' else schema
            result_schema['properties']['audit']['properties']['summary'] = object_schema(
                {key: TEXT for key in ('检索', '核验', '融入')})
            prompt += '\naudit.summary 分别填写检索、核验、融入三个非空字段。每项只写事实内容，不重复字段名。'
        schema_path = save(self.out, 'stage-schema.json', schema)
        result_path = output_path(self.out, 'stage-result.json')
        result_path.unlink(missing_ok=True)
        phase_limit = {'improve': 600, 'goal-review': 300}.get(phase, PHASE_TIMEOUTS.get(phase.split('-')[0], TIME_BUDGET))
        log_dir = Path(os.environ.get('RUNNER_TEMP', '/tmp'))
        self.attempts[phase] = self.attempts.get(phase, 0) + 1
        attempt = self.attempts[phase]
        review_only = phase in ('format-public', 'review-public', 'challenge', 'challenge-range', 'challenge-lookup', 'challenge-cite', 'adjudicate')
        offline = phase in ('verify-range', 'goal-review')
        model = None
        if phase in ('challenge', 'challenge-range', 'challenge-lookup', 'challenge-cite') and os.getenv('GITHUB_EVENT_NAME') != 'schedule':
            model = 'gpt-6.1-sol' if os.environ['OPENAI_MODEL'] != 'gpt-6.1-sol' else 'gpt-6-astra'
        objective = goals.objective(self.target, phase, attempt)
        if objective:
            output_path(self.out, 'goal-task.md').write_text(prompt, encoding='utf-8')
        run_codex(prompt, output=result_path, schema=schema_path, cwd=ROOT, native_goal=objective,
                  goal_session=self.goal_session if objective else None,
                  timeout=min(remaining - reserved, phase_limit),
                  permissions=None if review_only or offline else os.environ['AUTOMATION_PERMISSION_CONFIG'],
                  search='disabled' if offline or (review_only and phase != 'challenge') else 'live',
                  model=model, allow_shell=not review_only,
                  exclude=['AUTOMATION_*'], stage=phase, attempt=attempt,
                  stdout_log=log_dir / f'automation-{phase}-{attempt}.log',
                  stderr_log=log_dir / f'automation-{phase}-{attempt}.err')
        path = output_path(self.out, 'stage-result.json')
        if path.stat().st_size > 2_000_000:
            raise ValueError('阶段结果超过大小限制')
        value = json.loads(path.read_text(encoding='utf-8'))
        if phase != 'improve':
            validate_shape(value, schema)
        if structured_audit:
            audit = (value['result'] if phase == 'draft' else value)['audit']
            audit['summary'] = format_audit_summary(audit['summary'])
        return value


def review_ready(review, candidate, task_id=None):
    validate_shape(review, review_schema(task_id))
    if review['draft_sha256'] != digest(candidate):
        raise ReviewValidationError('review_draft_hash_mismatch', '审稿意见没有绑定当前稿件', review)
    identifiers = [item['id'] for item in review['findings']]
    if len(set(identifiers)) != len(identifiers):
        raise ReviewValidationError('review_finding_id_duplicate', '审稿问题 ID 重复', review)
    for key in review['checks']:
        if not review['checks'][key]['passed'] and not any(
                item['category'] == key and item['priority'] != 'optional' for item in review['findings']):
            raise ReviewValidationError('review_failed_check_missing_finding',
                                        '未通过的检查缺少具体修改意见', review)
    return (all(check['passed'] for check in review['checks'].values())
            and not any(item['priority'] != 'optional' for item in review['findings']))


def execute(task_id, out, executor):
    base = output_path(out, 'prompt.md').read_text(encoding='utf-8')
    if task_id == personal_research.TASK:
        context = json.loads(output_path(out, 'context.md').read_text(encoding='utf-8'))
        envelope = personal_research.execute(base, context, executor)
        result = personal_research.public_result(envelope, context['time_utc'], context['research'])
        save(out, 'result.json', envelope)
        return result
    if task_id in goals.GOALS - WRITING_TASKS:
        schema = WRITING_SCHEMA if task_id in goals.NEW else SCHEMA

        def check(candidate):
            validate_shape(candidate, schema)
            validate_result({'id': task_id}, candidate, out)
        review_prompt = goal_review(task_id)
        if task_id == 'decision-support':
            from research.evidence import decision_evidence
            evidence = decision_evidence(ROOT)
            base += evidence
            review_prompt += evidence
        result = goals.execute(base, executor, schema, check, review_prompt=review_prompt)
        if os.getenv('TASK_DELIVERY') == 'reviewed':
            from conversation import digest as receipt
            (Path(os.environ['RUNNER_TEMP']) / 'review.sha256').write_text(receipt(result))
        save(out, 'result.json', result)
        return result
    if task_id == 'weekly-reading-review':
        result = reading_review_preflight(out)
        if result is not None:
            validate_result({'id': task_id}, result, out)
            save(out, 'result.json', result)
            return result
    if task_id not in WRITING_TASKS:
        result = executor('task', base, SCHEMA)
        validate_shape(result, SCHEMA)
        save(out, 'result.json', result)
        return result

    instructions = writing_instructions(task_id, base)
    automatic = task_id == defense.TASK
    if automatic and (out / 'historical-issue.json').is_file():
        if knowledge.lane() != 'security-knowledge-integration':
            raise ValueError('历史复核材料与当前安全方向不符')
        historical = historical_prompt()
        instructions = {phase: text + '\n\n' + historical for phase, text in instructions.items()}
    goal = {
        'task_id': task_id, 'max_revisions': MAX_REVISIONS, 'time_budget_seconds': WRITING_TIME_BUDGET,
        'phase_timeout_seconds': PHASE_TIMEOUTS,
        'objective': getattr(executor, 'target', '') or (
            '对照原文选择有实质增量的位置，形成可自动验证的安全建设文稿，模型只读仓库'
            if automatic else '形成回答一个明确问题、证据可追溯、清楚易读的完整待审稿；不写入网站'),
        'criteria': ['关键事实有来源且不超出证据', '机制与推导完整',
                     '术语、例子与段落服务读者理解', '保留作者观点、重要细节、引用与适用边界'],
        'state': 'drafting', 'selected_version': None, 'stop_reason': '',
        'active_phase': None, 'phase_runs': [],
        'instructions_sha256': hashlib.sha256(
            json.dumps(instructions, ensure_ascii=False, sort_keys=True).encode()).hexdigest(),
    }
    if automatic:
        publication_meta = json.loads((out / 'metadata.json').read_text())
        goal['criteria'].append('有明确增量、归属准确、可公开，新文章确有必要且已有入口')
    versions, reviews, parents = [], [], [None]
    deadline = getattr(executor, 'deadline', time.monotonic() + WRITING_TIME_BUDGET)
    brief = None

    def checkpoint():
        save(out, 'writing/goal.json', goal)
        if brief:
            save(out, 'writing/brief.json', brief)
        for index, version in enumerate(versions):
            save(out, f'writing/draft-{index}.json', version)
            preview = source_preview(version.get('files', []))[0]
            output_path(out, f'writing/draft-{index}.md').write_text(
                version['report_markdown'] + ('\n\n' + preview if preview else ''), encoding='utf-8')
        for index, review in enumerate(reviews):
            save(out, f'writing/review-{index}.json', review)

    def finish(result, state, reason, selected=None):
        goal.update(state=state, stop_reason=reason, selected_version=selected)
        result = json.loads(json.dumps(result))
        if state == 'ready':
            next_step = '等待独立构建验证' if automatic or os.getenv('TASK_DELIVERY') == 'reviewed' else '等待本人确认'
            result['audit']['summary'] += f'；完成 {len(reviews)} 次模型审稿、{len(versions) - 1} 轮修订，{next_step}。'
        checkpoint()
        save(out, 'result.json', result)
        return result

    def call_phase(phase, prompt, schema):
        reserve = ((MAX_REVISIONS - int(phase.split('-')[1])) *
                   (PHASE_TIMEOUTS['revise'] + PHASE_TIMEOUTS['review'])) if phase.startswith('review-') else 0
        for attempt in (1, 2):
            try:
                return call_attempt(phase, prompt, schema, attempt)
            except subprocess.TimeoutExpired:
                remaining = deadline - time.monotonic()
                if not phase.startswith('review-') or attempt == 2 or remaining < PHASE_TIMEOUTS['review'] + reserve:
                    raise
                goal['retry_reason'] = 'review_timeout_with_remaining_budget'
                checkpoint()
                print(f'[writing] retry {phase}; remaining={remaining:.0f}s; reserved={reserve}s', flush=True)

    def review_with_retry(round_number, prompt, current):
        phase = f'review-{round_number}'
        for validation_attempt in (1, 2):
            review = call_phase(phase, prompt, review_schema(task_id))
            try:
                ready = review_ready(review, current, task_id)
                return review, ready, None
            except ReviewValidationError as error:
                invalid_path = f'writing/review-{round_number}-invalid-{validation_attempt}.json'
                save(out, invalid_path, error.review)
                if goal['phase_runs']:
                    goal['phase_runs'][-1].update(
                        status='invalid_result',
                        error_code=error.code,
                        validation_attempt=validation_attempt,
                    )
                diagnostic = {
                    'version': 1,
                    'task_id': task_id,
                    'stage': phase,
                    'validation_attempt': validation_attempt,
                    'error_code': error.code,
                    'invalid_result': f'output/{invalid_path}',
                }
                print('ACTION_DIAGNOSTIC ' + json.dumps(diagnostic, ensure_ascii=False))
                checkpoint()
                if validation_attempt == 2:
                    return None, False, (
                        f'{phase} 审稿结果校验失败（{error.code}）：{error}；'
                        f'已保留 {invalid_path}，未交付未经有效复核的稿件'
                    )
                prompt += (
                    f'\n\n上一次审稿结果未通过跨字段校验，错误码为 {error.code}：{error}。'
                    f'无效结果已保存在 {invalid_path}。请修正该问题后重新返回完整审稿 JSON，'
                    '仍须绑定当前稿件并为每个未通过检查提供具体修改意见。'
                )

    def call_attempt(phase, prompt, schema, attempt):
        goal['active_phase'] = phase
        checkpoint()
        started = time.monotonic()
        record = {'phase': phase, 'attempt': attempt, 'remaining_seconds': max(0, round(deadline - started)),
                  'retry_reason': 'phase_timeout' if attempt > 1 else None,
                  'limit_seconds': PHASE_TIMEOUTS[phase.split('-')[0]]}
        try:
            value = executor(phase, prompt, schema)
            record['status'] = 'completed'
            return value
        except (TimeoutError, subprocess.TimeoutExpired) as error:
            record['status'] = 'budget_exhausted' if isinstance(error, WritingBudgetError) else 'timed_out'
            if isinstance(error, subprocess.TimeoutExpired):
                record['timeout_seconds'] = error.timeout
            if isinstance(error, WritingBudgetError):
                record.update(remaining_seconds=error.remaining, reserved_review_seconds=error.reserved)
            raise
        except Exception:
            record['status'] = 'failed'
            raise
        finally:
            record['elapsed_seconds'] = round(time.monotonic() - started, 1)
            goal['phase_runs'].append(record)
            checkpoint()

    def validate_writing_result(stage, candidate):
        try:
            validate_result({'id': task_id}, candidate, out)
        except ValueError as error:
            trace = error.__traceback__
            while trace.tb_next:
                trace = trace.tb_next
            rule = trace.tb_frame.f_code.co_name
            field = {'validate_research_draft': 'files', 'validate_online_research': 'sources',
                     'validate_result': 'result'}.get(rule, 'unknown')
            receipt = {'version': 1, 'task_id': task_id, 'stage': stage, 'error_code': 'writing_validation',
                       'field': field, 'rule': rule, 'line': trace.tb_lineno}
            goal['validation_error'] = receipt
            print('ACTION_DIAGNOSTIC ' + json.dumps(receipt))
            raise

    checkpoint()
    try:
        draft = call_phase('draft', instructions['draft'],
                         DRAFT_SCHEMA)
        draft['result'] = with_files(draft['result'])
        validate_shape(draft, DRAFT_SCHEMA)
        brief, result = draft['brief'], prepare_review_copy(draft['result'], task_id)
        validate_writing_result('draft', result)
        versions.append(result)
        checkpoint()
        if result['status'] != 'completed':
            return finish(result, result['status'], '原任务没有形成可审阅的新稿')

        candidate = 0
        for round_number in range(MAX_REVISIONS + 1):
            goal['state'] = 'reviewing'
            checkpoint()
            current = versions[candidate]
            extra = review_input(candidate, digest(current), len(reviews) - 1 if reviews else None, parents[candidate])
            review, ready, validation_error = review_with_retry(round_number, instructions['review'] + extra, current)
            if validation_error:
                return finish(blocked_result(versions[0], validation_error),
                              'blocked', validation_error)
            feedback = defense.publication_feedback(out.parent, current, publication_meta) if automatic else ''
            if feedback:
                goal.setdefault('publication_errors', {})[str(round_number)] = feedback
            reviews.append(review)
            checkpoint()
            if ready and not feedback:
                reason = '已通过审稿，等待独立构建验证' if automatic or os.getenv('TASK_DELIVERY') == 'reviewed' else '当前稿件通过具体问题复核，等待本人审阅'
                return finish(current, 'ready', reason, candidate)
            if round_number == MAX_REVISIONS:
                break

            # A revision that loses substantive content is not the next editing baseline.
            if not review['checks']['preservation']['passed'] and candidate > 0:
                candidate -= 1
            goal['state'] = 'revising'
            checkpoint()
            extra = revision_input(candidate, len(reviews) - 1, feedback)
            revised = call_phase(f'revise-{round_number + 1}', instructions['revise'] + extra, REVISION_SCHEMA)
            revised = with_files(revised)
            validate_shape(revised, REVISION_SCHEMA)
            revised = prepare_review_copy(revised, task_id)
            validate_writing_result(f'revise-{round_number + 1}', revised)
            versions.append(revised)
            parents.append(candidate)
            checkpoint()
            if revised['status'] == 'blocked':
                return finish(revised, 'blocked', '修订无法形成可复核的完整稿')
            if digest(revised) == digest(versions[candidate]):
                return finish(blocked_result(versions[0], '审稿仍有实质问题，但修订没有改变正文'),
                              'stalled', '修订未取得进展')
            candidate = len(versions) - 1
            checkpoint()

        outstanding = [f"- {item['location']}：{item['problem']}" for item in reviews[-1]['findings']
                       if item['priority'] != 'optional']
        if feedback:
            outstanding.append(feedback)
        return finish(blocked_result(versions[0], '达到两轮修订上限，当前稿件仍有问题：\n' + '\n'.join(outstanding)),
                      'blocked', '达到修订上限不代表通过')
    except (TimeoutError, subprocess.TimeoutExpired) as error:
        phase = goal['active_phase'] or 'draft'
        labels = {'draft': '初稿', 'review': '审稿', 'revise': '修订'}
        label = labels[phase.split('-')[0]]
        limit = getattr(error, 'timeout', PHASE_TIMEOUTS[phase.split('-')[0]])
        reason = (f'{phase} {label}阶段时间预算不足：剩余 {max(0, error.remaining)} 秒，'
                  f'需为后续复核保留 {error.reserved} 秒。' if isinstance(error, WritingBudgetError) else
                  f'{phase} {label}阶段达到 {limit} 秒时间预算，未完成稿件复核。')
        latest = versions[-1] if versions else None
        result = blocked_result(latest, reason)
        topic = (latest['report_markdown'].splitlines()[0].lstrip('# ').strip() if latest else
                 {'security-event-research': '安全事件研究', 'ai-security-frontier-research': 'AI 安全前沿研究',
                  'ai-coding-rd-efficiency': 'AI 编程与研发提效',
                  'security-architecture-defense': '安全架构与防御创新'}[task_id])
        result['report_markdown'] = result['report_markdown'].replace(
            '# 研究稿尚未完成复核', f'# {topic[:150]}：{label}未完成', 1)
        result['report_markdown'] += f'\n\n已保留 {len(versions)} 版完整稿件、{len(reviews)} 次审稿记录；均未写入网站。'
        if reviews:
            findings = [item for item in reviews[-1]['findings'] if item['priority'] != 'optional']
            if findings:
                result['report_markdown'] += '\n\n最近一轮审稿意见（是否已解决仍待完整复核）：\n' + '\n'.join(
                    f"- {item['location']}：{item['problem']}" for item in findings)
        diagnostic = {'version': 1, 'task_id': task_id, 'stage': phase,
                      'error_code': 'writing_budget_exhausted' if isinstance(error, WritingBudgetError) else 'writing_phase_timeout',
                      'timeout_seconds': limit, 'draft_count': len(versions), 'review_count': len(reviews)}
        print('ACTION_DIAGNOSTIC ' + json.dumps(diagnostic, ensure_ascii=False))
        return finish(result, 'blocked', reason)
    except Exception:
        goal.update(state='failed', stop_reason='阶段执行或结果校验失败；未交付未经复核的稿件')
        checkpoint()
        raise


def blocked_result(initial, reason):
    note = ('已有稿件与审稿记录保留在本次 Actions 写作附件，尚未写入网站。' if initial else
            '尚未形成完整初稿；目标状态保留在本次 Actions 写作附件，尚未写入网站。')
    return {
        'status': 'blocked',
        'report_markdown': '# 研究稿尚未完成复核\n\n' + reason + '\n\n' + note,
        'sources': initial['sources'] if initial else [], 'artifacts': [],
        'audit': {'summary': reason,
                  'data_cutoff': initial['audit']['data_cutoff'] if initial else '未完成来源核验',
                  'deduplication_reason': initial['audit']['deduplication_reason'] if initial else '未完成历史比较'},
    }


def main():
    if Path.cwd().resolve() != ROOT.resolve():
        raise ValueError('执行目录必须为仓库根目录')
    for key in ('TASK_ID', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_MODEL', 'AUTOMATION_PERMISSION_CONFIG'):
        if not os.environ.get(key):
            raise ValueError(f'缺少执行配置 {key}')
    out = ROOT / 'output'
    task_id = os.environ['TASK_ID']
    budget = WRITING_TIME_BUDGET if task_id in WRITING_TASKS else TIME_BUDGET
    target = goals.target(task_id, read_prompt)
    session = tempfile.TemporaryDirectory(dir=os.getenv('RUNNER_TEMP')) if target else nullcontext()
    with session as directory:
        executor = CodexExecutor(out, time_budget=budget, target=target, goal_session=directory)
        result = execute(task_id, out, executor)
    print(f"任务执行完成：{result['status']}")


if __name__ == '__main__':
    try:
        main()
    except personal_research.Rejected as error:
        print(f'[personal-research] stopped={error}', file=sys.stderr)
        sys.exit(1)
    except Exception as error:
        print(f'任务执行失败：{type(error).__name__}；阶段日志保留在 runner 临时目录', file=sys.stderr)
        sys.exit(1)
