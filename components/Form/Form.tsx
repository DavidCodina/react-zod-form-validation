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

// These are the same defaults used by Nuxt UI's UForm component.
const DEFAULT_VALIDATION_TRIGGER_EVENTS: FormInputEvent[] = [
  'input',
  'blur',
  'change'
]

/* ======================
        Types
====================== */

export type FormProps<Schema extends z.ZodObject = z.ZodObject> = Omit<
  FormHTMLAttributes<HTMLFormElement>, // # Should we instead use React.ComponentProps<'form'>
  'onSubmit' | 'onError' | 'children'
> & {
  /** Zod schema the form state is validated against. */
  schema: Schema
  /** Form values, owned by the parent — the form only reads them. */
  state: FormState<Schema>

  // I don't love this naming convention. validationTriggerEvents would be more appropriate.
  // However, I'm modeling this Form after the Nuxt UI UForm component, which does actually
  // use that prop name: https://ui.nuxt.com/docs/components/form#api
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

type ErrorsObject = Record<string, string>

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
///////////////////////////////////////////////////////////////////////////
//
// Todo:
//
// # Review: validate()
//
// # Review: cancelInputValidation()
//
// # Review: cancelAllInputValidation()
//
// # Review: scheduleInputValidation()
//
// # Review: handleSubmit()
//
// # Review: latest ref
//
// # Review: stampRef / dirtyStampsRef (again)
//
// # Review: toNames() and matchesNames()
//
// # Review: useFormField()
//
// # Review: Input
//
// # Review: https://ui.nuxt.com/docs/components/form#api
//
// # Merge into main
//
///////////////////////////////////////////////////////////////////////////

export const Form = <Schema extends z.ZodObject = z.ZodObject>({
  id,
  // Passed into latest ref, then aliased as currentSchema when consumed within validate().
  schema,
  state,
  validateOn = DEFAULT_VALIDATION_TRIGGER_EVENTS,
  validateOnInputDelay = 300,
  eagerValidation = false,
  disabled = false,
  onSubmit,
  onError,
  // Passed into latest ref, then aliased as onValidate when consumed within validate().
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
  const [errorsObject, setErrorsObject] = useState<ErrorsObject>({})
  const errorsRef = useRef(errorsObject)

  // Used by registerField() below to set inputIdsRef.current
  // Then used to set id in toErrorList()
  const inputIdsRef = useRef(new Map<string, string>())

  // Used within cancelInputValidation(), cancelAllInputValidation(), scheduleInputValidation()
  const inputTimersRef = useRef(
    new Map<string, ReturnType<typeof setTimeout>>()
  )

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
  // Passed into FormProvider, then called within useFormField() within a useEffect.

  const registerField = useCallback((name: string, fieldId: string) => {
    inputIdsRef.current.set(name, fieldId)

    // This becomes the cleanup function within the
    // useEffect where registerField is consumed.
    return () => {
      if (inputIdsRef.current.get(name) === fieldId) {
        inputIdsRef.current.delete(name)
      }
    }
  }, [])

  /* ======================
        toErrorList()
  ====================== */
  ///////////////////////////////////////////////////////////////////////////
  //
  // Called to create memoized errors and within the validate() function.
  //
  // Takes in an obj like:
  //
  //   {firstName: 'First name is required', lastName: 'Last name is required'}
  //
  // Returns an array of objects like:
  //
  //   [
  //     {id: 'firstName-id', name: 'firstName', message: 'First name is required'},
  //     {id: 'lastName-id', name: 'lastName', message: 'Last name is required'}
  //   ]
  //
  ///////////////////////////////////////////////////////////////////////////

  const toErrorList = useCallback((obj: ErrorsObject): FormErrorWithId[] => {
    const result = Object.entries(obj).map((param) => {
      const [name, message] = param
      return {
        id: inputIdsRef.current.get(name),
        name,
        message
      }
    })

    return result
  }, [])

  /* ======================
          errors
  ====================== */
  ///////////////////////////////////////////////////////////////////////////
  //
  // An array of errors, each with the shape of FormErrorWithId. For example:
  //
  //   [
  //     {id: 'firstName-id', name: 'firstName', message: 'First name is required'},
  //     {id: 'lastName-id', name: 'lastName', message: 'Last name is required'}
  //   ]
  //
  // Consumed in three places:
  //
  //   1. Passed to FormProvider, then consumed by useFormField() as follows:
  //      const error = formContext?.errors.find((item) => item.name === name)?.message
  //
  //   2. Used by getErrors() below.
  //
  //   3. Used by the function version of children: children({ errors, submitting })
  //
  ///////////////////////////////////////////////////////////////////////////

  const errors = useMemo(
    () => toErrorList(errorsObject),
    [errorsObject, toErrorList]
  )

  /* ======================
         getErrors()
  ====================== */
  // This is passed into FormProvider, but currently never consumed.
  // # Worth testing to see what it looks like...

  const getErrors = useCallback(
    (name?: string | string[]) => {
      const names = toNames(name)
      return errors.filter((error) => matchesNames(error.name, names))
    },
    [errors]
  )

  /* ======================

  ====================== */
  // Passed into FormProvider, but then never consumed anywhere...
  // # Worth testing to see what it looks like...

  const setErrors = useCallback(
    (nextErrors: FormError[], name?: string | string[]) => {
      const names = toNames(name)
      const newErrorsObject: ErrorsObject = {}

      for (const [key, message] of Object.entries(errorsRef.current)) {
        if (!matchesNames(key, names)) newErrorsObject[key] = message
      }

      for (const error of nextErrors) {
        if (!matchesNames(error.name, names)) continue
        newErrorsObject[error.name] = newErrorsObject[error.name]
          ? `${newErrorsObject[error.name]}, ${error.message}`
          : error.message
      }

      // Commit errors
      errorsRef.current = newErrorsObject
      setErrorsObject(newErrorsObject)
    },
    []
  )

  /* ======================

  ====================== */
  // Passed into FormProvider, but then never consumed anywhere...
  // # Worth testing to see what it looks like...

  const clearErrors = useCallback((name?: string | string[]) => {
    const names = toNames(name)
    if (!names) {
      // Commit no errors
      const emptyErrorsObject = {}
      errorsRef.current = emptyErrorsObject
      setErrorsObject(emptyErrorsObject)
      return
    }

    const newErrorsObject: ErrorsObject = {}
    for (const [key, message] of Object.entries(errorsRef.current)) {
      if (!matchesNames(key, names)) {
        newErrorsObject[key] = message
      }
    }
    // Commit errors:
    errorsRef.current = newErrorsObject
    setErrorsObject(newErrorsObject)
  }, [])

  /* ======================
        validate()
  ====================== */
  // Called within scheduleInputValidation(), notify(), handleSubmit() and validateManually()

  const validate = useCallback(
    (options: ValidateOptions = {}): ValidateResult => {
      const { trigger = 'manual' } = options
      const names = toNames(options.name)

      const {
        schema: currentSchema,
        state: currentState,
        onValidate: currentOnValidate
      } = latest.current

      // ^ Zod schema called here...
      const result = currentSchema.safeParse(currentState)

      // safeParse types its error as Zod's core `$ZodError` interface; the runtime value is a ZodError.
      const formatted: Record<string, string> = result.success
        ? {}
        : formatZodErrors(result.error as z.ZodError)

      let newErrorsObject: ErrorsObject

      if (names) {
        // Field-level runs replace errors for the targeted names only; errors on other fields stay as they are.
        newErrorsObject = {}
        for (const [key, message] of Object.entries(errorsRef.current)) {
          if (!matchesNames(key, names)) newErrorsObject[key] = message
        }
        for (const [key, message] of Object.entries(formatted)) {
          if (matchesNames(key, names)) newErrorsObject[key] = message
        }
      } else {
        newErrorsObject = formatted
      }

      // Commit errors:
      errorsRef.current = newErrorsObject
      setErrorsObject(newErrorsObject)

      const errorList = toErrorList(newErrorsObject).filter((error) =>
        matchesNames(error.name, names)
      )

      const valid = errorList.length === 0

      ///////////////////////////////////////////////////////////////////////////
      //
      // In the demo instance we do this, which is admittedly a little hard to follow:
      //
      //   onValidate={(event: FormValidateEvent) => {
      //     nextTraceId.current += 1
      //     const entry: TraceEntry = {
      //       ...event,
      //       id: nextTraceId.current,
      //       at: Date.now()
      //     }
      //     setTrace((entries) => [entry, ...entries].slice(0, 12))
      //   }}
      //
      // Todo: just log the event to see what it gives us
      // # onValidate={(event: FormValidateEvent) => { console.log(event) }
      //
      ///////////////////////////////////////////////////////////////////////////

      const formValidateEvent: FormValidateEvent = {
        trigger,
        name: names ? (names.length === 1 ? names[0] : names) : null,
        errors: errorList,
        valid
      }

      currentOnValidate?.(formValidateEvent)

      return {
        valid,
        errors: errorList,
        data: result.success ? result.data : null
      }
    },
    [toErrorList]
  )

  /* ======================
  cancelInputValidation()
  ====================== */

  const cancelInputValidation = useCallback((name: string) => {
    const timer = inputTimersRef.current.get(name)
    if (!timer) return
    clearTimeout(timer)
    inputTimersRef.current.delete(name)
  }, [])

  /* ======================
  cancelAllInputValidation()
  ====================== */

  const cancelAllInputValidation = useCallback(() => {
    for (const timer of inputTimersRef.current.values()) clearTimeout(timer)
    inputTimersRef.current.clear()
  }, [])

  /* ======================
  scheduleInputValidation()
  ====================== */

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
          submit()
  ====================== */
  // Passed into FormProvider, but then never consumed anywhere...
  // requestSubmit() is a built-in browser method on form elements that
  // submits the form as if the user had clicked a submit button.

  const submit = useCallback(() => {
    formRef.current?.requestSubmit()
  }, [])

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
  // Since we are storing several values in the latest ref,
  // we also want to continuously update that ref on every render
  // to prevent those values from possibly being stale.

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
      clearErrors={clearErrors} // ^  Currently never consumed
      dirty={dirtyFields.length > 0}
      dirtyFields={dirtyFields}
      submitting={submitting}
      disabled={disabled}
      errors={errors}
      formId={formId}
      getErrors={getErrors} // ^  Currently never consumed
      notify={notify}
      registerField={registerField}
      setErrors={setErrors} // ^  Currently never consumed
      submit={submit} // ^  Currently never consumed
      touchedFields={touchedFields}
      validate={validateManually} // ^  Currently never consumed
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
