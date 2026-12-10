import {
  CalendarClock,
  Download,
  FileJson,
  FolderOpen,
  LayoutDashboard,
  Landmark,
  LineChart,
  Save,
  Settings,
  Sparkles,
  type LucideIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { formatTimestamp } from '../domain/dates'
import type { Route } from '../hooks/useHashRoute'
import { NAV_LABELS } from '../i18n/ja'
import { useFinance } from '../state/financeContext'
import { Button } from './ui/Button'

const NAV: { route: Route; icon: LucideIcon }[] = [
  { route: 'dashboard', icon: LayoutDashboard },
  { route: 'accounts', icon: Landmark },
  { route: 'payments', icon: CalendarClock },
  { route: 'planning', icon: LineChart },
  { route: 'settings', icon: Settings },
]

export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="9" />
      <path d="M8 21.5 13 16l4 3.5 7-8" />
      <circle cx="24" cy="11.5" r="2.2" />
    </svg>
  )
}

function useSaveStatus() {
  const { source, dirty, saving, saveError, lastSavedAt, lastExportedAt, exportedRevision, revision, data } = useFinance()
  const locale = data?.settings.locale ?? 'ja-JP'
  if (saving) return { tone: 'busy', text: '保存中…' }
  if (saveError) return { tone: 'error', text: '保存に失敗しました' }
  if (dirty && exportedRevision === revision && lastExportedAt) {
    return { tone: 'info', text: `コピーを書き出し済み (${formatTimestamp(lastExportedAt.toISOString(), locale)})` }
  }
  if (dirty) return { tone: 'dirty', text: source?.kind === 'new' ? '未保存の新規ファイル' : '未保存の変更があります' }
  if (lastSavedAt) return { tone: 'ok', text: `保存済み ${formatTimestamp(lastSavedAt.toISOString(), locale)}` }
  if (source?.kind === 'demo') return { tone: 'info', text: '架空のデモデータ' }
  return { tone: 'ok', text: '変更なし' }
}

function FileIndicator() {
  const { source } = useFinance()
  const status = useSaveStatus()
  const name =
    source?.kind === 'file' || source?.kind === 'copy' ? source.name : source?.kind === 'demo' ? 'デモデータ' : '新規ファイル'
  return (
    <div className="file-indicator">
      <FileJson size={18} aria-hidden className="file-icon" />
      <div className="file-text">
        <span className="file-name" title={name}>
          {name}
          {source?.kind === 'copy' ? <span className="file-badge">読み込みコピー</span> : null}
        </span>
        <span className={`file-status tone-${status.tone}`}>
          <span className="status-dot" aria-hidden />
          {status.text}
        </span>
      </div>
    </div>
  )
}

function SaveActions() {
  const { source, save, saveAs, exportCopy, fsaSupported, saving, dirty, openFile } = useFinance()
  const canOverwrite = source?.kind === 'file'
  return (
    <div className="topbar-actions">
      <Button variant="ghost" size="sm" icon={FolderOpen} onClick={() => void openFile()}>
        開く
      </Button>
      {fsaSupported ? (
        <>
          {canOverwrite ? (
            <Button variant="ghost" size="sm" onClick={() => void saveAs()} disabled={saving}>
              別名で保存
            </Button>
          ) : null}
          <Button
            variant={dirty ? 'primary' : 'secondary'}
            size="sm"
            icon={Save}
            onClick={() => void save()}
            disabled={saving}
            title="⌘S / Ctrl+S"
          >
            {canOverwrite ? '保存' : '名前を付けて保存'}
          </Button>
        </>
      ) : (
        <Button variant={dirty ? 'primary' : 'secondary'} size="sm" icon={Download} onClick={exportCopy} title="このブラウザでは上書き保存できません">
          コピーをダウンロード
        </Button>
      )}
    </div>
  )
}

export function AppShell({ route, navigate, children }: { route: Route; navigate: (route: Route) => void; children: ReactNode }) {
  const { source } = useFinance()
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <BrandMark />
          <div>
            <span className="brand-name">Finance</span>
            <span className="brand-sub">Local dashboard</span>
          </div>
        </div>
        <nav className="nav" aria-label="メイン">
          {NAV.map(({ route: r, icon: Icon }) => (
            <a
              key={r}
              href={`#/${r}`}
              className={`nav-link${route === r ? ' active' : ''}`}
              aria-current={route === r ? 'page' : undefined}
              onClick={(event) => {
                event.preventDefault()
                navigate(r)
              }}
            >
              <Icon size={18} aria-hidden />
              <span>{NAV_LABELS[r]}</span>
            </a>
          ))}
        </nav>
        <p className="sidebar-note">データはこの端末のファイルにだけ保存されます</p>
      </aside>
      <div className="main">
        <header className="topbar">
          <FileIndicator />
          <SaveActions />
        </header>
        {source?.kind === 'demo' ? (
          <div className="demo-banner" role="note">
            <Sparkles size={16} aria-hidden />
            <span>
              <strong>デモモード</strong> — 表示中のデータはすべて架空です。保存すると新しいファイルとして保存され、既存のファイルは上書きされません。
            </span>
          </div>
        ) : null}
        <main className="content">{children}</main>
      </div>
    </div>
  )
}
