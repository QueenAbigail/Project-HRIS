'use client'

import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Clock, CheckCircle, XCircle, Calendar, Loader2 } from 'lucide-react'

interface Stats {
  pending: number
  approvedThisMonth: number
  rejectedThisMonth: number
  onLeaveToday: number
}

export function LeaveStats() {
  const [stats, setStats] = useState<Stats>({ pending: 0, approvedThisMonth: 0, rejectedThisMonth: 0, onLeaveToday: 0 })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)

  const fetchStats = async () => {
    setLoadError(false)
    try {
      const response = await fetch('/api/leaves/stats', { cache: 'no-store' })
      if (!response.ok) throw new Error('Leave statistics request failed')
      const data = await response.json()
      setStats(data)
    } catch {
      setLoadError(true)
      toast.error('Leave statistics could not be loaded', {
        description: 'Please check your connection or contact an administrator if the problem continues.',
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const handleLeaveUpdated = () => {
      fetchStats()
    }

    const initialFetch = window.setTimeout(() => void fetchStats(), 0)
    // Listen for leave status changes
    
    window.addEventListener('leaveStatusUpdated', handleLeaveUpdated)
    window.addEventListener('leaveRequestCreated', handleLeaveUpdated)
    return () => {
      window.clearTimeout(initialFetch)
      window.removeEventListener('leaveStatusUpdated', handleLeaveUpdated)
      window.removeEventListener('leaveRequestCreated', handleLeaveUpdated)
    }
  }, [])

  const statConfigs = [
    {
      title: 'Pending Requests',
      value: stats.pending,
      icon: Clock,
      color: 'text-warning',
      bgColor: 'bg-warning/10',
    },
    {
      title: 'Approved This Month',
      value: stats.approvedThisMonth,
      icon: CheckCircle,
      color: 'text-success',
      bgColor: 'bg-success/10',
    },
    {
      title: 'Rejected This Month',
      value: stats.rejectedThisMonth,
      icon: XCircle,
      color: 'text-destructive',
      bgColor: 'bg-destructive/10',
    },
    {
      title: 'On Leave Today',
      value: stats.onLeaveToday,
      icon: Calendar,
      color: 'text-chart-2',
      bgColor: 'bg-chart-2/10',
    },
  ]

  const handleCardClick = (title: string) => {
    if (title === 'Pending Requests') {
      window.dispatchEvent(
        new CustomEvent('leaveFiltersChanged', {
          detail: { status: 'pending', range: 'all-time', rangeStart: '', rangeEnd: '' },
        })
      )
    }
  }

  return (
    <div className="space-y-2">
      {loadError && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <span>Leave statistics are unavailable.</span>
          <button type="button" className="font-medium underline underline-offset-4" onClick={() => void fetchStats()}>
            Retry
          </button>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {statConfigs.map((stat) => {
        const isPendingCard = stat.title === 'Pending Requests'
        return (
          <Card
            key={stat.title}
            className={`bg-card border-border ${isPendingCard ? 'cursor-pointer transition-colors hover:border-warning/50' : ''}`}
            onClick={isPendingCard ? () => handleCardClick(stat.title) : undefined}
            role={isPendingCard ? 'button' : undefined}
            tabIndex={isPendingCard ? 0 : undefined}
            onKeyDown={
              isPendingCard
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      handleCardClick(stat.title)
                    }
                  }
                : undefined
            }
          >
            <CardContent className="flex items-center gap-4 p-4">
              <div className={`rounded-lg p-2.5 ${stat.bgColor}`}>
                {loading ? (
                  <Loader2 className={`size-5 ${stat.color} animate-spin`} />
                ) : (
                  <stat.icon className={`size-5 ${stat.color}`} />
                )}
              </div>
              <div>
                <p className="text-2xl font-bold">{loading || loadError ? '—' : stat.value}</p>
                <p className="text-sm text-muted-foreground">{stat.title}</p>
              </div>
            </CardContent>
          </Card>
        )
      })}
      </div>
    </div>
  )
}
