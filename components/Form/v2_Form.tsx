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

/* ======================
        Hooks
====================== */
// ✅ Changed: the per-field timer logic now lives in this hook. It always calls
// the LATEST callback, so a pending timer can't validate against an old schema
// or call an old onValidate.

/** Debounces a callback separately for each key. Pending timers are cancelled on unmount. */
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
// Todo:
//
// # Review: useFormField()
//
// # Review: cancelInputValidation()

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
///////////////////////////////////////////////////////////////////////////

///////////////////////////////////////////////////////////////////////////
//
// Todo: Test with a password/confirmPassword implementation.
//
// The code does what it was designed to do, but the design assumes that a missing error means the rule passed.
// Your schema has to make that true, so treat it as a requirement of Form and document it.
//
// HOW FIELD-LEVEL VALIDATION WORKS
// Every run checks the WHOLE state against the schema. When a run targets a
// field (e.g. the user blurs `password`):
//   - The targeted field's errors can be added, updated or removed.
//   - Other fields' errors can be updated or removed, but never added. This
//     avoids showing errors on fields the user isn't working on.
//   - Errors set with setErrors() on other fields are left alone.
// Submit targets the whole form and replaces all errors.
//
// PASSWORD / CONFIRMPASSWORD
// The mismatch rule compares two fields, so it goes on the object, and `path`
// says which field displays the error:
//
//   const schema = z
//     .object({
//       password: z.string().min(8, 'At least 8 characters'),
//       confirmPassword: z.string().min(1, 'Confirm your password')
//     })
//     .refine((data) => data.password === data.confirmPassword, {
//       message: "Passwords don't match",
//       path: ['confirmPassword'],
//       when: () => true // REQUIRED, see "The flaw" below (Zod 4)
//     })
//
// Expected behavior:
//   1. Blur confirmPassword with a mismatch: the error appears under it.
//   2. Fix it by editing password: the error clears when password is validated.
//   3. Change password so they no longer match: no NEW error appears under
//      confirmPassword until it is validated again or the form is submitted.
//   4. Submit with a mismatch: always blocked.
//
// THE FLAW (why `when` is needed)
// By default, Zod skips an object-level refine if certain other checks have
// already failed, such as a missing value, a wrong type, or a z.literal() or
// z.enum() mismatch (e.g. an unchecked z.literal(true) terms box). The result
// then has no "Passwords don't match" error even though they don't match.
// validate() can't tell "passed" from "never ran", so validating another field
// would wrongly remove the message. Submit is still blocked.
//
// `when: () => true` makes the rule run every time. Because it can then receive
// missing or invalid values, a refine must not throw on them. A plain ===
// comparison is safe.
//
// This applies to EVERY object-level refine used with <Form>, not just passwords.
//
/////////////////////////
//
// And this is how someone would use it:
//
// const [state, setState] = useState({ password: '', confirmPassword: '' })
//
// <Form schema={schema} state={state} onSubmit={({ data }) => console.log(data)}>
//   <Input
//     name='password'
//     type='password'
//     label='Password'
//     value={state.password}
//     onValueChange={(password) => setState((s) => ({ ...s, password }))}
//   />
//   <Input
//     name='confirmPassword'
//     type='password'
//     label='Confirm password'
//     value={state.confirmPassword}
//     onValueChange={(confirmPassword) =>
//       setState((s) => ({ ...s, confirmPassword }))
//     }
//   />
//   <button type='submit'>Create account</button>
// </Form>
//
//
// Each name must match both the schema key and the property in state.
// The behaviors in the comment are what I expect from reading the code,
// so keep the Todo until you've tried them. To test the flaw specifically,
// add the z.literal(true) terms field, get the mismatch showing, then blur
// password without fixing it, with and without when.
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
  validateOn = DEFAULT_VALIDATION_TRIGGER_EVENTS,
  eagerValidation = false,
  validateOnInputDelay = 300,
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

  // ✅ Changed: remembers which errors were added through setErrors()
  // (e.g. from a server), so validating a different field doesn't throw them away.
  const manualErrorKeysRef = useRef(new Set<string>())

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
  // keeping them out of the dependency arrays of validate() and notify().
  //
  // The whole goal of keeping contextValue stable is to prevent unnecessary child
  // renders (e.g., input fields, etc.). However, if schema, onValidate or validateOn
  // props do change, then that automatically causes <Form> iteself to rerender and the
  // entire subtree will re-render with it. Essentially that means those refs would make
  // no difference at all
  //
  // ✅ Changed: added note. Re-renders aren't the only concern: a timer that is
  // already pending would keep the old schema and onValidate. useKeyedDebounce
  // handles that by keeping the latest callback in a ref.
  //
  ///////////////////////////////////////////////////////////////////////////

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
  //    replaced with this run's results.
  //    ✅ Changed: other fields' errors are cleared if they're now resolved (or
  //    get the latest message), but no new ones are added. Errors from
  //    setErrors() are left as they were.
  //
  //  - Without `name` (e.g. on submit): all errors are replaced.
  //
  // The returned `valid` and `errors` cover only the targeted fields, while
  // `data` is non-null only if the entire schema passes.
  //
  // Called within:
  //
  //   ✅ Changed: the debounced paths now go through useKeyedDebounce.
  //   useKeyedDebounce          : validate({ name, trigger })  ('input' and 'change')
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

      console.log('formattedZodErrors:', formattedErrors)

      // 3. Update errorsObject state
      setErrorsObject((prevErrorsObject) => {
        let newErrorsObject: FormattedErrors = formattedErrors

        if (namesArray) {
          newErrorsObject = {}

          ///////////////////////////////////////////////////////////////////////////
          //
          // This was the old way:
          //
          //   for (const [prevKey, message] of Object.entries(prevErrorsObject)) {
          //     if (!matchesNames(prevKey, namesArray)) {
          //       newErrorsObject[prevKey] = message
          //     }
          //   }
          //
          // However, it's problematic. Let's say we have an error of
          // "The passwords must match." on the confirmPasswordField:
          //
          //   password: '12345' and confirmPassword: '123456'
          //
          // If we then change password to '123456', nothing updates on the
          // confirmPassword field.
          //
          ///////////////////////////////////////////////////////////////////////////

          // ✅ Changed: fixes stale cross-field errors (e.g. confirmPassword).
          // For each previous error on a field NOT being validated: keep it if it
          // came from setErrors(). Otherwise keep it only if the schema still
          // reports it, using the latest message.
          for (const [prevKey, message] of Object.entries(prevErrorsObject)) {
            if (matchesNames(prevKey, namesArray)) continue

            if (manualErrorKeysRef.current.has(prevKey)) {
              newErrorsObject[prevKey] = message
            } else if (prevKey in formattedErrors) {
              newErrorsObject[prevKey] = formattedErrors[prevKey]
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

  // ✅ Changed: one per-field debouncer replaces the three functions above.
  // Each field has its own timer, and scheduling again restarts it. When a timer
  // fires, the latest validate() runs and reads the latest state from stateRef.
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
          // ✅ Changed: a removed field's pending validation is cancelled.
          cancelValidation(name)
        }
      }
    },
    [cancelValidation]
  )

  /* ======================
        setErrors()
  ====================== */
  // Passed into contextValue, but then never consumed anywhere...
  // # Worth testing to see what it looks like...

  const setErrors = useCallback(
    (nextErrors: FormError[], name?: string | string[]) => {
      const names = toNames(name)

      // ✅ Changed: cancel pending validations so they can't overwrite these errors.
      cancelValidationWhere((key) => matchesNames(key, names))

      // ✅ Changed: record which errors were set manually.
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
  // Passed into contextValue, but then never consumed anywhere...
  // # Worth testing to see what it looks like...
  // # This is probably something we want to expose through an apiRef.
  // # Alternatively, we may want something like a resetForm() function.
  // # that completely wipes touchedFields, blurredFields, dirtyFields, errorsObject, etc.

  const clearErrors = useCallback(
    (name?: string | string[]) => {
      const names = toNames(name)

      // ✅ Changed: cancel pending validations so a cleared error can't reappear,
      // and forget any matching manual errors.
      cancelValidationWhere((key) => matchesNames(key, names))
      for (const key of Array.from(manualErrorKeysRef.current)) {
        if (matchesNames(key, names)) manualErrorKeysRef.current.delete(key)
      }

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

        // ✅ Changed: uses the debouncer.
        scheduleValidation(name, validateOnInputDelay, 'input')
        return
      }

      // ✅ Changed: 'change' waits one tick. A control that calls onValueChange()
      // and notify('change') in the same handler hasn't re-rendered yet, so
      // validating now would read the old value.
      if (event === 'change') {
        scheduleValidation(name, 0, 'change')
        return
      }

      // ✅ Changed: only the function name. This still clears just this field's
      // pending timer. Other fields' timers keep running.
      cancelValidation(name)

      validate({ name, trigger: event })
    },
    [
      blurredFields,
      eagerValidation,
      // ✅ Changed: dependencies for the debouncer.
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

    if (submittingRef.current) {
      return
    }

    // Submit validates the whole form, so pending keystroke validations are redundant.
    // ✅ Changed: uses the debouncer.
    cancelAllValidation()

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
