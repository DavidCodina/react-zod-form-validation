'use client'

import { createContext, useContext, useEffect, useId, useMemo } from 'react'
import type {
  FormError,
  FormErrorWithId,
  FormInputEvent,
  ValidateResult
} from './types'

export type FormContextValue = {
  blurredFields: ReadonlySet<string>
  clearErrors: (name?: string | string[]) => void
  dirty: boolean
  dirtyFields: ReadonlySet<string>
  disabled: boolean

  errors: FormErrorWithId[]
  formId: string
  getErrors: (name?: string | string[]) => FormErrorWithId[]
  loading: boolean
  notify: (event: FormInputEvent, name: string) => void

  registerField: (name: string, id: string) => () => void
  setErrors: (errors: FormError[], name?: string | string[]) => void
  submit: () => void
  touchedFields: ReadonlySet<string>
  validate: (options?: { name?: string | string[] }) => ValidateResult
}

/* ========================================================================

======================================================================== */

export const FormContext = createContext<FormContextValue | null>(null)

/* ========================================================================

======================================================================== */

type FormProviderProps = FormContextValue & {
  children: React.ReactNode
}

export const FormProvider = ({
  blurredFields,
  children,
  clearErrors,
  dirty,
  dirtyFields,
  disabled,
  errors,
  formId,
  getErrors,
  loading,
  notify,
  registerField,
  setErrors,
  submit,
  touchedFields,
  validate
}: FormProviderProps) => {
  /* ======================
        contextValue
  ====================== */

  const contextValue = useMemo<FormContextValue>(
    () => ({
      blurredFields,
      clearErrors,
      dirty,
      dirtyFields,
      disabled,

      errors,
      formId,
      getErrors,
      loading,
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
      dirty,
      dirtyFields,
      disabled,

      errors,
      formId,
      getErrors,
      loading,
      notify,

      registerField,
      setErrors,
      submit,
      touchedFields,
      validate
    ]
  )

  /* ======================
          return
  ====================== */

  return (
    <FormContext.Provider value={contextValue}>{children}</FormContext.Provider>
  )
}

/* ========================================================================

======================================================================== */

export function useForm(): FormContextValue {
  const form = useContext(FormContext)

  if (!form) {
    throw new Error(
      'useForm() must be used inside <Form>. Wrap your component in <Form> first.'
    )
  }

  return form
}

export interface FormFieldApi {
  /** DOM id shared by the label, the input and its error message. */
  id: string
  /** Error message for this field's `name`, if any. */
  error: string | undefined
  errorId: string | undefined
  disabled: boolean
  /** True once the field has been blurred at least once. */
  blurred: boolean
  /** Tell the form that this field did something (`input`, `change`, `blur`, `focus`). */
  emit: (event: FormInputEvent) => void
}

const toDomId = (value: string) => value.replace(/[^a-zA-Z0-9_-]+/g, '-')

/* ========================================================================

======================================================================== */
/**
 * Wires an input to its surrounding `<Form>` — the React translation of Nuxt UI's
 * `useFormField()`: it resolves the field's id, error message, aria wiring and
 * `emitFormInput` / `emitFormChange` / `emitFormBlur` calls. Works outside a
 * `<Form>` too (the field simply never validates).
 */

export function useFormField(name: string, idProp?: string): FormFieldApi {
  const formContext = useContext(FormContext)
  const reactId = useId()
  const id =
    idProp ??
    (formContext
      ? `${formContext.formId}-${toDomId(name)}`
      : `field-${toDomId(reactId)}`)
  const registerField = formContext?.registerField

  // Lets the form attach DOM ids to errors (e.g. `onError` and `useForm().errors`).
  useEffect(() => {
    if (!registerField) return
    return registerField(name, id)
  }, [registerField, name, id])

  const error = formContext?.errors.find((item) => item.name === name)?.message

  return {
    id,
    error,
    errorId: error ? `${id}-error` : undefined,
    disabled: formContext?.disabled ?? false,
    blurred: formContext?.blurredFields.has(name) ?? false,

    //  event is of type FormInputEvent = "input" | "blur" | "change" | "focus"
    // emit receives an event like 'blur' and the name attribute.
    emit(event) {
      formContext?.notify(event, name)
    }
  }
}
