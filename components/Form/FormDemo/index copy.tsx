'use client'

import { useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { z } from 'zod'

import { Form } from '../'
import { Input } from '../../Input'
import { TracePanel, type TraceEntry } from './TracePanel'

import type { FormSubmitEvent, FormValidateEvent } from '../'

/* ======================
          Zod
====================== */

const userSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required'),
  lastName: z.string().trim().min(1, 'Last name is required')
})

type UserInput = z.input<typeof userSchema>
type User = z.output<typeof userSchema>

const initialValues: UserInput = { firstName: '', lastName: '' }

/* ========================================================================

======================================================================== */

export function FormDemo() {
  /* ======================
        state & refs
  ====================== */

  const [state, setState] = useState<UserInput>(initialValues)
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState<User | null>(null)
  const [trace, setTrace] = useState<TraceEntry[]>([])

  const nextTraceId = useRef(0)

  /* ======================
        updateField()
  ====================== */

  function updateField(field: keyof UserInput, value: string) {
    setSubmitted(null)
    setState((current) => ({ ...current, [field]: value }))
  }

  /* ======================
        handleSubmit()
  ====================== */

  async function handleSubmit({ data }: FormSubmitEvent<User>) {
    if (isSubmitting) return
    setIsSubmitting(true)

    try {
      // Stand-in for a network request so the loading state is visible.
      await new Promise((resolve) => setTimeout(resolve, 600))
      setSubmitted(data)
      setHasAttemptedSubmit(false)
    } finally {
      setIsSubmitting(false)
    }
  }

  /* ======================
          return
  ====================== */

  return (
    <Form
      className='flex flex-wrap gap-6'
      disabled={isSubmitting}
      eagerValidation={hasAttemptedSubmit}
      // # When does this happen?
      onError={(value) => {
        console.log('onError value:', value)
        // Mirrors `:eager-validation="hasAttemptedSubmit"` from the Nuxt version:
        // after the first failed submit, keystrokes validate even without a blur.
        setHasAttemptedSubmit(true)
      }}
      onSubmit={handleSubmit}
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
        // console.log('event:', event)
        nextTraceId.current += 1
        const entry: TraceEntry = {
          ...event,
          id: nextTraceId.current,
          at: Date.now()
        }
        setTrace((entries) => [entry, ...entries].slice(0, 12))
      }}
      schema={userSchema}
      state={state}
      // # Test this.
      // validateOn={['focus']}
    >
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

          <Input
            id='lastName-id'
            name='lastName'
            label='Last name'
            placeholder='Lovelace'
            autoComplete='family-name'
            value={state.lastName}
            onValueChange={(value) => updateField('lastName', value)}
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
          fields={['firstName', 'lastName']}
          trace={trace}
          submitted={submitted}
        />
      </div>
    </Form>
  )
}
