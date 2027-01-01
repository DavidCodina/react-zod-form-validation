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

export const FIELD_BOX_SHADOW_MIXIN = `
shadow-xs
`

const FIELD_FOCUS_VISIBLE_MIXIN = `
focus-visible:shadow-none
focus-visible:border-blue-500
focus-visible:ring-[3px]
focus-visible:ring-blue-500/40
`

const FIELD_VALID_MIXIN = `
not-disabled:border-success
focus-visible:border-success
focus-visible:ring-success/40
`

const FIELD_INVALID_MIXIN = `
not-disabled:border-destructive
focus-visible:border-destructive
focus-visible:ring-destructive/40
`

// disabled:cursor-not-allowed works for now, but it could get you into trouble.
// It's more common (e.g., Bootstrap) to use pointer-events:none.
const FIELD_DISABLED_MIXIN = `
disabled:cursor-not-allowed 
disabled:opacity-65
`

// h-11 pr-10 pl-3.5
// shadow-xs
const baseClasses = `
flex bg-card
w-full min-w-0 
[&:not([type='file'])]:px-[0.5em]
[&:not([type='file'])]:py-[0.25em]
rounded-[0.375em]
border outline-none
placeholder:text-muted-foreground
transition-[color,border-color,box-shadow]
file:text-primary-foreground 
file:bg-primary
file:border-r
file:border-border
file:font-medium
file:px-[0.5em]
file:py-[0.25em]
file:inline-flex
${FIELD_BOX_SHADOW_MIXIN}
${FIELD_FOCUS_VISIBLE_MIXIN}
${FIELD_DISABLED_MIXIN}

text-base
`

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

  const isSubmitting = field.isSubmitting ?? false

  const invalid = Boolean(field.error)
  // ! This last part seemed presumptuous, so I removed it: && value.trim().length > 0
  const valid = !invalid && field.blurred

  const describedBy =
    [inputProps['aria-describedby'], field.errorId].filter(Boolean).join(' ') ||
    undefined

  /* ======================
        commitChange()
  ====================== */
  // Nuxt's Input emits `change` from the browser's native change event; Vue gets that for free,
  // so in React we reproduce it: a modified field commits on blur or Enter, right before blur.

  // function commitChange(nextValue: string) {
  //   if (nextValue === valueOnFocusRef.current) return
  //   valueOnFocusRef.current = nextValue
  //   field.notify?.('change', name)
  // }

  /* ======================
        handleFocus()
  ====================== */

  function handleFocus(event: FocusEvent<HTMLInputElement>) {
    valueOnFocusRef.current = event.currentTarget.value

    ///////////////////////////////////////////////////////////////////////////
    //
    // What happens when we focus on the <input>?
    //
    // 1. The name gets added to touchedFields, if it isn't there already.
    //    This is important to note that touched happens on focus, NOT on
    //    blur as is sometimes the case in other systems.
    //
    // 2. Skip the blur and change/input bookkeeping.
    //
    // 3. Return early if validateOn doesn't include 'focus' or a submit is pending.  99% of the
    //    time we're not going to have 'focus' as part of the validateOn array. It's bad UX.
    //
    // 4. Otherwise, cancel that field's pending timer and run validate({ name, trigger: 'focus' }).
    //
    ///////////////////////////////////////////////////////////////////////////

    field.notify?.('focus', name)

    // Call any consumer-defined, external onFocus handler.
    onFocus?.(event)
  }

  /* ======================
        handleChange()
  ====================== */

  function handleChange(
    event: ChangeEvent<HTMLInputElement, HTMLInputElement>
  ) {
    const value = event.currentTarget.value
    onValueChange?.(value)

    ///////////////////////////////////////////////////////////////////////////
    //
    // This may seem unintuitive that we are notifying with 'input' (and not 'change') here.
    // Why are we doing this? The name describes the DOM event that happened, not the React prop
    // that reported it. React's onChange is misleadingly named: it behaves like the browser's
    // native input event and fires on every edit.
    //
    //   console.log({
    //     reactType: event.type, // "change"
    //     nativeType: event.nativeEvent.type, // "input"
    //     value: event.currentTarget.value // "abc123"
    //   })
    //
    // Note also that 'input' does not literally mean "an <input> was edited". The DOM event also
    // fires for <textarea>, checkbox/radio, and <select>. Conversely, many <input> types don't
    // involve typing at all, and type="button" doesn't fire input when clicked.
    //
    // So when 'input is the event.nativeEvent.type,it really means, "the user changed this control's value".
    // On the other hand, setting a value programmatically will not fire it. For our purposes, this
    // means programmatic update won't trigger validation.
    //
    /////////////////////////////////////////////////////////////////////////////

    field.notify?.('input', name)
  }

  /* ======================
        handleBlur()
  ====================== */

  function handleBlur(event: FocusEvent<HTMLInputElement>) {
    const value = event.currentTarget.value

    // Or use: commitChange(value)
    if (value !== valueOnFocusRef.current) {
      valueOnFocusRef.current = value
      field.notify?.('change', name)
    }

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
      /////////////////////////////////////////////////////////////////////////////
      //
      // 'keyCode' is deprecated. However, in this case we should still keep it. The usual replacements
      // are event.key and event.nativeEvent.isComposing, and we're already using both. The 229 check
      // covers a gap that they miss.
      //
      // With an IME (used to type Japanese or Chinese, for example), Enter often confirms the suggested
      // characters rather than submitting. Browsers should report isComposing: true for that keypress,
      // but Safari has long fired compositionend before that keydown. So isComposing is already false,
      // while keyCode is still 229.
      //
      /////////////////////////////////////////////////////////////////////////////
      event.keyCode !== 229
    ) {
      const value = event.currentTarget.value

      // Or use: commitChange(value)
      if (value !== valueOnFocusRef.current) {
        valueOnFocusRef.current = value
        field.notify?.('change', name)
      }
    }
    onKeyDown?.(event)
  }

  /* ======================
        renderError()
  ====================== */

  const renderError = () => {
    if (!field.error) return null

    return (
      <p
        id={field.errorId}
        className='animate-in text-sm leading-5 font-medium text-destructive duration-200 fade-in-0 slide-in-from-top-1'
      >
        {field.error}
      </p>
    )
  }

  /* ======================
          return
  ====================== */
  // # Ultimately, we want to apply all of the above behavior to a more sophisticated
  // # JSX and Tailwind implementation, but for now this works to establish proof of concept.

  return (
    <div className='flex flex-col gap-1.5'>
      {label ? (
        <label
          htmlFor={field.id}
          className='font-mono text-xs font-medium uppercase tracking-[0.14em] text-primary'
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
            baseClasses,
            className,
            invalid && FIELD_INVALID_MIXIN,
            valid && FIELD_VALID_MIXIN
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
            className='pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-success'
          />
        ) : null}
      </div>

      {renderError()}
    </div>
  )
}
