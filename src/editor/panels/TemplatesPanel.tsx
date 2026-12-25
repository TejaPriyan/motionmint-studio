import { useState } from 'react';
import type { TemplateDef } from '../../core/templates.ts';
import type { Project } from '../../core/types.ts';
import { TemplateGallery } from '../../home/TemplateGallery.tsx';
import { TemplateSetupDialog } from '../../home/TemplateSetupDialog.tsx';
import type { MediaLibrary } from '../../media/library.ts';
import { Panel } from './Panel.tsx';

/** Templates start a NEW project, so what you are editing now is saved and stays on the home screen. */
export function TemplatesPanel({ onUseTemplate }: { onUseTemplate: (project: Project, library: MediaLibrary) => void }) {
  const [def, setDef] = useState<TemplateDef | null>(null);
  return (
    <Panel title="Templates" lead="Pick a layout, add your photos, and start a new project. The project you are editing stays saved.">
      <TemplateGallery dense onPick={setDef} />
      {def && (
        <TemplateSetupDialog
          def={def}
          onClose={() => setDef(null)}
          onUse={(project, library) => {
            setDef(null);
            onUseTemplate(project, library);
          }}
        />
      )}
    </Panel>
  );
}
