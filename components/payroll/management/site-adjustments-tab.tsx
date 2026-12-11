'use client'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Plus, Trash2 } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import type { SiteDetailResponse } from './site-detail-api-types'

interface SiteAdjustmentsTabProps {
  data: SiteDetailResponse
  isLocked: boolean
  onOpenAddAdjustment: () => void
  onDeleteAdjustment: (id: string) => Promise<void>
}

export function SiteAdjustmentsTab({
  data,
  isLocked,
  onOpenAddAdjustment,
  onDeleteAdjustment,
}: SiteAdjustmentsTabProps) {
  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-base">Individual Adjustments (Bonus, Lembur, Potongan)</CardTitle>
          <CardDescription>
            Tambahkan bonus, lembur tambahan, atau potongan khusus (mis. kasbon) untuk karyawan tertentu di periode ini.
          </CardDescription>
        </div>
        <Button size="sm" disabled={isLocked} onClick={onOpenAddAdjustment}>
          <Plus className="mr-1.5 h-4 w-4" />
          Add Adjustment
        </Button>
      </CardHeader>
      <CardContent>
        {data.adjustments.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Belum ada adjustment personel satuan untuk periode {data.period.monthLabel}.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-center">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.adjustments.map((adj) => (
                  <TableRow key={adj.id}>
                    <TableCell className="font-medium">{adj.employeeName}</TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={
                          adj.category === 'overtime'
                            ? 'border-blue-200 bg-blue-50 text-blue-700'
                            : adj.category === 'bonus'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-red-200 bg-red-50 text-red-700'
                        }
                      >
                        {adj.category === 'overtime'
                          ? 'Overtime'
                          : adj.category === 'bonus'
                            ? 'Bonus'
                            : 'Deduction'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm">{adj.reason}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {adj.category === 'deduction' ? '-' : '+'}
                      {formatCurrency(adj.amount)}
                    </TableCell>
                    <TableCell className="text-xs tabular-nums text-muted-foreground">
                      {new Date(adj.createdAt).toLocaleDateString('id-ID')}
                    </TableCell>
                    <TableCell className="text-center">
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={isLocked}
                        aria-label={`Hapus adjustment ${adj.employeeName}`}
                        onClick={() => onDeleteAdjustment(adj.id)}
                      >
                        <Trash2 className="h-4 w-4 text-red-600" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
