import React from 'react';
import Code from '@theme-original/MDXComponents/Code';
import type {Props} from '@theme/MDXComponents/Code';
import {TokenColors} from '@site/src/utils/tokenColors';

export default function MDXCode({'data-shiki': colors, ...props}: Props & {'data-shiki'?: string}) {
  if (!colors) return <Code {...props} />;
  return <TokenColors.Provider value={JSON.parse(colors)}><Code {...props} /></TokenColors.Provider>;
}
