import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { JournalAssetRecord, JournalDocument } from '../../types';
import { NuqtaIcon } from '../NuqtaIcon';
import { Modal, dialogs, feedback } from '../ui';
import {
  classifyImportFile,
  collectDroppedEntries,
  type JournalImportCandidate
} from '../../lib/journal/importer';
import { extractAssetRefs, findOrphanAssetIds } from '../../lib/journal/model';
import type { JournalImportSummary } from '../../store/nuqtaStore';
import {
  listCachedJournalAssets,
  removeJournalAsset,
  useJournalAssetsVersion
} from '../../lib/journal/assets';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/* ================================================================ Import */

export interface JournalImportModalProps {
  open: boolean;
  onClose: () => void;
  isAr: boolean;
  initialCandidates: JournalImportCandidate[];
  targetLabel?: string;
  runImport: (
    candidates: JournalImportCandidate[],
    options: {
      conflictPolicy: 'copy' | 'skip';
      signal: AbortSignal;
      onProgress: (done: number, total: number) => void;
    }
  ) => Promise<JournalImportSummary>;
  onFinished: (summary: JournalImportSummary) => void;
}

const SKIP_REASON_LABEL: Record<string, { en: string; ar: string }> = {
  unsupported: { en: 'Unsupported type', ar: 'نوع غير مدعوم' },
  empty: { en: 'Empty file', ar: 'ملف فارغ' },
  too_large: { en: 'Too large (over 12 MB)', ar: 'كبير جداً (أكثر من 12MB)' },
  unreadable: { en: 'Unreadable encoding', ar: 'تعذّرت قراءة الترميز' },
  duplicate: { en: 'Duplicate name skipped', ar: 'اسم مكرر — تم التخطي' },
  limit: { en: 'Import limit reached (200 files)', ar: 'بلغ حد الاستيراد (200 ملف)' }
};

