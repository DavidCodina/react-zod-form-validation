'use client'

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import type { z } from 'zod'

import { formatZodErrors } from '@/lib/zod-errors'
import { FormContext } from './FormContext'

import type { FormContextValue } from './FormContext'
import type {
  FormAPI,
  ValidateOptions,
  FormattedErrors,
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
// # Should we instead use React.ComponentProps<'form'>

export type FormProps<Schema extends z.ZodObject = z.ZodObject> = Omit<
  // Don't use FormHTMLAttributes<HTMLFormElement>. It doesn't know about ref.
  React.ComponentProps<'form'>,
  'onSubmit' | 'onError' | 'children'
> & {
  /**
   * Zod schema the form state is validated against. Object-level refines that
   * compare fields should set `when: () => true` (Zod 4), so they aren't skipped
   * while other fields are failing.
   */
  schema: Schema
  /** Form values, owned by the parent — the form only reads them. */
  state: FormState<Schema>

  // ^ I don't love this naming convention. validationTriggerEvents would be more appropriate.
  // ^ However, I'm modeling this Form after the Nuxt UI UForm component, which does actually
  // ^ use that prop name: https://ui.nuxt.com/docs/components/form#api

  /**
   * Input events that trigger validation.
   * `input` = every keystroke (debounced, only once the field has been blurred
   * or validated);
   * `blur` = leaving a field; `change` = the native commit event (modified field,
   * on blur or Enter); `focus` = entering a field. Submit always validates.
   */
  validateOn?: FormInputEvent[]
  /** Debounce in ms applied to validation triggered by keystrokes. */
  validateOnInputDelay?: number
  /** Also validate on `input` for fields never blurred or validated (Nuxt's eagerValidation). */
  eagerValidation?: boolean
  disabled?: boolean
  onSubmit?: (event: FormSubmitEvent<z.output<Schema>>) => void | Promise<void>
  onError?: (event: FormErrorEvent) => void
  /** Fires after every schema run, field-level or full-form. Useful for logging. */
  onValidate?: (event: FormValidateEvent) => void
  children?:
    | ReactNode
    | ((props: {
        errors: FormattedErrors

        isErrors: boolean
        isDirty: boolean

        isSubmitting: boolean
      }) => ReactNode)
}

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
  // So 'tags' also matches nested errors such as 'tags.0'.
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

// Added getValue() and PENDING for the green check.
/** Reads a dot path, such as 'address.zip', from the form state. */
function getValue(source: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === 'object'
          ? (value as Record<string, unknown>)[key]
          : undefined,
      source
    )
}

/** Stands in for the validated value while a keystroke validation is waiting. */
const PENDING = Symbol('pending')

/* ======================
        Hooks
====================== */

/**
 * Debounces a callback separately for each key. Always calls the latest callback.
 * Pending timers are cancelled on unmount.
 */
function useKeyedDebounce<Args extends unknown[]>(
  callback: (key: string, ...args: Args) => void
) {
  const callbackRef = useRef(callback)
  const timersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  useLayoutEffect(() => {
    callbackRef.current = callback
  })

  const cancel = useCallback((key: string) => {
    clearTimeout(timersRef.current.get(key))
    timersRef.current.delete(key)
  }, [])

  const cancelWhere = useCallback(
    (predicate: (key: string) => boolean) => {
      for (const key of Array.from(timersRef.current.keys())) {
        if (predicate(key)) cancel(key)
      }
    },
    [cancel]
  )

  const cancelAll = useCallback(() => {
    for (const timer of timersRef.current.values()) clearTimeout(timer)
    timersRef.current.clear()
  }, [])

  const schedule = useCallback(
    (key: string, delay: number, ...args: Args) => {
      cancel(key)

      const timer = setTimeout(() => {
        timersRef.current.delete(key)
        callbackRef.current(key, ...args)
      }, delay)
      timersRef.current.set(key, timer)
    },
    [cancel]
  )

  useEffect(() => cancelAll, [cancelAll])

  return { schedule, cancel, cancelWhere, cancelAll }
}

