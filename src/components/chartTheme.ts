export function chartTheme(isDark: boolean) {
  return {
    axis: isDark ? '#525252' : '#d4d4d4',
    label: isDark ? '#bdbdbd' : '#606060',
    split: isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.07)',
    tooltip: {
      backgroundColor: isDark ? '#222' : '#fff',
      borderColor: isDark ? '#444' : '#ddd',
      borderWidth: 1,
      textStyle: {color: isDark ? '#ededed' : '#262626', fontSize: 12},
      extraCssText: 'font-variant-numeric: tabular-nums;',
    },
  };
}
