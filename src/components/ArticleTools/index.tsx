import React, {lazy, Suspense} from 'react';
import {Dialog, Portal} from '@chakra-ui/react';
import styles from './styles.module.css';

const MindMap = lazy(() => import('./MindMap'));
const Revisions = lazy(() => import('./Revisions'));
export type Tool = 'map' | 'changes';

type Props = {tool: Tool; slug: string; previousVisit?: number; onClose: () => void};

export default function ArticleTools({tool, slug, previousVisit, onClose}: Props) {
  return (
    <Dialog.Root open onOpenChange={({open}) => { if (!open) onClose(); }} placement="center"
      onFocusOutside={event => event.preventDefault()}
      finalFocusEl={() => Array.from(document.querySelectorAll<HTMLButtonElement>(
        '[aria-label="更多操作"], [data-mobile-toc-slot] button',
      )).find(button => button.getClientRects().length) ?? null}>
      <Portal>
        <Dialog.Backdrop className={styles.backdrop} />
        <Dialog.Positioner className={styles.positioner}>
          <Dialog.Content className={styles.dialog} data-view={tool} aria-describedby={undefined}>
            <header>
              <Dialog.Title className={styles.title}>{tool === 'map' ? '文章导图' : '版本对比'}</Dialog.Title>
              <Dialog.CloseTrigger className={styles.close} aria-label="关闭">×</Dialog.CloseTrigger>
            </header>
            <Suspense fallback={<p role="status">正在加载…</p>}>
              {tool === 'map' ? <MindMap onClose={onClose} /> : <Revisions slug={slug} previousVisit={previousVisit} />}
            </Suspense>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
