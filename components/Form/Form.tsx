'use client'

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormHTMLAttributes,
  type ReactNode
} from 'react'
import type { z } from 'zod'

import { formatZodErrors } from '@/lib/zod-errors'
import { FormProvider } from './FormContext'
import type {
  FormError,
  FormErrorEvent,
  FormErrorWithId,
  FormInputEvent,
  FormState,
  FormSubmitEvent,
  FormValidateEvent,
  FormValidateTrigger,
  ValidateResult
} from './types'

const DEFAULT_VALIDATE_ON: FormInputEvent[] = ['input', 'blur', 'change']

/* ======================
        Types
====================== */

export type FormProps<Schema extends z.ZodObject = z.ZodObject> = Omit<
  FormHTMLAttributes<HTMLFormElement>,
  'onSubmit' | 'onError' | 'children'
> & {
  /** Zod schema the form state is validated against. */
  schema: Schema
  /** Form values, owned by the parent — the form only reads them. */
  state: FormState<Schema>
  /**
   * Input events that trigger validation.
   * `input` = every keystroke (debounced, only after the field has been blurred);
   * `blur` = leaving a field; `change` = the native commit event (modified field,
   * on blur or Enter); `focus` = entering a field. Submit always validates.
   */
  validateOn?: FormInputEvent[]
  /** Debounce in ms applied to validation triggered by keystrokes. */
  validateOnInputDelay?: number
  /** Also validate on `input` before the field has been blurred (Nuxt's eagerValidation). */
  eagerValidation?: boolean
  disabled?: boolean
  onSubmit?: (event: FormSubmitEvent<z.output<Schema>>) => void | Promise<void>
  onError?: (event: FormErrorEvent) => void
  /** Fires after every schema run, field-level or full-form. Useful for logging. */
  onValidate?: (event: FormValidateEvent) => void
  children?:
    | ReactNode
    | ((props: { errors: FormErrorWithId[]; submitting: boolean }) => ReactNode)
}

type ValidateOptions = {
  name?: string | string[]
  trigger?: FormValidateTrigger
}

/* ======================

====================== */

function toNames(name?: string | string[]): string[] | null {
  if (!name) return null
  return Array.isArray(name) ? name : [name]
}

function matchesNames(key: string, names: string[] | null) {
  if (!names) return true
  return names.some((name) => key === name || key.startsWith(`${name}.`))
}

/* ========================================================================

======================================================================== */

