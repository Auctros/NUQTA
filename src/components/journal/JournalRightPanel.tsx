import React, { useEffect, useMemo, useState } from 'react';
import type { JournalDocument } from '../../types';
import { NuqtaIcon } from '../NuqtaIcon';
import type { SourceOutlineItem } from '../../lib/journal/markdown';
import {
  computeBacklinks,
  outgoingWikiLinks,
  type JournalResolver
} from '../../lib/journal/model';
import type { JournalRightTab } from '../../lib/journal/prefs';

export interface JournalRightPanelProps {
  doc: JournalDocument;
  content: string;
  docs: JournalDocument[];
  isAr: boolean;
  resolver: JournalResolver;
  tab: JournalRightTab;
  onTabChange: (tab: JournalRightTab) => void;
  outline: SourceOutlineItem[];
  activeHeadingIndex: number;
  onJumpToHeading: (index: number) => void;
  onOpenDoc: (id: string) => void;
  onSetFrontmatterField: (key: string, value: unknown) => void;
  onClose: () => void;
}

const KNOWN_ORDER = ['title', 'aliases', 'tags', 'created', 'updated', 'status', 'category'];

interface PropertyInputProps {
  value: string;
  placeholder?: string;
  ariaLabel: string;
  onCommit: (value: string) => void;
  className?: string;
}

const PropertyInput: React.FC<PropertyInputProps> = ({ value, placeholder, ariaLabel, onCommit, className = 'jv-prop-input' }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className={className}
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          setDraft(value);
          event.currentTarget.blur();
        }
      }}
    />
  );
};

function valueToInputText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map((item) => (typeof item === 'string' ? item : JSON.stringify(item))).join(', ');
  return JSON.stringify(value);
}

function inputTextToValue(text: string, previous: unknown): unknown {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  if (typeof previous === 'number' && !Number.isNaN(Number(trimmed))) return Number(trimmed);
  if (typeof previous === 'boolean' && (trimmed === 'true' || trimmed === 'false')) return trimmed === 'true';
  if (typeof previous === 'string') return trimmed;
  if (Array.isArray(previous)) return trimmed.split(',').map((part) => part.trim()).filter(Boolean);
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function ChipListEditor({
  label,
  values,
  placeholder,
  isAr,
  onChange
}: {
  label: string;
  values: string[];
  placeholder: string;
  isAr: boolean;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const additions = draft
      .split(',')
      .map((part) => part.trim().replace(label === (isAr ? 'وسوم' : 'Tags') ? /^#/ : /^$/, ''))
      .filter(Boolean);
    if (additions.length === 0) return;
    const next = [...values];
    for (const addition of additions) {
      if (!next.some((item) => item.toLowerCase() === addition.toLowerCase())) next.push(addition);
    }
    onChange(next);
    setDraft('');
  };
  return (
    <div className="jv-prop">
      <span className="jv-prop-key">{label}</span>
      <div className="jv-prop-value">
        {values.map((value) => (
          <span key={value} className="jv-chip">
            {label === (isAr ? 'وسوم' : 'Tags') ? `#${value}` : value}
            <button
              type="button"
              className="jv-prop-remove"
              aria-label={isAr ? `إزالة ${value}` : `Remove ${value}`}
              onClick={() => onChange(values.filter((item) => item !== value))}
            >
              <NuqtaIcon name="close" className="w-3 h-3" />
            </button>
          </span>
        ))}
        <input
          className="jv-prop-input"
          style={{ flex: '1 1 90px' }}
          value={draft}
          placeholder={placeholder}
          aria-label={label}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={add}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ',') {
              event.preventDefault();
              add();
            }
          }}
        />
      </div>
    </div>
  );
}

