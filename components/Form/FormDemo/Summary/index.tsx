import { CodeSample } from './CodeSample'

/* ======================

====================== */

const triggers = [
  {
    chip: 'blur',
    note: 'validateOn includes blur',
    title: 'Leaving a field validates that field.',
    body: 'The input emits blur. The form adds the name to blurredFields, runs schema.safeParse(state) once, and swaps in only the errors whose path matches that name — so fields you have not touched yet never flash red.'
  },
  {
    chip: 'input',
    note: 'after blur · debounced 300 ms',
    title: 'Once blurred, typing keeps it honest.',
    body: "React's onChange is Vue's input event, so every keystroke emits input. The form ignores it until the field has been blurred once, then waits for 300 ms of quiet (validateOnInputDelay) and revalidates just that name. Flip eagerValidation on — the demo does after a failed submit — and it also runs for fields that were never blurred."
  },
  {
    chip: 'submit',
    note: 'always runs',
    title: 'Submitting validates everything.',
    body: 'Pending debounces are cancelled, the whole state is parsed and every field error is replaced. Failures call onError({ errors }) — the demo sets hasAttemptedSubmit there. Success calls onSubmit({ data }) with the parsed output, so trim() has already been applied.'
  }
]

/* ======================

====================== */

const mapping = [
  { nuxt: '<UForm :schema :state>', react: '<Form schema state>' },
  {
    nuxt: '<UFormField name label>',
    react: '<Input name label>',
    note: 'label, error message and aria wiring live in the ported Input'
  },
  {
    nuxt: 'useFormField()',
    react: 'useFormField(name)',
    note: 'supplied by the form context: id, error, blurred, emit()'
  },
  { nuxt: '@submit="onSubmit"', react: 'onSubmit={({ data }) => …}' },
  { nuxt: '@error="onError"', react: 'onError={({ errors }) => …}' },
  {
    nuxt: 'template ref API',
    react: 'useForm()',
    note: 'errors, loading, dirty, blurredFields, touchedFields, validate, submit, setErrors, clearErrors'
  },
  { nuxt: 'validateOn · validateOnInputDelay', react: 'same props' },
  { nuxt: ':eager-validation', react: 'eagerValidation on <Form>' }
]

const inlineCode =
  'rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[0.85em] text-foreground'

type SummaryProps = {
  show?: boolean
}

/* ========================================================================

======================================================================== */

export function Summary({ show = true }: SummaryProps) {
  /* ======================
    Under The Hood Section
  ====================== */

  const renderSection1 = () => {
    return (
      <section aria-labelledby='how-it-works'>
        <div className='grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.92fr)] lg:gap-14'>
          <div>
            <p className='font-mono text-[11px] font-medium tracking-[0.16em] text-muted-foreground uppercase'>
              Under the hood
            </p>
            <h2
              id='how-it-works'
              className='mt-3 text-3xl font-semibold tracking-tight text-balance'
            >
              Three triggers, one error map.
            </h2>
            <p className='mt-4 max-w-xl text-base leading-relaxed text-muted-foreground text-pretty'>
              <code className={inlineCode}>formatZodErrors</code> turns a
              ZodError into a flat record such as{' '}
              <code className={inlineCode}>
                {'{ "firstName": "First name is required" }'}
              </code>
              . The form stores that record; each{' '}
              <code className={inlineCode}>Input</code> reads only the entry
              that matches its <code className={inlineCode}>name</code>. No
              per-field schemas, no duplicated rules.
            </p>

            <ul className='mt-9 flex flex-col gap-7'>
              {triggers.map((trigger) => (
                <li key={trigger.chip}>
                  <div className='flex flex-wrap items-center gap-x-2.5 gap-y-1'>
                    <code className='w-fit rounded-md bg-primary px-2 py-1 font-mono text-[11px] leading-none font-medium text-primary-foreground'>
                      {trigger.chip}
                    </code>
                    <span className='font-mono text-[11px] text-muted-foreground'>
                      {trigger.note}
                    </span>
                  </div>
                  <h3 className='mt-3 text-base font-semibold tracking-tight text-foreground'>
                    {trigger.title}
                  </h3>
                  <p className='mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground text-pretty'>
                    {trigger.body}
                  </p>
                </li>
              ))}
            </ul>

            <p className='mt-9 max-w-xl rounded-xl border border-border bg-card px-4 py-3.5 text-sm leading-relaxed text-muted-foreground'>
              <code className={inlineCode}>change</code> — for parity with
              Nuxt&apos;s <code className={inlineCode}>validateOn</code> list,
              the Input also emits <code className={inlineCode}>change</code>{' '}
              when a modified field commits on blur or Enter: the browser&apos;s
              native event, one tick before{' '}
              <code className={inlineCode}>blur</code>.
            </p>
          </div>

          <CodeSample />
        </div>
      </section>
    )
  }

  /* ======================
      Reference Section
  ====================== */

  const renderSection2 = () => {
    return (
      <section
        aria-labelledby='mapping'
        className='mt-20 border-t border-border pt-12'
      >
        <p className='font-mono text-[11px] font-medium tracking-[0.16em] text-muted-foreground uppercase'>
          Reference
        </p>
        <h2 id='mapping' className='mt-3 text-3xl font-semibold tracking-tight'>
          Nuxt UI → this port
        </h2>

        <dl className='mt-8 grid gap-x-10 sm:grid-cols-2'>
          {mapping.map((row) => (
            <div
              key={row.nuxt}
              className='grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1.3fr)] items-baseline gap-x-3 border-b border-border py-3.5'
            >
              <dt className='font-mono text-xs leading-relaxed text-muted-foreground'>
                {row.nuxt}
              </dt>
              <span
                aria-hidden='true'
                className='font-mono text-xs text-muted-foreground/60'
              >
                →
              </span>
              <dd className='min-w-0'>
                <span className='block font-mono text-xs leading-relaxed text-foreground'>
                  {row.react}
                </span>
                {row.note ? (
                  <span className='mt-1 block text-xs leading-relaxed text-muted-foreground'>
                    {row.note}
                  </span>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>

        <p className='mt-6 max-w-2xl text-sm leading-relaxed text-muted-foreground'>
          Not ported: nested forms, non-Zod schema adapters and the theme (
          <code className={inlineCode}>ui</code>) system. The context, the
          events and the per-name error map are the parts that make the
          behaviour.
        </p>
      </section>
    )
  }

  /* ======================
          return
  ====================== */

  if (!show) return null

  return (
    <div className='mt-14 border-t border-border'>
      <h1 className='text-4xl my-12  font-semibold tracking-tight text-balance sm:text-5xl text-primary text-center'>
        Summary
      </h1>

      {renderSection1()}
      {renderSection2()}
    </div>
  )
}
