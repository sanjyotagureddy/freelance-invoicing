import React, { useEffect, useState } from 'react';
import { Scales, ShieldWarning } from '@phosphor-icons/react';
import { LEGAL_DOCUMENTS, type LegalDocId } from '../../shared/legal';
import { APP_AUTHOR, APP_AUTHOR_GITHUB_URL, APP_NAME } from '../../shared/types';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';

const DOC_ORDER: LegalDocId[] = ['disclaimer', 'terms', 'privacy', 'licenses'];

export function LegalModal({
  open,
  initialDoc = 'disclaimer',
  onOpenChange,
}: {
  open: boolean;
  initialDoc?: LegalDocId;
  onOpenChange: (open: boolean) => void;
}) {
  const [activeDoc, setActiveDoc] = useState<LegalDocId>(initialDoc);

  useEffect(() => {
    if (open) {
      setActiveDoc(initialDoc);
    }
  }, [open, initialDoc]);

  const doc = LEGAL_DOCUMENTS[activeDoc];

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      labelledBy="legal-modal-title"
      maxWidthClassName="max-w-2xl"
    >
      <DialogHeader
        titleId="legal-modal-title"
        title={
          <span className="inline-flex items-center gap-2">
            <Scales
              className="h-5 w-5 text-[var(--accent-primary)]"
              weight="duotone"
              aria-hidden="true"
            />
            <span>{APP_NAME} · Legal, Terms &amp; Statutory Notices</span>
          </span>
        }
        subtitle="Offline documentation · Full copies are bundled in the installed legal directory"
        onClose={() => onOpenChange(false)}
      />

      <DialogBody className="space-y-4">
        <div
          role="tablist"
          aria-label="Legal Documents"
          className="flex flex-wrap gap-1.5 border-b border-[var(--border-default)] pb-3"
        >
          {DOC_ORDER.map((id) => {
            const spec = LEGAL_DOCUMENTS[id];
            const selected = activeDoc === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveDoc(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  selected
                    ? 'bg-[var(--accent-primary)] text-white shadow-sm'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {spec.tabLabel}
              </button>
            );
          })}
        </div>

        <Alert variant="warning" title="Non-Accredited Tax & Invoicing Software">
          <span className="inline-flex items-start gap-1.5">
            <ShieldWarning className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {APP_NAME} is not accredited by GSTN, CBIC, CBDT, TRACES, or ICAI. Consult a{' '}
              <strong>Chartered Accountant (CA)</strong> or qualified legal/tax authority before
              statutory filing or regulatory reliance.
            </span>
          </span>
        </Alert>

        <div className="space-y-3">
          <div>
            <h3 className="text-base font-bold text-[var(--text-primary)]">{doc.title}</h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">{doc.subtitle}</p>
          </div>

          <div className="space-y-3 max-h-[42vh] overflow-y-auto pr-1">
            {doc.sections.map((section) => (
              <div
                key={section.heading}
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40 p-3.5 space-y-1.5"
              >
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  {section.heading}
                </div>
                {section.paragraphs.map((p, idx) => (
                  <p key={idx} className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {p}
                  </p>
                ))}
              </div>
            ))}
          </div>
        </div>
      </DialogBody>

      <DialogFooter className="justify-between">
        <span className="text-xs text-[var(--text-secondary)]">
          Author:{' '}
          <a
            href={APP_AUTHOR_GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--accent-primary)] hover:underline underline-offset-2 font-medium"
          >
            {APP_AUTHOR}
          </a>
        </span>
        <Button variant="primary" onClick={() => onOpenChange(false)}>
          Close
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
