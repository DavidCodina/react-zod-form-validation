'use client'

import { useRef, useState, useEffect } from 'react'
import { LoaderCircle } from 'lucide-react'
import { z } from 'zod'

import { Form } from '../'
import { Input } from '../../Input'
import { TracePanel, type TraceEntry } from './TracePanel'

import type {
  // FormSubmitEvent,
  // FormAPI,
  FormElement,
  FormValidateEvent
} from '../'

/* ======================
          Zod
====================== */

// !  const userSchema = z.object({
// !   firstName: z.string().trim().min(1, 'First name is required'),
// !   lastName: z.string().trim().min(1, 'Last name is required')
// ! })

// ✅ Changed: added password, confirmPassword and the cross-field refine.
// const userSchema = z
//   .object({
//     firstName: z.string().trim().min(1, 'First name is required'),
//     lastName: z.string().trim().min(1, 'Last name is required'),
//     password: z.string().min(5, 'Password must be at least 5 characters'),
//     confirmPassword: z.string().min(1, 'Confirm your password')
//   })
//   .refine(
//     // An empty confirmPassword is left to min(1), so it gets only one message.
//     (data) => !data.confirmPassword || data.password === data.confirmPassword,
//     {
//       message: "Passwords don't match",
//       path: ['confirmPassword'],
//       // Run even when other fields fail, so <Form>
//       // doesn't mistake a skipped rule for a passing one.
//       when: () => true
//     }
//   )

// type UserInput = z.input<typeof userSchema>
// type User = z.output<typeof userSchema>

// // ✅ Changed: initial values for the new fields.
// const initialValues: UserInput = {
//   firstName: '',
//   lastName: '',
//   password: '',
//   confirmPassword: ''
// }

// type User = z.output<typeof userSchema>

type UserSchemaInput = {
  firstName: string
  lastName: string
  password: string
  confirmPassword: string
}

const initialValues: UserSchemaInput = {
  firstName: '',
  lastName: '',
  password: '',
  confirmPassword: ''
}

/* ========================================================================

======================================================================== */

