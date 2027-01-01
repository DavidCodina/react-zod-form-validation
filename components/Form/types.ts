import type { z } from 'zod'

export type ValidateOptions = {
  name?: string | string[]
  trigger?: FormValidateTrigger // 'input' | 'blur' | 'change' | 'focus' | 'submit' | 'manual'
}

export type FormattedErrors = Record<string, string>

/** Events an input emits to the form. Mirrors Nuxt UI's `FormInputEvents`. */
export type FormInputEvent = 'input' | 'blur' | 'change' | 'focus'

export type FormValidateTrigger = FormInputEvent | 'submit' | 'manual'

/** Same shape as Nuxt UI's `FormError` (`name` is the dotted path into the schema). */
export interface FormError {
  name: string
  message: string
}

export type FormErrorWithId = {
  /** DOM id of the registered input, when one exists for that name. */
  id?: string
  name: string
  message: string
}

export interface FormSubmitEvent<Output> {
  /** Zod's parsed output — transforms like `trim()` are already applied. */
  data: Output
  event: React.SubmitEvent<HTMLFormElement>
}

export interface FormErrorEvent {
  errors: FormErrorWithId[]
  event: React.SubmitEvent<HTMLFormElement>
}

/** Emitted on every schema run (blur, input, change, submit or manual `validate()`). */
export type FormValidateEvent = {
  trigger: FormValidateTrigger
  /** The validated target, or `null` when the whole form was validated. */
  name: string | string[] | null
  /** Errors for the validated target only. */
  errors: FormErrorWithId[]
  valid: boolean
}

export interface ValidateResult<Output = unknown> {
  valid: boolean
  errors: FormErrorWithId[]
  /** Parsed Zod output; present whenever the whole state parsed successfully. */
  data: Output | null
}

type FormStateValue<T> = T extends object
  ? { [K in keyof T]?: FormStateValue<T[K]> } | null | undefined
  : T | null | undefined

/**
 * Loose state shape, like Nuxt UI's `FormState`: any field may be missing or empty
 * because the state holds the values before validation has run.
 */
export type FormState<S extends z.ZodType> = NonNullable<
  FormStateValue<z.input<S>>
>

/* ======================
  FormAPI & FormElement
====================== */

export type FormAPI = {
  // Methods
  setErrors: (nextErrors: FormError[], name?: string | string[]) => void
  clearErrors: (name?: string | string[] | undefined) => void
  validate: (options?: ValidateOptions) => ValidateResult
  submit: () => void
  reset: () => void

  // Properties
  getIsSubmitting: () => boolean
  // isErrors: boolean
  // errors: FormattedErrors
  // isDirty: boolean
}

export type FormElement = HTMLFormElement & {
  api: FormAPI
}
