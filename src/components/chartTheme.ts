export function chartTheme(isDark: boolean) {
  return {
    axis: isDark ? '#666' : '#c4c4c4',
    label: isDark ? '#bdbdbd' : '#525252',
    split: isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.07)',
    tooltip: {
      backgroundColor: isDark ? '#222' : '#fff',
      borderColor: isDark ? '#444' : '#ddd',
      borderWidth: 1,
      borderRadius: 6,
      padding: [8, 12],
      textStyle: {color: isDark ? '#ededed' : '#262626', fontSize: 13, lineHeight: 20},
      extraCssText: 'font-variant-numeric: tabular-nums; box-shadow: 0 3px 12px rgb(0 0 0 / 10%);',
    },
  };
}