export function FormDemo() {
  /* ======================
        state & refs
  ====================== */

  // const formRef = useRef< (HTMLFormElement & { api: FormAPI }) | null>(null)
  const formRef = useRef<FormElement | null>(null)

  const [state, setState] = useState<UserSchemaInput>(initialValues)
  // ! const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false)
  // ! const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState<UserSchemaInput | null>(null)
  const [trace, setTrace] = useState<TraceEntry[]>([])

  const nextTraceId = useRef(0)

  const [showLastName, setShowLastName] = useState(true)

  /* ======================
          Zod
  ====================== */

  const UserSchema = z.object({
    firstName: z.string().trim().min(1, 'First name is required'),
    lastName: z.string().trim().min(1, 'Last name is required'),
    password: z.string().min(5, 'Password must be at least 5 characters'),
    confirmPassword: z
      .string()
      .min(1, 'Confirm your password')
      .refine(
        (value) => {
          return value === state.password
        },
        {
          error: 'The passwords must match',
          when: () => true
        }
      )
  })

  // .refine(
  //   // An empty confirmPassword is left to min(1), so it gets only one message.
  //   (data) => !data.confirmPassword || data.password === data.confirmPassword,
  //   {
  //     message: "Passwords don't match",
  //     path: ['confirmPassword'],
  //     // Run even when other fields fail, so <Form>
  //     // doesn't mistake a skipped rule for a passing one.
  //     when: () => true
  //   }
  // )

  /* ======================
        updateField()
  ====================== */

  function updateField(field: keyof UserSchemaInput, value: string) {
    setSubmitted(null)
    setState((current) => ({ ...current, [field]: value }))
  }

  /* ======================
        useEffect()
  ====================== */
  // Test to see if formRef.current.api exists.

  useEffect(() => {
    if (formRef.current) {
      // const form = formRef.current
      // const api = form.api
      // console.log(api)
    } else {
      console.log('Could not find the Form API!')
    }
  }, [])

  /* ======================
        renderControls()
  ====================== */

  const renderControls = () => {
    const buttonClasses = `min-w-30 px-2 py-1 rounded-md bg-primary text-white text-sm font-medium cursor-pointer shadow`

    return (
      <div className='flex  mb-6 justify-center items-center gap-2 flex-wrap'>
        <button
          className={buttonClasses}
          onClick={() => {
            const form = formRef.current
            if (!form || !form.api) return

            // const errors = form.api.errors

            // # This is a little clunky, but it works for now.
            form.api.setErrors(
              [
                // ...Object.entries(errors).map(([name, message]) => ({
                //   name,
                //   message
                // })),
                {
                  name: 'firstName',
                  message: 'That name sucks!'
                }
              ],
              // If you don't specify which errors you're setting, it will wipe all the other errors.
              'firstName'
            )
          }}
        >
          Set firstName Error
        </button>

        <button
          className={buttonClasses}
          onClick={() => {
            const form = formRef.current
            if (!form || !form.api) return

            form.api.clearErrors('firstName')
          }}
        >
          Clear First Name Error
        </button>

        <button
          className={buttonClasses}
          onClick={() => {
            const form = formRef.current
            if (!form || !form.api) return
            form.api.clearErrors()
          }}
        >
          Clear All Errors
        </button>

        <button
          className={buttonClasses}
          onClick={() => {
            const form = formRef.current
            if (!form || !form.api) return
            form.api.validate()
          }}
        >
          Validate
        </button>

        <button
          className={buttonClasses}
          onClick={() => {
            const form = formRef.current
            if (!form || !form.api) return
            form.api.submit()
          }}
        >
          Submit
        </button>

        <button
          className={buttonClasses}
          onClick={() => {
            const form = formRef.current
            if (!form || !form.api) return

            form.api.reset()

            setTimeout(() => {
              setState(initialValues)
            }, 1000)
          }}
        >
          Reset
        </button>

        <button
          className={buttonClasses}
          type='button'
          onClick={() => {
            setShowLastName((show) => !show)
            if (showLastName) {
              updateField('lastName', '')
            }
          }}
        >
          Toggle lastName
        </button>

        <button
          className={buttonClasses}
          type='button'
          onClick={() => {
            updateField('firstName', 'Fred')
          }}
        >
          Update firstName
        </button>
      </div>
    )
  }

  /* ======================
        renderForm()
  ====================== */

  const renderForm = () => {
    return (
      <Form
        ref={formRef}
        className='flex flex-wrap gap-6'
        disabled={formRef.current?.api.getIsSubmitting()}
        // ` eagerValidation={hasAttemptedSubmit}
        // When does this happen?
        onError={(formErrorEvent) => {
          console.log('onError formErrorEvent:', formErrorEvent)
        }}
        // This ONLY runs if validation passes.
        onSubmit={async (formSubmitEvent) => {
          const { data, event: _event } = formSubmitEvent

          ///////////////////////////////////////////////////////////////////////////
          //
          // This isn't actually necessary because Form already does this internally.
          //
          //   if (formRef.current?.api.getIsSubmitting()) {
          //     console.log('The form is currently submitting...')
          //     return
          //   }
          //
          ///////////////////////////////////////////////////////////////////////////

          try {
            // Stand-in for a network request so the loading state is visible.
            await new Promise((resolve) => setTimeout(resolve, 1000 * 5))
            setSubmitted(data)

            setState(initialValues)
            formRef.current?.api.clearErrors()
          } finally {
          }
        }}
        ///////////////////////////////////////////////////////////////////////////
        //
        // This fires every time a validation attempt is made.
        // For example, when the form validates on blur, we'll get:
        //
        //   {
        //     trigger: 'blur',
        //     name: 'firstName',
        //     errors: [{ id: "form-_R_aindlb_-firstName", message: "First name is required", name: "firstName" }]
        //     valid: false
        //   }
        //
        // For blur and change events, errors will point to a single form field and
        // the `valid` property will be relative to the single field.
        //
        // However, for submit events `valid` will be relative to the form and name will be null.
        // because the errors can point to many fields.
        // # This needs refining
        //
        ///////////////////////////////////////////////////////////////////////////

        // Todo: just log the event to see what it gives us
        // # onValidate={(event: FormValidateEvent) => { console.log(event) }
        onValidate={(event: FormValidateEvent) => {
          nextTraceId.current += 1
          const entry: TraceEntry = {
            ...event,
            id: nextTraceId.current,
            at: Date.now()
          }
          setTrace((entries) => [entry, ...entries].slice(0, 12))
        }}
        schema={UserSchema}
        state={state}
        // validateOn={['blur']}
        // ` validateOn={[]} // i.e., just on submit.
      >
        {({ errors: _errors, isSubmitting }) => {
          return (
            <>
              <div className='flex-1 min-w-80'>
                <section
                  aria-labelledby='demo-form-title'
                  className='rounded-2xl border bg-card text-card-foreground shadow-sm shadow-primary/5 p-6 space-y-6'
                >
                  <Input
                    id='firstName-id'
                    name='firstName'
                    label='First name'
                    placeholder='Ada'
                    autoComplete='given-name'
                    value={state.firstName}
                    onValueChange={(value) => updateField('firstName', value)}
                  />

                  {showLastName && (
                    <Input
                      id='lastName-id'
                      name='lastName'
                      label='Last name'
                      placeholder='Lovelace'
                      autoComplete='family-name'
                      value={state.lastName}
                      onValueChange={(value) => updateField('lastName', value)}
                    />
                  )}

                  <Input
                    id='password-id'
                    name='password'
                    // type='password'
                    label='Password'
                    autoComplete='new-password'
                    value={state.password}
                    onValueChange={(value) => updateField('password', value)}
                  />

                  <Input
                    id='confirmPassword-id'
                    name='confirmPassword'
                    // type='password'
                    label='Confirm password'
                    autoComplete='new-password'
                    value={state.confirmPassword}
                    onValueChange={(value) =>
                      updateField('confirmPassword', value)
                    }
                  />

                  <button
                    type='submit'
                    disabled={isSubmitting}
                    className='flex uppercase w-full h-10 items-center justify-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-70'
                  >
                    {isSubmitting ? (
                      <LoaderCircle
                        aria-hidden='true'
                        className='size-4 animate-spin'
                      />
                    ) : null}
                    {isSubmitting ? 'Submitting…' : 'Submit'}
                  </button>
                </section>
              </div>

              <div className='flex-2 min-w-80'>
                {/* This must be inside Form because internally it uses  useForm(). */}
                <TracePanel
                  fields={[
                    'firstName',
                    'lastName',
                    'password',
                    'confirmPassword'
                  ]}
                  trace={trace}
                  submitted={submitted}
                />
              </div>
            </>
          )
        }}
      </Form>
    )
  }

  /* ======================
          return
  ====================== */

  return (
    <>
      {renderControls()}
      {renderForm()}
    </>
  )
}
