'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Check, CheckCircle2, ExternalLink, MessageSquarePlus, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { SiteIssueItem } from './site-detail-api-types'

interface SiteValidationTabProps {
  issues: SiteIssueItem[]
  isLocked: boolean
  onAcknowledge: (issueIds: string[], note?: string) => Promise<void>
  onGoToEmployees: () => void
}

type IssueFilter = 'all' | 'pending' | 'done'

export function SiteValidationTab({
  issues,
  isLocked,
  onAcknowledge,
  onGoToEmployees,
}: SiteValidationTabProps) {
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [openNoteIds, setOpenNoteIds] = useState<Record<string, boolean>>({})
  const [expandedEmpIds, setExpandedEmpIds] = useState<Record<string, boolean>>({})
  const [filter, setFilter] = useState<IssueFilter>('all')
  const [busyId, setBusyId] = useState<string | null>(null)

  const unacknowledged = useMemo(() => issues.filter((i) => !i.acknowledged), [issues])
  const acknowledgedCount = issues.length - unacknowledged.length

  const visibleIssues = useMemo(() => {
    if (filter === 'pending') return issues.filter((i) => !i.acknowledged)
    if (filter === 'done') return issues.filter((i) => i.acknowledged)
    return issues
  }, [filter, issues])

  const handleAck = async (issueIds: string[], note?: string) => {
    const trimmed = note?.trim()
    setBusyId(issueIds.length > 1 ? 'ALL' : issueIds[0])
    try {
      await onAcknowledge(issueIds, trimmed || undefined)
      if (issueIds.length === 1) {
        const id = issueIds[0]
        setOpenNoteIds((prev) => ({ ...prev, [id]: false }))
      }
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex min-h-[56px] flex-col gap-3 border-b py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle className="text-base">Issues &amp; Validation</CardTitle>
          {issues.length > 0 && (
            <span className="text-xs text-muted-foreground tabular-nums">
              {unacknowledged.length > 0
                ? `${unacknowledged.length} perlu dicek`
                : 'Semua sudah dikonfirmasi'}
              {acknowledgedCount > 0 && unacknowledged.length > 0
                ? ` · ${acknowledgedCount} selesai`
                : ''}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {issues.length > 0 && acknowledgedCount > 0 && unacknowledged.length > 0 && (
            <div className="inline-flex items-center rounded-md bg-muted p-0.5 text-xs">
              {(
                [
                  { id: 'all', label: `Semua (${issues.length})` },
                  { id: 'pending', label: `Perlu Dicek (${unacknowledged.length})` },
                  { id: 'done', label: `Selesai (${acknowledgedCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={cn(
                    'rounded-sm px-2.5 py-1 font-medium transition-colors',
                    filter === tab.id
                      ? 'bg-background text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {unacknowledged.length > 1 && !isLocked && (
            <Button
              size="sm"
              variant="outline"
              disabled={busyId !== null}
              onClick={() =>
                handleAck(
                  unacknowledged.map((i) => i.id),
                  'Reviewed & acknowledged all by HR',
                )
              }
            >
              <Check className="mr-1.5 size-3.5 text-emerald-600" />
              {busyId === 'ALL' ? 'Menyimpan...' : `Konfirmasi Semua (${unacknowledged.length})`}
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {issues.length === 0 ? (
          <div className="flex items-center gap-3 p-6 text-sm text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="size-5 shrink-0 text-emerald-600" />
            <span>
              Tidak ada temuan validasi. Jadwal, gaji pokok, dan aturan site sudah lengkap untuk periode ini.
            </span>
          </div>
        ) : visibleIssues.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            Tidak ada item pada filter ini.
          </div>
        ) : (
          <div className="divide-y">
            {visibleIssues.map((issue) => {
              const isActionRequired = issue.severity === 'action_required'
              const isNoteOpen = Boolean(openNoteIds[issue.id])
              const isExpanded = Boolean(expandedEmpIds[issue.id])
              const previewLimit = 4
              const displayedEmployees = isExpanded
                ? issue.affectedEmployees
                : issue.affectedEmployees.slice(0, previewLimit)
              const remainingCount = issue.affectedEmployees.length - displayedEmployees.length

              return (
                <div
                  key={issue.id}
                  className={cn(
                    'flex flex-col gap-3 px-6 py-4 transition-colors',
                    issue.acknowledged && 'bg-muted/20',
                  )}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                    {/* Left: Status, Title, Plain-Language Description, Affected List */}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 text-xs font-medium',
                            issue.acknowledged
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : isActionRequired
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-amber-700 dark:text-amber-400',
                          )}
                        >
                          <span
                            className={cn(
                              'size-2 rounded-full',
                              issue.acknowledged
                                ? 'bg-emerald-500'
                                : isActionRequired
                                  ? 'bg-red-500'
                                  : 'bg-amber-500',
                            )}
                          />
                          {issue.acknowledged
                            ? 'Selesai'
                            : isActionRequired
                              ? 'Wajib Diisi'
                              : 'Perlu Dicek'}
                        </span>
                        <h3 className="text-sm font-semibold text-foreground">{issue.title}</h3>
                      </div>

                      <p className="text-sm leading-relaxed text-muted-foreground">
                        {issue.description}
                      </p>

                      {issue.affectedEmployees.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-xs text-muted-foreground">
                          <Users className="size-3.5 shrink-0 text-muted-foreground/70" />
                          <span>
                            {displayedEmployees
                              .map((emp) =>
                                emp.detail ? `${emp.name} (${emp.detail})` : emp.name,
                              )
                              .join(' · ')}
                          </span>
                          {remainingCount > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedEmpIds((prev) => ({ ...prev, [issue.id]: true }))
                              }
                              className="font-medium text-primary hover:underline"
                            >
                              +{remainingCount} lainnya
                            </button>
                          )}
                          {isExpanded && issue.affectedEmployees.length > previewLimit && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedEmpIds((prev) => ({ ...prev, [issue.id]: false }))
                              }
                              className="font-medium text-muted-foreground hover:underline"
                            >
                              Ringkas
                            </button>
                          )}
                        </div>
                      )}

                      {issue.acknowledged && (
                        <div className="flex items-center gap-1.5 pt-0.5 text-xs text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="size-3.5 shrink-0" />
                          <span>
                            Dikonfirmasi {issue.acknowledgedBy} ·{' '}
                            {issue.acknowledgedAt
                              ? new Date(issue.acknowledgedAt).toLocaleString('id-ID')
                              : '-'}
                            {issue.acknowledgeNote ? ` · "${issue.acknowledgeNote}"` : ''}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Right: Consistent Action Row */}
                    <div className="flex shrink-0 flex-wrap items-center gap-2 sm:pt-0.5">
                      {issue.code === 'MISSING_SALARY_RULE' && (
                        <Button size="sm" variant="ghost" className="h-8 text-xs" asChild>
                          <Link href="/payroll/salary">
                            Atur Gaji
                            <ExternalLink className="ml-1.5 size-3.5" />
                          </Link>
                        </Button>
                      )}
                      {(issue.code === 'MISSING_EMPLOYEE_SCHEDULE' ||
                        issue.code === 'NEW_HIRE_PRORATE') && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 text-xs"
                          onClick={onGoToEmployees}
                        >
                          Lihat Karyawan
                        </Button>
                      )}

                      {!issue.acknowledged && !isLocked && (
                        <>
                          {!isNoteOpen && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-8 px-2.5 text-xs text-muted-foreground"
                              onClick={() =>
                                setOpenNoteIds((prev) => ({ ...prev, [issue.id]: true }))
                              }
                            >
                              <MessageSquarePlus className="mr-1.5 size-3.5" />
                              Catatan
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant={isActionRequired ? 'default' : 'outline'}
                            className="h-8"
                            disabled={busyId !== null}
                            onClick={() => handleAck([issue.id], notes[issue.id])}
                          >
                            <Check
                              className={cn(
                                'mr-1.5 size-3.5',
                                !isActionRequired && 'text-emerald-600',
                              )}
                            />
                            {busyId === issue.id ? 'Menyimpan...' : 'Konfirmasi'}
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Optional Note Drawer (hidden by default) */}
                  {!issue.acknowledged && !isLocked && isNoteOpen && (
                    <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
                      <Input
                        value={notes[issue.id] ?? ''}
                        onChange={(e) =>
                          setNotes((prev) => ({ ...prev, [issue.id]: e.target.value }))
                        }
                        placeholder="Tulis catatan review HR (opsional)..."
                        className="h-8 max-w-md text-xs"
                        autoFocus
                      />
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-8 text-xs text-muted-foreground"
                          onClick={() => {
                            setOpenNoteIds((prev) => ({ ...prev, [issue.id]: false }))
                            setNotes((prev) => ({ ...prev, [issue.id]: '' }))
                          }}
                        >
                          Batal
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
