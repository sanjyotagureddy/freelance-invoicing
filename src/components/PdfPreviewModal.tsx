import React, { useEffect, useRef, useState } from 'react';
import { ArrowSquareOut, DownloadSimple, FilePdf, Printer } from '@phosphor-icons/react';
import { fetchAuthenticatedPdfObjectUrl } from '../api';
import { Button } from './ui/button';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';

export interface PdfPreviewItem {
  apiPath: string;
  postBody?: unknown;
  url: string;
  filename: string;
}

export function PdfPreviewModal({
  item,
  onClose,
}: {
  item: PdfPreviewItem | null;
  onClose: () => void;
}) {
  const [printerFriendly, setPrinterFriendly] = useState(false);
  const [overrideUrl, setOverrideUrl] = useState<string | null>(null);
  const [loadingAlt, setLoadingAlt] = useState(false);
  const overrideUrlRef = useRef<string | null>(null);

  useEffect(() => {
    setPrinterFriendly(false);
    if (overrideUrlRef.current) {
      URL.revokeObjectURL(overrideUrlRef.current);
      overrideUrlRef.current = null;
    }
    setOverrideUrl(null);
  }, [item]);

  useEffect(() => {
    return () => {
      if (overrideUrlRef.current) {
        URL.revokeObjectURL(overrideUrlRef.current);
        overrideUrlRef.current = null;
      }
    };
  }, []);

  if (!item) return null;

  const activeUrl = overrideUrl || item.url;
  const activeFilename = printerFriendly
    ? item.filename.replace(/\.pdf$/i, '-printer-friendly.pdf')
    : item.filename;

  const togglePrinterFriendly = async () => {
    const next = !printerFriendly;
    setPrinterFriendly(next);
    if (!next) {
      if (overrideUrlRef.current) {
        URL.revokeObjectURL(overrideUrlRef.current);
        overrideUrlRef.current = null;
      }
      setOverrideUrl(null);
      return;
    }
    setLoadingAlt(true);
    try {
      const sep = item.apiPath.includes('?') ? '&' : '?';
      const fetched = await fetchAuthenticatedPdfObjectUrl(
        `${item.apiPath}${sep}printerFriendly=1`,
        item.postBody
      );
      if (overrideUrlRef.current) {
        URL.revokeObjectURL(overrideUrlRef.current);
      }
      overrideUrlRef.current = fetched.url;
      setOverrideUrl(fetched.url);
    } catch {
      setPrinterFriendly(false);
    } finally {
      setLoadingAlt(false);
    }
  };

  return (
    <Dialog
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      labelledBy="pdf-preview-title"
      maxWidthClassName="max-w-5xl"
    >
      <DialogHeader
        titleId="pdf-preview-title"
        title={
          <span className="inline-flex items-center gap-2">
            <FilePdf className="h-5 w-5 text-rose-500" weight="duotone" aria-hidden="true" />
            <span>{activeFilename}</span>
          </span>
        }
        subtitle="Preview, print, or save this PDF document"
        onClose={onClose}
      />

      <DialogBody className="p-0 overflow-hidden bg-slate-100 dark:bg-slate-900">
        {loadingAlt ? (
          <div className="h-[74vh] flex items-center justify-center text-xs text-[var(--text-secondary)]">
            Generating printer-friendly PDF...
          </div>
        ) : (
          <iframe
            src={activeUrl}
            title={activeFilename}
            className="w-full h-[74vh] border-0 block bg-white"
          />
        )}
      </DialogBody>

      <DialogFooter className="justify-between flex-wrap gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={printerFriendly ? 'primary' : 'outline'}
            disabled={loadingAlt}
            onClick={() => void togglePrinterFriendly()}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>{printerFriendly ? 'Printer-Friendly: ON' : 'Printer-Friendly (B&W)'}</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              window.open(activeUrl, '_blank');
            }}
          >
            <ArrowSquareOut className="h-4 w-4" aria-hidden="true" />
            <span>Open in New Tab</span>
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={activeUrl}
            download={activeFilename}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 transition-opacity"
          >
            <DownloadSimple className="h-4 w-4" aria-hidden="true" />
            <span>Download PDF</span>
          </a>
          <Button size="sm" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </DialogFooter>
    </Dialog>
  );
}
