'use client'

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormHTMLAttributes,
  type ReactNode
} from 'react'
import type { z } from 'zod'

import { formatZodErrors } from '@/lib/zod-errors'
import { FormContext } from './FormContext'

import type { FormContextValue } from './FormContext'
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

type FormattedErrors = Record<string, string>

/* ======================
        Utils
====================== */

/** Takes in a string or array of strings, then returns an array of strings or null. */
function toNames(name?: string | string[]): string[] | null {
  if (!name) return null
  return Array.isArray(name) ? name : [name]
}

// const test1 = matchesNames("alpha", null);      // true
// const test2 = matchesNames("beta", []);         // false
// const test3 = matchesNames("gamma", ["gamma"]); // true
function matchesNames(key: string, names: string[] | null) {
  // If names itself is null, then return true. This seems strange at first,
  // but the idea is that names is acting as a filter, and if there's a null
  // filter then consider any and all values to be a match.
  if (!names) return true
  // Why the || key.startsWith(`${name}.`) part?
  // Presumably because formatZodErrors can give us back nested errors.
  return names.some((name) => key === name || key.startsWith(`${name}.`))
}

function hasSameErrors(first: FormattedErrors, second: FormattedErrors) {
  const firstKeys = Object.keys(first)
  if (firstKeys.length !== Object.keys(second).length) {
    return false
  }

  // For each key in first, does second have the same message under that key?
  // Order doesn't matter. Key comparison is unaffected by position.
  // second[key] is a lookup by name, so it doesn't care where the key sits.
  // The length check is needed because every only walks the keys of first.
  //  Without it, an extra error in second would go unnoticed.
  // And since the messages are always strings, a key missing
  // from second gives undefined, which never matches.
  return firstKeys.every((key) => first[key] === second[key])
}

/* ========================================================================

======================================================================== */
///////////////////////////////////////////////////////////////////////////
//
// Todo:
//
// # Review: useFormField()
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
// # Test validateOn prop, and review why 'input' is used as a FormInputEvent
//
// # Review: https://ui.nuxt.com/docs/components/form#api
//
// # Update the Input implemenation. At present it's just kind of thrown together
//
// # Review the semantics of some of the naming conventions that use 'input'/'Input' rather than 'field'/'Field'.
//
// # Test implementation with a password/confirmPassword implementation.
// # Fix to possible issue:
//
//
// confirmPassword is checked against password correctly, and a mismatch will still block submission.
// The problem is only that the displayed error can be out of date:
//
// One way to fix it is to let every run clear errors that are now resolved on other fields, without adding new ones. Change your first loop to this:
//
// for (const [prevKey, message] of Object.entries(prevErrorsObject)) {
//   // Keep another field's error only if that field is still failing,
//   // and use its latest message.
//   if (!matchesNames(prevKey, namesArray) && prevKey in formattedErrors) {
//     newErrorsObject[prevKey] = formattedErrors[prevKey]
//   }
// }
//
///////////////////////////////////////////////////////////////////////////

