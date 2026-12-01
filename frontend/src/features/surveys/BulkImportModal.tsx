import { useState } from 'react';
import { Download, FileUp, Loader2, Trash2, X } from 'lucide-react';
import { apiFetch, ApiError, getAccessToken } from '@/api/client';
import {
  QUESTION_TYPE_LABELS,
  type BulkImportPreviewResponse,
  type ImportedQuestionCandidate,
  type QuestionType,
} from '@/types/survey';

interface BulkImportModalProps {
  versionId: string;
  onClose: () => void;
  onImported: () => void;
}

export function BulkImportModal({ versionId, onClose, onImported }: BulkImportModalProps) {
  const [preview, setPreview] = useState<BulkImportPreviewResponse | null>(null);
  const [rows, setRows] = useState<ImportedQuestionCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const downloadTemplate = async (fmt: 'csv' | 'xlsx') => {
    const token = getAccessToken();
    const res = await fetch(`/api/v1/surveys/import-template/${fmt}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `surveysphere_import_template.${fmt}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUpload = async (file: File) => {
    setError(null);
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiFetch<BulkImportPreviewResponse>(
        `/surveys/versions/${versionId}/import/preview`,
        { method: 'POST', body: formData }
      );
      setPreview(res);
      setRows(res.candidates);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to parse file');
    } finally {
      setLoading(false);
    }
  };

  const updateRow = (index: number, patch: Partial<ImportedQuestionCandidate>) => {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const handleConfirm = async () => {
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/surveys/versions/${versionId}/import/confirm`, {
        method: 'POST',
        body: JSON.stringify({ questions: rows }),
      });
      onImported();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Import confirmation failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0B3048]/70 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[90vh] overflow-hidden rounded-2xl bg-[#F2F0E9] text-[#0B3048] flex flex-col shadow-2xl">
        <div className="px-6 py-4 bg-[#0B3048] text-[#F2F0E9] flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold">Bulk Question Import</h2>
            <p className="text-xs text-[#F2F0E9]/70">
              Upload CSV, Excel (.xlsx), Word (.docx), or text-based PDF. Saved as draft only.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-[#F2F0E9]/10">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => downloadTemplate('csv')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B3048]/25 px-3 py-1.5 text-xs font-semibold hover:bg-[#0B3048] hover:text-[#F2F0E9]"
              >
                <Download className="h-3.5 w-3.5" />
                CSV Template
              </button>
              <button
                type="button"
                onClick={() => downloadTemplate('xlsx')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B3048]/25 px-3 py-1.5 text-xs font-semibold hover:bg-[#0B3048] hover:text-[#F2F0E9]"
              >
                <Download className="h-3.5 w-3.5" />
                Excel Template
              </button>
            </div>

            <label className="inline-flex items-center gap-2 rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2 text-xs font-bold cursor-pointer">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
              <span>Select File (.csv, .xlsx, .docx, .pdf)</span>
              <input
                type="file"
                accept=".csv,.xlsx,.docx,.pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUpload(f);
                }}
              />
            </label>
          </div>

          {error && (
            <div className="rounded-xl bg-[#0B3048] text-[#F2F0E9] px-4 py-3 text-sm">{error}</div>
          )}

          {preview && (
            <>
              <div className="flex flex-wrap gap-3 text-xs font-semibold">
                <span className="rounded-full bg-[#0B3048] text-[#F2F0E9] px-3 py-1">
                  Extracted: {preview.total_extracted}
                </span>
                <span className="rounded-full bg-[#B9F12F] text-[#0B3048] px-3 py-1">
                  Valid: {preview.valid_count}
                </span>
                <span className="rounded-full border border-[#0B3048]/30 px-3 py-1">
                  Duplicates Flagged: {preview.duplicate_count}
                </span>
                <span className="rounded-full border border-[#0B3048]/30 px-3 py-1">
                  Validation Warnings: {preview.error_count}
                </span>
              </div>

              <div className="space-y-3">
                {rows.map((row, idx) => (
                  <div
                    key={`${row.row_number}-${idx}`}
                    className="rounded-xl border border-[#0B3048]/20 bg-white/70 p-4 space-y-2.5"
                  >
                    <div className="flex items-start gap-3">
                      <span className="text-xs font-bold bg-[#0B3048] text-[#B9F12F] px-2 py-0.5 rounded">
                        #{idx + 1}
                      </span>
                      <input
                        value={row.text}
                        onChange={(e) => updateRow(idx, { text: e.target.value })}
                        className="flex-1 rounded-lg border border-[#0B3048]/20 bg-white px-3 py-1.5 text-sm font-medium"
                      />
                      <select
                        value={row.question_type}
                        onChange={(e) =>
                          updateRow(idx, { question_type: e.target.value as QuestionType })
                        }
                        className="rounded-lg border border-[#0B3048]/20 bg-white px-2.5 py-1.5 text-xs"
                      >
                        {Object.entries(QUESTION_TYPE_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 rounded-lg border border-[#0B3048]/20 hover:bg-[#0B3048] hover:text-[#F2F0E9]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <label className="inline-flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={row.is_required}
                          onChange={(e) => updateRow(idx, { is_required: e.target.checked })}
                        />
                        Required
                      </label>
                      <input
                        value={row.options.join(' | ')}
                        onChange={(e) =>
                          updateRow(idx, {
                            options: e.target.value
                              .split('|')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                        placeholder="Options separated by |"
                        className="flex-1 min-w-[200px] rounded border border-[#0B3048]/15 bg-white px-2.5 py-1"
                      />
                      {row.is_duplicate && (
                        <span className="rounded bg-[#0B3048] text-[#B9F12F] px-2 py-0.5 font-semibold">
                          Duplicate Detected
                        </span>
                      )}
                      {row.validation_errors.map((ve) => (
                        <span key={ve} className="rounded bg-[#0B3048]/10 px-2 py-0.5 font-semibold">
                          {ve}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[#0B3048]/15 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#0B3048]/25 px-4 py-2 text-sm font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={rows.length === 0 || saving}
            onClick={handleConfirm}
            className="inline-flex items-center gap-2 rounded-lg bg-[#B9F12F] text-[#0B3048] px-5 py-2 text-sm font-bold disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Import {rows.length} Questions to Draft
          </button>
        </div>
      </div>
    </div>
  );
}
