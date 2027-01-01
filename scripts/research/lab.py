"""Replay a published paired experiment or test new measurements, entirely offline."""
import argparse
from decimal import Decimal, ROUND_CEILING
from pathlib import Path
import re
from statistics import mean

MODES = ('绝对误差', '越低越好', '越高越好')
NUMBER = r'-?(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,6})?'


def number(value):
    if not isinstance(value, str) or not re.fullmatch(NUMBER, value):
        raise ValueError('invalid_measurement')
    return Decimal(value)


def fmt(value):
    return format(round(value, 6).normalize(), 'f')


def compare(mode, rows):
    """Each row is the same case under both methods. Never discard losses or ties."""
    if mode not in MODES or not 2 <= len(rows) <= 24:
        raise ValueError('invalid_experiment')
    pairs = []
    for row in rows:
        values = [number(x) for x in row.split('/')]
        if len(values) != (3 if mode == MODES[0] else 2):
            raise ValueError('unpaired_measurements')
        if mode == MODES[0]:
            control, trial, actual = values
            pairs.append((abs(control - actual), abs(trial - actual)))
        else:
            pairs.append(tuple(values))
    signs = [(a - b) * (-1 if mode == MODES[2] else 1) for a, b in pairs]
    base, test = map(mean, zip(*pairs))
    return (f'{len(pairs)} 组，对照均值 {fmt(base)}，实验均值 {fmt(test)}，'
            f'实验胜 {sum(x > 0 for x in signs)}，平 {signs.count(0)}，负 {sum(x < 0 for x in signs)}')


# These are fixed calculators. A report supplies public measurements, never executable code.
TOOLS = {
    '节省时间': ('原耗时（分钟）', '新耗时（分钟）', '复核耗时（分钟）', '每月次数'),
    '收支平衡': ('每月固定成本', '单价', '单次可变成本', '每月订单数'),
    '预期核验': ('指引下限', '指引上限', '实际值'),
    '方案比价': ('方案甲固定费', '甲单次费', '方案乙固定费', '乙单次费', '用量'),
}


def calculate(tool, inputs):
    if tool not in TOOLS or len(TOOLS[tool]) != len(inputs):
        raise ValueError('invalid_tool')
    args = [number(value) for value in inputs]
    if min(args) < 0:
        raise ValueError('negative_input')
    if tool == '节省时间':
        old, new, check, count = args
        return f'每月净节省 {fmt((old - new - check) * count)} 分钟，单次复核耗时达到 {fmt(old - new)} 分钟时收益归零'
    if tool == '收支平衡':
        fixed, price, unit, count = args
        margin = price - unit
        threshold = str((fixed / margin).to_integral_value(rounding=ROUND_CEILING)) if margin > 0 else '单位贡献非正'
        return f'当月结余 {fmt(margin * count - fixed)}，保本订单数 {threshold}'
    if tool == '预期核验':
        lo, hi, actual = args
        if lo >= hi:
            raise ValueError('invalid_range')
        mid = (lo + hi) / 2
        return (f'中点误差 {fmt(abs(actual - mid))}，上限误差 {fmt(abs(actual - hi))}，'
                f'等误差点 {fmt((mid + hi) / 2)}，实际值{"超过" if actual > hi else "未超过"}上限')
    a, x, b, y, count = args
    return f'方案甲总价 {fmt(a+x*count)}，方案乙总价 {fmt(b+y*count)}，换到乙节省 {fmt(a-b+(x-y)*count)}'


def prototype(tool, inputs):
    result = calculate(tool, inputs)
    return '、'.join(f'{k} {v}' for k, v in zip(TOOLS[tool], inputs)) + '。' + result


def interactive(tool, inputs):
    print(prototype(tool, inputs))
    while True:
        try:
            line = input('按上述顺序输入一组新数值，空格分隔，回车退出 > ').strip()
        except EOFError:
            return
        if not line:
            return
        try:
            print(prototype(tool, line.split()))
        except ValueError:
            print('请检查数值个数与范围。')


def reproduce(body):
    for mode, data in re.findall(r'^\*\*配对样本\*\* (\S+) · (.+)$', body, re.M):
        yield compare(mode, data.split('，'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--report', type=Path, help='保存的公开 Issue 正文')
    source.add_argument('--tool', choices=TOOLS)
    parser.add_argument('--try-it', action='store_true', help='用新输入体验原型')
    source.add_argument('--mode', choices=MODES)
    parser.add_argument('rows', nargs='*', help='对照/实验，绝对误差模式额外提供 /实际值')
    args = parser.parse_args()
    if args.report:
        body = args.report.read_text(encoding='utf-8')
        results = list(reproduce(body))
        if not results:
            parser.error('报告中没有可复算的配对样本')
        print(*results, sep='\n')
        for tool, data in re.findall(r'^\*\*原型输入\*\* (\S+) · (.+)$', body, re.M):
            if args.try_it:
                interactive(tool, data.split('/'))
            else:
                print(prototype(tool, data.split('/')))
    elif args.tool:
        if args.try_it:
            interactive(args.tool, args.rows)
        else:
            print(prototype(args.tool, args.rows))
    else:
        print(compare(args.mode, args.rows))
