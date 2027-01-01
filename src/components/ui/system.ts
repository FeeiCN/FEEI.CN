import {createSystem, defaultBaseConfig} from '@chakra-ui/react';
import {
  animationStyles, breakpoints, cssVarsPrefix, cssVarsRoot, keyframes, layerStyles,
  semanticTokens, textStyles, tokens, buttonRecipe, inputRecipe, spinnerRecipe, iconRecipe,
  accordionSlotRecipe, collapsibleSlotRecipe, dialogSlotRecipe, drawerSlotRecipe, hoverCardSlotRecipe,
  menuSlotRecipe, nativeSelectSlotRecipe, popoverSlotRecipe, tabsSlotRecipe, tooltipSlotRecipe,
} from '@chakra-ui/react/theme';

export const feeiSystem = createSystem(defaultBaseConfig, {
  cssVarsPrefix, cssVarsRoot,
  theme: {
    breakpoints, keyframes, tokens, semanticTokens, textStyles, layerStyles, animationStyles,
    recipes: {button: buttonRecipe, input: inputRecipe, spinner: spinnerRecipe, icon: iconRecipe},
    slotRecipes: {
      accordion: accordionSlotRecipe, collapsible: collapsibleSlotRecipe, dialog: dialogSlotRecipe,
      drawer: drawerSlotRecipe, hoverCard: hoverCardSlotRecipe, menu: menuSlotRecipe,
      nativeSelect: nativeSelectSlotRecipe, popover: popoverSlotRecipe, tabs: tabsSlotRecipe, tooltip: tooltipSlotRecipe,
    },
  },
}, {
  preflight: false,
  theme: {
    tokens: {
      fonts: {
        body: {value: 'var(--ifm-font-family-base)'},
        heading: {value: 'var(--ifm-font-family-base)'},
      },
    },
    semanticTokens: {
      colors: {
        bg: {
          DEFAULT: {value: 'var(--ifm-background-color)'},
          panel: {value: 'var(--ifm-background-surface-color)'},
          muted: {value: 'var(--ifm-color-emphasis-100)'},
        },
        fg: {
          DEFAULT: {value: 'var(--ifm-font-color-base)'},
          muted: {value: 'var(--ifm-color-emphasis-700)'},
        },
        border: {DEFAULT: {value: 'var(--ifm-color-emphasis-300)'}},
      },
    },
  },
});

// 空 reset 层在 SSR 中会序列化成无效的 @layer reset，吞掉后续动画定义。
feeiSystem._global = feeiSystem._global.filter((styles) => {
  const reset = styles['@layer reset'];
  return !(reset && Object.keys(reset).length === 0 && Object.keys(styles).length === 1);
});
