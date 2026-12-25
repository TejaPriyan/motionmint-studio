import { isVisualClip, type Track, type VisualClip } from '../../core/types.ts';
import { selectVisualAtPlayhead } from '../../state/actions.ts';
import { useSelectedClip, useSession } from '../../state/hooks.ts';
import { useFeedback } from '../../ui/feedback.tsx';

/** The selected photo/video clip that effects and transitions act on, plus a way to pick one when nothing is selected. */
export function useVisualTarget(): { clip: VisualClip | undefined; track: Track | undefined; pickAtPlayhead: () => void } {
  const session = useSession();
  const { toast } = useFeedback();
  const sel = useSelectedClip();
  const clip = sel && isVisualClip(sel.clip) ? sel.clip : undefined;
  return {
    clip,
    track: clip ? sel?.track : undefined,
    pickAtPlayhead: () => {
      const res = selectVisualAtPlayhead(session);
      if (!res.ok && res.message) toast(res.message, { kind: 'info' });
    },
  };
}
