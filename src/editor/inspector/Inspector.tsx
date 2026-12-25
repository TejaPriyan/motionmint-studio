import { LuArrowLeft, LuAudioLines, LuCopy, LuFilm, LuImage, LuSticker, LuTrash2, LuType } from 'react-icons/lu';
import { getAsset } from '../../core/project.ts';
import { getSticker } from '../../core/stickers.ts';
import type { Clip } from '../../core/types.ts';
import { deleteSelected, duplicateSelected } from '../../state/actions.ts';
import { useProject, useSelectedClip, useSession } from '../../state/hooks.ts';
import { Button, IconButton } from '../../ui/controls.tsx';
import { useFeedback } from '../../ui/feedback.tsx';
import { AudioInspector } from './AudioInspector.tsx';
import { ProjectInspector } from './ProjectInspector.tsx';
import { StickerInspector } from './StickerInspector.tsx';
import { TextInspector } from './TextInspector.tsx';
import { VisualInspector } from './VisualInspector.tsx';

const ICONS = { video: LuFilm, image: LuImage, audio: LuAudioLines, text: LuType, sticker: LuSticker } as const;
const KIND = { video: 'Video clip', image: 'Photo', audio: 'Audio clip', text: 'Text', sticker: 'Sticker' } as const;

function useClipTitle(clip: Clip): string {
  const project = useProject();
  if (clip.type === 'text') return clip.text.replace(/\s+/g, ' ').trim().slice(0, 40) || 'Text';
  if (clip.type === 'sticker') return getSticker(clip.stickerId).name;
  return clip.name ?? getAsset(project, clip.assetId)?.name ?? KIND[clip.type];
}

function ClipHeader({ clip }: { clip: Clip }) {
  const session = useSession();
  const Icon = ICONS[clip.type];
  const title = useClipTitle(clip);
  return (
    <header className="inspector__head">
      <span className={`inspector__icon inspector__icon--${clip.type}`} aria-hidden="true">
        <Icon size={16} />
      </span>
      <div className="inspector__titles">
        <h2 className="inspector__title" title={title}>{title}</h2>
        <span className="inspector__kind">{KIND[clip.type]}</span>
      </div>
      <IconButton small label="Back to project settings" onClick={() => session.store.select(null)}>
        <LuArrowLeft size={16} aria-hidden="true" />
      </IconButton>
    </header>
  );
}

/** Settings for whatever is selected; the whole project's settings when nothing is. */
export function Inspector() {
  const session = useSession();
  const { toast } = useFeedback();
  const selected = useSelectedClip();
  const run = (res: { ok: boolean; message?: string }) => {
    if (res.message) toast(res.message, { kind: res.ok ? 'info' : 'error' });
  };

  if (!selected) {
    return (
      <div className="inspector" aria-label="Project settings">
        <header className="inspector__head">
          <div className="inspector__titles">
            <h2 className="inspector__title">Project settings</h2>
            <span className="inspector__kind">Nothing selected</span>
          </div>
        </header>
        <div className="inspector__body">
          <ProjectInspector />
        </div>
      </div>
    );
  }

  const { clip } = selected;
  return (
    <div className="inspector" aria-label={`${KIND[clip.type]} settings`}>
      <ClipHeader clip={clip} />
      <div className="inspector__body">
        {clip.type === 'text' && <TextInspector clip={clip} />}
        {clip.type === 'sticker' && <StickerInspector clip={clip} />}
        {clip.type === 'audio' && <AudioInspector clip={clip} />}
        {(clip.type === 'video' || clip.type === 'image') && <VisualInspector clip={clip} />}
      </div>
      <footer className="inspector__foot">
        <Button small onClick={() => run(duplicateSelected(session))}>
          <LuCopy size={14} aria-hidden="true" /> Duplicate
        </Button>
        <Button small variant="danger" onClick={() => run(deleteSelected(session))}>
          <LuTrash2 size={14} aria-hidden="true" /> Delete
        </Button>
      </footer>
    </div>
  );
}
