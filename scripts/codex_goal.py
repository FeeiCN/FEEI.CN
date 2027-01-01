"""Run one native Codex goal over app-server stdio, supervised by codex_runner."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time

from codex_runner import validate_shape


class StartUnavailable(RuntimeError):
    pass


def turn_failure(error, evidence):
    # Never copy server messages, URLs, tool output or additionalDetails into receipts.
    info = (error or {}).get('codexErrorInfo')
    name = next(iter(info), None) if isinstance(info, dict) else info
    network = ('httpConnectionFailed', 'responseStreamConnectionFailed',
               'responseStreamDisconnected', 'responseTooManyFailedAttempts')
    if name not in (*network, 'serverOverloaded', 'internalServerError', 'unauthorized', 'badRequest',
                    'rateLimitExceeded', 'usageLimitExceeded', 'contextWindowExceeded', 'sandboxError'):
        name = 'other'
    evidence['error_code'] = name
    code = info[name].get('httpStatusCode') if name in network and isinstance(info, dict) else None
    if type(code) is int and 100 <= code <= 599:
        evidence['http_status'] = code
    transient = (name in ('serverOverloaded', 'internalServerError') or
                 (name in network and code in (None, 500, 502, 503, 504)))
    if (transient and evidence['turns'] == 0 and evidence.get('tokens') == 0
            and not evidence.get('work_started') and evidence['status'] in ('active', 'blocked')):
        raise StartUnavailable('模型服务暂时不可用，尚未执行任务')
    raise ValueError('目标回合执行失败')


def drive(reader, writer, request, evidence):
    def send(**message):
        print(json.dumps(message, ensure_ascii=False), file=writer, flush=True)

    def call(number, method, **params):
        send(id=number, method=method, params=params)

    def observe(goal):
        if not goal or goal['threadId'] != thread or goal['objective'] != request['objective']:
            raise ValueError('目标已丢失或被替换')
        status = goal['status']
        if status not in ('active', 'complete', 'blocked', 'paused', 'budgetLimited', 'usageLimited'):
            raise ValueError('无法识别目标状态')
        evidence.update(status=status, tokens=int(goal['tokensUsed']), seconds=int(goal['timeUsedSeconds']))
        if status not in ('active', 'complete') and not (turn and status == 'blocked'):
            raise ValueError('目标未完成')

    thread = turn = candidate = None
    completed = 0
    evidence.update(status='starting', turns=0,
                    objective_sha256=hashlib.sha256(request['objective'].encode()).hexdigest())
    call(1, 'initialize', clientInfo={'name': 'feei_goals', 'version': '1'},
         capabilities={'experimentalApi': True})
    for line in reader:
        message = json.loads(line)
        method, number = message.get('method'), message.get('id')
        params = message.get('params') or {}
        if method and number is not None:
            if (method != 'item/tool/call' or params['tool'] != 'submit_goal_result'
                    or not turn or params['threadId'] != thread or params['turnId'] != turn):
                raise ValueError('拒绝非本轮提交或未授权的请求')
            evidence['work_started'] = True
            candidate = None
            try:
                validate_shape(params['arguments'], request['schema'])
                value = json.dumps(params['arguments'], ensure_ascii=False)
                if len(value.encode()) > request['max_bytes']:
                    raise ValueError('结果过长')
                candidate = value
                reply = '已接收。确认本阶段核验完毕后调用 update_goal 将目标标为 complete。'
            except ValueError:
                reply = '提交失败，请核对阶段 schema 和大小限制，修正后重新提交。'
            send(id=number, result={'success': candidate is not None,
                                    'contentItems': [{'type': 'inputText', 'text': reply}]})
        elif method:
            if not thread or params.get('threadId') != thread:
                continue
            if method == 'turn/started':
                turn = params['turn']['id']
            elif method == 'item/started':
                evidence['work_started'] = True
            elif method == 'thread/goal/updated':
                observe(params['goal'])
            elif method == 'turn/completed':
                if not turn or params['turn']['id'] != turn:
                    raise ValueError('目标回合不匹配')
                if params['turn']['status'] == 'failed':
                    turn_failure(params['turn'].get('error'), evidence)
                if params['turn']['status'] != 'completed' or evidence['status'] == 'blocked':
                    raise ValueError('目标回合没有完成')
                turn = None
                completed += 1
                evidence['turns'] = completed
                call(3 + completed, 'thread/goal/get', threadId=thread)
        elif 'error' in message:
            raise ValueError('原生目标协议请求失败')
        elif number == 1:
            send(method='initialized', params={})
            call(2, 'thread/start', cwd=str(Path.cwd()), ephemeral=False, model=request['model'],
                 approvalPolicy='never', permissions=request['profile'],
                 dynamicTools=[{'type': 'function', 'name': 'submit_goal_result',
                                'description': '提交本阶段完整候选供独立复核，不发布、不写入仓库。',
                                'inputSchema': request['schema']}])
        elif number == 2:
            result = message['result']
            sandbox = result['sandbox']
            if (result['approvalPolicy'] != 'never' or result['activePermissionProfile']['id'] != request['profile']
                    or result['model'] != request['model'] or Path(result['cwd']).resolve() != Path.cwd()
                    or sandbox['type'] != 'workspaceWrite'
                    or [Path(p).resolve() for p in sandbox['writableRoots']] != [Path.cwd() / 'output']
                    or not sandbox['excludeTmpdirEnvVar'] or not sandbox['excludeSlashTmp']):
                raise ValueError('目标执行环境与任务配置不匹配')
            thread = result['thread']['id']
            # This pinned server starts and continues turns itself when the goal becomes active.
            call(3, 'thread/goal/set', threadId=thread, status='active',
                 objective=request['objective'], origin='automatic')
        elif number == 3:
            observe(message['result']['goal'])
        elif completed and number == 3 + completed and turn is None:
            observe(message['result']['goal'])
            if evidence['status'] == 'complete':
                if not candidate:
                    raise ValueError('目标结束但没有合格的候选结果')
                return candidate
    raise ValueError('原生目标连接提前结束')


def main():
    request = json.load(sys.stdin)
    directory = Path(request['directory'])
    evidence = {}
    try:
        for attempt in (1, 2):
            home = directory / f'home-{attempt}'
            home.mkdir(mode=0o700)
            try:
                with subprocess.Popen(sys.argv[1:], env={**os.environ, 'CODEX_HOME': str(home)},
                                      stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as server:
                    try:
                        result = drive(server.stdout, server.stdin, request, evidence)
                    finally:
                        server.stdin.close()
                        server.terminate()
                (directory / 'candidate.json').write_text(result, encoding='utf-8')
                break
            except StartUnavailable:
                if attempt == 2:
                    raise
                evidence = {'startup_retry': evidence}
                time.sleep(10)
    finally:
        (directory / 'evidence.json').write_text(json.dumps(evidence), encoding='utf-8')


if __name__ == '__main__':
    main()