/* ========================================================================

======================================================================== */
///////////////////////////////////////////////////////////////////////////
//
// # Primary Todo: Continue with this chat: https://claude.ai/chat/f919ad4b-d8cd-3a9b-9212-a0ddae80342c
//
// Limits worth knowing, none of which I'd fix now:
//
//   - Async rules won't work. validate() uses safeParse(), which throws on an async .refine(). Use setErrors() for server checks.
//   - Server errors don't block submit by themselves. If the schema passes, onSubmit runs, so your server has to check again.
//   - Errors can lag behind code changes until the next validation.
//
// My main concern is maintenance. Each field's status is spread over several pieces of state, and validate(), setErrors(),
// clearErrors(), reset() and the unmount cleanup all have to keep them in step. This bug came from exactly that.
// Your "write tests" todo is what I'd do next, before adding any features.
//
///////////////////////////////////////////////////////////////////////////

///////////////////////////////////////////////////////////////////////////
//
// Todo:
//
// # Test various Zod .refine Schema implementations in the demo with and without `when: () => true`
//
// # Pass new version into v0 and have it write multiple tests.
//
// # Review: useFormField()
//
// # Review: useKeyedDebounce()
// # Create independent demos and add tests.
//
// # Review: handleSubmit()
//
// # Review: stateRef
//
// # Review: editCountsRef
//
// # Review: https://ui.nuxt.com/docs/components/form#api
//
// # Update the Input implementation. At present it's just kind of thrown together
//
// # Review the semantics of some of the naming conventions that use 'input'/'Input' rather than 'field'/'Field'.
//
///////////////////////////////////////////////////////////////////////////

