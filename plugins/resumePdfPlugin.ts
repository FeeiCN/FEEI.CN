import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import type {LoadContext, Plugin} from '@docusaurus/types';

export default function resumePdfPlugin({siteDir}: LoadContext): Plugin {
  const inputs = [
    'docs/05-吴飞飞/01-关于/07-我的简历.md',
    'src/components/About/ResumePreview.tsx',
    'src/components/About/resume.module.css',
    'scripts/resume_pdf.mjs',
  ].map(file => join(siteDir, file));

  return {
    name: 'resume-pdf',
    getPathsToWatch: () => inputs,
    loadContent() {
      const hash = createHash('sha256');
      for (const file of inputs) hash.update(readFileSync(file));
      return '/files/feei-resume.pdf?v=' + hash.digest('hex').slice(0, 16);
    },
    async contentLoaded({content, actions}) {
      await actions.createData('download.json', JSON.stringify({href: content}));
    },
    async postBuild({outDir, content}) {
      const {publishResume} = await import('../scripts/resume_pdf.mjs');
      await publishResume(siteDir, outDir, content, process.env.FEEI_EXPORT_RESUME === '1');
    },
  };
}
