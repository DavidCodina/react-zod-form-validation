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
  isDirty: boolean
  dirtyFields: string[]
  disabled: boolean

  errors: FormErrorWithId[]
  formId: string
  getErrors: (name?: string | string[]) => FormErrorWithId[]
  isSubmitting: boolean
  notify: Notify

  registerField: (name: string, id: string) => () => void
  setErrors: (errors: FormError[], name?: string | string[]) => void
  submit: () => void
  touchedFields: string[]
  validate: (options?: { name?: string | string[] }) => ValidateResult
  // * New................................................
  validatedFields: string[]
}

/* ========================================================================

======================================================================== */

export const FormContext = createContext<FormContextValue | null>(null)

/* ======================
      useForm()
====================== */

export function useForm(): FormContextValue {
  const form = useContext(FormContext)

  if (!form) {
    throw new Error(
      'useForm() must be used inside <Form>. Wrap your component in <Form> first.'
    )
  }

  return form
}

/* ======================
      useFormField()
====================== */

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
  // * New................................................
  // ✅ Changed: Added validated.
  /** True if validation has run and no unvalidated edit has happened since. */
  validated: boolean
  /** Tell the form that this field did something (`input`, `change`, `blur`, `focus`). */
  notify?: Notify
  isSubmitting: boolean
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
    isSubmitting: formContext?.isSubmitting ?? false,
    blurred: formContext?.blurredFields.includes(name) ?? false,
    // * New................................................
    // ✅ Changed: Return validated. Outside a <Form> it's false.
    validated: formContext?.validatedFields.includes(name) ?? false,
    notify: formContext?.notify
  }
}