export const Form = <Schema extends z.ZodObject = z.ZodObject>({
  id,
  schema,
  state,
  validateOn = DEFAULT_VALIDATE_ON,
  validateOnInputDelay = 300,
  eagerValidation = false,
  disabled = false,
  onSubmit,
  onError,
  onValidate,
  children,

  ...formProps
}: FormProps<Schema>) => {
  const autoId = useId()
  // Passed into form, but also given to FormProvider and then passed to contextValue.
  const formId = id ?? `form-${autoId.replace(/[^a-zA-Z0-9_-]/g, '')}`

  /* ======================
        state & refs
  ====================== */

  // Passed to <form> then used to build the programmatic submit function.
  const formRef = useRef<HTMLFormElement>(null)

  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)

  // Setter used by trackField function. State passed to FormProvider
  const [touchedFields, setTouchedFields] = useState<string[]>([])
  const touchedRef = useRef<string[]>([])

  // Setter used by trackField function. State passed to FormProvider
  const [blurredFields, setBlurredFields] = useState<string[]>([])
  const blurredRef = useRef<string[]>([])

  // Setter used by trackField() and handleSubmit(). State passed to FormProvider
  const [dirtyFields, setDirtyFields] = useState<string[]>([])
  const dirtyRef = useRef<string[]>([])

  ///////////////////////////////////////////////////////////////////////////
  //
  // They exist to answer one question after a submit finishes: "Was this field edited while we were waiting?"
  //
  //   - stampRef is a counter that goes up on every 'input' or 'change' event.
  //   - dirtyStampsRef records the counter's value at each field's most recent edit.
  //
  ///////////////////////////////////////////////////////////////////////////
  const stampRef = useRef(0)
  const dirtyStampsRef = useRef<Record<string, number>>({})

  // Setter used by commitErrors().
  const [errorsObject, setErrorsObject] = useState<Record<string, string>>({})
  const errorsRef = useRef(errorsObject)

  // Used by registerField() below.
  const inputIdsRef = useRef(new Map<string, string>())

  // Latest props, read from timers and async handlers so they never see stale values.
  const latest = useRef({
    schema,
    state,
    validateOn,
    validateOnInputDelay,
    eagerValidation,
    onSubmit,
    onError,
    onValidate
  })

  /* ======================

  ====================== */

  const toErrorList = useCallback(
    (map: Record<string, string>): FormErrorWithId[] => {
      return Object.entries(map).map(([name, message]) => {
        return {
          id: inputIdsRef.current.get(name),
          name,
          message
        }
      })
    },

    []
  )

  const errors = useMemo(
    () => toErrorList(errorsObject),
    [errorsObject, toErrorList]
  )

  /* ======================
          Errors
  ====================== */

  const commitErrors = useCallback((next: Record<string, string>) => {
    errorsRef.current = next
    setErrorsObject(next)
  }, [])

  /* ======================

  ====================== */

  const registerField = useCallback((name: string, fieldId: string) => {
    inputIdsRef.current.set(name, fieldId)
    return () => {
      if (inputIdsRef.current.get(name) === fieldId)
        inputIdsRef.current.delete(name)
    }
  }, [])

  /* ======================
        Validation
  ====================== */

  const validate = useCallback(
    (options: ValidateOptions = {}): ValidateResult => {
      const { trigger = 'manual' } = options
      const names = toNames(options.name)
      const {
        schema: currentSchema,
        state: currentState,
        onValidate: notifyValidate
      } = latest.current

      const result = currentSchema.safeParse(currentState)
      // safeParse types its error as Zod's core `$ZodError` interface; the runtime value is a ZodError.
      const formatted: Record<string, string> = result.success
        ? {}
        : formatZodErrors(result.error as z.ZodError)

      let next: Record<string, string>

      if (names) {
        // Field-level runs replace errors for the targeted names only; errors on other fields stay as they are.
        next = {}
        for (const [key, message] of Object.entries(errorsRef.current)) {
          if (!matchesNames(key, names)) next[key] = message
        }
        for (const [key, message] of Object.entries(formatted)) {
          if (matchesNames(key, names)) next[key] = message
        }
      } else {
        next = formatted
      }

      commitErrors(next)

      const errorList = toErrorList(next).filter((error) =>
        matchesNames(error.name, names)
      )

      const valid = errorList.length === 0

      notifyValidate?.({
        trigger,
        name: names ? (names.length === 1 ? names[0] : names) : null,
        errors: errorList,
        valid
      })

      return {
        valid,
        errors: errorList,
        data: result.success ? result.data : null
      }
    },
    [commitErrors, toErrorList]
  )

  /* ======================
        Input events
  ====================== */

  const inputTimersRef = useRef(
    new Map<string, ReturnType<typeof setTimeout>>()
  )

  const cancelInputValidation = useCallback((name: string) => {
    const timer = inputTimersRef.current.get(name)
    if (!timer) return
    clearTimeout(timer)
    inputTimersRef.current.delete(name)
  }, [])

  const cancelAllInputValidation = useCallback(() => {
    for (const timer of inputTimersRef.current.values()) clearTimeout(timer)
    inputTimersRef.current.clear()
  }, [])

  const scheduleInputValidation = useCallback(
    (name: string) => {
      cancelInputValidation(name)
      const timer = setTimeout(() => {
        inputTimersRef.current.delete(name)
        validate({ name, trigger: 'input' })
      }, latest.current.validateOnInputDelay)
      inputTimersRef.current.set(name, timer)
    },
    [cancelInputValidation, validate]
  )

  /* ======================
          notify()
  ====================== */
  // notify() receives the event string (e.g., 'blur') and the field attribute name.

  const notify = useCallback(
    (event: FormInputEvent, name: string) => {
      // Any event that occurred immediately implies that the field has been touched.
      if (!touchedRef.current.includes(name)) {
        touchedRef.current = [...touchedRef.current, name]
        setTouchedFields(touchedRef.current)
      }

      if (event === 'blur' && !blurredRef.current.includes(name)) {
        blurredRef.current = [...blurredRef.current, name]
        setBlurredFields(blurredRef.current)
      }

      if (event === 'change' || event === 'input') {
        // Update the stamp on every change, even if the field is already dirty
        stampRef.current += 1
        dirtyStampsRef.current[name] = stampRef.current

        if (!dirtyRef.current.includes(name)) {
          dirtyRef.current = [...dirtyRef.current, name]
          setDirtyFields(dirtyRef.current)
        }
      }

      const { validateOn: triggers, eagerValidation: eager } = latest.current

      if (!triggers.includes(event) || submittingRef.current) {
        return
      }

      if (event === 'input') {
        // Keystrokes only revalidate a field that has been blurred once (or when validation is eager).

        if (!eager && !blurredRef.current.includes(name)) {
          return
        }
        scheduleInputValidation(name)
        return
      }

      cancelInputValidation(name)
      validate({ name, trigger: event })
    },
    [scheduleInputValidation, cancelInputValidation, validate]
  )

  /* ======================
        handleSubmit()
  ====================== */

  const handleSubmit = useCallback(
    async (event: React.SubmitEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (submittingRef.current) return

      cancelAllInputValidation()

      const { onError: handleError, onSubmit: handleSubmitProp } =
        latest.current

      submittingRef.current = true
      setSubmitting(true)

      try {
        const result = validate({ trigger: 'submit' })

        if (!result.valid) {
          handleError?.({ errors: result.errors, event })
          return
        }

        const stampsAtSubmit = { ...dirtyStampsRef.current }

        await handleSubmitProp?.({
          data: result.data as z.output<Schema>,
          event
        })

        // A successful submit clears the dirty flags, except for fields edited while it was pending.
        const nextDirty = dirtyRef.current.filter((name) => {
          const wasEditedSinceSubmit =
            dirtyStampsRef.current[name] !== stampsAtSubmit[name]
          return wasEditedSinceSubmit
        })

        if (nextDirty.length !== dirtyRef.current.length) {
          dirtyRef.current = nextDirty
          setDirtyFields(nextDirty)
        }
      } finally {
        submittingRef.current = false
        setSubmitting(false)
      }
    },
    [cancelAllInputValidation, validate]
  )

  /* ======================

  ====================== */
  // requestSubmit() is a built-in browser method on form elements that
  // submits the form as if the user had clicked a submit button.
  // This function is passed into FormProvider, but we're not actually
  // using it anywhere. However, it's still a nice-to-have.

  const submit = useCallback(() => {
    formRef.current?.requestSubmit()
  }, [])

  /* ======================

  ====================== */

  const getErrors = useCallback(
    (name?: string | string[]) => {
      const names = toNames(name)
      return errors.filter((error) => matchesNames(error.name, names))
    },
    [errors]
  )

  /* ======================

  ====================== */

  const setErrors = useCallback(
    (nextErrors: FormError[], name?: string | string[]) => {
      const names = toNames(name)
      const next: Record<string, string> = {}

      for (const [key, message] of Object.entries(errorsRef.current)) {
        if (!matchesNames(key, names)) next[key] = message
      }
      for (const error of nextErrors) {
        if (!matchesNames(error.name, names)) continue
        next[error.name] = next[error.name]
          ? `${next[error.name]}, ${error.message}`
          : error.message
      }

      commitErrors(next)
    },
    [commitErrors]
  )

  /* ======================

  ====================== */

  const clearErrors = useCallback(
    (name?: string | string[]) => {
      const names = toNames(name)
      if (!names) {
        commitErrors({})
        return
      }

      const next: Record<string, string> = {}
      for (const [key, message] of Object.entries(errorsRef.current)) {
        if (!matchesNames(key, names)) next[key] = message
      }
      commitErrors(next)
    },
    [commitErrors]
  )

  /* ======================

  ====================== */

  const validateManually = useCallback(
    (options?: { name?: string | string[] }) =>
      validate({ ...options, trigger: 'manual' }),
    [validate]
  )

  /* ======================
        useEffect()
  ====================== */
  // Runs on every render.

  useEffect(() => {
    latest.current = {
      schema,
      state,
      validateOn,
      validateOnInputDelay,
      eagerValidation,
      onSubmit,
      onError,
      onValidate
    }
  })

  /* ======================
        useEffect()
  ====================== */

  useEffect(() => cancelAllInputValidation, [cancelAllInputValidation])

  /* ======================
          return
  ====================== */

  return (
    <FormProvider
      blurredFields={blurredFields}
      clearErrors={clearErrors}
      dirty={dirtyFields.length > 0}
      dirtyFields={dirtyFields}
      submitting={submitting}
      disabled={disabled}
      errors={errors}
      formId={formId}
      getErrors={getErrors}
      notify={notify}
      registerField={registerField}
      setErrors={setErrors}
      submit={submit}
      touchedFields={touchedFields}
      validate={validateManually}
    >
      <form
        {...formProps}
        aria-busy={submitting || undefined}
        id={formId}
        ref={formRef}
        // Native constraint validation would block the submit event before Zod ever runs.
        noValidate
        onSubmit={handleSubmit}
      >
        {typeof children === 'function'
          ? children({ errors, submitting })
          : children}
      </form>
    </FormProvider>
  )
}
