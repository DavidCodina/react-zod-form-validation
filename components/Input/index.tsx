'use client'

import { CircleAlert, CircleCheck } from 'lucide-react'

import {
  useRef,
  type ChangeEvent,
  type FocusEvent,
  type InputHTMLAttributes,
  type KeyboardEvent
} from 'react'

import { cn } from '@/lib/utils'
import { useFormField } from '../Form/FormContext'

export interface InputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'name' | 'value' | 'defaultValue' | 'onChange' | 'disabled' | 'size'
> {
  /** Matches the property name in the Zod schema — and the error path, e.g. `firstName` or `address.zip`. */
  name: string
  label?: string
  value: string
  onValueChange?: (value: string) => void
  disabled?: boolean
}

/* ========================================================================

======================================================================== */

export function Input({
  name,
  label,
  value,
  onValueChange,
  disabled,
  id,
  className,
  onFocus,
  onBlur,
  onKeyDown,
  ...inputProps
}: InputProps) {
  const field = useFormField({ name, id })
  const valueOnFocusRef = useRef(value)

  const isDisabled =
    typeof disabled === 'boolean'
      ? disabled
      : typeof field.disabled === 'boolean'
        ? field.disabled
        : false

  const isSubmitting = field.submitting ?? false

  const invalid = Boolean(field.error)
  const valid = !invalid && field.blurred && value.trim().length > 0

  const describedBy =
    [inputProps['aria-describedby'], field.errorId].filter(Boolean).join(' ') ||
    undefined

  /* ======================
        commitChange()
  ====================== */
  // Nuxt's Input emits `change` from the browser's native change event; Vue gets that for free,
  // so in React we reproduce it: a modified field commits on blur or Enter, right before blur.

  function commitChange(nextValue: string) {
    if (nextValue === valueOnFocusRef.current) return
    valueOnFocusRef.current = nextValue

    field.notify?.('change', name)
  }

  /* ======================
        handleFocus()
  ====================== */

  function handleFocus(event: FocusEvent<HTMLInputElement>) {
    valueOnFocusRef.current = event.currentTarget.value

    field.notify?.('focus', name)
    onFocus?.(event)
  }

  /* ======================
        handleChange()
  ====================== */

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    onValueChange?.(event.currentTarget.value)
    // React's onChange fires on every keystroke: this is Vue's `input` event.

    field.notify?.('input', name)
  }

  /* ======================
        handleBlur()
  ====================== */

  function handleBlur(event: FocusEvent<HTMLInputElement>) {
    commitChange(event.currentTarget.value)

    field.notify?.('blur', name)
    onBlur?.(event)
  }

  /* ======================
        handleKeyDown()
  ====================== */

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Enter fires the native change event before the form submits — but not while an IME is composing.
    if (
      event.key === 'Enter' &&
      !event.nativeEvent.isComposing &&
      event.keyCode !== 229
    ) {
      commitChange(event.currentTarget.value)
    }
    onKeyDown?.(event)
  }

  /* ======================
          return
  ====================== */

  return (
    <div className='flex flex-col gap-1.5'>
      {label ? (
        <label
          htmlFor={field.id}
          className='font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground'
        >
          {label}
        </label>
      ) : null}

      <div className='relative'>
        <input
          {...inputProps}
          id={field.id}
          name={name}
          value={value}
          disabled={isDisabled || isSubmitting}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedBy}
          onChange={handleChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          className={cn(
            'h-11 w-full rounded-lg border bg-card pr-10 pl-3.5 text-[15px] text-foreground shadow-xs transition-[border-color,box-shadow] duration-150 outline-none',
            'placeholder:text-muted-foreground/55 disabled:cursor-not-allowed disabled:opacity-60',
            invalid
              ? 'border-destructive focus:border-destructive focus:ring-3 focus:ring-destructive/15'
              : 'border-input hover:border-muted-foreground/45 focus:border-primary focus:ring-3 focus:ring-primary/12',
            className
          )}
        />

        {invalid ? (
          <CircleAlert
            aria-hidden='true'
            className='pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-destructive'
          />
        ) : valid ? (
          <CircleCheck
            aria-hidden='true'
            className='pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-primary'
          />
        ) : null}
      </div>

      <div className='min-h-5'>
        {field.error ? (
          <p
            id={field.errorId}
            className='animate-in text-sm leading-5 font-medium text-destructive duration-200 fade-in-0 slide-in-from-top-1'
          >
            {field.error}
          </p>
        ) : null}
      </div>
    </div>
  )
}
