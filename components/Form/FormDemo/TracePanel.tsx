'use client'

import { Activity, Check, X } from 'lucide-react'

import { useForm } from '../'
import { cn } from '@/lib/utils'

import type { FormValidateEvent } from '../'

/* ======================

====================== */

export interface TraceEntry extends FormValidateEvent {
  id: number
  at: number
}

interface TracePanelProps {
  fields: string[]
  trace: TraceEntry[]
  submitted: Record<string, string> | null
  className?: string
}

/* ======================

====================== */

function formatClock(ms: number) {
  const date = new Date(ms)
  const pad = (value: number, length = 2) => String(value).padStart(length, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
}

function targetLabel(name: TraceEntry['name']) {
  if (!name) return 'all fields'
  return Array.isArray(name) ? name.join(', ') : name
}

function resultText(entry: TraceEntry) {
  if (entry.valid) return 'valid'
  if (entry.errors.length === 1) return entry.errors[0].message
  return `${entry.errors.length} issues`
}

/* ========================================================================

======================================================================== */

export function TracePanel({
  fields,
  trace,
  submitted,
  className
}: TracePanelProps) {
  const { errors, blurredFields, touchedFields, dirtyFields, isSubmitting } =
    useForm()

  const status = isSubmitting
    ? 'running'
    : submitted
      ? 'submitted'
      : errors.length > 0
        ? `${errors.length} ${errors.length === 1 ? 'error' : 'errors'}`
        : 'idle'

  /* ======================

  ====================== */
  // # What is border-readout-border?

  const renderHeader = () => {
    return (
      <header className='flex items-center justify-between gap-4 border-b border-readout-border p-4'>
        <div className='flex items-center gap-2.5'>
          <Activity
            aria-hidden='true'
            className={cn(
              'size-4',
              isSubmitting
                ? 'animate-pulse text-readout-success'
                : 'text-readout-muted'
            )}
          />
          <h2 className='font-mono text-[11px] font-medium tracking-[0.16em] text-readout-muted uppercase'>
            Validation trace
          </h2>
        </div>
        <span
          aria-live='polite'
          className={cn(
            'rounded-full border px-2.5 py-0.5 font-mono text-[11px]',
            submitted
              ? 'border-readout-success/40 bg-readout-success/10 text-readout-success'
              : errors.length > 0
                ? 'border-readout-error/40 bg-readout-error/10 text-readout-error'
                : 'border-readout-border bg-readout-chip text-readout-muted'
          )}
        >
          {status}
        </span>
      </header>
    )
  }

  /* ======================
      renderTraceLogs()
  ====================== */

  const renderTraceLogs = () => {
    return (
      <div className='border-b border-readout-border'>
        <ol
          aria-label='Schema runs'
          className='readout-scroll overflow-y-auto p-4'
          // This matches the arbitrary height of the current "form".
          style={{ minHeight: 163 }}
        >
          {trace.length === 0 ? (
            <li className='flex h-full items-center justify-center px-4 text-center'>
              <span className='font-mono text-xs leading-relaxed text-readout-muted'>
                No schema runs yet.
                <br />
                Blur a field to start the trace.
              </span>
            </li>
          ) : (
            trace.map((entry) => (
              <li
                key={entry.id}
                className='animate-in flex text-nowrap items-baseline gap-x-2.5 gap-y-1 py-1.5 font-mono text-xs fade-in-0 duration-200'
              >
                <time className='text-readout-muted/85 tabular-nums'>
                  {formatClock(entry.at)}
                </time>
                <span className='rounded bg-readout-chip px-1.5 py-0.5 text-[10.5px] leading-none text-readout-foreground'>
                  {entry.trigger}
                </span>
                <span className='text-readout-foreground'>
                  {targetLabel(entry.name)}
                </span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1',
                    entry.valid ? 'text-readout-success' : 'text-readout-error'
                  )}
                >
                  {entry.valid ? (
                    <Check
                      aria-hidden='true'
                      className='size-3 shrink-0'
                      strokeWidth={2.5}
                    />
                  ) : (
                    <X
                      aria-hidden='true'
                      className='size-3 shrink-0'
                      strokeWidth={2.5}
                    />
                  )}
                  {resultText(entry)}
                </span>
              </li>
            ))
          )}
        </ol>
      </div>
    )
  }

  /* ======================
      renderFieldState()
  ====================== */

  const renderFieldState = () => {
    return (
      <div className={cn('p-4', submitted && 'border-b border-readout-border')}>
        <h3 className='font-mono text-[11px] font-medium tracking-[0.16em] text-readout-muted uppercase'>
          Field state
        </h3>
        <ul className='mt-3 flex flex-col gap-2'>
          {fields.map((field) => {
            const flags = [
              touchedFields.includes(field) && 'touched',
              blurredFields.includes(field) && 'blurred',
              dirtyFields.includes(field) && 'dirty'
            ].filter(Boolean) as string[]
            const message = errors.find(
              (error) => error.name === field
            )?.message

            return (
              <li
                key={field}
                className='flex text-nowrap items-baseline justify-between gap-x-4 gap-y-0.5 font-mono text-xs'
              >
                <span className='text-readout-foreground'>{field}</span>
                <span className='flex items-baseline gap-x-2'>
                  <span
                    className={
                      flags.length
                        ? 'text-readout-muted'
                        : 'text-readout-muted/60'
                    }
                  >
                    {flags.length ? flags.join(' · ') : 'untouched'}
                  </span>
                  {message ? (
                    <span className='inline-flex items-center gap-1 text-readout-error'>
                      <X
                        aria-hidden='true'
                        className='size-3 shrink-0'
                        strokeWidth={2.5}
                      />
                      {message}
                    </span>
                  ) : null}
                </span>
              </li>
            )
          })}
        </ul>
      </div>
    )
  }

  /* ======================
          return
  ====================== */
  // # What is border-readout-border?

  return (
    <div
      aria-label='Validation trace'
      className={cn(
        'flex-col overflow-hidden rounded-2xl border border-readout-border bg-readout text-readout-foreground shadow-sm',
        className
      )}
    >
      {renderHeader()}

      {renderTraceLogs()}

      {renderFieldState()}

      {submitted ? (
        <div
          aria-live='polite'
          className='animate-in p-4 duration-300 fade-in-0'
        >
          <h3 className='font-mono text-[11px] font-medium tracking-[0.16em] text-readout-muted uppercase'>
            Parsed output{' '}
            <span className='text-readout-success normal-case tracking-normal'>
              onSubmit → data
            </span>
          </h3>
          <pre className='mt-3 overflow-x-auto font-mono text-xs leading-relaxed text-readout-success'>
            {JSON.stringify(submitted, null, 2)}
          </pre>
        </div>
      ) : null}
    </div>
  )
}
