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
// # Review: stateRef
//
// # Review: editCountsRef
//
// # Review: toNames() and matchesNames()
//
// # Review: useFormField()
//
// # Test validateOn prop, and review why 'input' is used as a FormInputEvent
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
  schema, // Passed into schemaRef, then used in validate()
  state, // Passed into stateRef, then used in validate()
  onValidate, // Passed into onValidateRef, then used in validate()

  onSubmit, // Passed into onSubmitRef, then used in handleSubmit()
  onError, // Passed into onErrorRef, then used in handleSubmit()

  disabled = false,

  children,

  // ` validateOn = DEFAULT_VALIDATION_TRIGGER_EVENTS,
  // ` eagerValidation = false,
  validateOnInputDelay = 300,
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

  ///////////////////////////////////////////////////////////////////////////
  //
  // Why submittingRef when we already have `submitting`?
  //
  // setSubmitting(true) doesn't change `submitting` until the next render, so a
  // second submit fired before then would still see `false`. A ref updates
  // immediately. handleSubmit() uses it to block double submits, and notify()
  // uses it to skip validation while a submit is pending.
  //
  ///////////////////////////////////////////////////////////////////////////
  const submittingRef = useRef(false)

  // Setter used by notify() function. State passed to FormProvider
  const [touchedFields, setTouchedFields] = useState<string[]>([])

  // Setter used by notify() function. State passed to FormProvider
  const [blurredFields, setBlurredFields] = useState<string[]>([])

  // Setter used by notify() and handleSubmit(). State passed to FormProvider
  const [dirtyFields, setDirtyFields] = useState<string[]>([])

  ///////////////////////////////////////////////////////////////////////////
  //
  // Counts each field's 'input' and 'change' events, keyed by field name.
  // handleSubmit() snapshots the counts before awaiting onSubmit(). A count that
  // differs afterwards means the field was edited meanwhile, so it stays dirty.
  // A ref lets the running handleSubmit() see edits made during the await, and
  // changing a count doesn't need to trigger a re-render.
  //
  ///////////////////////////////////////////////////////////////////////////
  const editCountsRef = useRef<Record<string, number>>({})

  // Setter used by setErrors(), clearErrors() and validate()
  const [errorsObject, setErrorsObject] = useState<ErrorsObject>({})

  ///////////////////////////////////////////////////////////////////////////
  //
  // Used by registerField() below to set inputIdsRef.current
  // Then used to set id in toErrorList()
  //
  // Maps each field name to its input's DOM id. Fields add themselves through
  // registerField() and are removed when they unmount. toErrorList() uses the
  // map to attach an id to each error. It's a ref because registering a field
  // shouldn't re-render the form.
  //
  ///////////////////////////////////////////////////////////////////////////
  const inputIdsRef = useRef(new Map<string, string>())

  ///////////////////////////////////////////////////////////////////////////
  //
  // Used within cancelInputValidation(), cancelAllInputValidation() and scheduleInputValidation()
  //
  // Holds the pending debounce timer for each field, keyed by field name.
  // A new keystroke cancels that field's previous timer without affecting other
  // fields. Submit and unmount cancel all of them. A ref keeps the timer handles
  // across renders, and changing them doesn't need to trigger a re-render.
  //
  ///////////////////////////////////////////////////////////////////////////
  const inputTimersRef = useRef(
    new Map<string, ReturnType<typeof setTimeout>>()
  )

  ///////////////////////////////////////////////////////////////////////////
  //
  // Why not use `state` directly?
  //
  // Each render gets its own `state` value and its own `validate` function,
  // which can only see the `state` from that render.
  //
  // On a keystroke, Input calls onValueChange() and then immediately notify(),
  // before React has re-rendered. So the debounced timer holds the OLD `validate`.
  // If it read `state` directly, it would validate the value from before the
  // latest keystroke, even though it runs 300ms later (by default).
  //
  // A ref is the same object across renders. A useEffect below copies each new
  // `state` into it, so when the timer fires, even the old `validate` reads the
  // latest rendered value.
  //
  ///////////////////////////////////////////////////////////////////////////

  const stateRef = useRef(state)

  // Put in ref to avoid putting in dependency array of validate(). Why?
  // Because we can't know for certain if the schema was defined at the file-level
  // or within the parent component. If in parent component, it will break the memoization
  // in FormProvider.
  const schemaRef = useRef(schema)

  // Put in ref for same reason as above.
  const onValidateRef = useRef(onValidate)

  const onSubmitRef = useRef(onSubmit)
  const onErrorRef = useRef(onError)

  /*
  const latest = useRef({
    schema, // Used in validate()
    state, // Used in validate()
    onValidate, // Used in validate()

    onSubmit, // Used in handleSubmit()
    onError, // Used in handleSubmit()

    validateOn, // Used in notify()
    eagerValidation, // Used in notify()

    validateOnInputDelay // Used in scheduleInputValidation()
  })
    */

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

      setErrorsObject((previous) => {
        const newErrorsObject: ErrorsObject = {}

        for (const [key, message] of Object.entries(previous)) {
          if (!matchesNames(key, names)) newErrorsObject[key] = message
        }

        for (const error of nextErrors) {
          if (!matchesNames(error.name, names)) continue
          newErrorsObject[error.name] = newErrorsObject[error.name]
            ? `${newErrorsObject[error.name]}, ${error.message}`
            : error.message
        }

        return newErrorsObject
      })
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
      setErrorsObject({})
      return
    }

    setErrorsObject((previous) => {
      const newErrorsObject: ErrorsObject = {}

      for (const [key, message] of Object.entries(previous)) {
        if (!matchesNames(key, names)) newErrorsObject[key] = message
      }

      return newErrorsObject
    })
  }, [])

  /* ======================
        validate()
  ====================== */
  // Called within handleSubmit(), scheduleInputValidation() and notify()

  const validate = useCallback(
    (options: ValidateOptions = {}): ValidateResult => {
      const { trigger = 'manual' } = options
      const names = toNames(options.name)
      const result = schemaRef.current.safeParse(stateRef.current)

      // safeParse types its error as Zod's core `$ZodError` interface; the runtime value is a ZodError.
      const formatted: Record<string, string> = result.success
        ? {}
        : formatZodErrors(result.error as z.ZodError)

      setErrorsObject((previous) => {
        if (!names) return formatted

        // Field-level runs replace errors for the targeted names only; errors on other fields stay as they are.
        const newErrorsObject: ErrorsObject = {}
        for (const [key, message] of Object.entries(previous)) {
          if (!matchesNames(key, names)) newErrorsObject[key] = message
        }
        for (const [key, message] of Object.entries(formatted)) {
          if (matchesNames(key, names)) newErrorsObject[key] = message
        }
        return newErrorsObject
      })

      const errorList = toErrorList(formatted).filter((error) =>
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

      onValidateRef.current?.(formValidateEvent)

      return {
        valid,
        errors: errorList,
        data: result.success ? result.data : null
      }
    },
    [
      // ! schema, onValidate,

      toErrorList
    ]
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
      }, validateOnInputDelay)
      inputTimersRef.current.set(name, timer)
    },
    [cancelInputValidation, validate, validateOnInputDelay]
  )

  /* ======================
          notify()
  ====================== */
  // notify() receives the event string (e.g., 'blur') and the field attribute name.

  const notify = useCallback(
    (event: FormInputEvent, name: string) => {
      // Any event that occurred immediately implies that the field has been touched.
      setTouchedFields((previous) =>
        previous.includes(name) ? previous : [...previous, name]
      )

      if (event === 'blur') {
        setBlurredFields((previous) =>
          previous.includes(name) ? previous : [...previous, name]
        )
      }

      if (event === 'change' || event === 'input') {
        // Count edits per field
        editCountsRef.current[name] = (editCountsRef.current[name] ?? 0) + 1

        setDirtyFields((previous) =>
          previous.includes(name) ? previous : [...previous, name]
        )
      }

      if (!validateOn.includes(event) || submittingRef.current) {
        return
      }

      if (event === 'input') {
        // Keystrokes only revalidate a field that has been blurred once (or when validation is eager).
        if (!eagerValidation && !blurredFields.includes(name)) {
          return
        }
        scheduleInputValidation(name)
        return
      }

      cancelInputValidation(name)
      validate({ name, trigger: event })
    },
    [
      blurredFields,
      validateOn,
      eagerValidation,
      scheduleInputValidation,
      cancelInputValidation,
      validate
    ]
  )

  /* ======================
        handleSubmit()
  ====================== */

  const handleSubmit = useCallback(
    async (e: React.SubmitEvent<HTMLFormElement>) => {
      e.preventDefault()

      if (submittingRef.current) {
        return
      }

      // Submit validates the whole form, so pending keystroke validations are redundant.
      cancelAllInputValidation()

      submittingRef.current = true
      setSubmitting(true)

      try {
        const result = validate({ trigger: 'submit' })

        if (!result.valid) {
          onErrorRef.current?.({ errors: result.errors, event: e })
          return
        }

        // Snapshot the edit counts
        const countsAtSubmit = { ...editCountsRef.current }

        await onSubmitRef.current?.({
          data: result.data as z.output<Schema>,
          event: e
        })

        // A successful submit clears the dirty flags, except for fields edited while it was pending.
        setDirtyFields((previous) =>
          previous.filter(
            (name) => editCountsRef.current[name] !== countsAtSubmit[name]
          )
        )
      } finally {
        submittingRef.current = false
        setSubmitting(false)
      }
    },

    [
      cancelAllInputValidation,
      validate

      // ! onError, onSubmit
    ]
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
        useEffect()
  ====================== */
  // Keep refs fresh.

  useEffect(() => {
    stateRef.current = state
  }, [schema, onValidate, state])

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
      validate={validate} // ^  Currently never consumed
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
