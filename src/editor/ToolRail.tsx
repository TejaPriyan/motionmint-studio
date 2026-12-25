import type { IconType } from 'react-icons/lib';
import { LuArrowLeftRight, LuAudioLines, LuFilm, LuLayoutTemplate, LuSparkles, LuSticker, LuType } from 'react-icons/lu';

export type ToolId = 'media' | 'templates' | 'text' | 'audio' | 'effects' | 'stickers' | 'transitions';

export const TOOLS: { id: ToolId; label: string; icon: IconType; title: string }[] = [
  { id: 'media', label: 'Media', icon: LuFilm, title: 'Photos, videos and audio in this project' },
  { id: 'templates', label: 'Templates', icon: LuLayoutTemplate, title: 'Start a new project from a template' },
  { id: 'text', label: 'Text', icon: LuType, title: 'Add titles and captions' },
  { id: 'audio', label: 'Audio', icon: LuAudioLines, title: 'Add music and sound' },
  { id: 'effects', label: 'Effects', icon: LuSparkles, title: 'Filters and camera motion' },
  { id: 'stickers', label: 'Stickers', icon: LuSticker, title: 'Add vector stickers' },
  { id: 'transitions', label: 'Transitions', icon: LuArrowLeftRight, title: 'Blend between clips' },
];

interface Props {
  active: ToolId;
  /** False when the panel is collapsed (small screens), so no tool shows as active. */
  panelOpen: boolean;
  onSelect: (tool: ToolId) => void;
}

export function ToolRail({ active, panelOpen, onSelect }: Props) {
  return (
    <nav className="rail" aria-label="Tools">
      {TOOLS.map(({ id, label, icon: Icon, title }) => {
        const on = panelOpen && active === id;
        return (
          <button key={id} type="button" className={`rail__btn${on ? ' is-on' : ''}`} aria-pressed={on} data-tip={title} data-tip-pos="right" onClick={() => onSelect(id)}>
            <Icon size={20} aria-hidden="true" />
            <span>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