export const Form = <Schema extends z.ZodObject = z.ZodObject>({
  id,
  children,
  // # Could also add to functions here.
  disabled = false, // Applied to contextValue, not <form>
  schema,
  state,
  onValidate,
  onSubmit,
  onError,
  validateOn = DEFAULT_VALIDATION_TRIGGER_EVENTS,
  eagerValidation = false,
  validateOnInputDelay = 300,
  ref,

  ...formProps
}: FormProps<Schema>) => {
  const autoId = useId()
  // Passed into form, but also given to contextValue.
  const formId = id ?? `form-${autoId.replace(/[^a-zA-Z0-9_-]/g, '')}`

  /* ======================
        state & refs
  ====================== */

  // Passed to <form> then used to build the programmatic submit function.
  const internalFormRef = useRef<HTMLFormElement>(null)

  const [isSubmitting, setIsSubmitting] = useState(false)

  ///////////////////////////////////////////////////////////////////////////
  //
  // Why isSubmittingRef when we already have `isSubmitting`?
  //
  // setSubmitting(true) doesn't change `submitting` until the next render, so a
  // second submit fired before then would still see `false`. A ref updates
  // immediately. handleSubmit() uses it to block double submits, and notify()
  // uses it to skip validation while a submit is pending.
  //
  // isSubmittingRef is now also used in conjuction with api.getIsSubmitting().
  // This is the only reliable way to get the current value from the this component
  // into the parent through the FormAPI.
  //
  ///////////////////////////////////////////////////////////////////////////

  const isSubmittingRef = useRef(false)

  // Setter used by notify() function. State passed to contextValue
  const [touchedFields, setTouchedFields] = useState<string[]>([])

  // Setter used by notify() function. State passed to contextValue
  const [blurredFields, setBlurredFields] = useState<string[]>([])

  ///////////////////////////////////////////////////////////////////////////
  //
  // Setter used by notify() and handleSubmit(). State passed to contextValue
  //
  // "Dirty" conventionally means a value has been modified from some clean baseline.
  // Libraries disagree on whether changing it back makes it clean again:
  //
  //   - Compared by value: React Hook Form, Formik and Final Form treat a field as
  //     dirty  if it differs from the default, so reverting makes it clean.
  //
  //   - Persistent: TanStack Form keeps a field dirty once changed, and offers a
  //     separate isDefaultValue flag for the value comparison.
  //
  ///////////////////////////////////////////////////////////////////////////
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

  // Remembers which errors were added through setErrors()
  // (e.g. from a server), so validating a different field doesn't throw them away.
  const manualErrorKeysRef = useRef(new Set<string>())

  // Store the value each field had when it was last validated.
  const [validatedValues, setValidatedValues] = useState<
    Record<string, unknown>
  >({})

  // validatedFields is now worked out from validatedValues.
  // A field counts only while it still holds the value that was validated.
  const validatedFields = useMemo(
    () =>
      Object.keys(validatedValues).filter(
        (name) =>
          validatedValues[name] === PENDING ||
          Object.is(validatedValues[name], getValue(state, name))
      ),
    [validatedValues, state]
  )

  // The ref answers "has this field EVER been validated?" (since the last reset() or clearErrors()).
  // Fields that have been validated at least once. Their errors stay
  // live, whichever field triggers the next run.

  const everValidatedFieldsRef = useRef(new Set<string>())

  ///////////////////////////////////////////////////////////////////////////
  //
  // Maps each field name to its input's DOM id. Fields add themselves through
  // registerField() and are removed when they unmount.
  //
  // Used by:
  //   - toErrorList(), to attach an id to each error.
  //   - validate(), so a whole-form run can mark every mounted field as
  //     validated.
  //
  // It's a ref because registering a field shouldn't re-render the form.
  //
  ///////////////////////////////////////////////////////////////////////////
  const inputIdsRef = useRef(new Map<string, string>())

  ///////////////////////////////////////////////////////////////////////////
  //
  // Why not use `state` directly?
  //
  // validate() would have to list `state` as a dependency, giving it a new
  // identity on every keystroke. notify() and contextValue depend on validate(),
  // so they would change too.
  //
  // Reading from a ref keeps validate() stable as values change, and even an
  // older reference to validate() sees the latest rendered values. A
  // useLayoutEffect below copies each new `state` into the ref.
  //
  ///////////////////////////////////////////////////////////////////////////
  const stateRef = useRef(state)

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
  //   3. Used by the function version of children: children({ errors, isSubmitting })
  //
  ///////////////////////////////////////////////////////////////////////////

  const errors = useMemo(
    () => toErrorList(errorsObject),
    [errorsObject, toErrorList]
  )

  /* ======================
         getErrors()
  ====================== */
  // Exposed to consumers through useForm(), but currently not consumed anywhere...
  // # Worth testing to see what it looks like...

  const getErrors = useCallback(
    (name?: string | string[]) => {
      const names = toNames(name)
      return errors.filter((error) => matchesNames(error.name, names))
    },
    [errors]
  )

  /* ======================
        validate()
  ====================== */
  ///////////////////////////////////////////////////////////////////////////
  //
  // Validates the form state against the schema and updates the errors.
  //
  // The WHOLE state is parsed on every run. `name` doesn't reduce that work; it
  // says which fields the run is targeting:
  //
  //  - With `name`: errors for those fields (and their nested children) are
  //    replaced with this run's results. Previously validated fields are
  //    refreshed too, so their errors can appear, change or clear. Fields never
  //    validated get no new errors, and setErrors() errors on other fields are
  //    left as they were.
  //
  //  - Without `name` (e.g. on submit): all errors are replaced, and every
  //    mounted field counts as validated from then on.
  //
  // The returned `valid` and `errors` cover only the targeted fields, while
  // `data` is non-null only if the entire schema passes.
  //
  // Called within:
  //
  //   useKeyedDebounce          : validate({ name, trigger })  ('input' and 'change')
  //   notify()                  : validate({ name, trigger: event })
  //   handleSubmit()            : validate({ trigger: 'submit' })
  //
  ///////////////////////////////////////////////////////////////////////////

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

      // Remember what has been validated. A whole-form run covers
      // every mounted field, plus any error without a field.
      const validatedNow = namesArray ?? [
        ...inputIdsRef.current.keys(),
        ...Object.keys(formattedErrors)
      ]

      for (const name of validatedNow) {
        everValidatedFieldsRef.current.add(name)
      }

      const liveNames = Array.from(everValidatedFieldsRef.current)

      // Record the values that were just validated.
      const snapshot = validatedNow.map(
        (name) => [name, getValue(stateRef.current, name)] as const
      )

      setValidatedValues((previous) => {
        const isSame = snapshot.every(
          ([name, value]) =>
            name in previous && Object.is(previous[name], value)
        )
        return isSame
          ? previous
          : { ...previous, ...Object.fromEntries(snapshot) }
      })

      for (const key of Array.from(manualErrorKeysRef.current)) {
        if (matchesNames(key, namesArray))
          manualErrorKeysRef.current.delete(key)
      }

      // 3. Update errorsObject state
      setErrorsObject((prevErrorsObject) => {
        let newErrorsObject: FormattedErrors = formattedErrors

        if (namesArray) {
          newErrorsObject = {}

          ///////////////////////////////////////////////////////////////////////////
          //
          // Why should we refresh fields this run doesn't target? Some rules compare
          // fields, so editing one can change another's error. With password
          // and confirmPassword, changing password can create or resolve the
          // error shown under confirmPassword. Only previously validated fields
          // get new errors, so untouched fields stay quiet.
          //
          ///////////////////////////////////////////////////////////////////////////

          // Keep setErrors() errors on fields this run doesn't target.
          for (const [prevKey, message] of Object.entries(prevErrorsObject)) {
            if (
              !matchesNames(prevKey, namesArray) &&
              manualErrorKeysRef.current.has(prevKey)
            ) {
              newErrorsObject[prevKey] = message
            }
          }

          // Show schema errors for targeted fields and for any field validated before.
          for (const [key, message] of Object.entries(formattedErrors)) {
            const targeted = matchesNames(key, namesArray)
            if (!targeted && manualErrorKeysRef.current.has(key)) continue

            if (targeted || matchesNames(key, liveNames)) {
              newErrorsObject[key] = message
            }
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

  // One debounce timer per field. When it fires, the latest validate() runs.
  const {
    schedule: scheduleValidation,
    cancel: cancelValidation,
    cancelWhere: cancelValidationWhere,
    cancelAll: cancelAllValidation
  } = useKeyedDebounce((name: string, trigger: FormValidateTrigger) => {
    validate({ name, trigger })
  })

  /* ======================
       registerField()
  ====================== */
  // Passed into contextValue, then called within useFormField() within a useEffect.

  const registerField = useCallback(
    (name: string, fieldId: string) => {
      inputIdsRef.current.set(name, fieldId)

      // This becomes the cleanup function within the
      // useEffect where registerField is consumed.
      return () => {
        if (inputIdsRef.current.get(name) === fieldId) {
          inputIdsRef.current.delete(name)

          // Don't validate a field that has been removed.
          cancelValidation(name)

          // A removed field's validation result is no longer current,
          // so a remounted field doesn't start out with a green check.
          // Forget the validated value.
          setValidatedValues((previous) => {
            if (!(name in previous)) return previous
            const next = { ...previous }
            delete next[name]
            return next
          })

          // Also forget the field's error, so it remounts neutral.
          manualErrorKeysRef.current.delete(name)
          everValidatedFieldsRef.current.delete(name)
          setBlurredFields((previous) =>
            previous.filter((field) => field !== name)
          )
          //  A removed field is no longer touched either.
          setTouchedFields((previous) =>
            previous.filter((field) => field !== name)
          )
          setErrorsObject((previous) => {
            if (!(name in previous)) return previous
            const next = { ...previous }
            delete next[name]
            return next
          })
        }
      }
    },
    [cancelValidation]
  )

  /* ======================
        setErrors()
  ====================== */
  // Exposed to consumers through useForm(), but currently not consumed anywhere...
  // # Worth testing to see what it looks like...

  const setErrors = useCallback(
    (nextErrors: FormError[], name?: string | string[]) => {
      const names = toNames(name)

      // Cancel pending validations so they can't overwrite these errors.
      cancelValidationWhere((key) => matchesNames(key, names))

      // A cancelled run never replaces PENDING, which would leave the
      // field green whatever its value. Forget those results instead.
      setValidatedValues((previous) =>
        Object.fromEntries(
          Object.entries(previous).filter(
            ([key, value]) => value !== PENDING || !matchesNames(key, names)
          )
        )
      )

      // Record which errors were set manually.
      for (const key of Array.from(manualErrorKeysRef.current)) {
        if (matchesNames(key, names)) manualErrorKeysRef.current.delete(key)
      }

      for (const error of nextErrors) {
        if (matchesNames(error.name, names))
          manualErrorKeysRef.current.add(error.name)
      }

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
    [cancelValidationWhere]
  )

  /* ======================
        clearErrors()
  ====================== */
  // Exposed to consumers through useForm(), but currently not consumed anywhere...

  const clearErrors = useCallback(
    (name?: string | string[]) => {
      const names = toNames(name)

      // Cancel pending validations so a cleared error can't reappear,
      // and forget any matching manual errors.
      cancelValidationWhere((key) => matchesNames(key, names))
      for (const key of Array.from(manualErrorKeysRef.current)) {
        if (matchesNames(key, names)) manualErrorKeysRef.current.delete(key)
      }

      // Cleared fields are no longer live, so validating another field
      // won't bring their errors back.
      for (const key of Array.from(everValidatedFieldsRef.current)) {
        if (matchesNames(key, names)) everValidatedFieldsRef.current.delete(key)
      }

      // Cleared fields also lose their green check (i.e., success status).
      setValidatedValues((previous) =>
        Object.fromEntries(
          Object.entries(previous).filter(([key]) => !matchesNames(key, names))
        )
      )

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
    },
    [cancelValidationWhere]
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

      // An edit makes this field's server error replaceable.
      // This runs even when 'input' isn't in validateOn.
      if (event === 'input') {
        for (const key of Array.from(manualErrorKeysRef.current)) {
          if (matchesNames(key, [name])) manualErrorKeysRef.current.delete(key)
        }
      }

      // Changed: Without an edit, a server error stays.
      const hasServerError = Array.from(manualErrorKeysRef.current).some(
        (key) => matchesNames(key, [name])
      )

      if (
        !validateOn.includes(event) ||
        isSubmittingRef.current ||
        hasServerError
      ) {
        return
      }

      if (event === 'input') {
        // Keystrokes validate a field that has been blurred
        // or validated once (or when validation is eager).
        if (
          !eagerValidation &&
          !blurredFields.includes(name) &&
          !everValidatedFieldsRef.current.has(name)
        ) {
          return
        }

        // Keep the current check until the debounced run finishes,
        // so it doesn't flicker on every keystroke.
        setValidatedValues((previous) =>
          name in previous ? { ...previous, [name]: PENDING } : previous
        )

        scheduleValidation(name, validateOnInputDelay, 'input')
        return
      }

      // 'change' waits one tick. A control that calls onValueChange()
      // and notify('change') in the same handler hasn't re-rendered yet, so
      // validating now would read the old value.
      if (event === 'change') {
        scheduleValidation(name, 0, 'change')
        return
      }

      // Validating now, so drop this field's pending timer.
      cancelValidation(name)

      validate({ name, trigger: event })
    },
    [
      blurredFields,
      eagerValidation,
      scheduleValidation,
      cancelValidation,
      validateOnInputDelay,
      validate,
      validateOn
    ]
  )

  /* ======================
        handleSubmit()
  ====================== */

  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault()

    if (isSubmittingRef.current) {
      return
    }

    // Submit validates the whole form, so pending keystroke validations are redundant.
    cancelAllValidation()

    isSubmittingRef.current = true
    setIsSubmitting(true)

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
      isSubmittingRef.current = false
      setIsSubmitting(false)
    }
  }

  /* ======================
          submit()
  ====================== */
  // Exposed to consumers through useForm(), but currently not consumed anywhere...
  //
  // requestSubmit() is a built-in browser method on form elements that
  // submits the form as if the user had clicked a submit button.

  const submit = useCallback(() => {
    internalFormRef.current?.requestSubmit()
  }, [])

  /* ======================
          reset()
  ====================== */

  // It leaves `state` alone (owned by the parent), along with inputIdsRef (the
  // fields are still mounted) and `isSubmitting` (a pending submit is still running).
  //
  // editCountsRef is deliberately kept. handleSubmit() compares counts from before
  // and after onSubmit(), so restarting them could make an edit made after a
  // reset() look unchanged.

  const reset = useCallback(() => {
    // Cancel pending validations so errors can't reappear after the reset.
    cancelAllValidation()

    manualErrorKeysRef.current.clear()
    everValidatedFieldsRef.current.clear()

    setTouchedFields([])
    setBlurredFields([])
    setDirtyFields([])
    setValidatedValues({})
    setErrorsObject({})
  }, [cancelAllValidation])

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

      isDirty: dirtyFields.length > 0,
      dirtyFields,
      disabled,

      errors,
      formId,
      getErrors,
      isSubmitting,
      notify,

      registerField,
      setErrors,
      submit,
      touchedFields,
      validate,
      validatedFields
    }),
    [
      blurredFields,
      clearErrors,
      dirtyFields,
      disabled,

      errors,
      formId,
      getErrors,
      isSubmitting,
      notify,

      registerField,
      setErrors,
      submit,
      touchedFields,
      validate,
      validatedFields
    ]
  )

  /* ======================
          api
  ====================== */

  const api: FormAPI = {
    // Methods:
    setErrors,
    clearErrors,
    validate,
    submit,
    reset,

    ///////////////////////////////////////////////////////////////////////////
    //
    // Properties:
    //
    // Why not use isSubmitting state? Because it will be off by a render.
    // Why not use isSubmitting: submittingRef.current?
    // Because that also reads the ref too early.
    //
    // Exposing properties to the parent through the api is more complex because
    // of the risk of data being stale (i.e., off by a render). If you do it,
    // you have to use refs and ref getters.
    //
    // The easier alternative in many cases is passing the data back out through
    // a render prop, i.e., children({ ... }). If you only need the data to show
    // different JSX in the UI, then this is a much more reliable approach.
    //
    ///////////////////////////////////////////////////////////////////////////
    getIsSubmitting: () => isSubmittingRef.current
  }

  /* ======================
      useLayoutEffect()
  ====================== */
  // useLayoutEffect runs before any useEffect from the same render,
  // so a child's useEffect that calls validate() sees the new values.

  useLayoutEffect(() => {
    stateRef.current = state
  }, [state])

  /* ======================
          return
  ====================== */

  return (
    <FormContext.Provider value={contextValue}>
      <form
        {...formProps}
        aria-busy={isSubmitting || undefined}
        id={formId}
        ref={(node) => {
          if (node) {
            ///////////////////////////////////////////////////////////////////////////
            //
            // Exposing an API:
            //
            // Base UI uses an actionsRef prop instead of so-called 'expando properties'
            // on the node itself: https://base-ui.com/react/components/form#api-reference
            //
            // Nuxt UI seems to expose various methods and properties directly on the ref,
            // without grouping them in an api: https://ui.nuxt.com/docs/components/form#expose
            //
            // See the types file for FormAPI and FormElement.
            //
            ///////////////////////////////////////////////////////////////////////////

            node.api = api
          }

          if (ref && 'current' in ref) {
            ref.current = node
          } else if (typeof ref === 'function') {
            ref?.(node)
          }
          internalFormRef.current = node
        }}
        // Native constraint validation would block the submit event before Zod ever runs.
        noValidate
        onSubmit={handleSubmit}
      >
        {typeof children === 'function'
          ? children({
              errors: errorsObject,
              isErrors: Object.keys(errors).length > 0,
              isDirty: dirtyFields.length > 0,
              isSubmitting
            })
          : children}
      </form>
    </FormContext.Provider>
  )
}
