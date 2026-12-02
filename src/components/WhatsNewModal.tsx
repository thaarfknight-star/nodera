import React, { useEffect, useMemo, useState } from "react";
import {
  CHANGELOG_ENTRIES,
  type ChangelogLang,
  type LocalizedChangelog,
  getChangelogForVersion,
  getLocalizedEntry,
} from "../data/changelog";
import { formatDisplayDigits } from "../editor/geometry";

interface ChangelogChangesViewProps {
  changelog: LocalizedChangelog;
  lang: ChangelogLang;
  persianDigits: boolean;
  compact?: boolean;
}

export const ChangelogChangesView: React.FC<ChangelogChangesViewProps> = ({
  changelog,
  lang,
  persianDigits,
  compact = false,
}) => {
  const fmt = (text: string) => (lang === "fa" && persianDigits ? formatDisplayDigits(text, true) : text);

  return (
    <div className={`whats-new-body${compact ? " compact" : ""}`} dir={lang === "fa" ? "rtl" : "ltr"}>
      {changelog.features.length > 0 && (
        <div className="whats-new-group">
          <div className="whats-new-group-title features">
            ✦ {lang === "fa" ? "ویژگی‌های جدید" : "New Features"}
          </div>
          <ul className="whats-new-list">
            {changelog.features.map((item, idx) => (
              <li key={idx}>{fmt(item)}</li>
            ))}
          </ul>
        </div>
      )}

      {changelog.fixes.length > 0 && (
        <div className="whats-new-group">
          <div className="whats-new-group-title fixes">
            ✓ {lang === "fa" ? "رفع باگ‌ها و بهبودها" : "Bug Fixes & Improvements"}
          </div>
          <ul className="whats-new-list">
            {changelog.fixes.map((item, idx) => (
              <li key={idx}>{fmt(item)}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

interface WhatsNewModalProps {
  open: boolean;
  currentVersion: string;
  lang: ChangelogLang;
  persianDigits: boolean;
  allowHistoryBrowse?: boolean;
  onClose: () => void;
}

export const WhatsNewModal: React.FC<WhatsNewModalProps> = ({
  open,
  currentVersion,
  lang,
  persianDigits,
  allowHistoryBrowse = false,
  onClose,
}) => {
  const initialEntry = useMemo(() => getChangelogForVersion(currentVersion), [currentVersion]);
  const [selectedVersion, setSelectedVersion] = useState<string>(initialEntry.version);

  useEffect(() => {
    if (open) {
      setSelectedVersion(initialEntry.version);
    }
  }, [open, initialEntry.version]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const entry = getChangelogForVersion(selectedVersion);
  const localized = getLocalizedEntry(entry, lang);
  const fmt = (text: string) => (lang === "fa" && persianDigits ? formatDisplayDigits(text, true) : text);

  return (
    <div className="whats-new-backdrop" onClick={onClose}>
      <div
        className="whats-new-modal"
        role="dialog"
        aria-modal="true"
        aria-label={lang === "fa" ? "تغییرات نسخه جدید نودرا" : "What's New in Nodera"}
        dir={lang === "fa" ? "rtl" : "ltr"}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="whats-new-header">
          <div style={{ minWidth: 0 }}>
            <div className="whats-new-kicker">
              {lang === "fa" ? "تغییرات نسخه جدید نودرا" : "What's New in Nodera"}
            </div>
            <h3 className="whats-new-title">{fmt(localized.title)}</h3>
          </div>
          <div className="whats-new-header-actions">
            <span className="whats-new-badge" dir="ltr">
              v{localized.version}
            </span>
            <button
              type="button"
              className="win-btn"
              aria-label={lang === "fa" ? "بستن" : "Close"}
              onClick={onClose}
            >
              ✕
            </button>
          </div>
        </div>

        <ChangelogChangesView changelog={localized} lang={lang} persianDigits={persianDigits} />

        <div className="whats-new-footer">
          <div className="whats-new-footer-meta">
            {localized.date && (
              <span className="whats-new-date" dir="ltr">
                {fmt(localized.date)}
              </span>
            )}
            {allowHistoryBrowse && CHANGELOG_ENTRIES.length > 1 && (
              <select
                className="select whats-new-version-select"
                aria-label={lang === "fa" ? "انتخاب نسخه" : "Select version"}
                value={selectedVersion}
                onChange={(e) => setSelectedVersion(e.target.value)}
                dir="ltr"
              >
                {CHANGELOG_ENTRIES.map((item) => (
                  <option key={item.version} value={item.version}>
                    v{item.version} ({item.date})
                  </option>
                ))}
              </select>
            )}
          </div>
          <button type="button" className="btn active" onClick={onClose}>
            {lang === "fa" ? "متوجه شدم" : "Got it"}
          </button>
        </div>
      </div>
    </div>
  );
};
