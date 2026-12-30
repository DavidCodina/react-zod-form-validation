'use client'

import { createContext, useContext, useEffect, useId, useMemo } from 'react'
import type {
  FormError,
  FormErrorWithId,
  FormInputEvent,
  ValidateResult
} from './types'

type Notify = (event: FormInputEvent, name: string) => void

export type FormContextValue = {
  blurredFields: string[]
  clearErrors: (name?: string | string[]) => void
  dirty: boolean
  dirtyFields: string[]
  disabled: boolean

  errors: FormErrorWithId[]
  formId: string
  getErrors: (name?: string | string[]) => FormErrorWithId[]
  submitting: boolean
  notify: Notify

  registerField: (name: string, id: string) => () => void
  setErrors: (errors: FormError[], name?: string | string[]) => void
  submit: () => void
  touchedFields: string[]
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
  submitting,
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
  // A stable contextValue is generally a good practice. However, the FormProvider's children
  // (e.g., Inputs, etc.) are already going to re-render when we type in the field, so the actual
  // gain is likely small.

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
      dirty,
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

/* ========================================================================

======================================================================== */

type UseFormFieldInput = {
  name: string
  id?: string
}

type UseFormFieldReturn = {
  /** DOM id shared by the label, the input and its error message. */
  id: string
  /** Error message for this field's `name`, if any. */
  error: string | undefined
  errorId: string | undefined
  disabled: boolean
  /** True once the field has been blurred at least once. */
  blurred: boolean
  /** Tell the form that this field did something (`input`, `change`, `blur`, `focus`). */
  notify?: Notify
  submitting: boolean
}

const toDomId = (value: string) => value.replace(/[^a-zA-Z0-9_-]+/g, '-')

export function useFormField({
  name,
  id: fieldId
}: UseFormFieldInput): UseFormFieldReturn {
  const formContext = useContext(FormContext)
  const registerField = formContext?.registerField
  const error = formContext?.errors.find((item) => item.name === name)?.message

  const reactId = useId()

  const id =
    fieldId ??
    (formContext
      ? `${formContext.formId}-${toDomId(name)}`
      : `field-${toDomId(reactId)}`)

  /* ======================
        useEffect()
  ====================== */
  // Lets the form attach DOM ids to errors (e.g. `onError` and `useForm().errors`).

  useEffect(() => {
    if (!registerField) return

    return registerField(name, id)
  }, [registerField, name, id])

  /* ======================
          return
  ====================== */

  return {
    id,
    error,
    errorId: error ? `${id}-error` : undefined,
    disabled: formContext?.disabled ?? false,
    submitting: formContext?.submitting ?? false,
    blurred: formContext?.blurredFields.includes(name) ?? false,
    notify: formContext?.notify
  }
}
