import { useMemo, useState } from 'react';
import { LuPlus, LuSearch } from 'react-icons/lu';
import { TEMPLATES, TEMPLATE_CATEGORIES, templateDuration, templateSlotCount, type TemplateCategory, type TemplateDef } from '../core/templates.ts';
import { formatDuration } from '../core/util.ts';
import { Button } from '../ui/controls.tsx';
import { useTemplateThumbs } from './templateThumbs.ts';

interface Props {
  onPick: (def: TemplateDef) => void;
  /** Shows a "Blank project" card first when given. */
  onBlank?: () => void;
  /** Tighter cards for the editor's side panel. */
  dense?: boolean;
}

export function matchesTemplate(def: TemplateDef, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [def.name, def.blurb, def.category, ...def.tags].some((s) => s.toLowerCase().includes(q));
}

/** Searchable, filterable template cards. Each thumbnail is a frame rendered from the template itself. */
export function TemplateGallery({ onPick, onBlank, dense }: Props) {
  const thumbs = useTemplateThumbs();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<TemplateCategory | 'All'>('All');
  const shown = useMemo(() => TEMPLATES.filter((t) => (category === 'All' || t.category === category) && matchesTemplate(t, query)), [query, category]);
  const filtering = query.trim() !== '' || category !== 'All';

  return (
    <div className={`gallery${dense ? ' gallery--dense' : ''}`}>
      <div className="gallery__tools">
        <label className="search">
          <LuSearch size={16} aria-hidden="true" />
          <input type="search" className="search__input" placeholder="Search templates" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search templates" />
        </label>
        <div className="gallery__chips" role="group" aria-label="Filter by category">
          {(['All', ...TEMPLATE_CATEGORIES] as const).map((c) => (
            <button key={c} type="button" className="chip" aria-pressed={category === c} onClick={() => setCategory(c)}>
              {c}
            </button>
          ))}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {shown.length} {shown.length === 1 ? 'template' : 'templates'} shown
      </p>
      <ul className="gallery__grid">
        {onBlank && !filtering && (
          <li>
            <button type="button" className="tcard tcard--blank" onClick={onBlank}>
              <span className="tcard__thumb tcard__thumb--blank">
                <LuPlus size={28} aria-hidden="true" />
              </span>
              <span className="tcard__name">Blank project</span>
              <span className="tcard__blurb">Start from an empty timeline in any shape.</span>
            </button>
          </li>
        )}
        {shown.map((def) => (
          <li key={def.id}>
            <button type="button" className="tcard" onClick={() => onPick(def)} aria-label={`${def.name}, ${def.category} template, ${templateSlotCount(def)} media slots`}>
              <span className="tcard__thumb">{thumbs[def.id] ? <img src={thumbs[def.id]} alt="" draggable={false} /> : <span className="tcard__loading" aria-hidden="true" />}</span>
              <span className="tcard__name">{def.name}</span>
              <span className="tcard__blurb">{def.blurb}</span>
              <span className="tcard__meta">
                <span className="badge">{def.aspect}</span>
                <span className="badge">{formatDuration(templateDuration(def))}</span>
                <span className="badge">
                  {templateSlotCount(def)} {templateSlotCount(def) === 1 ? 'slot' : 'slots'}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {shown.length === 0 && (
        <div className="empty">
          <h3>No templates match{query.trim() ? ` "${query.trim()}"` : ''}</h3>
          <p>Try a different word, or clear the filters to see all {TEMPLATES.length} templates.</p>
          <Button
            small
            onClick={() => {
              setQuery('');
              setCategory('All');
            }}
          >
            Clear filters
          </Button>
        </div>
      )}
    </div>
  );
}
