import { TextCursorInput } from 'lucide-react'

import { Summary } from '@/components/Form/FormDemo/Summary'
import { FormDemo } from '@/components/Form/FormDemo'

const inlineCode =
  'rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[0.85em] text-foreground'

const showAll = true

/* ========================================================================

======================================================================== */

export default function Page() {
  /* ======================
      renderHeader() 
  ====================== */

  const renderHeader = (show = true) => {
    if (!show) return null

    return (
      <header className='max-w-3xl mb-8'>
        <div className='flex items-center gap-3'>
          <span className='flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground'>
            <TextCursorInput aria-hidden='true' className='size-4' />
          </span>
          <p className='font-mono text-[11px] font-medium tracking-[0.16em] text-muted-foreground uppercase'>
            Nuxt UI → React · Form + Input · Zod
          </p>
        </div>

        <h1 className='mt-8 text-primary text-4xl font-semibold tracking-tight text-balance sm:text-5xl'>
          Validation that shows up at the right moment.
        </h1>

        <p className='mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground text-pretty sm:text-lg'>
          A from-scratch translation of Nuxt UI&apos;s{' '}
          <code className={inlineCode}>UForm</code> +{' '}
          <code className={inlineCode}>useFormField</code> pairing for React.
          You keep the state and the Zod schema — the form decides when to run
          it and which field gets the message.
        </p>
      </header>
    )
  }

  /* ======================
          return
  ====================== */

  return (
    <main className='relative min-h-screen overflow-hidden'>
      <div
        aria-hidden='true'
        className='dot-grid pointer-events-none absolute inset-x-0 top-0 h-140'
      />

      <div className='relative mx-auto w-full max-w-6xl px-5 pt-12 pb-20 sm:px-8 sm:pt-16'>
        {renderHeader(showAll)}
        <FormDemo />
        <Summary show={showAll} />
      </div>
    </main>
  )
}