export const Form = <Schema extends z.ZodObject = z.ZodObject>({
  id,
  children,
  disabled = false,
  schema,
  state,
  onValidate,
  onSubmit,
  onError,
  validateOn = DEFAULT_VALIDATION_TRIGGER_EVENTS, // Passed into validateOnRef, then used in notify()
  eagerValidation = false, // Used directly by notify() - no need to wrap in a ref because it's a primitive boolean.
  validateOnInputDelay = 300, // Used directly by scheduleInputValidation() - no need to wrap in a ref because it's a primitive number.
  ...formProps
}: FormProps<Schema>) => {
  const autoId = useId()
  // Passed into form, but also given to contextValue.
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

  // Setter used by notify() function. State passed to contextValue
  const [touchedFields, setTouchedFields] = useState<string[]>([])

  // Setter used by notify() function. State passed to contextValue
  const [blurredFields, setBlurredFields] = useState<string[]>([])

  // Setter used by notify() and handleSubmit(). State passed to contextValue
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
  const [errorsObject, setErrorsObject] = useState<FormattedErrors>({})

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
  // Each render gets its own `state` value. On a keystroke, Input calls
  // onValueChange() and then immediately notify(), before React has re-rendered.
  // So the debounced timer is created by functions from the OLD render. If they
  // read `state` directly, they would validate the value from before the latest
  // keystroke, even though the timer fires 300ms later (by default).
  //
  // A ref is the same object across renders. A useLayoutEffect below copies each
  // new `state` into it, so when the timer fires, validate() reads the latest
  // rendered value.
  //
  ///////////////////////////////////////////////////////////////////////////
  const stateRef = useRef(state)

  ///////////////////////////////////////////////////////////////////////////
  //
  // Iniitially, I thought it would help to ref out schema, onValidate and validateOn.
  //
  //   const schemaRef = useRef(schema)
  //   const onValidateRef = useRef(onValidate)
  //   const validateOnRef = useRef(validateOn)
  //
  // The idea was that this would (indirectly) help keep contextValue more stable by
  // keeping them out of the dependency arrays of validatte() and notify().
  //
  // The whole goal of keeping contextValue stable is to prevent unnecessary child
  // renders (e.g., input fields, etc.). However, if schema, onValidate or validateOn
  // props do change, then that automatically causes <Form> iteself to rerender and the
  // entire subtree will re-render with it. Essentially that means those refs would make
  // no difference at all
  //
  ///////////////////////////////////////////////////////////////////////////

  /* ======================

  ====================== */
  // Passed into contextValue, then called within useFormField() within a useEffect.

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
  // Takes in a formattedErrors object like:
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

  const toErrorList = useCallback(
    (formattedErrors: FormattedErrors): FormErrorWithId[] => {
      const result = Object.entries(formattedErrors).map((param) => {
        const [name, message] = param
        return {
          id: inputIdsRef.current.get(name),
          name,
          message
        }
      })

      return result
    },
    []
  )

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
  //   1. Passed to contextValue, then consumed by useFormField() as follows:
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
  // This is passed into contextValue, but currently never consumed.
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
  // Passed into contextValue, but then never consumed anywhere...
  // # Worth testing to see what it looks like...

  const setErrors = useCallback(
    (nextErrors: FormError[], name?: string | string[]) => {
      const names = toNames(name)

      setErrorsObject((previous) => {
        const newErrorsObject: FormattedErrors = {}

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
  // Passed into contextValue, but then never consumed anywhere...
  // # Worth testing to see what it looks like...
  // # This is probably something we want to expose through an apiRef.
  // # Alternatively, we may want something like a resetForm() function.
  // # that completely wipes touchedFields, blurredFields, dirtyFields, errorsObject, etc.

  const clearErrors = useCallback((name?: string | string[]) => {
    const names = toNames(name)
    if (!names) {
      setErrorsObject({})
      return
    }

    setErrorsObject((previous) => {
      const newErrorsObject: FormattedErrors = {}

      for (const [key, message] of Object.entries(previous)) {
        if (!matchesNames(key, names)) newErrorsObject[key] = message
      }

      return newErrorsObject
    })
  }, [])

  /* ======================
        validate()
  ====================== */
  ///////////////////////////////////////////////////////////////////////////
  //
  // This function validates the form state against the Zod then updates the errors.
  //
  // The WHOLE state is parsed on every run. Passing a `name` array doesn't reduce
  // the validation work; it limits which errors the run is allowed to affect:
  //
  //  - With `name`: errors for those fields (and their nested children) are
  //    replaced with this run's results. All other errors are left as they were,
  //    so no new errors appear on fields the user wasn't interacting with.
  //
  //  - Without `name` (e.g. on submit): all errors are replaced.
  //
  // The returned `valid` and `errors` cover only the targeted fields, while
  // `data` is non-null only if the entire schema passes.
  //
  // Called within:
  //
  //   scheduleInputValidation() : validate({ name, trigger: 'input' })
  //   notify()                  : validate({ name, trigger: event })
  //   handleSubmit()            : validate({ trigger: 'submit' })
  //
  ///////////////////////////////////////////////////////////////////////////

  type ValidateOptions = {
    name?: string | string[]
    trigger?: FormValidateTrigger // 'input' | 'blur' | 'change' | 'focus' | 'submit' | 'manual'
  }

  const validate = useCallback(
    (options: ValidateOptions = {}): ValidateResult => {
      const { trigger = 'manual' } = options

      // Normalize options.name into an array of names. It's null when no name
      // was provided, as in handleSubmit(), which means "validate the whole form".
      const namesArray = toNames(options.name)

      // 1. Validate state against the Zod schema.
      const result = schema.safeParse(stateRef.current)

      // 2. Format the Zod errors.
      const formattedErrors: FormattedErrors = result.success
        ? {}
        : formatZodErrors(result.error as z.ZodError)

      // 3. Update errorsObject state
      setErrorsObject((prevErrorsObject) => {
        let newErrorsObject: FormattedErrors = formattedErrors

        if (namesArray) {
          newErrorsObject = {}

          // For each error that previously existed in prevErrorsObject, if the prevKey DOES NOT
          // match against namesArray, then add that key/value entry in newErrorsObject for that
          // previous error. In other words, copy over each previous error, unless its
          // key is one of the names being validated (or nested under one of them).
          for (const [prevKey, message] of Object.entries(prevErrorsObject)) {
            if (!matchesNames(prevKey, namesArray)) {
              newErrorsObject[prevKey] = message
            }
          }

          // For each error from formattedErrors (i.e., this schema run), copy it into
          // newErrorsObject ONLY if its key matches one of the names being validated.
          // Errors for other fields are ignored. A validated field that now passes has
          // no entry in formattedErrors, so its old error stays cleared.
          for (const [key, message] of Object.entries(formattedErrors)) {
            if (matchesNames(key, namesArray)) newErrorsObject[key] = message
          }
        }

        //  Minor optimization: Keep the old object if nothing differs, so `errors` stays stable
        if (hasSameErrors(prevErrorsObject, newErrorsObject)) {
          return prevErrorsObject
        }

        return newErrorsObject
      })

      // 4. Build this run's errorList: convert formattedErrors into { id, name, message } objects.
      // Then keep only the ones for the fields being validated (all of them if namesArray is null).
      // This comes from the current schema run, not from the errors held in state.
      const errorList = toErrorList(formattedErrors).filter((error) =>
        matchesNames(error.name, namesArray)
      )

      // 5. fieldsAreValid refers only to the fields being validated.
      // Other fields in the form may still be failing.
      const fieldsAreValid = errorList.length === 0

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

      // 6. Describe this run for the onValidate callback. `name` mirrors what was
      // targeted: null for the whole form, a string for a single name, or an array
      // otherwise (including an empty one).
      const formValidateEvent: FormValidateEvent = {
        trigger,
        name: namesArray
          ? namesArray.length === 1
            ? namesArray[0]
            : namesArray
          : null,
        errors: errorList,
        valid: fieldsAreValid
      }

      // 7. Notify the parent, if it passed an onValidate prop. This happens on every
      // run, whether it passed or failed.
      onValidate?.(formValidateEvent)

      // 8. Hand the outcome back to the caller. `data` is Zod's parsed output, available
      // only when the WHOLE schema passes. A field-level run can therefore return
      // valid: true with data: null.
      return {
        valid: fieldsAreValid,
        errors: errorList,
        data: result.success ? result.data : null
      }
    },
    [schema, onValidate, toErrorList]
  )

  /* ======================
  cancelInputValidation()
  ====================== */
  ///////////////////////////////////////////////////////////////////////////
  //
  // Used within scheduleInputValidation() and notify().
  //
  // Cancels the pending debounced validation for one field, if there is one:
  // stops its timer so validate() never runs for it, and removes the entry from
  // inputTimersRef. Other fields' timers are unaffected. Called before scheduling
  // a new timer (so each keystroke restarts the delay) and before validating a
  // field immediately (e.g. on blur), so a stale timer doesn't run it again.
  //
  ///////////////////////////////////////////////////////////////////////////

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
  ///////////////////////////////////////////////////////////////////////////
  //
  // Used once within notify().
  //
  // Debounces validation for one field: cancels its pending timer, if any, and
  // starts a new one. validate() runs only after validateOnInputDelay ms pass
  // with no newer call for this field, so fast typing results in one run after
  // the pause instead of one per keystroke. Each field has its own timer.
  // When the timer fires, validate() reads stateRef, so it sees the latest
  // rendered value. Used only by notify() for 'input' events.
  //
  ///////////////////////////////////////////////////////////////////////////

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

  // # Possibly rename this function...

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

      if (!validateOn?.includes(event) || submittingRef.current) {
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

      // cancelInputValidation(name) only clears the pending debounce
      // timer for the current field(s). Other fields' timers keep running.
      cancelInputValidation(name)

      validate({ name, trigger: event })
    },
    [
      blurredFields,
      eagerValidation,
      scheduleInputValidation,
      cancelInputValidation,
      validate,
      validateOn
    ]
  )

  /* ======================
        handleSubmit()
  ====================== */

  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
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
        onError?.({ errors: result.errors, event: e })
        return
      }

      // Snapshot the edit counts
      const countsAtSubmit = { ...editCountsRef.current }

      await onSubmit?.({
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
  }

  /* ======================
          submit()
  ====================== */
  // Passed into contextValue, but then never consumed anywhere...
  // requestSubmit() is a built-in browser method on form elements that
  // submits the form as if the user had clicked a submit button.

  const submit = useCallback(() => {
    formRef.current?.requestSubmit()
  }, [])

  /* ======================
        contextValue
  ====================== */
  // A stable contextValue is generally a good practice. However, the Form's children
  // (e.g., Inputs, etc.) are already going to re-render when we type in the field,
  // so the actual gain is likely small.

  const contextValue = useMemo<FormContextValue>(
    () => ({
      blurredFields,
      clearErrors,
      dirty: dirtyFields.length > 0,
      dirtyFields,
      disabled,

      errors,
      formId,
      getErrors,
      submitting,
      notify,

      registerField,
      setErrors,
      submit,
      touchedFields,
      validate
    }),
    [
      blurredFields,
      clearErrors,
      dirtyFields,
      disabled,

      errors,
      formId,
      getErrors,
      submitting,
      notify,

      registerField,
      setErrors,
      submit,
      touchedFields,
      validate
    ]
  )

  /* ======================
      useLayoutEffect()()
  ====================== */
  // useLayoutEffect runs before any useEffect from the same render,
  // so a child's useEffect that calls validate() sees the new values.

  useLayoutEffect(() => {
    stateRef.current = state
  }, [state])

  /* ======================
        useEffect()
  ====================== */

  useEffect(() => cancelAllInputValidation, [cancelAllInputValidation])

  /* ======================
          return
  ====================== */

  return (
    <FormContext.Provider value={contextValue}>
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
    </FormContext.Provider>
  )
}
