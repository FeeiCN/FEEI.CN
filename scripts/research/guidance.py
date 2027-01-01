"""Replay public TSMC quarterly disclosures. Each triple is actual, prior low, prior high."""
from decimal import Decimal, ROUND_HALF_UP
from statistics import mean

SOURCE = 'https://investor.tsmc.com/english/quarterly-results/'
METRICS = ('营收（十亿美元）', '毛利率（%）', '营业利润率（%）')
BASELINE = (
    ("2020/q4", (12.68, 12.4, 12.7), (54.0, 51.5, 53.5), (43.5, 40.5, 42.5)),
    ("2021/q1", (12.92, 12.7, 13.0), (52.4, 50.5, 52.5), (41.5, 39.5, 41.5)),
    ("2021/q2", (13.29, 12.9, 13.2), (50.0, 49.5, 51.5), (39.1, 38.5, 40.5)),
    ("2021/q3", (14.88, 14.6, 14.9), (51.3, 49.5, 51.5), (41.2, 38.5, 40.5)),
    ("2021/q4", (15.74, 15.4, 15.7), (52.7, 51.0, 53.0), (41.7, 39.0, 41.0)),
    ("2022/q1", (17.57, 16.6, 17.2), (55.6, 53.0, 55.0), (45.6, 42.0, 44.0)),
    ("2022/q2", (18.16, 17.6, 18.2), (59.1, 56.0, 58.0), (49.1, 45.0, 47.0)),
    ("2022/q3", (20.23, 19.8, 20.6), (60.4, 57.5, 59.5), (50.6, 47.0, 49.0)),
    ("2022/q4", (19.93, 19.9, 20.7), (62.2, 59.5, 61.5), (52.0, 49.0, 51.0)),
    ("2023/q1", (16.72, 16.7, 17.5), (56.3, 53.5, 55.5), (45.5, 41.5, 43.5)),
    ("2023/q2", (15.68, 15.2, 16.0), (54.1, 52.0, 54.0), (42.0, 39.5, 41.5)),
    ("2023/q3", (17.28, 16.7, 17.5), (54.3, 51.5, 53.5), (41.7, 38.0, 40.0)),
    ("2023/q4", (19.62, 18.8, 19.6), (53.0, 51.5, 53.5), (41.6, 39.5, 41.5)),
    ("2024/q1", (18.87, 18.0, 18.8), (53.1, 52.0, 54.0), (42.0, 40.0, 42.0)),
    ("2024/q2", (20.82, 19.6, 20.4), (53.2, 51.0, 53.0), (42.5, 40.0, 42.0)),
    ("2024/q3", (23.50, 22.4, 23.2), (57.8, 53.5, 55.5), (47.5, 42.5, 44.5)),
    ("2024/q4", (26.88, 26.1, 26.9), (59.0, 57.0, 59.0), (49.0, 46.5, 48.5)),
    ("2025/q1", (25.53, 25.0, 25.8), (58.8, 57.0, 59.0), (48.5, 46.5, 48.5)),
    ("2025/q2", (30.07, 28.4, 29.2), (58.6, 57.0, 59.0), (49.6, 47.0, 49.0)),
    ("2025/q3", (33.10, 31.8, 33.0), (59.5, 55.5, 57.5), (50.6, 45.5, 47.5)),
    ("2025/q4", (33.73, 32.2, 33.4), (62.3, 59.0, 61.0), (54.0, 49.0, 51.0)),
    ("2026/q1", (35.90, 34.6, 35.8), (66.2, 63.0, 65.0), (58.1, 54.0, 56.0)),
    ("2026/q2", (40.20, 39.0, 40.2), (67.7, 65.5, 67.5), (60.3, 56.5, 58.5)),
    ("2026/q3", (46.72, 44.6, 45.8), (66.4, 65.0, 67.0), (58.7, 56.0, 58.0)),
)


def compare(rows, column):
    """Revenue errors use actual revenue as denominator. Margin errors are percentage points."""
    values = [tuple(Decimal(str(x)) for x in row[column]) for row in rows]
    if not values or any(low >= high or actual <= 0 for actual, low, high in values):
        raise ValueError('样本为空或数值不符合本实验的正值和区间要求')
    mid_errors, high_errors = [], []
    for actual, low, high in values:
        scale = 100 / actual if column == 1 else 1
        mid_errors.append(abs(actual - (low + high) / 2) * scale)
        high_errors.append(abs(actual - high) * scale)
    return (sum(actual > (low + high) / 2 for actual, low, high in values),
            sum(actual > high for actual, _, high in values),
            mean(mid_errors), mean(high_errors))


def display(value):
    return value.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


def replay():
    windows = []
    for rows in (BASELINE, BASELINE[:12], BASELINE[12:]):
        metrics = {}
        for column, name in enumerate(METRICS, 1):
            mid, high, err_mid, err_high = compare(rows, column)
            metrics[name] = {'高于中点': mid, '高于上限': high,
                             '中点平均误差': str(display(err_mid)), '上限平均误差': str(display(err_high))}
        windows.append({'起始季': rows[0][0], '结束季': rows[-1][0], '季度数': len(rows), '结果': metrics})
    return {'口径': '美元营收用绝对误差除以实际值后取均值，单位为百分比。利润率用绝对误差的均值，单位为百分点。相等不计为超过。',
            '分段': windows, '原始季报样例': [SOURCE + BASELINE[i][0] for i in (0, 11, 12, 23)]}


def range_trial():
    """Return the counterexamples separately from the population used to select them."""
    selected = []
    closer = 0
    for quarter, revenue, *_ in BASELINE:
        actual, low, high = map(lambda value: Decimal(str(value)), revenue)
        mid = (low + high) / 2
        if abs(actual-high) < abs(actual-mid):
            closer += 1
            if low <= actual <= high:
                selected.append((quarter, [str(mid), str(high), str(actual)],
                                 [str(low), str(high), str(actual)]))
    return len(BASELINE), closer, selected


def review_evidence():
    return {**replay(), '样本说明': '台积电投资者关系季度网页 Guidance 表，按实际值、原指引下限、原指引上限排列。'
                                  '只复算历史披露快照，不表示实时访问网页或对未披露季度做出预测。',
            '逐季出处': [{'季度': quarter, '来源': SOURCE + quarter, **dict(zip(METRICS, values))}
                         for quarter, *values in BASELINE]}


if __name__ == '__main__':
    for rows in (BASELINE, BASELINE[:12], BASELINE[12:]):
        print(rows[0][0], '至', rows[-1][0], '共', len(rows), '季')
        for column, name in enumerate(METRICS, 1):
            mid, high, mid_error, high_error = compare(rows, column)
            unit = '%' if column == 1 else ' 个百分点'
            print(f'{name} 高于中点 {mid} 次，高于上限 {high} 次，'
                  f'中点与上限的平均绝对误差分别为 {display(mid_error)}{unit}、{display(high_error)}{unit}')
        print('首尾两季可查', SOURCE + rows[0][0], SOURCE + rows[-1][0])
