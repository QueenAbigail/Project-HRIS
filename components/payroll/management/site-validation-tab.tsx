'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CheckCircle2, AlertTriangle, ExternalLink } from 'lucide-react'
import type { SiteIssueItem } from './site-detail-api-types'

interface SiteValidationTabProps {
  issues: SiteIssueItem[]
  isLocked: boolean
  onAcknowledge: (issueIds: string[], note?: string) => Promise<void>
  onGoToEmployees: () => void
}

export function SiteValidationTab({
  issues,
  isLocked,
  onAcknowledge,
  onGoToEmployees,
}: SiteValidationTabProps) {
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)

  const unacknowledged = issues.filter((i) => !i.acknowledged)

  const handleAck = async (issueIds: string[], note?: string) => {
    setBusyId(issueIds.length > 1 ? 'ALL' : issueIds[0])
    try {
      await onAcknowledge(issueIds, note)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-base">Issues & Validation (Need Action HR)</CardTitle>
          <CardDescription>
            Setiap warning atau data yang belum lengkap harus dibaca dan dikonfirmasi HR sebelum periode bisa di-Finalize & Lock.
          </CardDescription>
        </div>
        {unacknowledged.length > 1 && !isLocked && (
          <Button
            size="sm"
            variant="outline"
            disabled={busyId !== null}
            onClick={() => handleAck(unacknowledged.map((i) => i.id), 'Reviewed & acknowledged all by HR')}
          >
            <CheckCircle2 className="mr-1.5 h-4 w-4 text-emerald-600" />
            {busyId === 'ALL' ? 'Menyimpan...' : `Konfirmasi Semua (${unacknowledged.length})`}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {issues.length === 0 ? (
          <div className="flex items-center gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <div>
              Tidak ada issue validasi. Jadwal, gaji pokok, dan aturan site sudah lengkap untuk periode ini.
            </div>
          </div>
        ) : (
          <div className="divide-y rounded-lg border">
            {issues.map((issue) => (
              <div key={issue.id} className="space-y-3 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                          issue.acknowledged
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : issue.severity === 'action_required'
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        <span
                          className={`size-2 rounded-full ${
                            issue.acknowledged
                              ? 'bg-emerald-500'
                              : issue.severity === 'action_required'
                                ? 'bg-red-500'
                                : 'bg-amber-500'
                          }`}
                        />
                        {issue.acknowledged
                          ? 'Reviewed by HR'
                          : issue.severity === 'action_required'
                            ? 'Need Action HR'
                            : 'Warning'}
                      </span>
                      <span className="text-sm font-semibold">{issue.title}</span>
                    </div>
                    <p className="text-sm text-muted-foreground">{issue.description}</p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {issue.code === 'MISSING_SALARY_RULE' && (
                      <Button size="sm" variant="outline" asChild>
                        <Link href="/payroll/salary">
                          Manage Salary
                          <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                        </Link>
                      </Button>
                    )}
                    {(issue.code === 'MISSING_EMPLOYEE_SCHEDULE' ||
                      issue.code === 'NEW_HIRE_PRORATE') && (
                      <Button size="sm" variant="outline" onClick={onGoToEmployees}>
                        Lihat di Employee Payroll
                      </Button>
                    )}
                  </div>
                </div>

                {issue.affectedEmployees.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {issue.affectedEmployees.slice(0, 12).map((emp) => (
                      <span
                        key={emp.userId}
                        className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground"
                      >
                        {emp.name}
                        {emp.detail ? ` (${emp.detail})` : ''}
                      </span>
                    ))}
                    {issue.affectedEmployees.length > 12 && (
                      <span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                        +{issue.affectedEmployees.length - 12} lainnya
                      </span>
                    )}
                  </div>
                )}

                {issue.acknowledged ? (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      Dikonfirmasi oleh {issue.acknowledgedBy} pada{' '}
                      {issue.acknowledgedAt
                        ? new Date(issue.acknowledgedAt).toLocaleString('id-ID')
                        : '-'}
                      {issue.acknowledgeNote ? ` · "${issue.acknowledgeNote}"` : ''}
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
                    <Input
                      value={notes[issue.id] ?? ''}
                      onChange={(e) =>
                        setNotes((prev) => ({ ...prev, [issue.id]: e.target.value }))
                      }
                      placeholder="Catatan review HR (opsional)..."
                      disabled={isLocked}
                      className="h-8 max-w-sm text-xs"
                    />
                    <Button
                      size="sm"
                      disabled={isLocked || busyId !== null}
                      onClick={() => handleAck([issue.id], notes[issue.id])}
                    >
                      <AlertTriangle className="mr-1.5 h-3.5 w-3.5" />
                      {busyId === issue.id ? 'Menyimpan...' : 'Saya Sudah Baca & Konfirmasi'}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