export const JournalRightPanel: React.FC<JournalRightPanelProps> = ({
  doc,
  content,
  docs,
  isAr,
  resolver,
  tab,
  onTabChange,
  outline,
  activeHeadingIndex,
  onJumpToHeading,
  onOpenDoc,
  onSetFrontmatterField,
  onClose
}) => {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const liveDoc = useMemo(() => ({ ...doc, content }), [doc, content]);
  const backlinks = useMemo(() => computeBacklinks(liveDoc, docs, resolver), [liveDoc, docs, resolver]);
  const outgoing = useMemo(() => outgoingWikiLinks(liveDoc, resolver), [liveDoc, resolver]);
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');

  const frontmatter = doc.frontmatter || {};
  const keys = Object.keys(frontmatter);
  const orderedKeys = [
    ...KNOWN_ORDER.filter((key) => keys.includes(key)),
    ...keys.filter((key) => !KNOWN_ORDER.includes(key))
  ];
  const aliasesValue = Array.isArray(frontmatter.aliases)
    ? frontmatter.aliases.map(String)
    : typeof frontmatter.aliases === 'string'
      ? frontmatter.aliases.split(',').map((s) => s.trim()).filter(Boolean)
      : doc.aliases;
  const tagsValue = Array.isArray(frontmatter.tags)
    ? frontmatter.tags.map(String)
    : typeof frontmatter.tags === 'string'
      ? frontmatter.tags.split(',').map((s) => s.trim().replace(/^#/, '')).filter(Boolean)
      : [];

  const addProperty = () => {
    const key = newKey.trim().replace(/[^\w-]/g, '');
    if (!key) return;
    const parsed = newValue.trim() === '' ? '' : newValue.trim();
    onSetFrontmatterField(key, parsed);
    setNewKey('');
    setNewValue('');
  };

  const tabs: Array<{ id: JournalRightTab; label: string; icon: 'list' | 'link' | 'tag' }> = [
    { id: 'outline', label: t('Outline', 'المخطط'), icon: 'list' },
    { id: 'backlinks', label: t('Links', 'الروابط'), icon: 'link' },
    { id: 'properties', label: t('Properties', 'الخصائص'), icon: 'tag' }
  ];

  return (
    <aside className="jv-right" dir={isAr ? 'rtl' : 'ltr'} aria-label={t('Document details', 'تفاصيل المستند')}>
      <div className="jv-right-tabs" role="tablist" aria-label={t('Document details tabs', 'تبويبات تفاصيل المستند')}>
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`jv-right-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`jv-right-panel-${item.id}`}
            className="jv-btn"
            onClick={() => onTabChange(item.id)}
          >
            <NuqtaIcon name={item.icon} className="w-3.5 h-3.5" />
            {item.label}
            {item.id === 'backlinks' && backlinks.length > 0 && (
              <span className="jv-nav-count">{backlinks.length}</span>
            )}
          </button>
        ))}
        <span className="jv-right-spacer" />
        <button
          type="button"
          className="jv-btn jv-btn--icon"
          onClick={onClose}
          aria-label={t('Close side panel', 'إغلاق اللوحة الجانبية')}
          title={t('Close side panel', 'إغلاق اللوحة الجانبية')}
        >
          <NuqtaIcon name="close" className="w-3.5 h-3.5" />
        </button>
      </div>

      <div
        className="jv-right-scroll"
        role="tabpanel"
        id={`jv-right-panel-${tab}`}
        aria-labelledby={`jv-right-tab-${tab}`}
      >
        {tab === 'outline' && (
          <>
            <div className="jv-right-section-title">{t('Outline', 'المخطط')}</div>
            {outline.length === 0 ? (
              <p className="jv-property-empty">
                {t(
                  'Headings in this note will appear here. Start a line with # for a heading.',
                  'ستظهر عناوين هذه الملاحظة هنا. ابدأ السطر بـ # لإنشاء عنوان.'
                )}
              </p>
            ) : (
              <nav className="jv-outline-list" aria-label={t('Document outline', 'مخطط المستند')}>
                {outline.map((item) => (
                  <button
                    key={`${item.index}-${item.line}`}
                    type="button"
                    className={`jv-outline-item ${activeHeadingIndex === item.index ? 'is-active' : ''}`}
                    style={{ ['--jv-lvl' as string]: String(Math.min(6, Math.max(1, item.level))) }}
                    onClick={() => onJumpToHeading(item.index)}
                    title={item.text}
                    aria-current={activeHeadingIndex === item.index ? 'location' : undefined}
                  >
                    {item.text}
                  </button>
                ))}
              </nav>
            )}
          </>
        )}

        {tab === 'backlinks' && (
          <>
            <div className="jv-right-section-title">
              {t(`Backlinks (${backlinks.length})`, `الروابط الواردة (${backlinks.length})`)}
            </div>
            {backlinks.length === 0 ? (
              <p className="jv-property-empty">
                {t(
                  'No other note links here yet. Type [[ in any note to link to this one.',
                  'لا توجد ملاحظات أخرى ترتبط هنا بعد. اكتب [[ في أي ملاحظة للربط بهذه.'
                )}
              </p>
            ) : (
              backlinks.map((entry, index) => (
                <button
                  key={`${entry.sourceId}-${index}`}
                  type="button"
                  className="jv-backlink"
                  onClick={() => onOpenDoc(entry.sourceId)}
                >
                  <span className="jv-backlink-title">{entry.sourceTitle}</span>
                  <span className="jv-backlink-excerpt">{entry.excerpt}</span>
                </button>
              ))
            )}

            <div className="jv-right-section-title" style={{ marginTop: 14 }}>
              {t(`Links in this note (${outgoing.length})`, `روابط هذه الملاحظة (${outgoing.length})`)}
            </div>
            {outgoing.length === 0 ? (
              <p className="jv-property-empty">
                {t('This note does not link to other notes yet.', 'هذه الملاحظة لا ترتبط بملاحظات أخرى بعد.')}
              </p>
            ) : (
              <div className="jv-nav-list">
                {outgoing.map(({ link, resolved }, index) => (
                  <button
                    key={`${link.raw}-${index}`}
                    type="button"
                    className="jv-nav-item"
                    disabled={resolved.status !== 'resolved'}
                    onClick={() => {
                      if (resolved.status === 'resolved' && resolved.id) onOpenDoc(resolved.id);
                    }}
                    title={link.raw}
                  >
                    <span className="jv-row-icon">
                      <NuqtaIcon name="link" className="w-3.5 h-3.5" />
                    </span>
                    <span className="jv-row-label">{link.display || link.page}</span>
                    <span className={`jv-link-status ${resolved.status !== 'resolved' ? (resolved.status === 'ambiguous' ? 'is-ambiguous' : 'is-missing') : ''}`}>
                      {resolved.status === 'resolved'
                        ? t('Open', 'فتح')
                        : resolved.status === 'ambiguous'
                          ? t('Ambiguous', 'ملتبس')
                          : t('Missing', 'غير موجود')}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'properties' && (
          <>
            <div className="jv-right-section-title">{t('Frontmatter', 'البيانات الوصفية')}</div>
            <div className="jv-prop">
              <span className="jv-prop-key">{t('Title', 'العنوان')}</span>
              <div className="jv-prop-value">
                {orderedKeys.includes('title') ? (
                  <PropertyInput
                    value={valueToInputText(frontmatter.title)}
                    ariaLabel={t('Frontmatter title', 'عنوان البيانات الوصفية')}
                    onCommit={(value) => onSetFrontmatterField('title', value)}
                  />
                ) : (
                  <span>{doc.title}</span>
                )}
              </div>
            </div>

            <ChipListEditor
              label={t('Aliases', 'الأسماء المستعارة')}
              values={aliasesValue}
              placeholder={t('Add alias…', 'أضف اسماً مستعاراً…')}
              isAr={isAr}
              onChange={(next) => onSetFrontmatterField('aliases', next.length > 0 ? next : undefined)}
            />
            <ChipListEditor
              label={t('Tags', 'وسوم')}
              values={tagsValue}
              placeholder={t('Add tag…', 'أضف وسماً…')}
              isAr={isAr}
              onChange={(next) => onSetFrontmatterField('tags', next.length > 0 ? next : undefined)}
            />

            {orderedKeys
              .filter((key) => !['title', 'aliases', 'tags'].includes(key))
              .map((key) => (
                <div className="jv-prop" key={key}>
                  <span className="jv-prop-key" title={key}>{key}</span>
                  <div className="jv-prop-value">
                    <PropertyInput
                      value={valueToInputText(frontmatter[key])}
                      ariaLabel={key}
                      placeholder={t('Empty', 'فارغ')}
                      onCommit={(value) => {
                        const next = inputTextToValue(value, frontmatter[key]);
                        onSetFrontmatterField(key, next === '' ? undefined : next);
                      }}
                    />
                    <button
                      type="button"
                      className="jv-prop-remove"
                      aria-label={t(`Remove ${key}`, `إزالة ${key}`)}
                      onClick={() => onSetFrontmatterField(key, undefined)}
                    >
                      <NuqtaIcon name="close" className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}

            <div className="jv-prop-add">
              <input
                value={newKey}
                onChange={(event) => setNewKey(event.target.value)}
                placeholder={t('New field', 'حقل جديد')}
                aria-label={t('New frontmatter field name', 'اسم حقل بيانات وصفية جديد')}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') addProperty();
                }}
              />
              <input
                value={newValue}
                onChange={(event) => setNewValue(event.target.value)}
                placeholder={t('Value', 'القيمة')}
                aria-label={t('New frontmatter field value', 'قيمة حقل البيانات الوصفية')}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') addProperty();
                }}
              />
              <button type="button" className="jv-btn jv-btn--sm jv-btn--ghost" onClick={addProperty} disabled={!newKey.trim()}>
                <NuqtaIcon name="plus" className="w-3.5 h-3.5" />
                {t('Add', 'إضافة')}
              </button>
            </div>

            {doc.tags.length > 0 && (
              <>
                <div className="jv-right-section-title" style={{ marginTop: 14 }}>
                  {t('All tags in note', 'كل الوسوم في الملاحظة')}
                </div>
                <div className="jv-tag-cloud" style={{ padding: '4px 4px' }}>
                  {doc.tags.map((tag) => (
                    <span key={tag} className="jv-chip">#{tag}</span>
                  ))}
                </div>
              </>
            )}

            <div className="jv-right-section-title" style={{ marginTop: 14 }}>
              {t('Document info', 'معلومات المستند')}
            </div>
            <div className="jv-prop">
              <span className="jv-prop-key">{t('Created', 'أُنشئ')}</span>
              <span>
                {new Date(doc.createdAt).toLocaleString(isAr ? 'ar-EG' : 'en-GB', {
                  dateStyle: 'medium',
                  timeStyle: 'short'
                })}
              </span>
            </div>
            <div className="jv-prop">
              <span className="jv-prop-key">{t('Updated', 'حُدّث')}</span>
              <span>
                {new Date(doc.updatedAt).toLocaleString(isAr ? 'ar-EG' : 'en-GB', {
                  dateStyle: 'medium',
                  timeStyle: 'short'
                })}
              </span>
            </div>
            <div className="jv-prop">
              <span className="jv-prop-key">{t('Format', 'الصيغة')}</span>
              <span>{doc.contentType === 'text' ? 'TXT' : 'Markdown'}</span>
            </div>
            <div className="jv-prop">
              <span className="jv-prop-key">{t('Source', 'المصدر')}</span>
              <span>{sourceLabel(doc.sourceFormat, isAr)}</span>
            </div>
            {doc.importMetadata && (
              <div className="jv-prop">
                <span className="jv-prop-key">{t('Imported', 'الاستيراد')}</span>
                <span>
                  {doc.importMetadata.originalName || '—'}
                  {doc.importMetadata.lineEnding ? ` · ${doc.importMetadata.lineEnding.toUpperCase()}` : ''}
                  {doc.importMetadata.hadBom ? ' · BOM' : ''}
                </span>
              </div>
            )}
            {doc.externalFileMetadata && (
              <div className="jv-prop">
                <span className="jv-prop-key">{t('External', 'خارجي')}</span>
                <span>
                  {doc.externalFileMetadata.vaultName}/{doc.externalFileMetadata.relativePath}
                  {doc.externalFileMetadata.lastSyncedAt
                    ? ` · ${t('saved', 'حُفظ')} ${new Date(doc.externalFileMetadata.lastSyncedAt).toLocaleDateString(isAr ? 'ar-EG' : 'en-GB')}`
                    : ''}
                </span>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};

function sourceLabel(source: JournalDocument['sourceFormat'], isAr: boolean): string {
  switch (source) {
    case 'new':
      return isAr ? 'ملاحظة جديدة' : 'New note';
    case 'import-markdown':
      return isAr ? 'استيراد Markdown' : 'Imported Markdown';
    case 'import-text':
      return isAr ? 'استيراد نص' : 'Imported text';
    case 'legacy-entry':
      return isAr ? 'يومية سابقة' : 'Legacy journal entry';
    case 'legacy-page':
      return isAr ? 'صفحة سابقة' : 'Legacy journal page';
    case 'daily':
      return isAr ? 'ملاحظة يومية' : 'Daily note';
    case 'external-markdown':
      return isAr ? 'ملف خارجي مرتبط' : 'Linked external file';
    default:
      return source;
  }
}
