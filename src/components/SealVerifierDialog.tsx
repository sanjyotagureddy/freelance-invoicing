import React, { useState } from 'react';
import { CheckCircle, SealCheck, Warning } from '@phosphor-icons/react';
import type { StandaloneSealVerificationResultDTO } from '../../shared/types';
import { apiRequest } from '../api';
import { formatInr } from '../utils/format';
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { Input, Label, Textarea } from './ui/input';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const SealVerifierDialog: React.FC<Props> = ({ open, onOpenChange }) => {
  const [proofJson, setProofJson] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [pdfBase64, setPdfBase64] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<StandaloneSealVerificationResultDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setProofJson('');
    setFileName(null);
    setPdfBase64(null);
    setResult(null);
    setError(null);
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setResult(null);
    setError(null);
    setFileName(file.name);
    if (file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf') {
      setProofJson('');
      const buf = new Uint8Array(await file.arrayBuffer());
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < buf.length; i += chunkSize) {
        binary += String.fromCharCode(...buf.subarray(i, i + chunkSize));
      }
      setPdfBase64(btoa(binary));
    } else {
      setPdfBase64(null);
      setProofJson(await file.text());
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pdfBase64 && !proofJson.trim()) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await apiRequest<StandaloneSealVerificationResultDTO>('/verify-seal', {
        method: 'POST',
        body: JSON.stringify(pdfBase64 ? { pdfBase64 } : { proofJson: proofJson.trim() }),
      });
      setResult(res);
    } catch (err: any) {
      setError(err?.message || 'Unable to verify integrity seal');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
      labelledBy="seal-verifier-title"
      maxWidthClassName="max-w-xl"
    >
      <DialogHeader
        titleId="seal-verifier-title"
        title="Verify Invoice Integrity Seal"
        subtitle="Validates using the embedded Ed25519 public key and signed payload — independent of database keys"
        onClose={() => {
          reset();
          onOpenChange(false);
        }}
      />
      <form onSubmit={handleVerify}>
        <DialogBody className="space-y-4">
          <Alert variant="info" title="About Self-Signed Integrity Seals">
            This checks whether invoice fields (totals, bank details, GST/TDS split, notes) match
            the embedded Ed25519 software key seal. Self-signed seals provide tamper detection only
            and are not a statutory CA-issued DSC / e-Sign. Offline CLI:{' '}
            <code className="font-mono">node scripts/verify-seal.mjs &lt;file.pdf&gt;</code>
          </Alert>

          <div>
            <Label htmlFor="seal-file-upload">
              Select Exported Invoice PDF or <code className="font-mono">.lekhyra-seal.json</code>
            </Label>
            <Input
              id="seal-file-upload"
              type="file"
              accept=".pdf,.json,.lekhyra-seal.json,application/pdf,application/json"
              onChange={(e) => void handleFileChange(e.target.files?.[0])}
            />
            {fileName && (
              <div className="text-xs text-[var(--text-secondary)] mt-1">
                Loaded file: <span className="font-mono">{fileName}</span>
              </div>
            )}
          </div>

          {!pdfBase64 && (
            <div>
              <Label htmlFor="seal-json-paste">
                Or Paste <code className="font-mono">.lekhyra-seal.json</code> Contents
              </Label>
              <Textarea
                id="seal-json-paste"
                rows={4}
                className="font-mono text-xs"
                placeholder='{"format":"lekhyra-seal-v1", ...}'
                value={proofJson}
                onChange={(e) => {
                  setProofJson(e.target.value);
                  setResult(null);
                }}
              />
            </div>
          )}

          {error && <Alert variant="danger">{error}</Alert>}

          {result && (
            <div
              className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                result.valid
                  ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)]/50'
                  : 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-sm">
                  {result.valid ? (
                    <CheckCircle
                      className="h-4 w-4 text-[var(--status-success)]"
                      weight="duotone"
                      aria-hidden="true"
                    />
                  ) : (
                    <Warning
                      className="h-4 w-4 text-[var(--status-danger)]"
                      weight="duotone"
                      aria-hidden="true"
                    />
                  )}
                  <span>
                    {result.valid
                      ? 'Self-Signed Integrity Seal Valid'
                      : 'Integrity Seal Verification Failed'}
                  </span>
                </div>
                <Badge variant={result.valid ? 'success' : 'danger'}>
                  {result.valid ? 'VALID' : 'INVALID'}
                </Badge>
              </div>
              {result.reason && (
                <div className="text-[var(--status-danger)] font-medium">{result.reason}</div>
              )}
              {result.invoiceNumber && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[var(--text-secondary)] pt-1">
                  <div>
                    <strong className="text-[var(--text-primary)]">Invoice:</strong>{' '}
                    {result.invoiceNumber} ({result.invoiceDate})
                  </div>
                  <div>
                    <strong className="text-[var(--text-primary)]">Net Payable:</strong>{' '}
                    {typeof result.netPayablePaise === 'number'
                      ? formatInr(result.netPayablePaise)
                      : '-'}
                  </div>
                  <div>
                    <strong className="text-[var(--text-primary)]">Seller:</strong>{' '}
                    {result.sellerName || '-'}
                  </div>
                  <div>
                    <strong className="text-[var(--text-primary)]">Buyer:</strong>{' '}
                    {result.buyerName || '-'}
                  </div>
                  <div>
                    <strong className="text-[var(--text-primary)]">Entity Label:</strong>{' '}
                    {result.signedBy || '-'}
                  </div>
                  <div>
                    <strong className="text-[var(--text-primary)]">Applied by User:</strong>{' '}
                    {result.signedByUser ? `@${result.signedByUser}` : 'N/A'}
                  </div>
                </div>
              )}
              {result.computedFingerprint && (
                <div className="font-mono text-xs text-[var(--text-muted)] break-all pt-1 border-t border-[var(--border-default)]">
                  Key: {result.computedFingerprint} · SHA256: {result.computedDigest?.slice(0, 24)}
                </div>
              )}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              reset();
              onOpenChange(false);
            }}
          >
            Close
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={verifying || (!pdfBase64 && !proofJson.trim())}
          >
            <SealCheck className="h-4 w-4" aria-hidden="true" />
            <span>{verifying ? 'Verifying...' : 'Verify Seal'}</span>
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
};
