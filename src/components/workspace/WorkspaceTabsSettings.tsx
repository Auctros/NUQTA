import React from 'react';
import { setWorkspaceTabsEnabled, useWorkspaceTabs } from '../../lib/workspaceTabs';

/** Workspace preference, not a record: disabling only hides the chrome. */
export const WorkspaceTabsSettings: React.FC<{ isAr: boolean }> = ({ isAr }) => {
  const prefs = useWorkspaceTabs();

  return (
    <div className="panel settings-section">
      <h2>{isAr ? 'مساحة العمل' : 'Workspace'}</h2>
      <p>
        {isAr
          ? 'أبقِ عدة صفحات مفتوحة وتنقّل بينها دون أن تفقد مكانك.'
          : 'Keep several pages open and move between them without losing your place.'}
      </p>
      <div className="toggle-row">
        <div className="toggle-copy">
          <strong>{isAr ? 'تبويبات مساحة العمل' : 'Workspace Tabs'}</strong>
          <small>
            {isAr
              ? 'إظهار شريط تبويبات فوق اللوحة الرئيسية للتنقل بين الصفحات المفتوحة.'
              : 'Show a tab bar above the main panel to keep multiple pages open and switch between them.'}
          </small>
        </div>
        <input
          type="checkbox"
          className="toggle"
          checked={prefs.enabled}
          onChange={(event) => setWorkspaceTabsEnabled(event.target.checked)}
          aria-label={isAr ? 'تبويبات مساحة العمل' : 'Workspace Tabs'}
        />
      </div>
    </div>
  );
};
