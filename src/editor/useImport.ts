import { useCallback, useState } from 'react';
import type { Asset, AssetKind } from '../core/types.ts';
import { importMedia } from '../state/actions.ts';
import { useSession } from '../state/hooks.ts';
import { useFeedback } from '../ui/feedback.tsx';

export interface ImportOptions {
  allowed?: AssetKind[];
  addToTimeline?: boolean;
}

/**
 * Imports files into the open project and tells the person what happened: one
 * toast per problem file (with a plain-language reason) and one summary.
 */
export function useImport() {
  const session = useSession();
  const { toast } = useFeedback();
  const [progress, setProgress] = useState<{ done: number; total: number; name: string } | null>(null);

  const run = useCallback(
    async (files: File[] | FileList | null, opts: ImportOptions = {}): Promise<Asset[]> => {
      const list = files ? Array.from(files) : [];
      if (!list.length) return [];
      setProgress({ done: 0, total: list.length, name: list[0]!.name });
      try {
        const res = await importMedia(session, list, { ...opts, onProgress: (done, total, name) => setProgress({ done, total, name }) });
        for (const issue of res.issues) toast(`${issue.fileName}: ${issue.message}`, { kind: issue.severity === 'error' ? 'error' : 'info', ms: 10000 });
        if (res.assets.length) toast(`Added ${res.assets.length} ${res.assets.length === 1 ? 'file' : 'files'}${opts.addToTimeline ? ' to the timeline' : ' to your media'}.`, { kind: 'ok' });
        return res.assets;
      } finally {
        setProgress(null);
      }
    },
    [session, toast],
  );
  return { run, progress };
}