export const JournalImportModal: React.FC<JournalImportModalProps> = ({
  open,
  onClose,
  isAr,
  initialCandidates,
  targetLabel,
  runImport,
  onFinished
}) => {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const [candidates, setCandidates] = useState<JournalImportCandidate[]>([]);
  const [conflictPolicy, setConflictPolicy] = useState<'copy' | 'skip'>('copy');
  const [status, setStatus] = useState<'idle' | 'importing' | 'done'>('idle');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [summary, setSummary] = useState<JournalImportSummary | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const dragDepth = useRef(0);

  useEffect(() => {
    if (!open) return;
    setCandidates(initialCandidates);
    setConflictPolicy('copy');
    setStatus('idle');
    setProgress({ done: 0, total: initialCandidates.length });
    setSummary(null);
    setDragActive(false);
    abortRef.current?.abort();
    abortRef.current = null;
  }, [open, initialCandidates]);

  useEffect(() => {
    if (!open) return;
    folderInputRef.current?.setAttribute('webkitdirectory', '');
    folderInputRef.current?.setAttribute('directory', '');
  }, [open]);

  const supported = useMemo(
    () => candidates.filter((candidate) => classifyImportFile(candidate.file.name || candidate.path)),
    [candidates]
  );
  const unsupported = candidates.length - supported.length;
  const totalBytes = useMemo(
    () => candidates.reduce((sum, candidate) => sum + (candidate.file.size || 0), 0),
    [candidates]
  );

  const appendCandidates = useCallback((incoming: JournalImportCandidate[]) => {
    if (incoming.length === 0) return;
    setCandidates((prev) => {
      const seen = new Set(prev.map((c) => `${c.path}:${c.file.size}:${c.file.lastModified}`));
      const unique = incoming.filter((c) => {
        const key = `${c.path}:${c.file.size}:${c.file.lastModified}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      return [...prev, ...unique];
    });
    setStatus('idle');
    setSummary(null);
  }, []);

  const handleDrop = async (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current = 0;
    setDragActive(false);
    if (status === 'importing') return;
    try {
      const dropped = await collectDroppedEntries(event.dataTransfer);
      appendCandidates(dropped);
    } catch {
      feedback.error(t('Could not read the dropped files.', 'تعذّرت قراءة الملفات المُسقطة.'));
    }
  };

  const startImport = async () => {
    if (candidates.length === 0 || status === 'importing') return;
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('importing');
    setProgress({ done: 0, total: candidates.length });
    setSummary(null);
    try {
      const result = await runImport(candidates, {
        conflictPolicy,
        signal: controller.signal,
        onProgress: (done, total) => setProgress({ done, total })
      });
      setSummary(result);
      setStatus('done');
      onFinished(result);
    } catch {
      const failed: JournalImportSummary = {
        imported: [],
        skipped: candidates.map((candidate) => ({
          name: candidate.path || candidate.file.name,
          reason: 'unreadable' as const
        })),
        foldersCreated: 0,
        cancelled: false,
        persisted: false
      };
      setSummary(failed);
      setStatus('done');
      feedback.error(t('The import failed unexpectedly.', 'فشل الاستيراد بشكل غير متوقع.'));
    } finally {
      abortRef.current = null;
    }
  };

  const cancelImport = () => {
    abortRef.current?.abort();
  };

  const handleClose = () => {
    if (status === 'importing') abortRef.current?.abort();
    onClose();
  };

  const percent = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  const footer =
    status === 'done' && summary ? (
      <div className="jv-modal-actions">
        <button type="button" className="jv-btn jv-btn--ghost" onClick={handleClose}>
          {t('Close', 'إغلاق')}
        </button>
        <button
          type="button"
          className="jv-btn jv-btn--primary"
          onClick={() => {
            setCandidates([]);
            setStatus('idle');
            setSummary(null);
            setProgress({ done: 0, total: 0 });
          }}
        >
          {t('Import more', 'استيراد المزيد')}
        </button>
      </div>
    ) : status === 'importing' ? (
      <div className="jv-modal-actions">
        <button type="button" className="jv-btn jv-btn--ghost" onClick={cancelImport}>
          <NuqtaIcon name="close" className="w-3.5 h-3.5" />
          {t('Cancel import', 'إلغاء الاستيراد')}
        </button>
      </div>
    ) : (
      <div className="jv-modal-actions">
        <button type="button" className="jv-btn jv-btn--ghost" onClick={handleClose}>
          {t('Cancel', 'إلغاء')}
        </button>
        <button
          type="button"
          className="jv-btn jv-btn--primary"
          disabled={supported.length === 0}
          onClick={() => void startImport()}
        >
          <NuqtaIcon name="upload" className="w-3.5 h-3.5" />
          {t(`Import ${supported.length} file${supported.length === 1 ? '' : 's'}`, `استيراد ${supported.length} ملف`)}
        </button>
      </div>
    );

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={t('Import files into Journal', 'استيراد ملفات إلى اليوميات')}
      description={
        targetLabel
          ? t(`Destination: ${targetLabel}`, `الوجهة: ${targetLabel}`)
          : t(
              'Markdown (.md, .markdown) and plain text (.txt) files become editable notes stored on this device.',
              'ملفات Markdown ‎(.md, .markdown) والنص العادي ‎(.txt) تصبح ملاحظات قابلة للتحرير محفوظة على هذا الجهاز.'
            )
      }
      footer={footer}
      size="lg"
      closeLabel={t('Close', 'إغلاق')}
    >
      <div className="jv-import" dir={isAr ? 'rtl' : 'ltr'}>
        {status === 'idle' && (
          <>
            <div
              className={`jv-import-drop ${dragActive ? 'is-active' : ''}`}
              onDragEnter={(event) => {
                if (!event.dataTransfer?.types || !Array.from(event.dataTransfer.types).includes('Files')) return;
                event.preventDefault();
                dragDepth.current += 1;
                setDragActive(true);
              }}
              onDragOver={(event) => {
                if (!event.dataTransfer?.types || !Array.from(event.dataTransfer.types).includes('Files')) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'copy';
              }}
              onDragLeave={() => {
                dragDepth.current = Math.max(0, dragDepth.current - 1);
                if (dragDepth.current === 0) setDragActive(false);
              }}
              onDrop={(event) => void handleDrop(event)}
            >
              <span className="jv-import-drop-icon">
                <NuqtaIcon name="upload" className="w-5 h-5" />
              </span>
              <strong>{t('Drop Markdown or text files or folders here', 'أسقط ملفات أو مجلدات Markdown أو النص هنا')}</strong>
              <span className="jv-drop-hint">
                {t('Only .md, .markdown and .txt are imported. Other file types are listed as skipped.', 'يُستورد فقط ‎.md و‎.markdown و‎.txt. أنواع الملفات الأخرى تُدرج كمتخطاة.')}
              </span>
              <div className="jv-import-choices">
                <button type="button" className="jv-btn jv-btn--ghost" onClick={() => fileInputRef.current?.click()}>
                  <NuqtaIcon name="plus" className="w-3.5 h-3.5" />
                  {t('Choose files…', 'اختيار ملفات…')}
                </button>
                <button type="button" className="jv-btn jv-btn--ghost" onClick={() => folderInputRef.current?.click()}>
                  <NuqtaIcon name="folder" className="w-3.5 h-3.5" />
                  {t('Choose folder…', 'اختيار مجلد…')}
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".md,.markdown,.txt,text/markdown,text/plain"
                className="jv-hidden-input"
                aria-hidden="true"
                tabIndex={-1}
                onChange={(event) => {
                  const files = Array.from(event.target.files || []).map((file) => ({
                    file,
                    path: file.webkitRelativePath || file.name
                  }));
                  event.target.value = '';
                  appendCandidates(files);
                }}
              />
              <input
                ref={folderInputRef}
                type="file"
                multiple
                className="jv-hidden-input"
                aria-hidden="true"
                tabIndex={-1}
                onChange={(event) => {
                  const files = Array.from(event.target.files || []).map((file) => ({
                    file,
                    path: file.webkitRelativePath || file.name
                  }));
                  event.target.value = '';
                  appendCandidates(files);
                }}
              />
            </div>

            {candidates.length > 0 && (
              <div className="jv-import-queue">
                <div className="jv-import-queue-head">
                  <span>
                    {t(
                      `${candidates.length} selected · ${supported.length} supported · ${formatBytes(totalBytes)}`,
                      `${candidates.length} محدد · ${supported.length} مدعوم · ${formatBytes(totalBytes)}`
                    )}
                  </span>
                  {unsupported > 0 && (
                    <span className="jv-chip jv-chip--danger">
                      {t(`${unsupported} unsupported`, `${unsupported} غير مدعوم`)}
                    </span>
                  )}
                  <button
                    type="button"
                    className="jv-btn jv-btn--sm"
                    onClick={() => {
                      setCandidates([]);
                      setProgress({ done: 0, total: 0 });
                    }}
                  >
                    {t('Clear list', 'مسح القائمة')}
                  </button>
                </div>
                <ul className="jv-import-list">
                  {candidates.slice(0, 80).map((candidate, index) => {
                    const kind = classifyImportFile(candidate.file.name || candidate.path);
                    return (
                      <li key={`${candidate.path}-${index}`}>
                        <NuqtaIcon name={kind ? (kind === 'markdown' ? 'notebook' : 'text') : 'alert'} className="w-3.5 h-3.5" />
                        <span className="jv-row-label" title={candidate.path}>
                          {candidate.path || candidate.file.name}
                        </span>
                        <span className="jv-doc-meta">
                          {kind ? (
                            <span className="jv-chip">{kind === 'markdown' ? 'MD' : 'TXT'}</span>
                          ) : (
                            <span className="jv-chip jv-chip--danger">{t('Unsupported', 'غير مدعوم')}</span>
                          )}
                          <span>{formatBytes(candidate.file.size)}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {candidates.length > 80 && (
                  <div className="jv-property-empty">
                    {t(`+ ${candidates.length - 80} more files`, `+ ${candidates.length - 80} ملفاً آخر`)}
                  </div>
                )}
              </div>
            )}

            <div className="jv-import-options">
              <span>{t('If a note with the same name already exists:', 'إذا وُجدت ملاحظة بالاسم نفسه:')}</span>
              <label>
                <input
                  type="radio"
                  name="jv-import-conflict"
                  checked={conflictPolicy === 'copy'}
                  onChange={() => setConflictPolicy('copy')}
                />
                {t('Import as a copy (adds “(2)”)', 'استيراد كنسخة (يضيف «(2)»)')}
              </label>
              <label>
                <input
                  type="radio"
                  name="jv-import-conflict"
                  checked={conflictPolicy === 'skip'}
                  onChange={() => setConflictPolicy('skip')}
                />
                {t('Skip duplicate names (never overwrite)', 'تخطي الأسماء المكررة (بدون استبدال)')}
              </label>
            </div>
            <p className="jv-property-empty" style={{ padding: '4px 0 0' }}>
              {t(
                'Files stay on this device. Frontmatter, headings, lists, tables, code blocks and wiki links are preserved as Markdown source.',
                'تبقى الملفات على هذا الجهاز. تُحفظ البيانات الوصفية والعناوين والقوائم والجداول وكتل الكود والروابط كما هي في مصدر Markdown.'
              )}
            </p>
          </>
        )}

        {status === 'importing' && (
          <div className="jv-import-progress" role="status" aria-live="polite">
            <div className="jv-import-progress-head">
              <strong>{t('Importing…', 'جارٍ الاستيراد…')}</strong>
              <span>
                {progress.done}/{progress.total}
              </span>
            </div>
            <div
              className="jv-progress-track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              aria-label={t('Import progress', 'تقدم الاستيراد')}
            >
              <div className="jv-progress-fill" style={{ width: `${percent}%` }} />
            </div>
            <p className="jv-property-empty">
              {t(
                'Reading each file as UTF-8, detecting BOM and line endings, and creating notes.',
                'قراءة كل ملف بترميز UTF-8 واكتشاف BOM ونهايات الأسطر وإنشاء الملاحظات.'
              )}
            </p>
          </div>
        )}

        {status === 'done' && summary && (
          <div className="jv-import-summary" role="status">
            <div className={`jv-banner ${summary.cancelled ? 'jv-banner--warning' : summary.imported.length > 0 ? 'jv-banner--success' : 'jv-banner--warning'}`} style={{ border: 0, borderBottom: 0 }}>
              <span>
                {summary.cancelled
                  ? t(
                      `Import cancelled after ${summary.imported.length} of ${candidates.length} files.`,
                      `أُلغي الاستيراد بعد ${summary.imported.length} من ${candidates.length} ملف.`
                    )
                  : t(
                      `Imported ${summary.imported.length} note${summary.imported.length === 1 ? '' : 's'}${summary.skipped.length > 0 ? `, skipped ${summary.skipped.length}` : ''}.`,
                      `تم استيراد ${summary.imported.length} ملاحظة${summary.skipped.length > 0 ? ` وتخطي ${summary.skipped.length}` : ''}.`
                    )}
              </span>
            </div>
            {summary.foldersCreated > 0 && (
              <p className="jv-property-empty" style={{ padding: '6px 0' }}>
                {t(`Created ${summary.foldersCreated} folder${summary.foldersCreated === 1 ? '' : 's'} from the dropped hierarchy.`, `أُنشئ ${summary.foldersCreated} مجلد من التسلسل الهرمي.`)}
              </p>
            )}
            {!summary.persisted && (
              <div className="jv-banner jv-banner--danger" role="alert">
                <span>
                  {t(
                    'The browser could not persist the imported notes (storage may be full). Copy anything you need before reloading.',
                    'تعذّر حفظ الملاحظات المستوردة (قد تكون المساحة ممتلئة). انسخ ما تحتاجه قبل إعادة التحميل.'
                  )}
                </span>
              </div>
            )}
            {summary.imported.length > 0 && (
              <>
                <div className="jv-right-section-title">{t('Imported', 'تم استيرادها')}</div>
                <ul className="jv-import-list">
                  {summary.imported.map((item) => (
                    <li key={item.docId}>
                      <NuqtaIcon name="check" className="w-3.5 h-3.5" />
                      <span className="jv-row-label">{item.title}</span>
                      {item.renamed && (
                        <span className="jv-chip">{t(`from ${item.sourceName}`, `من ${item.sourceName}`)}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {summary.skipped.length > 0 && (
              <>
                <div className="jv-right-section-title" style={{ marginTop: 10 }}>
                  {t('Skipped', 'تم تخطيها')}
                </div>
                <ul className="jv-import-list">
                  {summary.skipped.map((item, index) => (
                    <li key={`${item.name}-${index}`}>
                      <NuqtaIcon name="alert" className="w-3.5 h-3.5" />
                      <span className="jv-row-label" title={item.name}>{item.name}</span>
                      <span className="jv-chip jv-chip--danger">
                        {isAr ? SKIP_REASON_LABEL[item.reason]?.ar : SKIP_REASON_LABEL[item.reason]?.en}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};

/* ============================================================ Attachments */

export interface JournalAttachmentsModalProps {
  open: boolean;
  onClose: () => void;
  isAr: boolean;
  docs: JournalDocument[];
  activeDoc: JournalDocument | null;
  onInsertAsset: (asset: JournalAssetRecord) => void;
}

export const JournalAttachmentsModal: React.FC<JournalAttachmentsModalProps> = ({
  open,
  onClose,
  isAr,
  docs,
  activeDoc,
  onInsertAsset
}) => {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const version = useJournalAssetsVersion();
  const assets = useMemo(() => {
    void version;
    return listCachedJournalAssets().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [version]);

  const usage = useMemo(() => {
    const counts = new Map<string, number>();
    for (const doc of docs) {
      if (doc.deletedAt) continue;
      for (const id of new Set(extractAssetRefs(doc.content))) {
        counts.set(id, (counts.get(id) || 0) + 1);
      }
    }
    return counts;
  }, [docs]);

  const orphanIds = useMemo(() => new Set(findOrphanAssetIds(assets, docs)), [assets, docs]);
  const totalBytes = assets.reduce((sum, asset) => sum + asset.size, 0);

  const deleteOrphan = async (asset: JournalAssetRecord) => {
    if (!orphanIds.has(asset.id)) return;
    const ok = await dialogs.confirm({
      title: t('Delete unused attachment?', 'حذف مرفق غير مستخدم؟'),
      description: t(
        'This attachment is not referenced by any note. This cannot be undone.',
        'هذا المرفق غير مستخدم في أي ملاحظة. لا يمكن التراجع عن الحذف.'
      ),
      confirmLabel: t('Delete', 'حذف'),
      cancelLabel: t('Cancel', 'إلغاء'),
      tone: 'danger'
    });
    if (!ok) return;
    await removeJournalAsset(asset.id);
    feedback.success(t('Attachment deleted', 'حُذف المرفق'));
  };

  const cleanOrphans = async () => {
    const ids = [...orphanIds];
    if (ids.length === 0) return;
    const ok = await dialogs.confirm({
      title: t(`Delete ${ids.length} unused attachment${ids.length === 1 ? '' : 's'}?`, `حذف ${ids.length} مرفق غير مستخدم؟`),
      description: t(
        'Only attachments that are not referenced by any active note are removed. Referenced attachments are never touched.',
        'تُحذف فقط المرفقات غير المرتبطة بأي ملاحظة نشطة. لا تُمس المرفقات المرجعية أبداً.'
      ),
      confirmLabel: t('Clean unused', 'تنظيف غير المستخدم'),
      cancelLabel: t('Cancel', 'إلغاء'),
      tone: 'danger'
    });
    if (!ok) return;
    for (const id of ids) await removeJournalAsset(id);
    feedback.success(t(`Removed ${ids.length} unused attachment${ids.length === 1 ? '' : 's'}`, `أُزيل ${ids.length} مرفق غير مستخدم`));
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Attachments', 'المرفقات')}
      description={t(
        'Images and files live in local IndexedDB storage and are referenced in Markdown as nuqta-asset:// links.',
        'تعيش الصور والملفات في تخزين IndexedDB المحلي وتُشار إليها في Markdown بروابط nuqta-asset://.'
      )}
      size="lg"
      closeLabel={t('Close', 'إغلاق')}
      footer={
        <div className="jv-modal-actions">
          {orphanIds.size > 0 && (
            <button type="button" className="jv-btn jv-btn--ghost jv-btn--danger" onClick={() => void cleanOrphans()}>
              <NuqtaIcon name="trash" className="w-3.5 h-3.5" />
              {t(`Clean unused (${orphanIds.size})`, `تنظيف غير المستخدم (${orphanIds.size})`)}
            </button>
          )}
          <button type="button" className="jv-btn jv-btn--primary" onClick={onClose}>
            {t('Done', 'تم')}
          </button>
        </div>
      }
    >
      <div className="jv-attachments" dir={isAr ? 'rtl' : 'ltr'}>
        {assets.length === 0 ? (
          <div className="jv-empty" style={{ minHeight: 180 }}>
            <span className="jv-empty-icon">
              <NuqtaIcon name="image" className="w-5 h-5" />
            </span>
            <h2>{t('No attachments yet', 'لا توجد مرفقات بعد')}</h2>
            <p>
              {t(
                'Paste an image into a note, use the attach button in the toolbar, or drop an image/PDF onto the editor.',
                'الصق صورة في ملاحظة، أو استخدم زر الإرفاق في الشريط، أو أسقط صورة/PDF على المحرر.'
              )}
            </p>
          </div>
        ) : (
          <>
            <p className="jv-property-empty" style={{ padding: '0 0 6px' }}>
              {t(`${assets.length} attachments · ${formatBytes(totalBytes)} · ${orphanIds.size} unused`, `${assets.length} مرفق · ${formatBytes(totalBytes)} · ${orphanIds.size} غير مستخدم`)}
            </p>
            <ul className="jv-attach-list">
              {assets.map((asset) => {
                const usedCount = usage.get(asset.id) || 0;
                const isOrphan = orphanIds.has(asset.id);
                const isImage = asset.kind === 'image' || asset.mime.startsWith('image/');
                return (
                  <li key={asset.id} className="jv-attach-row">
                    <span className="jv-attach-thumb">
                      {isImage ? (
                        <img src={asset.dataUrl} alt="" loading="lazy" decoding="async" />
                      ) : (
                        <NuqtaIcon name="text" className="w-4 h-4" />
                      )}
                    </span>
                    <span className="jv-attach-info">
                      <span className="jv-row-label" title={asset.name}>{asset.name}</span>
                      <span className="jv-doc-meta">
                        <span>{asset.mime || t('file', 'ملف')}</span>
                        <span>{formatBytes(asset.size)}</span>
                        <span className={`jv-chip ${isOrphan ? 'jv-chip--danger' : 'jv-chip--active'}`}>
                          {isOrphan
                            ? t('Unused', 'غير مستخدم')
                            : t(`Used in ${usedCount} note${usedCount === 1 ? '' : 's'}`, `مستخدم في ${usedCount} ملاحظة`)}
                        </span>
                      </span>
                    </span>
                    <span className="jv-attach-actions">
                      {activeDoc && (
                        <button
                          type="button"
                          className="jv-btn jv-btn--sm jv-btn--ghost"
                          onClick={() => onInsertAsset(asset)}
                          title={t('Insert into the open note', 'إدراج في الملاحظة المفتوحة')}
                        >
                          {t('Insert', 'إدراج')}
                        </button>
                      )}
                      <a
                        className="jv-btn jv-btn--sm jv-btn--icon"
                        href={asset.dataUrl}
                        download={asset.name}
                        title={t('Download', 'تنزيل')}
                        aria-label={t(`Download ${asset.name}`, `تنزيل ${asset.name}`)}
                      >
                        <NuqtaIcon name="download" className="w-3.5 h-3.5" />
                      </a>
                      <button
                        type="button"
                        className="jv-btn jv-btn--sm jv-btn--icon jv-btn--danger"
                        disabled={!isOrphan}
                        onClick={() => void deleteOrphan(asset)}
                        title={
                          isOrphan
                            ? t('Delete unused attachment', 'حذف المرفق غير المستخدم')
                            : t('Referenced by a note — remove the reference first', 'مرجع في ملاحظة — أزل المرجع أولاً')
                        }
                        aria-label={t(`Delete ${asset.name}`, `حذف ${asset.name}`)}
                      >
                        <NuqtaIcon name="trash" className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
};
